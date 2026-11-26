"use strict";

// Offline only: node scripts/audit-prediction-input-writer-budget.js evidence.json
// Input version: prediction-input-writer-budget-evidence-v1
// { version:"prediction-input-writer-budget-evidence-v1", repository, generatedAt,
//   source:{ref,generatedAt,workflowBlob},
//   benchmark:{run,job,report,source:{ref,generatedAt,inputRef,inputGeneratedAt}},
//   writers:[{run,job,fetchJob:null|nativeJob,
//     actualCheckout:null|{sha,generatedAt,workflowBlob},
//     coverage:null|{rawCount,archiveCount,archiveSourceBytes}}] }
// run/job are saved native GitHub metadata, not workflow-wide durations.
// The caller must obtain and authenticate those saved records independently.
// This reader never calls an API, restores sources, matches results or writes.
// A cross-run sum is a scenario, even with equal coverage or a sum below30min.
const fs = require("node:fs");

const REPOSITORY = "takechanman12250711-oss/chappy-boatrace-ai";
const VERSION = "prediction-input-writer-budget-audit-v1";
const INPUT_VERSION = "prediction-input-writer-budget-evidence-v1";
const JOB_LIMIT_MS = 30 * 60 * 1000;
const WRITER_PATH = ".github/workflows/collect-results.yml";
const BENCHMARK_PATH = ".github/workflows/prediction-gap-report.yml";
const WRITER_STEPS = Object.freeze([
  "Checkout repository", "Setup Node.js", "Download acquired official results",
  "Verify and apply official source checkpoint", "Collect official results",
  "Save official results before calibration"
]);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const requireValue = (value, message) => { if (!value) throw new Error(message); };
const id = value => Number.isSafeInteger(value) && value > 0;
const sha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);
const digest = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const positive = value => typeof value === "number" && Number.isFinite(value) && value > 0;

function timestamp(value, label) {
  requireValue(typeof value === "string" &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|\+00:00)$/.test(value), `${label}: UTC timestamp required`);
  const parsed = Date.parse(value);
  requireValue(Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 19) === value.slice(0, 19), `${label}: invalid timestamp`);
  return parsed;
}

function sourceRef(value, label) {
  requireValue(object(value) && sha(value.ref), `${label}: source ref required`);
  timestamp(value.generatedAt, `${label}.generatedAt`);
  return { ref: value.ref, generatedAt: value.generatedAt };
}

function nativeIdentity(run, job, workflowPath, jobName) {
  requireValue(object(run) && object(job) && id(run.id) && id(job.id), "native run/job IDs required");
  requireValue(run.repository?.full_name === REPOSITORY && run.path === workflowPath, "native repository/workflow mismatch");
  requireValue(job.run_id === run.id && job.name === jobName, "native job/run mismatch");
  requireValue(id(run.run_attempt) && job.run_attempt === run.run_attempt, "native attempt mismatch");
  requireValue(sha(run.head_sha) && job.head_sha === run.head_sha, "native metadata head mismatch");
  const url = `https://github.com/${REPOSITORY}/actions/runs/${run.id}`;
  requireValue(run.html_url === url && job.html_url === `${url}/job/${job.id}` &&
    job.run_url === `https://api.github.com/repos/${REPOSITORY}/actions/runs/${run.id}`, "native run/job URL mismatch");
  return { runId: run.id, jobId: job.id, attempt: run.run_attempt,
    metadataHead: run.head_sha, runUrl: run.html_url, jobUrl: job.html_url,
    workflowStatus: run.status, workflowConclusion: run.conclusion ?? null,
    jobStatus: job.status, jobConclusion: job.conclusion ?? null };
}

function defaultRuntime(value, label) {
  requireValue(object(value) && /^v20\.\d+\.\d+$/.test(value.nodeVersion) && value.platform === "linux" &&
    Array.isArray(value.execArgv) && value.execArgv.length === 0 && value.nodeOptionsPresent === false,
  `${label}: default Node20/Linux evidence required`);
}

