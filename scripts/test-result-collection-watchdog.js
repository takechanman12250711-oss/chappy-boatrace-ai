"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { ISSUE_TITLE, dueDates, inspectResults, evaluate, render, syncIssue, latestCollectorRun, runWatchdog,
  dispatchRecoveryCollector } = require("./result-collection-watchdog");
const now = new Date("2026-09-14T00:00:00Z");
function official(date) {
  return { source: "boatrace-official", date, raceCount: 1, completedRaces: 1,
    pendingRaces: 0, failedRaces: 0, complete: true,
    races: [{ jcd: "01", raceNo: 1, resultAvailable: true, trifecta: { combination: "1-2-3", payout: 1000 } }] };
}
const results = Object.fromEntries(dueDates(now).map(date => [date, official(date)]));
const successRun = { id: 100, path: ".github/workflows/collect-results.yml", head_branch: "main", status: "completed", conclusion: "success",
  created_at: "2026-09-13T17:30:00Z", html_url: "https://github.com/example/repo/actions/runs/100" };
const jobs = [{ steps: ["Save official results before calibration", "Build prediction calibration", "Save calibration and derived data"]
  .map(name => ({ name, conclusion: "success" })) }];
const healthy = evaluate({ now, run: successRun, jobs, results });
assert.equal(healthy.healthy, true);
const rerunJobs = [
  { id: 1, name: "collect", steps: [jobs[0].steps[0]] },
  { id: 2, name: "calibrate", steps: [{ ...jobs[0].steps[1], conclusion: "cancelled" }, { ...jobs[0].steps[2], conclusion: "skipped" }] },
  { id: 3, name: "calibrate", steps: jobs[0].steps.slice(1) }
];
assert.equal(evaluate({ now, run: successRun, jobs: rerunJobs, results }).healthy, true);
assert.deepEqual(dueDates(new Date("2026-09-13T20:59:59Z")), ["20260912", "20260911"]);
assert.deepEqual(dueDates(new Date("2026-09-13T21:00:00Z")), ["20260913", "20260912"]);
assert.deepEqual(dueDates(new Date("2026-01-01T00:00:00Z")), ["20251231", "20251230"]);
assert.deepEqual(dueDates(new Date("2024-03-01T00:00:00Z")), ["20240229", "20240228"]);
const voidResult = official("20260913");
voidResult.completedRaces = 0; voidResult.voidRaces = 1;
voidResult.races = [{ jcd: "01", raceNo: 1, status: "void", void: true, resultAvailable: false }];
assert.equal(inspectResults("20260913", voidResult).healthy, true);
for (const change of [
  d => { d.raceCount = 2; },
  d => { d.date = "20260912"; },
  d => { d.complete = false; },
  d => { d.races[0].resultAvailable = false; },
  d => { d.races[0].resultAvailable = false; d.races[0].error = "HTTP failure"; },
  d => { d.races[0].trifecta.payout = 0; },
  d => { d.races[0].trifecta.combination = "1-1-2"; },
  d => { d.races.push(d.races[0]); d.raceCount = 2; d.completedRaces = 2; },
  d => { d.races[0].jcd = "99"; }
]) {
  const d = official("20260913"); change(d);
  assert.equal(inspectResults("20260913", d).healthy, false);
  assert.equal(evaluate({ now, run: successRun, jobs, results: { ...results, "20260913": d } }).status, "error");
}
assert.equal(inspectResults("20260913", null).healthy, false);
const cancelledJobs = structuredClone(jobs);
cancelledJobs[0].steps[1].conclusion = "cancelled";
cancelledJobs[0].steps[2].conclusion = "skipped";
const failed = evaluate({ now, run: { ...successRun, conclusion: "cancelled" }, jobs: cancelledJobs, results });
assert.equal(failed.status, "error");
assert.equal(failed.stages.resultSave, "success");
assert.equal(failed.stages.calibration, "cancelled");
assert.ok(render(failed).includes("結果保存: success\n"));
assert.ok(!render(failed).includes("\\n"));
const missing = evaluate({ now, run: null, results });
assert.ok(missing.problems.some(x => x.includes("起動していません")));
const stale = evaluate({ now, run: { ...successRun, created_at: "2026-09-12T17:00:00Z" }, jobs, results });
assert.equal(stale.status, "error");
const active = evaluate({ now, run: { ...successRun, status: "in_progress", run_started_at: "2026-09-13T23:40:00Z" }, jobs, results });
assert.equal(active.status, "watching");
assert.equal(active.healthy, false);
const stuck = evaluate({ now, run: { ...successRun, status: "in_progress", run_started_at: "2026-09-13T21:00:00Z" }, jobs, results });
assert.equal(stuck.status, "error");
const progressedAfterQueue = evaluate({ now, run: {
  ...successRun, status: "in_progress", run_started_at: "2026-09-13T21:00:00Z"
}, jobs: [{ ...jobs[0], started_at: "2026-09-13T23:55:00Z" }], results });
assert.equal(progressedAfterQueue.status, "watching",
  "runner activity, not the queue-inclusive workflow timestamp, controls the active timeout");
