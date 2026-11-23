'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { assess } = require('./build-race-review-progress');
const input = require('./analysis-input-contract');
const { courseMap } = require('./research-escape-partners.cjs');
const { chooseOfficialResult } = require('./audit-escape-main.cjs');
const { verifiedOptions } = require('../js/racer-role-strengths.cjs');
const { rankThirds } = require('./escape-third-ranks.cjs');
const { writeOnce } = require('./independent-rule-forward.cjs');

const REPO = 'takechanman12250711-oss/chappy-boatrace-ai';
const RECEIPTS = 'data/escape-third-rank-forward';
const VERSION = 'escape-third-rank-forward-v1';
const CONFIG = 'config/escape-third-forward-v1.json';
const ARMS = ['current', 'allMethods', 'escapeOnly'];
const ARTIFACT_RETRY_MS = [2000, 4000];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const hex = /^[0-9a-f]{64}$/;
const commit = /^[0-9a-f]{40}$/;

function validProfile(profile) {
  if (!Number.isSafeInteger(profile?.samples) || profile.samples < 30 || !profile.second || !profile.pair) return false;
  const count = value => Number.isSafeInteger(value) && value >= 0;
  for (const [key, value] of Object.entries(profile.pair)) {
    if (!/^[2-6]-[2-6]$/.test(key) || key[0] === key[2] || !count(value)) return false;
  }
  for (let course = 2; course <= 6; course++) {
    const pairs = Object.entries(profile.pair).filter(([key]) => Number(key[0]) === course);
    if (pairs.reduce((sum, [, n]) => sum + n, 0) !== (profile.second[course] || 0)) return false;
  }
  return Object.entries(profile.second).every(([key, value]) => /^[2-6]$/.test(key) && count(value)) &&
    Object.values(profile.second).reduce((sum, value) => sum + value, 0) === profile.samples;
}

