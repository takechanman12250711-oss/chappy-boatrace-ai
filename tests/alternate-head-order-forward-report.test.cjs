'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { buildReport } = require('../scripts/alternate-head-order-forward-report.cjs');

const protocol = { window: { startAt: '2030-10-06T01:00:00Z', endAt: '2030-10-07T01:00:00Z' } };
const day = '20301006';
const method = `method:${'a'.repeat(64)}`;
const nextMethod = `method:${'b'.repeat(64)}`;
const courses = { 1: 1, 2: 3, 3: 2, 4: 4, 5: 5, 6: 6 };
const racers = { 1: '4101', 2: '4102', 3: '4103', 4: '4104', 5: '4105', 6: '4106' };

function receipt(number, { current = '1-2-3', candidate = '1-3-2', model = method,
  confirmedAt = '2030-10-06T01:03:00Z', deadlineAt = '2030-10-06T01:08:00Z', hash = String(number) } = {}) {
  return { snapshotHash: hash.repeat(64).slice(0, 64), artifact: { confirmedAt }, snapshot: {
    raceKey: `${day}-14-${number}`, date: day, method: model, deadlineAt, courses: { ...courses }, racers: { ...racers },
    arms: { current: { tickets: [current] }, candidate: { tickets: [candidate] } },
    decision: { code: current === candidate ? 'unchanged' : 'position-order-changed' },
  } };
}

function official(receipt, order = [1, 3, 2, 4, 5, 6]) {
  const raceNo = Number(receipt.snapshot.raceKey.split('-')[2]);
  return { date: day, jcd: '14', raceNo, resultAvailable: true, status: 'finished', source: 'boatrace-official',
    checkedAt: '2030-10-06T01:30:00Z',
    resultUrl: `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${day}&jcd=14&rno=${raceNo}`,
    starts: Object.entries(courses).map(([boat, course]) => ({ boat: Number(boat), course })),
    finishers: order.map((boat, index) => ({ boat, rank: index + 1, registerNo: racers[boat] })),
    trifecta: { combination: order.slice(0, 3).join('-') } };
}

function report(receipts, results, now = protocol.window.endAt) {
  const officialResults = new Map(results.map(([saved, rows]) => [saved.snapshot.raceKey, rows]));
  return buildReport({ receipts, officialResults, protocol, now });
}

test('never accesses outcomes before the end or when no races were sealed', () => {
  const saved = receipt(1);
  const noResults = (now, receipts) => buildReport({ protocol, now, receipts,
    get officialResults() { throw new Error('official results requested'); } });
  const before = noResults('2030-10-06T00:59:59Z', [saved]);
  assert.equal(before.status, 'not-started');
  assert.equal(before.unavailableAtReportReceipts, 1);
  const progress = noResults('2030-10-07T00:59:59Z', [saved]);
  assert.equal(progress.status, 'progress-only');
  assert.equal(progress.resultsJoined, false);
  assert.equal(progress.sealedRaces, 1);
  assert.equal(progress.changedRaces, 1);
  assert.deepEqual(progress.methods[0].changedExamples.map(({ current, candidate }) => [current, candidate]), [['1-2-3', '1-3-2']]);
  assert.equal(progress.methods[0].all, undefined);
  assert.equal(progress.methods[0].changedExamples[0].actual, undefined);
  assert.equal(noResults(protocol.window.endAt, []).status, 'no-sealed-races');
  assert.equal(report([saved], [], protocol.window.endAt).resultsJoined, true);
});

test('fixes the earliest allowance per race, breaking time ties by snapshot hash, even across methods', () => {
  const first = receipt(1, { candidate: '1-2-3', hash: 'b' });
  const tied = receipt(1, { model: nextMethod, hash: 'c', confirmedAt: '2030-10-06T10:03:00+09:00' });
  const later = receipt(1, { hash: 'a', confirmedAt: '2030-10-06T01:04:00Z' });
  const other = receipt(2, { model: nextMethod });
  const late = receipt(3, { confirmedAt: '2030-10-06T01:08:00Z' });
  const edge = receipt(4, { confirmedAt: protocol.window.endAt, deadlineAt: '2030-10-07T01:05:00Z' });
  const old = receipt(5, { confirmedAt: '2030-10-06T00:50:00Z' });
  const receipts = [tied, later, edge, first, other, late, old];
  const input = structuredClone(receipts);
  const output = report(receipts, []);
  assert.deepEqual(report([...receipts].reverse(), []), output);
  assert.deepEqual(receipts, input);
  assert.equal(output.sealedRaces, 2);
  assert.equal(output.duplicateReceipts, 2);
  assert.equal(output.outsideWindowReceipts, 2);
  assert.equal(output.lateReceipts, 1);
  assert.equal(output.methods[0].rows[0].snapshotHash, first.snapshotHash);
  assert.equal(output.methods[0].changedRaces, 0);
  assert.equal(output.methods[1].rows[0].raceKey, other.snapshot.raceKey);
  assert.equal(output.methods[1].changedRaces, 1);
});

test('keeps pending, exclusions, gained and lost hits distinct for all and changed races', () => {
  const receipts = Array.from({ length: 9 }, (_, index) => receipt(index + 1,
    { candidate: index === 3 ? '1-2-3' : '1-3-2' }));
  const [gain, loss, gainAgain, same, waiting, missing, changedCourse, refund, conflicting] = receipts;
  const drift = official(changedCourse);
  [drift.starts[1].course, drift.starts[2].course] = [drift.starts[2].course, drift.starts[1].course];
  const values = [
    [gain, [official(gain)]], [loss, [official(loss, [1, 2, 3, 4, 5, 6])]], [gainAgain, [official(gainAgain)]],
    [same, [official(same, [1, 2, 3, 4, 5, 6])]], [waiting, [{ ...official(waiting), resultAvailable: false }]],
    [changedCourse, [drift]], [refund, [{ ...official(refund), refund: true }]],
    [conflicting, [official(conflicting), official(conflicting, [1, 2, 3, 4, 5, 6])]],
  ];
  const summary = report(receipts, values).methods[0];
  assert.deepEqual(summary.statuses, { comparable: 4, 'official-result-pending': 1, 'official-result-missing': 1,
    'course-changed': 1, 'refund-or-void': 1, 'conflicting-official-results': 1 });
  assert.deepEqual(summary.all.pendingRaceKeys, [waiting.snapshot.raceKey, missing.snapshot.raceKey]);
  assert.equal(summary.all.resultExcludedRaces, 3);
  assert.equal(summary.all.replayedRaces, 9);
  assert.equal(summary.changed.replayedRaces, 8);
  assert.equal(summary.all.pointBudgetsEqual, true);
  assert.equal(summary.changed.pointBudgetsEqual, true);
  assert.equal(summary.all.evaluatedRaces, 4);
  assert.equal(summary.changed.evaluatedRaces, 3);
  assert.equal(summary.all.gainedHits, 2);
  assert.equal(summary.all.lostHits, 1);
  assert.equal(summary.all.netHits, 1);
  assert.deepEqual(summary.changedExamples[0].actual, '1-3-2');
});

test('rejects an entire comparison when either arm has a point count other than one', () => {
  const invalid = receipt(1);
  invalid.snapshot.arms.candidate.tickets.push('1-3-4');
  assert.throws(() => report([invalid], []), /requires one ticket per arm/);
});
