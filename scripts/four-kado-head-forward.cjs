'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { writeOnce } = require('./independent-rule-forward.cjs');
const { pointBudgetComparison } = require('./frozen-comparison-fairness.cjs');

const REPO = 'takechanman12250711-oss/chappy-boatrace-ai';
const PREFIX = 'four-kado-head-forward';
const RESEARCH = 'four-kado-alternate-head-forward-v1';
const CONFIG = 'config/four-kado-head-forward-v1.json';
const RECEIPTS = 'data/experiments/four-kado-head-forward';
const REPORT = 'data/stats/four-kado-head-forward-report.json';
const PROTOCOL_HASH = 'b59ebbfcf9cbf49e1d4660f53b95489670148de500e835f5633c2bda8966eb47';
const IMPLEMENTATION = 'scripts/four-kado-head-protection.cjs';
const IMPLEMENTATION_SHA256 = '6a973ded5e626529a8291c9b76cb8945319c8ec979a4113298cb72667dbf8c16';
const REGISTRATION = {
  commit: '6fa45f306c039cbe6a58d086dba30ad1dbdfe374',
  blob: 'b8708e99c9a18a383b7fced45ddcfef37937b9ff',
  path: 'data/four-kado-last-head-forward-v1/registration.json',
  confirmedUpperAt: '2026-11-24T09:22:38.000Z',
};
const WINDOW = {
  start: '2026-12-03T00:00:00+09:00',
  endExclusive: '2026-12-17T00:00:00+09:00',
};
const START = Date.parse(WINDOW.start);
const END = Date.parse(WINDOW.endExclusive);
const FLAGS = { usableForPrediction: false, automaticApplication: false, adoptionGate: null };
const DECISIONS = new Set(['original-head-still-present', 'official-course-or-independent-head',
  'unchanged-original-head-evidence', 'no-safe-donor', 'one-safe-swap-retaining-rescue']);
const HEX = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const ID = /^[1-9]\d*$/;
const RACE = /^\d{8}-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])$/;
const VALID_FINISH = /^([1-6]-){2}[1-6]$/;
const sha = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const stageJson = value => JSON.stringify(value, null, 2) + '\n';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const order = (a, b) => time(a.artifact.confirmedAt) - time(b.artifact.confirmedAt) ||
  a.snapshotHash.localeCompare(b.snapshotHash);
const deny = reason => { throw new Error('four_kado_head_forward_' + reason); };

function time(value) {
  const match = typeof value === 'string' &&
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(\.\d{3})?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!match) return NaN;
  const wall = match[1] + (match[2] || '.000') + 'Z';
  const parsed = Date.parse(wall);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === wall ? Date.parse(value) : NaN;
}

function onDay(epoch, day) {
  return Number.isFinite(epoch) && new Date(epoch + 9 * 3600000).toISOString().slice(0, 10).replaceAll('-', '') === day;
}

function protocol(root) {
  const raw = fs.readFileSync(path.join(root, CONFIG));
  if (sha(raw) !== PROTOCOL_HASH) deny('protocol_hash');
  const value = JSON.parse(raw);
  if (value.researchId !== RESEARCH || time(value.registeredAt) > time(REGISTRATION.confirmedUpperAt) ||
      time(REGISTRATION.confirmedUpperAt) >= START || value.unitStakeYen !== 100) deny('protocol_invalid');
  const fixedSources = { ...value.selectorDependencies, [IMPLEMENTATION]: IMPLEMENTATION_SHA256 };
  for (const [relative, expected] of Object.entries(fixedSources)) {
    const text = fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
    if (sha(text) !== expected) deny('fixed_source_changed: ' + relative);
  }
  return value;
}

