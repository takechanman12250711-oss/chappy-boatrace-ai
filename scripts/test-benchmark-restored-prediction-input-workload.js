"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const archive = require("./daily-prediction-source-archive");
const profile = require("./benchmark-restored-prediction-input-workload");
let conditions = 0;
const equal = (actual, expected) => { assert.deepEqual(actual, expected); conditions += 1; };
const ok = value => { assert.ok(value); conditions += 1; };
const throws = (operation, pattern) => { assert.throws(operation, pattern); conditions += 1; };
const git = (root, args) => execFileSync("git", ["--no-optional-locks", ...args], {
  cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"]
}).trim();
const directory = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-workload-test-"));
const dates = ["20231231", "20240101", "20240102"];
const eligible = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_WORKFLOW: "Build prediction gap report", GITHUB_JOB: "build",
  GITHUB_REF: "refs/heads/codex/baseline-workload-fixture" };

function fixture(name) {
  const root = path.join(directory, name);
  fs.mkdirSync(path.join(root, "data/predictions"), { recursive: true });
  for (const date of dates) {
    fs.writeFileSync(archive.sourcePathFor(root, date), JSON.stringify({ date,
      predictions: [{ raceId: `${date}-01-01`, tickets: ["1-2-3"], input: { retained: true } }] }, null, 2));
  }
  for (const date of dates.slice(0, 2)) archive.archivePredictionSource({ rootDirectory: root, date, rawSaveLimitBytes: 1 });
  // Archives retain exact raw bytes. Only the second raw file differs in HEAD;
  // restoring the first replaces its inode but must leave its Git content clean.
  const second = archive.sourcePathFor(root, dates[1]);
  fs.writeFileSync(second, JSON.stringify(JSON.parse(fs.readFileSync(second, "utf8"))));
  fs.writeFileSync(path.join(root, "data/predictions/index.json"), '{"fixture":"index"}');
  fs.writeFileSync(path.join(root, "data/predictions/index-manifest.json"), '{"fixture":"manifest"}');
  fs.mkdirSync(path.join(root, "data/predictions/index-shards"));
  fs.writeFileSync(path.join(root, "data/predictions/index-shards/2024.json"), '{"fixture":"shard"}');
  git(root, ["init", "--quiet"]);
  git(root, ["add", "."]);
  git(root, ["-c", "user.name=Fixture", "-c", "user.email=fixture@local.invalid", "commit", "--quiet", "-m", "Small frozen workload"]);
  for (const date of dates.slice(0, 2)) archive.restorePredictionSource({ rootDirectory: root, date });
  return root;
}

function framesOf(lines) { return lines.map(line => JSON.parse(line)); }

