'use strict';

// Audit one current input boundary. Passing this test does not make pending
// purchase coverage connected or desirable. An approved health-input extension
// must update this audit and its contract together, preserving the failure control.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const sourcePaths = {
  health: 'scripts/daily-health-check.cjs',
  api: 'api/settle-purchases.js',
  core: 'js/purchase-settlement-core.js'
};
const sourceBytes = Object.fromEntries(Object.entries(sourcePaths).map(([key, file]) => [key, fs.readFileSync(path.join(root, file))]));
const source = Object.fromEntries(Object.entries(sourceBytes).map(([key, bytes]) => [key, bytes.toString('utf8')]));
const copy = value => JSON.parse(JSON.stringify(value));
const syntheticNow = '2099-01-01T12:00:00.000Z';
const purchase = Object.freeze({ purchaseKey: 'synthetic-health-boundary', raceKey: '20990101-01-1', ticket: '1-2-3', amount: 100 });
const originalPurchase = JSON.stringify(purchase);
const effects = { network: 0, realStore: 0, sourceFs: 0, unapprovedRequire: 0, unexpectedGhRequest: 0, entrypointOutput: 0, forbiddenEnvironment: 0, timer: 0 };
const syntheticCalls = { storeLoads: 0, storeSaves: 0, resultFetches: 0, ghMetadata: 0 };
function forbidden(key) { return () => { effects[key] += 1; throw new Error(`Synthetic boundary audit forbids ${key}`); }; }
class SyntheticDate extends Date {
  constructor(...args) { super(...(args.length ? args : [syntheticNow])); }
  static now() { return Date.parse(syntheticNow); }
}
const fakeEnvironment = new Proxy(Object.freeze({
  HEALTH_CHECK_NOTIFY: '0',
  CHAPPY_REPO: 'takechanman12250711-oss/chappy-boatrace-ai',
  EV_REPO: 'takechanman12250711-oss/boatrace-ev'
}), { get(target, key) {
  if (Object.hasOwn(target, key)) return target[key];
  effects.forbiddenEnvironment += 1;
  throw new Error('Source attempted an environment value outside the synthetic fixture');
} });
function loadVm(text, dependencies, filename, suffix = '') {
  const module = { exports: {} };
  const requireFixture = name => {
    if (Object.hasOwn(dependencies, name)) return dependencies[name];
    effects.unapprovedRequire += 1;
    throw new Error(`Unapproved source dependency: ${name}`);
  };
  // The real CLI entrypoint must stay unselected, including after VM-only exports.
  requireFixture.main = Object.freeze({ syntheticSentinel: true });
  const context = vm.createContext({
    module, exports: module.exports, require: requireFixture,
    process: Object.freeze({ env: fakeEnvironment }), Date: SyntheticDate,
    fetch: forbidden('network'), setTimeout: forbidden('timer'), setInterval: forbidden('timer'),
    console: Object.freeze({ log: forbidden('entrypointOutput'), error: forbidden('entrypointOutput') })
  }, { codeGeneration: { strings: false, wasm: false } });
  vm.runInContext(text + suffix, context, { filename, timeout: 1500 });
  return context;
}

const coreVm = loadVm(source.core, {}, sourcePaths.core);
const apiVm = loadVm(source.api, {
  './_purchase-store': Object.freeze({ loadPurchases: forbidden('realStore'), savePurchases: forbidden('realStore') }),
  '../js/purchase-settlement-core': coreVm.module.exports
}, sourcePaths.api);
apiVm.AbortSignal = Object.freeze({ timeout(ms) { assert.equal(ms, 15000); return Object.freeze({ synthetic: true }); } });

async function settleSynthetic(payout) {
  let memory = [purchase];
  const env = Object.freeze({ CHAPPY_PURCHASE_SYNC_TOKEN: 'synthetic-only-token' });
  const response = {
    statusCode: null, body: null,
    setHeader(name, value) { assert.equal(name, 'Cache-Control'); assert.equal(value, 'no-store'); },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
  apiVm.__request = Object.freeze({ method: 'POST', headers: Object.freeze({ authorization: 'Bearer synthetic-only-token' }) });
  apiVm.__response = response;
  apiVm.__dependencies = {
    env, origin: 'https://synthetic.example.invalid',
    store: Object.freeze({
      async loadPurchases(options) { assert.equal(options.env, env); syntheticCalls.storeLoads += 1; return memory.slice(); },
      async savePurchases(next, options) { assert.equal(options.env, env); syntheticCalls.storeSaves += 1; memory = next; return next; }
    }),
    async fetchImpl(url) {
      assert.equal(url, 'https://synthetic.example.invalid/api/result?date=20990101&jcd=01&rno=1');
      syntheticCalls.resultFetches += 1;
      return { ok: true, async json() { return { date: '20990101', jcd: '01', raceNo: 1, resultAvailable: true, winningMethod: 'synthetic-only', trifecta: { combination: '1-2-3', payout, popularity: 1 } }; } };
    }
  };
  await vm.runInContext('module.exports._test.handler(__request, __response, __dependencies)', apiVm, { timeout: 1500 });
  assert.equal(JSON.stringify(purchase), originalPurchase);
  assert.equal(memory[0].ticket, purchase.ticket);
  assert.equal(memory[0].amount, purchase.amount);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.ok, true);
  assert.equal(response.body.checkedRaces, 1);
  assert.equal(response.body.updatedPurchases, 1);
  assert.deepEqual(copy(response.body.errors), []);
  return { summary: copy(response.body.summary), saved: copy(memory[0]) };
}

