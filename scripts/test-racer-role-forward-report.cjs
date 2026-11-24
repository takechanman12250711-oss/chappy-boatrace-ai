'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { build } = require('./racer-role-forward-report.cjs');

const date = '20301006';
const method = `method:${'a'.repeat(64)}`;
const nextMethod = `method:${'b'.repeat(64)}`;
const courses = { 1: 1, 2: 2, 3: 5, 4: 3, 5: 4, 6: 6 };
const racers = { 1: '4101', 2: '4102', 3: '4103', 4: '4104', 5: '4105', 6: '4106' };
const primaryThird = { fixed: '1-2', source: 'base-formation:cover', scenario: 'canonical:1', priority: 73,
  current: { tickets: ['1-2-3'] }, courseOnly: { tickets: ['1-2-4'] }, racer: { tickets: ['1-2-5'] },
  status: 'ranked', alternatives: ['1-2-3', '1-2-4', '1-2-5'], strengths: [{ supported: true }] };
const otherThird = { ...primaryThird, fixed: '1-4', current: { tickets: ['1-4-2'] },
  courseOnly: { tickets: ['1-4-2'] }, racer: { tickets: ['1-4-5'] }, alternatives: ['1-4-2', '1-4-5'] };
const primarySecond = { ...primaryThird, fixed: '1-5', current: { tickets: ['1-3-5'] },
  courseOnly: { tickets: ['1-4-5'] }, racer: { tickets: ['1-4-5'] }, alternatives: ['1-3-5', '1-4-5'] };
const positions = { 2: { eligibleGroups: 1, fixedPairRanks: [primarySecond] },
  3: { eligibleGroups: 2, fixedPairRanks: [primaryThird, otherThird] } };

function receipt(raceNo, { methodHash = method, hash = String(raceNo), confirmedAt = '2030-10-06T01:01:00Z',
  capturedPositions = positions } = {}) {
  return { snapshotHash: hash.repeat(64).slice(0, 64), artifact: { confirmedAt },
    snapshot: { raceKey: `${date}-14-${raceNo}`, date, method: methodHash, selectedAt: '2030-10-06T01:00:00Z',
      deadlineAt: '2030-10-06T01:05:00Z', courses: { ...courses }, racers: { ...racers },
      positions: structuredClone(capturedPositions) } };
}

function official(source, order = [1, 2, 5, 4, 3, 6]) {
  const { raceKey } = source.snapshot;
  const raceNo = Number(raceKey.split('-')[2]);
  return { date, jcd: '14', raceNo, resultAvailable: true, status: 'finished', source: 'boatrace-official',
    checkedAt: '2030-10-06T01:22:00Z',
    resultUrl: `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${date}&jcd=14&rno=${raceNo}`,
    starts: Object.entries(courses).map(([boat, course]) => ({ boat: Number(boat), course })),
    finishers: order.map((boat, index) => ({ boat, rank: index + 1, registerNo: racers[boat] })),
    trifecta: { combination: order.slice(0, 3).join('-') } };
}

function report(receipts, results = [], targetRaces = 100) {
  const officialResults = new Map(results.map(([saved, rows]) => [saved.snapshot.raceKey, rows]));
  return build({ receipts, officialResults, targetRaces });
}

test('primary uses the first sealed group and counts a result-matched alternate pair only in the conditional diagnostic', () => {
  const saved = receipt(5);
  const original = structuredClone(saved);
  const result = report([saved], [[saved, [official(saved, [1, 4, 5, 2, 3, 6])]]]);
  const cohort = result.methods[0];
  assert.equal(cohort.status, 'comparable-results-available');
  assert.deepEqual(cohort.opportunityCoverage, { screenedRaces: 1, racesWithTiedGroup: 1,
    racesWithoutTiedGroup: 0, racesWithSecondPlaceGroup: 1, racesWithThirdPlaceGroup: 1 });
  assert.deepEqual(cohort.rows[0].tiedPositions, [2, 3]);
  assert.deepEqual(cohort.rows[0].positions[3].fixedPairRanks.map(row => row.fixed), ['1-2', '1-4']);

  const third = cohort.summaries[3];
  assert.equal(third.tiedGroups, 2);
  assert.equal(third.fixedPairMatched, 0);
  assert.equal(third.all.courseOnlyVsRacer.evaluatedRaces, 1);
  assert.equal(third.all.courseOnlyVsRacer.pointBudgetsEqual, true);
  assert.equal(third.all.courseOnlyVsRacer.changedComparableRanks, 1);
  assert.equal(third.all.courseOnlyVsRacer.candidate.hits, 0);
  assert.equal(third.fixedPairMatchedOnly.courseOnlyVsRacer.evaluatedRaces, 0);
  assert.equal(third.allSavedPairsConditional.matchedRaces, 1);
  assert.equal(third.allSavedPairsConditional.comparison.courseOnlyVsRacer.gainedHits, 1);
  assert.equal(cohort.summaries[2].all.currentVsRacer.gainedHits, 1);
  assert.equal(result.resultUsedForRanking, false);
  assert.equal(result.automaticApplication, false);
  assert.equal(result.usableForPrediction, false);
  assert.equal(result.decisionGate.status, 'INSUFFICIENT_EVIDENCE');
  assert.deepEqual(saved, original);
});

