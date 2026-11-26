'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { prepareBundle } = require('./racer-role-forward.cjs');
const { confirmArtifactNamed } = require('./racer-role-forward-artifact.cjs');
const { writeOnce } = require('./independent-rule-forward.cjs');
const { pointBudgetComparison } = require('./frozen-comparison-fairness.cjs');
const { outcome } = require('./compare-racer-role-ranks.cjs');
const { raceKey } = require('./analysis-input-contract');
const { ARMS, reverse, pair, select } = require('./escape-partner-order-selector.cjs');

const ID = 'escape-partner-order-forward';
const VERSION = `${ID}-v1`;
const REPO = 'takechanman12250711-oss/chappy-boatrace-ai';
const BASE = `data/experiments/${ID}`;
const CONFIG = `config/${ID}.json`;
const MODEL = `${BASE}/model.json`;
const RECEIPTS = `${BASE}/receipts`;
const REPORT = `data/stats/${ID}-report.json`;
const FILES = ['scripts/escape-partner-order-forward.cjs', 'scripts/escape-partner-order-selector.cjs',
  'scripts/racer-role-forward.cjs', 'js/racer-role-strengths.cjs', 'scripts/racer-role-forward-artifact.cjs',
  'scripts/compare-racer-role-ranks.cjs', 'scripts/frozen-comparison-fairness.cjs'];
const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const KEY = /^20\d{6}-(?:0[1-9]|1\d|2[0-4])-(?:[1-9]|1[0-2])$/;
const POSINT = /^[1-9]\d*$/;
const DATE = /^20\d{6}$/;
const TICKET = /^[1-6]-[1-6]-[1-6]$/;
const json = data => `${JSON.stringify(data)}\n`;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const parsed = (root, file) => JSON.parse(fs.readFileSync(path.join(root, file)));
const names = dir => fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
const time = value => typeof value === 'string' ? Date.parse(value) : NaN;
const jstDay = ms => new Date(ms + 9 * 3600000).toISOString().slice(0, 10).replaceAll('-', '');
const increment = (counts, key) => { counts[key] = (counts[key] || 0) + 1; };
const active = (spec, ms) => time(spec.startAt) <= ms && ms < time(spec.endAt);
const stamp = ms => new Date(ms).toISOString();
const requireCheck = (value, reason) => { if (!value) throw new Error(`${ID}: ${reason}`); };

function protocol(root) {
  const bytes = fs.readFileSync(path.join(root, CONFIG)), spec = JSON.parse(bytes);
  requireCheck(spec.version === VERSION && spec.timeZone === 'Asia/Tokyo' && spec.pointsPerArm === 1 &&
    spec.automaticApplication === false && spec.usableForPrediction === false && spec.adoptionGate === null &&
    time(spec.registeredAt) < time(spec.startAt) && time(spec.startAt) < time(spec.endAt) &&
    [spec.startAt, spec.endAt].every(at => /^20\d\d-\d\d-\d\dT00:00:00\+09:00$/.test(at)) &&
    SHA.test(spec.historySha256) && Object.keys(spec.codeSha256 || {}).length === FILES.length, 'registration-invalid');
  for (const file of FILES) {
    const code = fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
    requireCheck(spec.codeSha256[file] === sha(code), 'registered-code-mismatch');
  }
  return { ...spec, hash: sha(bytes) };
}

function loadHistory(root, spec) {
  const bytes = fs.readFileSync(path.join(root, MODEL)), history = JSON.parse(bytes);
  const model = history.model;
  requireCheck(sha(bytes) === spec.historySha256 && history.version === 'escape-partner-role-history-v1' &&
    model?.last === '20261010' && model?.eligibleEscapes === 79602 && model?.recentEscapes === 27627 &&
    model?.venuePrior === 100 && model?.racerPrior === 30 && time(model.availableAt) < time(spec.registeredAt), 'registered-history-mismatch');
  return history;
}

function context(env) {
  const meta = { runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT, workflowHead: env.GITHUB_SHA };
  requireCheck(env.GITHUB_REPOSITORY === REPO && env.GITHUB_REF === 'refs/heads/main' && env.GITHUB_EVENT_NAME !== 'pull_request' &&
    validContext(meta), 'unexpected-workflow');
  return meta;
}

function validContext(meta) {
  return !!meta && POSINT.test(meta.runId) && POSINT.test(meta.runAttempt) && COMMIT.test(meta.workflowHead);
}

