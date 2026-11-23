'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const test = require('node:test');
const { buildBaselines } = require('../js/racer-role-strengths.cjs');
const { build, historyValid, outcome, prepare, rank, summarize } = require('./compare-racer-role-ranks.cjs');

const date = '20301006';
const capturedAt = '2030-10-06T01:00:00Z';
const deadlineAt = '2030-10-06T01:05:00Z';
const availableAt = '2030-10-05T12:00:00Z';
const resultUrl = `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${date}&jcd=14&rno=5`;
const range = [1, 2, 3, 4, 5, 6];

function fixture() {
  const selected = ['1-2-3'];
  const choices = [
    { ticket: '1-2-3' },
    { ticket: '1-2-4' },
    { ticket: '1-2-5' },
    { ticket: '1-2-6', source: 'another-canonical-source' },
    { ticket: '1-6-3' },
    { ticket: '1-4-3', qualified: false },
    { ticket: '1-5-3', scenarioId: 'canonical:4' },
  ];
  const branches = choices.map(({ ticket, source = 'base-formation:cover', qualified = true,
    scenarioId = 'canonical:1' }) => ({ id: ticket, ticket, kind: 'canonical-formation', source, scenarioId, qualified }));
  const observations = branches.map(branch => ({ ticket: branch.ticket, priorityScore: 73, purchaseEligible: true,
    validPurchaseBranchIds: [branch.id], coverage: branch.ticket.split('-').map((boat, index) => ({
      position: index + 1, boatNo: Number(boat), branchId: branch.id, role: ['head', 'hold', 'pickup'][index],
    })) }));
  const courseByBoat = [1, 2, 5, 3, 4, 6];
  const record = {
    date, jcd: '14', raceNo: 5, raceKey: `${date}-14-5`, selectedAt: capturedAt, deadlineAt,
    prediction: {
      practicalTickets: selected.map(ticket => ({ ticket })),
      preRaceConditions: { schemaVersion: 4, source: 'boatrace-official', sourceTiming: 'pre_deadline',
        officialResultUsed: false, sourceFetchedAt: '2030-10-06T00:59:30Z',
        boats: range.map(boatNo => ({ boatNo, course: courseByBoat[boatNo - 1], courseOfficial: true,
          registerNo: String(4100 + boatNo) })) },
      practicalSelection: { candidateValidationEvidence: { status: 'captured', resultUsedForGeneration: false,
        finalSelectedTickets: selected, branches, observations } },
    },
  };

  const racers = {};
  for (let id = 4101; id <= 4110; id++) {
    const byCourse = Object.fromEntries(range.map(course => [course, { course, starts: 50, seconds: 6,
      thirds: course === 3 ? 15 : course === 4 && id === 4105 ? 32 : 5 }]));
    racers[id] = { registerNo: String(id), windows: { recent1Year: { byCourse },
      previous2Years: { byCourse: structuredClone(byCourse) } } };
  }
  const profiles = { schemaVersion: 1, source: 'boatrace-official', firstDate: '20271006', lastDate: '20301004',
    generatedAt: '2030-10-05T11:00:00Z', analysisWindow: { latestDate: '20301004' }, raceCount: 1200, racers };
  return { record, profiles };
}

function officialResult(race, order = [1, 2, 5, 4, 3, 6]) {
  return {
    date, jcd: '14', raceNo: 5, raceKey: race.key, status: 'finished', resultAvailable: true,
    source: 'boatrace-official', checkedAt: '2030-10-06T01:22:00Z', resultUrl,
    starts: [...race.boats].map(([boat, row]) => ({ boat, course: row.course, falseStart: false, lateStart: false })),
    finishers: order.map((boat, index) => ({ boat, rank: index + 1, registerNo: race.boats.get(boat).registerNo })),
    trifecta: { combination: order.slice(0, 3).join('-'), payout: 1720 },
  };
}

function arms(ranking) {
  return [ranking.current.tickets, ranking.courseOnly.tickets, ranking.racer.tickets];
}