async function verifyRegistration(config, env, fetcher = fetch) {
  const url = 'https://api.github.com/repos/' + REPO + '/contents/' + REGISTRATION.path + '?ref=' + REGISTRATION.commit;
  const headers = { Accept: 'application/vnd.github+json' };
  if (env.GH_TOKEN) headers.Authorization = 'Bearer ' + env.GH_TOKEN;
  const response = await fetcher(url, { headers, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) deny('registration_unavailable');
  const metadata = await response.json();
  if (metadata.path !== REGISTRATION.path || metadata.type !== 'file' || metadata.sha !== REGISTRATION.blob ||
      metadata.encoding !== 'base64' || typeof metadata.content !== 'string') deny('registration_identity');
  const bytes = Buffer.from(metadata.content, 'base64');
  const gitBlob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
  const registered = JSON.parse(bytes);
  if (gitBlob !== REGISTRATION.blob || registered.researchId !== RESEARCH ||
      registered.kind !== 'protocol-sha256-commitment' || registered.protocolSha256 !== PROTOCOL_HASH ||
      registered.selectorSha256 !== config.selectorSha256 || !same(registered.fixedWindowJst, WINDOW) ||
      registered.use !== 'research-only' || registered.autoApply !== false) deny('registration_content');
}

function mainContext(env) {
  if (env.GITHUB_REPOSITORY !== REPO || env.GITHUB_REF !== 'refs/heads/main' || env.GITHUB_EVENT_NAME === 'pull_request' ||
      !COMMIT.test(env.GITHUB_SHA || '') || !ID.test(env.GITHUB_RUN_ID || '') ||
      !ID.test(env.GITHUB_RUN_ATTEMPT || '')) deny('workflow_context');
  return { runId: env.GITHUB_RUN_ID, runAttempt: env.GITHUB_RUN_ATTEMPT, workflowHead: env.GITHUB_SHA };
}

const validTicket = ticket => typeof ticket === 'string' && VALID_FINISH.test(ticket) && new Set(ticket.split('-')).size === 3;
const validTickets = tickets => Array.isArray(tickets) && tickets.length > 0 && tickets.length <= 10 &&
  tickets.every(validTicket) && new Set(tickets).size === tickets.length;
const ticketsOf = rows => Array.isArray(rows) ? rows.map(row => typeof row === 'string' ? row : row?.ticket) : null;
const pairOf = ticket => ticket.slice(0, 3);

function validArm(arm) {
  return validTickets(arm?.tickets) && arm.points === arm.tickets.length && arm.sha256 === sha(JSON.stringify(arm.tickets));
}

function sixMap(value, item) {
  const keys = ['1', '2', '3', '4', '5', '6'];
  return value && same(Object.keys(value).sort(), keys) &&
    keys.every(key => item(value[key])) && new Set(Object.values(value)).size === 6;
}

function validateStage(s, meta) {
  const fetched = time(s?.conditions?.sourceFetchedAt);
  const selected = time(s?.selectedAt), audited = time(s?.auditedAt);
  const captured = time(s?.capturedAt), deadline = time(s?.deadlineAt);
  const { A, C } = s?.arms || {};
  const { note, selector, decision } = s || {};
  if (s?.schemaVersion !== 1 || s.researchId !== RESEARCH || s.protocolSha256 !== PROTOCOL_HASH ||
      s.implementationSha256 !== IMPLEMENTATION_SHA256 ||
      !RACE.test(s.raceKey || '') || s.date !== s.raceKey.slice(0, 8) || !onDay(deadline, s.date) ||
      !HEX.test(s.method || '') || !(fetched <= selected && START <= selected && selected <= audited &&
        audited <= captured && captured < deadline && deadline <= END) ||
      s.officialResultRead !== false || s.oddsUsed !== false || s.usableForPrediction !== false ||
      s.automaticApplication !== false || !HEX.test(note?.sha256 || '') ||
      note.sourceCommit !== meta.workflowHead || !COMMIT.test(note.sourceCommit || '') ||
      note.path !== 'data/note-drafts/' + s.date + '/' + s.raceKey + '-' + note.sha256 + '.json' ||
      !sixMap(s.conditions.courses, value => Number.isInteger(value) && value >= 1 && value <= 6) ||
      !sixMap(s.conditions.racers, value => typeof value === 'string' && /^\d{4}$/.test(value)) ||
      !validArm(A) || !validArm(C) || A.points !== C.points ||
      selector?.source !== 'live-wrapped-selection-pre-rescue' || !validTickets(selector.beforeTickets) ||
      !HEX.test(selector.validationSha256 || '') || typeof selector.executionPresent !== 'boolean' ||
      selector.mainScenario?.label !== '4カド攻め' || typeof selector.mainScenario.type !== 'string' ||
      (selector.mainScenario.attackerCourse !== null && !Number.isInteger(selector.mainScenario.attackerCourse)) ||
      (selector.mainScenario.headBoatNo !== null && !Number.isInteger(selector.mainScenario.headBoatNo)) ||
      (selector.projectedSha256 !== undefined && !HEX.test(selector.projectedSha256 || '')) ||
      !DECISIONS.has(decision?.code)) deny('staged_invalid');

  const { beforeTickets } = selector;
  const { removedTicket, rescueTicket, donorTicket } = decision;
  if (rescueTicket !== '1-2-4' || beforeTickets.includes(rescueTicket) ||
      beforeTickets.at(-1) !== removedTicket ||
      !same([...beforeTickets.slice(0, -1), rescueTicket], A.tickets)) deny('staged_rescue_invariants');
  if (decision.code === 'one-safe-swap-retaining-rescue') {
    const retainedPairs = new Set(C.tickets.map(pairOf));
    const main = selector.mainScenario;
    if (!validTicket(donorTicket) || !A.tickets.includes(donorTicket) || ['1-2-3', rescueTicket].includes(donorTicket) ||
        A.tickets.some(ticket => ticket[0] === removedTicket[0]) ||
        main.type !== 'fourAttack' || main.attackerCourse !== 4 || s.conditions.courses[main.headBoatNo] !== 4 ||
        s.conditions.courses[1] !== 1 || Number(removedTicket[0]) === main.headBoatNo ||
        !same([...beforeTickets.filter(ticket => ticket !== donorTicket), rescueTicket], C.tickets) ||
        ![...A.tickets, ...beforeTickets].every(ticket => retainedPairs.has(pairOf(ticket))) ||
        typeof decision.alternateEvidence?.branchId !== 'string' || !decision.alternateEvidence.branchId)
      deny('staged_swap_invariants');
  } else if (donorTicket !== null || !same(A.tickets, C.tickets)) deny('staged_unchanged_invariants');
}

function validateNote(root, s) {
  const file = path.join(root, s.note.path);
  if (!fs.lstatSync(file).isFile()) deny('source_not_regular');
  const raw = fs.readFileSync(file);
  if (sha(raw) !== s.note.sha256) deny('source_hash');
  const bundle = JSON.parse(raw), record = bundle.record, prediction = record?.prediction;
  const e = record?.practicalSelectionEvidence, review = record?.reviewEvidence, audit = bundle.generationAudit;
  const conditions = prediction?.preRaceConditions;
  if (bundle.version !== 'note-draft-bundle-v1' || record?.publicationPolicy !== 'all-races-v1' ||
      bundle.sourceCommit !== s.note.sourceCommit || bundle.capturedAt !== s.selectedAt ||
      record.raceKey !== s.raceKey || record.date !== s.date ||
      record.raceKey !== [record.date, record.jcd, record.raceNo].join('-') ||
      record.selectedAt !== s.selectedAt || record.deadlineAt !== s.deadlineAt ||
      audit?.contentReady !== true || audit.raceKey !== s.raceKey || audit.auditedAt !== s.auditedAt ||
      review?.version !== 'race-review-evidence-v1' || review.method !== s.method ||
      review.predictionMode !== 'server_pre_deadline' || review.officialResultUsedForPrediction !== false ||
      prediction.officialResultUsedForPrediction === true ||
      conditions?.source !== 'boatrace-official' || conditions.sourceTiming !== 'pre_deadline' ||
      conditions.officialResultUsed !== false || conditions.sourceFetchedAt !== s.conditions.sourceFetchedAt ||
      e?.status !== 'captured' || e.resultUsedForGeneration !== false ||
      ![bundle.baselinePracticalTickets, prediction.practicalTickets, e.practicalTickets, bundle.article?.practicalTickets]
        .every(rows => same(ticketsOf(rows), s.arms.A.tickets))) deny('source_identity');
  require('./note-exhibition').requireExhibition(record);
  const exhibition = new Map(record.exhibitionSnapshot.startExhibition.map(row => [Number(row.boat), Number(row.course)]));
  if (conditions.boats?.length !== 6 || new Set(conditions.boats.map(boat => Number(boat.boatNo))).size !== 6 ||
      conditions.boats.some(boat => boat.courseOfficial !== true || boat.courseMappingSource !== 'official-start-image' ||
        s.conditions.courses[boat.boatNo] !== Number(boat.course) || s.conditions.racers[boat.boatNo] !== String(boat.registerNo) ||
        exhibition.get(Number(boat.boatNo)) !== Number(boat.course))) deny('source_courses');
  const { savedRescueProof } = require('../js/forecast-reader-contract');
  const proof = savedRescueProof({ prediction, finalRows: prediction.practicalTickets, record, evidence: e,
    copies: [bundle.baselinePracticalTickets, bundle.article.practicalTickets] });
  if (proof?.kind !== 'fourKadoEscapeRescueFixed5' || !same(proof.before, s.selector.beforeTickets) ||
      !same(proof.after, s.arms.A.tickets) || proof.meta.replacedTicket !== s.decision.removedTicket ||
      proof.meta.ticket !== s.decision.rescueTicket) deny('source_rescue');
  const projected = e.candidateValidationEvidence?.diagnostic?.originalGeneratorSnapshot;
  if (s.selector.projectedSha256 !== undefined &&
      (!projected || sha(JSON.stringify(projected)) !== s.selector.projectedSha256)) deny('source_projected_hash');
  const main = prediction.verificationEvidence?.mainScenario;
  if (!same({ type: main?.type || '', label: main?.label || '',
    attackerCourse: Number(main?.attackerCourse) || null,
    headBoatNo: Number(main?.headBoatNo ?? main?.attackerBoatNo) || null }, s.selector.mainScenario)) deny('source_scenario');
  const execution = e.candidatePromotionExecutionEvidence;
  if (execution?.status === 'captured' && (!s.selector.executionPresent ||
      !same(execution.selectorFinalTickets, proof.before) || !same(execution.observedFinalTickets, proof.after))) deny('source_execution');
}

function fileNames(dir) {
  const entry = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!entry) return [];
  if (!entry.isDirectory()) deny('directory_invalid');
  return fs.readdirSync(dir).sort();
}

