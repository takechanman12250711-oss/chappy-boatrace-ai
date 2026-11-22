#!/usr/bin/env node
'use strict';

// One frozen view of two separately verified saved ledgers. Does not generate
// research, weekly statistics, IDs, comparisons, adoption or settlement.
const fs = require('node:fs');
const path = require('node:path');
const view = require('./build-excel-workbook.cjs');
const researchReceiver = require('./receive-excel-research-ledger.cjs');
const weeklyReceiver = require('./receive-excel-weekly-ledger.cjs');
const research = require('./export-excel-research-ledger.cjs');
const weekly = require('./export-excel-weekly-ledger.cjs');
const {sha256, gitBlob} = require('./export-excel-csv.cjs');
const {check, noLinks, regularBytes, git, sourceEntry} = research.OFFLINE_IO;
const {encodeWorkbook, flatten, safeParent, writeExclusive} = view.VIEW_IO;
const VERSION = 'chappy-excel-p2-static-workbook-v1', V2_VERSION = 'chappy-excel-p2-static-workbook-v2';
// Exact runtime import graph, including the prediction verifier imported by
// the shared writer; the M files are not loaded or executed by this program.
const CODE_PATHS = [...new Set(['scripts/build-excel-p2-workbook.cjs', ...view.CODE_PATHS,
  'scripts/receive-excel-research-ledger.cjs', 'scripts/receive-excel-weekly-ledger.cjs', ...weekly.CODE_PATHS])];
const SHEETS = ['Dashboard', 'Research', 'ResearchManifest', 'Weekly', 'WeeklyManifest'];
const V2_SHEETS = [...SHEETS,'SameStake'];
const FORWARD_METADATA_FIELDS = ['schemaVersion', 'id', 'usableForPrediction', 'automaticApplication', 'adoptionGate',
  'prospectiveStartDate', 'variant', 'checkpointRaces', 'frozenModuleSha256', 'actualModuleSha256'];

