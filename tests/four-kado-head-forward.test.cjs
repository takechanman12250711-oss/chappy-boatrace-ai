'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createHash } = require('node:crypto');
const { capture, seal, report, reportInputs, protocol, verifyRegistration, REGISTRATION, PROTOCOL_HASH, IMPLEMENTATION_SHA256 } =
  require('../scripts/four-kado-head-forward.cjs');
const rescue = require('../js/four-kado-escape-rescue-fixed5');

const START = Date.parse('2026-12-03T00:00:00+09:00');
const END = Date.parse('2026-12-17T00:00:00+09:00');
const CAPTURED = Date.parse('2026-12-03T01:04:04.100Z');
const ENV = {
  GITHUB_REPOSITORY: 'takechanman12250711-oss/chappy-boatrace-ai',
  GITHUB_REF: 'refs/heads/main', GITHUB_EVENT_NAME: 'schedule',
  GITHUB_SHA: 'a'.repeat(40), GITHUB_RUN_ID: '11', GITHUB_RUN_ATTEMPT: '1',
  FOUR_KADO_HEAD_ARTIFACT_ID: '77', FOUR_KADO_HEAD_ARTIFACT_DIGEST: 'd'.repeat(64), GH_TOKEN: 'synthetic',
};
const CONFIG = 'config/four-kado-head-forward-v1.json';
const IMPLEMENTATION = 'scripts/four-kado-head-protection.cjs';
const RECEIPTS = 'data/experiments/four-kado-head-forward';
const MAIN = { type: 'fourAttack', label: '4カド攻め', attackerCourse: 4, headBoatNo: 4 };
const METHOD = 'b'.repeat(64);
const hash = value => createHash('sha256').update(value).digest('hex');
const pretty = value => JSON.stringify(value, null, 2) + '\n';
const arm = tickets => ({ tickets, points: tickets.length, sha256: hash(JSON.stringify(tickets)) });
const registrationRaw = pretty({
  version: 1, researchId: 'four-kado-alternate-head-forward-v1', kind: 'protocol-sha256-commitment',
  protocolSha256: PROTOCOL_HASH, selectorSha256: '776439bbf5d1561a2c659f9f71d3cde1817a220b107c803f59b2f75dc5e03ad8',
  fixedWindowJst: { start: '2026-12-03T00:00:00+09:00', endExclusive: '2026-12-17T00:00:00+09:00' },
  use: 'research-only', autoApply: false,
});

function write(file, bytes) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

function setup(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'four-kado-head-forward-test-'));
  const parent = fs.realpathSync(os.tmpdir());
  assert.equal(fs.realpathSync(path.dirname(root)), parent);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repository = path.join(__dirname, '..');
  const raw = fs.readFileSync(path.join(repository, CONFIG));
  write(path.join(root, CONFIG), raw);
  for (const relative of [IMPLEMENTATION, ...Object.keys(JSON.parse(raw).selectorDependencies)])
    write(path.join(root, relative), fs.readFileSync(path.join(repository, relative)));
  return { root, out: path.join(root, 'stage') };
}

