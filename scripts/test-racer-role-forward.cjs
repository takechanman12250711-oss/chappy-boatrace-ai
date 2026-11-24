'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const test = require('node:test');
const forward = require('./racer-role-forward.cjs');

const originalRoot = path.join(__dirname, '..');
const date = '20301006';
const registeredAt = '2030-10-06T00:59:00.000Z';
const selectedAt = '2030-10-06T01:00:00.000Z';
const deadlineAt = '2030-10-06T01:05:00.000Z';
const captureTime = '2030-10-06T01:01:00.000Z';
const profilePath = 'data/stats/racer-skill-patterns.json';
const configPath = 'config/racer-role-forward-v1.json';
const receiptDirectory = `data/racer-role-rank-forward/${date}`;
const reportPath = 'data/stats/racer-role-rank-forward-report.json';
const courseByBoat = [1, 2, 5, 3, 4, 6];
const boats = [1, 2, 3, 4, 5, 6];
const json = value => `${JSON.stringify(value)}\n`;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function profiles() {
  const racers = {};
  for (let registration = 4101; registration <= 4110; registration++) {
    const byCourse = Object.fromEntries(boats.map(course => [course, { course, starts: 50, seconds: 6,
      thirds: course === 3 ? 15 : course === 4 && registration === 4105 ? 32 : 5 }]));
    racers[registration] = { registerNo: String(registration), windows: { recent1Year: { byCourse },
      previous2Years: { byCourse: structuredClone(byCourse) } } };
  }
  return { schemaVersion: 1, source: 'boatrace-official', firstDate: '20271006', lastDate: '20301004',
    generatedAt: '2030-10-05T11:00:00Z', analysisWindow: { latestDate: '20301004' }, raceCount: 1200, racers };
}

function noteBundle(sourceCommit, raceNo = 5, selectionTime = selectedAt) {
  const raceKey = `${date}-14-${raceNo}`;
  const reviewEvidence = { version: 'race-review-evidence-v1', method: 'c'.repeat(64),
    predictionMode: 'server_pre_deadline', officialResultUsedForPrediction: false };
  const originals = ['1-2-3'];
  const pool = ['1-2-3', '1-2-4', '1-2-5', '1-6-3'];
  const branches = pool.map(ticket => ({ id: ticket, ticket, kind: 'canonical-formation', qualified: true,
    scenarioId: 'canonical:1', source: 'base-formation:cover' }));
  const observations = branches.map(branch => ({ ticket: branch.ticket, priorityScore: 73, purchaseEligible: true,
    validPurchaseBranchIds: [branch.id], coverage: branch.ticket.split('-').map((boat, index) => ({
      position: index + 1, boatNo: Number(boat), branchId: branch.id, role: ['head', 'hold', 'pickup'][index],
    })) }));
  const record = { date, jcd: '14', raceNo, raceKey, selectedAt: selectionTime, deadlineAt,
    publicationPolicy: 'all-races-v1', reviewEvidence,
    exhibitionSnapshot: { version: 'note-exhibition-v1', capturedAt: selectionTime,
      entries: boats.map(boat => ({ boat, exhibition: { displayTime: 6.7 } })),
      startExhibition: boats.map(boat => ({ boat, course: courseByBoat[boat - 1], st: 0.14,
        mappingSource: 'official-start-image' })) },
    practicalSelectionEvidence: { version: 'practical-selection-evidence-v1', status: 'captured', raceKey,
      selectedAt: selectionTime, deadlineAt, reviewEvidence, practicalTickets: originals,
      candidateDecisions: [], excludedCandidates: [], targetDecisions: [], productionChanged: false,
      resultUsedForGeneration: false, candidateValidationEvidence: { status: 'captured', resultUsedForGeneration: false,
        finalSelectedTickets: originals, branches, observations } },
    prediction: { practicalTickets: originals.map(ticket => ({ ticket, odds: 51 })), candidate24Tickets: pool,
      preRaceConditions: { schemaVersion: 4, source: 'boatrace-official', sourceTiming: 'pre_deadline',
        officialResultUsed: false, sourceFetchedAt: '2030-10-06T00:58:00.000Z',
        boats: boats.map(boatNo => ({ boatNo, course: courseByBoat[boatNo - 1], courseOfficial: true,
          courseMappingSource: 'official-start-image', registerNo: String(4100 + boatNo) })) } } };
  return { version: 'note-draft-bundle-v1', capturedAt: selectionTime, sourceCommit, record,
    baselinePracticalTickets: originals, generationAudit: { contentReady: true, raceKey, auditedAt: selectionTime } };
}

