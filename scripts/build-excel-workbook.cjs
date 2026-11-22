#!/usr/bin/env node
'use strict';

// A frozen, text-only OOXML view of one verified CSV bundle. Node 20 standard
// library only. No source export, refresh, research, settlement or network I/O.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const receiver = require('./receive-excel-csv.cjs');
const VERSION = 'chappy-excel-static-workbook-v1';
const CODE_PATHS = ['scripts/build-excel-workbook.cjs', 'scripts/receive-excel-csv.cjs'];
const MAX_BYTES = 64 * 1024 * 1024;
const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
function fail(reason) { const error = new Error(reason); error.workbookReason = reason; throw error; }
function check(value, reason) { if (!value) fail(reason); }
function exists(file) { try { fs.lstatSync(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }
function ancestors(file, visit) { let current = path.resolve(file); for (;;) { if (visit(current)) return true; const parent = path.dirname(current); if (parent === current) return false; current = parent; } }
function noLinks(file) { ancestors(file, current => { if (exists(current)) check(!fs.lstatSync(current).isSymbolicLink(), 'symlink_or_junction_not_allowed'); return false; }); }
const inside = (root, file) => file === root || file.startsWith(root + path.sep);
function safeParent(options, source) {
  check(typeof options.output === 'string' && /\.xlsx$/i.test(options.output), 'xlsx_output_required');
  const requested = path.resolve(options.output); noLinks(requested);
  check(!exists(requested), 'output_already_exists');
  const parent = fs.realpathSync(path.dirname(requested)), output = path.join(parent, path.basename(requested));
  check(fs.statSync(parent).isDirectory(), 'output_parent_required');
  check(!inside(source, output) && !inside(output, source) && !ancestors(parent, current => ['.git', '.chappy-excel-root.json', 'receipt.json', 'backup.json'].some(name => exists(path.join(current, name)))), 'output_overlap_or_managed_root');
  return output;
}
function codeIdentity(options) {
  check(/^[a-f0-9]{40}$/.test(options.builderRef || ''), 'immutable_builder_ref_required');
  const root = path.resolve(options.repositoryRoot || path.join(__dirname, '..')); noLinks(root);
  const git = args => execFileSync('git', ['-C', root, ...args], {encoding: null, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe']});
  check(git(['rev-parse', 'HEAD']).toString().trim() === options.builderRef, 'builder_head_mismatch');
  const files = {};
  for (const relative of CODE_PATHS) {
    const committed = git(['show', `${options.builderRef}:${relative}`]);
    const working = path.join(root, relative); noLinks(working);
    const actual = fs.readFileSync(path.join(__dirname, path.basename(relative)));
    check(committed.equals(actual) && committed.equals(fs.readFileSync(working)), 'builder_code_not_committed');
    files[relative] = {sha256: receiver.sha256(actual), gitBlob: git(['rev-parse', `${options.builderRef}:${relative}`]).toString().trim()};
  }
  return {codeCommit: options.builderRef, verification: 'committed-builder-and-receiver-bytes', files};
}
// Reject values Excel cannot retain; do not truncate, coerce or clean a cell.
// Escape OOXML's own _xHHHH_ notation before XML escaping, including CR entities
// so XML newline normalization cannot replace a saved carriage return.
function cellText(value) {
  check(typeof value === 'string' && value.length <= 32767, 'excel_cell_text_limit');
  for (const char of value) {
    const code = char.codePointAt(0);
    check(code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 0xD7FF) || (code >= 0xE000 && code <= 0xFFFD) || (code >= 0x10000 && code <= 0x10FFFF), 'invalid_xml_character');
  }
  return value.replace(/_x[0-9a-f]{4}_/gi, match => '_x005F' + match).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r/g, '&#13;');
}
function column(index) { let result = ''; for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result; return result; }
function flatten(value, prefix, rows) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, item] of Object.entries(value)) flatten(item, prefix ? `${prefix}.${key}` : key, rows);
  } else rows.push([prefix, typeof value === 'string' ? value : JSON.stringify(value)]);
}
function sheetXml(rows, budget) {
  const parts = [];
  const append = value => { budget.bytes += Buffer.byteLength(value); check(budget.bytes <= MAX_BYTES, 'workbook_bytes_limit'); parts.push(value); };
  const last = `${column(rows[0].length - 1)}${rows.length}`;
  append(`${XML}<worksheet xmlns="${NS}"><dimension ref="A1:${last}"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="${rows[0].length}" width="24" customWidth="1"/></cols><sheetData>`);
  for (let r = 0; r < rows.length; r++) {
    append(`<row r="${r + 1}">`);
    for (let c = 0; c < rows[r].length; c++) append(`<c r="${column(c)}${r + 1}" s="${r ? 1 : 2}" t="inlineStr"><is><t xml:space="preserve">${cellText(rows[r][c])}</t></is></c>`);
    append('</row>');
  }
  append(`</sheetData><autoFilter ref="A1:${last}"/></worksheet>`);
  return Buffer.from(parts.join(''));
}
// ZIP_STORED avoids an additional runtime dependency. All part names are fixed
// ASCII paths; the 64 MiB archive cap excludes ZIP64 and integer overflows.
const CRC_TABLE = Array.from({length: 256}, (_, n) => { let crc = n; for (let i = 0; i < 8; i++) crc = (crc & 1) ? 0xEDB88320 ^ (crc >>> 1) : crc >>> 1; return crc >>> 0; });
function crc32(bytes) { let crc = 0xFFFFFFFF; for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 255] ^ (crc >>> 8); return (crc ^ 0xFFFFFFFF) >>> 0; }
function zip(parts) {
  const locals = [], central = []; let offset = 0;
  for (const [name, raw] of parts) {
    const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw), filename = Buffer.from(name), crc = crc32(bytes);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034B50); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x21, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(bytes.length, 18); local.writeUInt32LE(bytes.length, 22); local.writeUInt16LE(filename.length, 26);
    const record = Buffer.alloc(46); record.writeUInt32LE(0x02014B50); record.writeUInt16LE(20, 4); record.writeUInt16LE(20, 6); record.writeUInt16LE(0x21, 14); record.writeUInt32LE(crc, 16); record.writeUInt32LE(bytes.length, 20); record.writeUInt32LE(bytes.length, 24); record.writeUInt16LE(filename.length, 28); record.writeUInt32LE(offset, 42);
    locals.push(local, filename, bytes); central.push(record, filename); offset += local.length + filename.length + bytes.length;
    check(offset <= MAX_BYTES, 'workbook_bytes_limit');
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054B50); end.writeUInt16LE(parts.length, 8); end.writeUInt16LE(parts.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  check(offset + directory.length + end.length <= MAX_BYTES, 'workbook_bytes_limit');
  return Buffer.concat([...locals, directory, end]);
}
function encodeWorkbook(sheets) {
  check(Array.isArray(sheets) && sheets.length > 0 && sheets.length <= 16, 'workbook_sheet_limit');
  const names = new Set();
  for (const [name, rows] of sheets) {
    check(typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,30}$/.test(name) && !names.has(name.toLowerCase()), 'workbook_sheet_name_invalid'); names.add(name.toLowerCase());
    check(Array.isArray(rows) && rows.length > 0 && rows.length <= 1048576 && Array.isArray(rows[0]) && rows[0].length > 0 && rows[0].length <= 16384 && rows.every(row => Array.isArray(row) && row.length === rows[0].length), 'workbook_grid_invalid');
  }
  const budget = {bytes: 0}, parts = [];
  const overrides = sheets.map((_, index) => `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('');
  parts.push(['[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${overrides}</Types>`]);
  parts.push(['_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`]);
  parts.push(['xl/workbook.xml', `${XML}<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${sheets.map(([name], index) => `<sheet name="${name}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`).join('')}</sheets></workbook>`]);
  parts.push(['xl/_rels/workbook.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, index) => `<Relationship Id="rId${index + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`).join('')}<Relationship Id="styles" Type="${REL}/styles" Target="styles.xml"/></Relationships>`]);
  parts.push(['xl/styles.xml', `${XML}<styleSheet xmlns="${NS}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF17365D"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`]);
  for (let index = 0; index < sheets.length; index++) parts.push([`xl/worksheets/sheet${index + 1}.xml`, sheetXml(sheets[index][1], budget)]);
  return zip(parts);
}
function writeExclusive(output, bytes) {
  let descriptor, owned = false;
  try {
    descriptor = fs.openSync(output, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW || 0), 0o600); owned = true;
    fs.writeFileSync(descriptor, bytes); fs.fsyncSync(descriptor); fs.closeSync(descriptor); descriptor = undefined;
  } catch (error) {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (owned) fs.unlinkSync(output);
    throw error;
  }
}
function buildWorkbook(options) {
  const verified = receiver.verifyBatch(options), builder = codeIdentity(options), output = safeParent(options, verified.source);
  const generatedAtUtc = new Date().toISOString();
  const identity = {version: VERSION, generatedAtUtc, builder, statusSha256: options.statusSha256, sourceRef: options.sourceRef, codeRef: options.codeRef, targetDate: options.date, run: {id: options.runId, attempt: options.runAttempt}, rows: verified.rows,
    view: 'frozen-all-csv-cells-as-text', windowsExcelRefresh: 'not_verified', powerQueryConnection: 'none', settlement: 'not_performed', accountingKind: 'model-input-not-actual-purchase'};
  const dashboard = [['項目 / field', '保存値 / saved value']];
  flatten(identity, 'workbook', dashboard);
  dashboard.push(['注意', '静的な文字列閲覧用です。数値計算・自動更新・Windows Excel実機更新の成功ではありません。'], ['母数', '券のalias・区分・元順序を保持。表の行数は異なる母数です。的中率・回収率・実購入損益を新しく計算しません。'], ['時刻', 'producerの選択・原本保存・CSV生成・完了時刻とworkbook生成時刻は別です。固定snapshotは現在の精算状態を示しません。'], ['欠測', 'CSV空欄は空の文字列、保存された0とfalseはその文字列のままです。元のCSV安全化apostropheも保持します。']);
  flatten(verified.status, 'producer', dashboard);
  for (const name of receiver.FILES) flatten({bytes: verified.buffers[name].length, sha256: receiver.sha256(verified.buffers[name])}, `batch.files.${name}`, dashboard);
  const sheets = [['Dashboard', dashboard]];
  for (const [name, headers] of Object.entries(receiver.TABLES)) sheets.push([name, [headers, ...receiver.parseCsv(verified.buffers[name + '.csv'], name).map(row => headers.map(key => row[key]))]]);
  const bytes = encodeWorkbook(sheets);
  // Recheck immutable input/code and output parent immediately before creating
  // our one file. Use only in a controlled local directory, not a shared writer.
  const final = receiver.verifyBatch(options);
  for (const name of receiver.FILES) check(final.buffers[name].equals(verified.buffers[name]), 'input_changed_during_build');
  check(JSON.stringify(codeIdentity(options)) === JSON.stringify(builder), 'builder_changed_during_build');
  check(safeParent(options, verified.source) === output, 'output_parent_changed');
  writeExclusive(output, bytes);
  return {status: 'written', ...identity, workbookBytes: bytes.length, workbookSha256: receiver.sha256(bytes), sheets: sheets.map(([name]) => name)};
}
function main(argv = process.argv.slice(2)) {
  const keys = {'--input-dir': 'inputDir', '--output': 'output', '--status-sha256': 'statusSha256', '--source-ref': 'sourceRef', '--code-ref': 'codeRef', '--builder-ref': 'builderRef', '--date': 'date', '--run-id': 'runId', '--run-attempt': 'runAttempt'}, options = {};
  for (let i = 0; i < argv.length; i += 2) { const key = keys[argv[i]]; check(key && !(key in options) && typeof argv[i + 1] === 'string' && !argv[i + 1].startsWith('--'), 'invalid_arguments'); options[key] = argv[i + 1]; }
  check(Object.keys(options).length === Object.keys(keys).length, 'all_fixed_arguments_required');
  console.log(JSON.stringify(buildWorkbook(options), null, 2));
}
if (require.main === module) { try { main(); } catch (error) { console.error('EXCEL_WORKBOOK_FAILED: ' + (error.workbookReason || error.receiptReason || 'io_or_workbook_failure')); process.exitCode = 1; } }
const VIEW_IO = Object.freeze({encodeWorkbook, flatten, safeParent, writeExclusive});
module.exports = {VERSION, CODE_PATHS, MAX_BYTES, cellText, buildWorkbook, main, VIEW_IO};
