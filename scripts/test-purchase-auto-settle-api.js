"use strict";

const assert = require("node:assert/strict");
const api = require("../api/settle-purchases")._test;
const { parseResult } = require("../api/result");

function response() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

async function testMissingPayoutRetryAndSettledPreservation() {
  const env = { CHAPPY_PURCHASE_SYNC_TOKEN: "synthetic-only-token" };
  const req = { method: "POST", headers: { authorization: "Bearer synthetic-only-token" } };
  const missingPayouts = [
    { label: "null", value: null },
    { label: "undefined", value: undefined },
    { label: "absent", absent: true },
    { label: "empty", value: "" },
    { label: "whitespace", value: " \t " }
  ];
  for (const test of missingPayouts) {
    const raceKey = "20990101-01-1";
    const historical = Object.freeze({
      purchaseKey: "synthetic-previously-settled",
      raceKey,
      ticket: "3-2-1",
      amount: 200,
      settlementStatus: "settled",
      resultCombination: "1-2-3",
      resultPayoutPer100: 1250,
      resultPopularity: 4,
      winningMethod: "synthetic-old-result",
      hit: false,
      payout: 0,
      profit: -200,
      returnRate: 0,
      settledAt: "2099-01-01T00:00:00.000Z",
      provenance: Object.freeze({ source: "synthetic-only" })
    });
    const historicalBytes = JSON.stringify(historical);
    const pendingPurchase = Object.freeze({ purchaseKey: "synthetic-pending", raceKey, ticket: "1-2-3", amount: 100 });
    let memory = [historical, pendingPurchase];
    let fetchCalls = 0;
    let saveCalls = 0;
    let payoutAvailable = false;
    const store = {
      async loadPurchases(options) { assert.strictEqual(options.env, env); return memory.slice(); },
      async savePurchases(next, options) { assert.strictEqual(options.env, env); saveCalls += 1; memory = next; return next; }
    };
    const fetchImpl = async (url) => {
      fetchCalls += 1;
      assert.equal(url, "https://synthetic.example.invalid/api/result?date=20990101&jcd=01&rno=1");
      const trifecta = { combination: "1-2-3", popularity: 2 };
      if (payoutAvailable) trifecta.payout = 1200;
      else if (!test.absent) trifecta.payout = test.value;
      return { ok: true, async json() { return { resultAvailable: true, winningMethod: "synthetic-method", trifecta }; } };
    };
    const dependencies = { env, store, fetchImpl, origin: "https://synthetic.example.invalid" };

    const incomplete = response();
    await api.handler(req, incomplete, dependencies);
    assert.equal(incomplete.statusCode, 200);
    assert.equal(incomplete.body.checkedRaces, 1);
    assert.equal(incomplete.body.updatedPurchases, 1, `${test.label}: only the pending row is processed`);
    assert.strictEqual(memory[0], historical, `${test.label}: historical settlement identity is retained`);
    assert.equal(JSON.stringify(memory[0]), historicalBytes, `${test.label}: all historical fields stay unchanged`);
    assert.deepEqual(memory[1], { ...pendingPurchase, settlementStatus: "pending", hit: null, payout: 0, profit: null, returnRate: null });
    assert.deepEqual(incomplete.body.summary, { settledTickets: 1, pendingTickets: 1, hits: 0, stake: 200, payout: 0, profit: -200, returnRate: 0 });
    assert.deepEqual(incomplete.body.errors, []);
    assert.equal(fetchCalls, 1);

    payoutAvailable = true;
    const complete = response();
    await api.handler(req, complete, dependencies);
    assert.equal(complete.statusCode, 200);
    assert.equal(complete.body.checkedRaces, 1);
    assert.equal(complete.body.updatedPurchases, 1);
    assert.strictEqual(memory[0], historical);
    assert.equal(JSON.stringify(memory[0]), historicalBytes);
    assert.equal(memory[1].settlementStatus, "settled");
    assert.equal(memory[1].hit, true);
    assert.equal(memory[1].payout, 1200);
    assert.equal(memory[1].profit, 1100);
    assert.equal(memory[1].returnRate, 1200);
    assert.equal(memory[1].resultPayoutPer100, 1200);
    assert.ok(Number.isFinite(Date.parse(memory[1].settledAt)));
    assert.deepEqual(complete.body.summary, { settledTickets: 2, pendingTickets: 0, hits: 1, stake: 300, payout: 1200, profit: 900, returnRate: 400 });
    assert.equal(fetchCalls, 2);

    const settledRow = Object.freeze(memory[1]);
    const settledBytes = JSON.stringify(memory);
    const repeated = response();
    await api.handler(req, repeated, dependencies);
    assert.equal(repeated.statusCode, 200);
    assert.equal(repeated.body.checkedRaces, 0);
    assert.equal(repeated.body.updatedPurchases, 0);
    assert.equal(fetchCalls, 2, "already settled purchases do not fetch again");
    assert.strictEqual(memory[0], historical);
    assert.strictEqual(memory[1], settledRow);
    assert.equal(JSON.stringify(memory), settledBytes, "a repeated request keeps every settled field and timestamp");
    assert.deepEqual(repeated.body.summary, complete.body.summary);
    assert.equal(saveCalls, 3);
  }
}