function protocol(root) {
  const value = JSON.parse(fs.readFileSync(path.join(root, CONFIG), 'utf8'));
  const source = value.source;
  if (value.version !== VERSION || value.targetRaces !== 100 || value.automaticApplication !== false || value.adoptionGate !== null ||
      !Number.isFinite(Date.parse(value.registeredAt)) || !commit.test(source?.revision || '') || !hex.test(source?.manifestSha256 || '') ||
      !/^\d{8}$/.test(source?.cutoffDate || '') || !(Date.parse(source.committedAt) < Date.parse(value.registeredAt)) ||
      !validProfile(value.profiles?.all) || !validProfile(value.profiles?.escape) || value.profiles.escape.samples > value.profiles.all.samples ||
      Object.entries(value.profiles.escape.pair).some(([key, n]) => n > (value.profiles.all.pair[key] || 0))) {
    throw new Error('escape_third_protocol_invalid');
  }
  const rankInputs = ['scripts/escape-third-ranks.cjs', 'js/racer-role-strengths.cjs'];
  const hashes = rankInputs.map(file => digest(fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n')));
  return { value, hash: digest(json({ value, hashes })) };
}

function candidateGroups(record, profiles) {
  if (input.preDeadlineReason(record)) return null;
  const p = record.prediction;
  const main = p.verificationEvidence?.mainScenario;
  const headBoatNo = Number(main?.headBoatNo);
  const boats = p.preRaceConditions?.boats;
  const courseByBoat = Array.isArray(boats) && boats.every(Boolean) ? courseMap(boats, true) : null;
  if (main?.type !== 'escape' || Number(main.attackerCourse) !== 1 || courseByBoat?.[headBoatNo] !== 1) return null;

  const tickets = p.practicalTickets?.map(row => input.normalizeTicket(row));
  const evidence = record.practicalSelectionEvidence?.candidateValidationEvidence;
  if (!tickets?.length || tickets.length > 10 || tickets.some(ticket => !ticket) || new Set(tickets).size !== tickets.length ||
      evidence?.status !== 'captured' || evidence.resultUsedForGeneration !== false ||
      JSON.stringify(evidence.finalSelectedTickets) !== JSON.stringify(tickets)) return null;
  const branches = (evidence.branches || []).filter(branch => branch?.qualified === true);
  const options = verifiedOptions({ ...evidence, branches })
    .filter(row => row.scenarioId === `canonical:${headBoatNo}` && row.tickets[0] === headBoatNo);
  const groups = Object.entries(rankThirds(options, courseByBoat, tickets, profiles))
    .sort(([left], [right]) => left.localeCompare(right)).map(([pair, values]) => ({ pair, ...values }));
  return { headBoatNo, courseByBoat, groups, originalTicketsSha256: digest(json(tickets)) };
}

function validSnapshot(snapshot, spec) {
  if (snapshot?.version !== VERSION || snapshot.protocolHash !== spec.hash || snapshot.date !== snapshot.raceKey?.slice(0, 8) ||
      input.raceKey({ raceKey: snapshot.raceKey }) !== snapshot.raceKey || !hex.test(snapshot.sourceSha256 || '') ||
      snapshot.sourcePath !== `data/note-drafts/${snapshot.date}/${snapshot.raceKey}-${snapshot.sourceSha256}.json` ||
      !/^method:[a-f0-9]{64}$/.test(snapshot.method || '') || !hex.test(snapshot.originalTicketsSha256 || '') ||
      !commit.test(snapshot.workflowHead || '') || !commit.test(snapshot.codeCommit || '') ||
      !/^[1-9]\d*$/.test(snapshot.runId || '') || !/^[1-9]\d*$/.test(snapshot.runAttempt || '') ||
      !(Date.parse(spec.value.registeredAt) <= Date.parse(snapshot.selectedAt) &&
        Date.parse(snapshot.selectedAt) <= Date.parse(snapshot.capturedAt) && Date.parse(snapshot.capturedAt) < Date.parse(snapshot.deadlineAt))) return false;
  const courses = snapshot.courseByBoat;
  if (!courses || Object.keys(courses).length !== 6 || new Set(Object.values(courses)).size !== 6 ||
      ![1, 2, 3, 4, 5, 6].every(boat => Number.isInteger(courses[boat]) && courses[boat] >= 1 && courses[boat] <= 6) ||
      courses[snapshot.headBoatNo] !== 1 || !Array.isArray(snapshot.groups) || snapshot.groups.length > 5 ||
      new Set(snapshot.groups.map(group => group.pair)).size !== snapshot.groups.length) return false;
  return snapshot.groups.every(group => typeof group.source === 'string' && Number.isFinite(group.priority) &&
    Array.isArray(group.options) && group.options.length > 0 && group.options.length <= 4 && group.qualifiedThirds === group.options.length &&
    Number.isInteger(group.tiedThirds) && group.tiedThirds >= 1 && group.tiedThirds <= group.options.length &&
    new Set(group.options).size === group.options.length && group.options.every(ticket => input.normalizeTicket(ticket) === ticket &&
      ticket.startsWith(`${group.pair}-`) && ticket.startsWith(`${snapshot.headBoatNo}-`)) &&
    group.current === group.options[0] && ARMS.every(arm => group.options.slice(0, group.tiedThirds).includes(group[arm])));
}

function validReceipt(receipt, spec) {
  const s = receipt?.snapshot, a = receipt?.artifact;
  return receipt?.version === `${VERSION}-receipt` && validSnapshot(s, spec) && receipt.snapshotHash === digest(json(s)) &&
    hex.test(receipt.batchHash || '') && receipt.archiveContentsVerified === true &&
    Number.isSafeInteger(a?.id) && a.id > 0 && /^sha256:[0-9a-f]{64}$/.test(a.digest || '') &&
    a.name === `escape-third-rank-forward-${s.runId}-${s.runAttempt}` && a.runId === s.runId && a.workflowHead === s.workflowHead &&
    Date.parse(s.capturedAt) < Date.parse(a.createdAt) + 1000 && Date.parse(s.capturedAt) <= Date.parse(a.confirmedAt) &&
    Date.parse(a.createdAt) <= Date.parse(a.confirmedAt) &&
    Date.parse(a.confirmedAt) < Date.parse(s.deadlineAt);
}

function snapshotsOnDisk(root, folder, date) {
  const base = path.join(root, folder);
  const days = date ? [date] : fs.existsSync(base) ? fs.readdirSync(base).filter(day => /^\d{8}$/.test(day)) : [];
  return days.flatMap(day => {
    const dir = path.join(base, day);
    return fs.existsSync(dir) ? fs.readdirSync(dir).filter(file => /^\d{8}-\d{2}-\d{1,2}-[a-f0-9]{64}\.json$/.test(file))
      .map(file => path.posix.join(folder, day, file)) : [];
  }).sort();
}

function readReceipts(root) {
  return snapshotsOnDisk(root, RECEIPTS).map(file => {
    const bytes = fs.readFileSync(path.join(root, file));
    const receipt = JSON.parse(bytes);
    if (path.posix.basename(file) !== `${receipt.snapshot?.raceKey}-${digest(bytes)}.json`) throw new Error(`escape_third_receipt_hash: ${file}`);
    return receipt;
  });
}

function makeSnapshot(bundle, sourcePath, bytes, spec, meta, clock) {
  const record = bundle?.record;
  if (!record || !(Date.parse(record.selectedAt) >= Date.parse(spec.value.registeredAt)) || Date.parse(record.deadlineAt) <= clock()) return null;
  const sourceSha256 = digest(bytes);
  if (sourcePath !== `data/note-drafts/${record.date}/${record.raceKey}-${sourceSha256}.json`) throw new Error('escape_third_note_source_hash');
  const reviewed = assess(bundle);
  if (reviewed.reason || reviewed.row.practicalSelectionEvidence?.status !== 'validated') return null;
  const ranks = candidateGroups(record, spec.value.profiles);
  if (!ranks) return null;
  const capturedAt = new Date(clock()).toISOString();
  if (!(Date.parse(capturedAt) < Date.parse(record.deadlineAt))) return null;
  const snapshot = { version: VERSION, protocolHash: spec.hash, raceKey: record.raceKey, date: record.date,
    method: reviewed.method, selectedAt: record.selectedAt, deadlineAt: record.deadlineAt, capturedAt,
    sourcePath, sourceSha256, ...meta, ...ranks };
  if (!validSnapshot(snapshot, spec)) throw new Error('escape_third_snapshot_invalid');
  return snapshot;
}

function mainContext(env) {
  if (env.GITHUB_REPOSITORY !== REPO || env.GITHUB_REF !== 'refs/heads/main' ||
      !commit.test(env.GITHUB_SHA || '') || !/^[1-9]\d*$/.test(env.GITHUB_RUN_ID || '') || !/^[1-9]\d*$/.test(env.GITHUB_RUN_ATTEMPT || '')) {
    throw new Error('escape_third_wrong_context');
  }
  return { runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT, workflowHead: env.GITHUB_SHA };
}

function capture(root, out, env = process.env, clock = Date.now) {
  const meta = { ...mainContext(env), codeCommit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim() };
  const spec = protocol(root);
  const seen = new Map();
  for (const receipt of readReceipts(root)) {
    if (!validReceipt(receipt, spec)) throw new Error('escape_third_old_receipt_invalid');
    const { method, raceKey } = receipt.snapshot;
    if (!seen.has(method)) seen.set(method, new Set());
    seen.get(method).add(raceKey);
  }
  fs.mkdirSync(out, { recursive: true });
  if (fs.readdirSync(out).length) throw new Error('escape_third_capture_directory_not_empty');
  const date = new Date(clock() + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
  const candidates = new Map();
  for (const file of snapshotsOnDisk(root, 'data/note-drafts', date)) {
    const bytes = fs.readFileSync(path.join(root, file));
    const s = makeSnapshot(JSON.parse(bytes), file, bytes, spec, meta, clock);
    if (!s || seen.get(s.method)?.has(s.raceKey)) continue;
    const key = `${s.method}|${s.raceKey}`;
    const previous = candidates.get(key);
    if (!previous || Date.parse(s.selectedAt) > Date.parse(previous.selectedAt)) candidates.set(key, s);
  }
  const snapshots = [...candidates.values()].sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt) || a.raceKey.localeCompare(b.raceKey))
    .filter(s => {
      if (!seen.has(s.method)) seen.set(s.method, new Set());
      const accepted = seen.get(s.method);
      if (accepted.size >= spec.value.targetRaces || Date.parse(s.deadlineAt) <= clock()) return false;
      accepted.add(s.raceKey);
      return true;
    });
  if (snapshots.length) writeOnce(path.join(out, 'batch.json'), json({ version: VERSION, ...meta, snapshots }));
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `count=${snapshots.length}\n`);
  return { captured: snapshots.length };
}

