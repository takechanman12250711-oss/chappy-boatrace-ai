"use strict";
const { createHash } = require("node:crypto");
const ISSUE_TITLE = "[自動監視] 結果収集workflow異常";
const FAILURE_HEADING = "🚨 結果収集の監視で異常を検知しました。";
const RECOVERY_HEADING = "✅ 結果保存・校正・派生データ保存の正常完了を確認しました。";
const HOUR = 3600000;
const COLLECTOR_PATH = ".github/workflows/collect-results.yml";
const newestFirst = (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id;
function isCollector(run) {
  return run?.path === COLLECTOR_PATH && run.head_branch === "main" &&
    Number.isSafeInteger(run.id) && run.id > 0 && Number.isFinite(Date.parse(run.created_at));
}
async function dispatchRecoveryCollector({ github, context, core, date }) {
  const { owner, repo } = context.repo;
  if (![owner, repo].every(value => typeof value === "string" && /^[A-Za-z0-9_.-]+$/.test(value)) ||
      typeof date !== "string" || !/^\d{8}$/.test(date) || !Number.isSafeInteger(context.runId) || context.runId <= 0 ||
      !/^[a-f0-9]{40}$/.test(context.sha || "")) throw new Error("Invalid recovery dispatch context");
  // A receipt identifies this request's run. It does not confirm collection
  // completion, a downstream ledger run or the checkout's current main SHA.
  const receipt = { event: "collector-recovery-dispatch", watchdogRunId: context.runId,
    watchdogContextSha: context.sha, repository: `${owner}/${repo}`, date, ref: "main",
    state: "unknown", httpStatus: null, returnedRunId: null, collectorRun: null };
  const finish = reason => {
    receipt.reason = reason;
    core.info(JSON.stringify(receipt));
    if (receipt.state !== "run-confirmed")
      core.warning(`Recovery dispatch identity is unverified (${reason}); no additional dispatch was attempted.`);
    return receipt;
  };
  let response;
  try {
    response = await github.rest.actions.createWorkflowDispatch({ owner, repo,
      workflow_id: "collect-results.yml", ref: "main", inputs: { date }, return_run_details: true });
  } catch {
    // An exception may follow an accepted request. Never retry or log the raw
    // exception/response, which can contain request credentials and headers.
    finish("dispatch-error");
    throw new Error("Recovery dispatch outcome is unknown; do not resubmit");
  }
  receipt.httpStatus = Number.isInteger(response?.status) && response.status >= 100 && response.status <= 599
    ? response.status : null;
  if (response?.status !== 200 && response?.status !== 204) return finish("unexpected-dispatch-status");
  receipt.state = "accepted";
  if (response.status === 204) return finish("no-run-details");
  const id = response.data?.workflow_run_id;
  if (!Number.isSafeInteger(id) || id <= 0) return finish("invalid-run-id");
  receipt.returnedRunId = id;
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/actions/runs/${id}`;
  const htmlUrl = `https://github.com/${owner}/${repo}/actions/runs/${id}`;
  if (response.data.run_url !== apiUrl || response.data.html_url !== htmlUrl)
    return finish("invalid-dispatch-urls");
  let run;
  try {
    // Read only this exact ID, through the fixed repository endpoint. Do not
    // follow a supplied URL, poll a listing or start another workflow.
    ({ data: run } = await github.rest.actions.getWorkflowRun({ owner, repo, run_id: id }));
  } catch {
    return finish("run-readback-error");
  }
  const createdAt = run?.created_at;
  const validCreatedAt = typeof createdAt === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(createdAt) &&
    Number.isFinite(Date.parse(createdAt)) && new Date(createdAt).toISOString().slice(0, 19) === createdAt.slice(0, 19);
  if (!isCollector(run) || run.id !== id || run.event !== "workflow_dispatch" ||
      typeof run.repository?.full_name !== "string" ||
      run.repository.full_name.toLowerCase() !== `${owner}/${repo}`.toLowerCase() ||
      run.url !== apiUrl || run.html_url !== htmlUrl || !/^[a-f0-9]{40}$/.test(run.head_sha || "") ||
      !validCreatedAt || !["queued", "requested", "pending", "waiting", "in_progress", "completed"].includes(run.status))
    return finish("run-identity-mismatch");
  receipt.state = "run-confirmed";
  receipt.collectorRun = { id, headSha: run.head_sha, createdAt, status: run.status, apiUrl, htmlUrl };
  return finish("run-identity-confirmed");
}
const LISTING_ATTEMPTS = 3;
class ListingSnapshotChanged extends Error {
  constructor(reason, details) {
    super(`Collector run listing ${reason}: ${JSON.stringify(details)}`);
    this.details = { reason, ...details };
  }
}
async function readCollectorWindow({ github, owner, repo, start, end, sleep, log }) {
  // Retry only a pagination inconsistency, from page 1 of the SAME closed
  // window. Never combine pages from different attempts or accept partial data.
  for (let attempt = 1; attempt <= LISTING_ATTEMPTS; attempt++) {
    const seen = new Map();
    let total;
    try {
      for (let page = 1; page <= 10; page++) {
        const { data } = await github.rest.actions.listWorkflowRunsForRepo({ owner, repo,
          branch: "main", created: `${new Date(start).toISOString()}..${new Date(end).toISOString()}`,
          per_page: 100, page });
        const details = { start: new Date(start).toISOString(), end: new Date(end).toISOString(),
          attempt, page, expectedTotal: total ?? null, reportedTotal: data?.total_count ?? null,
          receivedCount: Array.isArray(data?.workflow_runs) ? data.workflow_runs.length : null,
          uniqueCount: seen.size };
        // Malformed responses, capacity limits and invalid identities are not
        // transient pagination changes. API/network exceptions also propagate.
        if (!Number.isInteger(data?.total_count) || data.total_count < 0 || data.total_count > 1000 ||
            !Array.isArray(data.workflow_runs) || data.workflow_runs.length > 100)
          throw new Error(`Collector run listing is invalid or exceeds its limit: ${JSON.stringify(details)}`);
        // Validate the entire page before a retryable inconsistency can mask a
        // malformed/out-of-window row later in the same response.
        for (const run of data.workflow_runs) {
          const created = Date.parse(run?.created_at);
          if (!Number.isSafeInteger(run?.id) || run.id <= 0 || !Number.isFinite(created) || created < start || created > end)
            throw new Error(`Collector run listing returned an invalid or out-of-window run: ${JSON.stringify(details)}`);
        }
        if (total != null && total !== data.total_count)
          throw new ListingSnapshotChanged("changed during pagination", details);
        total = data.total_count;
        for (const run of data.workflow_runs) {
          if (seen.has(run.id))
            throw new ListingSnapshotChanged("contains duplicate runs", { ...details, uniqueCount: seen.size });
          seen.set(run.id, run);
        }
        if (seen.size === total) return [...seen.values()];
        if (data.workflow_runs.length < 100 || page === 10 || seen.size > total)
          throw new ListingSnapshotChanged("pagination is incomplete", { ...details, uniqueCount: seen.size });
      }
    } catch (error) {
      if (!(error instanceof ListingSnapshotChanged)) throw error;
      log(JSON.stringify({ event: "collector-listing-retry", ...error.details,
        retrying: attempt < LISTING_ATTEMPTS }));
      if (attempt === LISTING_ATTEMPTS) throw error;
      await sleep(attempt * 1000);
    }
  }
}
// The workflow-specific first page has returned historical runs while newer
// collectors were present in the repository listing. Read every page of each
// recent window instead, without relying on API order or a delayed event alone.
// Three-hour windows stay below GitHub's 1,000-result filtered-search limit in
// normal operation. A truncated/inconsistent read must not close an incident or
// dispatch a duplicate recovery run.
async function latestCollectorRun({ github, owner, repo, now = new Date(),
  since = scheduledAfter(dueDates(now)[0]), eventRunId,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), log = message => console.warn(message) }) {
  const until = now.getTime();
  if (!Number.isFinite(since) || !Number.isFinite(until) || since > until || until - since > 36 * HOUR)
    throw new Error("Invalid collector lookup window");
  let anchor;
  if (eventRunId != null) {
    const { data } = await github.rest.actions.getWorkflowRun({ owner, repo, run_id: eventRunId });
    if (!isCollector(data) || data.id !== eventRunId || Date.parse(data.created_at) > until)
      throw new Error("Collector completion event does not match main workflow");
    anchor = data;
  }
  let selected;
  for (let end = until; end >= since;) {
    const start = Math.max(since, end - 3 * HOUR);
    const runs = await readCollectorWindow({ github, owner, repo, start, end, sleep, log });
    selected = runs.filter(isCollector).sort(newestFirst)[0];
    if (selected || start === since) break;
    end = start; // Inclusive boundary duplicates across windows are harmless.
  }
  // A known newer event missing from the listing means that read is unreliable.
  // Old events may never replace a newer pending/current collector.
  if (anchor && Date.parse(anchor.created_at) >= since && (!selected || newestFirst(anchor, selected) < 0))
    throw new Error("Collector run listing is older than its completion event");
  if (!selected) return null;
  const { data: current } = await github.rest.actions.getWorkflowRun({ owner, repo, run_id: selected.id });
  if (!isCollector(current) || current.id !== selected.id || current.created_at !== selected.created_at)
    throw new Error("Selected collector run changed identity");
  return current;
}
function dateKey(date) { return date.toISOString().slice(0, 10).replaceAll("-", ""); }
// By 06:00 JST yesterday's nightly collection is due, including scheduler grace.
// Before that deadline, today's unrun races and yesterday's retry are not late.
function dueDates(now = new Date()) {
  const jst = new Date(now.getTime() + 9 * HOUR);
  jst.setUTCDate(jst.getUTCDate() - (jst.getUTCHours() < 6 ? 2 : 1));
  const dates = [dateKey(jst)];
  jst.setUTCDate(jst.getUTCDate() - 1);
  return [...dates, dateKey(jst)];
}
function scheduledAfter(date) {
  return Date.parse(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T14:30:00Z`);
}
function inspectResults(date, data) {
  if (!data) return { date, healthy: false, detail: "公式結果ファイルなし・読取不可" };
  const races = Array.isArray(data.races) ? data.races : [];
  const keys = new Set();
  let completed = 0, voided = 0, failed = 0, pending = 0, invalid = 0;
  for (const race of races) {
    const jcd = Number(race?.jcd), raceNo = Number(race?.raceNo);
    const key = `${jcd}-${raceNo}`;
    if (!Number.isInteger(jcd) || jcd < 1 || jcd > 24 ||
        !Number.isInteger(raceNo) || raceNo < 1 || raceNo > 12 || keys.has(key)) invalid++;
    keys.add(key);
    if (race?.void === true || race?.status === "void") {
      voided++;
      if (race?.resultAvailable === true) invalid++;
    } else if (race?.resultAvailable === true) {
      completed++;
      const ticket = String(race?.trifecta?.combination || "").split("-");
      if (ticket.length !== 3 || !ticket.every(x => /^[1-6]$/.test(x)) ||
          new Set(ticket).size !== 3 || !(Number(race?.trifecta?.payout) > 0)) invalid++;
    } else if (race?.error) failed++;
    else pending++;
  }
  const count = races.length;
  const healthy = data.source === "boatrace-official" && data.date === date &&
    count > 0 && data.raceCount === count && data.complete === true &&
    data.completedRaces === completed && Number(data.voidRaces || 0) === voided &&
    Number(data.pendingRaces) === pending && Number(data.failedRaces) === failed &&
    completed + voided === count && failed === 0 && pending === 0 && invalid === 0;
  return { date, healthy, count, completed, voided, failed, pending, invalid,
    detail: `${completed + voided}/${count}R保存（不成立${voided}・未確定${pending}・取得失敗${failed}・不正${invalid}）` +
      (healthy ? "" : "／公式結果の完成条件を満たしていません") };
}
function stepState(jobs, name) {
  // Failed-job reruns keep successful jobs from earlier attempts. Select each
  // job's latest execution, rather than discarding those successful checkpoints.
  const latest = new Map();
  for (const [index, job] of jobs.entries()) {
    const key = job.name || `job-${index}`;
    if (!latest.has(key) || Number(job.id || 0) > Number(latest.get(key).id || 0)) latest.set(key, job);
  }
  const steps = [...latest.values()].flatMap(job => job.steps || []).filter(step => step.name === name);
  return steps.at(-1)?.conclusion || steps.at(-1)?.status || "未実行";
}
function latestJobProgressAt(jobs) {
  const timestamps = [];
  for (const job of jobs) timestamps.push(job?.started_at, job?.completed_at);
  const parsed = timestamps.map(Date.parse).filter(Number.isFinite);
  return parsed.length ? Math.max(...parsed) : NaN;
}
function evaluate({ now = new Date(), run, jobs = [], results }) {
  const dates = dueDates(now);
  const data = dates.map(date => inspectResults(date, results[date]));
  const problems = data.filter(x => !x.healthy).map(x => `${x.date}: ${x.detail}`);
  const stages = {
    resultSave: stepState(jobs, "Save official results before calibration"),
    calibration: stepState(jobs, "Build prediction calibration"),
    calibrationSave: stepState(jobs, "Save calibration and derived data")
  };
  const active = run && run.status !== "completed";
  if (!run || !(Date.parse(run.created_at) >= scheduledAfter(dates[0])))
    problems.push(`${dates[0]}の夜間収集が期限までに起動していません`);
  if (active) {
    // GitHub sets run_started_at before a concurrency-queued workflow gets a
    // runner. Use the latest job checkpoint so a long queue does not become an
    // incident at the instant useful work finally starts. A genuinely stuck
    // active job still exceeds the same bounded 90-minute allowance.
    const jobProgress = latestJobProgressAt(jobs);
    const started = Number.isFinite(jobProgress) ? jobProgress :
      Date.parse(run.status === "in_progress" ? run.run_started_at : run.created_at);
    const limit = Number.isFinite(jobProgress) || run.status === "in_progress" ? 90 * 60000 : 3 * HOUR;
    if (!(started > now.getTime() - limit)) problems.push("結果収集が長時間実行中・待機中です");
  } else if (run) {
    if (run.conclusion !== "success") problems.push(`結果収集workflow: ${run.conclusion || "不明"}`);
    if (stages.resultSave !== "success") problems.push(`結果保存: ${stages.resultSave}`);
    if (stages.calibration !== "success") problems.push(`校正処理: ${stages.calibration}`);
    if (stages.calibrationSave !== "success") problems.push(`校正・派生データ保存: ${stages.calibrationSave}`);
  }
  // Never close a previous incident while the replacement run is unfinished.
  const healthy = problems.length === 0 && !active;
  const status = problems.length ? "error" : active ? "watching" : "ok";
  const fingerprint = createHash("sha256").update(JSON.stringify({
    runId: run?.id || null, status, problems, stages, data
  })).digest("hex");
  return { healthy, status, problems, stages, data, fingerprint, run };
}
function render(report) {
  return [
    report.healthy ? RECOVERY_HEADING : FAILURE_HEADING,
    "", `<!-- chappy-result-watchdog:${report.fingerprint} -->`, "",
    `- Run: ${report.run?.html_url || "未起動"}`,
    `- 結果保存: ${report.stages.resultSave}`,
    `- 校正処理: ${report.stages.calibration}`,
    `- 校正・派生データ保存: ${report.stages.calibrationSave}`,
    "", ...report.data.map(x => `- ${x.date}: ${x.detail}`),
    ...(report.problems.length ? ["", "検知内容:", ...report.problems.map(x => `- ${x}`)] : []),
    "", "GitHub Actionsで監視しています。同じ状態の通知は繰り返さず、正常復帰時に自動で閉じます。"
  ].join("\n");
}
function notificationFingerprint(message) {
  if (message?.user?.login !== "github-actions[bot]" || typeof message.body !== "string") return null;
  for (const heading of [FAILURE_HEADING, RECOVERY_HEADING]) {
    const prefix = `${heading}\n\n`;
    if (message.body.startsWith(prefix)) {
      return /^<!-- chappy-result-watchdog:([a-f0-9]{64}) -->\n/.exec(message.body.slice(prefix.length))?.[1] || null;
    }
  }
  return null;
}
async function latestNotificationFingerprint({ github, owner, repo, issue }) {
  if (!Number.isSafeInteger(issue.comments) || issue.comments < 0)
    throw new Error("Issue comment count is invalid");
  // Comments arrive oldest first. Work records can fill the latest page, so
  // read backwards until the most recent actual watchdog notification appears.
  // Do not search for ANY matching marker: A -> B -> A must notify again.
  let pagesRead = 0;
  for (let page = Math.ceil(issue.comments / 100); page > 0; page--) {
    if (++pagesRead > 100) throw new Error("Issue comment history exceeds lookup limit");
    const { data } = await github.rest.issues.listComments({ owner, repo,
      issue_number: issue.number, per_page: 100, page });
    if (!Array.isArray(data) || data.length > 100 ||
        data.some(comment => !comment || typeof comment.body !== "string"))
      throw new Error("Issue comment page is invalid");
    for (const comment of data.slice().reverse()) {
      const fingerprint = notificationFingerprint(comment);
      if (fingerprint) return fingerprint;
    }
  }
  return notificationFingerprint(issue);
}
async function syncIssue({ github, owner, repo, report }) {
  const open = await github.paginate(github.rest.issues.listForRepo, { owner, repo, state: "open", per_page: 100 });
  const issue = open.find(x => !x.pull_request && x.title === ISSUE_TITLE);
  if (report.status === "watching") return "waiting";
  const body = render(report);
  if (report.healthy) {
    if (!issue) return "healthy";
    await github.rest.issues.createComment({ owner, repo, issue_number: issue.number, body });
    await github.rest.issues.update({ owner, repo, issue_number: issue.number, state: "closed", state_reason: "completed" });
    return "closed";
  }
  if (!issue) {
    await github.rest.issues.create({ owner, repo, title: ISSUE_TITLE, body });
    return "created";
  }
  if (await latestNotificationFingerprint({ github, owner, repo, issue }) === report.fingerprint) return "unchanged";
  await github.rest.issues.createComment({ owner, repo, issue_number: issue.number, body });
  return "commented";
}
async function runWatchdog({ github, context, core, now = new Date() }) {
  const { owner, repo } = context.repo;
  // Read current main/run state: delayed workflow_run events cannot reopen old incidents.
  const run = await latestCollectorRun({ github, owner, repo, now,
    eventRunId: context.payload?.workflow_run?.id });
  const jobs = run ? await github.paginate(github.rest.actions.listJobsForWorkflowRun, {
    owner, repo, run_id: run.id, filter: "all", per_page: 100 }) : [];
  const { data: branch } = await github.rest.repos.getBranch({ owner, repo, branch: "main" });
  const ref = branch.commit.sha;
  const results = {};
  for (const date of dueDates(now)) {
    try {
      const { data } = await github.rest.repos.getContent({ owner, repo, ref, path: `data/results/${date}.json` });
      if (!data.content || data.encoding !== "base64") throw new Error(`公式結果を読み取れません: ${date}`);
      try { results[date] = JSON.parse(Buffer.from(data.content, "base64").toString("utf8")); }
      catch { results[date] = null; }
    } catch (error) {
      if (error.status !== 404) throw error; // API failure must never close an incident.
      results[date] = null;
    }
  }
  const report = evaluate({ now, run, jobs, results });
  const action = await syncIssue({ github, owner, repo, report });
  core.info(JSON.stringify({ runId: run?.id || null, status: report.status, action, stages: report.stages, data: report.data }));
  await core.summary.addHeading("結果収集監視").addRaw(report.status === "watching"
    ? "結果収集は実行中です。既存の異常Issueは完了確認まで保持します。" : render(report)).write();
  if (report.status === "error") core.setFailed(report.problems.join(" / "));
  return report;
}
module.exports = { ISSUE_TITLE, dueDates, inspectResults, evaluate, render, syncIssue, latestCollectorRun, runWatchdog,
  dispatchRecoveryCollector };