try {
  equal(profile.shouldRunRestoredWorkload(eligible), true);
  for (const [key, value] of Object.entries({ GITHUB_ACTIONS: "false", GITHUB_EVENT_NAME: "pull_request",
    GITHUB_WORKFLOW: "Collect race results", GITHUB_JOB: "verify", GITHUB_REF: "refs/heads/main" })) {
    equal(profile.shouldRunRestoredWorkload({ ...eligible, [key]: value }), false);
    const missing = { ...eligible }; delete missing[key];
    equal(profile.shouldRunRestoredWorkload(missing), false);
  }
  for (const event of ["schedule", "push", "workflow_run"]) equal(profile.shouldRunRestoredWorkload({ ...eligible, GITHUB_EVENT_NAME: event }), false);
  equal(profile.shouldRunRestoredWorkload({ ...eligible, GITHUB_REF: "refs/heads/codex/baseline-workload-" }), false);
  equal(profile.shouldRunRestoredWorkload({ ...eligible, GITHUB_REF: eligible.GITHUB_REF + "/unsafe" }), false);
  equal(profile.TIMEOUT_MS, 1800000);

  const lines = [];
  const large = { text: "日本語🙂".repeat(7000), nested: { immutable: true } };
  const header = profile.emitRecord("inventory", large, line => lines.push(line));
  ok(header.parts > 1);
  ok(lines.every(line => Buffer.byteLength(line) < 8500));
  equal(profile.decodeRecord(framesOf(lines), "inventory"), large);
  const frames = framesOf(lines);
  throws(() => profile.decodeRecord(frames.slice(0, -1), "inventory"), /incomplete/);
  throws(() => profile.decodeRecord([...frames, frames[1]], "inventory"), /incomplete/);
  const reordered = structuredClone(frames); [reordered[1], reordered[2]] = [reordered[2], reordered[1]];
  throws(() => profile.decodeRecord(reordered, "inventory"), /unordered/);
  const wrongHash = structuredClone(frames); wrongHash[1].sha256 = "0".repeat(64);
  throws(() => profile.decodeRecord(wrongHash, "inventory"), /mixed/);
  const corrupt = structuredClone(frames); corrupt[1].data = "!invalid";
  throws(() => profile.decodeRecord(corrupt, "inventory"), /encoding/);
  const wrongContent = structuredClone(frames); wrongContent[1].data = Buffer.alloc(6000, 97).toString("base64");
  throws(() => profile.decodeRecord(wrongContent, "inventory"), /digest/);

  const root = fixture("valid");
  const before = profile.inspectRestoredWorkload(root);
  equal(before.trackedRawCount, 3);
  equal(before.rawCount, 3);
  equal(before.archiveCount, 2);
  equal(before.modifiedDates, [dates[1]]);
  equal(before.comparisonDates, dates);
  equal(before.forcedIncludeDates, dates);
  equal(before.records[2].archive, null);
  equal(Object.keys(before.indexFiles), ["data/predictions/index-manifest.json",
    "data/predictions/index-shards/2024.json", "data/predictions/index.json"]);
  ok(before.sourceBytes > before.archivedSourceBytes);
  equal(before.sourceBytes, before.records.reduce((sum, row) => sum + row.source.bytes, 0));
  equal(before.maxSource.bytes, Math.max(...before.records.map(row => row.source.bytes)));
  const inventoryLines = [];
  const report = profile.runRestoredWorkloadBenchmark({ rootDirectory: root, emit: line => inventoryLines.push(line) });
  equal(report.status, "passed");
  equal(report.originalUnchanged, true);
  equal(report.input.fingerprintDigest, report.afterFingerprintDigest);
  equal(report.input.modifiedDates, [dates[1]]);
  equal(report.input.comparisonDates, dates);
  equal(report.retryCount, 0);
  equal(report.productionGuardEnabled, false);
  equal(report.productionWriterBudgetProved, false);
  equal(report.worker.status, 0);
  const phases = report.worker.events.filter(row => row.event === "phase");
  equal(phases.map(row => row.phase), ["capture", "check"]);
  equal(phases[0].result.capturedCount, 3);
  equal(phases[1].result.comparedCount, 3);
  equal(phases[1].result.status, "preserved");
  ok(phases.every(row => row.elapsedMs >= 0 && row.runtime.execArgv.length === 0 && !row.runtime.nodeOptionsPresent));
  ok(phases.every(row => row.memoryAfter.maxRssBytes > 0 && row.memoryAfter.heapSizeLimitBytes > 0));
  equal(profile.decodeRecord(framesOf(inventoryLines), "inventory").fingerprintDigest, before.fingerprintDigest);
  equal(profile.inspectRestoredWorkload(root).fingerprintDigest, before.fingerprintDigest);

  // Exercise the shared contract at the capture/check boundary: a clean date
  // must remain protected, and a newly modified date cannot disappear.
  const boundary = fixture("boundary");
  const { capturePredictionInputBaselines } = require("./capture-daily-prediction-input-baselines");
  const { checkPredictionInputBaselines } = require("./check-daily-prediction-input-baselines");
  const snapshots = capturePredictionInputBaselines({ rootDirectory: boundary, all: true, includeDates: dates });
  equal(Object.keys(snapshots).sort(), dates);
  const cleanPath = archive.sourcePathFor(boundary, dates[0]);
  const cleanSource = fs.readFileSync(cleanPath);
  const changedSource = JSON.parse(cleanSource);
  changedSource.predictions[0].input.retained = false;
  fs.writeFileSync(cleanPath, JSON.stringify(changedSource));
  throws(() => checkPredictionInputBaselines({ rootDirectory: boundary, sourceBaselineSnapshots: snapshots }), /入力|変更|一致/);
  fs.writeFileSync(cleanPath, cleanSource);
  fs.writeFileSync(archive.sourcePathFor(boundary, "20240103"), '{"date":"20240103","predictions":[]}');
  throws(() => checkPredictionInputBaselines({ rootDirectory: boundary, sourceBaselineSnapshots: snapshots }), /snapshotがありません/);

  const dirtyIndex = fixture("dirty-index");
  const indexPath = path.join(dirtyIndex, "data/predictions/index.json");
  fs.writeFileSync(indexPath, '{"fixture":"already-dirty"}');
  const indexMutation = profile.runRestoredWorkloadBenchmark({ rootDirectory: dirtyIndex, emit: line => {
    if (JSON.parse(line).event === "complete") fs.writeFileSync(indexPath, '{"fixture":"different-dirty-bytes"}');
  } });
  equal(indexMutation.worker.status, 0);
  equal(indexMutation.originalUnchanged, false);
  equal(indexMutation.status, "failed");
  ok(indexMutation.input.fingerprintDigest !== indexMutation.afterFingerprintDigest);

  const dirtyShard = fixture("dirty-shard");
  const shardPath = path.join(dirtyShard, "data/predictions/index-shards/2024.json");
  fs.writeFileSync(shardPath, '{"fixture":"already-dirty"}');
  const shardMutation = profile.runRestoredWorkloadBenchmark({ rootDirectory: dirtyShard, emit: line => {
    if (JSON.parse(line).event === "complete") fs.writeFileSync(shardPath, '{"fixture":"different-dirty-bytes"}');
  } });
  equal(shardMutation.worker.status, 0);
  equal(shardMutation.originalUnchanged, false);
  equal(shardMutation.status, "failed");

  const newDate = "20240103";
  fs.writeFileSync(archive.sourcePathFor(root, newDate), JSON.stringify({ date: newDate, predictions: [] }));
  const extra = profile.runRestoredWorkloadBenchmark({ rootDirectory: root });
  equal(extra.status, "passed");
  equal(extra.input.comparisonDates, [...dates, newDate]);
  equal(extra.input.modifiedDates, [dates[1], newDate]);
  fs.unlinkSync(archive.sourcePathFor(root, newDate));
  const unarchived = archive.sourcePathFor(root, dates[2]);
  const raw = fs.readFileSync(unarchived);
  fs.writeFileSync(unarchived, JSON.stringify({ date: dates[2], predictions: [], retainedExtra: "staged" }));
  git(root, ["add", "--", `data/predictions/${dates[2]}.json`]);
  const staged = profile.runRestoredWorkloadBenchmark({ rootDirectory: root });
  equal(staged.status, "passed");
  equal(staged.input.modifiedDates, [dates[1], dates[2]]);
  equal(staged.originalUnchanged, true);
  git(root, ["reset", "--quiet", "HEAD", "--", `data/predictions/${dates[2]}.json`]);
  fs.writeFileSync(unarchived, raw);

  const bad = fixture("bad-source");
  fs.writeFileSync(archive.sourcePathFor(bad, dates[0]), "{}");
  const rejected = profile.runRestoredWorkloadBenchmark({ rootDirectory: bad });
  equal(rejected.status, "failed");
  ok(/not the restored archive/.test(rejected.error));
  equal(rejected.worker, undefined);
  const metadataFile = archive.metadataPathFor(root, dates[0]);
  const metaBytes = fs.readFileSync(metadataFile);
  const metadata = JSON.parse(metaBytes); metadata.sourceBytes += 1;
  fs.writeFileSync(metadataFile, JSON.stringify(metadata));
  throws(() => profile.inspectRestoredWorkload(root), /metadata differs/);
  fs.writeFileSync(metadataFile, metaBytes);
  const gzipFile = archive.archivePathFor(root, dates[0]);
  fs.renameSync(gzipFile, gzipFile + ".held");
  throws(() => profile.inspectRestoredWorkload(root), /pairs/);
  fs.renameSync(gzipFile + ".held", gzipFile);
  fs.unlinkSync(unarchived); fs.symlinkSync(archive.sourcePathFor(root, dates[0]), unarchived);
  throws(() => profile.inspectRestoredWorkload(root), /regular file/);
  fs.unlinkSync(unarchived); fs.writeFileSync(unarchived, raw);

  const mutation = fixture("mutation");
  const output = [];
  const failed = profile.runRestoredWorkloadBenchmark({ rootDirectory: mutation, emit: line => {
    output.push(line);
    if (JSON.parse(line).event === "complete") fs.writeFileSync(archive.sourcePathFor(mutation, dates[2]), "{bad");
  } });
  equal(failed.status, "failed");
  equal(failed.originalUnchanged, false);
  equal(failed.worker.status, 1);
  equal(failed.retryCount, 0);
  equal(profile.decodeRecord(framesOf(output), "inventory").rawCount, 3);
  ok(failed.worker.events.some(row => row.event === "phase-start"));
  equal(profile.runRestoredWorkloadBenchmark({ rootDirectory: root, timeoutMs: 0 }).status, "failed");
  equal(profile.runRestoredWorkloadBenchmark({ rootDirectory: root, timeoutMs: 1 }).status, "failed");

  const savedOption = process.env.NODE_OPTIONS;
  try {
    process.env.NODE_OPTIONS = "--max-old-space-size=100";
    const options = profile.runRestoredWorkloadBenchmark({ rootDirectory: root });
    equal(options.status, "failed");
    equal(options.runtime.nodeOptionsPresent, true);
    ok(!JSON.stringify(options).includes(process.env.NODE_OPTIONS));
  } finally {
    if (savedOption === undefined) delete process.env.NODE_OPTIONS; else process.env.NODE_OPTIONS = savedOption;
  }
  const cli = spawnSync(process.execPath, [path.join(__dirname, "benchmark-restored-prediction-input-workload.js")],
    { encoding: "utf8", env: { ...process.env, GITHUB_EVENT_NAME: "pull_request" } });
  equal(cli.status, 1);
  equal(profile.decodeRecord(framesOf(cli.stdout.trim().split("\n")), "report").status, "failed");
  const optionsCli = spawnSync(process.execPath, ["--expose-gc", path.join(__dirname, "benchmark-restored-prediction-input-workload.js")],
    { encoding: "utf8", env: { ...process.env, ...eligible } });
  equal(optionsCli.status, 1);
  const optionReport = profile.decodeRecord(framesOf(optionsCli.stdout.trim().split("\n")), "report");
  equal(optionReport.runtime.execArgv, ["--expose-gc"]);
  equal(optionReport.inventoryRecord, undefined);

  console.log(`復元済み予想workload性能検査の小fixture: ${conditions}条件 合格`);
} finally {
  fs.rmSync(directory, { recursive: true, force: true });
}