async function testDuplicateTrifectaRemainsPending() {
  function htmlFor(boats) {
    const finishers = [1, 2, 3].map((boat) =>
      `<tr><td>${boat}</td><td>${boat}</td><td>${9000 + boat} 合成選手${boat}</td><td>1.50.0</td></tr>`
    ).join("");
    const combination = boats.map((boat) => `<span class="numberSet1_number">${boat}</span>`).join("");
    return `<table><tr><th>着</th></tr>${finishers}</table>` +
      `<table><tr><td>3連単</td><td>${combination}</td><td><span class="is-payout1">1000</span></td><td>1</td></tr></table>`;
  }

  const duplicateResult = parseResult(htmlFor([1, 1, 3]));
  assert.equal(duplicateResult.trifecta, null);
  assert.equal(duplicateResult.resultAvailable, false);
  assert.equal(duplicateResult.status, "not_finished");
  assert.equal(duplicateResult.void, false);
  const completeResult = parseResult(htmlFor([1, 2, 3]));
  assert.equal(completeResult.resultAvailable, true);
  assert.equal(completeResult.trifecta.combination, "1-2-3");
  assert.equal(completeResult.trifecta.payout, 1000);
  // Keep the legacy first-three selection when other combination spans follow.
  // This comparison does not establish complete dead-heat payout support.
  assert.deepEqual(parseResult(htmlFor([1, 2, 3, 2, 1, 3])), completeResult);

  const env = { CHAPPY_PURCHASE_SYNC_TOKEN: "synthetic-duplicate-result-token" };
  const req = { method: "POST", headers: { authorization: "Bearer synthetic-duplicate-result-token" } };
  const purchase = Object.freeze({ purchaseKey: "synthetic-duplicate-result", raceKey: "20990101-01-1", ticket: "1-2-3", amount: 100 });
  let memory = [purchase];
  let currentResult = duplicateResult;
  let fetchCalls = 0;
  const store = {
    async loadPurchases(options) { assert.strictEqual(options.env, env); return memory.slice(); },
    async savePurchases(next, options) { assert.strictEqual(options.env, env); memory = next; return next; }
  };
  const fetchImpl = async (url) => {
    fetchCalls += 1;
    assert.equal(url, "https://synthetic.example.invalid/api/result?date=20990101&jcd=01&rno=1");
    return { ok: true, async json() { return currentResult; } };
  };
  const dependencies = { env, store, fetchImpl, origin: "https://synthetic.example.invalid" };

  const incomplete = response();
  await api.handler(req, incomplete, dependencies);
  assert.equal(incomplete.statusCode, 200);
  assert.equal(incomplete.body.checkedRaces, 1);
  assert.equal(incomplete.body.updatedPurchases, 1);
  assert.deepEqual(incomplete.body.errors, []);
  assert.deepEqual(memory[0], { ...purchase, settlementStatus: "pending", hit: null, payout: 0, profit: null, returnRate: null });
  assert.deepEqual(incomplete.body.summary, { settledTickets: 0, pendingTickets: 1, hits: 0, stake: 0, payout: 0, profit: 0, returnRate: 0 });

  currentResult = completeResult;
  const complete = response();
  await api.handler(req, complete, dependencies);
  assert.equal(complete.statusCode, 200);
  assert.equal(complete.body.checkedRaces, 1);
  assert.equal(complete.body.updatedPurchases, 1);
  assert.deepEqual(complete.body.errors, []);
  assert.equal(memory[0].settlementStatus, "settled");
  assert.equal(memory[0].resultCombination, "1-2-3");
  assert.equal(memory[0].hit, true);
  assert.equal(memory[0].payout, 1000);
  assert.equal(memory[0].profit, 900);
  assert.deepEqual(complete.body.summary, { settledTickets: 1, pendingTickets: 0, hits: 1, stake: 100, payout: 1000, profit: 900, returnRate: 1000 });
  assert.equal(fetchCalls, 2, "the duplicate result remains eligible for a later valid-result retry");
}