test('saved anchor admits only equally ranked, qualified alternatives in the same source and fixed positions', () => {
  const { record } = fixture();
  const race = prepare(record);
  const group = position => race.groups[position].group;
  assert.equal(group(2).fixed, '1-3');
  assert.equal(group(3).fixed, '1-2');
  assert.equal(group(3).scenario, 'canonical:1');
  assert.equal(group(3).source, 'base-formation:cover');
  assert.deepEqual(group(2).choices.map(row => row.ticket), ['1-2-3', '1-6-3']);
  assert.deepEqual(group(3).choices.map(row => row.ticket), ['1-2-3', '1-2-4', '1-2-5']);
  assert.equal(race.courses[5], 4);

  const evidence = record.prediction.practicalSelection.candidateValidationEvidence;
  evidence.observations.find(row => row.ticket === '1-2-4').priorityScore--;
  evidence.observations.find(row => row.ticket === '1-2-5').coverage[2].role = 'attack';
  assert.equal(prepare(record).groups[3].group, null);
  evidence.observations.find(row => row.ticket === '1-2-4').priorityScore += 2;
  assert.equal(prepare(record).groups[3].group, null, 'a higher unselected candidate cannot replace the saved anchor');
});

test('course frequency and racer evidence can each change the choice at a fixed one-ticket budget', () => {
  const { record, profiles } = fixture();
  const race = prepare(record);
  const group = race.groups[3].group;
  const histories = data => ({ data, baselines: buildBaselines(data.racers) });
  const actual = rank(group, 3, race.boats, histories(profiles));
  assert.equal(actual.status, 'ranked');
  assert.deepEqual(arms(actual), [['1-2-3'], ['1-2-4'], ['1-2-5']]);
  assert.deepEqual(actual.strengths.map(row => [row.ticket, row.course, row.supported]), [
    ['1-2-3', 5, false], ['1-2-4', 3, false], ['1-2-5', 4, true],
  ]);
  assert.deepEqual(arms(rank(race.groups[2].group, 2, race.boats, histories(profiles))),
    [['1-2-3'], ['1-2-3'], ['1-2-3']], 'third-place evidence cannot break a second-place tie');

  const exchanged = structuredClone(profiles);
  for (const window of ['recent1Year', 'previous2Years']) {
    const measured = exchanged.racers[4105].windows[window].byCourse[4];
    const peer = exchanged.racers[4110].windows[window].byCourse[4];
    [measured.thirds, peer.thirds] = [peer.thirds, measured.thirds];
  }
  const withoutRacerAdvantage = rank(group, 3, race.boats, histories(exchanged));
  assert.deepEqual(arms(withoutRacerAdvantage), [['1-2-3'], ['1-2-4'], ['1-2-4']]);
  assert.deepEqual(withoutRacerAdvantage.strengths.map(row => row.courseRate), actual.strengths.map(row => row.courseRate));

  delete exchanged.racers[4105].windows.previous2Years.byCourse[4];
  const insufficient = rank(group, 3, race.boats, histories(exchanged));
  assert.equal(insufficient.status, 'choice-history-unavailable');
  assert.deepEqual(arms(insufficient), [['1-2-3'], ['1-2-3'], ['1-2-3']]);
  assert.deepEqual(record, fixture().record);
});

test('only original predeadline records and history available by capture enter the ranking', () => {
  const { profiles } = fixture();
  assert.equal(historyValid(profiles, availableAt, date, capturedAt), true);
  assert.equal(historyValid(profiles, capturedAt, date, capturedAt), true);
  assert.equal(historyValid(profiles, '2030-10-06T01:00:00.001Z', date, capturedAt), false);
  assert.equal(historyValid({ ...profiles, generatedAt: '2030-10-05T12:00:00.001Z' }, availableAt, date, capturedAt), false);
  assert.equal(historyValid({ ...profiles, lastDate: date, analysisWindow: { latestDate: date } }, availableAt, date, capturedAt), false);
  assert.equal(historyValid({ ...profiles, analysisWindow: { latestDate: '20301003' } }, availableAt, date, capturedAt), false);
  assert.equal(historyValid({ ...profiles, firstDate: '20270229' }, availableAt, date, capturedAt), false);
  assert.throws(() => build(process.cwd(), '20300931', date), /Usage:/);

  for (const [reason, alter] of [
    ['captured-at-or-after-deadline', r => { r.selectedAt = r.deadlineAt; }],
    ['source-fetched-after-capture', r => { r.prediction.preRaceConditions.sourceFetchedAt = '2030-10-06T01:00:00.001Z'; }],
    ['official-result-used', r => { r.officialResultUsedForEvaluation = true; }],
    ['official-course-or-racer-unavailable', r => { r.prediction.preRaceConditions.boats[4].courseOfficial = false; }],
    ['official-course-or-racer-unavailable', r => { r.prediction.preRaceConditions.boats[4].registerNo = '4104'; }],
    ['selection-evidence-unavailable', r => { r.prediction.practicalSelection.candidateValidationEvidence.resultUsedForGeneration = true; }],
    ['selection-evidence-unavailable', r => { r.prediction.practicalTickets = '1-2-3'; }],
    ['selection-evidence-unavailable', r => { r.prediction.practicalSelection.candidateValidationEvidence.observations.push(null); }],
    ['selection-evidence-unavailable', r => { r.prediction.practicalSelection.candidateValidationEvidence.observations[0].coverage = {}; }],
  ]) {
    const { record } = fixture();
    alter(record);
    assert.equal(prepare(record).excluded, reason);
  }
});

