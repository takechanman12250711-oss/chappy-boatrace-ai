"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const { capturePredictionInputBaseline, modifiedPredictionSourceDates } = require("./prepare-daily-prediction-git-save");
const { checkPredictionInputBaselines } = require("./check-daily-prediction-input-baselines");

const script = path.join(__dirname, "check-daily-prediction-input-baselines.js");
const captureScript = path.join(__dirname, "capture-daily-prediction-input-baselines.js");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-input-check-test-"));
let conditions = 0;

function check(value, message) { assert.ok(value, message); conditions += 1; }
function git(root, ...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}
function run(root, target = script, args = []) {
  return spawnSync(process.execPath, [target, ...args], { cwd: root, encoding: "utf8" });
}
function source(date) {
  return {
    date,
    sourceMarker: "synthetic-private-source",
    predictions: [{ raceKey: `${date}-01-1`, tickets: ["1-2-3"], result: null }],
    verificationPredictions: [{ raceKey: `${date}-01-2`, tickets: ["2-1-3"] }]
  };
}
function write(f, date, value) {
  fs.writeFileSync(path.join(f.root, "data/predictions", `${date}.json`), JSON.stringify(value) + "\n");
}
function fixture(name, dates = ["20261124"]) {
  const root = path.join(temporary, name);
  fs.mkdirSync(path.join(root, "data/predictions"), { recursive: true });
  git(root, "init", "-q");
  git(root, "config", "user.name", "Synthetic Fixture");
  git(root, "config", "user.email", "fixture@invalid.example");
  const f = { root, dates, mapFile: path.join(root, "snapshots.json") };
  fs.writeFileSync(path.join(root, "data/predictions/index.json"), "{\"syntheticIndex\":true}\n");
  for (const date of dates) write(f, date, source(date));
  git(root, "add", "data");
  git(root, "commit", "-qm", "Synthetic fixture baseline");
  return f;
}
function snapshots(f) {
  return Object.fromEntries(f.dates.map(date => [date, capturePredictionInputBaseline({ source: source(date), date })]));
}
function state(f) {
  const files = {};
  function visit(directory) {
    for (const name of fs.readdirSync(directory).sort()) {
      if (directory === f.root && name === ".git") continue;
      const file = path.join(directory, name);
      const relative = path.relative(f.root, file);
      const info = fs.lstatSync(file);
      if (info.isSymbolicLink()) files[relative] = { link: fs.readlinkSync(file) };
      else if (info.isDirectory()) { files[relative] = "directory"; visit(file); }
      else files[relative] = fs.readFileSync(file).toString("base64");
    }
  }
  visit(f.root);
  return { files, gitIndex: fs.readFileSync(path.join(f.root, ".git/index")).toString("base64") };
}
function rejectsUnchanged(f, operation, message) {
  const before = state(f);
  assert.throws(operation);
  assert.deepEqual(state(f), before, `${message}: checker must not write`);
  conditions += 1;
}
function api(f, map) { return checkPredictionInputBaselines({ rootDirectory: f.root, sourceBaselineSnapshots: map }); }
function cliReject(f, args, message) {
  const before = state(f);
  const result = run(f.root, script, args);
  check(result.status !== 0 && result.stdout === "", message);
  assert.deepEqual(state(f), before, `${message}: CLI must not write`);
  check(!`${result.stdout}${result.stderr}`.includes("synthetic-private-source"), `${message}: no source payload in logs`);
  return result;
}