function benchmarkEvidence(value, observedAt) {
  requireValue(object(value), "benchmark evidence required");
  const identity = nativeIdentity(value.run, value.job, BENCHMARK_PATH, "build");
  const report = value.report;
  requireValue(value.run.event === "workflow_dispatch" &&
    /^codex\/baseline-workload-[a-z0-9][a-z0-9-]*$/.test(value.run.head_branch || ""), "benchmark manual branch mismatch");
  requireValue(value.run.status === "completed" && value.run.conclusion === "success" &&
    value.job.status === "completed" && value.job.conclusion === "success", "benchmark job is not successful and complete");
  requireValue(object(report) && report.version === "prediction-input-workload-profile-v1" && report.kind === "report" &&
    report.status === "passed" && report.retryCount === 0 && report.originalUnchanged === true, "benchmark is incomplete or preservation unproved");
  defaultRuntime(report.runtime, "benchmark parent");
  const execution = report.execution;
  requireValue(object(execution) && execution.runId === String(identity.runId) && execution.attempt === String(identity.attempt) &&
    execution.sha === identity.metadataHead && execution.workflow === "Build prediction gap report" && execution.job === "build" &&
    execution.event === "workflow_dispatch" && execution.ref === `refs/heads/${value.run.head_branch}`, "benchmark execution identity mismatch");
  const input = report.input;
  requireValue(object(input) && input.head === identity.metadataHead && id(input.rawCount) &&
    id(input.trackedRawCount) && id(input.archiveCount) && input.archiveCount <= input.rawCount &&
    positive(input.sourceBytes) && positive(input.archivedSourceBytes) && input.archivedSourceBytes <= input.sourceBytes &&
    Array.isArray(input.comparisonDates) && input.comparisonDates.length === input.rawCount &&
    input.comparisonDates.every(date => typeof date === "string" && /^\d{8}$/.test(date)) &&
    same(input.comparisonDates, [...new Set(input.comparisonDates)].sort()), "benchmark date coverage is incomplete");
  for (const date of input.comparisonDates) timestamp(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T00:00:00Z`, "benchmark source date");
  requireValue(digest(input.fingerprintDigest) && report.afterFingerprintDigest === input.fingerprintDigest, "benchmark fingerprint mismatch");
  const worker = report.worker;
  requireValue(object(worker) && worker.status === 0 && worker.signal === null && worker.timedOut === false &&
    !worker.invalidOutput && Array.isArray(worker.events), "benchmark guard child incomplete");
  const phases = worker.events.filter(event => event.event === "phase");
  requireValue(phases.length === 2 && phases[0].phase === "capture" && phases[1].phase === "check", "benchmark guard phases missing or duplicated");
  for (const phase of phases) {
    defaultRuntime(phase.runtime, `benchmark ${phase.phase}`);
    requireValue(phase.runtime.nodeVersion === report.runtime.nodeVersion && positive(phase.elapsedMs) &&
      positive(phase.memoryAfter?.maxRssBytes) && positive(phase.memoryAfter?.heapSizeLimitBytes), "benchmark phase metrics incomplete");
    requireValue(same(phase.result?.dates, input.comparisonDates), "benchmark phase date mismatch");
  }
  requireValue(phases[0].result.capturedCount === input.comparisonDates.length &&
    phases[1].result.comparedCount === input.comparisonDates.length && phases[1].result.status === "preserved", "benchmark compared count incomplete");
  const guardMs = phases.reduce((sum, phase) => sum + phase.elapsedMs, 0);
  const started = timestamp(report.startedAt, "benchmark.startedAt");
  const finished = timestamp(report.finishedAt, "benchmark.finishedAt");
  const runCreated = timestamp(value.run.created_at, "benchmark run.created_at");
  const jobStarted = timestamp(value.job.started_at, "benchmark job.started_at");
  const jobCompleted = timestamp(value.job.completed_at, "benchmark job.completed_at");
  requireValue(runCreated <= jobStarted && jobCompleted > jobStarted && jobStarted <= started &&
    finished <= jobCompleted, "benchmark report lies outside native job timestamps");
  requireValue(jobCompleted <= observedAt, "benchmark completion is after evidence observation");
  requireValue(finished > started && positive(report.elapsedMs) && Math.abs(finished - started - report.elapsedMs) <= 1 &&
    report.elapsedMs >= guardMs && report.elapsedMs < JOB_LIMIT_MS && report.limitMs === JOB_LIMIT_MS,
  "benchmark elapsed/deadline mismatch");
  const source = sourceRef(value.source, "benchmark.source");
  requireValue(source.ref === identity.metadataHead && sha(value.source.inputRef), "benchmark source identity mismatch");
  const sourceGenerated = timestamp(source.generatedAt, "benchmark.source.generatedAt");
  const inputGenerated = timestamp(value.source.inputGeneratedAt, "benchmark.source.inputGeneratedAt");
  requireValue(sourceGenerated <= started && inputGenerated <= started, "benchmark source generation is in the future");
  requireValue(report.productionGuardEnabled === false && report.productionWriterBudgetProved === false,
    "benchmark must remain diagnostic-only");
  return { ...identity, source: { ...source, inputRef: value.source.inputRef, inputGeneratedAt: value.source.inputGeneratedAt },
    rawCount: input.rawCount, archiveCount: input.archiveCount,
    archiveSourceBytes: input.archivedSourceBytes,
    guardCaptureCheckMs: guardMs, wholeDiagnosticMs: report.elapsedMs,
    startedAt: report.startedAt, finishedAt: report.finishedAt,
    nativeJobStartedAt: value.job.started_at, nativeJobCompletedAt: value.job.completed_at,
    guardCostScope: "Only completed capture+check phases; whole diagnostic inventory cost is separate.",
    productionWriterBudgetProved: false, productionGuardEnabled: false };
}

function coverage(value) {
  if (value === null || value === undefined) return { rawCount: null, archiveCount: null, archiveSourceBytes: null };
  requireValue(object(value), "writer coverage must be an object or null");
  const result = {};
  for (const key of ["rawCount", "archiveCount", "archiveSourceBytes"]) {
    const number = value[key];
    requireValue(number === null || number === undefined || Number.isSafeInteger(number) && number >= 0,
      `writer coverage.${key}: nonnegative observed integer or null required`);
    result[key] = number ?? null;
  }
  requireValue(result.archiveCount === null || result.rawCount === null || result.archiveCount <= result.rawCount, "writer archive count exceeds raw count");
  return result;
}

function writerEvidence(value, benchmark, expectedWorkflowBlob, observedAt) {
  requireValue(object(value), "writer evidence required");
  const identity = nativeIdentity(value.run, value.job, WRITER_PATH, "collect");
  requireValue(value.run.head_branch === "main" && ["push", "schedule", "workflow_dispatch"].includes(value.run.event), "writer branch/event mismatch");
  const runCreated = timestamp(value.run.created_at, "writer run.created_at");
  requireValue(runCreated <= observedAt, "writer creation is after evidence observation");
  const job = value.job;
  requireValue(["queued", "in_progress", "completed", "waiting", "pending"].includes(job.status), "writer job status invalid");
  if (job.completed_at !== null && job.completed_at !== undefined) {
    requireValue(job.status === "completed" && timestamp(job.completed_at, "writer job.completed_at") <= observedAt,
      "writer completion is inconsistent with evidence observation/status");
  }
  requireValue(Array.isArray(job.steps), "writer job steps missing");
  const names = WRITER_STEPS.map(name => job.steps.filter(step => step.name === name));
  requireValue(names.every(found => found.length === 1), "writer required stage missing or duplicated");
  const steps = names.map(found => found[0]);
  requireValue(steps.every((step, index) => id(step.number) && (index === 0 || step.number > steps[index - 1].number)), "writer stage order invalid");
  const observedCoverage = coverage(value.coverage);
  const countsMatch = observedCoverage.rawCount === null || observedCoverage.archiveCount === null ? null :
    observedCoverage.rawCount === benchmark.rawCount && observedCoverage.archiveCount === benchmark.archiveCount;
  const bytesMatch = observedCoverage.archiveSourceBytes === null || benchmark.archiveSourceBytes === null ? null :
    observedCoverage.archiveSourceBytes === benchmark.archiveSourceBytes;
  const result = { ...identity, actualCheckout: null, actualCheckoutDiffersMetadataHead: null,
    workflowBlobMatchesRequestedRef: null, coverage: observedCoverage,
    comparability: { status: countsMatch === false || bytesMatch === false ? "different-observed-input" : "unproved",
      observedCountsMatch: countsMatch, observedArchiveSourceBytesMatch: bytesMatch, dataEquivalenceProved: false },
    startedAt: job.started_at ?? null, completedAt: job.completed_at ?? null,
    observedWholeJobMs: null, declaredJobLimitMs: JOB_LIMIT_MS, observedRemainingMs: null,
    preJobGapMs: null, fetchToCollectGapMs: null, successfulTimingSample: false,
    writerStatus: "unfinished", projection: null, stages: [], evidenceGaps: [],
    productionWriterBudgetProved: false, productionGuardEnabled: false };
  if (value.actualCheckout !== null && value.actualCheckout !== undefined) {
    requireValue(object(value.actualCheckout) && sha(value.actualCheckout.sha) && sha(value.actualCheckout.workflowBlob), "actual checkout SHA/workflow blob invalid");
    const generated = timestamp(value.actualCheckout.generatedAt, "actual checkout.generatedAt");
    let sourceUpperBound = observedAt;
    for (const [endValue, label] of [[job.completed_at, "writer job.completed_at"],
      [steps[0].completed_at, "checkout step.completed_at"]]) {
      if (endValue !== null && endValue !== undefined) {
        const knownEnd = timestamp(endValue, label);
        requireValue(knownEnd <= observedAt, `${label}: after evidence observation`);
        sourceUpperBound = Math.min(sourceUpperBound, knownEnd);
      }
    }
    requireValue(generated <= sourceUpperBound, "actual checkout generation is after its observed upper bound");
    result.actualCheckout = { sha: value.actualCheckout.sha, generatedAt: value.actualCheckout.generatedAt,
      workflowBlob: value.actualCheckout.workflowBlob };
    result.actualCheckoutDiffersMetadataHead = value.actualCheckout.sha !== identity.metadataHead;
    result.workflowBlobMatchesRequestedRef = value.actualCheckout.workflowBlob === expectedWorkflowBlob;
  } else result.evidenceGaps.push("Actual main checkout ref/generation/workflow blob are unknown.");
  if (job.started_at !== null && job.started_at !== undefined) {
    const started = timestamp(job.started_at, "writer job.started_at");
    requireValue(started >= runCreated && started <= observedAt, "writer job start is outside evidence observation");
    result.preJobGapMs = started - runCreated;
    if (value.fetchJob !== null && value.fetchJob !== undefined) {
      nativeIdentity(value.run, value.fetchJob, WRITER_PATH, "fetch_results");
      requireValue(value.fetchJob.status === "completed" && value.fetchJob.conclusion === "success", "upstream fetch job is not complete/successful");
      const fetchStarted = timestamp(value.fetchJob.started_at, "fetch job.started_at");
      const fetched = timestamp(value.fetchJob.completed_at, "fetch job.completed_at");
      requireValue(runCreated <= fetchStarted && fetchStarted < fetched && started >= fetched, "upstream fetch timestamps are inconsistent");
      result.fetchToCollectGapMs = started - fetched;
    }
    if (job.status === "completed") {
      const completed = timestamp(job.completed_at, "writer job.completed_at");
      requireValue(completed > started && completed <= observedAt && typeof job.conclusion === "string", "writer job completion invalid");
      result.observedWholeJobMs = completed - started;
      result.observedRemainingMs = JOB_LIMIT_MS - result.observedWholeJobMs;
      let previousEnd = started;
      for (const step of steps) {
        let elapsedMs = null;
        if (step.started_at !== null && step.started_at !== undefined && step.completed_at !== null && step.completed_at !== undefined) {
          const begin = timestamp(step.started_at, "writer step.started_at");
          const end = timestamp(step.completed_at, "writer step.completed_at");
          requireValue(begin >= previousEnd && end >= begin && end <= completed, "writer step timestamps invalid");
          elapsedMs = end - begin; previousEnd = end;
        } else requireValue(job.conclusion !== "success" && step.conclusion !== "success", "successful writer stage timestamp missing");
        result.stages.push({ name: step.name, status: step.status, conclusion: step.conclusion ?? null, elapsedMs });
      }
      result.writerStatus = job.conclusion === "success" ? "completed-success" : "completed-unsuccessful";
      if (job.conclusion === "success") {
        requireValue(steps.every(step => step.status === "completed" && step.conclusion === "success"), "successful writer required stages incomplete");
        if (result.actualCheckout && result.workflowBlobMatchesRequestedRef) {
          result.successfulTimingSample = true;
          const projected = result.observedWholeJobMs + benchmark.guardCaptureCheckMs;
          result.projection = { kind: "cross-run-arithmetic-only", writerWholeJobMs: result.observedWholeJobMs,
            addedCaptureCheckMs: benchmark.guardCaptureCheckMs, wholeDiagnosticMsNotAdded: benchmark.wholeDiagnosticMs,
            projectedWholeJobMs: projected, projectedRemainingMs: JOB_LIMIT_MS - projected,
            withinObservedBudget: projected <= JOB_LIMIT_MS, productionWriterBudgetProved: false };
        } else result.evidenceGaps.push("Successful writer timing has no verified matching workflow source descriptor.");
      }
    } else {
      requireValue(job.completed_at === null || job.completed_at === undefined, "unfinished writer has completed timestamp");
      result.evidenceGaps.push("Writer job is unfinished; elapsed duration is unknown, not zero.");
    }
  } else {
    requireValue(job.status !== "completed", "completed writer start timestamp missing");
    result.evidenceGaps.push("Writer has not started; duration and pre-job gap are unknown.");
  }
  return result;
}

function auditPredictionInputWriterBudget(input) {
  const output = { version: VERSION, generatedAt: new Date().toISOString(), source: null,
    diagnosticGenerationSucceeded: false, diagnosticStatus: "incomplete-evidence", benchmark: null,
    writers: [], errors: [], budgetStatus: "unproved", productionWriterBudgetProved: false,
    productionGuardEnabled: false, projectionSummary: { successfulTimingSamples: 0,
      withinObservedProjectionCount: 0, exceedsObservedProjectionCount: 0, minimumProjectedMs: null, maximumProjectedMs: null },
    limits: "Supplied saved evidence is validated, not authenticated or remeasured. Job runtime includes checkout/setup/restore/builders/save; pre-job/dependency gaps are separate. Equal counts and cross-run sums never prove integrated production timing or a cancellation cause." };
  try {
    requireValue(object(input) && input.version === INPUT_VERSION && input.repository === REPOSITORY, "writer budget input version/repository mismatch");
    const observedAt = timestamp(input.generatedAt, "input.generatedAt");
    requireValue(observedAt <= Date.parse(output.generatedAt), "evidence observation is after diagnostic generation");
    const source = sourceRef(input.source, "source");
    requireValue(timestamp(source.generatedAt, "source.generatedAt") <= observedAt, "source generation is after evidence observation");
    requireValue(sha(input.source.workflowBlob), "source workflow blob required");
    output.source = { ...source, workflowBlob: input.source.workflowBlob, evidenceGeneratedAt: input.generatedAt };
    output.benchmark = benchmarkEvidence(input.benchmark, observedAt);
    requireValue(Array.isArray(input.writers) && input.writers.length > 0 && input.writers.length <= 100, "saved writer cases required");
    const seen = new Set();
    for (const value of input.writers) {
      const key = `${value?.run?.id}/${value?.job?.id}`;
      requireValue(!seen.has(key), "duplicate saved writer job"); seen.add(key);
      output.writers.push(writerEvidence(value, output.benchmark, input.source.workflowBlob, observedAt));
    }
    const projections = output.writers.filter(writer => writer.successfulTimingSample).map(writer => writer.projection);
    output.projectionSummary = { successfulTimingSamples: projections.length,
      withinObservedProjectionCount: projections.filter(row => row.withinObservedBudget).length,
      exceedsObservedProjectionCount: projections.filter(row => !row.withinObservedBudget).length,
      minimumProjectedMs: projections.length ? Math.min(...projections.map(row => row.projectedWholeJobMs)) : null,
      maximumProjectedMs: projections.length ? Math.max(...projections.map(row => row.projectedWholeJobMs)) : null };
    output.diagnosticGenerationSucceeded = true; output.diagnosticStatus = "generated";
  } catch (error) {
    output.errors.push(error.message);
    // Do not leave a partial set of arithmetic samples looking complete.
    output.writers = [];
  }
  return output;
}

function main(argv = process.argv.slice(2)) {
  let output;
  try {
    requireValue(argv.length === 1 && !argv[0].startsWith("--"), "one local evidence JSON path required");
    requireValue(fs.statSync(argv[0]).isFile() && fs.statSync(argv[0]).size <= 16 * 1024 * 1024, "bounded local evidence file required");
    output = auditPredictionInputWriterBudget(JSON.parse(fs.readFileSync(argv[0], "utf8")));
  } catch {
    output = { version: VERSION, diagnosticGenerationSucceeded: false, diagnosticStatus: "incomplete-evidence",
      budgetStatus: "unproved", productionWriterBudgetProved: false, productionGuardEnabled: false,
      errors: ["Cannot read one bounded local evidence JSON input."] };
  }
  fs.writeSync(1, JSON.stringify(output) + "\n");
  if (!output.diagnosticGenerationSucceeded) process.exitCode = 1;
  return output;
}

if (require.main === module) main();
module.exports = { VERSION, INPUT_VERSION, JOB_LIMIT_MS, WRITER_STEPS, auditPredictionInputWriterBudget, main };
