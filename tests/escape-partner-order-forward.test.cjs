'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const forward = require('../scripts/escape-partner-order-forward.cjs');
const registration = require('../config/escape-partner-order-forward.json');

const ID = 'escape-partner-order-forward';
const CONFIG = `config/${ID}.json`;
const EXPERIMENT = `data/experiments/${ID}`;
const HISTORY = `${EXPERIMENT}/model.json`;
const DATE = '20301006';
const RESULT = `data/results/${DATE}.json`;
const RECEIPTS = `${EXPERIMENT}/receipts/${DATE}`;
const METHOD = 'c'.repeat(64);
const WORKFLOW_HEAD = 'a'.repeat(40);
const START = '2030-10-06T00:00:00+09:00';
const END = '2030-10-07T00:00:00+09:00';
const SELECTED = '2030-10-06T01:00:00.000Z';
const OBSERVED = '2030-10-06T00:58:00.000Z';
const CAPTURED = '2030-10-06T01:01:00.000Z';
const DEADLINE = '2030-10-06T01:05:00.000Z';
const BOATS = [1, 2, 3, 4, 5, 6];
const COURSES = [1, 2, 5, 3, 4, 6];
const json = value => JSON.stringify(value) + '\n';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const at = value => () => Date.parse(value);

function history() {
  return {
    version: 'escape-partner-role-history-v1',
    model: { last: '20261010', availableAt: '2026-10-11T23:29:38+09:00', eligibleEscapes: 79602,
      recentEscapes: 27627, venuePrior: 100, racerPrior: 30 },
    pairs: { '2-5': 25000, '2-3': 15000, '3-4': 39602 },
    venues: {},
    recentCourses: {
      2: { starts: 27627, seconds: 9000, thirds: 8000 },
      3: { starts: 27627, seconds: 6500, thirds: 6500 },
      4: { starts: 27627, seconds: 5000, thirds: 5300 },
      5: { starts: 27627, seconds: 4000, thirds: 4400 },
      6: { starts: 27627, seconds: 3127, thirds: 3427 },
    },
    racers: {
      '4104:3': { starts: 100, seconds: 4, thirds: 60 },
      '4105:4': { starts: 100, seconds: 60, thirds: 4 },
    },
  };
}

function noteBundle({ raceNo = 5, sourceCommit = WORKFLOW_HEAD, observedAt = OBSERVED } = {}) {
  const raceKey = `${DATE}-14-${raceNo}`;
  const reviewEvidence = { version: 'race-review-evidence-v1', method: METHOD,
    predictionMode: 'server_pre_deadline', officialResultUsedForPrediction: false };
  const saved = ['1-2-3'];
  const priorities = { '1-2-3': 73, '1-2-4': 73, '1-4-5': 60, '1-5-4': 50 };
  const branches = Object.keys(priorities).map(ticket => ({ id: ticket, ticket, kind: 'canonical-formation',
    qualified: true, scenarioId: 'canonical:1', source: 'base-formation:flow' }));
  const observations = branches.map(branch => ({ ticket: branch.ticket, stage: 'selection', valid: true,
    purchaseEligible: true, priorityScore: priorities[branch.ticket], validPurchaseBranchIds: [branch.id],
    coverage: branch.ticket.split('-').map((boat, index) => ({
      position: index + 1, boatNo: Number(boat), branchId: branch.id, role: ['head', 'hold', 'pickup'][index],
    })) }));
  const record = { date: DATE, jcd: '14', raceNo, raceKey, selectedAt: SELECTED, deadlineAt: DEADLINE,
    publicationPolicy: 'all-races-v1', reviewEvidence,
    exhibitionSnapshot: { version: 'note-exhibition-v1', capturedAt: SELECTED,
      entries: BOATS.map(boat => ({ boat, exhibition: { displayTime: 6.7 } })),
      startExhibition: BOATS.map((boat, index) => ({ boat, course: COURSES[index], st: 0.14,
        mappingSource: 'official-start-image' })) },
    practicalSelectionEvidence: { version: 'practical-selection-evidence-v1', status: 'captured', raceKey,
      selectedAt: SELECTED, deadlineAt: DEADLINE, reviewEvidence, practicalTickets: saved,
      candidateDecisions: [], excludedCandidates: [], targetDecisions: [], productionChanged: false,
      resultUsedForGeneration: false, candidateValidationEvidence: { status: 'captured', resultUsedForGeneration: false,
        finalSelectedTickets: saved, branches, observations } },
    prediction: { practicalTickets: saved.map(ticket => ({ ticket, odds: 51 })), candidate24Tickets: Object.keys(priorities),
      verificationEvidence: { mainScenario: { type: 'escape', headBoatNo: 1 } },
      preRaceConditions: { schemaVersion: 4, source: 'boatrace-official', sourceTiming: 'pre_deadline',
        officialResultUsed: false, sourceFetchedAt: observedAt,
        boats: BOATS.map((boatNo, index) => ({ boatNo, course: COURSES[index], courseOfficial: true,
          courseMappingSource: 'official-start-image', registerNo: String(4100 + boatNo) })) } } };
  return { version: 'note-draft-bundle-v1', capturedAt: SELECTED, sourceCommit, record,
    baselinePracticalTickets: saved, generationAudit: { contentReady: true, raceKey, auditedAt: SELECTED } };
}