function readRow(file) {
  if (!fs.lstatSync(file).isFile()) deny('row_not_regular');
  const raw = fs.readFileSync(file);
  return { raw, value: JSON.parse(raw) };
}

function counts(record, reason) {
  record[reason] = (record[reason] || 0) + 1;
}

function output(env, result) {
  if (env.GITHUB_OUTPUT) fs.appendFileSync(env.GITHUB_OUTPUT, 'count=' + result.count + '\n');
  return result;
}

async function capture(root, out, { env = process.env, clock = Date.now, fetcher = fetch } = {}) {
  const config = protocol(root), meta = mainContext(env);
  const now = clock();
  if (now < START || now >= END) return output(env, { count: 0, status: 'outside-window', excluded: {} });
  const folder = path.join(out, 'staged');
  const names = fileNames(folder).filter(name => name.endsWith('.json'));
  if (!names.length) return output(env, { count: 0, status: 'no-staged-evidence', excluded: {} });
  const excluded = {}, snapshots = [];
  await verifyRegistration(config, env, fetcher);
  for (const name of names) {
    try {
      const { raw, value } = readRow(path.join(folder, name));
      const stagedSha256 = sha(raw);
      if (name !== value.raceKey + '-' + stagedSha256 + '.json' ||
          !raw.equals(Buffer.from(stageJson(value)))) deny('staged_file_hash');
      validateStage(value, meta);
      validateNote(root, value);
      const captured = clock();
      if (!(time(value.capturedAt) <= captured && captured < time(value.deadlineAt))) deny('staged_late');
      snapshots.push({ stage: value, stagedSha256, ...meta, capturedAt: new Date(captured).toISOString() });
    } catch (error) {
      counts(excluded, error.message);
    }
  }
  const valid = snapshots.filter(snapshot => clock() < time(snapshot.stage.deadlineAt));
  if (valid.length !== snapshots.length) excluded.four_kado_head_forward_batch_late = snapshots.length - valid.length;
  if (valid.length) fs.writeFileSync(path.join(out, 'batch.json'),
    json({ version: PREFIX + '-batch-v1', protocolHash: PROTOCOL_HASH, implementationSha256: IMPLEMENTATION_SHA256,
      registration: REGISTRATION, ...meta, snapshots: valid }), { flag: 'wx' });
  return output(env, { count: valid.length, status: valid.length ? 'captured' : 'no-valid-evidence', excluded });
}

