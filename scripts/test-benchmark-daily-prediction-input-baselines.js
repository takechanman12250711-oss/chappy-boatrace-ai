"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const crypto = require("node:crypto");
const { execFileSync, spawnSync } = require("node:child_process");
const { PLAN, TIMEOUT_MS, fingerprint, runBenchmark, runMeasuredChild, shouldRunArchivedBenchmark } =
  require("./benchmark-daily-prediction-input-baselines");

let conditions = 0;
function verify(condition, message) { assert.ok(condition, message); conditions += 1; }
const sha256 = raw => crypto.createHash("sha256").update(raw).digest("hex");
const gitBlob = raw => crypto.createHash("sha1").update(`blob ${raw.length}\0`).update(raw).digest("hex");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-baseline-fixture-"));
const file = relative => path.join(root, relative);
const git = args => execFileSync("git", ["--no-optional-locks", ...args], { cwd: root, encoding: "utf8" }).trim();
const dates = ["20240228", "20240229"];
const source = date => JSON.stringify({ date, predictions: [{ ticket: "2-3-4", result: null }],
  verificationPredictions: [], preserved: { nested: ["fixture", 17] } });

function writeArchive(date, text = source(date)) {
  const raw = Buffer.from(text);
  const gz = zlib.gzipSync(raw);
  const metadata = { schemaVersion: 1, format: "gzip-json", date,
    sourceFile: `${date}.json`, archiveFile: `${date}.json.gz`,
    sourceBytes: raw.length, archiveBytes: gz.length,
    sourceSha256: sha256(raw), archiveSha256: sha256(gz) };
  const meta = Buffer.from(JSON.stringify(metadata) + "\n");
  fs.writeFileSync(file(`data/predictions/source-archives/${date}.json.gz`), gz);
  fs.writeFileSync(file(`data/predictions/source-archives/${date}.meta.json`), meta);
  return { date, metadataBlob: gitBlob(meta), sourceBytes: raw.length, archiveBytes: gz.length,
    sourceSha256: metadata.sourceSha256, archiveSha256: metadata.archiveSha256 };
}

function plan(entries) { return { sourceRef: git(["rev-parse", "HEAD"]), dates: entries }; }
function run(input, timeoutMs) { return runBenchmark({ rootDirectory: root, plan: input, timeoutMs }); }

