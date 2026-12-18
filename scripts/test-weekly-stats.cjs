'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { lastWeek, datesBetween, bootstrapRoi, evSummary, ledgerSummary, buildMarkdown, projectHoldPickupForward } = require('./weekly-stats.cjs');

test('月曜の朝（日本時間）に動くと先週の月〜日になる', () => {
  // 2026-11-09(月) 06:23 JST = 2026-11-08 21:23 UTC
  assert.deepEqual(lastWeek(new Date('2026-11-08T21:23:00Z')), { from: '20261102', to: '20261108' });
});

test('日付の並び', () => {
  assert.deepEqual(datesBetween('20261030', '20261102'), ['20261030', '20261031', '20261101', '20261102']);
});

test('ブートストラップは再現でき、全部同じなら幅ゼロ', () => {
  const items = [{ stake: 100, ret: 0 }, { stake: 100, ret: 300 }, { stake: 100, ret: 0 }];
  assert.deepEqual(bootstrapRoi(items), bootstrapRoi(items));
  assert.deepEqual(bootstrapRoi([{ stake: 100, ret: 100 }, { stake: 100, ret: 100 }]), [100, 100]);
  assert.equal(bootstrapRoi([{ stake: 100, ret: 0 }]), null);
});

test('boatrace-ev の集計：本線・中穴・大穴と結果待ち', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ev-'));
  fs.writeFileSync(path.join(dir, '20261102.json'), JSON.stringify({
    races: {
      a: { picks: [{ stake: 100 }, { stake: 100 }], romans: { 中穴: { stake: 100 } }, result: { stake: 200, return: 1500, romans: { 中穴: { stake: 100, return: 0 } } } },
      b: { picks: [{ stake: 100 }], romans: {}, result: { stake: 100, return: 0, romans: {} } },
      c: { picks: [{ stake: 100 }], romans: {} },
      d: { picks: [], romans: {}, result: { stake: 0, return: 0, romans: {} } },
    },
  }));
  const s = evSummary(dir, ['20261102', '20261103']);
  assert.equal(s.filesFound, 1);
  assert.equal(s.predictedRaces, 3);
  assert.equal(s.pendingRaces, 1);
  assert.equal(s.本線.races, 2);
  assert.equal(s.本線.stakeYen, 300);
  assert.equal(s.本線.returnYen, 1500);
  assert.equal(s.本線.roi, 500);
  assert.equal(s.本線.hits, 1);
  assert.equal(s.中穴.races, 1);
  assert.equal(s.大穴.races, 0);
});

test('チャッピーの成績記録を期間で切り出す', () => {
  const ledger = { rows: [
    { raceKey: '20261101-01-1', hit: true, stakeYen: 800, returnYen: 1200 },
    { raceKey: '20261102-01-1', hit: false, stakeYen: 1000, returnYen: 0 },
    { raceKey: '20261109-01-1', hit: true, stakeYen: 500, returnYen: 900 },
  ] };
  const w = ledgerSummary(ledger, '20261102', '20261108');
  assert.equal(w.races, 1);
  assert.equal(w.roi, 0);
  const all = ledgerSummary(ledger, '00000000', '20261108');
  assert.equal(all.races, 2);
  assert.equal(all.hitRate, 50);
});

test('読めなかった所は「要確認」と書く', () => {
  const m = buildMarkdown({ week: { from: '20261102', to: '20261108' }, chappy: { error: 'x' }, holdPickupForward: { error: 'y' }, boatraceEv: { error: 'z' } });
  assert.equal((m.match(/要確認/g) || []).length, 3);
});

test('評価コードが変わったら集計停止と書く', () => {
  const ok = { races: 0, hits: 0, hitRate: null, stakeYen: 0, returnYen: 0, roi: null };
  const m = buildMarkdown({ week: { from: '20261102', to: '20261108' }, chappy: { week: ok, cumulative: ok }, holdPickupForward: { status: 'frozen-module-mismatch' }, boatraceEv: { error: 'z' } });
  assert.match(m, /集計停止/);
});

function forwardFixture() {
  const baseline = { races: 2, tickets: 6, cost: 600, returned: 300, hits: 1, hitRate: 50, roi: 50 };
  const data = { ...baseline, returned: 600, roi: 100 };
  return {
    schemaVersion: 1, id: 'hold-pickup-data-shadow-forward-v1', generatedAt: '2026-11-16T01:09:04.587Z',
    usableForPrediction: false, automaticApplication: false, adoptionGate: null,
    prospectiveStartDate: '20261029', variant: { dataShare: 0.3, ineligibleFloor: null }, checkpointRaces: 500,
    frozenModuleSha256: '5'.repeat(64), actualModuleSha256: '5'.repeat(64), status: 'collecting',
    period: { from: '20261029', to: '20261115', days: 18, races: 2, remainingToCheckpoint: 498 },
    summary: {
      main: { baseline, data, roiDiff: 50, roiDiffCi95: { low: 0, high: 100 } },
      formation: { baseline: { ...baseline }, data: { ...data }, roiDiff: 50, roiDiffCi95: null },
    },
  };
}

