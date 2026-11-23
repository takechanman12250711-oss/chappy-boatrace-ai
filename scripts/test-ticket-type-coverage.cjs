'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Evaluate only named code files. Source fs, subprocesses and network access are
// mocked inside each VM; the host reads code, never saved prediction/result data.
function isolatedSources() {
  const root = path.resolve(__dirname, '..');
  const allowed = new Set([
    'api/result.js', 'scripts/daily-health-check.cjs', 'scripts/export-excel-csv.cjs',
    'scripts/excel-csv-stream-source.cjs', 'scripts/daily-prediction-source-archive.js',
    'scripts/analysis-input-contract.js', 'scripts/build-continuous-performance-ledger.cjs',
    'scripts/report-input-projection.cjs', 'scripts/final-ticket-candidate-evaluator.cjs',
    'js/prediction-calibration.js'
  ]);
  const calls = { gh: [], forbidden: [] }, modules = new Map();
  function forbidden(name) {
    return () => { calls.forbidden.push(name); throw new Error('unexpected source capability: ' + name); };
  }
  const disabled = name => new Proxy(Object.freeze({}), {
    get(_target, property) { return forbidden(name + '.' + String(property)); }
  });
  const run = { created_at: '2026-11-23T02:45:00Z', status: 'completed', conclusion: 'success', event: 'schedule' };
  const workflows = {
    chappy: ['collect-predictions.yml', 'collect-results.yml', 'deploy-pages.yml', 'note-github-ui-transport.yml', 'update-note-marketing.yml'],
    ev: ['live.yml', 'nightly.yml', 'export-picks.yml', 'setup.yml', 'backfill-odds.yml']
  };
  function execFileSync(command, args) {
    calls.gh.push({ command, args: [...args] });
    assert.equal(command, 'gh');
    assert.equal(args[0], 'api');
    const endpoint = args[1];
    if (endpoint === 'repos/synthetic/chappy/pages') {
      assert.deepEqual([...args.slice(2)], ['--jq', '.build_type']);
      return 'workflow\n';
    }
    assert.equal(args.length, 2);
    const match = endpoint.match(/^repos\/synthetic\/(chappy|ev)\/actions\/workflows\/([a-z-]+\.yml)\/runs\?per_page=(50|30)$/);
    if (match && workflows[match[1]].includes(match[2])) return JSON.stringify({ workflow_runs: [run] });
    if (endpoint === 'repos/synthetic/chappy/issues?state=open&per_page=50') return '[]';
    if (endpoint === 'repos/synthetic/ev/commits?path=docs/data/20261123.json&per_page=1') {
      return JSON.stringify([{ commit: { committer: { date: run.created_at } } }]);
    }
    return forbidden('unlisted gh endpoint')();
  }
  function load(relative) {
    assert(allowed.has(relative), 'unlisted code input: ' + relative);
    if (modules.has(relative)) return modules.get(relative);
    const filename = path.join(root, relative), bytes = fs.readFileSync(filename), source = bytes.toString('utf8');
    assert(Buffer.from(source, 'utf8').equals(bytes));
    const module = { exports: {} };
    function localRequire(request) {
      if (request === 'node:fs' || request === 'node:zlib') return disabled(request);
      if (request === 'node:child_process') return Object.freeze({ execFileSync });
      if (['node:path', 'node:crypto', 'node:v8', 'node:util'].includes(request)) return require(request);
      if (request.startsWith('.')) {
        let resolved = path.posix.normalize(path.posix.join(path.posix.dirname(relative), request));
        if (!path.posix.extname(resolved)) resolved += '.js';
        return load(resolved).module.exports;
      }
      return forbidden('require ' + request)();
    }
    localRequire.main = Object.freeze({ testOnly: true });
    const context = vm.createContext({ module, exports: module.exports, require: localRequire,
      __filename: filename, __dirname: path.dirname(filename), Buffer, URL, TextDecoder,
      process: Object.freeze({ env: Object.freeze({ CHAPPY_REPO: 'synthetic/chappy', EV_REPO: 'synthetic/ev', HEALTH_CHECK_NOTIFY: '0' }), argv: [], stdout: disabled('stdout') }),
      console: disabled('console'), fetch: forbidden('fetch')
    }, { name: relative, codeGeneration: { strings: false, wasm: false } });
    const loaded = { module, context, bytes, filename };
    modules.set(relative, loaded);
    // No source replacement, wrapper or extra exports. Existing main guards stay false.
    vm.runInContext(source, context, { filename, timeout: 1000 });
    return loaded;
  }
  return { load, calls, modules };
}