function workspace(t) {
  const temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'chappy-order-forward-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), temp);
    assert.ok(path.basename(root).startsWith('chappy-order-forward-'));
    fs.rmSync(root, { recursive: true });
  });
  const put = (relative, bytes) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  };
  const env = { GITHUB_REPOSITORY: 'takechanman12250711-oss/chappy-boatrace-ai', GITHUB_REF: 'refs/heads/main',
    GITHUB_EVENT_NAME: 'schedule', GITHUB_RUN_ID: '301', GITHUB_RUN_ATTEMPT: '2', GITHUB_SHA: WORKFLOW_HEAD,
    ESCAPE_PARTNER_ORDER_ARTIFACT_ID: '204', ESCAPE_PARTNER_ORDER_ARTIFACT_DIGEST: `sha256:${'d'.repeat(64)}`,
    GH_TOKEN: 'test-artifact-token', GITHUB_OUTPUT: path.join(root, 'github-output') };
  const codeSha256 = {};
  for (const file of Object.keys(registration.codeSha256)) {
    const contents = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8');
    put(file, contents);
    codeSha256[file] = sha256(contents.replace(/\r\n/g, '\n'));
  }
  const modelBytes = json(history());
  put(HISTORY, modelBytes);
  put(CONFIG, json({ ...registration, registeredAt: '2030-10-05T14:30:00.000Z', startAt: START, endAt: END,
    historySha256: sha256(modelBytes), codeSha256 }));

  const saveNote = bundle => {
    const bytes = json(bundle);
    const file = `data/note-drafts/${DATE}/${bundle.record.raceKey}-${sha256(bytes)}.json`;
    put(file, bytes);
    return file;
  };
  const metadata = (date = '2030-10-06T01:01:04Z', overrides = {}) => async url => {
    assert.equal(url, `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/artifacts/204`);
    return Response.json({ id: 204, digest: env.ESCAPE_PARTNER_ORDER_ARTIFACT_DIGEST, name: ID + '-301-2',
      url, expired: false, created_at: '2030-10-06T01:01:02Z', workflow_run: { id: 301, head_sha: WORKFLOW_HEAD },
      ...overrides }, { headers: { date: new Date(date).toUTCString() } });
  };
  return { root, out: path.join(root, 'capture'), put, env, saveNote, metadata, modelBytes };
}

function official(snapshot) {
  const order = [1, 5, 4, 2, 3, 6];
  const raceNo = Number(snapshot.key.split('-').at(-1));
  return { date: DATE, jcd: '14', raceNo, source: 'boatrace-official', resultAvailable: true, status: 'finished',
    checkedAt: '2030-10-06T01:20:00.000Z',
    resultUrl: `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${DATE}&jcd=14&rno=${raceNo}`,
    starts: BOATS.map(boat => ({ boat, course: snapshot.courses[boat] })),
    finishers: order.map((boat, index) => ({ boat, rank: index + 1, registerNo: snapshot.racers[boat] })),
    trifecta: { combination: order.slice(0, 3).join('-') } };
}