async function run() {
  const env = { CHAPPY_PURCHASE_SYNC_TOKEN: "secret" };
  const memory = [
    { purchaseKey: "a", raceKey: "20260731-07-5", date: "20260731", jcd: "07", raceNo: 5, ticket: "1-2-4", amount: 500 },
    { purchaseKey: "b", raceKey: "20260731-07-5", date: "20260731", jcd: "07", raceNo: 5, ticket: "1-3-2", amount: 300 }
  ];
  const store = {
    async loadPurchases() { return memory.slice(); },
    async savePurchases(next) { memory.splice(0, memory.length, ...next); return next; }
  };
  const fetchImpl = async () => ({
    ok: true,
    async json() {
      return {
        resultAvailable: true,
        winningMethod: "逃げ",
        trifecta: { combination: "1-2-4", payout: 1250, popularity: 3 }
      };
    }
  });

  assert.deepEqual(api.getPendingRaceKeys(memory), ["20260731-07-5"]);
  assert.equal(api.isAuthorized({ headers: { authorization: "Bearer secret" } }, env), true);

  const unauthorized = response();
  await api.handler({ method: "POST", headers: {} }, unauthorized, { env, store, fetchImpl, origin: "https://example.test" });
  assert.equal(unauthorized.statusCode, 401);

  const settled = response();
  await api.handler(
    { method: "POST", headers: { authorization: "Bearer secret" } },
    settled,
    { env, store, fetchImpl, origin: "https://example.test" }
  );

  assert.equal(settled.statusCode, 200);
  assert.equal(settled.body.checkedRaces, 1);
  assert.equal(settled.body.updatedPurchases, 2);
  assert.equal(memory[0].settlementStatus, "settled");
  assert.equal(memory[0].hit, true);
  assert.equal(memory[0].payout, 6250);
  assert.equal(memory[1].hit, false);
  assert.equal(settled.body.summary.stake, 800);
  assert.equal(settled.body.summary.payout, 6250);

  assert.deepEqual(api.getPendingRaceKeys(memory), []);
  await testDuplicateTrifectaRemainsPending();
  await testMissingPayoutRetryAndSettledPreservation();
  console.log("purchase auto settle api regression: passed");
}

async function runWithoutExternalEffects() {
  const realStore = require("../api/_purchase-store");
  const originals = { load: realStore.loadPurchases, save: realStore.savePurchases, fetch: global.fetch };
  let forbiddenCalls = 0;
  const forbidden = async () => { forbiddenCalls += 1; throw new Error("A synthetic regression attempted external I/O"); };
  realStore.loadPurchases = forbidden;
  realStore.savePurchases = forbidden;
  global.fetch = forbidden;
  try {
    await run();
    assert.equal(forbiddenCalls, 0, "all store/fetch calls must use the injected synthetic dependencies");
  } finally {
    realStore.loadPurchases = originals.load;
    realStore.savePurchases = originals.save;
    global.fetch = originals.fetch;
  }
}

runWithoutExternalEffects().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
