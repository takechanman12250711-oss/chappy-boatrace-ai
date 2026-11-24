'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
global.ChappyPracticalSelection = {
  createPracticalSelection: p => structuredClone(p.practicalTickets),
  select: p => ({ tickets: structuredClone(p.practicalTickets),
    candidateValidationEvidence:{version:'candidate-validation-evidence-v1',status:'captured',resultUsedForGeneration:false,
      poolTickets:['1-2-3','1-3-2'],finalSelectedTickets:p.practicalTickets.map(row=>row.ticket),branches:[],
      observations:['1-2-3','1-3-2'].map(ticket=>({ticket,sourceCategory:'main',stage:'selection',purchaseEligible:true,expansionEligible:false}))},
    candidateDecisions:[{ticket:'1-3-2',selected:false,reasonCode:'TEST_RECORDED_EXCLUSION'}] })
};
const generator = require('../js/note-generator');
const { auditNotePublication } = require('./note-publication-audit');
const { allRaceTargets, collectAllRaceNotes, existingRaces } = require('./collect-all-race-notes');
const { publishQueue } = require('./publish-note-queue');
const { publicationPayload } = require('./note-publication-source');
const { dispatchReadyNote } = require('./dispatch-ready-note');
const { capture: captureRescueQualification } = require('./rescue-ticket-qualification.cjs');
const { savedBundle: savedRescue } = require('./fixtures/reader-saved-rescues-derived.json');
const clock = Date.parse('2030-09-14T06:00:00Z');
const date = '20300914';
const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'all-race-notes-'));
function prediction(raceNo = 1) {
  return { date, race: { date, stadiumName: '唐津', raceNo, grade: 'G1', raceInfo: { deadline: '16:00' } },
    confidence: 35, dataQuality: { level: '低' },
    mainSheet: { honmei: { boatNo: 1, name: 'テスト選手', score: 45 },
      evaluations: [1, 2, 3, 4, 5, 6].map(boatNo => ({ boatNo, name: 'テスト選手', score: 45 })),
      tickets: [{ ticket: '1-2-3', odds: 0 }], coverTickets: [], flowTickets: [] },
    manshuSheet: { tickets: [] },
    practicalTickets: [{ ticket: '1-2-3', odds: 0, category: '本命' }],
    raceFlow: { title: 'イン逃げ本線', summary: '1号艇の逃げを中心に考える。' },
    officialHistory: { ready: true, venue: { usable: true, samples: 100,
      winningMethods: [{ key: '逃げ', rate: 60 }], payoutBands: { over10000: { rate: 20 } } } } };
}
const exhibition = () => ({ entries: [1,2,3,4,5,6].map(boat => ({ boat, exhibition: { displayTime: 6.8 } })),
  startExhibition: [1,2,3,4,5,6].map(boat => ({ boat, course: boat, st: 0.12, mappingSource: 'official-start-image' })) });
const generateArticle = (p, options) => generator.generateArticle(p, { ...options, publicationPolicy: 'all-races-v1' });

function qualifiedRescueFixture() {
  const fixture = structuredClone(savedRescue);
  const { record } = fixture;
  const { originalGeneratorSnapshot, transformations: [rescue] } = record.practicalSelectionEvidence.candidateValidationEvidence.diagnostic;
  const retained = record.prediction.practicalTickets[0];

  // The display fixture retains real ticket order and branch identities but projects
  // out qualification fields. Supply one synthetic selection observation per state.
  function approve(ticket, branchId, coverage = []) {
    const branch = originalGeneratorSnapshot.branches.find(row => row.ticket === ticket && row.id === branchId);
    const observation = originalGeneratorSnapshot.observations.find(row => row.ticket === ticket && row.stage === 'selection');
    Object.assign(branch, { qualified: true, evidenceChecks: [{ required: true, matched: true }],
      roles: coverage.map(({ evaluationId, boatNo, role, position }) => ({ evaluationId, boatNo, role, eligiblePositions: [position] })) });
    Object.assign(observation, { valid: true, purchaseEligible: true, inputBranchIds: [branchId], validBranchIds: [branchId],
      validPurchaseBranchIds: [branchId], coverage });
  }
  const retainedBranch = retained.validPurchaseBranchIds[0];
  const addedBranch = originalGeneratorSnapshot.branches.find(row => row.ticket === rescue.ticket).id;
  const removedBranch = originalGeneratorSnapshot.branches.find(row => row.ticket === rescue.replacedTicket).id;
  approve(retained.ticket, retainedBranch, retained.coverage.filter(claim => claim.branchId === retainedBranch));
  approve(rescue.ticket, addedBranch);
  approve(rescue.replacedTicket, removedBranch);
  return { fixture, rescue, originalGeneratorSnapshot, retainedBranch, addedBranch, removedBranch };
}

