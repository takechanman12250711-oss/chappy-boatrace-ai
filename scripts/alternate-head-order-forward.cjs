'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { prepareBundle } = require('./racer-role-forward.cjs');
const autonomous = require('./independent-autonomous-forward.cjs');
const { writeOnce } = require('./independent-rule-forward.cjs');
const { confirmArtifactNamed } = require('./racer-role-forward-artifact.cjs');
const { raceKey } = require('./analysis-input-contract');
const { select } = require('./alternate-head-order-selector.cjs');
const { buildReport } = require('./alternate-head-order-forward-report.cjs');

const ID = 'alternate-head-order-forward';
const VERSION = `${ID}-v1`;
const REPO = 'takechanman12250711-oss/chappy-boatrace-ai';
const CONFIG = `config/${ID}.json`;
const RECEIPTS = `data/experiments/${ID}/receipts`;
const REPORT = `data/stats/${ID}-report.json`;
const PROFILE = 'data/stats/racer-skill-patterns.json';
const SHA256 = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const METHOD = /^method:[a-f0-9]{64}$/;
const KEY = /^20\d{6}-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])$/;
const DIGIT = /^[1-6]$/;
const ELIGIBLE = new Set(['supported-order-differs', 'saved-order-supported']);
const json = value => `${JSON.stringify(value)}\n`;
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const time = value => typeof value === 'string' ? Date.parse(value) : NaN;
const jstDay = stamp => new Date(stamp + 9 * 3600000).toISOString().slice(0, 10).replaceAll('-', '');
const fail = reason => { throw new Error(`${ID}: ${reason}`); };
const increment = (obj, reason) => { obj[reason] = (obj[reason] || 0) + 1; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const list = dir => fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];

function protocol(root) {
  const raw = fs.readFileSync(path.join(root, CONFIG));
  const spec = JSON.parse(raw);
  const code = fs.readFileSync(require.resolve('./alternate-head-order-selector.cjs'), 'utf8').replace(/\r\n/g, '\n');
  if (spec.version !== VERSION || spec.timeZone !== 'Asia/Tokyo' || spec.adoptionGate !== null ||
      spec.automaticApplication !== false || spec.usableForPrediction !== false || spec.pointsPerArm !== 1 ||
      !(time(spec.registeredAt) < time(spec.window?.startAt) && time(spec.window.startAt) < time(spec.window.endAt)) ||
      ![spec.window.startAt, spec.window.endAt].every(at => /^20\d\d-\d\d-\d\dT00:00:00\+09:00$/.test(at)) ||
      spec.selectorSha256 !== sha(code)) fail('registration-invalid');
  return { ...spec, hash: sha(raw) };
}

function mainContext(env) {
  const { GITHUB_REPOSITORY, GITHUB_REF, GITHUB_RUN_ID: runId, GITHUB_RUN_ATTEMPT: runAttempt, GITHUB_SHA: workflowHead } = env;
  if (GITHUB_REPOSITORY !== REPO || GITHUB_REF !== 'refs/heads/main' ||
      !/^[1-9]\d*$/.test(runId) || !/^[1-9]\d*$/.test(runAttempt) || !COMMIT.test(workflowHead)) fail('unexpected-workflow');
  return { runId, runAttempt, workflowHead };
}

function active(spec, clock) {
  return time(spec.window.startAt) <= clock && clock < time(spec.window.endAt);
}

function source(root, file) {
  const bytes = fs.readFileSync(path.join(root, file));
  return { bytes, value: JSON.parse(bytes) };
}

function sourceName(directory, key, hash) {
  return `${directory}/${key.slice(0, 8)}/${key}-${hash}.json`;
}

function materialize(root, date, key) {
  const dir = `data/note-drafts/${date}`;
  return list(path.join(root, dir)).filter(name => name.startsWith(`${key}-`) && SHA256.test(name.slice(key.length + 1, -5)) &&
      name.endsWith('.json')).map(name => {
    const file = `${dir}/${name}`;
    const { bytes, value } = source(root, file);
    if (file !== sourceName('data/note-drafts', key, sha(bytes))) fail('note-source-fingerprint');
    return { file, bytes, value };
  });
}

function loadProfile(root, commit) {
  if (!COMMIT.test(commit)) fail('profile-checkout-identity');
  const bytes = execFileSync('git', ['show', `${commit}:${PROFILE}`], { cwd: root, maxBuffer: 32 * 1024 * 1024 });
  return { sha256: sha(bytes), commit, data: JSON.parse(bytes) };
}

