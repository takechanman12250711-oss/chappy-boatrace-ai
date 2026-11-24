'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { protocolFor, captureLive, stageCapture } = require('../scripts/four-kado-head-protection.cjs');
const rescue = require('../js/four-kado-escape-rescue-fixed5');
const { collectAllRaceNotes } = require('../scripts/collect-all-race-notes');
const { saveNoteDraftBundle } = require('../scripts/note-draft-bundle');
const generator = require('../js/note-generator');
const predictionConditions = require('../js/prediction-conditions');

const researchId = 'four-kado-alternate-head-forward-v1';
const date = '20261203';
const raceKey = `${date}-04-11`;
const selectedAt = '2026-12-03T06:00:00.000Z';
const auditAt = '2026-12-03T06:00:02.000Z';
const deadlineAt = '2026-12-03T15:05:00+09:00';
const sourceFetchedAt = '2026-12-03T05:59:58.000Z';
const method = 'a'.repeat(64);
const sourceCommit = 'b'.repeat(40);
const protocolSha256 = 'c'.repeat(64);
const protocol = { protocolSha256, sourceCommit, registeredAt: Date.parse('2026-11-24T09:21:17.429Z') };
const sha = value => createHash('sha256').update(value).digest('hex');
const numbers = [1, 2, 3, 4, 5, 6];
const continued = 'race-flow-phase-continuation';
const main = { type: 'fourAttack', label: '4カド攻め', attackerCourse: 4, headBoatNo: 4 };

function trace(ticket, id, head, extras = {}) {
  return {
    ticket, stage: 'selection', valid: true, purchaseEligible: true, expansionEligible: true, priorityScore: 95,
    inputBranchIds: [id], validBranchIds: [id], validPurchaseBranchIds: [id], validIndependentBranchIds: [id],
    validScenarioIds: [`independent:${head}`], coverage: [{ branchId: id, position: 1, boatNo: head, role: 'alternate-head' }],
    ...extras,
  };
}

function fixture() {
  const source = 'race-flow-attack-scenario';
  const donor = { ticket: '4-3-2', selectionTier: '展開追加', source: continued,
    preservationRequired: false, purchaseEligible: true, expansionEligible: true,
    evidenceQualified: true, priorityScore: 60, validIndependentBranchIds: ['donor'], validPurchaseBranchIds: ['donor'] };
  const tickets = [{ ticket: '4-3-5' }, { ticket: '4-1-2' }, donor, { ticket: '2-1-3' }];
  const tail = '2-1-3';
  const candidateValidationEvidence = {
    version: 'candidate-validation-evidence-v1', status: 'captured', resultUsedForGeneration: false,
    poolTickets: tickets.map(row => row.ticket), finalSelectedTickets: tickets.map(row => row.ticket),
    observations: [
      { ticket: '4-3-5', stage: 'pool-audit' }, { ticket: '4-1-2', stage: 'selection' },
      trace(donor.ticket, 'donor', 4), trace(tail, 'alternate', 2),
    ],
    branches: [
      { id: 'alternate', ticket: tail, kind: 'independent-scenario', qualified: true,
        scenarioId: 'independent:2', source, priorityScore: 95,
        roles: [{ role: 'alternate-head', boatNo: 2, eligiblePositions: [1] }],
        evidenceChecks: [
          { key: 'alternate-head-attack', boatNo: 2, role: 'alternate-head' },
          { key: 'second-partner-hold', boatNo: 1, role: 'hold' },
          { key: 'third-partner', boatNo: 3, role: 'pickup' },
        ].map(check => ({ ...check, source, required: true, matched: true })) },
      { id: 'donor', ticket: donor.ticket, kind: 'independent-scenario', source: continued,
        scenarioId: 'independent:4', qualified: true, evidenceChecks: [] },
    ],
  };
  const prediction = { predictionMode: 'server_pre_deadline', officialResultUsedForPrediction: false,
    aiCore: { raceScenarios: { mainScenario: main } } };
  const selection = rescue.apply(prediction, {
    status: 'selected', tickets, candidateValidationEvidence, candidatePromotionExecution: {
      selectorFinalTickets: [...candidateValidationEvidence.finalSelectedTickets],
    }, candidateDecisions: [{ ticket: tail, selected: true, reasonCode: 'INDEPENDENT_SCENARIO', branchIds: ['alternate'] }],
    verificationEvidence: { mainScenario: { type: main.type, label: main.label, headBoatNo: main.headBoatNo } },
  });
  const baseline = structuredClone(selection.tickets);
  const conditions = { source: 'boatrace-official', sourceTiming: 'pre_deadline', officialResultUsed: false, sourceFetchedAt,
    boats: numbers.map(boatNo => ({ boatNo, course: boatNo, courseOfficial: true,
      registerNo: String(4300 + boatNo), courseMappingSource: 'official-start-image' })) };
  const record = {
    raceKey, date, jcd: '04', raceNo: 11, selectedAt, deadlineAt,
    publicationPolicy: 'all-races-v1',
    exhibitionSnapshot: {
      version: 'note-exhibition-v1', capturedAt: sourceFetchedAt,
      entries: numbers.map(boat => ({ boat, exhibition: { displayTime: 6.8 } })),
      startExhibition: numbers.map(boat => ({ boat, course: boat, st: 0.14, mappingSource: 'official-start-image' })),
    },
    reviewEvidence: { version: 'race-review-evidence-v1', method, predictionMode: 'server_pre_deadline',
      officialResultUsedForPrediction: false },
  };
  return { protocol, record, prediction, baseline, selection, conditions };
}