function sourceName(key, hash) {
  return `data/note-drafts/${key.slice(0, 8)}/${key}-${hash}.json`;
}

function build(root, relative, spec, history, meta, now) {
  const match = typeof relative === 'string' && /^data\/note-drafts\/(20\d{6})\/(20\d{6}-\d{2}-\d{1,2})-([a-f0-9]{64})\.json$/.exec(relative);
  if (!match || relative !== sourceName(match[2], match[3])) return { rejected: 'invalid-note-path' };
  const bytes = fs.readFileSync(path.join(root, relative));
  if (sha(bytes) !== match[3]) return { rejected: 'note-fingerprint-mismatch' };
  const note = JSON.parse(bytes);
  if (note.sourceCommit !== meta.workflowHead || note.record?.raceKey !== match[2] || !active(spec, now)) return { rejected: 'wrong-source-run-or-period' };
  const prepared = prepareBundle(note, { value: { registeredAt: spec.registeredAt } }, now);
  if (prepared.excluded) return { rejected: prepared.excluded };
  if (!active(spec, time(prepared.sourceObservedAt))) return { rejected: 'observation-outside-period' };
  const result = select(note, prepared, history);
  if (result.rejected) return result;
  const { key, date, method, deadlineAt, sourceObservedAt, generationAuditedAt, courses, boats } = prepared;
  return { snapshot: { version: VERSION, protocolSha256: spec.hash, historySha256: spec.historySha256, ...meta,
    key, date, method, deadlineAt, selectedAt: prepared.capturedAt, observedAt: sourceObservedAt, auditedAt: generationAuditedAt,
    capturedAt: stamp(now), source: { path: relative, sha256: match[3] }, courses,
    racers: Object.fromEntries([...boats].map(([number, row]) => [number, String(row.registerNo)])), ...result } };
}

function validSnapshot(s, spec) {
  if (s?.version !== VERSION || s.protocolSha256 !== spec.hash || s.historySha256 !== spec.historySha256 || !validContext(s) ||
      !KEY.test(s.key) || s.date !== s.key.slice(0, 8) || !/^method:[a-f0-9]{64}$/.test(s.method) ||
      !SHA.test(s.source?.sha256) || s.source.path !== sourceName(s.key, s.source.sha256) ||
      !active(spec, time(s.observedAt)) || !active(spec, time(s.capturedAt)) ||
      !(time(s.observedAt) <= time(s.selectedAt) && time(s.selectedAt) <= time(s.auditedAt) &&
        time(s.auditedAt) <= time(s.capturedAt) && time(s.capturedAt) < time(s.deadlineAt)) || jstDay(time(s.deadlineAt)) !== s.date) return false;
  if (Object.keys(s.courses || {}).length !== 6 || new Set(Object.values(s.courses)).size !== 6 ||
      Object.keys(s.racers || {}).length !== 6 || new Set(Object.values(s.racers)).size !== 6 ||
      ![1, 2, 3, 4, 5, 6].every(boat => /^[1-6]$/.test(String(s.courses[boat])) && /^\d{4}$/.test(s.racers[boat]))) return false;
  const tickets = ARMS.map(key => s.arms?.[key]?.tickets);
  if (!tickets.every(list => Array.isArray(list) && list.length === 1 && TICKET.test(list[0]) && new Set(list[0].split('-')).size === 3)) return false;
  const [restricted, expanded, ordered] = tickets.map(list => list[0]);
  return restricted[0] === expanded[0] && s.courses[expanded[0]] === 1 && pair(restricted) !== pair(expanded) &&
    (ordered === expanded || ordered === reverse(expanded));
}

function validReceipt(row, spec) {
  const s = row?.snapshot, a = row?.artifact;
  return row?.version === `${VERSION}-receipt` && row.archiveContentsVerified === true && validSnapshot(s, spec) &&
    row.snapshotSha256 === sha(json(s)) && SHA.test(row.batchSha256) && Number.isSafeInteger(a?.id) && a.id > 0 &&
    /^sha256:[a-f0-9]{64}$/.test(a.digest) && a.name === `${ID}-${s.runId}-${s.runAttempt}` && a.runId === s.runId &&
    a.workflowHead === s.workflowHead && time(s.capturedAt) < time(a.createdAt) + 1000 && time(a.createdAt) <= time(a.confirmedAt) &&
    time(s.capturedAt) <= time(a.confirmedAt) && time(a.confirmedAt) < time(s.deadlineAt) && active(spec, time(a.confirmedAt));
}

