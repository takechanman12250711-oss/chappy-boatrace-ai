"use strict";

// Bounded diagnosis of two frozen archives, not a production guard or a
// full-history performance gate. Original checkout files are read only.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const v8 = require("node:v8");
const { spawnSync, execFileSync } = require("node:child_process");
const archive = require("./daily-prediction-source-archive");

const TIMEOUT_MS = 300000;
const PLAN = Object.freeze({
  sourceRef: "1a04be31ec2baff4fd4ddf775ec79cbf5a9d09f0",
  dates: Object.freeze([
    Object.freeze({ date: "20261124", metadataBlob: "08718ee119df23fb5afdfdf5f9f0a2f5478699d8",
      sourceBytes: 242834758, archiveBytes: 11322200,
      sourceSha256: "652fa0d48cc432e51c28bd3752a1d0f5763efb90457a84e64e1ff8fa03567701",
      archiveSha256: "e4785a681cc7b0b16a4fec2755e77d6d240fe252d73056769fb2b54eabedebce" }),
    Object.freeze({ date: "20261125", metadataBlob: "7e4c7c6e89e5cd7c41ff7aaeedf81a71c88181bb",
      sourceBytes: 263174072, archiveBytes: 12472885,
      sourceSha256: "921dbd0fa785e258925b0d0df5eeeb4388fc3bed4f6e35f46b98a15c65f8f450",
      archiveSha256: "31d9587da0f6389206f76cfb343937dd2e82af224db8c3ddd346f2640675a2c3" })
  ])
});

function remainingTime(deadline) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) throw new Error("benchmark total deadline exceeded");
  return Math.min(remaining, 2147483647);
}

function git(root, args, deadline = Infinity) {
  return execFileSync("git", ["--no-optional-locks", ...args], {
    cwd: root, encoding: "utf8", timeout: remainingTime(deadline), stdio: ["ignore", "pipe", "pipe"]
  }).trim();
}