function workspace(t) {
  const temp = fs.realpathSync(os.tmpdir());
  const root = fs.mkdtempSync(path.join(temp, 'chappy-racer-forward-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(root)), temp);
    assert.ok(path.basename(root).startsWith('chappy-racer-forward-'));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const put = (relative, bytes) => {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
    return file;
  };
  const git = (args, env = process.env) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
  const commit = (message, time) => {
    git(['add', '-A']);
    git(['-c', 'user.name=Research Test', '-c', 'user.email=research-test@example.test', '-c', 'commit.gpgsign=false',
      'commit', '--quiet', '-m', message], { ...process.env, GIT_AUTHOR_DATE: time, GIT_COMMITTER_DATE: time });
    return git(['rev-parse', 'HEAD']);
  };
  git(['init', '--quiet']);
  git(['config', '--local', 'core.autocrlf', 'false']);
  const profileBytes = json(profiles());
  put(profilePath, profileBytes);
  const committedAt = '2030-10-05T12:00:00.000Z';
  const profileCommit = commit('Register the prior official profile fixture', committedAt);
  const blob = git(['rev-parse', `${profileCommit}:${profilePath}`]);
  const config = { version: 'racer-role-rank-forward-v1', registeredAt, targetRaces: 100,
    profile: { commit: profileCommit, blob, committedAt }, usableForPrediction: false,
    automaticApplication: false, adoptionGate: null };
  put(configPath, json(config));
  for (const relative of ['scripts/racer-role-forward.cjs', 'scripts/racer-role-forward-artifact.cjs',
    'scripts/racer-role-forward-report.cjs', 'scripts/compare-racer-role-ranks.cjs', 'scripts/analysis-input-contract.js',
    'scripts/research-escape-partners.cjs', 'scripts/build-race-review-progress.js', 'js/racer-role-strengths.cjs']) {
    put(relative, fs.readFileSync(path.join(originalRoot, relative)));
  }
  const driftingProfile = profiles();
  driftingProfile.racers['4105'].windows.recent1Year.byCourse[4].thirds = 5;
  put(profilePath, json(driftingProfile));
  const checkout = commit('Check out the research code and a different current profile', '2030-10-06T00:59:30Z');
  const env = { GITHUB_REPOSITORY: 'takechanman12250711-oss/chappy-boatrace-ai', GITHUB_REF: 'refs/heads/main',
    GITHUB_RUN_ID: '301', GITHUB_RUN_ATTEMPT: '2', GITHUB_SHA: profileCommit,
    RACER_ROLE_ARTIFACT_ID: '204', RACER_ROLE_ARTIFACT_DIGEST: `sha256:${'d'.repeat(64)}`,
    GH_TOKEN: 'fixture-token', GITHUB_OUTPUT: path.join(root, 'github-output') };
  const saveSource = (bundle, bytes = json(bundle)) => {
    const relative = `data/note-drafts/${date}/${bundle.record.raceKey}-${sha256(bytes)}.json`;
    put(relative, bytes);
    return relative;
  };
  return { root, env, checkout, profileBytes, put, git, saveSource, spec: forward.protocol(root) };
}

function official(snapshot, order = [1, 2, 5, 4, 3, 6]) {
  const raceNo = Number(snapshot.raceKey.split('-')[2]);
  return { date, jcd: '14', raceNo, source: 'boatrace-official', resultAvailable: true, status: 'finished',
    checkedAt: '2030-10-06T01:20:00.000Z',
    resultUrl: `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${date}&jcd=14&rno=${raceNo}`,
    starts: boats.map(boat => ({ boat, course: snapshot.courses[boat] })),
    finishers: order.map((boat, index) => ({ boat, rank: index + 1, registerNo: snapshot.racers[boat] })),
    trifecta: { combination: order.slice(0, 3).join('-') } };
}

test('captures an immutable eligible note and accepts only the same checkout, exact artifact bytes and predeadline remote time', async t => {
  const ws = workspace(t);
  const { root, env, checkout, profileBytes, put, git, saveSource, spec } = ws;
  const valid = noteBundle(env.GITHUB_SHA);
  const original = saveSource(valid);
  saveSource(noteBundle(env.GITHUB_SHA, 5, '2030-10-06T00:59:50.000Z'));
  saveSource(noteBundle(env.GITHUB_SHA, 6, '2030-10-06T00:58:59.999Z'));
  const wrongCourseEvidence = noteBundle(env.GITHUB_SHA, 7);
  wrongCourseEvidence.record.prediction.preRaceConditions.boats[4].courseMappingSource = 'assumed-frame';
  saveSource(wrongCourseEvidence);
  const malformed = noteBundle(env.GITHUB_SHA, 8);
  saveSource(malformed, '{ invalid JSON');
  const conflictingCourse = noteBundle(env.GITHUB_SHA, 9);
  const starts = conflictingCourse.record.exhibitionSnapshot.startExhibition;
  [starts[3].course, starts[4].course] = [starts[4].course, starts[3].course];
  saveSource(conflictingCourse);
  assert.deepEqual(forward.reportInputs(root), []);

  const out = path.join(root, 'capture');
  const atCapture = () => Date.parse(captureTime);
  assert.throws(() => forward.capture(root, out, { ...env, GITHUB_REF: 'refs/pull/99/merge' }, atCapture), /workflow_context/);
  const captured = forward.capture(root, out, env, atCapture);
  assert.equal(captured.examined, 6);
  assert.equal(captured.captured, 1);
  assert.equal(captured.skipped['clock-or-identity'], 1);
  assert.equal(captured.skipped['official-course-unavailable'], 1);
  assert.equal(captured.skipped['official-course-conflict'], 1);
  assert.equal(Object.values(captured.skipped).reduce((total, count) => total + count, 0), 4);
  assert.equal(fs.readFileSync(env.GITHUB_OUTPUT, 'utf8'), 'count=1\n');
  const batchPath = path.join(out, 'batch.json');
  const batchBytes = fs.readFileSync(batchPath);
  const batch = JSON.parse(batchBytes);
  const [snapshot] = batch.snapshots;
  assert.equal(snapshot.selectedAt, selectedAt);
  assert.equal(snapshot.capturedAt, captureTime);
  assert.equal(snapshot.sourcePath, original);
  assert.equal(snapshot.sourceSha256, sha256(json(valid)));
  assert.equal(snapshot.noteSourceCommit, env.GITHUB_SHA);
  assert.equal(snapshot.workflowHead, env.GITHUB_SHA);
  assert.equal(snapshot.codeCommit, checkout);
  assert.notEqual(snapshot.codeCommit, snapshot.noteSourceCommit);
  assert.equal(snapshot.profile.commit, spec.value.profile.commit);
  assert.equal(snapshot.profile.sha256, sha256(profileBytes));
  assert.equal(snapshot.courses[5], 4);
  assert.deepEqual(snapshot.positions[3].fixedPairRanks[0].current.tickets, ['1-2-3']);
  assert.deepEqual(snapshot.positions[3].fixedPairRanks[0].courseOnly.tickets, ['1-2-4']);
  assert.deepEqual(snapshot.positions[3].fixedPairRanks[0].racer.tickets, ['1-2-5']);
  assert.equal(json(snapshot).includes('odds'), false);

  const fetchMetadata = time => async url => {
    assert.equal(url, `https://api.github.com/repos/${env.GITHUB_REPOSITORY}/actions/artifacts/204`);
    return Response.json({ id: 204, digest: env.RACER_ROLE_ARTIFACT_DIGEST, name: 'racer-role-rank-forward-301-2',
      url, expired: false, created_at: '2030-10-06T01:01:02Z', workflow_run: { id: 301, head_sha: env.GITHUB_SHA } },
    { headers: { date: new Date(time).toUTCString() } });
  };
  const cannotRead = async () => assert.fail('GitHub metadata queried before matching downloaded bytes');
  const downloadedPath = 'capture/downloaded/batch.json';
  await assert.rejects(forward.seal(root, out, env, cannotRead), /artifact_bytes_unverified/);
  put(downloadedPath, json({ snapshots: [] }));
  await assert.rejects(forward.seal(root, out, env, cannotRead), /artifact_bytes_unverified/);
  put(downloadedPath, batchBytes);

  git(['checkout', '--quiet', '--detach', spec.value.profile.commit]);
  // Keep the code and registration files available while changing the worktree's actual commit.
  git(['checkout', checkout, '--', configPath, 'scripts', 'js']);
  await assert.rejects(forward.seal(root, out, env, fetchMetadata('2030-10-06T01:01:04Z')), /checkout|batch_invalid/);
  git(['checkout', '--quiet', '--detach', checkout]);

  const duplicate = json({ ...batch, snapshots: [snapshot, snapshot] });
  fs.writeFileSync(batchPath, duplicate);
  put(downloadedPath, duplicate);
  await assert.rejects(forward.seal(root, out, env, fetchMetadata('2030-10-06T01:01:04Z')), /batch_duplicate/);
  fs.writeFileSync(batchPath, batchBytes);
  put(downloadedPath, batchBytes);
  assert.deepEqual(await forward.seal(root, out, env, fetchMetadata('2030-10-06T01:04:59Z')), { sealed: 0, late: 1 });
  assert.equal(fs.existsSync(path.join(root, receiptDirectory)), false);
  assert.deepEqual(await forward.seal(root, out, env, fetchMetadata('2030-10-06T01:01:04Z')), { sealed: 1, late: 0 });

  const [filename] = fs.readdirSync(path.join(root, receiptDirectory));
  const receiptBytes = fs.readFileSync(path.join(root, receiptDirectory, filename));
  const receipt = JSON.parse(receiptBytes);
  assert.equal(filename, `${snapshot.raceKey}-${sha256(receiptBytes)}.json`);
  assert.equal(receipt.batchHash, sha256(batchBytes));
  assert.equal(receipt.artifact.confirmedAt, '2030-10-06T01:01:05.000Z');
  assert.equal(forward.validReceipt(receipt, spec), true);
  assert.equal(forward.validReceipt({ ...receipt, archiveContentsVerified: false }, spec), false);
  const secondCapture = forward.capture(root, path.join(root, 'again'), env, atCapture,
    () => assert.fail('An already sealed race should not need the profile'));
  assert.equal(secondCapture.captured, 0);
  assert.equal(secondCapture.skipped['already-sealed'], 2);

  const resultPath = `data/results/${date}.json`;
  assert.deepEqual(forward.reportInputs(root), [`/${original}`, `/${resultPath}`]);
  const pending = forward.report(root, env);
  assert.equal(pending.receiptCount, 1);
  assert.equal(pending.validReceiptCount, 1);
  assert.equal(pending.methods[0].pendingRaces, 1);
  put(resultPath, json({ date, races: [official(snapshot)] }));
  const settled = forward.report(root, env);
  assert.equal(settled.methods[0].summaries[3].all.courseOnlyVsRacer.gainedHits, 1);
  assert.equal(settled.methods[0].summaries[3].all.courseOnlyVsRacer.pointBudgetsEqual, true);
  assert.deepEqual(settled.methods[0].rows[0].positions, snapshot.positions);
  assert.equal(settled.usableForPrediction, false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, reportPath))), settled);
  assert.equal(fs.readFileSync(path.join(root, original), 'utf8'), json(valid));

  const changedOriginal = structuredClone(valid);
  changedOriginal.record.prediction.practicalTickets[0].odds = 52;
  put(original, json(changedOriginal));
  const rejected = forward.report(root, env);
  assert.equal(rejected.receiptCount, 1);
  assert.equal(rejected.validReceiptCount, 0);
  assert.equal(rejected.rejected['source-replay-mismatch'], 1);
  assert.deepEqual(rejected.methods, []);
});

