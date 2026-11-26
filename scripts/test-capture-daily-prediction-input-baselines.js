"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const archiveApi = require("./daily-prediction-source-archive");
const {
  capturePredictionInputBaseline
} = require("./prepare-daily-prediction-git-save");
const captureApi = require("./capture-daily-prediction-input-baselines");

const captureScript = path.join(__dirname, "capture-daily-prediction-input-baselines.js");
const saveScript = path.join(__dirname, "prepare-daily-prediction-git-save.js");
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-capture-test-"));
let conditions = 0;

function check(condition, message) {
  assert.ok(condition, message);
  conditions += 1;
}

function git(root, ...args) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function run(root, script, args, env = {}) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, PREDICT_DATE: "", COLLECT_DATE: "", ...env }
  });
}

function source(date) {
  return {
    date,
    sourceMarker: "synthetic-private-source",
    predictions: [{ raceKey: `${date}-01-1`, tickets: ["1-2-3"], result: null }],
    verificationPredictions: [{ raceKey: `${date}-01-2`, tickets: ["2-1-3"] }]
  };
}

function fixture(name, dates = ["20261124", "20261125"]) {
  const root = path.join(temporary, name);
  fs.mkdirSync(path.join(root, "data", "predictions"), { recursive: true });
  git(root, "init", "-q");
  git(root, "config", "user.name", "Synthetic Fixture");
  git(root, "config", "user.email", "fixture@invalid.example");
  const index = path.join(root, "data", "predictions", "index.json");
  fs.writeFileSync(index, "{\"syntheticIndex\":true}\n");
  git(root, "add", "data");
  git(root, "commit", "-qm", "Synthetic fixture baseline");
  for (const date of dates) {
    fs.writeFileSync(path.join(root, "data", "predictions", `${date}.json`), JSON.stringify(source(date)) + "\n");
  }
  return { root, dates, output: path.join(root, "snapshots.json"), index };
}

function readSource(f, date) {
  return JSON.parse(fs.readFileSync(path.join(f.root, "data", "predictions", `${date}.json`), "utf8"));
}

function annotate(f) {
  for (const date of f.dates) {
    const data = readSource(f, date);
    data.predictions[0].result = { settled: true, resultTicket: "1-2-3" };
    data.verificationPredictions[0].result = { settled: true };
    data.resultSummary = { settledCount: 1 };
    data.verificationResultSummary = { settledCount: 1 };
    data.resultsMatchedAt = "2026-11-25T00:00:00Z";
    fs.writeFileSync(path.join(f.root, "data", "predictions", `${date}.json`), JSON.stringify(data) + "\n");
  }
}