function validReceipt(root, receipt) {
  const { snapshot: s, artifact: a } = receipt;
  if (receipt.version !== PREFIX + '-receipt-v1' || receipt.protocolHash !== PROTOCOL_HASH ||
      receipt.implementationSha256 !== IMPLEMENTATION_SHA256 ||
      !same(receipt.registration, REGISTRATION) || receipt.archiveContentsVerified !== true ||
      !HEX.test(receipt.batchHash || '') || receipt.snapshotHash !== sha(json(s)) ||
      s.stagedSha256 !== sha(stageJson(s.stage)) ||
      !ID.test(s.runId || '') || !ID.test(s.runAttempt || '') || !COMMIT.test(s.workflowHead || '') ||
      !Number.isSafeInteger(a?.id) || a.id < 1 || !/^sha256:[a-f0-9]{64}$/.test(a.digest || '') ||
      a.name !== [PREFIX, s.runId, s.runAttempt].join('-') || a.runId !== s.runId || a.workflowHead !== s.workflowHead ||
      !(time(s.stage.capturedAt) <= time(s.capturedAt) && time(s.capturedAt) < time(a.createdAt) + 1000 &&
        time(s.capturedAt) <= time(a.confirmedAt) && time(a.createdAt) <= time(a.confirmedAt) &&
        time(a.confirmedAt) < time(s.stage.deadlineAt))) deny('receipt_invalid');
  validateStage(s.stage, s);
  validateNote(root, s.stage);
}