try {
  const union = fixture("union", ["20261122", "20261123", "20261124", "20261125"]);
  git(union.root, "rm", "--cached", "data/predictions/20261125.json");
  git(union.root, "commit", "-qm", "Leave one synthetic raw source untracked");
  const captured = run(union.root, captureScript, ["--all", "--include-date=20261124", "--include-date", "20261123", "--include-date=20261122", "--output", union.mapFile]);
  check(captured.status === 0, "existing real producer captures clean explicit dates plus untracked raw");
  const map = JSON.parse(fs.readFileSync(union.mapFile, "utf8"));
  for (const date of ["20261122", "20261123", "20261125"]) {
    const after = source(date);
    after.predictions[0].result = { settled: true };
    after.verificationPredictions[0].result = { settled: true };
    after.resultSummary = { settledCount: 1 };
    after.verificationResultSummary = { settledCount: 1 };
    after.resultsMatchedAt = "synthetic-match-time";
    write(union, date, after);
  }
  git(union.root, "add", "data/predictions/20261122.json");
  assert.deepEqual(modifiedPredictionSourceDates(union.root), ["20261122", "20261123", "20261125"]);
  const before = state(union);
  const result = api(union, map);
  assert.deepEqual(result, { dates: union.dates, comparedCount: 4, status: "preserved" });
  check(true, "API compares every map key and staged/unstaged/untracked union in sorted order");
  assert.deepEqual(state(union), before);
  check(true, "API preserves raw/map/index/archive bytes and every other fixture file");
  for (const args of [["--baseline-snapshots", union.mapFile], [`--baseline-snapshots=${union.mapFile}`]]) {
    const checked = run(union.root, script, args);
    check(checked.status === 0 && checked.stdout.includes("4件"), "real CLI accepts existing producer map and result-only annotations");
    assert.deepEqual(state(union), before);
    check(!`${checked.stdout}${checked.stderr}`.includes("synthetic-private-source") &&
      !`${checked.stdout}${checked.stderr}`.includes(map[union.dates[0]].sha256), "CLI reports count after all checks without source/digest or writes");
  }
  const nullMap = Object.assign(Object.create(null), map);
  Object.freeze(nullMap);
  check(api(union, nullMap).comparedCount === 4, "frozen null-prototype map is accepted without mutation");

  const reverted = fixture("reverted");
  const date = reverted.dates[0];
  const changed = source(date);
  changed.predictions[0].tickets = ["3-2-1"];
  write(reverted, date, changed);
  const revertedCapture = run(reverted.root, captureScript, ["--all", "--output", reverted.mapFile]);
  check(revertedCapture.status === 0, "producer captures a currently modified protected input");
  fs.writeFileSync(path.join(reverted.root, "data/predictions", `${date}.json`), git(reverted.root, "show", `HEAD:data/predictions/${date}.json`));
  check(modifiedPredictionSourceDates(reverted.root).length === 0, "protected change back to HEAD becomes Git-clean");
  const revertedMap = JSON.parse(fs.readFileSync(reverted.mapFile, "utf8"));
  rejectsUnchanged(reverted, () => api(reverted, revertedMap), "map key still catches protected change despite empty modified selection");
  cliReject(reverted, ["--baseline-snapshots", reverted.mapFile], "CLI also rejects captured input reverted to clean HEAD");

  const protectedFile = fixture("protected");
  const protectedMap = snapshots(protectedFile);
  for (const [name, mutate] of [
    ["ticket", value => { value.predictions[0].tickets = ["3-2-1"]; }],
    ["row identity", value => { value.predictions[0].raceKey = "synthetic-other-race"; }],
    ["unknown root field", value => { value.unknown = true; }],
    ["nested result", value => { value.nested = { result: { settled: true } }; }],
    ["theory builder annotation", value => { value.predictions[0].theoryEvaluationSnapshot = { ok: true }; }],
    ["scenario row annotation", value => { value.verificationPredictions[0].scenarioAiV6Verification = { ok: true }; }],
    ["scenario root annotation", value => { value.scenarioAiV6VerificationSummary = { ok: true }; }],
    ["source date", value => { value.date = "20261123"; }],
    ["new row", value => { value.predictions.push({ raceKey: "synthetic-new-row", tickets: [] }); }]
  ]) {
    const after = source(date); mutate(after); write(protectedFile, date, after);
    rejectsUnchanged(protectedFile, () => api(protectedFile, protectedMap), `${name} remains protected before derived builders`);
  }
  write(protectedFile, date, source(date));
  const ordered = fixture("ordered-rows");
  const orderedSource = source(date);
  orderedSource.predictions.push({ raceKey: "synthetic-second-row", tickets: ["3-1-2"] });
  const orderedMap = { [date]: capturePredictionInputBaseline({ source: orderedSource, date }) };
  orderedSource.predictions.reverse(); write(ordered, date, orderedSource);
  rejectsUnchanged(ordered, () => api(ordered, orderedMap), "row order remains protected");
  const missing = fixture("new-modified", ["20261123", "20261124"]);
  const missingMap = { "20261123": snapshots(missing)["20261123"] };
  const newAfter = source("20261124"); newAfter.predictions[0].result = { settled: true }; write(missing, "20261124", newAfter);
  rejectsUnchanged(missing, () => api(missing, missingMap), "new modified date absent from capture fails closed");

  const malformed = fixture("malformed-map");
  const good = snapshots(malformed);
  const hidden = {}; Object.defineProperty(hidden, date, { value: good[date], enumerable: false });
  let getterCalls = 0;
  const accessor = {}; Object.defineProperty(accessor, date, { enumerable: true, get() { getterCalls += 1; return good[date]; } });
  const symbolic = { ...good, [Symbol("synthetic")]: true };
  for (const [name, value] of [
    ["missing", undefined], ["null", null], ["array", []], ["string", "synthetic"],
    ["custom prototype", Object.create({ inherited: true })], ["symbol", symbolic],
    ["hidden key", hidden], ["getter", accessor], ["hyphenated date", { "2026-11-24": good[date] }],
    ["traversal key", { "../synthetic-private-source": good[date] }], ["newline date", { "20261124\n": good[date] }]
  ]) rejectsUnchanged(malformed, () => api(malformed, value), `${name} map is rejected before source selection`);
  check(getterCalls === 0, "map accessors are never invoked");
  for (const [name, value] of [
    ["null snapshot", null], ["extra field", { ...good[date], extra: true }],
    ["wrong date", { ...good[date], date: "20261123" }], ["wrong version", { ...good[date], version: "synthetic" }],
    ["short digest", { ...good[date], sha256: "0" }], ["uppercase digest", { ...good[date], sha256: "A".repeat(64) }]
  ]) rejectsUnchanged(malformed, () => api(malformed, { [date]: value }), `${name} delegates to existing strict snapshot assertion`);
  let snapshotGetterCalls = 0;
  const snapshotAccessor = { ...good[date] };
  Object.defineProperty(snapshotAccessor, "sha256", { enumerable: true, get() { snapshotGetterCalls += 1; return good[date].sha256; } });
  rejectsUnchanged(malformed, () => api(malformed, { [date]: snapshotAccessor }), "snapshot accessor is rejected by existing strict assertion");
  check(snapshotGetterCalls === 0, "snapshot accessor is never invoked");
  for (const value of [null, [], "synthetic-private-source"]) {
    write(malformed, date, value);
    rejectsUnchanged(malformed, () => api(malformed, good), "non-object raw source fails existing assertion");
  }
  fs.writeFileSync(path.join(malformed.root, "data/predictions", `${date}.json`), "{synthetic-private-source");
  rejectsUnchanged(malformed, () => api(malformed, good), "invalid raw JSON fails closed");
  fs.unlinkSync(path.join(malformed.root, "data/predictions", `${date}.json`));
  rejectsUnchanged(malformed, () => api(malformed, good), "captured deleted raw source fails closed");

  const cli = fixture("cli-errors");
  fs.writeFileSync(cli.mapFile, JSON.stringify(snapshots(cli)));
  for (const args of [[], ["--all"], ["--date=20261124"], ["--verify-prepared"], ["--cleanup-restored"],
    ["--baseline-snapshots"], ["--baseline-snapshots="], ["--baseline-snapshots", "--all"],
    ["--baseline-snapshots", cli.mapFile, "--baseline-snapshots=" + cli.mapFile],
    ["--baseline-snapshots", cli.mapFile, "--output=synthetic-private-source"],
    ["--baseline-snapshots", cli.mapFile, "synthetic-private-source"],
    ["--baseline-snapshots", path.join(cli.root, "missing.json")]]) {
    cliReject(cli, args, "missing/duplicate/selection/write/unknown input is rejected");
  }
  for (const text of ["{synthetic-private-source", "[]", "null", "{\"synthetic-private-source\":{}}"] ) {
    fs.writeFileSync(cli.mapFile, text);
    cliReject(cli, ["--baseline-snapshots", cli.mapFile], "invalid map JSON/shape/key cannot leak payload or write");
  }
  fs.writeFileSync(cli.mapFile, JSON.stringify(snapshots(cli)));
  const inTree = path.join(cli.root, "data/predictions/baselines.json");
  fs.copyFileSync(cli.mapFile, inTree);
  cliReject(cli, ["--baseline-snapshots", inTree], "lexical prediction input map is rejected");
  const inLink = path.join(cli.root, "data/predictions/link.json");
  fs.symlinkSync(cli.mapFile, inLink);
  cliReject(cli, ["--baseline-snapshots", inLink], "in-predictions symlink to outside map is rejected");
  const outLink = path.join(cli.root, "outside-link.json");
  fs.symlinkSync(inTree, outLink);
  cliReject(cli, ["--baseline-snapshots", outLink], "outside symlink into predictions is rejected");

  const legacy = fixture("legacy-array");
  const legacySource = { date, marker: "synthetic-legacy" };
  const legacyMap = { [date]: capturePredictionInputBaseline({ source: legacySource, date }) };
  write(legacy, date, { ...legacySource, predictions: [], verificationPredictions: [], resultSummary: { count: 0 } });
  check(api(legacy, legacyMap).comparedCount === 1, "existing legacy absent-to-empty matching lists remain allowed");
  const empty = fixture("empty", []);
  fs.writeFileSync(empty.mapFile, "{}\n");
  assert.deepEqual(api(empty, {}), { dates: [], comparedCount: 0, status: "no-sources" });
  check(true, "empty union returns no-sources without preservation claim");
  const emptyBefore = state(empty);
  const emptyResult = run(empty.root, script, ["--baseline-snapshots", empty.mapFile]);
  check(emptyResult.status === 0 && emptyResult.stdout.includes("比較0件・保全未検証"), "zero-count CLI explicitly reports unverified preservation");
  assert.deepEqual(state(empty), emptyBefore);
  check(true, "zero-count CLI does not archive/stage/cleanup or alter map/index");
  console.log(`daily prediction input baseline check: ${conditions} conditions passed`);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