function builderCode(options) {
  check(/^[a-f0-9]{40}$/.test(options.builderRef || ''), 'immutable_builder_ref_required');
  const root = path.resolve(options.repositoryRoot || path.join(__dirname, '..')); noLinks(root);
  check(git(root, ['rev-parse', 'HEAD']) === options.builderRef, 'builder_head_mismatch');
  const origin = git(root, ['remote', 'get-url', 'origin']).replace(/\.git$/, '');
  check(['https://github.com/' + research.SOURCE_REPOSITORY, 'git@github.com:' + research.SOURCE_REPOSITORY].includes(origin), 'configured_public_origin_required');
  const files = CODE_PATHS.map(relative => {
    const actual = regularBytes(path.join(__dirname, '..', relative), research.SOURCE_BYTES);
    const working = regularBytes(path.join(root, relative), research.SOURCE_BYTES);
    const blob = sourceEntry(root, options.builderRef, relative);
    check(actual.equals(working) && gitBlob(actual) === blob, 'committed_builder_runtime_required');
    return {path: relative, gitBlob: blob, sha256: sha256(actual), bytes: actual.length};
  });
  return {ref: options.builderRef, status: 'committed-builder-and-all-runtime-dependencies', files};
}
function bundleOptions(options) {
  return {
    research: {inputDir: options.researchInputDir, statusSha256: options.researchStatusSha256, readRef: options.researchReadRef, codeRef: options.researchCodeRef},
    weekly: {inputDir: options.weeklyInputDir, statusSha256: options.weeklyStatusSha256, readRef: options.weeklyReadRef, codeRef: options.weeklyCodeRef,
      commentId: options.weeklyCommentId, commentUpdatedAt: options.weeklyCommentUpdatedAt, bodySha256: options.weeklyBodySha256}
  };
}
function readBundles(pins) {
  return {research: researchReceiver.verifyResearch(pins.research), weekly: weeklyReceiver.verifyWeekly(pins.weekly)};
}
function outputPath(options, bundles) {
  const a = safeParent(options, bundles.research.input), b = safeParent(options, bundles.weekly.input);
  check(a === b, 'output_parent_changed'); return a;
}
function csvSheet(name, bytes, headers) {
  return [name, [headers, ...weeklyReceiver.parseCsv(bytes, headers).map(row => headers.map(key => row[key]))]];
}
function buildP2Workbook(options) {
  const pins = bundleOptions(options), saved = readBundles(pins), builder = builderCode(options), output = outputPath(options, saved);
  const generatedAtUtc = new Date().toISOString(), v2 = saved.research.status.version === research.V2_VERSION;
  const identity = {version: v2 ? V2_VERSION : VERSION, generatedAtUtc, builder,
    research: {statusSha256: pins.research.statusSha256, readRef: pins.research.readRef, producerCodeRef: pins.research.codeRef, rows: saved.research.rows},
    weekly: {statusSha256: pins.weekly.statusSha256, readRef: pins.weekly.readRef, producerCodeRef: pins.weekly.codeRef, commentId: pins.weekly.commentId,
      commentUpdatedAt: pins.weekly.commentUpdatedAt, bodySha256: pins.weekly.bodySha256, rows: saved.weekly.rows},
    view: 'frozen-all-csv-cells-as-text', crossLedgerRelation: 'not-recorded-no-inference',
    accounting: 'separate-saved-research-and-weekly-model-not-actual-purchase',
    researchExecution: 'not_performed', adoptionChange: 'none', settlement: 'not_performed',
    windowsExcelRefresh: 'not_verified', powerQueryConnection: 'none'};
  const dashboard = [['項目 / field', '保存値 / saved value']]; flatten(identity, 'workbook', dashboard);
  dashboard.push(['注意', '静的な文字列閲覧用です。数値計算・自動更新・Windows Excel実機更新の成功ではありません。'],
    ['関連付け', '研究と週次は別の保存台帳です。共通の仮説ID・候補IDの関連付けが未記録なら結合せず、ID・期間・同一点数比較を補完しません。'],
    ['母数・会計', '研究の採否、週次・累計・forward main/formationのbaseline/dataは別の母数です。合算・ROI/損益の再計算・実購入精算を行いません。'],
    ['採否', '保存された採用・棄却・永久blockerと候補STOPを別の段階として保持し、保存結果の表示で本番採用や研究封印を変更しません。'],
    ['時刻', '研究報告・Phase6入力・週次報告/台帳/forward・元CSV生成・このブック生成の時刻は別です。未記録の生成時刻/commit/runを埋めません。'],
    ['欠測', 'CSV空欄は空の文字列、保存された0とfalseは元の文字列。元の安全化apostrophe・JSON・指示調の文言も実行せず保持します。']);
  for (const family of ['research', 'weekly']) {
    flatten(saved[family].status, family + '.producer', dashboard);
    flatten(saved[family].files, family + '.files', dashboard);
  }
  // Only the separately verified saved JSON supplies these values. Keep a
  // missing own field distinct from an explicitly saved null, false or zero.
  const forward = JSON.parse(saved.weekly.buffers['saved-report.json'].toString('utf8')).holdPickupForward;
  const metadata = Object.hasOwn(forward, 'sourceMetadata') ? forward.sourceMetadata : {};
  check(metadata !== null && typeof metadata === 'object' && !Array.isArray(metadata), 'saved_forward_metadata_record_required');
  for (const field of FORWARD_METADATA_FIELDS) {
    const recorded = Object.hasOwn(metadata, field), prefix = 'weekly.forwardMetadata.' + field;
    dashboard.push([prefix + '.recorded', String(recorded)], [prefix + '.value_json', recorded ? JSON.stringify(metadata[field]) : '']);
  }
  const sheets = [['Dashboard', dashboard],
    csvSheet('Research', saved.research.buffers['research-ledger.csv'], research.HEADERS),
    csvSheet('ResearchManifest', saved.research.buffers['manifest.csv'], research.MANIFEST_HEADERS),
    csvSheet('Weekly', saved.weekly.buffers['weekly-ledger.csv'], weekly.HEADERS),
    csvSheet('WeeklyManifest', saved.weekly.buffers['manifest.csv'], weekly.MANIFEST_HEADERS)];
  if (v2) {
    dashboard.push(['同点数比較', '別出典の過去の回顧分割監査です。現在の未使用期間や実購入ではありません。allは他区分と重複し、deltaはA/Bで共通なので6行を合算しません。採否・封印を変更しません。このブックは保存台帳の静的表示です。PCへの無人配送・Windows実機更新は、このブックだけでは確認できません。']);
    sheets.push(csvSheet('SameStake', saved.research.buffers[research.SAME_STAKE_FILE], research.SAME_STAKE_HEADERS));
  }
  const bytes = encodeWorkbook(sheets);
  // Recheck both exact families and every runtime byte before creating the
  // only output. No files from the saved bundles are modified or copied.
  const final = readBundles(pins);
  for (const family of ['research', 'weekly']) for (const [name, before] of Object.entries(saved[family].buffers)) check(final[family].buffers[name].equals(before), 'input_changed_during_build');
  check(JSON.stringify(builderCode(options)) === JSON.stringify(builder), 'builder_changed_during_build');
  check(outputPath(options, final) === output, 'output_parent_changed');
  writeExclusive(output, bytes);
  return {status: 'written', ...identity, workbookBytes: bytes.length, workbookSha256: sha256(bytes), sheets: v2 ? V2_SHEETS : SHEETS};
}
function main(argv = process.argv.slice(2)) {
  const keys = {'--research-input-dir': 'researchInputDir', '--research-status-sha256': 'researchStatusSha256', '--research-read-ref': 'researchReadRef', '--research-code-ref': 'researchCodeRef',
    '--weekly-input-dir': 'weeklyInputDir', '--weekly-status-sha256': 'weeklyStatusSha256', '--weekly-read-ref': 'weeklyReadRef', '--weekly-code-ref': 'weeklyCodeRef',
    '--weekly-comment-id': 'weeklyCommentId', '--weekly-comment-updated-at': 'weeklyCommentUpdatedAt', '--weekly-body-sha256': 'weeklyBodySha256', '--builder-ref': 'builderRef', '--output': 'output'}, options = {};
  for (let i = 0; i < argv.length; i += 2) { const key = keys[argv[i]]; check(key && !(key in options) && typeof argv[i + 1] === 'string' && !argv[i + 1].startsWith('--'), 'invalid_arguments'); options[key] = argv[i + 1]; }
  check(Object.keys(options).length === Object.keys(keys).length, 'all_fixed_arguments_required');
  console.log(JSON.stringify(buildP2Workbook(options), null, 2));
}
if (require.main === module) { try { main(); } catch (error) { console.error('EXCEL_P2_WORKBOOK_FAILED: ' + (error.workbookReason || error.ledgerReason || 'io_or_workbook_failure')); process.exitCode = 1; } }
module.exports = {V2_VERSION,V2_SHEETS,VERSION, CODE_PATHS, SHEETS, buildP2Workbook, main};
