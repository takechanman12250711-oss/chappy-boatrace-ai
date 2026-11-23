'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createHash } = require('node:crypto');
const forward = require('./escape-third-forward.cjs');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value) + '\n';
const root = path.join(__dirname, '..');
const spec = forward.protocol(root);
const meta = { runId: '11', runAttempt: '1', workflowHead: 'a'.repeat(40), codeCommit: 'b'.repeat(40) };

function fixture() {
  const course = [1, 2, 3, 4, 5, 6];
  const date = '20300101', raceKey = `${date}-01-1`;
  const selectedAt = '2030-01-01T03:00:00.000Z', deadlineAt = '2030-01-01T03:06:00.000Z';
  const reviewEvidence = { version: 'race-review-evidence-v1', method: 'c'.repeat(64),
    predictionMode: 'server_pre_deadline', officialResultUsedForPrediction: false };
  const originals = ['1-2-6'], pool = ['1-2-6', '1-2-3'];
  const branches = pool.map(ticket => ({ id: ticket, ticket, kind: 'canonical-formation', qualified: true,
    scenarioId: 'canonical:1', source: 'base-formation:cover' }));
  const observations = branches.map(branch => ({ ticket: branch.ticket, priorityScore: 70, purchaseEligible: true,
    validPurchaseBranchIds: [branch.id], coverage: branch.ticket.split('-').map((boat, index) => ({
      position: index + 1, boatNo: Number(boat), branchId: branch.id, role: ['head', 'hold', 'pickup'][index],
    })) }));
  const record = { date, raceKey, jcd: '01', raceNo: 1, selectedAt, deadlineAt, publicationPolicy: 'all-races-v1', reviewEvidence,
    exhibitionSnapshot: { version: 'note-exhibition-v1', capturedAt: selectedAt,
      entries: course.map(boat => ({ boat, exhibition: { displayTime: 6.7 } })),
      startExhibition: course.map(boat => ({ boat, course: boat, st: 0.14, mappingSource: 'official-start-image' })) },
    practicalSelectionEvidence: { version: 'practical-selection-evidence-v1', status: 'captured', raceKey, selectedAt, deadlineAt,
      reviewEvidence, practicalTickets: originals, candidateDecisions: [], excludedCandidates: [], targetDecisions: [],
      productionChanged: false, resultUsedForGeneration: false, candidateValidationEvidence: {
        status: 'captured', resultUsedForGeneration: false, finalSelectedTickets: originals, branches, observations,
      } },
    prediction: { practicalTickets: originals.map(ticket => ({ ticket, odds: 51 })), candidate24Tickets: pool,
      verificationEvidence: { mainScenario: { type: 'escape', headBoatNo: 1, attackerCourse: 1 } },
      preRaceConditions: { schemaVersion: 4, source: 'boatrace-official', sourceTiming: 'pre_deadline', officialResultUsed: false,
        sourceFetchedAt: selectedAt, boats: course.map(boat => ({ boatNo: boat, course: boat, courseOfficial: true })) } },
  };
  return { version: 'note-draft-bundle-v1', record, baselinePracticalTickets: originals,
    generationAudit: { contentReady: true, raceKey, auditedAt: selectedAt } };
}

function prepare(bundle, when = '2030-01-01T03:01:00.000Z', policy = spec) {
  const bytes = json(bundle);
  const r = bundle.record;
  return forward.makeSnapshot(bundle, `data/note-drafts/${r.date}/${r.raceKey}-${hash(bytes)}.json`, bytes,
    policy, meta, () => Date.parse(when));
}

test('converts a validated immutable note source to ranks only and refuses old or expired sources', () => {
  const bundle = fixture();
  const before = structuredClone(bundle);
  const snapshot = prepare(bundle);
  assert.ok(snapshot);
  assert.deepEqual(snapshot.groups[0].options, ['1-2-6', '1-2-3']);
  assert.equal(snapshot.groups[0].current, '1-2-6');
  assert.equal(snapshot.groups[0].escapeOnly, '1-2-3');
  assert.equal(snapshot.originalTicketsSha256, hash(json(['1-2-6'])));
  assert.deepEqual(bundle, before);
  assert.equal(json(snapshot).includes('odds'), false);
  assert.equal(prepare(bundle, '2030-01-01T03:06:00.000Z'), null);
  assert.equal(prepare(bundle, undefined, { ...spec, value: { ...spec.value, registeredAt: '2030-01-01T03:00:01.000Z' } }), null);
});