async function seal(root, out, { env = process.env, fetcher = fetch, sleep } = {}) {
  const config = protocol(root), meta = mainContext(env);
  await verifyRegistration(config, env, fetcher);
  const { confirmArtifactNamed } = require('./racer-role-forward-artifact.cjs');
  const { batch, batchHash, artifact } = await confirmArtifactNamed(out, {
    ...meta, id: env.FOUR_KADO_HEAD_ARTIFACT_ID, digest: env.FOUR_KADO_HEAD_ARTIFACT_DIGEST, token: env.GH_TOKEN,
  }, PREFIX, fetcher, sleep);
  if (batch?.version !== PREFIX + '-batch-v1' || batch.protocolHash !== PROTOCOL_HASH ||
      batch.implementationSha256 !== IMPLEMENTATION_SHA256 ||
      !same(batch.registration, REGISTRATION) || !Array.isArray(batch.snapshots) || !batch.snapshots.length ||
      Object.entries(meta).some(([k, v]) => batch[k] !== v)) deny('batch_invalid');
  const excluded = {}, receipts = [];
  for (const snapshot of batch.snapshots) {
    try {
      if (Object.entries(meta).some(([k, v]) => snapshot[k] !== v)) deny('snapshot_workflow');
      const receipt = { version: PREFIX + '-receipt-v1', protocolHash: PROTOCOL_HASH,
        implementationSha256: IMPLEMENTATION_SHA256, registration: REGISTRATION,
        archiveContentsVerified: true, batchHash, snapshotHash: sha(json(snapshot)), snapshot, artifact };
      validReceipt(root, receipt);
      receipts.push(receipt);
    } catch (error) {
      counts(excluded, error.message);
    }
  }
  for (const receipt of receipts) {
    const raw = json(receipt), { date, raceKey } = receipt.snapshot.stage;
    writeOnce(path.join(root, RECEIPTS, date, raceKey + '-' + sha(raw) + '.json'), raw);
  }
  return { sealed: receipts.length, excluded };
}