try {
  const multi = fixture("multi");
  const before = multi.dates.map(date => fs.readFileSync(path.join(multi.root, "data", "predictions", `${date}.json`), "utf8"));
  const indexBefore = fs.readFileSync(multi.index, "utf8");
  const captured = run(multi.root, captureScript, ["--all", "--output", multi.output]);
  check(captured.status === 0, `capture CLI succeeds: ${captured.stderr}`);
  const snapshots = JSON.parse(fs.readFileSync(multi.output, "utf8"));
  assert.deepEqual(Object.keys(snapshots), multi.dates);
  for (const date of multi.dates) {
    assert.deepEqual(snapshots[date], capturePredictionInputBaseline({ source: readSource(multi, date), date }));
    assert.deepEqual(Object.keys(snapshots[date]).sort(), ["date", "sha256", "version"]);
  }
  check(multi.dates.every((date, i) => fs.readFileSync(path.join(multi.root, "data", "predictions", `${date}.json`), "utf8") === before[i]), "capture leaves every raw source byte unchanged");
  check(fs.readFileSync(multi.index, "utf8") === indexBefore && git(multi.root, "diff", "--cached", "--name-only") === "", "capture leaves index and Git staging unchanged");
  check(!fs.existsSync(archiveApi.archiveDirectoryFor(multi.root)), "capture does not create archives");
  check(!`${captured.stdout}${captured.stderr}`.includes("synthetic-private-source") && !`${captured.stdout}${captured.stderr}`.includes(snapshots[multi.dates[0]].sha256), "CLI does not expose source body or snapshot digest");
  annotate(multi);
  const saved = run(multi.root, saveScript, ["--all", "--baseline-snapshots", multi.output]);
  check(saved.status === 0, `existing real save CLI accepts result-only annotations: ${saved.stderr}`);
  check(!git(multi.root, "diff", "--cached", "--name-only").includes("snapshots.json"), "save does not stage the transfer map");

  const protectedSource = fixture("protected");
  check(run(protectedSource.root, captureScript, ["--all", `--output=${protectedSource.output}`]).status === 0, "equals output form captures selected dates");
  annotate(protectedSource);
  const alteredDate = protectedSource.dates[1];
  const altered = readSource(protectedSource, alteredDate);
  altered.predictions[0].tickets[0] = "3-2-1";
  fs.writeFileSync(path.join(protectedSource.root, "data", "predictions", `${alteredDate}.json`), JSON.stringify(altered));
  const refused = run(protectedSource.root, saveScript, ["--all", `--baseline-snapshots=${protectedSource.output}`], { DAILY_PREDICTION_RAW_SAVE_LIMIT_BYTES: "1" });
  check(refused.status !== 0 && git(protectedSource.root, "diff", "--cached", "--name-only") === "", "ticket change on a later date fails before any Git staging");
  check(!fs.existsSync(archiveApi.archiveDirectoryFor(protectedSource.root)) && protectedSource.dates.every(date => fs.existsSync(path.join(protectedSource.root, "data", "predictions", `${date}.json`))), "later-date mismatch creates no archive and removes no source");

  const added = fixture("added-date", ["20261124"]);
  check(run(added.root, captureScript, ["--all", "--output", added.output]).status === 0, "capture fixes the current modified-date selection");
  fs.writeFileSync(path.join(added.root, "data", "predictions", "20261125.json"), JSON.stringify(source("20261125")));
  const missingBaseline = run(added.root, saveScript, ["--all", "--baseline-snapshots", added.output], { DAILY_PREDICTION_RAW_SAVE_LIMIT_BYTES: "1" });
  check(missingBaseline.status !== 0 && git(added.root, "diff", "--cached", "--name-only") === "" && !fs.existsSync(archiveApi.archiveDirectoryFor(added.root)), "a date added after capture fails save before archiving or staging");

  const invalid = fixture("invalid");
  fs.writeFileSync(path.join(invalid.root, "data", "predictions", `${invalid.dates[1]}.json`), "{private-invalid-json");
  const invalidResult = run(invalid.root, captureScript, ["--all", "--output", invalid.output]);
  check(invalidResult.status !== 0 && !fs.existsSync(invalid.output), "invalid later date publishes no partial map");
  check(!invalidResult.stderr.includes("private-invalid-json"), "JSON error does not expose input snippets");
  const invalidShape = fixture("invalid-shape");
  fs.writeFileSync(path.join(invalidShape.root, "data", "predictions", `${invalidShape.dates[1]}.json`), "null");
  check(run(invalidShape.root, captureScript, ["--all", "--output", invalidShape.output]).status !== 0 && !fs.existsSync(invalidShape.output), "later-date capture rejection also publishes no partial map");

  const existing = fixture("existing");
  fs.writeFileSync(existing.output, "previous-map-must-stay\n");
  check(run(existing.root, captureScript, ["--all", "--output", existing.output]).status !== 0 && fs.readFileSync(existing.output, "utf8") === "previous-map-must-stay\n", "existing output is rejected and preserved");
  const inside = path.join(existing.root, "data", "predictions", "baselines.json");
  check(run(existing.root, captureScript, ["--all", "--output", inside]).status !== 0 && !fs.existsSync(inside), "lexical prediction-stage output is rejected");
  const alias = path.join(existing.root, "prediction-alias");
  fs.symlinkSync(path.join(existing.root, "data", "predictions"), alias, "dir");
  check(run(existing.root, captureScript, ["--all", "--output", path.join(alias, "baselines.json")]).status !== 0 && !fs.existsSync(inside), "outside directory alias into predictions is rejected");
  const external = path.join(temporary, "external");
  fs.mkdirSync(external);
  const innerAlias = path.join(existing.root, "data", "predictions", "outside-alias");
  fs.symlinkSync(external, innerAlias, "dir");
  check(run(existing.root, captureScript, ["--all", "--output", path.join(innerAlias, "baselines.json")]).status !== 0 && !fs.existsSync(path.join(external, "baselines.json")), "in-tree alias to outside remains rejected");
  const fileAlias = path.join(existing.root, "output-alias.json");
  fs.symlinkSync(existing.output, fileAlias);
  check(run(existing.root, captureScript, ["--all", "--output", fileAlias]).status !== 0 && fs.readFileSync(existing.output, "utf8") === "previous-map-must-stay\n", "existing output symlink is preserved and refused");
  const sibling = fixture("sibling");
  const siblingDirectory = path.join(sibling.root, "data", "predictions-other");
  fs.mkdirSync(siblingDirectory);
  check(run(sibling.root, captureScript, ["--all", "--output", path.join(siblingDirectory, "baselines.json")]).status === 0, "path containment accepts the predictions-other sibling");

  for (const [name, args] of [
    ["missing", ["--all"]],
    ["empty", ["--all", "--output="]],
    ["flag-value", ["--output", "--all"]],
    ["duplicate", ["--all", "--output", "first.json", "--output=second.json"]]
  ]) {
    const f = fixture(`argument-${name}`);
    check(run(f.root, captureScript, args).status !== 0 && !fs.existsSync(path.join(f.root, "first.json")), `${name} output argument fails before publication`);
  }

  const explicit = fixture("explicit");
  const explicitResult = run(explicit.root, captureScript, [`--date=${explicit.dates[0]}`, "--output", explicit.output]);
  check(explicitResult.status === 0 && Object.keys(JSON.parse(fs.readFileSync(explicit.output, "utf8"))).join() === explicit.dates[0], "explicit date reuses the existing date resolver");
  const environment = fixture("environment");
  check(run(environment.root, captureScript, ["--output", environment.output], { PREDICT_DATE: environment.dates[1] }).status === 0 && Object.keys(JSON.parse(fs.readFileSync(environment.output, "utf8"))).join() === environment.dates[1], "existing environment date resolver is reused");
  const missing = fixture("missing-source", []);
  check(run(missing.root, captureScript, ["--date=20261125", "--output", missing.output]).status !== 0 && !fs.existsSync(missing.output), "missing selected source produces no map");
  const empty = fixture("empty", []);
  const emptyResult = run(empty.root, captureScript, ["--all", "--output", empty.output]);
  check(emptyResult.status === 0 && fs.readFileSync(empty.output, "utf8").trim() === "{}" && /0/.test(emptyResult.stdout), "empty modified-date selection emits an explicit empty map");

  // A result matcher can modify a tracked source that was clean at capture time.
  function trackedFixture(name) {
    const f = fixture(name, ["20261120", "20261125"]);
    git(f.root, "add", "data/predictions");
    git(f.root, "commit", "-qm", "Track synthetic raw before matching");
    const changed = readSource(f, f.dates[0]);
    changed.inputMarker = "changed-before-capture";
    fs.writeFileSync(path.join(f.root, "data", "predictions", `${f.dates[0]}.json`), JSON.stringify(changed));
    return f;
  }

  const included = trackedFixture("included-clean");
  const defaultOutput = path.join(included.root, "default-snapshots.json");
  check(run(included.root, captureScript, ["--all", "--output", defaultOutput]).status === 0 &&
    Object.keys(JSON.parse(fs.readFileSync(defaultOutput, "utf8"))).join() === included.dates[0],
  "default --all retains the modified-only selection");
  const includedBefore = included.dates.map(date => fs.readFileSync(path.join(included.root, "data", "predictions", `${date}.json`), "utf8"));
  const capturedIncluded = run(included.root, captureScript, ["--all", "--include-date", "2026-11-25", "--include-date=2026/11/25", `--include-date=${included.dates[0]}`, "--output", included.output]);
  check(capturedIncluded.status === 0 &&
    Object.keys(JSON.parse(fs.readFileSync(included.output, "utf8"))).join() === included.dates.join(),
  "include-date unions the clean tracked day, normalizes and deduplicates both argument forms");
  check(included.dates.every((date, i) => fs.readFileSync(path.join(included.root, "data", "predictions", `${date}.json`), "utf8") === includedBefore[i]) &&
    git(included.root, "diff", "--cached", "--name-only") === "" && !fs.existsSync(archiveApi.archiveDirectoryFor(included.root)),
  "including a clean day leaves raw bytes, staging and archives unchanged");
  annotate(included);
  const savedIncluded = run(included.root, saveScript, ["--all", "--baseline-snapshots", included.output]);
  check(savedIncluded.status === 0, `newly modified included day passes the existing save CLI: ${savedIncluded.stderr}`);
  check(fs.readFileSync(included.index, "utf8") === "{\"syntheticIndex\":true}\n" &&
    !git(included.root, "diff", "--cached", "--name-only").includes("snapshots.json"),
  "existing save keeps the index content and does not stage the added-date map");

  const includedTicket = trackedFixture("included-ticket-change");
  check(run(includedTicket.root, captureScript, ["--all", `--include-date=${includedTicket.dates[1]}`, "--output", includedTicket.output]).status === 0,
    "clean-day ticket fixture is captured before its change");
  const ticketSource = readSource(includedTicket, includedTicket.dates[1]);
  ticketSource.predictions[0].tickets[0] = "3-1-2";
  fs.writeFileSync(path.join(includedTicket.root, "data", "predictions", `${includedTicket.dates[1]}.json`), JSON.stringify(ticketSource));
  check(run(includedTicket.root, saveScript, ["--all", "--baseline-snapshots", includedTicket.output], { DAILY_PREDICTION_RAW_SAVE_LIMIT_BYTES: "1" }).status !== 0 &&
    git(includedTicket.root, "diff", "--cached", "--name-only") === "" && !fs.existsSync(archiveApi.archiveDirectoryFor(includedTicket.root)),
  "a ticket change on an included clean day fails before every archive and stage");

  const apiFixture = trackedFixture("api-included");
  const includeDates = ["2026/11/25", "20261120", "2026-11-25"];
  const apiSnapshots = captureApi.capturePredictionInputBaselines({ rootDirectory: apiFixture.root, all: true, includeDates });
  check(Object.keys(apiSnapshots).join() === apiFixture.dates.join() && includeDates.join() === "2026/11/25,20261120,2026-11-25",
    "library includeDates uses the same union without changing the caller's array");
  check(Object.keys(captureApi.capturePredictionInputBaselines({ rootDirectory: apiFixture.root, all: true, includeDates: [] })).join() === apiFixture.dates[0],
    "empty library includeDates retains default --all behavior");
  check(Object.keys(captureApi.capturePredictionInputBaselines({ rootDirectory: apiFixture.root, argv: [`--date=${apiFixture.dates[1]}`], env: {}, includeDates: [] })).join() === apiFixture.dates[1],
    "empty library includeDates retains the existing single-date resolver");

  for (const [name, includeDates] of [
    ["non-array", "20261125"], ["null", null], ["non-string", [20261125]],
    ["empty-string", [""]], ["invalid-date", ["not-a-date"]], ["array-hole", Array(1)]
  ]) {
    let rejected = false;
    try { captureApi.capturePredictionInputBaselines({ rootDirectory: apiFixture.root, all: true, includeDates }); }
    catch { rejected = true; }
    check(rejected, `library ${name} dates are rejected before capture`);
  }
  let rejectedWithoutAll = false;
  try { captureApi.capturePredictionInputBaselines({ rootDirectory: apiFixture.root, includeDates: [apiFixture.dates[1]] }); }
  catch { rejectedWithoutAll = true; }
  check(rejectedWithoutAll, "nonempty library includeDates requires all mode");

  for (const [name, args] of [
    ["missing", ["--all", "--include-date"]],
    ["empty", ["--all", "--include-date="]],
    ["invalid", ["--all", "--include-date=not-a-date"]],
    ["flag-value", ["--all", "--include-date", "--all"]],
    ["without-all", ["--date=20261125", "--include-date=20261125"]]
  ]) {
    const f = trackedFixture(`include-argument-${name}`);
    check(run(f.root, captureScript, [...args, "--output", f.output]).status !== 0 && !fs.existsSync(f.output) &&
      git(f.root, "diff", "--cached", "--name-only") === "", `${name} include-date argument fails without output or staging`);
  }

  for (const [name, content] of [["invalid-json", "{private-included-json"], ["invalid-shape", "null"]]) {
    const f = fixture(`include-${name}`, ["20261120", "20261125"]);
    fs.writeFileSync(path.join(f.root, "data", "predictions", `${f.dates[1]}.json`), content);
    git(f.root, "add", "data/predictions");
    git(f.root, "commit", "-qm", "Track synthetic additional input");
    const data = readSource(f, f.dates[0]);
    data.inputMarker = "changed-before-capture";
    fs.writeFileSync(path.join(f.root, "data", "predictions", `${f.dates[0]}.json`), JSON.stringify(data));
    const result = run(f.root, captureScript, ["--all", `--include-date=${f.dates[1]}`, "--output", f.output]);
    check(result.status !== 0 && !fs.existsSync(f.output) && !result.stderr.includes("private-included-json") &&
      git(f.root, "diff", "--cached", "--name-only") === "", `later included ${name} creates no partial map or source snippets`);
  }
  const missingIncluded = trackedFixture("include-missing-source");
  check(run(missingIncluded.root, captureScript, ["--all", "--include-date=20261126", "--output", missingIncluded.output]).status !== 0 &&
    !fs.existsSync(missingIncluded.output) && git(missingIncluded.root, "diff", "--cached", "--name-only") === "",
  "a missing explicitly included later date fails without a partial map");
  fs.writeFileSync(missingIncluded.output, "keep-the-existing-map\n");
  check(run(missingIncluded.root, captureScript, ["--all", "--include-date=20261126", "--output", missingIncluded.output]).status !== 0 &&
    fs.readFileSync(missingIncluded.output, "utf8") === "keep-the-existing-map\n",
  "invalid included input cannot overwrite an existing output");
  console.log(`daily prediction input baseline capture: ${conditions} conditions ok`);
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
