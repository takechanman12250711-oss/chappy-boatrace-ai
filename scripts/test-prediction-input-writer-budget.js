"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const audit = require("./audit-prediction-input-writer-budget");
const repository = "takechanman12250711-oss/chappy-boatrace-ai";
const copy = value => structuredClone(value);
let conditions = 0;
function equal(actual, expected) { assert.deepEqual(actual, expected); conditions += 1; }
function ok(value) { assert.ok(value); conditions += 1; }
const iso = milliseconds => new Date(milliseconds).toISOString();
const at = value => Date.parse(`2026-11-26T${value}Z`);

function native(runId, jobId, name, workflow, head, started, ended) {
  const url = `https://github.com/${repository}/actions/runs/${runId}`;
  return { run: { id: runId, run_attempt: 1, repository: { full_name: repository }, path: workflow,
    head_sha: head, head_branch: "main", event: "push", html_url: url,
    created_at: iso(at("04:00:00")), status: "completed", conclusion: "failure" },
  job: { id: jobId, run_id: runId, run_attempt: 1, head_sha: head, name, status: "completed", conclusion: "success",
    started_at: iso(started), completed_at: iso(ended), html_url: `${url}/job/${jobId}`,
    run_url: `https://api.github.com/repos/${repository}/actions/runs/${runId}` } };
}

function writer(durationMs = 1583000, runId = 2001) {
  const start = at("08:00:00"), end = start + durationMs;
  const value = native(runId, runId + 10000, "collect", ".github/workflows/collect-results.yml", "a".repeat(40), start, end);
  value.job.steps = audit.WRITER_STEPS.map((name, index) => ({ name, number: index + 1,
    status: "completed", conclusion: "success", started_at: iso(start + Math.floor(durationMs * index / 6)),
    completed_at: iso(start + Math.floor(durationMs * (index + 1) / 6)) }));
  value.fetchJob = { ...copy(value.job), id: runId + 20000, name: "fetch_results",
    started_at: iso(at("07:50:00")), completed_at: iso(at("07:59:58")),
    html_url: `${value.run.html_url}/job/${runId + 20000}` };
  value.actualCheckout = { sha: "b".repeat(40), generatedAt: iso(at("07:59:00")), workflowBlob: "d".repeat(40) };
  value.coverage = { rawCount: 119, archiveCount: 94, archiveSourceBytes: 20000000000 };
  return value;
}

function fixture() {
  const start = at("05:00:00");
  const b = native(1001, 11001, "build", ".github/workflows/prediction-gap-report.yml", "e".repeat(40), start, start + 1055509);
  b.run.head_branch = "codex/baseline-workload-fixture"; b.run.event = "workflow_dispatch"; b.run.conclusion = "success";
  const dates = Array.from({ length: 119 }, (_, index) => iso(Date.UTC(2026, 7, 1) + index * 86400000).slice(0, 10).replaceAll("-", ""));
  const runtime = { nodeVersion: "v20.20.2", platform: "linux", execArgv: [], nodeOptionsPresent: false };
  const phases = ["capture", "check"].map((phase, index) => ({ event: "phase", phase,
    elapsedMs: index ? 472407.582547 : 472038.464021, runtime: copy(runtime),
    memoryAfter: { maxRssBytes: 3323551744, heapSizeLimitBytes: 4345298944 },
    result: index ? { dates, comparedCount: 119, status: "preserved" } : { dates, capturedCount: 119 } }));
  b.report = { version: "prediction-input-workload-profile-v1", kind: "report", status: "passed", retryCount: 0,
    originalUnchanged: true, startedAt: iso(start), finishedAt: iso(start + 1055509), elapsedMs: 1055509,
    limitMs: 1800000, runtime, execution: { runId: "1001", attempt: "1", sha: b.run.head_sha,
      workflow: "Build prediction gap report", job: "build", event: "workflow_dispatch", ref: `refs/heads/${b.run.head_branch}` },
    input: { head: b.run.head_sha, rawCount: 119, trackedRawCount: 119, archiveCount: 95, sourceBytes: 21099637945,
      archivedSourceBytes: 20506592738, comparisonDates: dates, fingerprintDigest: "f".repeat(64) },
    afterFingerprintDigest: "f".repeat(64), worker: { status: 0, signal: null, timedOut: false, events: phases },
    productionGuardEnabled: false, productionWriterBudgetProved: false };
  b.source = { ref: b.run.head_sha, generatedAt: iso(at("04:59:00")), inputRef: "f".repeat(40), inputGeneratedAt: iso(at("04:30:00")) };
  return { version: audit.INPUT_VERSION, repository, generatedAt: iso(at("14:00:00")),
    source: { ref: "c".repeat(40), generatedAt: iso(at("13:19:48")), workflowBlob: "d".repeat(40) },
    benchmark: b, writers: [writer()] };
}