test('official result settlement rejects wrong identity, time and inconsistent duplicates', () => {
  const race = prepare(fixture().record);
  const official = officialResult(race);
  const settled = { actual: '1-2-5', finish: [1, 2, 5, 4, 3, 6] };
  assert.deepEqual(outcome([official], race), settled);
  assert.deepEqual(outcome([official, { ...official, checkedAt: '2030-10-06T01:25:00Z' }], race), settled);
  assert.deepEqual(outcome([], race), { excluded: 'official-result-missing' });

  for (const [reason, alter] of [
    ['official-result-invalid', r => { r.resultUrl = resultUrl.replace('jcd=14', 'jcd=114'); }],
    ['official-result-invalid', r => { r.resultUrl = resultUrl.replace('rno=5', 'rno=6'); }],
    ['official-result-invalid', r => { r.date = '20301005'; }],
    ['official-result-invalid', r => { r.jcd = '13'; }],
    ['official-result-invalid', r => { r.checkedAt = '2030-10-06T01:04:59.999Z'; }],
    ['official-result-invalid', r => { r.finishers[2].registerNo = '4104'; }],
    ['official-result-invalid', r => { r.finishers[5].boat = 7; delete r.finishers[5].registerNo; }],
    ['official-result-invalid', r => { r.trifecta.combination = '1-2-4'; }],
    ['official-result-invalid', r => { r.finishers[2].rank = 2; }],
    ['official-result-invalid', r => { r.source = 'unofficial'; }],
    ['official-result-invalid', r => { r.starts = {}; }],
    ['course-changed', r => { [r.starts[2].course, r.starts[4].course] = [r.starts[4].course, r.starts[2].course]; }],
    ['refund-or-void', r => { r.starts[4].falseStart = true; }],
    ['refund-or-void', r => { r.void = true; }],
    ['official-result-pending', r => { r.resultAvailable = false; }],
  ]) {
    const altered = structuredClone(official);
    alter(altered);
    assert.deepEqual(outcome([altered], race), { excluded: reason });
  }
  const differentOfficialOrder = officialResult(race, [1, 2, 4, 5, 3, 6]);
  assert.deepEqual(outcome([official, differentOfficialOrder], race), { excluded: 'conflicting-official-results' });
  assert.deepEqual(outcome([differentOfficialOrder, official], race), { excluded: 'conflicting-official-results' });
  const differentFourth = officialResult(race, [1, 2, 5, 3, 4, 6]);
  assert.deepEqual(outcome([official, differentFourth], race), { excluded: 'conflicting-official-results' });
});

