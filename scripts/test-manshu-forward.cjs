'use strict';
const assert = require('node:assert/strict');
const { summarize } = require('./manshu-forward-summary.cjs');

// Run in the actual sparse checkout so missing renderer dependencies fail CI.
assert.equal(require('./note-reader-presentation.cjs').PRESENTATION_VERSION, 'readable-v10');
assert.equal(require('./note-compact-presentation.cjs').PRESENTATION_VERSION, 'readable-v11');
assert.equal(typeof require('../js/practical-selection').purchaseDecision, 'function');

const main = { label: '🎯 本命', tickets: ['1-2-3'] };
const high = { label: '💥 万舟狙い', tickets: ['6-5-4', '1-2-3'] };
const hole = { label: '穴候補（配当未確認）', tickets: ['6-5-4'] };
const result = { actual: '6-5-4', payout: 11000 };
const old = { secs: [main, high], result };
const recent = { secs: [main, hole], result };
const report = summarize([old, recent, { ...old, result: null },
  { ...old, result: { ...result, excluded: true } }]);
assert.equal(report.A_asPublished.races, 2);
assert.equal(report.A_asPublished.tickets, 4);
assert.equal(report.A_asPublished.returned, 22000);
assert.equal(report.pairedAsPublished.races, 1);
assert.equal(report.pairedAsPublished.tickets, 2);
assert.equal(report.B_withoutManshu.races, 1);
assert.equal(report.B_withoutManshu.hits, 0);
assert.equal(report.manshuOnly.hits, 1);
assert.equal(summarize([recent]).pairedAsPublished.roi, null);
assert.equal(summarize([{ secs: [high], result }]).pairedAsPublished.races, 0);
console.log('Manshu weekly renderer and comparison checks passed');