function receiptRows(root, spec, day = null) {
  const rows = [], rejected = {};
  for (const date of names(path.join(root, RECEIPTS)).filter(name => DATE.test(name) && (!day || name === day))) {
    const dir = path.join(root, RECEIPTS, date);
    for (const file of names(dir).filter(name => name.endsWith('.json'))) {
      try {
        const bytes = fs.readFileSync(path.join(dir, file)), row = JSON.parse(bytes);
        requireCheck(validReceipt(row, spec) && row.snapshot.date === date && file === `${row.snapshot.key}-${sha(bytes)}.json`, 'receipt-invalid');
        rows.push(row);
      } catch (error) { increment(rejected, error.message.startsWith(`${ID}:`) ? 'receipt-invalid' : 'receipt-unreadable'); }
    }
  }
  rows.sort((a, b) => time(a.artifact.confirmedAt) - time(b.artifact.confirmedAt) || a.snapshotSha256.localeCompare(b.snapshotSha256));
  return { rows, rejected };
}

function replay(root, s, spec, history) {
  const row = build(root, s.source.path, spec, history,
    { runId: s.runId, runAttempt: s.runAttempt, workflowHead: s.workflowHead }, time(s.capturedAt));
  return isDeepStrictEqual(row.snapshot, s);
}

function createRecorder(root, out, env = process.env, clock = Date.now) {
  const spec = protocol(root), now = clock();
  if (!active(spec, now)) return null;
  const meta = context(env), history = loadHistory(root, spec), seen = new Set(receiptRows(root, spec, jstDay(now)).rows.map(row => row.snapshot.key));
  return { record(noteFile) {
    const result = build(root, noteFile, spec, history, meta, clock());
    const s = result.snapshot;
    if (!s) return result;
    if (seen.has(s.key)) return { rejected: 'race-already-recorded' };
    requireCheck(validSnapshot(s, spec), 'snapshot-invalid');
    writeOnce(path.join(out, 'staged', `${s.key}.json`), json(s));
    seen.add(s.key);
    return { captured: s.key };
  } };
}

function capture(root, out, env = process.env, clock = Date.now) {
  const spec = protocol(root), now = clock(), snapshots = [];
  if (active(spec, now)) {
    const meta = context(env), dir = path.join(out, 'staged');
    for (const file of names(dir).filter(name => name.endsWith('.json'))) {
      const s = parsed(dir, file);
      requireCheck(validSnapshot(s, spec) && file === `${s.key}.json` &&
        Object.entries(meta).every(([key, value]) => s[key] === value), 'staged-snapshot-invalid');
      if (now < time(s.deadlineAt)) snapshots.push(s);
    }
    if (snapshots.length) writeOnce(path.join(out, 'batch.json'), json({ version: VERSION, protocolSha256: spec.hash, ...meta, snapshots }));
  }
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `count=${snapshots.length}\n`);
  return { captured: snapshots.length };
}

async function seal(root, out, env = process.env, fetcher = fetch, sleep) {
  const spec = protocol(root), meta = context(env), history = loadHistory(root, spec);
  const { batch, batchHash, artifact } = await confirmArtifactNamed(out, { ...meta, token: env.GH_TOKEN,
    id: env.ESCAPE_PARTNER_ORDER_ARTIFACT_ID, digest: env.ESCAPE_PARTNER_ORDER_ARTIFACT_DIGEST }, ID, fetcher, sleep);
  requireCheck(batch?.version === VERSION && batch.protocolSha256 === spec.hash &&
    Object.entries(meta).every(([key, value]) => batch[key] === value) && Array.isArray(batch.snapshots) && batch.snapshots.length > 0 &&
    new Set(batch.snapshots.map(s => s.key)).size === batch.snapshots.length, 'batch-invalid');
  for (const s of batch.snapshots) requireCheck(validSnapshot(s, spec) &&
    Object.entries(meta).every(([key, value]) => s[key] === value) && replay(root, s, spec, history), 'batch-replay-failed');
  let sealed = 0, late = 0;
  for (const s of batch.snapshots) {
    if (!active(spec, time(artifact.confirmedAt)) || time(artifact.confirmedAt) >= time(s.deadlineAt)) { late++; continue; }
    const row = { version: `${VERSION}-receipt`, archiveContentsVerified: true, snapshot: s, snapshotSha256: sha(json(s)), batchSha256: batchHash, artifact };
    requireCheck(validReceipt(row, spec), 'receipt-invalid');
    const bytes = json(row);
    writeOnce(path.join(root, RECEIPTS, s.date, `${s.key}-${sha(bytes)}.json`), bytes);
    sealed++;
  }
  return { sealed, late };
}