test('first confirmation wins per race and method and the cap includes receipts without tied groups', () => {
  const first = receipt(5, { hash: 'b', capturedPositions: {} });
  const sameTime = receipt(5, { hash: 'c' });
  const later = receipt(5, { hash: '1', confirmedAt: '2030-10-06T01:02:00Z' });
  const secondRace = receipt(6, { confirmedAt: '2030-10-06T10:01:30+09:00' });
  const otherMethod = receipt(5, { methodHash: nextMethod, hash: 'a' });
  const receipts = [later, secondRace, otherMethod, sameTime, first];
  const results = [[first, [official(first)]], [secondRace, [official(secondRace)]]];
  const output = report(receipts, results, 1);
  assert.equal(JSON.stringify(output), JSON.stringify(report([...receipts].reverse(), [...results].reverse(), 1)));
  assert.equal(output.receiptCount, 5);
  const [a, b] = output.methods;
  assert.equal(a.method, method);
  assert.equal(a.status, 'no-tied-groups');
  assert.equal(a.confirmedDistinctRaces, 2);
  assert.equal(a.duplicateReceipts, 2);
  assert.equal(a.outsideFixedCohort, 1);
  assert.equal(a.fixedCohortRaces, 1);
  assert.equal(a.targetReached, true);
  assert.equal(a.rows[0].snapshotHash, first.snapshotHash);
  assert.equal(a.rows[0].status, 'no-tied-groups');
  assert.equal(a.opportunityCoverage.racesWithoutTiedGroup, 1);
  assert.equal(a.summaries[3].all.courseOnlyVsRacer.evaluatedRaces, 0);
  assert.equal(b.method, nextMethod);
  assert.equal(b.confirmedDistinctRaces, 1);
  assert.equal(b.duplicateReceipts, 0);
  assert.equal(b.summaries[3].all.courseOnlyVsRacer.gainedHits, 1);
});

test('pending checks, official exclusions and comparable results account for each sealed race once', () => {
  const saved = [1, 2, 3, 4, 5, 6].map(raceNo => receipt(raceNo));
  const [unavailable, missing, conflict, changed, refund, settled] = saved;
  const wrongCourse = official(changed);
  [wrongCourse.starts[2].course, wrongCourse.starts[3].course] = [wrongCourse.starts[3].course, wrongCourse.starts[2].course];
  const cohort = report(saved, [
    [unavailable, [{ ...official(unavailable), resultAvailable: false, status: 'not_finished' }]],
    [conflict, [official(conflict), official(conflict, [1, 2, 5, 6, 3, 4])]],
    [changed, [wrongCourse]], [refund, [{ ...official(refund), void: true, status: 'void' }]],
    [settled, [official(settled)]],
  ]).methods[0];
  assert.equal(cohort.pendingRaces, 2);
  assert.equal(cohort.excludedRaces, 3);
  assert.equal(cohort.comparableResults, 1);
  assert.equal(cohort.comparableRacesWithTiedGroup, 1);
  assert.equal(cohort.pendingRaces + cohort.excludedRaces + cohort.comparableResults, cohort.fixedCohortRaces);
  assert.deepEqual(cohort.resultStatusCounts, { 'official-result-pending': 1, 'official-result-missing': 1,
    'conflicting-official-results': 1, 'course-changed': 1, 'refund-or-void': 1, comparable: 1 });
  assert.equal(cohort.rows.find(row => row.raceKey === missing.snapshot.raceKey).status, 'official-result-missing');
  assert.equal(cohort.summaries[2].comparableResults, 1);
  assert.equal(cohort.summaries[3].comparableResults, 1);
});

test('missing results and receipts expose their status without changing any rank', () => {
  const empty = report([]);
  assert.equal(empty.status, 'no-receipts');
  assert.deepEqual(empty.methods, []);
  assert.throws(() => report([], [], 0), /Invalid racer-role forward report inputs/);
  const saved = receipt(5);
  const waiting = report([saved]).methods[0];
  const settled = report([saved], [[saved, [official(saved)]]]).methods[0];
  assert.equal(waiting.status, 'awaiting-comparable-results');
  assert.equal(waiting.pendingRaces, 1);
  assert.equal(waiting.targetReached, false);
  assert.deepEqual(waiting.rows[0].positions, settled.rows[0].positions);
  assert.deepEqual(waiting.opportunityCoverage, settled.opportunityCoverage);
});