function loadReceipts(root) {
  const rejected = {}, receipts = [], identities = new Map(), collisions = new Set();
  const dir = path.join(root, RECEIPTS);
  for (const date of fileNames(dir).filter(name => /^\d{8}$/.test(name))) {
    for (const name of fileNames(path.join(dir, date)).filter(name => name.endsWith('.json'))) {
      try {
        const { raw, value } = readRow(path.join(dir, date, name));
        const { stage } = value.snapshot;
        if (date !== stage.date || name !== stage.raceKey + '-' + sha(raw) + '.json') deny('receipt_file_hash');
        validReceipt(root, value);
        const identity = stage.raceKey + '|' + time(stage.selectedAt);
        const independentEvidence = sha(JSON.stringify([stage.note, stage.selector, stage.arms, stage.decision]));
        if (identities.has(identity) && identities.get(identity) !== independentEvidence) collisions.add(stage.raceKey);
        identities.set(identity, independentEvidence);
        receipts.push(value);
      } catch (error) {
        counts(rejected, error.message);
      }
    }
  }
  const first = new Map();
  let duplicateReceipts = 0;
  for (const receipt of receipts.sort(order)) {
    const key = receipt.snapshot.stage.raceKey;
    if (collisions.has(key)) { counts(rejected, 'source_or_role_evidence_collision'); continue; }
    if (first.has(key)) { duplicateReceipts++; continue; }
    first.set(key, receipt);
  }
  return { rows: [...first.values()], rejected, duplicateReceipts };
}

function reportInputs(root, now = Date.now()) {
  protocol(root);
  const paths = new Set(), dir = path.join(root, RECEIPTS);
  for (const date of fileNames(dir).filter(name => /^\d{8}$/.test(name))) {
    for (const name of fileNames(path.join(dir, date)).filter(name => name.endsWith('.json'))) {
      try {
        const { raw, value } = readRow(path.join(dir, date, name)), { stage: s, ...meta } = value.snapshot;
        if (date !== s.date || name !== s.raceKey + '-' + sha(raw) + '.json') continue;
        validateStage(s, meta);
        paths.add('/' + s.note.path);
        if (now >= END) paths.add('/data/results/' + date + '.json');
      } catch { /* report accounts for malformed receipts after sparse checkout */ }
    }
  }
  return [...paths].sort();
}

function loadResults(root, receipts) {
  const results = new Map(), input = require('./analysis-input-contract');
  const wanted = new Set(receipts.map(r => r.snapshot.stage.raceKey));
  for (const date of new Set(receipts.map(r => r.snapshot.stage.date))) {
    const file = path.join(root, 'data', 'results', date + '.json');
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file));
    if (data.date !== date || !Array.isArray(data.races)) deny('official_day_invalid');
    for (const row of data.races) {
      const key = input.raceKey(row);
      if (!key?.startsWith(date + '-') || !wanted.has(key)) continue;
      if (!results.has(key)) results.set(key, []);
      results.get(key).push(row);
    }
  }
  return results;
}

function byMethod(entries, group) {
  const methods = new Map();
  for (const receipt of entries) {
    const method = receipt.snapshot.stage.method;
    if (!methods.has(method)) methods.set(method, []);
    methods.get(method).push(receipt.snapshot.stage);
  }
  return [...methods.keys()].sort().map(method => ({ method, ...group(methods.get(method)) }));
}

function comparison(rows) {
  const checked = pointBudgetComparison(rows, { baselineKey: 'A', candidateKey: 'C' });
  if (!checked.pointBudgetsEqual || checked.inputIssues.length) deny('settlement_point_budget');
  return checked;
}

function settle(s, results) {
  const { outcome } = require('./compare-racer-role-ranks.cjs');
  const boats = new Map(Object.entries(s.conditions.racers).map(([boat, registerNo]) => [Number(boat), { registerNo }]));
  const rows = results.get(s.raceKey);
  const official = outcome(rows, { key: s.raceKey, deadlineAt: s.deadlineAt, courses: s.conditions.courses, boats });
  const pending = official.excluded === 'official-result-missing' || official.excluded === 'official-result-pending';
  const payouts = official.actual ? rows.map(row => Number(row.trifecta?.payout)) : [];
  const payout = payouts[0];
  return { key: s.raceKey, date: s.date, ...s.arms, changed: !same(s.arms.A.tickets, s.arms.C.tickets),
    result: pending ? {} : official, status: official.excluded || 'comparable',
    payout: Number.isFinite(payout) && payout > 0 && payouts.every(amount => amount === payout) ? payout : null };
}