try {
  fs.mkdirSync(file("data/predictions/source-archives"), { recursive: true });
  fs.writeFileSync(file("data/predictions/index.json"), "{\"fixture\":true}\n");
  fs.writeFileSync(file("data/predictions/index-manifest.json"), "{}\n");
  const entries = dates.map(date => {
    fs.writeFileSync(file(`data/predictions/${date}.json`), source(date));
    return writeArchive(date);
  });
  git(["init", "--quiet"]);
  git(["add", "."]);
  git(["-c", "user.name=Fixture", "-c", "user.email=fixture@local.invalid", "commit", "--quiet", "-m", "Fixture only"]);
  const initialStatus = git(["status", "--porcelain=v1"]);
  const initialIndex = fingerprint(file(".git/index"));
  const expected = plan(entries);
  const report = run(expected);
  verify(report.status === "passed", JSON.stringify(report));
  verify(report.sourceRef === expected.sourceRef && report.checkoutHead === expected.sourceRef, "input and checkout refs are explicit");
  verify(report.sourceBytes === entries.reduce((sum, entry) => sum + entry.sourceBytes, 0), "source byte volume is exact");
  verify(JSON.stringify(report.dates) === JSON.stringify(dates), "both selected dates are measured");
  verify(report.originalUnchanged === true && report.fixtureUnchanged === true, "originals and derived inputs remain byte/index/status identical");
  verify(report.phases.restore.status === 0 && report.phases.guard.status === 0, "both independent children succeed");
  verify(report.phases.guard.phases.map(item => item.phase).join(",") === "capture,check", "capture then check in one fresh child");
  const [capture, check] = report.phases.guard.phases;
  verify(capture.result.capturedCount === 2 && check.result.comparedCount === 2 && check.result.status === "preserved", "all untracked restored dates are captured and compared");
  for (const measured of [...report.phases.restore.phases, ...report.phases.guard.phases]) {
    verify(Number.isFinite(measured.elapsedMs) && measured.elapsedMs >= 0, "elapsed milliseconds are observed");
    verify(measured.memoryAfter.maxRssBytes > 0 && measured.memoryAfter.heapUsedBytes > 0 &&
      measured.memoryAfter.heapSizeLimitBytes >= measured.memoryAfter.heapUsedBytes, "RSS and boundary heap observations exist");
    verify(measured.cpuMicroseconds.user >= 0 && measured.cpuMicroseconds.system >= 0, "phase CPU observations exist");
    verify(measured.runtime.nodeVersion === process.version && measured.runtime.execArgv.length === 0 &&
      measured.runtime.nodeOptionsPresent === false, "fresh child records unexpanded default Node runtime");
  }
  verify(report.limitMs === 300000 && report.retryCount === 0 && TIMEOUT_MS === 300000, "one shared five minute ceiling and no retries");
  verify(report.runtime.execArgv.length === 0 && report.runtime.nodeOptionsPresent === false,
    "parent runtime also records no injected Node options");
  verify(report.productionGuardEnabled === false && /unverified/.test(report.scope) && /not peak heap/.test(report.heapMetric), "sample is not a production/peak-heap claim");
  verify(git(["status", "--porcelain=v1"]) === initialStatus &&
    JSON.stringify(fingerprint(file(".git/index"))) === JSON.stringify(initialIndex), "parent Git index is never refreshed or staged");

  const single = run(plan([entries[1]]));
  verify(single.status === "passed" && single.phases.guard.phases[1].result.comparedCount === 1, "explicit single-date plan does not silently add history");
  const validEnv = { GITHUB_ACTIONS: "true", GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_WORKFLOW: "Check Chappy AI Charter", GITHUB_JOB: "load-performance" };
  verify(shouldRunArchivedBenchmark(validEnv), "only the existing charter manual performance job opts in");
  for (const key of Object.keys(validEnv)) {
    verify(!shouldRunArchivedBenchmark({ ...validEnv, [key]: "different" }), `${key} must match`);
    const missing = { ...validEnv }; delete missing[key];
    verify(!shouldRunArchivedBenchmark(missing), `${key} is mandatory`);
  }
  for (const workflow of ["Collect official race results", "Collect race predictions", ""]) {
    verify(!shouldRunArchivedBenchmark({ ...validEnv, GITHUB_WORKFLOW: workflow }), "manual collectors never run the real-data benchmark");
  }
  verify(!shouldRunArchivedBenchmark({ ...validEnv, GITHUB_EVENT_NAME: "pull_request" }), "normal pull request CI remains fixture-only");
  verify(!shouldRunArchivedBenchmark({ ...validEnv, GITHUB_EVENT_NAME: "push" }), "normal push CI remains fixture-only");
  verify(PLAN.dates.map(item => item.date).join(",") === "20261124,20261125" &&
    PLAN.dates.reduce((sum, item) => sum + item.sourceBytes, 0) === 506008830, "real-data plan is frozen, not clock-selected");
  verify(Object.isFrozen(PLAN) && Object.isFrozen(PLAN.dates) && PLAN.dates.every(Object.isFrozen), "real-data plan cannot be edited by a caller");

  const previousNodeOptions = process.env.NODE_OPTIONS;
  try {
    for (const options of ["--max-old-space-size=4096", " "]) {
      process.env.NODE_OPTIONS = options;
      const rejectedRuntime = run(expected);
      verify(rejectedRuntime.status === "failed" && rejectedRuntime.runtime.nodeOptionsPresent === true &&
        Object.keys(rejectedRuntime.phases).length === 0 && !Object.hasOwn(rejectedRuntime.runtime, "nodeOptions") &&
        (!options.trim() || !JSON.stringify(rejectedRuntime).includes(options)),
      "nonempty NODE_OPTIONS is rejected before children without exposing its value");
    }
  } finally {
    if (previousNodeOptions === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = previousNodeOptions;
  }
  process.execArgv.push("--max-old-space-size=512");
  try {
    const rejectedRuntime = run(expected);
    verify(rejectedRuntime.status === "failed" && rejectedRuntime.runtime.execArgv.length === 1 &&
      Object.keys(rejectedRuntime.phases).length === 0, "nonempty execArgv rejects an unverified runtime before either child");
  } finally { process.execArgv.pop(); }

  for (const invalid of [
    { ...expected, sourceRef: "main" },
    { ...expected, dates: [] },
    { ...expected, dates: [...entries, ...entries] },
    { ...expected, dates: [entries[0], entries[0]] },
    { ...expected, dates: [{ ...entries[0], date: "../20240228" }] },
    { ...expected, dates: [{ ...entries[0], metadataBlob: "0".repeat(40) }] },
    { ...expected, dates: [{ ...entries[0], sourceBytes: entries[0].sourceBytes + 1 }] },
    { ...expected, dates: [{ ...entries[0], archiveSha256: "0".repeat(64) }] }
  ]) {
    const failed = run(invalid);
    verify(failed.status === "failed" && Object.keys(failed.phases).length === 0 && failed.retryCount === 0, "bad input stops before either child");
  }
  for (const timeout of [0, -1, 300001, 1.5]) {
    verify(run(expected, timeout).status === "failed", "invalid deadline cannot expand the execution ceiling");
  }
  const expired = run(expected, 1);
  verify(expired.status === "failed" && expired.retryCount === 0, "expired total budget never becomes success");

  fs.appendFileSync(file("data/predictions/source-archives/20240228.json.gz"), "x");
  const corrupt = run(expected);
  verify(corrupt.status === "failed" && Object.keys(corrupt.phases).length === 0, "archive byte/hash mismatch stops before restoration");
  writeArchive(dates[0]);
  const badJson = writeArchive(dates[0], "{broken JSON");
  const restoreFailure = run(plan([badJson]));
  verify(restoreFailure.status === "failed" && restoreFailure.phases.restore.status !== 0 &&
    !restoreFailure.phases.guard && restoreFailure.originalUnchanged === true, "restoration failure is preserved and guard is not launched");
  const nonFinite = writeArchive(dates[0], '{"date":"20240228","predictions":[],"invalid":1e999}');
  const guardFailure = run(plan([nonFinite]));
  verify(guardFailure.status === "failed" && guardFailure.phases.restore.status === 0 &&
    guardFailure.phases.guard.status !== 0 && guardFailure.originalUnchanged === true, "capture failure is reported without false preservation success");
  writeArchive(dates[0]);

  const childFailure = runMeasuredChild(["-e", 'console.log(JSON.stringify({phase:"partial"}));process.exit(7)'],
    { cwd: root, deadline: Date.now() + 3000 });
  verify(childFailure.status === 7 && childFailure.phases[0].phase === "partial" && !childFailure.timedOut, "child exit and partial evidence survive");
  const timedOut = runMeasuredChild(["-e", "while (true) {}"], { cwd: root, deadline: Date.now() + 100 });
  verify(timedOut.status !== 0 && timedOut.timedOut && timedOut.errorCode === "ETIMEDOUT", "one hung child is killed and not retried");
  const alreadyExpired = runMeasuredChild(["-e", "process.exit(0)"], { cwd: root, deadline: Date.now() - 1 });
  verify(alreadyExpired.timedOut && alreadyExpired.errorCode === "DEADLINE", "expired budget never launches a child");
  const beforeUnsafe = fingerprint(file(`data/predictions/${dates[0]}.json`));
  const unsafeWorker = spawnSync(process.execPath, [path.join(__dirname, "benchmark-daily-prediction-input-baselines.js"),
    "--worker", "restore", root, "invalid"], { cwd: root, encoding: "utf8" });
  verify(unsafeWorker.status !== 0 && JSON.stringify(fingerprint(file(`data/predictions/${dates[0]}.json`))) ===
    JSON.stringify(beforeUnsafe), "private worker refuses the caller checkout before restoration");
  verify(git(["status", "--porcelain=v1"]) === initialStatus &&
    JSON.stringify(fingerprint(file(".git/index"))) === JSON.stringify(initialIndex), "every failure leaves the original fixture checkout unchanged");
  console.log(`baseline benchmark fixture tests: ${conditions} conditions passed (real archives not executed)`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