const input = fixture();
const before = JSON.stringify(input);
const result = audit.auditPredictionInputWriterBudget(input);
equal(result.diagnosticGenerationSucceeded, true);
equal(result.diagnosticStatus, "generated");
equal(result.budgetStatus, "unproved");
equal(result.productionWriterBudgetProved, false);
equal(result.productionGuardEnabled, false);
equal(result.writers[0].workflowConclusion, "failure");
equal(result.writers[0].successfulTimingSample, true);
equal(result.writers[0].actualCheckoutDiffersMetadataHead, true);
equal(result.writers[0].actualCheckout.sha, "b".repeat(40));
equal(result.writers[0].metadataHead, "a".repeat(40));
equal(result.writers[0].observedWholeJobMs, 1583000);
equal(result.writers[0].preJobGapMs, 14400000);
equal(result.writers[0].fetchToCollectGapMs, 2000);
equal(result.writers[0].projection.addedCaptureCheckMs, 944446.046568);
equal(result.writers[0].projection.wholeDiagnosticMsNotAdded, 1055509);
ok(Math.abs(result.writers[0].projection.projectedWholeJobMs - 2527446.046568) < 0.000001);
equal(result.writers[0].projection.withinObservedBudget, false);
equal(result.writers[0].comparability.status, "different-observed-input");
equal(result.writers[0].comparability.observedCountsMatch, false);
equal(result.writers[0].comparability.dataEquivalenceProved, false);
equal(JSON.stringify(input), before);
const checkoutAdvances = fixture(); checkoutAdvances.writers[0].actualCheckout.generatedAt = iso(at("08:01:00"));
equal(audit.auditPredictionInputWriterBudget(checkoutAdvances).diagnosticGenerationSucceeded, true);

const two = fixture(); two.writers.push(writer(1677000, 2002));
const pair = audit.auditPredictionInputWriterBudget(two);
equal(pair.projectionSummary.successfulTimingSamples, 2);
equal(pair.projectionSummary.exceedsObservedProjectionCount, 2);
ok(Math.abs(pair.projectionSummary.maximumProjectedMs - 2621446.046568) < 0.000001);
const fits = fixture(); fits.writers = [writer(100000)];
const fitReport = audit.auditPredictionInputWriterBudget(fits);
equal(fitReport.writers[0].projection.withinObservedBudget, true);
equal(fitReport.productionWriterBudgetProved, false);
equal(fitReport.writers[0].projection.productionWriterBudgetProved, false);

const counts = fixture(); counts.writers[0].coverage = { rawCount: 119, archiveCount: 95, archiveSourceBytes: 20554698031 };
const countsReport = audit.auditPredictionInputWriterBudget(counts);
equal(countsReport.diagnosticGenerationSucceeded, true);
equal(countsReport.writers[0].comparability.observedCountsMatch, true);
equal(countsReport.writers[0].comparability.observedArchiveSourceBytesMatch, false);
equal(countsReport.writers[0].comparability.dataEquivalenceProved, false);
counts.writers[0].coverage.archiveSourceBytes = 20506592738;
equal(audit.auditPredictionInputWriterBudget(counts).writers[0].comparability.status, "unproved");
counts.writers[0].coverage = null;
equal(audit.auditPredictionInputWriterBudget(counts).writers[0].comparability.observedCountsMatch, null);
counts.writers[0].coverage = { rawCount: 0, archiveCount: 0, archiveSourceBytes: 0 };
equal(audit.auditPredictionInputWriterBudget(counts).writers[0].coverage.rawCount, 0);

