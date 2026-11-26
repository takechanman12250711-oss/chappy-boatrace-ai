"use strict";

// Diagnostic only. The existing workflow restores sources before this reader.
// It neither restores nor saves prediction files, and enables no production gate.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const v8 = require("node:v8");
const { execFileSync, spawnSync } = require("node:child_process");
const archive = require("./daily-prediction-source-archive");
const { fingerprint } = require("./benchmark-daily-prediction-input-baselines");
const { modifiedPredictionSourceDates } = require("./prepare-daily-prediction-git-save");

const TIMEOUT_MS = 30 * 60 * 1000;
const LOG_SCHEMA = "prediction-input-workload-log:v1";
const VERSION = "prediction-input-workload-profile-v1";
const digest = value => crypto.createHash("sha256").update(value).digest("hex");
const gitBlob = bytes => crypto.createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");

function remaining(deadline) {
  const value = deadline - Date.now();
  if (value <= 0) throw new Error("workload diagnostic deadline exceeded");
  return Math.min(value, 2147483647);
}

function git(root, args, deadline) {
  return execFileSync("git", ["--no-optional-locks", ...args], {
    cwd: root, encoding: "utf8", timeout: remaining(deadline), maxBuffer: 8 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"]
  }).trim();
}

function runtimeEvidence() {
  return { nodeVersion: process.version, platform: process.platform,
    execArgv: [...process.execArgv], nodeOptionsPresent: !!process.env.NODE_OPTIONS?.trim() };
}

function requireDefaultRuntime() {
  if (process.execArgv.length || process.env.NODE_OPTIONS?.trim()) {
    throw new Error("workload diagnostic requires default Node runtime options");
  }
}

function shouldRunRestoredWorkload(env = process.env) {
  return env.GITHUB_ACTIONS === "true" && env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
    env.GITHUB_WORKFLOW === "Build prediction gap report" && env.GITHUB_JOB === "build" &&
    typeof env.GITHUB_REF === "string" &&
    /^refs\/heads\/codex\/baseline-workload-[a-z0-9][a-z0-9-]*$/.test(env.GITHUB_REF);
}

function emitRecord(kind, record, emit) {
  const bytes = Buffer.from(JSON.stringify(record), "utf8");
  const header = { schema: LOG_SCHEMA, kind, bytes: bytes.length,
    parts: Math.ceil(bytes.length / 6000), sha256: digest(bytes) };
  emit(JSON.stringify({ ...header, event: "start" }));
  for (let index = 0; index < header.parts; index += 1) {
    emit(JSON.stringify({ ...header, event: "part", index,
      data: bytes.subarray(index * 6000, (index + 1) * 6000).toString("base64") }));
  }
  emit(JSON.stringify({ ...header, event: "complete" }));
  return header;
}

function decodeRecord(frames, kind) {
  const selected = frames.filter(frame => frame.schema === LOG_SCHEMA && frame.kind === kind);
  const first = selected[0];
  if (!first || first.event !== "start" || !Number.isSafeInteger(first.parts) ||
    first.parts < 1 || first.parts > 10000 || !Number.isSafeInteger(first.bytes) ||
    first.bytes < 1 || !/^[0-9a-f]{64}$/.test(first.sha256) || selected.length !== first.parts + 2) {
    throw new Error("incomplete workload record");
  }
  const chunks = [];
  for (let index = 0; index < selected.length; index += 1) {
    const frame = selected[index];
    if (frame.parts !== first.parts || frame.bytes !== first.bytes || frame.sha256 !== first.sha256) {
      throw new Error("mixed workload record");
    }
    if (index === 0) continue;
    if (index === selected.length - 1) {
      if (frame.event !== "complete") throw new Error("incomplete workload record");
      continue;
    }
    if (frame.event !== "part" || frame.index !== index - 1 || typeof frame.data !== "string") {
      throw new Error("unordered workload record");
    }
    const chunk = Buffer.from(frame.data, "base64");
    if (chunk.toString("base64") !== frame.data || chunk.length > 6000) {
      throw new Error("invalid workload record encoding");
    }
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.length !== first.bytes || digest(bytes) !== first.sha256) throw new Error("workload record digest mismatch");
  return JSON.parse(bytes.toString("utf8"));
}

function regularFile(file) {
  if (!fs.lstatSync(file).isFile()) throw new Error("workload input is not a regular file");
}

function gitState(root, deadline) {
  const index = path.resolve(root, git(root, ["rev-parse", "--git-path", "index"], deadline));
  return { head: git(root, ["rev-parse", "HEAD"], deadline),
    status: git(root, ["status", "--porcelain=v1", "--untracked-files=all"], deadline),
    index: fingerprint(index, deadline) };
}