test('locks the observed rescue and the protected alternative with identical points', () => {
  const input = fixture();
  const capture = captureLive(input);
  assert.deepEqual(capture.arms.A.tickets, ['4-3-5', '4-1-2', '4-3-2', '1-2-4']);
  assert.deepEqual(capture.arms.C.tickets, ['4-3-5', '4-1-2', '2-1-3', '1-2-4']);
  assert.equal(capture.arms.C.points, capture.arms.A.points);
  assert.equal(capture.arms.C.sha256, sha(JSON.stringify(capture.arms.C.tickets)));
  assert.equal(capture.decision.code, 'one-safe-swap-retaining-rescue');
  assert.equal(capture.decision.donorTicket, '4-3-2');
  assert.equal(capture.decision.alternateEvidence.roleEvidence.length, 3);
  assert.deepEqual(capture.selector.mainScenario, main);
  assert.equal(capture.selector.executionPresent, true);
  assert.equal(capture.selector.validationSha256, sha(JSON.stringify(input.selection.candidateValidationEvidence)));
  assert.deepEqual(input.baseline, input.selection.tickets);
  input.selection.tickets[0].ticket = '6-5-4';
  assert.equal(capture.arms.A.tickets[0], '4-3-5');
  input.selection.candidateValidationEvidence.branches[0].evidenceChecks[0].matched = false;
  assert.equal(capture.decision.alternateEvidence.roleEvidence[0].matched, true);
  assert.equal(capture.officialResultRead, false);
  assert.equal(capture.oddsUsed, false);
});

test('keeps A for actual rescues when the removed head or valid donor is unavailable', () => {
  const protectedDonor = fixture();
  protectedDonor.selection.tickets[2].category = '本線';
  const result = captureLive(protectedDonor);
  assert.equal(result.decision.code, 'no-safe-donor');
  assert.deepEqual(result.arms.A, result.arms.C);
  const wrongRole = fixture();
  wrongRole.selection.candidateValidationEvidence.branches[0].evidenceChecks[1].boatNo = 5;
  const same = captureLive(wrongRole);
  assert.equal(same.decision.code, 'unchanged-original-head-evidence');
  assert.deepEqual(same.arms.A, same.arms.C);
  const wrongStage = fixture();
  wrongStage.selection.candidateValidationEvidence.observations[3].stage = 'pool-audit';
  assert.equal(captureLive(wrongStage).decision.code, 'unchanged-original-head-evidence');
  const wrongDecision = fixture();
  wrongDecision.selection.candidateDecisions[0].selected = false;
  assert.equal(captureLive(wrongDecision).decision.code, 'unchanged-original-head-evidence');
});