test('only unchanged remote bytes with matching artifact metadata before deadline can save receipts', async t => {
  const temp = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(temp, 'chappy-escape-third-test-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(dir)), temp);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const file of ['config/escape-third-forward-v1.json', 'js/racer-role-strengths.cjs', 'scripts/escape-third-ranks.cjs']) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.copyFileSync(path.join(root, file), path.join(dir, file));
  }
  const bundle = fixture();
  const snapshot = prepare(bundle);
  assert.deepEqual(forward.reportInputs(dir), []);
  fs.writeFileSync(path.join(dir, 'batch.json'), json({ version: snapshot.version, ...meta, snapshots: [snapshot] }));
  const env = { GITHUB_REPOSITORY: 'takechanman12250711-oss/chappy-boatrace-ai', GITHUB_REF: 'refs/heads/main',
    GITHUB_RUN_ID: meta.runId, GITHUB_RUN_ATTEMPT: meta.runAttempt, GITHUB_SHA: meta.workflowHead,
    ESCAPE_THIRD_ARTIFACT_ID: '7', ESCAPE_THIRD_ARTIFACT_DIGEST: `sha256:${'d'.repeat(64)}`, GH_TOKEN: 'local-test-token' };
  const metadata = { id: 7, expired: false, digest: env.ESCAPE_THIRD_ARTIFACT_DIGEST, name: 'escape-third-rank-forward-11-1',
    created_at: '2030-01-01T03:01:04.000Z', workflow_run: { id: 11, head_sha: meta.workflowHead } };
  const server = (when, body = metadata) => new Response(json(body), { headers: { date: new Date(when).toUTCString() } });
  const early = '2030-01-01T03:01:08Z';
  function sealAfter(...responses) {
    const waits = [];
    let calls = 0;
    const promise = forward.seal(dir, dir, env, async (url, options) => {
      assert.equal(url, `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/artifacts/7`);
      assert.equal(options.cache, 'no-store');
      const response = responses[Math.min(calls++, responses.length - 1)];
      // An unsuccessful reply has no metadata or timestamp to use for a receipt.
      return typeof response === 'number' ? { ok: false, status: response } : response;
    }, async ms => { waits.push(ms); });
    return { promise, waits, calls: () => calls };
  }
  const archive = path.join(dir, 'downloaded', 'batch.json');
  const rejectUnverified = () => assert.rejects(forward.seal(dir, dir, env, () => assert.fail('Clock queried before byte verification')), /artifact_bytes_unverified/);
  await rejectUnverified();
  fs.mkdirSync(path.dirname(archive));
  fs.writeFileSync(archive, json({ snapshots: [] }));
  await rejectUnverified();
  fs.copyFileSync(path.join(dir, 'batch.json'), archive);
  for (const status of [404, 503, 403]) {
    const unavailable = sealAfter(status);
    await assert.rejects(unavailable.promise, /artifact_unavailable/);
    assert.deepEqual(unavailable.waits, status === 403 ? [] : [2000, 4000]);
    assert.equal(unavailable.calls(), unavailable.waits.length + 1);
  }
  const mismatch = sealAfter(404, server(early, { ...metadata, id: 8 }), server(early));
  await assert.rejects(mismatch.promise, /artifact_identity/);
  assert.equal(mismatch.calls(), 2);
  const arrivalAfterDeadline = sealAfter(404, server('2030-01-01T03:05:59Z'));
  assert.deepEqual(await arrivalAfterDeadline.promise, { sealed: 0, late: 1 });
  assert.equal(arrivalAfterDeadline.calls(), 2);
  assert.equal(fs.existsSync(path.join(dir, 'data')), false);
  const delayed = sealAfter(404, 503, server(early));
  assert.deepEqual(await delayed.promise, { sealed: 1, late: 0 });
  assert.equal(delayed.calls(), 3);
  assert.deepEqual(delayed.waits, [2000, 4000]);
  const destination = path.join(dir, 'data/escape-third-rank-forward', snapshot.date);
  const [file] = fs.readdirSync(destination);
  const bytes = fs.readFileSync(path.join(destination, file));
  assert.equal(file, `${snapshot.raceKey}-${hash(bytes)}.json`);
  const receipt = JSON.parse(bytes);
  assert.equal(forward.validReceipt(receipt, spec), true);
  assert.equal(receipt.artifact.confirmedAt, '2030-01-01T03:01:09.000Z');
  assert.equal(receipt.archiveContentsVerified, true);
  assert.equal(forward.validReceipt({ ...receipt, archiveContentsVerified: false }, spec), false);

  const courses = [1, 2, 3, 4, 5, 6];
  const result = { date: snapshot.date, jcd: '01', raceNo: 1, source: 'boatrace-official', resultAvailable: true,
    winningMethod: '逃げ', trifecta: { combination: '1-2-3' }, starts: courses.map(boat => ({ boat, course: boat })),
    finishers: courses.map(boat => ({ boat, rank: boat })) };
  const resultPath = `data/results/${snapshot.date}.json`;
  assert.deepEqual(forward.reportInputs(dir), ['/' + snapshot.sourcePath, '/' + resultPath]);
  const original = path.join(dir, snapshot.sourcePath);
  fs.mkdirSync(path.dirname(original), { recursive: true });
  fs.writeFileSync(original, json(bundle));
  const pending = forward.report(dir);
  assert.equal(pending.validReceiptCount, 1);
  assert.equal(pending.methods[0].statusCounts.pending, 1);
  const results = path.join(dir, resultPath);
  fs.mkdirSync(path.dirname(results), { recursive: true });
  fs.writeFileSync(results, json({ races: [result] }));
  const compare = forward.report(dir);
  assert.equal(compare.methods[0].comparisons.escapeOnlyVsCurrent.gained, 1);
  assert.equal(compare.methods[0].targetReached, false);
  const savedReport = path.join(dir, 'data/stats/escape-third-rank-forward-report.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(savedReport, 'utf8')), compare);
  assert.equal(fs.readFileSync(original, 'utf8'), json(bundle));
  const tampered = structuredClone(receipt);
  tampered.snapshot.groups[0].escapeOnly = '1-2-6';
  assert.equal(forward.validReceipt(tampered, spec), false);
});