function verifySavedRescueQualification() {
  const { fixture, rescue, originalGeneratorSnapshot, retainedBranch, addedBranch, removedBranch } = qualifiedRescueFixture();
  const original = structuredClone(fixture);
  const proof = captureRescueQualification(fixture);
  assert.equal(proof.version, 'rescue-ticket-qualification-v1');
  assert.equal(proof.purpose, 'diagnostic-only');
  assert.deepEqual(proof.rows.map(row => row.ticket), fixture.record.prediction.practicalTickets.map(row => row.ticket));
  const retained = proof.rows[0];
  assert.equal(retained.state, 'retained');
  assert.equal(retained.beforeIndex, retained.afterIndex);
  assert.deepEqual(retained.beforeSelection.map(ref => ref.branchId), [retainedBranch]);
  assert.deepEqual(retained.afterSelection.map(ref => ref.branchId), [retainedBranch]);
  assert.deepEqual(retained.afterSelection[0].roleClaimIndexes, [0]);
  const added = proof.rows.at(-1);
  assert.equal(added.ticket, rescue.ticket);
  assert.equal(added.state, 'inserted-by-rescue');
  assert.equal(added.beforeIndex, null);
  assert.equal(added.afterIndex, rescue.index);
  assert.deepEqual(added.beforeSelection.map(ref => ref.branchId), [addedBranch]);
  assert.deepEqual(added.afterSelection, [], 'a pre-rescue purchase reference cannot certify a rescued ticket');
  assert.equal(proof.removed.ticket, rescue.replacedTicket);
  assert.equal(proof.removed.state, 'removed-by-rescue');
  assert.equal(proof.removed.beforeIndex, rescue.index);
  assert.equal(proof.removed.afterIndex, null);
  assert.deepEqual(proof.removed.beforeSelection.map(ref => ref.branchId), [removedBranch]);
  assert.deepEqual(proof.removed.afterSelection, []);
  assert.deepEqual(fixture, original, 'keep the original article, evidence and ordered tickets unchanged');

  const mismatchedArticle = structuredClone(fixture);
  mismatchedArticle.article.practicalTickets.reverse();
  assert.throws(() => captureRescueQualification(mismatchedArticle), /reader_saved_rescue_copy_order/);
  const mismatchedTransformation = structuredClone(fixture);
  mismatchedTransformation.record.practicalSelectionEvidence.candidateValidationEvidence.diagnostic.transformations[0].index--;
  assert.throws(() => captureRescueQualification(mismatchedTransformation), /reader_saved_rescue_replacement_invalid/);
  const mismatchedRole = structuredClone(fixture);
  const roleBranch = mismatchedRole.record.practicalSelectionEvidence.candidateValidationEvidence.diagnostic.originalGeneratorSnapshot.branches
    .find(row => row.id === retainedBranch);
  roleBranch.roles = [];
  assert.deepEqual(captureRescueQualification(mismatchedRole).rows[0].afterSelection[0].roleClaimIndexes, []);
  const observation = originalGeneratorSnapshot.observations.find(row => row.ticket === retained.ticket && row.stage === 'selection');
  observation.stage = 'pool-audit';
  assert.deepEqual(captureRescueQualification(fixture).rows[0].afterSelection, [], 'pool audit is not selection qualification');
}