function example(raceNo = 4, changed = true) {
  const raceKey = '20261203-13-' + raceNo;
  const before = ['4-1-2', '4-1-3', changed ? '2-1-3' : '4-3-1'];
  const version = 'candidate-validation-evidence-v1';
  const validation = { version, status: 'captured', resultUsedForGeneration: false,
    poolTickets: before, finalSelectedTickets: before, branches: [], observations: before.map(ticket => ({ ticket, stage: 'selection' })) };
  const selection = rescue.apply({}, { status: 'selected', tickets: before.map(ticket => ({ ticket })),
    verificationEvidence: { mainScenario: MAIN } });
  const current = selection.tickets.map(row => row.ticket);
  const meta = selection.expansionSummary.fourKadoEscapeRescueFixed5;
  const diagnostic = {
    version: 'candidate-validation-mismatch-diagnostic-v1', purpose: 'diagnostic-only',
    resultUsedForGeneration: false, usableForPrediction: false, mismatchReason: 'final-ticket-set-mismatch',
    originalGeneratorSnapshot: validation, observedFinalTickets: current,
    transformations: [{ kind: 'fourKadoEscapeRescueFixed5', ...meta }],
  };
  const reviewEvidence = {
    version: 'race-review-evidence-v1', method: METHOD, predictionMode: 'server_pre_deadline',
    officialResultUsedForPrediction: false,
  };
  const selectedAt = '2026-12-03T01:03:00.000Z', auditedAt = '2026-12-03T01:03:05.000Z';
  const deadlineAt = '2026-12-03T10:05:00+09:00', sourceFetchedAt = '2026-12-03T01:02:59.000Z';
  const boats = Array.from({ length: 6 }, (_, i) => ({ boatNo: i + 1, course: i + 1,
    registerNo: String(4700 + i), courseOfficial: true, courseMappingSource: 'official-start-image' }));
  const courses = Object.fromEntries(boats.map(r => [r.boatNo, r.course]));
  const racers = Object.fromEntries(boats.map(r => [r.boatNo, r.registerNo]));
  const exhibitionSnapshot = {
    version: 'note-exhibition-v1', capturedAt: selectedAt,
    entries: boats.map(row => ({ boat: row.boatNo, exhibition: { displayTime: 6.8 } })),
    startExhibition: boats.map(row => ({ boat: row.boatNo, course: row.course, st: '.11', mappingSource: 'official-start-image' })),
  };
  const record = {
    date: '20261203', raceKey, jcd: '13', raceNo, selectedAt, deadlineAt, reviewEvidence, exhibitionSnapshot,
    publicationPolicy: 'all-races-v1',
    prediction: { practicalTickets: selection.tickets, verificationEvidence: selection.verificationEvidence,
      preRaceConditions: { source: 'boatrace-official', sourceTiming: 'pre_deadline',
        sourceFetchedAt, officialResultUsed: false, boats } },
    practicalSelectionEvidence: {
      version: 'practical-selection-evidence-v1', status: 'captured', selectionStatus: 'selected',
      selectionReason: meta.reason, reviewEvidence, raceKey, selectedAt, deadlineAt,
      productionChanged: false, resultUsedForGeneration: false, practicalTickets: current,
      candidateValidationEvidence: { version, status: 'invalid-or-unavailable', diagnostic },
    },
  };
  const bundle = { version: 'note-draft-bundle-v1', capturedAt: selectedAt, record, sourceCommit: ENV.GITHUB_SHA,
    baselinePracticalTickets: selection.tickets, article: { practicalTickets: selection.tickets },
    generationAudit: { contentReady: true, raceKey, auditedAt } };
  const noteRaw = pretty(bundle), noteSha = hash(noteRaw);
  const notePath = 'data/note-drafts/20261203/' + raceKey + '-' + noteSha + '.json';
  const stage = {
    schemaVersion: 1, researchId: 'four-kado-alternate-head-forward-v1', protocolSha256: PROTOCOL_HASH,
    implementationSha256: IMPLEMENTATION_SHA256,
    raceKey, date: record.date, method: METHOD, selectedAt, auditedAt, deadlineAt,
    capturedAt: '2026-12-03T01:04:03.000Z',
    note: { path: notePath, sha256: noteSha, sourceCommit: ENV.GITHUB_SHA },
    conditions: { sourceFetchedAt, courses, racers },
    arms: { A: arm(current), C: arm(changed ? ['4-1-2', '2-1-3', '1-2-4'] : current) },
    decision: { code: changed ? 'one-safe-swap-retaining-rescue' : 'original-head-still-present',
      rescueTicket: '1-2-4', removedTicket: meta.replacedTicket, donorTicket: changed ? '4-1-3' : null,
      alternateEvidence: changed ? { branchId: 'independent:2' } : null },
    selector: { source: 'live-wrapped-selection-pre-rescue', beforeTickets: before,
      validationSha256: hash(JSON.stringify(validation)), executionPresent: true, mainScenario: MAIN,
      projectedSha256: hash(JSON.stringify(validation)) },
    officialResultRead: false, oddsUsed: false, usableForPrediction: false, automaticApplication: false,
  };
  return { noteRaw, stage };
}

function stageFile({ root, out }, { noteRaw, stage }) {
  const raw = pretty(stage);
  write(path.join(root, stage.note.path), noteRaw);
  write(path.join(out, 'staged', stage.raceKey + '-' + hash(raw) + '.json'), raw);
}

function github({ artifactDate = 'Thu, 03 Dec 2026 01:04:05 GMT',
  remoteBlob = REGISTRATION.blob, artifactName = 'four-kado-head-forward-11-1', log = [] } = {}) {
  return async url => {
    log.push(url);
    if (url.endsWith('?ref=' + REGISTRATION.commit)) {
      return new Response(JSON.stringify({
        path: REGISTRATION.path, type: 'file', sha: remoteBlob, encoding: 'base64',
        content: Buffer.from(registrationRaw).toString('base64'),
      }));
    }
    assert.match(url, /\/actions\/artifacts\/77$/);
    return new Response(JSON.stringify({ id: 77, digest: 'sha256:' + 'd'.repeat(64), url,
      name: artifactName, expired: false, created_at: '2026-12-03T01:04:04Z',
      workflow_run: { id: 11, head_sha: ENV.GITHUB_SHA } }), { headers: { date: artifactDate } });
  };
}