async function seal(root, out, env = process.env, fetcher = fetch, sleep = delay) {
  const expected = mainContext(env);
  const spec = protocol(root);
  const bytes = fs.readFileSync(path.join(out, 'batch.json'));
  const batch = JSON.parse(bytes);
  const id = Number(env.ESCAPE_THIRD_ARTIFACT_ID);
  const hash = 'sha256:' + String(env.ESCAPE_THIRD_ARTIFACT_DIGEST || '').replace(/^sha256:/, '');
  if (batch.version !== VERSION || Object.entries(expected).some(([key, value]) => batch[key] !== value) || !Array.isArray(batch.snapshots) ||
      !batch.snapshots.length || !commit.test(batch.codeCommit || '') ||
      batch.snapshots.some(s => !validSnapshot(s, spec) || s.codeCommit !== batch.codeCommit || Object.entries(expected).some(([key, value]) => s[key] !== value)) ||
      !Number.isSafeInteger(id) || id < 1 || !/^sha256:[0-9a-f]{64}$/.test(hash) || !env.GH_TOKEN) throw new Error('escape_third_batch_invalid');
  const archive = path.join(out, 'downloaded');
  const downloaded = path.join(archive, 'batch.json');
  if (!fs.existsSync(archive) || !fs.lstatSync(archive).isDirectory() ||
      fs.readdirSync(archive).join() !== 'batch.json' || !fs.lstatSync(downloaded).isFile() ||
      !bytes.equals(fs.readFileSync(downloaded))) {
    throw new Error('escape_third_artifact_bytes_unverified');
  }
  // Query the GitHub clock only after reading back and comparing the payload.
  // Metadata may lag the download. Three requests and the delays fit within the step timeout.
  const url = `https://api.github.com/repos/${REPO}/actions/artifacts/${id}`;
  let response;
  for (let attempt = 0; ; attempt++) {
    response = await fetcher(url, {
      signal: AbortSignal.timeout(10000), cache: 'no-store',
      headers: { Authorization: `Bearer ${env.GH_TOKEN}`, Accept: 'application/vnd.github+json' },
    });
    const retryable = response.status === 404 || (response.status >= 500 && response.status < 600);
    if (response.ok || !retryable || attempt === ARTIFACT_RETRY_MS.length) break;
    await sleep(ARTIFACT_RETRY_MS[attempt]);
  }
  if (!response.ok) throw new Error('escape_third_artifact_unavailable');
  const artifact = await response.json();
  const rawDate = response.headers.get('date');
  const server = Date.parse(rawDate);
  const name = `escape-third-rank-forward-${expected.runId}-${expected.runAttempt}`;
  if (!Number.isFinite(server) || new Date(server).toUTCString() !== rawDate || artifact.id !== id || artifact.digest !== hash || artifact.expired !== false ||
      artifact.name !== name || String(artifact.workflow_run?.id) !== expected.runId || artifact.workflow_run?.head_sha !== expected.workflowHead) {
    throw new Error('escape_third_artifact_identity');
  }
  const confirmedAt = new Date(server + 1000).toISOString();
  const batchHash = digest(bytes);
  let sealed = 0, late = 0;
  for (const snapshot of batch.snapshots) {
    if (Date.parse(confirmedAt) >= Date.parse(snapshot.deadlineAt)) { late++; continue; }
    const receipt = { version: `${VERSION}-receipt`, snapshotHash: digest(json(snapshot)), snapshot, batchHash, archiveContentsVerified: true,
      artifact: { id, digest: hash, name, runId: expected.runId, workflowHead: expected.workflowHead, createdAt: artifact.created_at, confirmedAt } };
    if (!validReceipt(receipt, spec)) throw new Error('escape_third_receipt_invalid');
    const output = json(receipt);
    writeOnce(path.join(root, RECEIPTS, snapshot.date, `${snapshot.raceKey}-${digest(output)}.json`), output);
    sealed++;
  }
  return { sealed, late };
}