test('seals the same-run choices and joins results after the end at an equal one-point budget', async t => {
  const { root, out, put, env, saveNote, metadata } = workspace(t);
  const bundle = noteBundle();
  const file = saveNote(bundle);
  const recorder = forward.createRecorder(root, out, env, at(CAPTURED));
  assert.deepEqual(recorder.record(file), { captured: bundle.record.raceKey });
  assert.deepEqual(recorder.record(file), { rejected: 'race-already-recorded' });
  assert.deepEqual(forward.capture(root, out, env, at(CAPTURED)), { captured: 1 });
  assert.equal(fs.readFileSync(env.GITHUB_OUTPUT, 'utf8'), 'count=1\n');
  const batchBytes = fs.readFileSync(path.join(out, 'batch.json'));
  const { snapshots: [snapshot] } = JSON.parse(batchBytes);
  assert.equal(snapshot.workflowHead, WORKFLOW_HEAD);
  assert.equal(snapshot.historySha256, forward.protocol(root).historySha256);
  assert.deepEqual(snapshot.source, { path: file, sha256: sha256(json(bundle)) });
  assert.deepEqual(snapshot.arms, { restricted: { tickets: ['1-2-3'] },
    expanded: { tickets: ['1-4-5'] }, ordered: { tickets: ['1-5-4'] } });

  put('capture/downloaded/batch.json', batchBytes);
  assert.deepEqual(await forward.seal(root, out, env, metadata()), { sealed: 1, late: 0 });
  const [receiptFile] = fs.readdirSync(path.join(root, RECEIPTS));
  const receiptBytes = fs.readFileSync(path.join(root, RECEIPTS, receiptFile));
  const receipt = JSON.parse(receiptBytes);
  assert.equal(receiptFile, `${snapshot.key}-${sha256(receiptBytes)}.json`);
  assert.equal(receipt.batchSha256, sha256(batchBytes));
  assert.equal(receipt.artifact.confirmedAt, '2030-10-06T01:01:05.000Z');
  assert.equal(forward.validReceipt(receipt, forward.protocol(root)), true);
  assert.deepEqual(forward.createRecorder(root, out, env, at(CAPTURED)).record(file),
    { rejected: 'race-already-recorded' });

  const beforeEnd = () => Date.parse(END) - 1;
  put(RESULT, 'This intentionally invalid JSON must not be read.');
  assert.deepEqual(forward.reportInputs(root, beforeEnd), ['/' + file]);
  const progress = forward.report(root, beforeEnd);
  assert.equal(progress.phase, 'progress-only');
  assert.equal(progress.sealedRaces, 1);
  assert.equal(progress.resultsJoined, false);
  assert.deepEqual(progress.byMethod['method:' + METHOD], { sealedRaces: 1, orderChanges: 1 });
  assert.deepEqual(forward.reportInputs(root, at(END)), ['/' + file, '/' + RESULT]);

  put(RESULT, json({ date: DATE, races: [official(snapshot)] }));
  const settled = forward.report(root, at(END));
  assert.equal(settled.phase, 'results');
  assert.equal(settled.resultsJoined, true);
  const { comparisons } = settled.byMethod['method:' + METHOD];
  assert.equal(Object.keys(comparisons).length, 3);
  for (const comparison of Object.values(comparisons)) {
    assert.equal(comparison.pointBudgetsEqual, true);
    assert.equal(comparison.evaluatedRaces, 1);
    assert.deepEqual(comparison.ticketInputIssues, []);
  }
  assert.equal(comparisons['restricted/expanded'].netHits, 0);
  assert.equal(comparisons['expanded/ordered'].gainedHits, 1);
  assert.equal(comparisons['expanded/ordered'].lostHits, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'data/stats', ID + '-report.json'))), settled);
  assert.equal(fs.readFileSync(path.join(root, file), 'utf8'), json(bundle));

  put(file, json({ ...bundle, sourceCommit: 'b'.repeat(40) }));
  const tampered = forward.report(root, at(END));
  assert.equal(tampered.sealedRaces, 0);
  assert.equal(tampered.resultsJoined, false);
  assert.deepEqual(tampered.rejected, { 'source-replay-failed': 1 });
});