test('fails closed on baseline, selector proof, official mapping or result-use mismatch', () => {
  for (const change of [
    input => input.baseline.reverse(),
    input => { input.selection.candidateValidationEvidence.diagnostic = {}; },
    input => { input.selection.candidateValidationEvidence.resultUsedForGeneration = true; },
    input => input.selection.candidatePromotionExecution.selectorFinalTickets.reverse(),
    input => { input.conditions.boats[0].courseMappingSource = 'assumed'; },
    input => { input.conditions.boats[0].registerNo = input.conditions.boats[1].registerNo; },
    input => { input.conditions.sourceFetchedAt = deadlineAt; },
    input => { input.prediction.officialResultUsedForPrediction = true; },
    input => { input.record.reviewEvidence.officialResultUsedForPrediction = true; },
    input => { input.protocol = { ...input.protocol, registeredAt: Date.parse(selectedAt) }; },
  ]) {
    const input = fixture();
    change(input);
    assert.equal(captureLive(input), null);
  }
});

test('stages only the same audited Note and does not overwrite content-addressed files', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'four-kado-head-protection-'));
  const input = fixture();
  try {
    input.protocol = { ...protocol, stageDirectory: path.join(rootDir, 'stage') };
    const snapshot = captureLive(input);
    const article = { publishable: true, fullText: 'fixture', practicalTickets: input.baseline };
    const record = { ...input.record, note: { audit: { raceKey, contentReady: true, auditedAt: auditAt } },
      prediction: { practicalTickets: input.baseline, preRaceConditions: input.conditions,
        verificationEvidence: { mainScenario: main } } };
    const saved = saveNoteDraftBundle({ article, record, baselinePracticalTickets: input.baseline, sourceCommit }, { rootDir });
    const args = { protocol: input.protocol, saved, article, record, baseline: input.baseline, now: () => Date.parse(auditAt) };
    assert.equal(stageCapture(snapshot, { ...args, now: () => Date.parse(deadlineAt) }), null);
    assert.equal(stageCapture(snapshot, { ...args, now: () => Date.parse(auditAt) - 1 }), null);
    assert.equal(stageCapture(snapshot, { ...args, article: { ...article, practicalTickets: [...input.baseline].reverse() } }), null);
    assert.equal(stageCapture(snapshot, { ...args, saved: { ...saved, path: 'different.json' } }), null);
    assert.equal(fs.existsSync(input.protocol.stageDirectory), false);
    const staged = stageCapture(snapshot, args);
    assert.equal(stageCapture(snapshot, args), staged);
    const bytes = fs.readFileSync(staged, 'utf8');
    assert.equal(path.basename(staged), `${raceKey}-${sha(bytes)}.json`);
    const event = JSON.parse(bytes);
    assert.equal(event.note.path, saved.path.split(path.sep).join('/'));
    assert.equal(event.note.sha256, sha(fs.readFileSync(path.join(rootDir, saved.path))));
    assert.equal(event.note.sourceCommit, sourceCommit);
    assert.equal(event.capturedAt, auditAt);
    fs.writeFileSync(staged, 'collision');
    assert.throws(() => stageCapture(snapshot, args), /EEXIST/);
    assert.equal(fs.readFileSync(staged, 'utf8'), 'collision');
    assert.equal(fs.readdirSync(input.protocol.stageDirectory).length, 1);
  } finally {
    fs.rmSync(rootDir, { recursive: true, force: true });
  }
});