function reportInputs(root, clock = Date.now) {
  const spec = protocol(root), { rows } = receiptRows(root, spec), inputs = new Set();
  for (const { snapshot } of rows) {
    inputs.add(`/${snapshot.source.path}`);
    if (clock() >= time(spec.endAt)) inputs.add(`/data/results/${snapshot.date}.json`);
  }
  return [...inputs].sort();
}

function report(root, clock = Date.now) {
  const spec = protocol(root), now = clock(), { rows, rejected } = receiptRows(root, spec);
  const history = loadHistory(root, spec), first = new Map();
  for (const row of rows) {
    const s = row.snapshot;
    if (time(row.artifact.confirmedAt) > now) { increment(rejected, 'confirmation-after-report'); continue; }
    let valid = false;
    try { valid = replay(root, s, spec, history); } catch { /* Missing archive source stays visible in rejected. */ }
    if (!valid) { increment(rejected, 'source-replay-failed'); continue; }
    if (!first.has(s.key)) first.set(s.key, s);
  }
  const ended = now >= time(spec.endAt), official = new Map();
  if (ended) {
    for (const date of new Set([...first.values()].map(s => s.date))) {
      const file = `data/results/${date}.json`;
      if (!fs.existsSync(path.join(root, file))) continue;
      const data = parsed(root, file);
      requireCheck(data.date === date && Array.isArray(data.races), 'official-day-invalid');
      for (const result of data.races) {
        const key = raceKey(result);
        if (!first.has(key) || !key.startsWith(`${date}-`)) continue;
        if (!official.has(key)) official.set(key, []);
        official.get(key).push(result);
      }
    }
  }
  const methods = {}, compare = [['restricted', 'expanded'], ['expanded', 'ordered'], ['restricted', 'ordered']];
  for (const s of first.values()) {
    const group = methods[s.method] ||= [];
    const boats = new Map(Object.entries(s.racers).map(([boat, registerNo]) => [Number(boat), { registerNo }]));
    group.push({ key: s.key, ...s.arms, ...(ended ? { result: outcome(official.get(s.key), { ...s, boats }) } : {}) });
  }
  const value = { version: VERSION, phase: now < time(spec.startAt) ? 'not-started' : ended ? 'results' : 'progress-only',
    protocolSha256: spec.hash, historySha256: spec.historySha256, startAt: spec.startAt, endAt: spec.endAt,
    resultsJoined: ended && official.size > 0, sealedRaces: first.size, rejected, byMethod: Object.fromEntries(Object.entries(methods).map(([method, group]) => [method, {
      sealedRaces: group.length, orderChanges: group.filter(row => row.expanded.tickets[0] !== row.ordered.tickets[0]).length,
      ...(ended ? { comparisons: Object.fromEntries(compare.map(([baselineKey, candidateKey]) =>
        [`${baselineKey}/${candidateKey}`, pointBudgetComparison(group, { baselineKey, candidateKey })])) } : {}),
    }])) };
  const output = path.join(root, REPORT), temporary = `${output}.${randomUUID()}.tmp`;
  fs.mkdirSync(path.dirname(output), { recursive: true });
  try { fs.writeFileSync(temporary, json(value), { flag: 'wx' }); fs.renameSync(temporary, output); }
  finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
  return value;
}

if (require.main === module) (async () => {
  const [command, directory] = process.argv.slice(2), root = process.cwd();
  if (command === 'paths') { for (const file of reportInputs(root)) console.log(file); return; }
  if (command === 'report') { console.log(json(report(root)).trim()); return; }
  requireCheck(directory && (command === 'capture' || command === 'seal'), 'usage: capture|seal <stage> or paths|report');
  console.log(json(command === 'capture' ? capture(root, directory) : await seal(root, directory)).trim());
})().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = { protocol, loadHistory, build, validSnapshot, validReceipt, createRecorder, capture, seal, reportInputs, report };