const chappyWorkflows = ['collect-predictions.yml', 'collect-results.yml', 'deploy-pages.yml', 'note-github-ui-transport.yml', 'update-note-marketing.yml'];
const evWorkflows = ['live.yml', 'nightly.yml', 'export-picks.yml', 'setup.yml', 'backfill-odds.yml'];
const success = Object.freeze({ id: 9900001, status: 'completed', conclusion: 'success', created_at: '2099-01-01T11:30:00.000Z', html_url: 'https://synthetic.example.invalid/workflow/9900001', event: 'schedule' });
function inspectSyntheticHealth(monitoredFailure = false) {
  const calls = [];
  const ghFixture = (command, args) => {
    if (command !== 'gh' || args[0] !== 'api') { effects.unexpectedGhRequest += 1; throw new Error('Only artificial GH API metadata is allowed'); }
    calls.push(copy(args));
    syntheticCalls.ghMetadata += 1;
    const endpoint = args[1];
    if (endpoint === 'repos/takechanman12250711-oss/chappy-boatrace-ai/pages' && args.join('|') === ['api', endpoint, '--jq', '.build_type'].join('|')) return 'workflow\n';
    if (endpoint === 'repos/takechanman12250711-oss/chappy-boatrace-ai/issues?state=open&per_page=50') return '[]';
    if (endpoint === 'repos/takechanman12250711-oss/boatrace-ev/commits?path=docs/data/20990101.json&per_page=1') return JSON.stringify([{ commit: { committer: { date: success.created_at } } }]);
    const chappy = endpoint.match(/^repos\/takechanman12250711-oss\/chappy-boatrace-ai\/actions\/workflows\/([^/]+)\/runs\?per_page=50$/);
    const ev = endpoint.match(/^repos\/takechanman12250711-oss\/boatrace-ev\/actions\/workflows\/([^/]+)\/runs\?per_page=30$/);
    if (chappy && chappyWorkflows.includes(chappy[1])) {
      const runs = monitoredFailure && chappy[1] === 'collect-results.yml'
        ? [{ ...success, id: 9900003, conclusion: 'failure' }, { ...success, id: 9900002, conclusion: 'failure' }, { ...success, created_at: '2099-01-01T10:30:00.000Z' }]
        : [success];
      return JSON.stringify({ workflow_runs: runs });
    }
    if (ev && evWorkflows.includes(ev[1])) return JSON.stringify({ workflow_runs: [success] });
    effects.unexpectedGhRequest += 1;
    throw new Error(`Unexpected artificial GH endpoint: ${endpoint}`);
  };
  const fsFixture = new Proxy({}, { get() { return forbidden('sourceFs'); } });
  // Only this trusted VM string exposes collect. The product source is untouched.
  const healthVm = loadVm(source.health, {
    'node:child_process': Object.freeze({ execFileSync: ghFixture }), 'node:fs': fsFixture
  }, sourcePaths.health, '\nmodule.exports.__collectForBoundaryAudit = collect;\n');
  healthVm.__now = new SyntheticDate(syntheticNow);
  vm.runInContext('__rows = module.exports.__collectForBoundaryAudit(__now); __report = module.exports.buildReport(__rows, __now);', healthVm, { timeout: 1500 });
  assert.equal(calls.length, 13);
  assert.equal(calls.filter(args => args.some(arg => /settle-purchases|\/api\/purchases|chappy:purchases|upstash|redis|\/api\/settle-purchases/.test(arg))).length, 0);
  return { rows: copy(healthVm.__rows), report: copy(healthVm.__report), calls };
}

async function run() {
  // Handwritten outcomes for one synthetic race; these are not real account sums.
  const pending = await settleSynthetic(null);
  const healthWhilePending = inspectSyntheticHealth();
  const settled = await settleSynthetic(1200);
  const healthWhileSettled = inspectSyntheticHealth();
  assert.equal(pending.saved.settlementStatus, 'pending');
  assert.equal(pending.saved.hit, null);
  assert.equal(pending.saved.profit, null);
  assert.equal(pending.saved.returnRate, null);
  assert.deepEqual(pending.summary, { settledTickets: 0, pendingTickets: 1, hits: 0, stake: 0, payout: 0, profit: 0, returnRate: 0 });
  assert.equal(settled.saved.settlementStatus, 'settled');
  assert.deepEqual(settled.summary, { settledTickets: 1, pendingTickets: 0, hits: 1, stake: 100, payout: 1200, profit: 1100, returnRate: 1200 });
  assert.equal(healthWhilePending.report.ok, true);
  assert.equal(healthWhileSettled.report.ok, true);
  assert.equal(healthWhilePending.rows.length, 12);
  assert.equal(healthWhilePending.rows.filter(row => /購入|精算/.test(row.label)).length, 0);
  assert.deepEqual(healthWhilePending, healthWhileSettled);
  assert.match(healthWhilePending.report.markdown, /\*\*異常なし\*\*/);
  // A monitored failure must remain observable; a constant-report stub cannot pass.
  const failure = inspectSyntheticHealth(true);
  assert.equal(failure.report.ok, false);
  assert.deepEqual(failure.rows.filter(row => !row.ok).map(row => row.label), ['チャッピー：結果の収集']);
  assert.match(failure.report.markdown, /\*\*異常 1件\*\*/);
  for (const value of Object.values(effects)) assert.equal(value, 0);
  assert.deepEqual(syntheticCalls, { storeLoads: 2, storeSaves: 2, resultFetches: 2, ghMetadata: 39 });
  for (const [key, file] of Object.entries(sourcePaths)) assert.deepEqual(fs.readFileSync(path.join(root, file)), sourceBytes[key]);
  console.log('purchase-health boundary audit: passed (synthetic only; purchase completeness is not connected to health)');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