function amounts(rows) {
  const priced = rows.filter(row => row.result.actual && row.payout !== null);
  const total = { stakeYen: 0, A: 0, C: 0 };
  let largest = null;
  for (const r of priced) {
    const a = r.A.tickets.includes(r.result.actual), c = r.C.tickets.includes(r.result.actual);
    const delta = (Number(c) - Number(a)) * r.payout;
    total.stakeYen += 100 * r.A.points;
    total.A += a ? r.payout : 0;
    total.C += c ? r.payout : 0;
    if (delta !== 0 && (!largest || Math.abs(delta) > Math.abs(largest.deltaYen)))
      largest = { raceKey: r.key, deltaYen: delta, points: r.A.points };
  }
  const delta = total.C - total.A;
  const roi = value => total.stakeYen ? 100 * value / total.stakeYen : null;
  return { pricedRaces: priced.length, missingPayout: rows.filter(row => row.result.actual && row.payout === null).length,
    stakeYenEach: total.stakeYen, returnA: total.A, returnC: total.C, returnDeltaYen: delta,
    roiA: roi(total.A), roiC: roi(total.C), largestAbsoluteContribution: largest,
    returnDeltaWithoutLargestYen: largest ? delta - largest.deltaYen : delta };
}

function report(root, { now = Date.now(), resultsLoader = loadResults } = {}) {
  protocol(root);
  const { rows, rejected, duplicateReceipts } = loadReceipts(root);
  const progress = stages => {
    const decisionCounts = {};
    for (const s of stages) counts(decisionCounts, s.decision.code);
    return { sealedRaces: stages.length, changedRaces: stages.filter(s => !same(s.arms.A.tickets, s.arms.C.tickets)).length, decisionCounts };
  };
  const base = { version: PREFIX + '-report-v1', protocolHash: PROTOCOL_HASH,
    implementationSha256: IMPLEMENTATION_SHA256, window: WINDOW,
    ...FLAGS, sealedRaces: rows.length, duplicateReceipts, rejected,
    registration: rows.length ? REGISTRATION : null };
  if (now < END || !rows.length) return { ...base, status: now < END ? 'progress-only' : 'no-sealed-races',
    resultsJoined: false, methods: byMethod(rows, progress) };
  const results = resultsLoader(root, rows);
  return { ...base, status: 'period-ended', resultsJoined: true, methods: byMethod(rows, stages => {
    const settled = stages.map(s => settle(s, results));
    const statuses = {};
    for (const row of settled) counts(statuses, row.status);
    const daily = [...new Set(settled.map(row => row.date))].sort().map(date => {
      const day = settled.filter(row => row.date === date);
      return { date, comparison: comparison(day), amounts: amounts(day) };
    });
    const changedRows = settled.filter(row => row.changed);
    return { ...progress(stages), statuses, all: comparison(settled), changed: comparison(changedRows),
      amounts: amounts(settled), daily, rows: settled };
  }) };
}

function saveReport(root, value) {
  const file = path.join(root, REPORT), raw = json(value);
  if (fs.existsSync(file) && fs.readFileSync(file, 'utf8') === raw) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '-' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, raw, { flag: 'wx' });
    fs.renameSync(tmp, file);
  } finally {
    if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
  }
}

if (require.main === module) (async () => {
  const [command, out] = process.argv.slice(2), root = path.join(__dirname, '..');
  if (command === 'report-inputs' && !out) {
    const paths = reportInputs(root);
    if (paths.length) console.log(paths.join('\n'));
    return;
  }
  if (command === 'report' && !out) {
    const value = report(root);
    saveReport(root, value);
    console.log(JSON.stringify({ status: value.status, sealedRaces: value.sealedRaces, resultsJoined: value.resultsJoined }));
    return;
  }
  if (!out || !['capture', 'seal'].includes(command)) deny('command');
  console.log(JSON.stringify(await (command === 'capture' ? capture : seal)(root, path.resolve(out))));
})().catch(error => { console.error(error.message); process.exitCode = 1; });

module.exports = { capture, seal, reportInputs, report, protocol, verifyRegistration, REGISTRATION, PROTOCOL_HASH, IMPLEMENTATION_SHA256 };
