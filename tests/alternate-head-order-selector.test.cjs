'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { select, compareOrder } = require('../scripts/alternate-head-order-selector.cjs');

function fixture() {
  const raceKey = '20261126-06-7', observedAt = '2026-11-26T03:40:00.000Z', deadlineAt = '2026-11-26T03:44:00.000Z';
  const input = { raceKey, date: '20261126', observedAt, deadlineAt,
    rows: [1, 2, 3, 4, 5, 6].map(boat => ({ boat, course: boat, st: .15, displayTime: 6.71, marker: '' })) };
  const prepared = { key: raceKey, sourceObservedAt: observedAt, deadlineAt,
    groups: { 2: { group: { choices: [{ tickets: [4, 2, 3] }] } } },
    boats: new Map(input.rows.map(row => [row.boat, { course: row.course, registerNo: `410${row.boat}`,
      exhibitionTime: 6.71, exhibitionST: .15, exhibitionStartMarker: '' }])) };
  const tickets = ['1-4-3', '1-3-4'];
  const evidence = { finalSelectedTickets: [tickets[0]],
    branches: tickets.map(ticket => ({ id: ticket, qualified: true, ticket })),
    observations: tickets.map(ticket => ({ ticket, stage: 'selection', valid: true, purchaseEligible: true, validPurchaseBranchIds: [ticket] })) };
  const note = { record: { exhibitionSnapshot: {
    entries: input.rows.map(row => ({ boat: row.boat, exhibition: { displayTime: row.displayTime } })),
    startExhibition: input.rows.map(row => ({ boat: row.boat, st: row.st })),
  }, practicalSelectionEvidence: { candidateValidationEvidence: evidence } } };
  const stats = (course, seconds, thirds) => ({ course, starts: 40, wins: 10, seconds, thirds, top3: 10 + seconds + thirds });
  const s3 = stats(3, 11, 3), s4 = stats(4, 4, 15);
  const history = { status: 'available', minimumSamples: 12, generatedAt: '2026-11-25T20:00:00.000Z', lastDate: '20261125' };
  const from = stats => [`410${stats.course}`, { registerNo: `410${stats.course}`, windows: {
    recent1Year: { byCourse: { [stats.course]: { ...stats } } }, previous2Years: { byCourse: { [stats.course]: { ...stats } } },
  } }];
  const profile = { schemaVersion: 1, source: 'boatrace-official', generatedAt: history.generatedAt, lastDate: history.lastDate,
    racers: Object.fromEntries([from(s3), from(s4)]) };
  const independent = { input, judgmentContext: { officialEntries: input.rows.map(row => ({ boat: row.boat, registerNo: `410${row.boat}` })) },
    flowStudy: { judgment: { decision: { status: 'reference', actor: 1, scenarioId: 'escape:1' } } },
    routeWaterStudy: { judgment: { status: 'selected', tickets } }, partnerStudy: { context: { history, rows:
      [s3, s4].map(stats => ({ boat: stats.course, course: stats.course, registerNo: `410${stats.course}`, recent: stats, previous: stats })),
    } } };
  return { note, evidence, prepared, independent, profile };
}

test('identical race facts, qualified reverse and two matched history windows yield only a same-head swap', () => {
  const data = fixture();
  const { decision, current, candidate, evidence } = select(data);
  assert.deepEqual({ decision, current, candidate }, { decision: 'supported-order-differs', current: '1-4-3', candidate: '1-3-4' });
  assert.equal(evidence.normalHead, 4);
  assert.equal(evidence.thirdInSaved.recent.seconds, 11);
  data.evidence.finalSelectedTickets = ['1-3-4'];
  const supported = select(data);
  assert.equal(supported.decision, 'saved-order-supported');
  assert.equal(supported.current, supported.candidate);
});

test('data or qualification disagreements cannot become an eligible order comparison', () => {
  const cases = [
    ['eligible-order-pair-unavailable', o => o.evidence.finalSelectedTickets.push('1-3-4')],
    ['eligible-order-pair-unavailable', o => { o.evidence.branches[1].ticket = '1-4-3'; }],
    ['eligible-order-pair-unavailable', o => { o.evidence.observations[1].stage = 'pool-audit'; }],
    ['eligible-order-pair-unavailable', o => { o.evidence.observations[1].valid = false; }],
    ['eligible-order-pair-unavailable', o => { o.independent.routeWaterStudy.judgment.tickets = ['1-4-3']; }],
    ['alternate-head-unavailable', o => { o.independent.flowStudy.judgment.decision.actor = 4; }],
    ['official-inputs-differ', o => { o.prepared.boats.get(2).exhibitionStartMarker = 'F'; }],
    ['official-inputs-differ', o => { o.independent.input.observedAt = '2026-11-26T03:40:01.000Z'; }],
    ['position-history-unavailable', o => { o.profile.lastDate = '20261126'; }],
    ['position-history-unavailable', o => { delete o.profile.racers[4103].windows.previous2Years.byCourse[3].thirds; }],
  ];
  for (const [reason, change] of cases) {
    const data = fixture();
    change(data);
    assert.deepEqual(select(data), { decision: reason });
  }
});

test('seasonal disagreement, crossed position advantages and exact ties stay unresolved', () => {
  const a = { starts: 40, wins: 10, seconds: 11, thirds: 3 };
  const b = { starts: 40, wins: 10, seconds: 4, thirds: 15 };
  const crossed = { starts: 40, wins: 10, seconds: 4, thirds: 1 };
  assert.equal(compareOrder({ recent: a, previous: b }, { recent: b, previous: a }), 'unresolved-order');
  assert.equal(compareOrder({ recent: a, previous: a }, { recent: a, previous: a }), 'unresolved-order');
  assert.equal(compareOrder({ recent: a, previous: a }, { recent: crossed, previous: crossed }), 'unresolved-order');
});