function eligibleSnapshot({ prepared, note, independent, profile, spec, meta, capturedAt }) {
  const independentSnapshot = independent.snapshot;
  const deadline = time(prepared.deadlineAt), captured = time(capturedAt);
  if (!active(spec, captured) || !(time(spec.registeredAt) < time(prepared.capturedAt) &&
      time(prepared.generationAuditedAt) <= captured && time(independent.artifact.confirmedAt) <= captured && captured < deadline) ||
      jstDay(deadline) !== prepared.date) return { decision: 'past-or-outside-cutoff' };
  if (profile.sha256 !== independentSnapshot.partnerStudy.context.history.sha256) return { decision: 'different-sealed-profile' };
  const selection = select({ note: note.value, prepared, independent: independentSnapshot, profile: profile.data });
  if (!ELIGIBLE.has(selection.decision)) return { decision: selection.decision };
  const independentBytes = json(independent);
  const independentHash = sha(independentBytes);
  const noteHash = sha(note.bytes);
  const snapshot = { version: VERSION, protocolHash: spec.hash, ...meta,
    raceKey: prepared.key, date: prepared.date, method: prepared.method, selectedAt: prepared.capturedAt,
    observedAt: prepared.sourceObservedAt, auditedAt: prepared.generationAuditedAt, deadlineAt: prepared.deadlineAt, capturedAt,
    courses: prepared.courses, racers: Object.fromEntries([...prepared.boats].map(([boat, item]) => [boat, String(item.registerNo)])),
    note: { path: note.file, sha256: noteHash }, independent: {
      path: sourceName('data/independent-autonomous-forward', prepared.key, independentHash), sha256: independentHash,
      confirmedAt: independent.artifact.confirmedAt, snapshotHash: independent.snapshotHash,
    },
    profile: { path: PROFILE, sha256: profile.sha256, commit: profile.commit, lastDate: profile.data.lastDate },
    arms: { current: { tickets: [selection.current] }, candidate: { tickets: [selection.candidate] } },
    decision: selection.decision, evidence: selection.evidence,
  };
  if (!validSnapshot(snapshot, spec)) fail('constructed-snapshot-invalid');
  return { snapshot };
}

function validSnapshot(s, spec) {
  if (s?.version !== VERSION || s.protocolHash !== spec.hash || !KEY.test(s.raceKey) || s.date !== s.raceKey.slice(0, 8) ||
      !METHOD.test(s.method) || !/^[1-9]\d*$/.test(s.runId) || !/^[1-9]\d*$/.test(s.runAttempt) || !COMMIT.test(s.workflowHead) ||
      !active(spec, time(s.capturedAt)) || !(time(spec.registeredAt) < time(s.observedAt) && time(s.observedAt) <= time(s.selectedAt) &&
        time(s.selectedAt) <= time(s.auditedAt) && time(s.auditedAt) <= time(s.capturedAt) &&
        time(s.observedAt) <= time(s.independent?.confirmedAt) && time(s.independent.confirmedAt) <= time(s.capturedAt) &&
        time(s.capturedAt) < time(s.deadlineAt)) || jstDay(time(s.deadlineAt)) !== s.date || !ELIGIBLE.has(s.decision)) return false;
  if (!SHA256.test(s.note?.sha256) || s.note.path !== sourceName('data/note-drafts', s.raceKey, s.note.sha256) ||
      !SHA256.test(s.independent?.sha256) || !SHA256.test(s.independent.snapshotHash) ||
      s.independent.path !== sourceName('data/independent-autonomous-forward', s.raceKey, s.independent.sha256) ||
      s.profile?.path !== PROFILE || !SHA256.test(s.profile.sha256) || !COMMIT.test(s.profile.commit) ||
      !/^20\d{6}$/.test(s.profile.lastDate) || s.profile.lastDate >= s.date || !s.evidence || typeof s.evidence !== 'object') return false;
  if (Object.keys(s.courses || {}).length !== 6 || Object.keys(s.racers || {}).length !== 6 ||
      new Set(Object.values(s.courses)).size !== 6 || new Set(Object.values(s.racers)).size !== 6 ||
      [1, 2, 3, 4, 5, 6].some(boat => !DIGIT.test(String(s.courses[boat])) || !/^\d{4}$/.test(s.racers[boat]))) return false;
  const current = s.arms?.current?.tickets, candidate = s.arms?.candidate?.tickets;
  const ticket = value => Array.isArray(value) && value.length === 1 && /^[1-6]-[1-6]-[1-6]$/.test(value[0]) && new Set(value[0].split('-')).size === 3;
  if (!ticket(current) || !ticket(candidate)) return false;
  const [head, second, third] = current[0].split('-');
  const changed = s.decision === 'supported-order-differs';
  return candidate[0] === (changed ? `${head}-${third}-${second}` : current[0]);
}