const metadataKeys = ['schemaVersion', 'id', 'usableForPrediction', 'automaticApplication', 'adoptionGate',
  'prospectiveStartDate', 'variant', 'checkpointRaces', 'frozenModuleSha256', 'actualModuleSha256'];
const legacyProjection = source => ({ status: source.status, period: source.period, summary: source.summary, generatedAt: source.generatedAt });

test('元forwardの実在10項目を保存し、false/null/0や成績を変更しない', () => {
  const source = forwardFixture();
  source.variant = { dataShare: 0, ineligibleFloor: null };
  source.checkpointRaces = 0;
  source.candidateId = 'not-a-source-metadata-field';
  const before = JSON.parse(JSON.stringify(source));
  Object.freeze(source.variant); Object.freeze(source);
  const projected = projectHoldPickupForward(source);
  assert.deepStrictEqual(projected.sourceMetadata, Object.fromEntries(metadataKeys.map(key => [key, source[key]])));
  const { sourceMetadata, ...legacy } = projected;
  assert.deepStrictEqual(legacy, legacyProjection(source));
  assert.equal(sourceMetadata.usableForPrediction, false);
  assert.equal(sourceMetadata.automaticApplication, false);
  assert.equal(sourceMetadata.adoptionGate, null);
  assert.equal(sourceMetadata.variant.dataShare, 0);
  assert.equal(sourceMetadata.checkpointRaces, 0);
  assert.equal(Object.hasOwn(sourceMetadata, 'candidateId'), false);
  assert.deepStrictEqual(source, before);
});

test('旧4項目や欠測は設定・環境・継承propertyから補完しない', () => {
  const legacy = legacyProjection(forwardFixture());
  assert.deepStrictEqual(projectHoldPickupForward(legacy), legacy);
  assert.equal(Object.hasOwn(projectHoldPickupForward(legacy), 'sourceMetadata'), false);
  const inherited = Object.assign(Object.create({ id: 'inherited-id', checkpointRaces: 500 }), legacy);
  assert.deepStrictEqual(projectHoldPickupForward(inherited), legacy);
  const partial = projectHoldPickupForward({ ...legacy, id: '', adoptionGate: null });
  assert.deepStrictEqual(partial.sourceMetadata, { id: '', adoptionGate: null });
  assert.equal(Object.hasOwn(partial.sourceMetadata, 'variant'), false);
  assert.equal(Object.hasOwn(partial.sourceMetadata, 'frozenModuleSha256'), false);
});

test('metadata保存は停止状態を成功へ変えず、従来Markdownも同じ', () => {
  const shell = { week: { from: '20261109', to: '20261115' }, chappy: { error: 'fixture' }, boatraceEv: { error: 'fixture' } };
  for (const status of ['collecting', 'checkpoint-reached', 'frozen-module-mismatch']) {
    const source = { ...forwardFixture(), status };
    if (status === 'frozen-module-mismatch') { source.summary = null; source.actualModuleSha256 = '6'.repeat(64); }
    const projected = projectHoldPickupForward(source);
    assert.equal(projected.status, status);
    assert.equal(projected.sourceMetadata.adoptionGate, null);
    assert.equal(projected.sourceMetadata.automaticApplication, false);
    const oldMarkdown = buildMarkdown({ ...shell, holdPickupForward: legacyProjection(source) });
    assert.equal(buildMarkdown({ ...shell, holdPickupForward: projected }), oldMarkdown);
    if (status === 'frozen-module-mismatch') assert.match(oldMarkdown, /集計停止/);
  }
});