function reportInputs(root) {
  const spec = protocol(root);
  const paths = new Set();
  for (const receipt of readReceipts(root)) {
    if (!validReceipt(receipt, spec)) continue;
    const { sourcePath, date } = receipt.snapshot;
    paths.add('/' + sourcePath);
    paths.add(`/data/results/${date}.json`);
  }
  return [...paths].sort();
}

function report(root) {
  const spec = protocol(root);
  const receipts = readReceipts(root);
  const valid = new Set(receipts.filter(receipt => {
    if (!validReceipt(receipt, spec)) return false;
    const s = receipt.snapshot;
    const file = path.join(root, s.sourcePath);
    if (!fs.existsSync(file)) return false;
    const source = fs.readFileSync(file);
    if (digest(source) !== s.sourceSha256) return false;
    const reconstructed = makeSnapshot(JSON.parse(source), s.sourcePath, source, spec, {
      runId: s.runId, runAttempt: s.runAttempt, workflowHead: s.workflowHead, codeCommit: s.codeCommit,
    }, () => Date.parse(s.capturedAt));
    return reconstructed !== null && json(reconstructed) === json(s);
  }));
  const wanted = new Set([...valid].map(receipt => receipt.snapshot.raceKey));
  const results = new Map();
  for (const date of new Set([...valid].map(receipt => receipt.snapshot.date))) {
    const file = path.join(root, 'data/results', `${date}.json`);
    if (!fs.existsSync(file)) continue;
    for (const row of JSON.parse(fs.readFileSync(file, 'utf8')).races || []) {
      const key = input.raceKey(row, date);
      if (wanted.has(key) && input.isOfficialResultSource(row)) {
        results.set(key, chooseOfficialResult(results.get(key), row));
      }
    }
  }
  const value = { protocolHash: spec.hash, registeredAt: spec.value.registeredAt, historicalSource: spec.value.source,
    ...require('./escape-third-forward-report.cjs').build({ receipts, officialResults: results, targetRaces: spec.value.targetRaces,
      validateReceipt: receipt => valid.has(receipt) }) };
  const file = path.join(root, 'data/stats/escape-third-rank-forward-report.json');
  const bytes = json(value);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== bytes) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, bytes);
    fs.renameSync(`${file}.tmp`, file);
  }
  return value;
}

if (require.main === module) {
  const [mode, out] = process.argv.slice(2);
  Promise.resolve().then(() => {
    if (mode === 'capture' && out) return capture(process.cwd(), out);
    if (mode === 'seal' && out) return seal(process.cwd(), out);
    if (mode === 'report-inputs' && !out) return reportInputs(process.cwd());
    if (mode === 'report' && !out) return report(process.cwd());
    throw new Error('Usage: node scripts/escape-third-forward.cjs capture|seal DIR or report-inputs|report');
  }).then(value => {
    if (mode === 'report-inputs') {
      if (value.length) process.stdout.write(value.join('\n') + '\n');
    } else {
      console.log(JSON.stringify(value));
    }
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { protocol, candidateGroups, validSnapshot, validReceipt, makeSnapshot, capture, seal, reportInputs, report };