function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}
const plain = value => JSON.parse(JSON.stringify(value));
function htmlFor(payoutText) {
  const finishers = [1, 2, 3].map(boat => `<tr><td>${boat}</td><td>${boat}</td><td>${4000 + boat} 合成選手${boat}</td><td>1.50.0</td></tr>`).join('');
  const starts = [1, 2, 3, 4, 5, 6].map(boat => `<tr><td><span class="table1_boatImage1Number">${boat}</span><span class="table1_boatImage1TimeInner">.15</span></td></tr>`).join('');
  const payout = payoutText === null ? '' : `<span class="is-payout1">${payoutText}</span>`;
  return `<table><tr><th>着</th></tr>${finishers}</table><table><tr><th>スタート情報</th></tr>${starts}</table>` +
    `<table><tr><th>3連単</th><td><span class="numberSet1_number">1</span><span class="numberSet1_number">2</span><span class="numberSet1_number">3</span></td><td>${payout}</td><td>1</td></tr></table>` +
    '<table><thead><tr><th>決まり手</th></tr></thead><tbody><tr><td>逃げ</td></tr></tbody></table>';
}
function predictionForRace() {
  return freeze({ date: '20261123', jcd: '01', raceNo: 1, selectedAt: '2026-11-23T01:00:00Z', deadlineAt: '2026-11-23T02:00:00Z', prediction: {
    practicalTickets: [{ ticket: '1-2-3', category: 'synthetic-center', odds: 12 }],
    preRaceConditions: { schemaVersion: 4, source: 'boatrace-official', sourceTiming: 'pre_deadline', officialResultUsed: false, sourceFetchedAt: '2026-11-23T00:59:59Z',
      boats: [1, 2, 3, 4, 5, 6].map(boatNo => ({ boatNo, course: boatNo, courseOfficial: true, avgST: 0.15, currentST: 0.15, exhibitionST: 0.15, exhibitionTime: 6.75 })),
      weather: { windSpeed: 0, waveHeight: 0, waterTemperature: 15 } }
  } });
}