async function verifyCollectorSavesRescueQualification(args) {
  const { fixture, rescue, originalGeneratorSnapshot, retainedBranch } = qualifiedRescueFixture();
  const input = fixture.record.prediction;
  const selection = { status: 'selected', tickets: input.practicalTickets, reason: rescue.reason,
    expansionSummary: { [rescue.kind]: rescue }, candidateValidationEvidence: originalGeneratorSnapshot,
    verificationEvidence: input.verificationEvidence, candidateDecisions: [] };
  async function collectRescue(folder, inputSelection) {
    const select = global.ChappyPracticalSelection.select;
    const rescueRoot = path.join(rootDir, folder);
    let result;
    try {
      global.ChappyPracticalSelection.select = () => structuredClone(inputSelection);
      result = await collectAllRaceNotes({ ...args, rootDir: rescueRoot,
        loadSchedule: async q => q.jcd ? { ok: true, date, selectedVenue: { jcd: q.jcd,
          races: [{ raceNo: 1, selectable: true, deadlineAt: '2030-09-14T16:00:00+09:00' }] } }
          : { ok: true, date, venues: [{ jcd: '23', place: '唐津', eventGrade: 'G1' }] },
        createPrediction: p => ({ ...p, practicalTickets: structuredClone(input.practicalTickets),
          verificationEvidence: structuredClone(input.verificationEvidence) }),
      });
    } finally { global.ChappyPracticalSelection.select = select; }
    assert.equal(result.saved, 1, JSON.stringify(result));
    const directory = path.join(rescueRoot, 'data', 'note-drafts', date);
    return JSON.parse(fs.readFileSync(path.join(directory, fs.readdirSync(directory)[0])));
  }
  const stored = await collectRescue('saved-rescue-regression', selection);
  const evidence = stored.record.practicalSelectionEvidence;
  assert.equal(evidence.candidateValidationEvidence.status, 'invalid-or-unavailable');
  const saved = evidence.rescueTicketQualification;
  assert.deepEqual(saved, captureRescueQualification(stored));
  assert.equal(saved.rows.at(-1).state, 'inserted-by-rescue');
  assert.deepEqual(saved.rows.at(-1).afterSelection, []);
  assert.deepEqual(saved.rows[0].afterSelection.map(ref => ref.branchId), [retainedBranch]);
  const tickets = input.practicalTickets.map(row => row.ticket);
  assert.deepEqual(stored.article.practicalTickets.map(row => row.ticket), tickets);
  assert.deepEqual(stored.baselinePracticalTickets.map(row => row.ticket), tickets);

  const ambiguousSelection = structuredClone(selection);
  const { branches } = ambiguousSelection.candidateValidationEvidence;
  branches.push(structuredClone(branches[0]));
  const preserved = await collectRescue('ambiguous-rescue-branch-regression', ambiguousSelection);
  assert.equal(Object.hasOwn(preserved.record.practicalSelectionEvidence, 'rescueTicketQualification'), false);
  assert.equal(preserved.record.practicalSelectionEvidence.candidateValidationEvidence.status, 'invalid-or-unavailable');
  assert.deepEqual(preserved.article, stored.article, 'an ambiguous diagnostic cannot change the published article');
  assert.deepEqual(preserved.baselinePracticalTickets, stored.baselinePracticalTickets);
}