test('paired accounting records gains and losses and separates results outside the fixed positions', () => {
  const { record, profiles } = fixture();
  const race = prepare(record);
  const { eligibleGroups, group } = race.groups[3];
  const best = rank(group, 3, race.boats, { data: profiles, baselines: buildBaselines(profiles.racers) });
  const second = { ...best, racer: { tickets: ['1-2-3'] } };
  const otherPair = { ...best, fixed: '1-4', current: { tickets: ['1-4-2'] },
    courseOnly: { tickets: ['1-4-2'] }, racer: { tickets: ['1-4-5'] } };
  const rows = [
    { ...best, result: { actual: '1-2-5' } },
    { ...second, result: { actual: '1-2-4' } },
    { ...best, result: { actual: '1-4-5' }, fixedPairRanks: [best, otherPair] },
    { ...best, result: { excluded: 'refund-or-void' } },
  ].map((row, index) => ({ ...row, key: `${date}-14-${index + 1}`, position: 3, eligibleGroups }));
  const report = summarize(rows);
  assert.equal(report.tiedGroups, 4);
  assert.equal(report.comparableResults, 3);
  assert.equal(report.fixedPairMatched, 2);
  assert.deepEqual(report.excludedResults, { 'refund-or-void': 1 });
  assert.deepEqual(report.all.courseOnlyVsRacer, {
    evaluatedRaces: 3, pointBudgetsEqual: true, changedRanks: 4, changedComparableRanks: 3, baseline: { hits: 1, hitRate: 100 / 3 },
    candidate: { hits: 1, hitRate: 100 / 3 }, gainedHits: 1, lostHits: 1,
  });
  assert.equal(report.fixedPairMatchedOnly.courseOnlyVsRacer.evaluatedRaces, 2);
  assert.equal(report.fixedPairMatchedOnly.courseOnlyVsRacer.changedRanks, 2);
  assert.equal(report.fixedPairMatchedOnly.courseOnlyVsRacer.gainedHits, 1);
  assert.equal(report.fixedPairMatchedOnly.courseOnlyVsRacer.lostHits, 1);
  assert.equal(report.allSavedPairsConditional.matchedRaces, 1);
  assert.equal(report.allSavedPairsConditional.comparison.courseOnlyVsRacer.gainedHits, 1);
  const overBudget = { ...rows[0], racer: { tickets: ['1-2-4', '1-2-5'] }, result: { excluded: 'refund-or-void' } };
  assert.throws(() => summarize([overBudget]), /paired budget/);
});

test('build uses bytes committed before capture and joins official results afterwards', t => {
  const temp = fs.realpathSync(os.tmpdir());
  const directory = fs.mkdtempSync(path.join(temp, 'chappy-role-rank-test-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(directory)), temp);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const { record, profiles } = fixture();
  const git = (args, env = process.env) => execFileSync('git', args, { cwd: directory, env, encoding: 'utf8' }).trim();
  const file = (name, value) => {
    const target = path.join(directory, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(value) + '\n');
    return target;
  };
  const name = 'data/stats/racer-skill-patterns.json';
  const saveHistory = (value, time) => {
    const target = file(name, value);
    const env = { ...process.env, GIT_AUTHOR_DATE: time, GIT_COMMITTER_DATE: time };
    git(['add', '--', name]);
    git(['-c', 'user.name=Research Test', '-c', 'user.email=research-test@example.test', '-c', 'commit.gpgsign=false',
      'commit', '--quiet', '-m', 'Save profile fixture'], env);
    return { commit: git(['rev-parse', 'HEAD']), sha256: createHash('sha256').update(fs.readFileSync(target)).digest('hex') };
  };
  git(['init', '--quiet']);
  git(['config', '--local', 'core.autocrlf', 'false']);
  const early = saveHistory(profiles, availableAt);
  const future = structuredClone(profiles);
  future.generatedAt = '2030-10-06T01:06:00Z';
  for (const window of ['recent1Year', 'previous2Years']) future.racers[4105].windows[window].byCourse[4].thirds = 5;
  const late = saveHistory(future, '2030-10-06T01:07:00Z');

  const prediction = file(`data/predictions/${date}.json`, { date, predictions: [record], verificationPredictions: [] });
  const source = fs.readFileSync(prediction);
  const withoutResult = build(directory, date, date);
  assert.equal(withoutResult.revision, late.commit);
  assert.deepEqual(withoutResult.statisticsSources.map(({ commit, sha256 }) => ({ commit, sha256 })), [early]);
  const extract = ({ rows }) => rows.map(({ result, ...ranking }) => ranking);
  assert.deepEqual(withoutResult.rows.map(row => row.result), [
    { excluded: 'official-result-missing' }, { excluded: 'official-result-missing' },
  ]);

  file(`data/results/${date}.json`, { date, races: [officialResult(prepare(record))] });
  const settled = build(directory, date, date);
  assert.deepEqual(extract(settled), extract(withoutResult));
  assert.deepEqual(arms(settled.rows.find(row => row.position === 3)), [['1-2-3'], ['1-2-4'], ['1-2-5']]);
  assert.equal(settled.summaries[3].all.courseOnlyVsRacer.gainedHits, 1);
  assert.equal(settled.summaries[2].fixedPairMatched, 0);
  assert.deepEqual(fs.readFileSync(prediction), source);
});