test('one race distinguishes workflow health, trifecta payout completeness and unmodelled bet types', () => {
  const isolated = isolatedSources();
  const api = isolated.load('api/result.js').module.exports;
  const input = isolated.load('scripts/analysis-input-contract.js').module.exports;
  const exporter = isolated.load('scripts/export-excel-csv.cjs').module.exports;
  const healthSource = isolated.load('scripts/daily-health-check.cjs');
  const health = healthSource.module.exports;
  // collect is the existing top-level VM declaration, not an injected export.
  assert.equal(typeof healthSource.context.collect, 'function');
  assert.notEqual(healthSource.context.require.main, healthSource.module);
  const prediction = predictionForRace(), predictionBytes = JSON.stringify(prediction);
  const normal = api.parseResult(htmlFor('¥1,200'));
  assert.equal(normal.finishers.length, 3);
  assert.equal(normal.starts.length, 6);
  assert.equal(normal.starts[0].st, 0.15);
  assert.equal(normal.winningMethod, '逃げ');
  // Other six bet types have no extracted fields in this path. Neither a normal
  // health report nor finished means all seven official payout types are covered.
  assert.deepEqual(Object.keys(normal).sort(), ['finishers', 'resultAvailable', 'starts', 'status', 'trifecta', 'void', 'winningMethod'].sort());
  const cases = [
    ['normal', '¥1,200', 1200], ['formatted-number', '¥1,230', 1230], ['observed-zero', '¥0', 0],
    ['absent-span', null, null], ['empty-span', '', null], ['whitespace', ' \t&nbsp; ', null],
    ['currency-only', '¥', null], ['unavailable-text', '未取得', null], ['unsupported-fullwidth', '１２３０', null], ['invalid-number', '---', null]
  ];
  for (const [label, payoutText, expectedPayout] of cases) {
    const parsed = api.parseResult(htmlFor(payoutText));
    assert.equal(parsed.trifecta.payout, expectedPayout, label + ': observed digits required for payout');
    assert.equal(parsed.trifecta.payoutText, payoutText === null ? '' : label === 'whitespace' ? '' : payoutText, label + ': raw stripped payout text retained');
    assert.deepEqual(plain({ ...parsed, trifecta: undefined }), plain({ ...normal, trifecta: undefined }), label + ': result state, finishers, starts and winning method unchanged');
    assert.deepEqual(plain({ ...parsed.trifecta, payout: undefined, payoutText: undefined }), plain({ ...normal.trifecta, payout: undefined, payoutText: undefined }), label + ': original winning combination retained');
    const result = freeze({ date: '20261123', jcd: '01', raceNo: 1, source: 'boatrace-official', checkedAt: '2026-11-23T02:30:00Z',
      resultUrl: 'https://www.boatrace.jp/owpc/pc/race/raceresult?hd=20261123&jcd=01&rno=1', ...plain(parsed) });
    const resultBytes = JSON.stringify(result);
    const joined = input.buildCohortFromRecords(input.flattenInputRecords({ predictions: [prediction], races: [result] }));
    assert.equal(joined.diagnostics.officialResultCount, 1, label);
    assert.equal(joined.diagnostics.settledJoinCount, 1, label + ': existing join population retained');
    const checks = healthSource.context.collect(new Date('2026-11-23T03:00:00Z'));
    const report = health.buildReport(checks, new Date('2026-11-23T03:00:00Z'));
    assert.equal(checks.length, 12, label);
    assert.equal(checks.every(row => row.ok), true, label);
    assert.equal(report.ok, true, label + ': workflow metadata does not inspect payout content');
    const files = {
      results: { absent: false, parsed: { date: '20261123', races: [result] } },
      schedule: { absent: false, parsed: { date: '20261123', source: 'synthetic saved official schedule', venues: [{ jcd: '01', races: [{ raceNo: 1, deadline: '11:00' }] }] } },
      before: { absent: false, parsed: { date: '20261123', races: { '01-1': {} } } }
    };
    const tables = exporter.createTables({ sourceRef: 'a'.repeat(40), date: '20261123', files, metadata: { sourceSha256: 'b'.repeat(64) },
      predictions: { predictions: [prediction], verificationPredictions: [], shadowV2Predictions: [] } });
    assert.deepEqual(Object.fromEntries(Object.entries(tables.tables).map(([name, rows]) => [name, rows.length])), { coverage: 1, races: 1, tickets: 1, boats: 6 }, label);
    const view = exporter.resultView(result, false, prediction.deadlineAt), missing = expectedPayout === null;
    assert.equal(view.status, missing ? 'review_required' : 'finished', label);
    assert.equal(view.reason, missing ? 'finished-result-incomplete' : '', label);
    assert.equal(view.ticket, missing ? '' : '1-2-3', label);
    assert.equal(view.payout, expectedPayout, label);
    const row = tables.tables.races[0], coverage = tables.tables.coverage[0];
    assert.equal(row.result_status, 'finished', label + ': saved parser status retained');
    assert.equal(row.result_validation_status, view.status, label);
    assert.equal(row.result_reason, view.reason, label);
    assert.equal(row.official_trifecta, view.ticket, label);
    assert.equal(row.payout_yen_per_100, expectedPayout, label);
    assert.equal(row.legacy_ledger_basis_eligible, true, label + ': existing ledger population retained');
    assert.equal(row.csv_analysis_eligible, !missing, label);
    assert.equal(row.accounting_kind, 'model-input-not-actual-purchase', label);
    assert.equal(coverage.result_validation_status, view.status, label);
    assert.equal(coverage.result_reason, view.reason, label);
    assert.equal(coverage.missing_reason, '', label + ': presence coverage is distinct from payout validation');
    assert.deepEqual(plain(tables.diagnostics.missingFields), {}, label);
    assert.equal(tables.diagnostics.csvAnalysisEligibleCount, missing ? 0 : 1, label);
    assert.equal(JSON.stringify(result), resultBytes, label + ': no result rewrite');
  }
  assert.equal(JSON.stringify(prediction), predictionBytes);
  assert.equal(isolated.calls.gh.length, cases.length * 13);
  assert.equal(isolated.calls.gh.some(call => call.args.some(arg => /data\/results|contents\/|raceresult/.test(arg))), false);
  assert.deepEqual(isolated.calls.forbidden, [], 'no source fs/zlib/console/network/write/notify capabilities were used');
  for (const source of isolated.modules.values()) assert(fs.readFileSync(source.filename).equals(source.bytes), 'code bytes unchanged');
});