async function prepare(t, inputs = [example()]) {
  const fixture = setup(t);
  for (const x of inputs) stageFile(fixture, x);
  const { root, out } = fixture;
  const staged = await capture(root, out, { env: ENV, clock: () => CAPTURED, fetcher: github() });
  assert.equal(staged.count, inputs.length, JSON.stringify(staged));
  const file = path.join(out, 'batch.json');
  write(path.join(out, 'downloaded', 'batch.json'), fs.readFileSync(file));
  return fixture;
}

test('registration binds the exact remote commit path, bytes and already registered experiment', async () => {
  const log = [];
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', CONFIG)));
  await verifyRegistration(config, ENV, github({ log }));
  assert.deepEqual(log, ['https://api.github.com/repos/' + ENV.GITHUB_REPOSITORY + '/contents/' +
    REGISTRATION.path + '?ref=' + REGISTRATION.commit]);
  await assert.rejects(verifyRegistration(config, ENV, github({ remoteBlob: 'e'.repeat(40) })), /registration_identity/);
  await assert.rejects(verifyRegistration({ ...config, selectorSha256: 'a'.repeat(64) }, ENV, github()), /registration_content/);
});

test('capture is start inclusive, end exclusive and fails closed at the race deadline', async t => {
  const { root, out } = setup(t), fake = () => { throw Error('unnecessary remote lookup'); };
  stageFile({ root, out }, example());
  assert.equal((await capture(root, out, { env: ENV, clock: () => START - 1, fetcher: fake })).status, 'outside-window');
  assert.equal((await capture(root, out, { env: ENV, clock: () => END, fetcher: fake })).status, 'outside-window');
  assert.equal((await capture(root, out, { env: ENV, clock: () => START, fetcher: github() })).status, 'no-valid-evidence');
  const expired = await capture(root, out, { env: ENV, clock: () => Date.parse('2026-12-03T01:05:00Z'), fetcher: github() });
  assert.equal(expired.count, 0);
  assert.equal(expired.excluded.four_kado_head_forward_staged_late, 1);
  await assert.rejects(capture(root, out, { env: { ...ENV, GITHUB_EVENT_NAME: 'pull_request' },
    clock: () => CAPTURED, fetcher: fake }), /workflow_context/);
});

test('every CLI path enforces the fixed implementation and dependency bytes', async t => {
  const { root, out } = setup(t);
  const implementation = path.join(root, IMPLEMENTATION);
  const source = fs.readFileSync(implementation, 'utf8').replace(/\r\n/g, '\n');
  assert.equal(hash(source), IMPLEMENTATION_SHA256);
  write(implementation, source.replaceAll('\n', '\r\n'));
  assert.equal(report(root, { now: START }).implementationSha256, IMPLEMENTATION_SHA256);
  fs.appendFileSync(implementation, '\n// mismatched build\n');
  assert.throws(() => protocol(root), /fixed_source_changed: scripts\/four-kado-head-protection\.cjs/);
  const options = { env: ENV, clock: () => CAPTURED, fetcher: () => { throw Error('unexpected read'); } };
  await assert.rejects(capture(root, out, options), /fixed_source_changed: scripts\/four-kado-head-protection\.cjs/);
  await assert.rejects(seal(root, out, options), /fixed_source_changed: scripts\/four-kado-head-protection\.cjs/);
  assert.throws(() => reportInputs(root, START), /fixed_source_changed/);
  assert.throws(() => report(root, { now: START }), /fixed_source_changed/);
  write(implementation, source);
  fs.appendFileSync(path.join(root, 'scripts/note-exhibition.js'), '\n// mismatched dependency\n');
  assert.throws(() => report(root, { now: END }), /fixed_source_changed: scripts\/note-exhibition\.js/);
});

test('the staged selection must attest the pinned implementation before capture', async t => {
  const fixture = setup(t);
  const missing = example(), different = example(5);
  delete missing.stage.implementationSha256;
  different.stage.implementationSha256 = 'c'.repeat(64);
  stageFile(fixture, missing);
  stageFile(fixture, different);
  const { root, out } = fixture;
  const result = await capture(root, out, { env: ENV, clock: () => CAPTURED, fetcher: github() });
  assert.equal(result.count, 0);
  assert.equal(result.excluded.four_kado_head_forward_staged_invalid, 2);
  assert.equal(fs.existsSync(path.join(out, 'batch.json')), false);
});

test('seal revalidates the staged implementation after exact artifact readback', async t => {
  const { root, out } = await prepare(t);
  const batchPath = path.join(out, 'batch.json');
  const batch = JSON.parse(fs.readFileSync(batchPath));
  const staged = batch.snapshots[0];
  staged.stage.implementationSha256 = 'c'.repeat(64);
  staged.stagedSha256 = hash(pretty(staged.stage));
  const raw = JSON.stringify(batch) + '\n';
  write(batchPath, raw);
  write(path.join(out, 'downloaded', 'batch.json'), raw);
  const result = await seal(root, out, { env: ENV, fetcher: github() });
  assert.equal(result.sealed, 0);
  assert.equal(result.excluded.four_kado_head_forward_staged_invalid, 1);
  assert.equal(fs.existsSync(path.join(root, RECEIPTS)), false);
});

