"use strict";

const assert = require("node:assert/strict");
const {
  settlePurchase,
  settlePurchases,
  summarizeSettlements
} = require("../js/purchase-settlement-core");

const purchase = {
  raceKey: "20260731-07-5",
  ticket: "1-2-4",
  amount: 500
};
const result = {
  resultAvailable: true,
  winningMethod: "逃げ",
  trifecta: {
    combination: "1-2-4",
    payout: 1230,
    popularity: 4
  }
};

const hit = settlePurchase(purchase, result);
assert.equal(hit.settlementStatus, "settled");
assert.equal(hit.hit, true);
assert.equal(hit.payout, 6150);
assert.equal(hit.profit, 5650);
assert.equal(hit.returnRate, 1230);

const miss = settlePurchase({ ...purchase, ticket: "1-3-4" }, result);
assert.equal(miss.hit, false);
assert.equal(miss.payout, 0);
assert.equal(miss.profit, -500);

const pending = settlePurchase(purchase, { resultAvailable: false });
assert.equal(pending.settlementStatus, "pending");
assert.equal(pending.hit, null);

const settled = settlePurchases(
  [purchase, { ...purchase, ticket: "1-3-4", purchaseKey: "two" }],
  { "20260731-07-5": result }
);
const summary = summarizeSettlements(settled);
assert.equal(summary.settledTickets, 2);
assert.equal(summary.hits, 1);
assert.equal(summary.stake, 1000);
assert.equal(summary.payout, 6150);
assert.equal(summary.profit, 5150);
assert.equal(summary.returnRate, 615);

// A known combination does not make an absent or unreadable payout settleable.
const incompletePayouts = [
  { label: "null", value: null },
  { label: "undefined", value: undefined },
  { label: "absent", absent: true },
  { label: "empty", value: "" },
  { label: "whitespace", value: " \t " },
  { label: "NaN", value: NaN },
  { label: "positive infinity", value: Infinity },
  { label: "negative infinity", value: -Infinity },
  { label: "nonnumeric", value: "unavailable" }
];
for (const test of incompletePayouts) {
  const trifecta = { ...result.trifecta };
  if (test.absent) delete trifecta.payout;
  else trifecta.payout = test.value;
  Object.freeze(trifecta);
  const input = Object.freeze({ ...result, trifecta });
  const actual = settlePurchase(Object.freeze({ ...purchase }), input);
  assert.deepEqual(actual, {
    ...purchase,
    settlementStatus: "pending",
    hit: null,
    payout: 0,
    profit: null,
    returnRate: null
  }, `${test.label} payout must keep the existing pending shape`);
  assert.deepEqual(summarizeSettlements([actual]), {
    settledTickets: 0,
    pendingTickets: 1,
    hits: 0,
    stake: 0,
    payout: 0,
    profit: 0,
    returnRate: 0
  }, `${test.label} payout must not enter settled totals`);
  assert.deepEqual(settlePurchases([purchase], { [purchase.raceKey]: input }), [actual]);
  assert.equal(Object.hasOwn(trifecta, "payout"), !test.absent);
  if (!test.absent) assert.ok(Object.is(trifecta.payout, test.value));
}

// Handwritten legacy examples preserve explicit zero, numeric strings and rounding/clamping.
const knownPayouts = [
  { value: 0, unit: 0, payout: 0, profit: -500, rate: 0 },
  { value: "0", unit: 0, payout: 0, profit: -500, rate: 0 },
  { value: 1230, unit: 1230, payout: 6150, profit: 5650, rate: 1230 },
  { value: "1230", unit: 1230, payout: 6150, profit: 5650, rate: 1230 },
  { value: 1230.6, unit: 1231, payout: 6155, profit: 5655, rate: 1231 },
  { value: -20, unit: 0, payout: 0, profit: -500, rate: 0 },
  { value: "-20", unit: 0, payout: 0, profit: -500, rate: 0 }
];
for (const test of knownPayouts) {
  const actual = settlePurchase(purchase, { ...result, trifecta: { ...result.trifecta, payout: test.value } });
  assert.equal(actual.settlementStatus, "settled");
  assert.equal(actual.resultPayoutPer100, test.unit);
  assert.equal(actual.hit, true);
  assert.equal(actual.payout, test.payout);
  assert.equal(actual.profit, test.profit);
  assert.equal(actual.returnRate, test.rate);
}

console.log("purchase settlement core regression: passed");