const pendingAfterProgress = evaluate({ now, run: {
  ...successRun, status: "pending", created_at: "2026-09-13T20:00:00Z"
}, jobs: [{ ...jobs[0], started_at: "2026-09-13T22:00:00Z", completed_at: "2026-09-13T23:55:00Z" }], results });
assert.equal(pendingAfterProgress.status, "watching",
  "a later job waiting for a runner retains the previous completed-job progress time");
const stalledJob = evaluate({ now, run: {
  ...successRun, status: "in_progress", run_started_at: "2026-09-13T23:55:00Z"
}, jobs: [{ ...jobs[0], started_at: "2026-09-13T21:00:00Z", completed_at: "2026-09-13T21:10:00Z" }], results });
assert.equal(stalledJob.status, "error",
  "once runner checkpoints exist, a stale job cannot be hidden by run_started_at");
const queue = evaluate({ now, run: { ...successRun, status: "queued", created_at: "2026-09-13T23:59:00Z" }, jobs: [], results });
assert.equal(queue.status, "watching");
assert.equal(evaluate({ now, run: successRun, jobs: [], results }).healthy, false);
const later = evaluate({ now: new Date(now.getTime() + 600000), run: failed.run, jobs: cancelledJobs, results });
assert.equal(later.fingerprint, failed.fingerprint, "unchanged conditions have a stable notification key");