test('artifact contents, identity and conservative remote cutoff protect receipt persistence', async t => {
  const { root, out } = await prepare(t);
  const download = path.join(out, 'downloaded', 'batch.json'), bytes = fs.readFileSync(download);
  write(download, Buffer.concat([bytes, Buffer.from(' ')]));
  await assert.rejects(seal(root, out, { env: ENV, fetcher: github() }), /artifact_bytes_unverified/);
  write(download, bytes);
  await assert.rejects(seal(root, out, { env: ENV, fetcher: github({ artifactName: 'wrong' }) }), /artifact_identity/);
  const late = await seal(root, out, { env: ENV, fetcher: github({ artifactDate: 'Thu, 03 Dec 2026 01:04:59 GMT' }) });
  assert.equal(late.sealed, 0);
  assert.equal(late.excluded.four_kado_head_forward_receipt_invalid, 1);
  assert.equal(fs.existsSync(path.join(root, RECEIPTS)), false);
  const signed = await seal(root, out, { env: ENV, fetcher: github() });
  assert.equal(signed.sealed, 1);
  await seal(root, out, { env: ENV, fetcher: github() });
  assert.equal(fs.readdirSync(path.join(root, RECEIPTS, '20261203')).length, 1);
});

function official(stage, finish) {
  return {
    date: stage.date, jcd: '13', raceNo: Number(stage.raceKey.split('-').at(-1)),
    source: 'boatrace-official', status: 'finished', resultAvailable: true,
    checkedAt: '2026-12-03T02:00:00.000Z',
    resultUrl: 'https://www.boatrace.jp/owpc/pc/race/raceresult?hd=20261203&jcd=13&rno=' + stage.raceKey.split('-').at(-1),
    starts: Object.entries(stage.conditions.courses).map(([boat, course]) => ({ boat: Number(boat), course })),
    finishers: finish.map((boat, idx) => ({ boat, rank: idx + 1, registerNo: stage.conditions.racers[boat] })),
    trifecta: { combination: finish.slice(0, 3).join('-'), payout: 1240 },
  };
}

test('period report and sparse input listing do not touch official results until the exact end', async t => {
  const first = example(), second = example(5, false), { root, out } = await prepare(t, [first, second]);
  assert.equal((await seal(root, out, { env: ENV, fetcher: github() })).sealed, 2);
  let reads = 0;
  const forbidden = function(file, ...args) {
    if (String(file).replaceAll('\\', '/').includes('/data/results/')) { reads++; throw Error('results accessed too early'); }
    return this.original.call(fs, file, ...args);
  };
  const original = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', forbidden.bind({ original }));
  const pre = report(root, { now: END - 1, resultsLoader: () => { throw Error('loader called before end'); } });
  assert.equal(pre.sealedRaces, 2);
  assert.equal(pre.methods[0].changedRaces, 1);
  assert.equal(pre.resultsJoined, false);
  assert.deepEqual(reportInputs(root, END - 1), ['/' + first.stage.note.path, '/' + second.stage.note.path]);
  assert.equal(reads, 0);
  t.mock.restoreAll();
  assert.ok(reportInputs(root, END).includes('/data/results/20261203.json'));
  let loaded = false;
  const final = report(root, { now: END, resultsLoader: (_, receipts) => {
    loaded = true;
    assert.equal(receipts.length, 2);
    return new Map([[first.stage.raceKey, [official(first.stage, [2, 1, 3, 4, 5, 6])]]]);
  } });
  assert.equal(loaded, true);
  assert.equal(final.resultsJoined, true);
  assert.equal(final.methods[0].all.evaluatedRaces, 1);
  assert.equal(final.methods[0].all.pendingRaces, 1);
  assert.equal(final.methods[0].all.gainedHits, 1);
  assert.equal(final.methods[0].changed.evaluatedRaces, 1);
  assert.equal(final.methods[0].amounts.stakeYenEach, 300);
  assert.equal(final.methods[0].amounts.returnDeltaYen, 1240);
});

test('a sealed source-role collision is rejected instead of choosing a favorable receipt', async t => {
  const a = example();
  const b = { noteRaw: a.noteRaw, stage: { ...a.stage, selector: { ...a.stage.selector, validationSha256: 'c'.repeat(64) } } };
  const { root, out } = await prepare(t, [a, b]);
  assert.equal((await seal(root, out, { env: ENV, fetcher: github() })).sealed, 2);
  const data = report(root, { now: END - 1 });
  assert.equal(data.sealedRaces, 0);
  assert.equal(data.rejected.source_or_role_evidence_collision, 2);
});