test('gates staging on main, the formal fixed window and immutable registration inputs', () => {
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'four-kado-head-protocol-'));
  try {
    const filename = path.join(rootDir, 'registration.json');
    const bytes = JSON.stringify({ schemaVersion: 1, researchId, registeredAt: '2026-11-24T09:21:17.429Z',
      adoptionGate: null, window: { startDate: '20261203', endDate: '20261217' } });
    fs.writeFileSync(filename, bytes);
    const env = { FOUR_KADO_HEAD_FORWARD_STAGE: rootDir, GITHUB_SHA: sourceCommit, GITHUB_REF: 'refs/heads/main' };
    assert.equal(protocolFor('20261203', { env, filename }).protocolSha256, sha(bytes));
    assert.ok(protocolFor('20261216', { env, filename }));
    assert.equal(protocolFor('20261217', { env, filename }), null);
    assert.equal(protocolFor('20261202', { env, filename }), null);
    assert.equal(protocolFor('20261203', { env, filename, dryRun: true }), null);
    assert.equal(protocolFor('20261203', { env: { ...env, GITHUB_REF: 'refs/heads/research' }, filename }), null);
    fs.writeFileSync(filename, bytes.replace('20261217', '20261218'));
    assert.throws(() => protocolFor('20261203', { env, filename }), /registration/);
  } finally {
    fs.unlinkSync(path.join(rootDir, 'registration.json'));
    fs.rmdirSync(rootDir);
  }
});