function selectedDates(root, deadline) {
  return withTemporaryIndex(root, deadline, env => JSON.parse(execFileSync(process.execPath, [__filename, "--selection"], {
    cwd: root, input: JSON.stringify({ rootDirectory: root }), encoding: "utf8",
    timeout: remaining(deadline), maxBuffer: 1024 * 1024,
    env, stdio: ["pipe", "pipe", "pipe"]
  })));
}

function withTemporaryIndex(root, deadline, operation) {
  // The shared selector's git diff can refresh stat-cache entries even when
  // optional locks are disabled. Preserve its normal behavior and staged data
  // using a temporary index copy, never the checkout's original index.
  const source = path.resolve(root, git(root, ["rev-parse", "--git-path", "index"], deadline));
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-workload-index-"));
  try {
    const index = path.join(directory, "index");
    fs.copyFileSync(source, index);
    return operation({ ...process.env, GIT_OPTIONAL_LOCKS: "0", GIT_INDEX_FILE: index });
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function predictionIndexFingerprints(root, deadline) {
  const files = ["data/predictions/index.json", "data/predictions/index-manifest.json"];
  function visit(relative) {
    const directory = path.join(root, relative);
    if (!fs.lstatSync(directory).isDirectory()) throw new Error("prediction index shards must be a directory");
    for (const name of fs.readdirSync(directory).sort()) {
      const child = `${relative}/${name}`;
      if (fs.lstatSync(path.join(root, child)).isDirectory()) visit(child);
      else { regularFile(path.join(root, child)); files.push(child); }
    }
  }
  if (fs.existsSync(path.join(root, "data/predictions/index-shards"))) visit("data/predictions/index-shards");
  return Object.fromEntries(files.sort().map(relative => {
    const file = path.join(root, relative);
    if (fs.existsSync(file)) regularFile(file);
    return [relative, fingerprint(file, deadline)];
  }));
}

function inspectRestoredWorkload(rootDirectory, deadline = Infinity) {
  const root = fs.realpathSync(rootDirectory);
  const initial = gitState(root, deadline);
  const treeText = git(root, ["ls-tree", "-r", "-l", "HEAD", "--", "data/predictions"], deadline);
  const tree = new Map();
  for (const line of treeText.split("\n")) {
    const match = /^(\d+) blob ([0-9a-f]{40})\s+(\d+)\t(.+)$/.exec(line);
    if (match) tree.set(match[4], { mode: match[1], blob: match[2], bytes: Number(match[3]) });
  }
  const directory = path.join(root, "data", "predictions");
  const dates = fs.readdirSync(directory).filter(name => /^[0-9]{8}\.json$/.test(name))
    .map(name => name.slice(0, 8)).sort();
  if (!dates.length) throw new Error("workload has no prediction sources");
  const archiveDirectory = archive.archiveDirectoryFor(root);
  const names = fs.readdirSync(archiveDirectory);
  const metaDates = names.filter(name => /^[0-9]{8}\.meta\.json$/.test(name)).map(name => name.slice(0, 8)).sort();
  const gzipDates = names.filter(name => /^[0-9]{8}\.json\.gz$/.test(name)).map(name => name.slice(0, 8)).sort();
  if (!metaDates.length || JSON.stringify(metaDates) !== JSON.stringify(gzipDates)) {
    throw new Error("workload archive pairs are missing");
  }
  const metadata = new Map();
  for (const date of metaDates) {
    remaining(deadline);
    const file = archive.metadataPathFor(root, date);
    regularFile(file);
    const bytes = fs.readFileSync(file);
    const value = archive.validateMetadata(JSON.parse(bytes), date);
    const relative = `data/predictions/source-archives/${date}.meta.json`;
    const original = tree.get(relative);
    if (!original || original.mode !== "100644" || gitBlob(bytes) !== original.blob) {
      throw new Error(`workload metadata differs from checkout HEAD: ${date}`);
    }
    const gzipFile = archive.archivePathFor(root, date);
    regularFile(gzipFile);
    const gzip = fingerprint(gzipFile, deadline);
    const gzipHead = tree.get(`data/predictions/source-archives/${date}.json.gz`);
    if (!gzipHead || gzipHead.mode !== "100644" || gzip.bytes !== value.archiveBytes ||
      gzip.sha256 !== value.archiveSha256 || !dates.includes(date)) {
      throw new Error(`workload archive is invalid or not restored: ${date}`);
    }
    metadata.set(date, { metadata: value, metadataBlob: original.blob,
      metadataSha256: digest(bytes), gzipHeadBlob: gzipHead.blob, gzipFingerprint: gzip });
  }
  const records = dates.map(date => {
    remaining(deadline);
    if (archive.normalizeDate(date) !== date) throw new Error("invalid workload source date");
    const file = path.join(directory, `${date}.json`);
    regularFile(file);
    const source = fingerprint(file, deadline);
    const archived = metadata.get(date) || null;
    if (archived && (source.bytes !== archived.metadata.sourceBytes ||
      source.sha256 !== archived.metadata.sourceSha256)) {
      throw new Error(`workload source is not the restored archive: ${date}`);
    }
    return { date, source, headSource: tree.get(`data/predictions/${date}.json`) || null, archive: archived };
  });
  const modifiedDates = selectedDates(root, deadline);
  const final = gitState(root, deadline);
  if (JSON.stringify(initial) !== JSON.stringify(final)) {
    throw new Error("workload Git state changed during inventory");
  }
  const indexFiles = predictionIndexFingerprints(root, deadline);
  const stable = { git: final, records, modifiedDates, indexFiles };
  const sourceBytes = records.reduce((sum, entry) => sum + entry.source.bytes, 0);
  const maxSource = records.reduce((max, entry) => entry.source.bytes > max.bytes
    ? { date: entry.date, bytes: entry.source.bytes } : max, { date: null, bytes: 0 });
  return { version: VERSION, kind: "inventory", recordedAt: new Date().toISOString(),
    git: final, records, indexFiles, dates, modifiedDates, forcedIncludeDates: dates,
    comparisonDates: [...new Set([...modifiedDates, ...dates])].sort(),
    trackedRawCount: [...tree.keys()].filter(name => /^data\/predictions\/[0-9]{8}\.json$/.test(name)).length,
    rawCount: dates.length, archiveCount: metaDates.length, sourceBytes, maxSource,
    archivedSourceBytes: records.reduce((sum, entry) => sum + (entry.archive ? entry.source.bytes : 0), 0),
    fingerprintDigest: digest(JSON.stringify(stable)),
    preservationScope: "Daily raw sources, paired source archives, root prediction indexes, existing index-shards files, and Git HEAD/status/index; other derived reports are outside this fingerprint scope.",
    coverage: "All existing daily raw dates are forcibly included; this is a conservative diagnostic superset, not the production modified-only set." };
}

function memory() {
  const value = process.memoryUsage();
  return { heapUsedBytes: value.heapUsed, heapTotalBytes: value.heapTotal, rssBytes: value.rss,
    heapSizeLimitBytes: v8.getHeapStatistics().heap_size_limit,
    maxRssBytes: process.resourceUsage().maxRSS * 1024 };
}

function measuredPhase(name, operation) {
  const before = memory();
  const cpu = process.cpuUsage();
  const start = process.hrtime.bigint();
  fs.writeSync(1, JSON.stringify({ event: "phase-start", phase: name }) + "\n");
  const result = operation();
  const value = { event: "phase", phase: name, elapsedMs: Number(process.hrtime.bigint() - start) / 1e6,
    cpuMicroseconds: process.cpuUsage(cpu), memoryBefore: before, memoryAfter: memory(),
    runtime: runtimeEvidence(), result };
  fs.writeSync(1, JSON.stringify(value) + "\n");
  return result;
}

function worker(plan) {
  requireDefaultRuntime();
  const root = fs.realpathSync(plan.rootDirectory);
  if (git(root, ["rev-parse", "HEAD"], Infinity) !== plan.head || !Array.isArray(plan.dates) ||
    !plan.dates.length || plan.dates.some(date => typeof date !== "string" || !/^[0-9]{8}$/.test(date))) {
    throw new Error("invalid workload worker input");
  }
  const { capturePredictionInputBaselines } = require("./capture-daily-prediction-input-baselines");
  const { checkPredictionInputBaselines } = require("./check-daily-prediction-input-baselines");
  let snapshots;
  measuredPhase("capture", () => {
    snapshots = capturePredictionInputBaselines({ rootDirectory: root, all: true, includeDates: plan.dates });
    return { dates: Object.keys(snapshots).sort(), capturedCount: Object.keys(snapshots).length };
  });
  measuredPhase("check", () => checkPredictionInputBaselines({ rootDirectory: root, sourceBaselineSnapshots: snapshots }));
}

function runRestoredWorkloadBenchmark({ rootDirectory = path.resolve(__dirname, ".."),
  timeoutMs = TIMEOUT_MS, emit = () => {} } = {}) {
  const start = Date.now();
  const deadline = start + timeoutMs;
  const report = { version: VERSION, kind: "report", status: "failed",
    startedAt: new Date().toISOString(), limitMs: timeoutMs, retryCount: 0, runtime: runtimeEvidence(),
    execution: { runId: process.env.GITHUB_RUN_ID || null, attempt: process.env.GITHUB_RUN_ATTEMPT || null,
      sha: process.env.GITHUB_SHA || null, event: process.env.GITHUB_EVENT_NAME || null,
      workflow: process.env.GITHUB_WORKFLOW || null, job: process.env.GITHUB_JOB || null,
      ref: process.env.GITHUB_REF || null }, productionGuardEnabled: false,
    productionWriterBudgetProved: false,
    heapMetric: "Heap values are boundary observations, not transient peak heap. maxRssBytes is the guard child process OS high-water RSS." };
  let before;
  try {
    requireDefaultRuntime();
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > TIMEOUT_MS) throw new Error("invalid workload deadline");
    const root = fs.realpathSync(rootDirectory);
    before = inspectRestoredWorkload(root, deadline);
    report.inventoryRecord = emitRecord("inventory", before, emit);
    report.input = { head: before.git.head, rawCount: before.rawCount, trackedRawCount: before.trackedRawCount,
      archiveCount: before.archiveCount, modifiedDates: before.modifiedDates, comparisonDates: before.comparisonDates,
      sourceBytes: before.sourceBytes, archivedSourceBytes: before.archivedSourceBytes, maxSource: before.maxSource,
      fingerprintDigest: before.fingerprintDigest, indexFileCount: Object.keys(before.indexFiles).length,
      preservationScope: before.preservationScope, coverage: before.coverage };
    const output = withTemporaryIndex(root, deadline, env => spawnSync(process.execPath, [__filename, "--worker"], {
      cwd: root, encoding: "utf8", input: JSON.stringify({ rootDirectory: root, head: before.git.head,
        dates: before.forcedIncludeDates }), timeout: remaining(deadline), maxBuffer: 2 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"], env
    }));
    const events = [];
    report.worker = { status: output.status, signal: output.signal, timedOut: output.error?.code === "ETIMEDOUT",
      errorCode: output.error?.code || null, stderr: (output.stderr || "").slice(-4096), events };
    for (const line of (output.stdout || "").split(/\r?\n/).filter(Boolean)) {
      try { events.push(JSON.parse(line)); } catch { report.worker.invalidOutput = true; }
    }
    const phases = events.filter(event => event.event === "phase");
    const capture = phases[0];
    const check = phases[1];
    if (output.status !== 0 || report.worker.invalidOutput || phases.length !== 2 || capture.phase !== "capture" || check.phase !== "check" ||
      JSON.stringify(capture.result.dates) !== JSON.stringify(before.comparisonDates) ||
      capture.result.capturedCount !== before.comparisonDates.length ||
      JSON.stringify(check.result.dates) !== JSON.stringify(before.comparisonDates) ||
      check.result.comparedCount !== before.comparisonDates.length || check.result.status !== "preserved") {
      throw new Error("workload guard did not complete every declared date");
    }
    remaining(deadline);
    report.status = "passed";
  } catch (error) {
    report.error = error.message;
  } finally {
    if (before) {
      try {
        const after = inspectRestoredWorkload(rootDirectory, deadline);
        remaining(deadline);
        report.afterFingerprintDigest = after.fingerprintDigest;
        report.originalUnchanged = before.fingerprintDigest === after.fingerprintDigest;
      } catch (error) {
        report.originalUnchanged = null;
        report.originalVerificationError = error.message;
      }
      if (report.originalUnchanged !== true) {
        report.status = "failed";
        report.error = "workload preservation failed or is unverified";
      }
    }
    report.finishedAt = new Date().toISOString();
    report.elapsedMs = Date.now() - start;
  }
  return report;
}

function main() {
  if (process.argv.length === 3 && process.argv[2] === "--selection") {
    if (process.env.GIT_OPTIONAL_LOCKS !== "0") throw new Error("readonly Git selection environment required");
    const input = JSON.parse(fs.readFileSync(0, "utf8"));
    fs.writeSync(1, JSON.stringify(modifiedPredictionSourceDates(input.rootDirectory)));
    return;
  }
  if (process.argv.length === 3 && process.argv[2] === "--worker") {
    if (process.env.GIT_OPTIONAL_LOCKS !== "0") throw new Error("readonly Git worker environment required");
    return worker(JSON.parse(fs.readFileSync(0, "utf8")));
  }
  const write = line => fs.writeSync(1, line + "\n");
  if (process.argv.length !== 2 || !shouldRunRestoredWorkload()) {
    const report = { version: VERSION, kind: "report", status: "failed", error: "workload CLI requires the dedicated manual diagnostic branch context" };
    emitRecord("report", report, write);
    process.exitCode = 1;
    return;
  }
  const report = runRestoredWorkloadBenchmark({ emit: write });
  emitRecord("report", report, write);
  if (report.status !== "passed") process.exitCode = 1;
}

if (require.main === module) {
  try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
}

module.exports = { VERSION, LOG_SCHEMA, TIMEOUT_MS, emitRecord, decodeRecord,
  shouldRunRestoredWorkload, inspectRestoredWorkload, runRestoredWorkloadBenchmark };