const cancelled = fixture(); const cancelledJob = cancelled.writers[0].job;
cancelledJob.conclusion = "cancelled"; cancelledJob.steps[4].conclusion = "cancelled";
cancelledJob.steps[5] = { ...cancelledJob.steps[5], conclusion: "skipped", started_at: null, completed_at: null };
const cancelledReport = audit.auditPredictionInputWriterBudget(cancelled);
equal(cancelledReport.diagnosticGenerationSucceeded, true);
equal(cancelledReport.writers[0].writerStatus, "completed-unsuccessful");
equal(cancelledReport.writers[0].projection, null);
equal(cancelledReport.projectionSummary.minimumProjectedMs, null);
equal(cancelledReport.writers[0].jobConclusion, "cancelled");
const checkpoint = fixture(); const checkpointJob = checkpoint.writers[0].job;
checkpointJob.conclusion = "failure"; checkpointJob.steps[3].conclusion = "failure";
for (const step of checkpointJob.steps.slice(4)) Object.assign(step, { conclusion: "skipped", started_at: null, completed_at: null });
equal(audit.auditPredictionInputWriterBudget(checkpoint).writers[0].successfulTimingSample, false);
const running = fixture(); Object.assign(running.writers[0].job, { status: "in_progress", conclusion: null, completed_at: null });
running.writers[0].actualCheckout = null; running.writers[0].coverage = null; running.writers[0].fetchJob = null;
const pending = audit.auditPredictionInputWriterBudget(running);
equal(pending.diagnosticGenerationSucceeded, true);
equal(pending.writers[0].observedWholeJobMs, null);
equal(pending.writers[0].fetchToCollectGapMs, null);
equal(pending.writers[0].actualCheckout, null);
equal(pending.writers[0].projection, null);
equal(pending.projectionSummary.maximumProjectedMs, null);
const unknown = fixture(); unknown.writers[0].actualCheckout = null;
equal(audit.auditPredictionInputWriterBudget(unknown).writers[0].successfulTimingSample, false);