function mockGithub(issue) {
  const calls = [];
  const github = { calls, paginate: async () => issue ? [{ user: { login: "github-actions[bot]" }, ...issue }] : [], rest: { issues: {
    listForRepo: () => {},
    create: async args => calls.push(["create", args]),
    createComment: async args => calls.push(["comment", args]),
    update: async args => calls.push(["update", args]),
    listComments: async args => {
      calls.push(["readComments", args]);
      return { data: issue.commentPages ? issue.commentPages[args.page] :
        [{ body: issue.lastComment || "old", user: { login: "github-actions[bot]" } }] };
    }
  } } };
  return github;
}
async function testRecoveryDispatchReceipt() {
  const context = { repo: { owner: "example", repo: "repo" }, runId: 77, sha: "a".repeat(40) };
  const apiUrl = "https://api.github.com/repos/example/repo/actions/runs/123";
  const htmlUrl = "https://github.com/example/repo/actions/runs/123";
  const secret = "RAW_RESPONSE_MUST_NOT_BE_LOGGED";
  const response = () => ({ status: 200, headers: { authorization: secret }, data: {
    workflow_run_id: 123, run_url: apiUrl, html_url: htmlUrl, privateResponse: secret } });
  const run = () => ({ id: 123, path: ".github/workflows/collect-results.yml", head_branch: "main",
    event: "workflow_dispatch", repository: { full_name: "example/repo" }, head_sha: "b".repeat(40),
    created_at: "2026-11-23T01:00:00Z", status: "queued", url: apiUrl, html_url: htmlUrl,
    display_title: secret, conclusion: secret });
  const mock = (options = {}) => {
    const calls = { post: [], get: [], info: [], warning: [] };
    const github = { rest: { actions: {
      createWorkflowDispatch: async args => {
        calls.post.push(args);
        if (options.postError) throw options.postError;
        return options.response ?? response();
      },
      getWorkflowRun: async args => {
        calls.get.push(args);
        if (options.getError) throw options.getError;
        return { data: options.run ?? run() };
      }
    } } };
    const core = { info: value => calls.info.push(value), warning: value => calls.warning.push(value) };
    return { calls, invoke: () => dispatchRecoveryCollector({ github, context, core, date: "20261122" }) };
  };
  const verified = mock();
  const receipt = await verified.invoke();
  assert.equal(receipt.state, "run-confirmed");
  assert.equal(receipt.watchdogRunId, 77);
  assert.equal(receipt.watchdogContextSha, "a".repeat(40));
  assert.equal(receipt.date, "20261122");
  assert.deepEqual(receipt.collectorRun, { id: 123, headSha: "b".repeat(40),
    createdAt: "2026-11-23T01:00:00Z", status: "queued", apiUrl, htmlUrl });
  assert.deepEqual(verified.calls.post, [{ owner: "example", repo: "repo", workflow_id: "collect-results.yml",
    ref: "main", inputs: { date: "20261122" }, return_run_details: true }]);
  assert.deepEqual(verified.calls.get, [{ owner: "example", repo: "repo", run_id: 123 }]);
  assert.deepEqual(JSON.parse(verified.calls.info[0]), receipt);
  assert.deepEqual(verified.calls.warning, []);
  assert.ok(!JSON.stringify(verified.calls.info).includes(secret));
  assert.equal(receipt.collectorRun.conclusion, undefined, "identity is not a collection completion receipt");
  for (const status of ["in_progress", "completed"]) {
    const check = mock({ run: { ...run(), status } });
    const saved = await check.invoke();
    assert.equal(saved.state, "run-confirmed");
    assert.equal(saved.collectorRun.status, status);
    assert.equal(saved.collectorRun.conclusion, undefined);
    assert.equal(saved.ledgerRunId, undefined);
    assert.equal(check.calls.post.length, 1);
    assert.equal(check.calls.get.length, 1);
  }
  for (const id of [undefined, null, "123", 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    const check = mock({ response: { ...response(), data: { ...response().data, workflow_run_id: id } } });
    const saved = await check.invoke();
    assert.equal(saved.state, "accepted");
    assert.equal(saved.reason, "invalid-run-id");
    assert.equal(saved.collectorRun, null);
    assert.equal(check.calls.post.length, 1);
    assert.equal(check.calls.get.length, 0);
    assert.equal(check.calls.warning.length, 1);
  }
  for (const status of [204, 202]) {
    const check = mock({ response: { ...response(), status } });
    const saved = await check.invoke();
    assert.equal(saved.state, status === 204 ? "accepted" : "unknown");
    assert.equal(saved.reason, status === 204 ? "no-run-details" : "unexpected-dispatch-status");
    assert.equal(saved.collectorRun, null);
    assert.equal(check.calls.post.length, 1);
    assert.equal(check.calls.get.length, 0);
  }
  for (const key of ["run_url", "html_url"]) {
    const check = mock({ response: { ...response(), data: { ...response().data, [key]: `https://other.example/${secret}` } } });
    const saved = await check.invoke();
    assert.equal(saved.reason, "invalid-dispatch-urls");
    assert.equal(saved.state, "accepted");
    assert.equal(check.calls.post.length, 1);
    assert.equal(check.calls.get.length, 0, "never fetch an untrusted response URL");
    assert.ok(!JSON.stringify(check.calls.info).includes(secret));
  }
  for (const change of [
    { id: 124 }, { path: ".github/workflows/other.yml" }, { event: "schedule" }, { head_branch: "other" },
    { repository: { full_name: "example/other" } }, { repository: { full_name: 42 } },
    { head_sha: "bad" }, { created_at: "invalid" }, { created_at: "2026-02-30T01:00:00Z" },
    { url: `https://other.example/${secret}` }, { html_url: `https://other.example/${secret}` }, { status: secret }
  ]) {
    const check = mock({ run: { ...run(), ...change } });
    const saved = await check.invoke();
    assert.equal(saved.state, "accepted");
    assert.equal(saved.reason, "run-identity-mismatch");
    assert.equal(saved.collectorRun, null);
    assert.equal(check.calls.post.length, 1);
    assert.equal(check.calls.get.length, 1);
    assert.ok(!JSON.stringify([...check.calls.info, ...check.calls.warning]).includes(secret));
  }
  const readError = mock({ getError: new Error(secret) });
  const unverified = await readError.invoke();
  assert.equal(unverified.state, "accepted");
  assert.equal(unverified.reason, "run-readback-error");
  assert.equal(readError.calls.post.length, 1);
  assert.equal(readError.calls.get.length, 1);
  assert.ok(!JSON.stringify([...readError.calls.info, ...readError.calls.warning]).includes(secret));
  const postError = mock({ postError: Object.assign(new Error(secret), { response: { headers: { authorization: secret } } }) });
  await assert.rejects(postError.invoke(), error => error.message === "Recovery dispatch outcome is unknown; do not resubmit" && !error.cause);
  assert.equal(JSON.parse(postError.calls.info[0]).state, "unknown");
  assert.equal(JSON.parse(postError.calls.info[0]).reason, "dispatch-error");
  assert.equal(postError.calls.post.length, 1);
  assert.equal(postError.calls.get.length, 0);
  assert.ok(!JSON.stringify([...postError.calls.info, ...postError.calls.warning]).includes(secret));
}
async function main() {
  await testRecoveryDispatchReceipt();
  const runSync = (github, report) => syncIssue({ github, owner: "example", repo: "repo", report });
  let github = mockGithub();
  assert.equal(await runSync(github, failed), "created");
  assert.equal(github.calls[0][1].title, ISSUE_TITLE);
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 0, body: render(failed) });
  assert.equal(await runSync(github, failed), "unchanged");
  assert.deepEqual(github.calls, []);
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 101, lastComment: render(failed) });
  assert.equal(await runSync(github, failed), "unchanged");
  assert.equal(github.calls[0][1].page, 2);
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 0, body: "legacy alert" });
  assert.equal(await runSync(github, failed), "commented");
  assert.equal(github.calls[0][1].issue_number, 932);
  github = mockGithub({ number: 932, title: ISSUE_TITLE });
  assert.equal(await runSync(github, active), "waiting");
  assert.deepEqual(github.calls, []);
  assert.equal(await runSync(github, healthy), "closed");
  assert.deepEqual(github.calls.map(x => x[0]), ["comment", "update"]);
  assert.equal(github.calls[1][1].state, "closed");
  assert.equal(await runSync(mockGithub(), healthy), "healthy");

  // A human/AI work record must not hide the existing alert in the issue body.
  const notification = report => ({ body: render(report), user: { login: "github-actions[bot]" } });
  const workRecord = body => ({ body, user: { login: "takechanman12250711-oss" } });
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 1, body: render(failed),
    commentPages: { 1: [workRecord("Investigation and CI results; the incident is still open.")] } });
  assert.equal(await runSync(github, failed), "unchanged", "work records must not cause duplicate alerts");
  assert.deepEqual(github.calls.map(x => x[0]), ["readComments"], "no write for an unchanged incident");

  // Find the latest actual notification, not any historical matching marker.
  const different = evaluate({ now, run: { ...failed.run, id: 101 }, jobs: cancelledJobs, results });
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 3, body: render(failed),
    commentPages: { 1: [notification(different), workRecord(render(failed)), workRecord("New progress")] } });
  assert.equal(await runSync(github, failed), "commented", "A -> B -> A is a new transition");
  assert.deepEqual(github.calls.map(x => x[0]), ["readComments", "comment"]);
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 1, body: render(failed),
    commentPages: { 1: [notification(healthy)] } });
  assert.equal(await runSync(github, failed), "commented", "a failed close after recovery cannot hide a renewed error");

  // Work records may fill the last page. Continue backwards across pages.
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 101, body: render(different),
    commentPages: { 1: [notification(failed)], 2: [workRecord("Progress without a notification")] } });
  assert.equal(await runSync(github, failed), "unchanged");
  assert.deepEqual(github.calls.filter(x => x[0] === "readComments").map(x => x[1].page), [2, 1]);
  assert.ok(!github.calls.some(x => ["create", "comment", "update"].includes(x[0])));

  // Neither manual lookalikes nor bot comments merely quoting a marker are state.
  for (const ignored of [workRecord(render(different)),
    { body: `Quoted report:\n${render(different)}`, user: { login: "github-actions[bot]" } },
    { body: render(different).replace("<!-- chappy-result-watchdog:", "<!-- chappy-result-watchdog:bad"), user: { login: "github-actions[bot]" } }]) {
    github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 2, body: render(different),
      commentPages: { 1: [notification(failed), ignored] } });
    assert.equal(await runSync(github, failed), "unchanged");
    assert.deepEqual(github.calls.map(x => x[0]), ["readComments"]);
  }

  // Read failures and malformed pages must never cause a fallback write.
  for (const badPage of [undefined, null, {}, "not comments", [null], [{ body: null }]]) {
    github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 1, body: render(different),
      commentPages: { 1: badPage } });
    await assert.rejects(runSync(github, failed), /comment/i);
    assert.deepEqual(github.calls.map(x => x[0]), ["readComments"]);
  }
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 1, body: render(different) });
  const commentReadFailure = Object.assign(new Error("comment API unavailable"), { status: 503 });
  github.rest.issues.listComments = async () => { throw commentReadFailure; };
  await assert.rejects(runSync(github, failed), error => error === commentReadFailure);
  assert.deepEqual(github.calls, []);
  github = mockGithub({ number: 932, title: ISSUE_TITLE, comments: 10001, body: render(failed) });
  await assert.rejects(runSync(github, failed), /comment history exceeds lookup limit/);
  assert.equal(github.calls.length, 100, "history reads are bounded and cannot fall back to an unknown state");
  assert.ok(github.calls.every(x => x[0] === "readComments"));

  // End-to-end adapter test: a delayed old event must use current run/main data.
  github = mockGithub();
  const core = { info: () => {}, setFailed: msg => { throw new Error(msg); },
    summary: { addHeading() { return this; }, addRaw() { return this; }, async write() {} } };
  github.rest.repos = {
    getBranch: async () => ({ data: { commit: { sha: "current-main" } } }),
    getContent: async args => {
      assert.equal(args.ref, "current-main");
      const date = args.path.match(/(\d{8})\.json$/)[1];
      return { data: { encoding: "base64", content: Buffer.from(JSON.stringify(results[date])).toString("base64") } };
    }
  };
  const oldRun = { ...successRun, id: 99, created_at: "2026-09-12T17:00:00Z", conclusion: "cancelled" };
  function runApi(runs, current = runs) {
    const reads = [];
    return {
      reads,
      // A stale workflow-specific first page must not be used by either caller.
      listWorkflowRuns: async () => { throw new Error("historical workflow first page must not be used"); },
      listWorkflowRunsForRepo: async args => {
        reads.push(args);
        assert.equal(args.branch, "main");
        const [from, to] = args.created.split("..").map(Date.parse);
        const window = runs.filter(run => Date.parse(run.created_at) >= from && Date.parse(run.created_at) <= to);
        return { data: { total_count: window.length, workflow_runs: window.slice((args.page - 1) * 100, args.page * 100) } };
      },
      getWorkflowRun: async args => ({ data: current.find(run => run.id === args.run_id) }),
      listJobsForWorkflowRun: () => {}
    };
  }
  github.rest.actions = runApi([
    { ...successRun, id: 200, head_branch: "other-branch" }, successRun, oldRun
  ]);
  github.paginate = async (method, args) => {
    if (method === github.rest.actions.listJobsForWorkflowRun) { assert.equal(args.run_id, 100); return jobs; }
    return [];
  };
  const context = { repo: { owner: "example", repo: "repo" }, payload: { workflow_run: { id: 99 } } };
  assert.equal((await runWatchdog({ github, context, core, now })).healthy, true);
  const lookup = (actions, extra = {}) => latestCollectorRun({ github: { rest: { actions } },
    owner: "example", repo: "repo", now, sleep: async () => {}, log: () => {}, ...extra });
  const recent = { ...successRun, id: 300, created_at: "2026-09-13T23:30:00Z", status: "pending", conclusion: null };
  const older = { ...successRun, id: 250, created_at: "2026-09-13T22:00:00Z" };
  const noise = Array.from({ length: 99 }, (_, i) => ({ ...older, id: 1000 + i, path: ".github/workflows/other.yml" }));
  // The newest collector is on page 2, after an older completed collector and
  // unrelated jobs. Delayed completion events cannot hide the pending run.
  let actions = runApi([older, ...noise, recent, oldRun]);
  assert.equal((await lookup(actions, { eventRunId: oldRun.id })).id, recent.id);
  assert.equal(actions.reads.length, 2);
  assert.equal(actions.reads[1].page, 2);
  assert.equal(evaluate({ now, run: await lookup(actions), jobs: [], results }).status, "watching");
  const sameTime = { ...recent, id: 301 };
  actions = runApi([recent, sameTime, { ...sameTime, id: 999, head_branch: "feature" },
    { ...sameTime, id: 998, path: ".github/workflows/not-collector.yml" }]);
  assert.equal((await lookup(actions)).id, 301, "explicit timestamp/id sort and exact workflow/branch match");
  actions = runApi([successRun]);
  assert.equal((await lookup(actions)).id, 100, "empty newer windows must reach the due nightly run");
  assert.ok(actions.reads.length > 1);
  actions = runApi([oldRun]);
  assert.equal(await lookup(actions, { eventRunId: oldRun.id }), null);
  assert.equal(evaluate({ now, run: await lookup(actions), jobs, results }).status, "error",
    "old success and complete results cannot hide a missing expected nightly run");
  assert.equal(await lookup(actions, { since: now.getTime() - 3 * 3600000 }), null,
    "recovery only considers its existing three-hour guard");
  const running = { ...recent, status: "in_progress", run_started_at: "2026-09-13T23:50:00Z" };
  assert.equal((await lookup(runApi([recent], [running]))).status, "in_progress", "refresh selected run status");
  await assert.rejects(lookup(runApi([older], [older, recent]), { eventRunId: recent.id }), /older than its completion event/);
  await assert.rejects(lookup(runApi([], [{ ...recent, head_branch: "feature" }]), { eventRunId: recent.id }), /does not match/);
  await assert.rejects(lookup(runApi([recent], [{ ...recent, path: "other.yml" }])), /changed identity/);
  await assert.rejects(lookup(runApi([]), { since: now.getTime() - 37 * 3600000 }), /Invalid collector lookup/);
  for (const data of [
    { total_count: 1001, workflow_runs: [recent] },
    { total_count: 2, workflow_runs: [recent] },
    { total_count: 1, workflow_runs: [oldRun] },
    { total_count: 1, workflow_runs: [{ ...recent, created_at: "invalid" }] },
    { workflow_runs: [] }
  ]) {
    actions = { ...runApi([recent]), listWorkflowRunsForRepo: async () => ({ data }) };
    await assert.rejects(lookup(actions), /listing/);
  }
  actions = { ...runApi([older, ...noise, recent]), listWorkflowRunsForRepo: async args => ({ data: {
    total_count: args.page === 1 ? 101 : 102, workflow_runs: args.page === 1 ? [older, ...noise] : [recent]
  } }) };
  await assert.rejects(lookup(actions), /changed during pagination/);

  // A complete fixed-window reread can recover a changing total. Pages from the
  // rejected snapshot must not leak into the new selection (id 900 is absent).
  const snapshotReads = [], retryLogs = [], sleeps = [];
  const phantom = { ...recent, id: 900, created_at: "2026-09-13T23:59:00Z" };
  let snapshot = 0;
  actions = { ...runApi([older, ...noise, recent]), listWorkflowRunsForRepo: async args => {
    if (args.page === 1) snapshot++;
    snapshotReads.push({ snapshot, ...args });
    if (snapshot === 1) return { data: { total_count: args.page === 1 ? 101 : 102,
      workflow_runs: args.page === 1 ? [phantom, ...noise] : [recent] } };
    return { data: { total_count: 101, workflow_runs: args.page === 1 ? [older, ...noise] : [recent] } };
  } };
  assert.equal((await lookup(actions, { eventRunId: older.id,
    sleep: async ms => sleeps.push(ms), log: text => retryLogs.push(JSON.parse(text)) })).id, recent.id);
  assert.deepEqual(snapshotReads.map(x => x.page), [1, 2, 1, 2]);
  assert.equal(new Set(snapshotReads.map(x => x.created)).size, 1, "retry retains the original window");
  assert.deepEqual(sleeps, [1000]);
  assert.equal(retryLogs.length, 1);
  assert.equal(retryLogs[0].page, 2);
  assert.equal(retryLogs[0].expectedTotal, 101);
  assert.equal(retryLogs[0].reportedTotal, 102);
  assert.equal(retryLogs[0].retrying, true);

  // Reordering that overlaps pages must restart. A reordered but complete set
  // still selects the newest collector by timestamp/id, never by API ordering.
  snapshot = 0;
  actions = { ...runApi([older, ...noise, recent]), listWorkflowRunsForRepo: async args => {
    if (args.page === 1) snapshot++;
    if (snapshot === 1) return { data: { total_count: 101,
      workflow_runs: args.page === 1 ? [older, ...noise] : [older] } };
    const reordered = [recent, ...noise.slice().reverse(), older];
    return { data: { total_count: 101, workflow_runs: reordered.slice((args.page - 1) * 100, args.page * 100) } };
  } };
  assert.equal((await lookup(actions)).id, recent.id);
  assert.equal(snapshot, 2);
  snapshot = 0;
  actions = { ...runApi([recent]), listWorkflowRunsForRepo: async () => {
    snapshot++;
    return { data: { total_count: snapshot === 1 ? 2 : 1, workflow_runs: [recent] } };
  } };
  assert.equal((await lookup(actions)).id, recent.id, "short-page inconsistency is retried from scratch");

  // Never succeed from duplicate rows, truncated data or endlessly changing
  // totals; retries are bounded to three complete attempts, with two waits.
  for (const mode of ["total", "duplicate", "short"]) {
    let attempts = 0;
    const waits = [], logs = [];
    actions = { ...runApi([recent]), listWorkflowRunsForRepo: async args => {
      if (args.page === 1) attempts++;
      return { data: mode === "short" ? { total_count: 2, workflow_runs: [recent] }
        : { total_count: mode === "total" && args.page === 2 ? 102 : 101,
          workflow_runs: args.page === 1 ? [older, ...noise] : [mode === "duplicate" ? older : recent] } };
    } };
    await assert.rejects(lookup(actions, { sleep: async ms => waits.push(ms), log: text => logs.push(JSON.parse(text)) }), /listing/);
    assert.equal(attempts, 3);
    assert.deepEqual(waits, [1000, 2000]);
    assert.equal(logs.length, 3);
    assert.equal(logs[2].retrying, false);
  }
  // Invalid identities, capacity violations, malformed responses and transport
  // failures are not treated as changing snapshots and are never blindly retried.
  for (const data of [
    { total_count: 1001, workflow_runs: [] },
    { total_count: -1, workflow_runs: [] },
    { total_count: 1, workflow_runs: [oldRun] },
    { total_count: 1, workflow_runs: [{ ...recent, id: 0 }] },
    { total_count: 1, workflow_runs: [null] },
    { total_count: 1, workflow_runs: [{ ...recent, created_at: "invalid" }] },
    { total_count: 101, workflow_runs: [older, ...noise, recent] },
    { total_count: 0, workflow_runs: null }, null
  ]) {
    let reads = 0;
    actions = { ...runApi([recent]), listWorkflowRunsForRepo: async () => { reads++; return { data }; } };
    await assert.rejects(lookup(actions, { sleep: async () => assert.fail("invalid listing must not wait") }), /listing/);
    assert.equal(reads, 1);
  }
  let transportReads = 0;
  const transportError = Object.assign(new Error("network unavailable"), { status: 503 });
  actions = { ...runApi([recent]), listWorkflowRunsForRepo: async () => { transportReads++; throw transportError; } };
  await assert.rejects(lookup(actions), error => error === transportError);
  assert.equal(transportReads, 1);

  // A retryable count change or duplicate must not mask an invalid row in the
  // same page. Even if the next response would be healthy, stop immediately.
  for (const mode of ["changed-total", "duplicate"]) {
    for (const invalid of [null, oldRun, { ...recent, id: 0 }]) {
      let reads = 0;
      actions = { ...runApi([recent]), listWorkflowRunsForRepo: async args => {
        reads++;
        if (reads > 2) return { data: { total_count: 1, workflow_runs: [recent] } };
        return { data: args.page === 1 ? { total_count: 101, workflow_runs: [older, ...noise] }
          : { total_count: mode === "changed-total" ? 102 : 101,
            workflow_runs: [mode === "duplicate" ? older : recent, invalid] } };
      } };
      await assert.rejects(lookup(actions, { sleep: async () => assert.fail("invalid row must not retry") }), /invalid or out-of-window/);
      assert.equal(reads, 2);
    }
  }

  // Exactly 1,000 entries remains valid, while page 10 cannot silently truncate
  // the listing. The current run/attempt is refreshed after snapshot selection.
  const manyNoise = Array.from({ length: 999 }, (_, i) => ({ ...older, id: 2000 + i,
    path: ".github/workflows/other.yml" }));
  const attempt2 = { ...recent, run_attempt: 2, status: "completed", conclusion: "success" };
  actions = runApi([...manyNoise, { ...recent, run_attempt: 1 }], [attempt2]);
  const currentAttempt = await lookup(actions, { eventRunId: recent.id });
  assert.equal(currentAttempt.id, recent.id);
  assert.equal(currentAttempt.run_attempt, 2);
  assert.equal(currentAttempt.conclusion, "success");
  assert.equal(actions.reads.length, 10);

  // Selection/API errors must leave issue state unchanged, not signal recovery.
  const goodActions = github.rest.actions;
  github.rest.actions = { ...goodActions, listWorkflowRunsForRepo: async () => ({ data: { total_count: 1001, workflow_runs: [] } }) };
  await assert.rejects(runWatchdog({ github, context, core, now }), /listing/);
  assert.deepEqual(github.calls, []);
  let rejectedPages = 0;
  github.rest.actions = { ...goodActions, listWorkflowRunsForRepo: async args => {
    rejectedPages++;
    return { data: { total_count: args.page === 1 ? 101 : 102,
      workflow_runs: args.page === 1 ? [older, ...noise] : [recent] } };
  } };
  await assert.rejects(runWatchdog({ github, context, core, now }), /changed during pagination/);
  assert.equal(rejectedPages, 6);
  assert.deepEqual(github.calls, [], "exhausted snapshot retries cannot create, comment on or close an issue");
  github.rest.actions = goodActions;
  github.rest.repos.getContent = async () => { throw Object.assign(new Error("API unavailable"), { status: 503 }); };
  await assert.rejects(runWatchdog({ github, context, core, now }), /API unavailable/);
  assert.deepEqual(github.calls, [], "an API error cannot close or create an issue");

  // Central workflow checkpoint: no parallel writers or dependence on a dirty workspace.
  const workflow = fs.readFileSync(".github/workflows/collect-results.yml", "utf8");
  assert.match(workflow, /group: chappy-main-data-writers\n\s+queue: max\n\s+cancel-in-progress: false/);
  assert.match(workflow, /calibrate:\n\s+needs: publish_reports\n\s+runs-on: ubuntu-latest\n(?:\s+#.*\n)+\s+timeout-minutes: 75/,
    "calibration must retain enough bounded time for checkout, full generation, validation and upload");
  assert.match(workflow, /saved_sha: \$\{\{ steps\.save_reports\.outputs\.sha \}\}/);
  assert.match(workflow, /ref: \$\{\{ needs\.collect\.outputs\.saved_sha \}\}/);
  const reportSave = workflow.indexOf("- name: Save derived result reports before calibration");
  assert.ok(reportSave >= 0);
  assert.match(workflow.slice(reportSave), /result-report-checkpoint.cjs publish diagnostics/);
  assert.match(workflow, /ref: \$\{\{ needs\.publish_reports\.outputs\.saved_sha \}\}/);
  assert.ok(
    workflow.indexOf("- name: Save official results before calibration") <
      workflow.indexOf("- name: Build result diagnostics"),
    "official results must be checkpointed before heavy diagnostics",
  );
  assert.match(workflow, /artifact-ids: \$\{\{ needs\.calibrate\.outputs\.artifact_id \}\}/);
  assert.equal((workflow.match(/node scripts\/test-load-performance\.js/g) || []).length, 2,
    "only the two changed artifact generations need the expensive consistency check");
  const watchdog = fs.readFileSync(".github/workflows/result-collection-watchdog.yml", "utf8");
  assert.match(watchdog, /schedule:/);
  assert.match(watchdog, /const recent = await latestCollectorRun/);
  assert.match(watchdog, /since: now.getTime\(\) - 3 \* HOUR/);
  assert.match(watchdog, /await dispatchRecoveryCollector\(\{ github, context, core, date \}\)/);
  assert.ok(!watchdog.includes("createWorkflowDispatch"), "only the shared helper sends the existing one request");
  assert.ok(!watchdog.includes("dispatched the existing collector once"), "unknown responses must not claim a run was dispatched");
  assert.ok(!watchdog.includes("listWorkflowRuns("), "recovery must share the paginated current-run lookup");
  assert.match(watchdog, /actions: read/);
  assert.match(watchdog, /issues: write/);
  assert.match(watchdog, /branches: \[main\]/);
  assert.match(watchdog, /cancel-in-progress: false/);
  assert.ok(!watchdog.includes("contents: write"));
  console.log("result collection watchdog: state, completeness, retry, issue lifecycle and checkpoint tests passed");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