test('rejects bad runtime context, a changed profile, unqualified orientation and cutoff races', t => {
  const { root, out, put, env, saveNote, modelBytes } = workspace(t);
  assert.equal(forward.createRecorder(root, out, env, () => Date.parse(START) - 1), null);
  assert.equal(forward.createRecorder(root, out, env, at(END)), null);
  assert.throws(() => forward.createRecorder(root, out, { ...env, GITHUB_EVENT_NAME: 'pull_request' }, at(CAPTURED)),
    /unexpected-workflow/);
  put(HISTORY, modelBytes + ' ');
  assert.throws(() => forward.createRecorder(root, out, env, at(CAPTURED)), /registered-history-mismatch/);
  put(HISTORY, modelBytes);

  const recorder = forward.createRecorder(root, out, env, at(CAPTURED));
  assert.deepEqual(recorder.record(saveNote(noteBundle({ sourceCommit: 'b'.repeat(40) }))),
    { rejected: 'wrong-source-run-or-period' });
  assert.deepEqual(recorder.record(saveNote(noteBundle({ observedAt: '2030-10-05T14:59:59.999Z' }))),
    { rejected: 'observation-outside-period' });
  const unqualified = noteBundle();
  const reverse = unqualified.record.practicalSelectionEvidence.candidateValidationEvidence.observations
    .find(row => row.ticket === '1-5-4');
  reverse.valid = false;
  assert.deepEqual(recorder.record(saveNote(unqualified)), { rejected: 'reverse-qualification-missing' });

  const note = saveNote(noteBundle());
  assert.deepEqual(forward.createRecorder(root, out, env, at(DEADLINE)).record(note), { rejected: 'clock-or-identity' });
  assert.deepEqual(recorder.record(note), { captured: '20301006-14-5' });
  assert.deepEqual(forward.capture(root, out, env, at(DEADLINE)), { captured: 0 });
  assert.equal(fs.existsSync(path.join(out, 'batch.json')), false);
});

test('verifies downloaded bytes, artifact run identity, remote cutoff and replay before sealing', async t => {
  const { root, out, put, env, saveNote, metadata } = workspace(t);
  const pathToNote = saveNote(noteBundle());
  forward.createRecorder(root, out, env, at(CAPTURED)).record(pathToNote);
  forward.capture(root, out, env, at(CAPTURED));
  const bytes = fs.readFileSync(path.join(out, 'batch.json'));
  const downloaded = 'capture/downloaded/batch.json';
  const rejectFetch = async () => assert.fail('Unverified bytes should prevent a metadata request');
  await assert.rejects(forward.seal(root, out, env, rejectFetch), /artifact_bytes_unverified/);
  put(downloaded, json({ snapshots: [] }));
  await assert.rejects(forward.seal(root, out, env, rejectFetch), /artifact_bytes_unverified/);
  put(downloaded, bytes);
  await assert.rejects(forward.seal(root, out, env, metadata(undefined, { workflow_run: { id: 302, head_sha: WORKFLOW_HEAD } })),
    /artifact_identity/);
  assert.deepEqual(await forward.seal(root, out, env, metadata('2030-10-06T01:04:59Z')), { sealed: 0, late: 1 });
  assert.equal(fs.existsSync(path.join(root, RECEIPTS)), false);

  const tampered = JSON.parse(bytes);
  tampered.snapshots[0].arms.ordered.tickets = ['1-4-5'];
  put('capture/batch.json', json(tampered));
  put(downloaded, json(tampered));
  await assert.rejects(forward.seal(root, out, env, metadata()), /batch-replay-failed/);
  assert.equal(fs.existsSync(path.join(root, RECEIPTS)), false);
});