function validReceipt(row, spec) {
  const s = row?.snapshot, a = row?.artifact;
  return row?.version === `${VERSION}-receipt` && row.archiveContentsVerified === true && validSnapshot(s, spec) &&
    row.snapshotHash === sha(json(s)) && SHA256.test(row.batchHash) && Number.isSafeInteger(a?.id) && a.id > 0 &&
    /^sha256:[a-f0-9]{64}$/.test(a.digest) && a.runId === s.runId && a.workflowHead === s.workflowHead &&
    a.name === `${ID}-${s.runId}-${s.runAttempt}` && time(s.capturedAt) < time(a.createdAt) + 1000 &&
    time(a.createdAt) <= time(a.confirmedAt) && time(s.capturedAt) <= time(a.confirmedAt) &&
    active(spec, time(a.confirmedAt)) && time(a.confirmedAt) < time(s.deadlineAt);
}

function readReceipts(root, spec, day) {
  const all = [], rejected = {};
  for (const date of list(path.join(root, RECEIPTS)).filter(value => /^20\d{6}$/.test(value) && (!day || day === value))) {
    for (const name of list(path.join(root, RECEIPTS, date)).filter(value => value.endsWith('.json'))) {
      const file = `${RECEIPTS}/${date}/${name}`;
      try {
        const { bytes, value } = source(root, file);
        if (!validReceipt(value, spec) || file !== sourceName(RECEIPTS, value.snapshot.raceKey, sha(bytes))) fail('invalid-receipt');
        all.push(value);
      } catch { increment(rejected, 'receipt-invalid'); }
    }
  }
  return { all, rejected };
}

function capture(root, out, env = process.env, clock = Date.now) {
  const spec = protocol(root), meta = mainContext(env), snapshots = [], rejected = {};
  let examined = 0;
  if (active(spec, clock())) {
    const date = jstDay(clock());
    const seen = new Set(readReceipts(root, spec, date).all.map(r => r.snapshot.raceKey));
    const cohort = autonomous.cohort(root, autonomous.protocol(root), date, { pairOnly: true });
    let profile;
    for (const independent of cohort.rows) {
      const { snapshot: s } = independent, key = s.input.raceKey;
      if (seen.has(key) || s.runId !== meta.runId || s.runAttempt !== meta.runAttempt || s.workflowHead !== meta.workflowHead) continue;
      examined++;
      if (s.flowStudy.judgment.decision.status !== 'reference' || time(s.input.deadlineAt) <= clock()) {
        increment(rejected, 'unresolved-or-expired'); continue;
      }
      const matches = materialize(root, date, key).flatMap(note => {
        const prepared = prepareBundle(note.value, { value: { registeredAt: spec.registeredAt } }, clock());
        return !prepared.excluded && prepared.sourceObservedAt === s.input.observedAt && prepared.deadlineAt === s.input.deadlineAt ? [{ note, prepared }] : [];
      }).sort((a, b) => time(a.prepared.capturedAt) - time(b.prepared.capturedAt) || a.note.file.localeCompare(b.note.file));
      if (!matches.length) { increment(rejected, 'matching-normal-source-unavailable'); continue; }
      profile ??= loadProfile(root, env.ALTERNATE_HEAD_ORDER_SOURCE_COMMIT);
      const built = eligibleSnapshot({ ...matches[0], independent, profile, spec, meta, capturedAt: new Date(clock()).toISOString() });
      if (built.snapshot) snapshots.push(built.snapshot);
      else increment(rejected, built.decision);
    }
  }
  if (snapshots.length) writeOnce(path.join(out, 'batch.json'), json({ version: VERSION, protocolHash: spec.hash, ...meta, snapshots }));
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `count=${snapshots.length}\n`);
  return { examined, captured: snapshots.length, rejected };
}

