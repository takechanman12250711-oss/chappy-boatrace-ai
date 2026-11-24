'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const input = require('./analysis-input-contract');
const { assess } = require('./build-race-review-progress');
const { historyValid, prepare, rank } = require('./compare-racer-role-ranks.cjs');
const { buildBaselines } = require('../js/racer-role-strengths.cjs');
const { writeOnce } = require('./independent-rule-forward.cjs');
const { confirmArtifact } = require('./racer-role-forward-artifact.cjs');
const { build } = require('./racer-role-forward-report.cjs');

const REPO = 'takechanman12250711-oss/chappy-boatrace-ai';
const VERSION = 'racer-role-rank-forward-v1';
const CONFIG = 'config/racer-role-forward-v1.json';
const PROFILE_PATH = 'data/stats/racer-skill-patterns.json';
const RECEIPTS = 'data/racer-role-rank-forward';
const REPORT = 'data/stats/racer-role-rank-forward-report.json';
const NOTE = 'data/note-drafts';
const POSITIONS = [2, 3];
const ARMS = ['current', 'courseOnly', 'racer'];
const RACE = /^\d{8}-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])$/;
const SEALED_FILE = /^\d{8}-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])-[a-f0-9]{64}\.json$/;
const hex = /^[a-f0-9]{64}$/;
const commit = /^[a-f0-9]{40}$/;
const id = /^[1-9]\d*$/;
const method = /^method:[a-f0-9]{64}$/;
const json = value => JSON.stringify(value) + '\n';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const time = value => typeof value === 'string' ? Date.parse(value) : NaN;
const hashCode = (root, file) => sha256(fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n'));
const fail = reason => { throw new Error(`racer_role_forward_${reason}`); };

function protocol(root) {
  const value = JSON.parse(fs.readFileSync(path.join(root, CONFIG), 'utf8'));
  const { profile } = value;
  if (value.version !== VERSION || value.targetRaces !== 100 || value.usableForPrediction !== false ||
      value.automaticApplication !== false || value.adoptionGate !== null ||
      !commit.test(profile?.commit || '') || !commit.test(profile?.blob || '') ||
      !(time(profile.committedAt) < time(value.registeredAt))) fail('protocol_invalid');
  const hashes = ['scripts/compare-racer-role-ranks.cjs', 'js/racer-role-strengths.cjs'].map(file => hashCode(root, file));
  const captureRules = [prepareBundle, makeSnapshot].map(rule => sha256(rule.toString().replace(/\r\n/g, '\n')));
  return { value, hash: sha256(json({ value, hashes, captureRules })) };
}

function git(root, args) {
  return execFileSync('git', args, { cwd: root, timeout: 30000, maxBuffer: 32 * 1024 * 1024 });
}

function mainContext(env) {
  if (env.GITHUB_REPOSITORY !== REPO || env.GITHUB_REF !== 'refs/heads/main' ||
      !commit.test(env.GITHUB_SHA || '') || !id.test(env.GITHUB_RUN_ID || '') ||
      !id.test(env.GITHUB_RUN_ATTEMPT || '')) fail('workflow_context');
  return { runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT, workflowHead: env.GITHUB_SHA };
}

function loadHistory(root, spec, env = process.env) {
  const registered = spec.value.profile;
  const object = `${registered.commit}:${PROFILE_PATH}`;
  const inspect = () => git(root, ['rev-parse', '--verify', object]).toString().trim();
  let blob;
  try {
    blob = inspect();
  } catch (error) {
    if (env.GITHUB_ACTIONS !== 'true') throw error;
    mainContext(env);
    git(root, ['fetch', '--no-tags', '--depth=1', '--filter=blob:none', 'origin', registered.commit]);
    blob = inspect();
  }
  const availableAt = git(root, ['show', '-s', '--format=%cI', registered.commit]).toString().trim();
  if (blob !== registered.blob || time(availableAt) !== time(registered.committedAt)) fail('profile_identity');
  const bytes = git(root, ['show', object]);
  const data = JSON.parse(bytes);
  return {
    data,
    source: { commit: registered.commit, blob, availableAt: registered.committedAt, sha256: sha256(bytes),
      lastDate: data.lastDate, generatedAt: data.generatedAt, raceCount: data.raceCount },
    baselines: buildBaselines(data.racers || {}),
  };
}

function files(root, folder, selectedDay) {
  const dir = path.join(root, folder);
  const days = selectedDay ? [selectedDay] : fs.existsSync(dir) ? fs.readdirSync(dir).filter(day => /^\d{8}$/.test(day)) : [];
  return days.flatMap(day => {
    const dayDir = path.join(dir, day);
    return fs.existsSync(dayDir) ? fs.readdirSync(dayDir).filter(file => SEALED_FILE.test(file) && file.startsWith(day + '-'))
      .map(file => path.posix.join(folder, day, file)) : [];
  }).sort();
}

function prepareBundle(bundle, spec, clock) {
  const record = bundle?.record;
  if (!record || !RACE.test(record.raceKey || '') || record.raceKey !== `${record.date}-${record.jcd}-${record.raceNo}` ||
      !commit.test(bundle.sourceCommit || '') || time(record.selectedAt) !== time(bundle.capturedAt) ||
      !(time(spec.value.registeredAt) <= time(record.selectedAt) && time(record.selectedAt) <= time(bundle.generationAudit?.auditedAt) &&
        time(bundle.generationAudit.auditedAt) <= clock && clock < time(record.deadlineAt))) return { excluded: 'clock-or-identity' };
  const reviewed = assess(bundle);
  if (reviewed.reason || reviewed.row.practicalSelectionEvidence?.status !== 'validated' || !method.test(reviewed.method))
    return { excluded: reviewed.reason || 'selection-evidence-unavailable' };

  const p = record.prediction;
  const conditions = p.preRaceConditions;
  if (conditions?.source !== 'boatrace-official' || !(time(conditions.sourceFetchedAt) <= time(record.selectedAt)) ||
      !Array.isArray(conditions.boats) || conditions.boats.some(boat => boat?.courseMappingSource !== 'official-start-image'))
    return { excluded: 'official-course-unavailable' };
  const exhibitionCourses = new Map(record.exhibitionSnapshot.startExhibition.map(row => [Number(row.boat), Number(row.course)]));
  if (conditions.boats.some(boat => exhibitionCourses.get(Number(boat.boatNo)) !== Number(boat.course)))
    return { excluded: 'official-course-conflict' };
  const forecast = { ...record, prediction: { ...p, practicalSelection: {
    candidateValidationEvidence: record.practicalSelectionEvidence.candidateValidationEvidence,
  } } };
  const source = prepare(forecast);
  return source.excluded ? source : { ...source, method: reviewed.method, date: record.date,
    sourceObservedAt: conditions.sourceFetchedAt, generationAuditedAt: bundle.generationAudit.auditedAt,
    noteSourceCommit: bundle.sourceCommit };
}

function makeSnapshot(prepared, sourcePath, bytes, spec, history, meta, capturedAt) {
  const { key, date, method: originMethod, capturedAt: selectedAt, deadlineAt, courses, boats, groups } = prepared;
  if (!(time(prepared.generationAuditedAt) <= time(capturedAt) && time(capturedAt) < time(deadlineAt)) ||
      !historyValid(history?.data, history?.source?.availableAt, date, selectedAt)) return null;
  const sourceSha256 = sha256(bytes);
  if (sourcePath !== `${NOTE}/${date}/${key}-${sourceSha256}.json`) fail('note_source_hash');
  const positions = {};
  for (const position of POSITIONS) {
    if (!groups[position].group) continue;
    positions[position] = { eligibleGroups: groups[position].eligibleGroups,
      fixedPairRanks: groups[position].groups.map(group => rank(group, position, boats, history)) };
  }
  const snapshot = {
    version: VERSION, protocolHash: spec.hash, raceKey: key, date, method: originMethod,
    selectedAt, sourceObservedAt: prepared.sourceObservedAt, generationAuditedAt: prepared.generationAuditedAt,
    deadlineAt, capturedAt, sourcePath, sourceSha256, noteSourceCommit: prepared.noteSourceCommit, ...meta, profile: history.source, courses,
    racers: Object.fromEntries([...boats].map(([boat, row]) => [boat, String(row.registerNo)])),
    positions,
  };
  if (!validSnapshot(snapshot, spec)) fail('snapshot_invalid');
  return snapshot;
}

function validRanks(group, position) {
  const alternatives = group?.alternatives;
  if (!Array.isArray(alternatives) || alternatives.length < 2 || alternatives.length > 4 ||
      new Set(alternatives).size !== alternatives.length || !Number.isFinite(group.priority) ||
      typeof group.source !== 'string' || alternatives.some(ticket => {
        if (typeof ticket !== 'string' || input.normalizeTicket(ticket) !== ticket) return true;
        const boats = ticket.split('-');
        return group.scenario !== `canonical:${boats[0]}` || boats.filter((_, i) => i !== position - 1).join('-') !== group.fixed;
      })) return false;
  return group.current?.tickets?.[0] === alternatives[0] && ARMS.every(arm =>
    Array.isArray(group[arm]?.tickets) && group[arm].tickets.length === 1 && alternatives.includes(group[arm].tickets[0]));
}

function validSnapshot(s, spec) {
  if (s?.version !== VERSION || s.protocolHash !== spec.hash || !RACE.test(s.raceKey || '') || s.date !== s.raceKey.slice(0, 8) ||
      !method.test(s.method || '') || !hex.test(s.sourceSha256 || '') ||
      s.sourcePath !== `${NOTE}/${s.date}/${s.raceKey}-${s.sourceSha256}.json` ||
      !commit.test(s.noteSourceCommit || '') ||
      !commit.test(s.workflowHead || '') || !commit.test(s.codeCommit || '') || !id.test(s.runId || '') || !id.test(s.runAttempt || '') ||
      !(time(spec.value.registeredAt) <= time(s.selectedAt) && time(s.sourceObservedAt) <= time(s.selectedAt) &&
        time(s.selectedAt) <= time(s.generationAuditedAt) && time(s.generationAuditedAt) <= time(s.capturedAt) &&
        time(s.capturedAt) < time(s.deadlineAt))) return false;
  const profile = s.profile;
  if (profile?.commit !== spec.value.profile.commit || profile.blob !== spec.value.profile.blob ||
      profile.availableAt !== spec.value.profile.committedAt || !hex.test(profile.sha256 || '') ||
      !/^\d{8}$/.test(profile.lastDate || '') || !(profile.lastDate < s.date) ||
      !(time(profile.generatedAt) <= time(profile.availableAt) && time(profile.availableAt) <= time(s.selectedAt)) ||
      !Number.isSafeInteger(profile.raceCount) || profile.raceCount < 1) return false;
  const boats = [1, 2, 3, 4, 5, 6];
  if (!s.courses || !s.racers || Object.keys(s.courses).length !== 6 || Object.keys(s.racers).length !== 6 ||
      !boats.every(boat => boats.includes(s.courses[boat]) && /^\d{4}$/.test(s.racers[boat] || '')) ||
      new Set(Object.values(s.courses)).size !== 6 || new Set(Object.values(s.racers)).size !== 6 ||
      !s.positions || typeof s.positions !== 'object' || Array.isArray(s.positions)) return false;
  return Object.entries(s.positions).every(([key, value]) => {
    const ranks = value?.fixedPairRanks;
    return POSITIONS.map(String).includes(key) && Number.isSafeInteger(value?.eligibleGroups) &&
      Array.isArray(ranks) && ranks.length > 0 && ranks.length <= 30 && value.eligibleGroups >= ranks.length &&
      ranks.every(group => validRanks(group, Number(key))) && new Set(ranks.map(group => group.fixed)).size === ranks.length;
  });
}

function validReceipt(receipt, spec) {
  const s = receipt?.snapshot, a = receipt?.artifact;
  return receipt?.version === `${VERSION}-receipt` && validSnapshot(s, spec) && receipt.snapshotHash === sha256(json(s)) &&
    hex.test(receipt.batchHash || '') && receipt.archiveContentsVerified === true &&
    Number.isSafeInteger(a?.id) && a.id > 0 && /^sha256:[0-9a-f]{64}$/.test(a.digest || '') &&
    a.name === `racer-role-rank-forward-${s.runId}-${s.runAttempt}` && a.runId === s.runId && a.workflowHead === s.workflowHead &&
    time(s.capturedAt) < time(a.createdAt) + 1000 && time(s.capturedAt) <= time(a.confirmedAt) &&
    time(a.createdAt) <= time(a.confirmedAt) && time(a.confirmedAt) < time(s.deadlineAt);
}

function readReceipts(root) {
  return files(root, RECEIPTS).map(file => {
    const bytes = fs.readFileSync(path.join(root, file));
    const receipt = JSON.parse(bytes);
    const expected = `${RECEIPTS}/${receipt.snapshot?.date}/${receipt.snapshot?.raceKey}-${sha256(bytes)}.json`;
    if (file !== expected) fail('receipt_file_hash');
    return receipt;
  });
}

function capture(root, out, env = process.env, clock = Date.now, historyLoader = loadHistory) {
  const spec = protocol(root);
  const meta = { ...mainContext(env), codeCommit: git(root, ['rev-parse', 'HEAD']).toString().trim() };
  const seen = new Map();
  for (const receipt of readReceipts(root)) {
    if (!validReceipt(receipt, spec)) fail('previous_receipt_invalid');
    const { raceKey, method: originMethod } = receipt.snapshot;
    if (!seen.has(originMethod)) seen.set(originMethod, new Set());
    seen.get(originMethod).add(raceKey);
  }
  fs.mkdirSync(out, { recursive: true });
  if (fs.readdirSync(out).length) fail('capture_directory_not_empty');
  const today = new Date(clock() + 9 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
  const selected = new Map(), skipped = {};
  let examined = 0;
  const skip = reason => { skipped[reason] = (skipped[reason] || 0) + 1; };
  for (const file of files(root, NOTE, today)) {
    const bytes = fs.readFileSync(path.join(root, file));
    examined++;
    let bundle;
    try { bundle = JSON.parse(bytes); } catch { skip('note-json-invalid'); continue; }
    const candidate = prepareBundle(bundle, spec, clock());
    if (candidate.excluded) { skip(candidate.excluded); continue; }
    if (seen.get(candidate.method)?.has(candidate.key)) { skip('already-sealed'); continue; }
    const key = `${candidate.method}|${candidate.key}`;
    const old = selected.get(key);
    if (!old || time(candidate.capturedAt) > time(old.candidate.capturedAt)) selected.set(key, { candidate, file, bytes });
  }
  const snapshots = [];
  const queue = [...selected.values()].sort((a, b) => time(a.candidate.deadlineAt) - time(b.candidate.deadlineAt) ||
    a.candidate.key.localeCompare(b.candidate.key));
  let history;
  for (const { candidate, file, bytes } of queue) {
    if (!seen.has(candidate.method)) seen.set(candidate.method, new Set());
    if (seen.get(candidate.method).size >= spec.value.targetRaces || time(candidate.deadlineAt) <= clock()) {
      skip('cohort-full-or-deadline-passed');
      continue;
    }
    history ??= historyLoader(root, spec, env);
    const snapshot = makeSnapshot(candidate, file, bytes, spec, history, meta, new Date(clock()).toISOString());
    if (!snapshot) { skip('history-or-deadline-unavailable'); continue; }
    seen.get(candidate.method).add(candidate.key);
    snapshots.push(snapshot);
  }
  if (snapshots.length) writeOnce(path.join(out, 'batch.json'), json({ version: VERSION, ...meta, snapshots }));
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, `count=${snapshots.length}\n`);
  return { examined, captured: snapshots.length, skipped };
}

async function seal(root, out, env = process.env, fetcher = fetch, sleep) {
  const expected = mainContext(env);
  const spec = protocol(root);
  const { batch, batchHash, artifact } = await confirmArtifact(out, { ...expected, id: env.RACER_ROLE_ARTIFACT_ID,
    digest: env.RACER_ROLE_ARTIFACT_DIGEST, token: env.GH_TOKEN }, fetcher, sleep);
  const sameRun = row => Object.entries(expected).every(([key, value]) => row[key] === value);
  const codeCommit = git(root, ['rev-parse', 'HEAD']).toString().trim();
  if (batch?.version !== VERSION || !sameRun(batch) || batch.codeCommit !== codeCommit ||
      !Array.isArray(batch.snapshots) || !batch.snapshots.length ||
      !batch.snapshots.every(s => validSnapshot(s, spec) && sameRun(s) && s.codeCommit === batch.codeCommit)) fail('batch_invalid');
  const seen = new Set();
  const receipts = [];
  let late = 0;
  for (const snapshot of batch.snapshots) {
    const key = `${snapshot.method}|${snapshot.raceKey}`;
    if (seen.has(key)) fail('batch_duplicate');
    seen.add(key);
    if (time(artifact.confirmedAt) >= time(snapshot.deadlineAt)) { late++; continue; }
    const receipt = { version: `${VERSION}-receipt`, snapshotHash: sha256(json(snapshot)), snapshot,
      batchHash, archiveContentsVerified: true, artifact };
    if (!validReceipt(receipt, spec)) fail('receipt_invalid');
    receipts.push(receipt);
  }
  for (const receipt of receipts) {
    const bytes = json(receipt), { date, raceKey } = receipt.snapshot;
    writeOnce(path.join(root, RECEIPTS, date, `${raceKey}-${sha256(bytes)}.json`), bytes);
  }
  return { sealed: receipts.length, late };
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

function report(root, env = process.env, historyLoader = loadHistory) {
  const spec = protocol(root), receipts = readReceipts(root), accepted = [], rejected = {};
  let history;
  for (const receipt of receipts) {
    const s = receipt.snapshot;
    const source = validReceipt(receipt, spec) && path.join(root, s.sourcePath);
    let reason = 'invalid-receipt';
    if (source && fs.existsSync(source)) {
      const bytes = fs.readFileSync(source);
      if (sha256(bytes) === s.sourceSha256) {
        const prepared = prepareBundle(JSON.parse(bytes), spec, time(s.capturedAt));
        if (!prepared.excluded) {
          history ??= historyLoader(root, spec, env);
          const { runId, runAttempt, workflowHead, codeCommit } = s;
          const replay = makeSnapshot(prepared, s.sourcePath, bytes, spec, history, { runId, runAttempt, workflowHead, codeCommit }, s.capturedAt);
          if (json(s) === json(replay)) { accepted.push(receipt); continue; }
        }
      }
      reason = 'source-replay-mismatch';
    } else if (source) reason = 'source-missing';
    rejected[reason] = (rejected[reason] || 0) + 1;
  }
  const wanted = new Set(accepted.map(r => r.snapshot.raceKey)), results = new Map();
  for (const date of new Set(accepted.map(r => r.snapshot.date))) {
    const file = path.join(root, 'data/results', `${date}.json`);
    if (!fs.existsSync(file)) continue;
    const day = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (day.date !== date || !Array.isArray(day.races)) fail('result_day_invalid');
    for (const row of day.races) {
      const key = input.raceKey(row);
      if (!key?.startsWith(date + '-') || !wanted.has(key)) continue;
      if (!results.has(key)) results.set(key, []);
      results.get(key).push(row);
    }
  }
  const value = { ...build({ receipts: accepted, officialResults: results, targetRaces: spec.value.targetRaces }),
    protocolHash: spec.hash, registeredAt: spec.value.registeredAt, profile: spec.value.profile,
    receiptCount: receipts.length, validReceiptCount: accepted.length, rejected };
  const file = path.join(root, REPORT), bytes = json(value);
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== bytes) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file + '.tmp', bytes);
    fs.renameSync(file + '.tmp', file);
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
    fail('invalid_arguments');
  }).then(value => {
    if (mode === 'report-inputs') {
      if (value.length) process.stdout.write(value.join('\n') + '\n');
    } else if (mode === 'report') {
      console.log(JSON.stringify({ receiptCount: value.receiptCount, rejected: value.rejected,
        methods: value.methods.map(({ method, fixedCohortRaces }) => ({ method, fixedCohortRaces })) }));
    } else console.log(JSON.stringify(value));
  }).catch(error => { console.error(error.message); process.exitCode = 1; });
}

module.exports = { protocol, loadHistory, prepareBundle, makeSnapshot, validSnapshot, validReceipt, capture, seal, reportInputs, report };