function reject(change) {
  const value = fixture(); change(value);
  const output = audit.auditPredictionInputWriterBudget(value);
  equal(output.diagnosticGenerationSucceeded, false);
  equal(output.productionWriterBudgetProved, false);
  equal(output.productionGuardEnabled, false);
  ok(output.errors.length > 0);
  equal(output.writers, []);
}
for (const change of [
  v => { v.version = "wrong"; }, v => { v.source.ref = "invalid"; },
  v => { v.generatedAt = null; }, v => { v.generatedAt = "2026-02-30T00:00:00Z"; },
  v => { v.writers[0].job.started_at = null; }, v => { v.writers[0].job.completed_at = null; },
  v => { v.writers[0].job.completed_at = iso(at("07:00:00")); },
  v => { v.writers[0].job.head_sha = "0".repeat(40); },
  v => { v.writers[0].job.run_id += 1; }, v => { v.writers[0].job.run_attempt += 1; },
  v => { v.writers[0].job.html_url += "/wrong"; }, v => { v.writers[0].run.path = "another.yml"; },
  v => { v.writers[0].job.steps.pop(); }, v => { v.writers[0].job.steps.push(copy(v.writers[0].job.steps[0])); },
  v => { v.writers[0].job.steps[0].started_at = null; },
  v => { v.writers[0].job.steps[1].completed_at = iso(at("12:00:00")); },
  v => { v.writers[0].actualCheckout.generatedAt = "not-a-time"; },
  v => { v.writers.push(copy(v.writers[0])); },
  v => { v.benchmark.report.status = "failed"; }, v => { v.benchmark.report.originalUnchanged = null; },
  v => { v.benchmark.report.runtime.execArgv = ["--expose-gc"]; },
  v => { v.benchmark.report.runtime.nodeOptionsPresent = true; },
  v => { v.benchmark.report.worker.events[0].runtime.nodeVersion = "v24.0.0"; },
  v => { v.benchmark.report.worker.status = null; }, v => { v.benchmark.report.worker.timedOut = true; },
  v => { v.benchmark.report.worker.events.pop(); },
  v => { v.benchmark.report.worker.events.push(copy(v.benchmark.report.worker.events[0])); },
  v => { v.benchmark.report.worker.events[0].elapsedMs = 0; },
  v => { v.benchmark.report.worker.events[1].result.comparedCount = 0; },
  v => { v.benchmark.report.input.comparisonDates[0] = "20260230"; },
  v => { v.benchmark.report.afterFingerprintDigest = "0".repeat(64); },
  v => { v.benchmark.report.elapsedMs = 944446; }, v => { v.benchmark.report.finishedAt = null; },
  v => { v.benchmark.report.execution.runId = "2000"; },
  v => { v.benchmark.job.head_sha = "0".repeat(40); },
  v => { v.benchmark.report.input.archivedSourceBytes = null; },
  v => { v.benchmark.report.productionGuardEnabled = true; },
  v => { v.benchmark.run.created_at = null; },
  v => { v.benchmark.job.started_at = null; },
  v => { v.benchmark.job.completed_at = null; },
  v => { v.benchmark.job.completed_at = iso(at("04:59:00")); },
  v => { v.benchmark.run.created_at = iso(at("05:01:00")); },
  v => { v.benchmark.report.startedAt = iso(at("04:00:00")); v.benchmark.report.finishedAt = iso(at("04:00:00") + 1055509); },
  v => { v.benchmark.report.startedAt = iso(at("06:00:00")); v.benchmark.report.finishedAt = iso(at("06:00:00") + 1055509); },
  v => { v.benchmark.source.generatedAt = iso(at("06:00:00")); },
  v => { v.benchmark.source.inputGeneratedAt = iso(at("06:00:00")); },
  v => { v.source.generatedAt = "2027-11-26T00:00:00Z"; },
  v => { v.generatedAt = "2099-01-01T00:00:00Z"; },
  v => { v.generatedAt = "2020-01-01T00:00:00Z"; },
  v => { v.generatedAt = iso(at("05:10:00")); v.source.generatedAt = iso(at("04:00:00")); },
  v => { v.writers[0].actualCheckout.generatedAt = "2027-11-26T00:00:00Z"; },
  v => { v.writers[0].actualCheckout.generatedAt = iso(at("08:05:00")); },
  v => {
    const w = v.writers[0]; w.job.conclusion = "cancelled";
    for (const step of w.job.steps) Object.assign(step, { conclusion: "skipped", started_at: null, completed_at: null });
    w.actualCheckout.generatedAt = iso(at("08:30:00"));
  },
  v => {
    const w = v.writers[0]; Object.assign(w.job, { status: "in_progress", conclusion: null, completed_at: null });
    w.actualCheckout.generatedAt = "2027-11-26T00:00:00Z";
  },
  v => {
    const w = v.writers[0]; Object.assign(w.job, { status: "in_progress", conclusion: null,
      started_at: iso(at("15:00:00")), completed_at: null }); w.actualCheckout = null;
  },
  v => { v.writers[0].job.completed_at = iso(at("15:00:00")); },
  v => {
    const w = v.writers[0], delta = 7 * 3600000;
    for (const key of ["started_at", "completed_at"]) {
      w.job[key] = iso(Date.parse(w.job[key]) + delta);
      for (const step of w.job.steps) step[key] = iso(Date.parse(step[key]) + delta);
    }
  },
  v => { v.writers[0].fetchJob.started_at = iso(at("15:00:00")); },
  v => { v.writers[0].fetchJob.started_at = null; },
  v => { Object.assign(v.writers[0].job, { status: "queued", started_at: null, completed_at: iso(at("15:00:00")) }); v.writers[0].actualCheckout = null; },
  v => { Object.assign(v.writers[0].job, { status: "in_progress", started_at: null }); v.writers[0].actualCheckout = null; }
]) reject(change);

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "writer-budget-test-"));
try {
  const file = path.join(temporary, "input.json");
  const bytes = JSON.stringify(input); fs.writeFileSync(file, bytes);
  const script = path.join(__dirname, "audit-prediction-input-writer-budget.js");
  const cli = spawnSync(process.execPath, [script, file], { encoding: "utf8" });
  equal(cli.status, 0);
  const cliReport = JSON.parse(cli.stdout);
  equal(cliReport.diagnosticGenerationSucceeded, true);
  equal(cliReport.productionWriterBudgetProved, false);
  equal(cliReport.projectionSummary.exceedsObservedProjectionCount, 1);
  equal(fs.readFileSync(file, "utf8"), bytes);
  const missing = spawnSync(process.execPath, [script], { encoding: "utf8" });
  equal(missing.status, 1);
  equal(JSON.parse(missing.stdout).productionGuardEnabled, false);
  fs.writeFileSync(file, "{bad");
  const bad = spawnSync(process.execPath, [script, file], { encoding: "utf8" });
  equal(bad.status, 1);
  equal(JSON.parse(bad.stdout).diagnosticGenerationSucceeded, false);
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }

console.log(`予想入力writer予算の保存証拠監査: ${conditions}条件 合格`);