test('小合成CLIの週次JSONとcommentにmetadataを保存し、元入力は不変', t => {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-metadata-'));
  t.after(() => fs.rmSync(area, { recursive: true, force: true }));
  const ledgerFile = path.join(area, 'ledger.json'), forwardFile = path.join(area, 'forward.json');
  const forward = forwardFixture(), ledger = { generatedAt: '2026-11-14T23:25:33.216Z', rows: [
    { raceKey: '20261109-01-1', hit: false, stakeYen: 300, returnYen: 0 },
  ] };
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger)); fs.writeFileSync(forwardFile, JSON.stringify(forward));
  const original = [fs.readFileSync(ledgerFile), fs.readFileSync(forwardFile)];
  const evDir = path.join(area, 'ev'); fs.mkdirSync(evDir);
  const env = { ...process.env }; delete env.GITHUB_STEP_SUMMARY;
  const outDir = path.join(area, 'out');
  const stdout = execFileSync(process.execPath, [path.join(__dirname, 'weekly-stats.cjs'), '--now', '2026-11-16T01:09:17.539Z',
    '--ledger', ledgerFile, '--forward', forwardFile, '--ev-dir', evDir, '--out-dir', outDir], { cwd: area, env, encoding: 'utf8' });
  const report = JSON.parse(fs.readFileSync(path.join(outDir, 'weekly-stats.json'), 'utf8'));
  assert.deepStrictEqual(report.holdPickupForward, projectHoldPickupForward(forward));
  assert.equal(stdout, buildMarkdown(report) + '\n');
  const comment = fs.readFileSync(path.join(outDir, 'comment.md'), 'utf8');
  const embedded = comment.match(/```json\n([^\n]+)\n```/);
  assert.ok(embedded); assert.deepStrictEqual(JSON.parse(embedded[1]), report);
  assert.deepStrictEqual(fs.readFileSync(ledgerFile), original[0]);
  assert.deepStrictEqual(fs.readFileSync(forwardFile), original[1]);
});
test('払戻未記録を外れにせず、同じレースの確定枠と明示された0円を残す', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-incomplete-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const picks = [{ stake: 100 }];
  const main = { picks, romans: { 中穴: {}, 大穴: {} } };
  const races = [
    { ...main, result: { stake: 100, romans: { 中穴: { stake: 100, return: 0 } } } },
    { ...main, result: { stake: 100, return: 0, romans: {
      中穴: { stake: 100, return: null }, 大穴: { stake: 100, return: 900 } } } },
    { picks, result: { stake: 100, return: 400 } },
    { picks },
  ];
  const file = path.join(dir, '20261102.json');
  const source = JSON.stringify({ races });
  fs.writeFileSync(file, source);
  const s = evSummary(dir, ['20261102']);
  assert.equal(s.predictedRaces, 4);
  assert.equal(s.pendingRaces, 1);
  assert.equal(s.incompleteRaces, 2);
  assert.deepStrictEqual(s.incompleteByGroup, { 本線: 1, 中穴: 1, 大穴: 1 });
  assert.equal(s.本線.races, 2);
  assert.equal(s.本線.stakeYen, 200);
  assert.equal(s.本線.roi, 200);
  assert.deepStrictEqual(s.本線.roiCi95, bootstrapRoi([{ stake: 100, ret: 0 }, { stake: 100, ret: 400 }]));
  assert.equal(s.中穴.races, 1);
  assert.equal(s.中穴.roi, 0);
  assert.equal(s.大穴.roi, 900);
  const md = buildMarkdown({ week: { from: '20261102', to: '20261108' },
    chappy: { error: 'fixture' }, holdPickupForward: { error: 'fixture' },
    boatraceEv: { week: s, cumulative: s } });
  assert.equal((md.match(/金額未確定 2レース/g) || []).length, 2);
  assert.match(md, /本線 1、中穴 1、大穴 1/);
  assert.equal(fs.readFileSync(file, 'utf8'), source);
});

test('金額が不正な枠は集計せず、数値文字列を連結しない', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-yen-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const races = [
    ...[null, false, '', ' ', -1, 1.5, '100円', Number.MAX_SAFE_INTEGER + 1].map(value => ({ stake: 100, return: value })),
    { stake: -1, return: 0 }, { stake: null, return: 0 },
    { stake: '100', return: '0' }, { stake: '200', return: '600' },
  ].map(result => ({ picks: [{}], result }));
  fs.writeFileSync(path.join(dir, '20261102.json'), JSON.stringify({ races }));
  const s = evSummary(dir, ['20261102']);
  assert.equal(s.incompleteRaces, 10);
  assert.equal(s.本線.stakeYen, 300);
  assert.equal(s.本線.returnYen, 600);
  assert.equal(s.本線.roi, 200);
});

test('結果側にのみ残る中穴の確定額と購入なしの枠を区別する', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'weekly-legacy-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const races = [{ picks: [{}], result: { stake: 100, return: 0,
    romans: { 中穴: { stake: 100, return: 200 }, 大穴: { stake: 0, return: 0 } } } }];
  fs.writeFileSync(path.join(dir, '20261102.json'), JSON.stringify({ races }));
  const s = evSummary(dir, ['20261102']);
  assert.equal(s.中穴.roi, 200);
  assert.equal(s.大穴.races, 0);
  assert.equal(s.incompleteRaces, 0);
});