async function main() {
  const loadSchedule = async q => q.jcd ? { ok: true, date, selectedVenue: { jcd: q.jcd,
    races: Array.from({ length: 12 }, (_, i) => ({ raceNo: i + 1, selectable: true,
      deadlineAt: '2030-09-14T16:00:00+09:00' })) } }
    : { ok: true, date, venues: [{ jcd: '23', place: '唐津', eventGrade: 'G1' }, { jcd: '24', place: '大村' }], liveVenues: [] };
  assert.equal((await allRaceTargets(date, loadSchedule, clock)).targets.length, 24);
  assert.equal((await allRaceTargets(date, loadSchedule, clock)).targets[0].eventGrade, 'G1');
  assert.equal((await allRaceTargets(date, loadSchedule, clock + 3600000)).targets.length, 0);
  assert.equal(generator.generateArticle(prediction()).publishable, false, 'legacy strict mode remains unchanged');
  const article = generateArticle(prediction());
  assert.equal(article.publishable, true, 'low score/partial input is not a race coverage filter');
  assert.match(article.title, /唐津1R｜締切 16:00/);
  assert.equal(article.marketingPreviewVersion, 'purchase-preview-v1');
  assert.match(article.freeText, /^🚤 9月14日 唐津1R｜締切 16:00/);
  assert.match(article.freeText, /展開の焦点：1号艇の逃げを中心に考える。/);
  assert.match(article.freeText, /実戦厳選は1点です。/);
  assert.ok(article.freeText.includes(article.dataDisclosure));
  const base = { article, record: { publicationPolicy: 'all-races-v1', date, jcd: '23', place: '唐津', raceNo: 1,
    raceKey: `${date}-23-1`, deadlineAt: '2030-09-14T16:00:00+09:00', prediction: prediction() },
    baselinePracticalTickets: prediction().practicalTickets, now: new Date(clock).toISOString() };
  assert.deepEqual(auditNotePublication(base).issues, []);
  const mismatchedPreview = structuredClone(base);
  mismatchedPreview.article.freeText = article.freeText.replace('実戦厳選は1点', '実戦厳選は7点');
  mismatchedPreview.article.fullText = article.fullText.replace('実戦厳選は1点', '実戦厳選は7点');
  assert.ok(auditNotePublication(mismatchedPreview).issues.some(
    issue => issue.code === 'PURCHASE_PREVIEW_COUNT_MISMATCH'));
  const legacyArticle = structuredClone(base);
  delete legacyArticle.article.marketingPreviewVersion;
  assert.deepEqual(auditNotePublication(legacyArticle).issues, [], '旧保存原稿の監査は維持する');
  for (const change of [b => { delete b.record.publicationPolicy; },
    b => { b.article.freeText = b.article.freeText.replace(b.article.dataDisclosure, ''); },
    b => { b.baselinePracticalTickets[0].ticket = '1-3-2'; },
    b => { b.article.practicalTickets[0].odds = 99; },
    b => { b.record.deadlineAt = new Date(clock).toISOString(); }]) {
    const altered = structuredClone(base); change(altered);
    assert.equal(auditNotePublication(altered).contentReady, false);
  }
  const evaluate = async targets => ({ comparison: targets.map(t => ({ ...t, score: 0, selectionReady: false,
    rawRaceData: exhibition(), raceData: { ...prediction(t.raceNo), race: { ...prediction(t.raceNo).race, stadiumName: t.place } } })), attempts: [] });
  const args = { date, rootDir, now: () => clock, loadSchedule, evaluate,
    createPrediction: p => ({ ...structuredClone(p), formations: { cover: ['6-5-4'] } }), createPracticalSelection: p => p.practicalTickets,
    generateArticle: (p, options) => {
      assert.deepEqual(options?.practicalTickets, p.practicalTickets, 'collector must pass the independently enriched selection');
      return generateArticle(p, options);
    }, compactPrediction: (p, tickets) => ({ ...p, practicalTickets: tickets }),
    fetchOdds: async () => { throw new Error('odds_not_available'); } };
  const waiting = await collectAllRaceNotes({ ...args,
    evaluate: async targets => { const output = await evaluate(targets); output.comparison.forEach(r => { r.rawRaceData.startExhibition = []; }); return output; },
    createPrediction: () => { throw new Error('must wait for exhibition'); } });
  assert.equal(waiting.waitingExhibition, 24);
  assert.equal(waiting.generated, 0);
  let batches = 0;
  const result = await collectAllRaceNotes({ ...args, evaluate: async targets => {
    assert.ok(targets.length <= 3, 'bounded deadline batches');
    if (batches++) assert.ok(fs.readdirSync(path.join(rootDir,'data/outer-attack-sources',date)).length >= 3,
      'first evidence saved before fetching later batch');
    return evaluate(targets);
  }});
  assert.equal(result.saved, 24, JSON.stringify(result));
  const notesDir = path.join(rootDir, 'data/note-drafts', date);
  const noteFiles = fs.readdirSync(notesDir);
  assert.equal(noteFiles.length, 24);
  for (const filename of noteFiles) {
    const bundle = JSON.parse(fs.readFileSync(path.join(notesDir, filename)));
    assert.equal(Object.hasOwn(bundle.record.practicalSelectionEvidence, 'rescueTicketQualification'), false);
    assert.equal(captureRescueQualification(bundle), null);
  }
  verifySavedRescueQualification();
  await verifyCollectorSavesRescueQualification(args);
  const blockedRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'blocked-note-research-'));
  try {
    const blocked = await collectAllRaceNotes({ ...args, rootDir: blockedRoot,
      generateArticle: () => ({ publishable: false, error: 'test_audit_blocked' }) });
    assert.equal(blocked.saved, 0);
    assert.equal(fs.readdirSync(path.join(blockedRoot, 'data/outer-attack-sources', date)).length, 24,
      'all research snapshots survive a publication audit failure');
    assert.equal(fs.existsSync(path.join(blockedRoot, 'data/note-drafts')), false);
    const sourceDir = path.join(blockedRoot, 'data/outer-attack-sources', date);
    const source = JSON.parse(fs.readFileSync(path.join(sourceDir,fs.readdirSync(sourceDir)[0])));
    assert.equal(source.research.version,'outer-attack-all-scenarios-v1');
    assert.equal(source.record.practicalSelectionEvidence.status,'captured');
    assert.equal(source.record.practicalSelectionEvidence.candidateValidationEvidence.status,'captured');
    assert.equal(source.record.practicalSelectionEvidence.candidateDecisions[0].reasonCode,'TEST_RECORDED_EXCLUSION');
  } finally { fs.rmSync(blockedRoot, { recursive: true, force: true }); }
  assert.equal(existingRaces(date, rootDir, clock).size, 24);
  assert.equal((await collectAllRaceNotes(args)).saved, 0, 'do not recreate immutable snapshots each cycle');
  assert.deepEqual(fs.readdirSync(path.join(rootDir, 'data')).sort(), ['note-drafts', 'outer-attack-sources', 'verification-coverage']);
  const file = fs.readdirSync(path.join(rootDir, 'data/note-drafts', date))[0];
  const savedBundle = JSON.parse(fs.readFileSync(path.join(rootDir, 'data/note-drafts', date, file)));
  assert.equal(savedBundle.record.practicalSelectionEvidence.status,'captured');
  assert.equal(savedBundle.record.practicalSelectionEvidence.candidateValidationEvidence.status,'captured');
  assert.equal(savedBundle.record.practicalSelectionEvidence.candidateValidationEvidence.observations[1].purchaseEligible,true);
  assert.equal(savedBundle.record.practicalSelectionEvidence.candidateValidationEvidence.observations[1].expansionEligible,false);
  assert.equal(savedBundle.record.practicalSelectionEvidence.selectedAt,savedBundle.record.selectedAt);
  assert.deepEqual(savedBundle.record.practicalSelectionEvidence.practicalTickets,
    savedBundle.baselinePracticalTickets.map(t=>t.ticket));
  assert.equal(savedBundle.record.practicalSelectionEvidence.candidateDecisions[0].reasonCode,'TEST_RECORDED_EXCLUSION');
  assert.deepEqual(savedBundle.record.outerAttackShadow.a.entries.map(t => t.ticket).sort(),
    savedBundle.baselinePracticalTickets.map(t => t.ticket).sort(), 'A/B baseline must exclude raw formations');
  assert.equal(publicationPayload(`data/note-drafts/${date}/${file}`, rootDir, clock).price, 0, 'new articles are free');
  const env = { GITHUB_REPOSITORY: 'takechanman12250711-oss/chappy-boatrace-ai', NOTE_UI_MODE: 'publish', NOTE_CLAIM_TOKEN: 'test' };
  const sent = [], dispatch = [];
  const queue = await publishQueue({ env, now: () => clock,
    build: () => ({ payload: { candidates: Array.from({ length: 9 }, (_, i) => ({ raceKey: `${date}-23-${i+1}`, articleSeries: "normal", publicationKey: `${date}-23-${i+1}:normal` })) } }),
    prepare: async ({ handoff }) => handoff.candidates.length ? { ok: true, payload: handoff.candidates[0] } : { ok: false },
    publish: async ({ env: e }) => { const p = JSON.parse(fs.readFileSync(e.NOTE_IPHONE_HANDOFF)); sent.push(p.raceKey); return { raceKey: p.raceKey, url: 'verified-test' }; },
    request: async (...args) => { dispatch.push(args); return { status: 204 }; } });
  assert.equal(queue.published, 8); assert.equal(queue.continued, true);
  assert.equal(new Set(sent).size, 8); assert.equal(dispatch.length, 1);
  assert.deepEqual(JSON.parse(dispatch[0][1].body), { ref: 'main', inputs: { mode: 'publish' } });
  const sources = ['1', '2'].map((r, i) => `data/note-drafts/${date}/${date}-23-${r}-${String(i).repeat(64)}.json`);
  const gitCalls = [];
  await dispatchReadyNote({ env: { ...env, GITHUB_REF: 'refs/heads/main', NOTE_SOURCE_ISOLATED: 'true' },
    build: () => ({ payload: {} }), prepare: async () => ({ ok: true, payload: { raceKey: 'test', sourcePath: sources[0] } }),
    guard: () => {}, request: async () => ({ status: 204 }),
    git: args => { gitCalls.push(args); return args[0] === 'ls-files' || args[0] === 'diff' ? sources.join('\n') : ''; } });
  assert.deepEqual(gitCalls.find(args => args[0] === 'add').slice(2), sources);
  const commit = gitCalls.find(args => args.includes('commit'));
  assert.deepEqual(commit.slice(commit.indexOf('--') + 1), sources, 'persist every new source before dispatch');
  console.log('all 24 races covered without score/V2 filters; disclosure, immutable sources, gates and queue continuation passed');
}
main().finally(() => fs.rmSync(rootDir, { recursive: true, force: true })).catch(error => { console.error(error); process.exitCode = 1; });