function fingerprint(file, deadline = Infinity) {
  let descriptor;
  try {
    descriptor = fs.openSync(file, "r");
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
  try {
    const hash = crypto.createHash("sha256");
    const buffer = Buffer.alloc(65536);
    let bytes = 0;
    let count;
    while ((count = fs.readSync(descriptor, buffer, 0, buffer.length, null))) {
      remainingTime(deadline);
      hash.update(buffer.subarray(0, count));
      bytes += count;
    }
    return { bytes, sha256: hash.digest("hex") };
  } finally {
    fs.closeSync(descriptor);
  }
}

function inspectCheckout(root, dates, deadline = Infinity) {
  const files = ["data/predictions/index.json", "data/predictions/index-manifest.json",
    ...dates.flatMap(date => [
      `data/predictions/${date}.json`,
      `data/predictions/source-archives/${date}.meta.json`,
      `data/predictions/source-archives/${date}.json.gz`
    ])];
  const gitIndex = path.resolve(root, git(root, ["rev-parse", "--git-path", "index"], deadline));
  return {
    head: git(root, ["rev-parse", "HEAD"], deadline),
    status: git(root, ["status", "--porcelain=v1", "--untracked-files=all"], deadline),
    gitIndex: fingerprint(gitIndex, deadline),
    files: Object.fromEntries(files.map(file => [file, fingerprint(path.join(root, file), deadline)]))
  };
}

function validatePlan(root, plan, deadline) {
  if (!plan || !/^[a-f0-9]{40}$/.test(plan.sourceRef) || !Array.isArray(plan.dates) ||
    plan.dates.length < 1 || plan.dates.length > 3) throw new Error("benchmark input plan is invalid");
  const dates = new Set();
  for (const entry of plan.dates) {
    remainingTime(deadline);
    const date = entry?.date;
    if (typeof date !== "string" || !/^\d{8}$/.test(date) ||
      archive.normalizeDate(date) !== date || dates.has(date)) throw new Error("benchmark date is invalid");
    dates.add(date);
    const raw = fs.readFileSync(archive.metadataPathFor(root, date));
    const blob = crypto.createHash("sha1").update(`blob ${raw.length}\0`).update(raw).digest("hex");
    if (blob !== entry.metadataBlob) throw new Error(`benchmark metadata changed: ${date}`);
    const metadata = archive.validateMetadata(JSON.parse(raw), date);
    for (const field of ["sourceBytes", "sourceSha256", "archiveBytes", "archiveSha256"]) {
      if (metadata[field] !== entry[field]) throw new Error(`benchmark metadata plan mismatch: ${date}`);
    }
    const actual = fingerprint(archive.archivePathFor(root, date), deadline);
    if (actual?.bytes !== entry.archiveBytes || actual.sha256 !== entry.archiveSha256) {
      throw new Error(`benchmark archive changed: ${date}`);
    }
  }
  return [...dates].sort();
}

function runtimeEvidence() {
  return { nodeVersion: process.version, execArgv: [...process.execArgv],
    nodeOptionsPresent: Boolean(process.env.NODE_OPTIONS) };
}

function requireDefaultRuntime() {
  const runtime = runtimeEvidence();
  if (runtime.nodeOptionsPresent || runtime.execArgv.length) {
    throw new Error("benchmark requires default Node runtime without NODE_OPTIONS or execArgv");
  }
  return runtime;
}

function memory() {
  const usage = process.memoryUsage();
  return { heapUsedBytes: usage.heapUsed, heapTotalBytes: usage.heapTotal,
    rssBytes: usage.rss, heapSizeLimitBytes: v8.getHeapStatistics().heap_size_limit,
    maxRssBytes: process.resourceUsage().maxRSS * (process.platform === "darwin" ? 1 : 1024) };
}

function phase(name, operation) {
  const runtime = requireDefaultRuntime();
  const before = memory();
  const cpu = process.cpuUsage();
  const start = process.hrtime.bigint();
  const result = operation();
  const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
  const cpuUsage = process.cpuUsage(cpu);
  console.log(JSON.stringify({ phase: name, elapsedMs, cpuMicroseconds: cpuUsage, runtime,
    memoryBefore: before, memoryAfter: memory(), result }));
  return result;
}

function worker(mode, root, nonce) {
  requireDefaultRuntime();
  const canonical = fs.realpathSync(root);
  if (canonical !== path.resolve(root) || path.dirname(canonical) !== fs.realpathSync(os.tmpdir()) ||
    !path.basename(canonical).startsWith("chappy-baseline-benchmark-")) throw new Error("invalid benchmark worker directory");
  const marker = JSON.parse(fs.readFileSync(path.join(root, ".benchmark-worker.json"), "utf8"));
  if (marker.root !== canonical || marker.nonce !== nonce || !Array.isArray(marker.dates) ||
    marker.dates.length < 1 || marker.dates.length > 3 ||
    marker.dates.some(date => typeof date !== "string" || !/^\d{8}$/.test(date) || archive.normalizeDate(date) !== date)) {
    throw new Error("invalid benchmark worker marker");
  }
  const dates = marker.dates;
  if (mode === "restore") {
    phase("restore", () => dates.map(date => {
      const result = archive.restorePredictionSource({ rootDirectory: root, date });
      if (result.status !== "restored") throw new Error(`benchmark archive missing: ${date}`);
      return { date, sourceBytes: result.sourceBytes, archiveBytes: result.archiveBytes };
    }));
    return;
  }
  if (mode !== "guard") throw new Error("unknown benchmark worker");
  const { capturePredictionInputBaselines } = require("./capture-daily-prediction-input-baselines");
  const { checkPredictionInputBaselines } = require("./check-daily-prediction-input-baselines");
  let snapshots;
  phase("capture", () => {
    snapshots = capturePredictionInputBaselines({ rootDirectory: root, all: true, includeDates: dates });
    return { dates: Object.keys(snapshots).sort(), capturedCount: Object.keys(snapshots).length };
  });
  phase("check", () => checkPredictionInputBaselines({ rootDirectory: root, sourceBaselineSnapshots: snapshots }));
}

function runMeasuredChild(args, { cwd, deadline }) {
  const remaining = deadline - Date.now();
  if (remaining <= 0) return { status: null, signal: null, timedOut: true, errorCode: "DEADLINE", phases: [] };
  const start = Date.now();
  const result = spawnSync(process.execPath, args, { cwd, encoding: "utf8", timeout: remaining,
    maxBuffer: 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  const phases = [];
  for (const line of (result.stdout || "").split(/\r?\n/).filter(Boolean)) {
    try { phases.push(JSON.parse(line)); } catch { /* Non-JSON child output is never a passing phase. */ }
  }
  return { status: result.status, signal: result.signal, timedOut: result.error?.code === "ETIMEDOUT",
    errorCode: result.error?.code || null, elapsedMs: Date.now() - start,
    stderr: (result.stderr || "").slice(-4096), phases };
}

function shouldRunArchivedBenchmark(env = process.env) {
  return env.GITHUB_ACTIONS === "true" && env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
    env.GITHUB_WORKFLOW === "Check Chappy AI Charter" && env.GITHUB_JOB === "load-performance";
}

function runBenchmark({ rootDirectory = path.resolve(__dirname, ".."), plan = PLAN,
  timeoutMs = TIMEOUT_MS } = {}) {
  const startedAt = new Date().toISOString();
  const start = Date.now();
  const report = { version: "prediction-input-baseline-benchmark-v1", startedAt,
    status: "failed", nodeVersion: process.version, platform: process.platform,
    runtime: runtimeEvidence(),
    sourceRef: plan?.sourceRef, plan, limitMs: timeoutMs, retryCount: 0,
    execution: { githubRunId: process.env.GITHUB_RUN_ID || null,
      githubRunAttempt: process.env.GITHUB_RUN_ATTEMPT || null,
      githubRepository: process.env.GITHUB_REPOSITORY || null,
      githubSha: process.env.GITHUB_SHA || null, githubEventName: process.env.GITHUB_EVENT_NAME || null,
      githubWorkflow: process.env.GITHUB_WORKFLOW || null, githubJob: process.env.GITHUB_JOB || null },
    heapMetric: "Boundary observations; maxRssBytes is process peak RSS, not peak heap.",
    scope: "Frozen archive sample only; full restored/modified union and production gate remain unverified.",
    productionGuardEnabled: false, phases: {} };
  let temporary;
  let before;
  let dates;
  const deadline = start + timeoutMs;
  try {
    requireDefaultRuntime();
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > TIMEOUT_MS) throw new Error("invalid benchmark deadline");
    dates = validatePlan(rootDirectory, plan, deadline);
    report.dates = dates;
    report.sourceBytes = plan.dates.reduce((sum, entry) => sum + entry.sourceBytes, 0);
    before = inspectCheckout(rootDirectory, dates, deadline);
    report.checkoutHead = before.head;
    report.originalBefore = before;
    temporary = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-baseline-benchmark-"));
    const nonce = crypto.randomUUID();
    fs.writeFileSync(path.join(temporary, ".benchmark-worker.json"),
      JSON.stringify({ root: fs.realpathSync(temporary), nonce, dates }), { flag: "wx", mode: 0o600 });
    fs.mkdirSync(archive.archiveDirectoryFor(temporary), { recursive: true });
    for (const date of dates) {
      for (const file of [archive.archivePathFor(rootDirectory, date), archive.metadataPathFor(rootDirectory, date)]) {
        remainingTime(deadline);
        fs.copyFileSync(file, path.join(archive.archiveDirectoryFor(temporary), path.basename(file)));
      }
    }
    git(temporary, ["init", "--quiet"], deadline);
    git(temporary, ["-c", "user.name=Benchmark fixture", "-c", "user.email=fixture@local.invalid",
      "commit", "--quiet", "--allow-empty", "-m", "Isolated derived benchmark fixture"], deadline);
    const restore = runMeasuredChild([__filename, "--worker", "restore", temporary, nonce], { cwd: temporary, deadline });
    report.phases.restore = restore;
    if (restore.status !== 0 || restore.phases.length !== 1 || restore.phases[0].phase !== "restore") {
      throw new Error("benchmark restore child did not complete");
    }
    const sourceBefore = Object.fromEntries(dates.map(date => [date, fingerprint(archive.sourcePathFor(temporary, date), deadline)]));
    for (const entry of plan.dates) {
      if (sourceBefore[entry.date]?.bytes !== entry.sourceBytes || sourceBefore[entry.date].sha256 !== entry.sourceSha256) {
        throw new Error(`benchmark restored source mismatch: ${entry.date}`);
      }
    }
    const fixtureBefore = inspectCheckout(temporary, dates, deadline);
    const guard = runMeasuredChild([__filename, "--worker", "guard", temporary, nonce], { cwd: temporary, deadline });
    report.phases.guard = guard;
    report.fixtureBefore = fixtureBefore;
    report.fixtureAfter = inspectCheckout(temporary, dates, deadline);
    report.fixtureUnchanged = JSON.stringify(report.fixtureBefore) === JSON.stringify(report.fixtureAfter);
    const capture = guard.phases.find(item => item.phase === "capture");
    const check = guard.phases.find(item => item.phase === "check");
    if (guard.status !== 0 || guard.phases.length !== 2 ||
      JSON.stringify(capture?.result?.dates) !== JSON.stringify(dates) ||
      JSON.stringify(check?.result?.dates) !== JSON.stringify(dates) ||
      check.result.comparedCount !== dates.length || check.result.status !== "preserved" ||
      !report.fixtureUnchanged) throw new Error("benchmark guard child or preservation check failed");
    if (Date.now() > deadline) throw new Error("benchmark total deadline exceeded");
    report.status = "passed";
  } catch (error) {
    report.error = error.message;
  } finally {
    if (before) {
      try {
        report.originalAfter = inspectCheckout(rootDirectory, dates, deadline);
        report.originalUnchanged = JSON.stringify(before) === JSON.stringify(report.originalAfter);
      } catch (error) {
        report.originalUnchanged = null;
        report.originalVerificationError = error.message;
      }
      if (report.originalUnchanged !== true) {
        report.status = "failed";
        report.error = report.originalUnchanged === false
          ? "benchmark original checkout changed" : "benchmark original checkout preservation is unverified";
      }
    }
    if (temporary) fs.rmSync(temporary, { recursive: true, force: true });
    report.finishedAt = new Date().toISOString();
    report.elapsedMs = Date.now() - start;
  }
  return report;
}

function main() {
  if (process.argv[2] === "--worker" && process.argv.length === 6) return worker(process.argv[3], process.argv[4], process.argv[5]);
  if (process.argv.length !== 2) throw new Error("benchmark CLI accepts no arguments");
  const report = runBenchmark();
  console.log(JSON.stringify(report));
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `\nBaseline archive sample benchmark: ${report.status}; ${report.elapsedMs} ms; ${report.sourceBytes || 0} source bytes.\n` +
      `Input ref: ${report.sourceRef}; checkout: ${report.checkoutHead || "unverified"}. Full production gate: unverified. See JSON in job log.\n`);
  }
  if (report.status !== "passed") process.exitCode = 1;
}

if (require.main === module) main();

module.exports = { PLAN, TIMEOUT_MS, fingerprint, runBenchmark, runMeasuredChild, shouldRunArchivedBenchmark };