async function seal(root, out, env = process.env, fetcher = fetch, sleep) {
  const spec = protocol(root), meta = mainContext(env);
  const { batch, batchHash, artifact } = await confirmArtifactNamed(out, { ...meta, token: env.GH_TOKEN,
    id: env.ALTERNATE_HEAD_ORDER_ARTIFACT_ID, digest: env.ALTERNATE_HEAD_ORDER_ARTIFACT_DIGEST }, ID, fetcher, sleep);
  const sameRun = row => Object.entries(meta).every(([key, value]) => row[key] === value);
  if (batch?.version !== VERSION || batch.protocolHash !== spec.hash || !sameRun(batch) || !Array.isArray(batch.snapshots) ||
      !batch.snapshots.length || !batch.snapshots.every(s => validSnapshot(s, spec) && sameRun(s)) ||
      new Set(batch.snapshots.map(s => s.raceKey)).size !== batch.snapshots.length) fail('batch-invalid');
  let late = 0, sealed = 0;
  for (const snapshot of batch.snapshots) {
    if (!active(spec, time(artifact.confirmedAt)) || time(artifact.confirmedAt) >= time(snapshot.deadlineAt)) { late++; continue; }
    const row = { version: `${VERSION}-receipt`, snapshotHash: sha(json(snapshot)), snapshot, batchHash, archiveContentsVerified: true, artifact };
    if (!validReceipt(row, spec)) fail('receipt-invalid');
    const bytes = json(row);
    writeOnce(path.join(root, sourceName(RECEIPTS, snapshot.raceKey, sha(bytes))), bytes);
    sealed++;
  }
  return { sealed, late };
}

function reportInputs(root, clock = Date.now) {
  const spec = protocol(root), { all } = readReceipts(root, spec), files = new Set();
  for (const { snapshot: s } of all) {
    files.add(`/${s.note.path}`);
    files.add(`/${s.independent.path}`);
    if (clock() >= time(spec.window.endAt)) files.add(`/data/results/${s.date}.json`);
  }
  return [...files].sort();
}

function report(root, clock = Date.now) {
  const spec = protocol(root), { all, rejected } = readReceipts(root, spec);
  const receipts = all.filter(({ snapshot: s }) => {
    const correct = [s.note, s.independent].every(ref => fs.existsSync(path.join(root, ref.path)) && sha(fs.readFileSync(path.join(root, ref.path))) === ref.sha256);
    if (!correct) increment(rejected, 'source-fingerprint-mismatch');
    return correct;
  });
  const now = clock(), officialResults = new Map();
  if (now >= time(spec.window.endAt)) {
    const keys = new Set(receipts.map(row => row.snapshot.raceKey));
    for (const date of new Set(receipts.map(row => row.snapshot.date))) {
      const file = `data/results/${date}.json`;
      if (!fs.existsSync(path.join(root, file))) continue;
      const { value } = source(root, file);
      if (value.date !== date || !Array.isArray(value.races)) fail('official-result-file-invalid');
      for (const row of value.races) {
        const key = raceKey(row);
        if (key?.slice(0, 8) !== date || !keys.has(key)) continue;
        if (!officialResults.has(key)) officialResults.set(key, []);
        officialResults.get(key).push(row);
      }
    }
  }
  const value = { ...buildReport({ receipts, officialResults, protocol: spec, now }),
    protocolHash: spec.hash, registeredAt: spec.registeredAt, receiptCount: all.length, rejected };
  const file = path.join(root, REPORT), bytes = json(value);
  if (!fs.existsSync(file) || !same(JSON.parse(fs.readFileSync(file, 'utf8')), value)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.tmp`, bytes);
    fs.renameSync(`${file}.tmp`, file);
  }
  return value;
}

if (require.main === module) {
  const [mode, out] = process.argv.slice(2);
  Promise.resolve().then(() => {
    const root = process.cwd();
    if (mode === 'capture' && out) return capture(root, out);
    if (mode === 'seal' && out) return seal(root, out);
    if (mode === 'report' && !out) {
      const { status, sealedRaces, changedRaces, resultsJoined, rejected } = report(root);
      return { status, sealedRaces, changedRaces, resultsJoined, rejected };
    }
    if (mode === 'report-inputs' && !out) {
      const paths = reportInputs(root);
      if (paths.length) process.stdout.write(`${paths.join('\n')}\n`);
      return null;
    }
    fail('invalid-arguments');
  }).then(value => {
    if (value !== null) console.log(JSON.stringify(value));
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { protocol, validSnapshot, validReceipt, eligibleSnapshot, capture, seal, reportInputs, report };