test('a missing or inconsistent registered profile produces no candidate and historical source proof is checked', t => {
  const { root, env, saveSource, spec } = workspace(t);
  const bundle = noteBundle(env.GITHUB_SHA);
  saveSource(bundle);
  const altered = replacement => ({ ...spec, value: { ...spec.value,
    profile: { ...spec.value.profile, ...replacement } } });
  assert.throws(() => forward.loadHistory(root, altered({ blob: 'f'.repeat(40) }), env), /profile_identity/);
  assert.throws(() => forward.loadHistory(root, altered({ committedAt: '2030-10-05T12:00:01.000Z' }), env), /profile_identity/);
  assert.equal(forward.prepareBundle(bundle, spec, Date.parse(deadlineAt)).excluded, 'clock-or-identity');
  const lateAudit = structuredClone(bundle);
  lateAudit.generationAudit.auditedAt = '2030-10-06T01:01:00.001Z';
  assert.equal(forward.prepareBundle(lateAudit, spec, Date.parse(captureTime)).excluded, 'clock-or-identity');

  const missing = path.join(root, 'missing');
  const result = forward.capture(root, missing, env, () => Date.parse(captureTime), () => null);
  assert.equal(result.captured, 0);
  assert.equal(result.skipped['history-or-deadline-unavailable'], 1);
  assert.equal(fs.existsSync(path.join(missing, 'batch.json')), false);
  assert.equal(fs.readFileSync(env.GITHUB_OUTPUT, 'utf8'), 'count=0\n');
});