test('collects before odds and stages after an unchanged actual Note save', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'four-kado-collector-'));
  const input = fixture();
  const place = '平和島';
  const activeRoot = path.join(root, 'active');
  const disabledRoot = path.join(root, 'off-main');
  const dryRoot = path.join(root, 'dry');
  const blockedRoot = path.join(root, 'blocked');
  const stagedDirectory = rootDir => path.join(rootDir, 'stage');
  const clock = () => Date.parse(selectedAt);
  const entries = numbers.map(boat => ({ boat, registerNo: String(4300 + boat), racerName: `選手${boat}`,
    exhibition: { displayTime: 6.8 } }));
  const raceData = { source: 'boatrace-official', fetchedAt: sourceFetchedAt, entries,
    startExhibition: input.record.exhibitionSnapshot.startExhibition.map(row => ({ ...row, isOfficialCourse: true })) };
  const loadSchedule = async query => query.jcd
    ? { ok: true, date, selectedVenue: { jcd: '04', races: [{ raceNo: 11, selectable: true, deadlineAt }] } }
    : { ok: true, date, venues: [{ jcd: '04', place, eventGrade: 'G1' }] };
  const evaluate = async targets => ({ attempts: [], comparison: targets.map(target => ({ ...target, raceData, rawRaceData: raceData })) });
  const createPrediction = () => ({
    ...input.prediction, race: { date, stadiumName: place, raceNo: 11, grade: 'G1', raceInfo: { deadline: '15:05' } },
    confidence: 35, dataQuality: { level: '低' },
    mainSheet: { honmei: { boatNo: 4, name: '選手4', score: 45 },
      evaluations: numbers.map(boatNo => ({ boatNo, name: `選手${boatNo}`, score: 45 })),
      tickets: [{ ticket: '4-3-5' }], coverTickets: [], flowTickets: [] },
    manshuSheet: { tickets: [] },
    raceFlow: { title: main.label, summary: '4カド攻めを中心に考える。' },
  });
  const fetchOdds = async () => ({ ok: true, source: 'boatrace-official', date, stadiumCode: '04',
    raceNo: 11, byTicket: { '4-3-2': 555.5, '2-1-3': 1.1, '1-2-4': 7.5 } });
  const args = {
    date, now: clock, loadSchedule, evaluate, createPrediction,
    createPracticalSelection: () => input.baseline,
    compactPrediction: (prediction, tickets) => ({
      ...prediction, practicalTickets: tickets, verificationEvidence: { mainScenario: main },
      preRaceConditions: predictionConditions.capture(raceData, prediction),
    }),
    generateArticle: (prediction, options) => generator.generateArticle(prediction, { ...options, publicationPolicy: 'all-races-v1' }),
    fetchOdds,
  };
  const savedSelection = global.ChappyPracticalSelection;
  const keys = ['FOUR_KADO_HEAD_FORWARD_STAGE', 'GITHUB_REF', 'GITHUB_SHA', 'GITHUB_STEP_SUMMARY'];
  const env = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  let selectionCalls = 0;
  global.ChappyPracticalSelection = { select: () => { selectionCalls++; return input.selection; } };
  try {
    process.env.GITHUB_SHA = sourceCommit;
    delete process.env.GITHUB_STEP_SUMMARY;
    process.env.GITHUB_REF = 'refs/heads/main';
    process.env.FOUR_KADO_HEAD_FORWARD_STAGE = stagedDirectory(activeRoot);
    const active = await collectAllRaceNotes({ ...args, rootDir: activeRoot });
    assert.equal(active.saved, 1, JSON.stringify(active.failures));
    assert.equal(selectionCalls, 1, 'capture uses the collector’s existing wrapped call');
    const [stageName] = fs.readdirSync(stagedDirectory(activeRoot));
    const stage = JSON.parse(fs.readFileSync(path.join(stagedDirectory(activeRoot), stageName), 'utf8'));
    assert.equal(stage.decision.code, 'one-safe-swap-retaining-rescue');
    assert.equal(stage.arms.C.tickets.at(-2), '2-1-3');
    assert.equal(stage.arms.A.tickets.at(-2), '4-3-2');
    const noteBytes = fs.readFileSync(path.join(activeRoot, stage.note.path));
    const note = JSON.parse(noteBytes);
    assert.equal(stage.note.sha256, sha(noteBytes));
    assert.equal(stage.selector.projectedSha256,
      sha(JSON.stringify(note.record.practicalSelectionEvidence.candidateValidationEvidence.diagnostic.originalGeneratorSnapshot)));
    assert.equal(note.record.prediction.practicalTickets.find(row => row.ticket === '4-3-2').odds, 555.5);
    assert.equal(note.record.prediction.practicalTickets.some(row => row.ticket === '2-1-3'), false);

    process.env.GITHUB_REF = 'refs/heads/research';
    process.env.FOUR_KADO_HEAD_FORWARD_STAGE = stagedDirectory(disabledRoot);
    const disabled = await collectAllRaceNotes({ ...args, rootDir: disabledRoot });
    assert.equal(disabled.saved, 1, JSON.stringify(disabled.failures));
    assert.deepEqual(fs.readFileSync(path.join(disabledRoot, stage.note.path)), noteBytes);
    assert.equal(fs.existsSync(stagedDirectory(disabledRoot)), false);

    process.env.GITHUB_REF = 'refs/heads/main';
    process.env.FOUR_KADO_HEAD_FORWARD_STAGE = stagedDirectory(dryRoot);
    const dry = await collectAllRaceNotes({ ...args, rootDir: dryRoot, dryRun: true });
    assert.equal(dry.generated, 1);
    assert.equal(dry.saved, 0);
    assert.equal(fs.existsSync(dryRoot), false);

    process.env.FOUR_KADO_HEAD_FORWARD_STAGE = stagedDirectory(blockedRoot);
    const blocked = await collectAllRaceNotes({ ...args, rootDir: blockedRoot,
      generateArticle: () => ({ publishable: false, error: 'fixture-blocked' }) });
    assert.equal(blocked.saved, 0);
    assert.equal(fs.existsSync(stagedDirectory(blockedRoot)), false);
    assert.equal(fs.existsSync(path.join(blockedRoot, 'data', 'note-drafts')), false);
  } finally {
    global.ChappyPracticalSelection = savedSelection;
    for (const key of keys) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
});
