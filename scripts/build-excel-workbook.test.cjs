'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const {execFileSync, spawnSync} = require('node:child_process');
const workbook = require('./build-excel-workbook.cjs'), receiver = require('./receive-excel-csv.cjs');
const artifact = require('./build-excel-csv-artifact.cjs'), exporter = require('./export-excel-csv.cjs'), archive = require('./daily-prediction-source-archive');
const DATE = '20261120';
function fixture(t) {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-workbook-test-')), repositoryRoot = path.join(area, 'repo');
  t.after(() => fs.rmSync(area, {recursive: true, force: true})); fs.mkdirSync(repositoryRoot);
  const strings = ['01', '000012345678901234567890', '_x0041_', '_x005F_', '_x005F_x0041_', '_x0041_x0042_', ' space \t\r\nend ', '日本語🚤&<>"', '=HYPERLINK("https://example.test","x")', '+1', '@name', '-cmd'];
  const prediction = {raceKey: `${DATE}-01-1`, date: DATE, jcd: '01', raceNo: 1, selectedAt: '2026-11-20T01:00:00Z', deadlineAt: '2026-11-20T02:00:00Z', prediction: {
    practicalTickets: strings.map((category, i) => ({ticket: i === 0 ? '=cmd' : '1-2-3', category, odds: i === 0 ? null : 0})),
    preRaceConditions: {schemaVersion: 4, source: 'boatrace-official', sourceTiming: 'pre_deadline', officialResultUsed: false, sourceFetchedAt: '2026-11-20T00:59:59Z', boats: [{boatNo: 1, course: 1, avgST: null, currentST: 0, exhibitionST: -0.1, exhibitionTime: 6.75}], weather: {windSpeed: 0}}}};
  const parsed = {date: DATE, predictions: [prediction]}, raw = Buffer.from(JSON.stringify(parsed)), compressed = zlib.gzipSync(raw);
  const metadata = archive.metadataFor({date: DATE, raw, archive: compressed, parsed, generatedAt: '2026-11-21T01:00:00.000Z'});
  for (const [kind, bytes] of Object.entries({archive: compressed, metadata: Buffer.from(JSON.stringify(metadata))})) {
    const file = path.join(repositoryRoot, artifact.sourcePaths(DATE)[kind]); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, bytes);
  }
  const code = [...new Set([...workbook.CODE_PATHS, 'scripts/build-excel-csv-artifact.cjs','scripts/export-excel-csv.cjs','scripts/excel-csv-stream-source.cjs','scripts/daily-prediction-source-archive.js','scripts/analysis-input-contract.js','scripts/build-continuous-performance-ledger.cjs','scripts/report-input-projection.cjs','scripts/final-ticket-candidate-evaluator.cjs','js/prediction-calibration.js'])];
  for (const name of code) { const file = path.join(repositoryRoot, name); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.copyFileSync(path.join(__dirname, '..', name), file); }
  const git = args => execFileSync('git', ['-C', repositoryRoot, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  git(['init', '-q']); git(['remote', 'add', 'origin', 'https://github.com/' + exporter.SOURCE_REPOSITORY]); git(['add', '.']);
  git(['-c','user.name=Workbook Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic workbook fixture']);
  const sourceRef = git(['rev-parse', 'HEAD']).trim(), inputDir = path.join(area, 'input');
  const report = artifact.buildArtifact({repositoryRoot, sourceRef, output: inputDir, now: '2026-11-21T01:00:00.000Z', runId: '123', runAttempt: '2'});
  assert.equal(report.status, 'complete');
  return {area, repositoryRoot, inputDir, output: path.join(area, 'view.xlsx'), sourceRef, codeRef: sourceRef, builderRef: sourceRef, date: DATE, runId: '123', runAttempt: '2', statusSha256: receiver.sha256(fs.readFileSync(path.join(inputDir, 'status.json')))};
}
// Independent ZIP CRC + XML parser, using Python's standard library only. One
// OOXML escape pass is intentional: a literal _x0041_ must not turn into A.
const READ_XLSX = String.raw`
import json,re,sys,zipfile,xml.etree.ElementTree as ET
S='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
R='{http://schemas.openxmlformats.org/package/2006/relationships}'
O='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 names=z.namelist()
 assert len(names)==len(set(names))==11
 assert set(names)==set(['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/styles.xml']+['xl/worksheets/sheet%d.xml'%i for i in range(1,7)])
 roots={n:ET.fromstring(z.read(n)) for n in names}
 assert all(info.compress_type==zipfile.ZIP_STORED for info in z.infolist())
 assert all(e.get('TargetMode')!='External' for root in roots.values() for e in root.iter())
 assert all(e.tag not in [S+'f',S+'hyperlinks',S+'externalReferences',S+'connections'] for root in roots.values() for e in root.iter())
 ct=roots['[Content_Types].xml']; assert len(list(ct))==10
 rootrels=list(roots['_rels/.rels']); assert len(rootrels)==1 and rootrels[0].get('Target')=='xl/workbook.xml'
 rels={e.get('Id'):e for e in roots['xl/_rels/workbook.xml.rels']}; assert len(rels)==7
 result={}
 for index,sheet in enumerate(roots['xl/workbook.xml'].find(S+'sheets'),1):
  rel=rels[sheet.get(O+'id')]; assert rel.get('Target')=='worksheets/sheet%d.xml'%index
  root=roots['xl/'+rel.get('Target')]
  assert root.find(S+'sheetViews/'+S+'sheetView/'+S+'pane').get('state')=='frozen'
  result[sheet.get('name')]=[[re.sub(r'_x005F_(x[0-9A-Fa-f]{4}_)|_x([0-9A-Fa-f]{4})_',lambda m:'_'+m[1] if m[1] else chr(int(m[2],16)),''.join(c.find(S+'is').itertext())) for c in row] for row in root.find(S+'sheetData')]
  assert all(c.get('t')=='inlineStr' for row in root.find(S+'sheetData') for c in row)
  assert root.find(S+'autoFilter').get('ref')==root.find(S+'dimension').get('ref')
 print(json.dumps(result,ensure_ascii=False))
`;
function read(file) { return JSON.parse(execFileSync('python3', ['-c', READ_XLSX, file], {encoding: 'utf8', maxBuffer: 8 * 1024 * 1024})); }
function snapshot(input) { return Object.fromEntries(receiver.FILES.map(name => [name, fs.readFileSync(path.join(input, name))])); }
function unchanged(input, before) { for (const [name, bytes] of Object.entries(before)) assert.deepEqual(fs.readFileSync(path.join(input, name)), bytes); }
function resign(f, transform) {
  const status = JSON.parse(fs.readFileSync(path.join(f.inputDir, 'status.json'))); transform(status);
  fs.writeFileSync(path.join(f.inputDir, 'status.json'), JSON.stringify(status, null, 2) + '\n');
  fs.writeFileSync(path.join(f.inputDir, 'SHA256SUMS'), receiver.FILES.filter(name => name !== 'SHA256SUMS').map(name => `${receiver.sha256(fs.readFileSync(path.join(f.inputDir, name)))}  ${name}\n`).join(''));
  f.statusSha256 = receiver.sha256(fs.readFileSync(path.join(f.inputDir, 'status.json')));
}
test('ZIP/XML independent reader preserves every CSV lexeme, order, alias, blank, 0 and false', t => {
  const f = fixture(t), before = snapshot(f.inputDir), result = workbook.buildWorkbook(f), sheets = read(f.output);
  assert.deepEqual(result.sheets, ['Dashboard', ...Object.keys(receiver.TABLES)]);
  assert.equal(result.workbookBytes, fs.statSync(f.output).size); assert.equal(result.workbookSha256, receiver.sha256(fs.readFileSync(f.output)));
  for (const [name, headers] of Object.entries(receiver.TABLES)) {
    const expected = [headers, ...receiver.parseCsv(before[name + '.csv'], name).map(row => headers.map(key => row[key]))];
    assert.deepEqual(sheets[name], expected); assert.equal(sheets[name].length - 1, result.rows[name]);
  }
  const dashboard = Object.fromEntries(sheets.Dashboard.slice(1));
  assert.equal(dashboard['workbook.statusSha256'], f.statusSha256); assert.equal(dashboard['producer.sourceRef'], f.sourceRef);
  assert.equal(dashboard['workbook.builder.codeCommit'], f.builderRef); assert.equal(dashboard['workbook.settlement'], 'not_performed');
  assert.equal(dashboard['workbook.windowsExcelRefresh'], 'not_verified'); assert.equal(dashboard['workbook.view'], 'frozen-all-csv-cells-as-text');
  assert.equal(dashboard['workbook.accountingKind'], 'model-input-not-actual-purchase');
  assert.equal(dashboard['producer.export.diagnostics.missingFields.avg_st'], '1');
  assert.ok(Date.parse(dashboard['workbook.generatedAtUtc']) > Date.parse(dashboard['producer.completedAtUtc']));
  assert.ok(sheets.tickets.some(row => row.includes("'=HYPERLINK(\"https://example.test\",\"x\")")));
  assert.ok(sheets.tickets.some(row => row.includes('_x0041_'))); assert.ok(sheets.tickets.some(row => row.includes('_x005F_')));
  assert.ok(sheets.boats.some(row => row.includes('-0.1'))); assert.ok(sheets.races.some(row => row.includes('false')));
  unchanged(f.inputDir, before); assert.equal(fs.readdirSync(f.area).filter(name => name.endsWith('.xlsx')).length, 1);
});
test('fixed external status, source, producer, builder, day and run are mandatory', t => {
  const f = fixture(t), before = snapshot(f.inputDir);
  for (const changes of [{statusSha256: undefined}, {statusSha256: '0'.repeat(64)}, {sourceRef: 'a'.repeat(40)}, {codeRef: 'b'.repeat(40)}, {builderRef: undefined}, {builderRef: 'c'.repeat(40)}, {date: '20261119'}, {runId: '124'}, {runAttempt: '1'}]) assert.throws(() => workbook.buildWorkbook({...f, ...changes}));
  assert.equal(fs.existsSync(f.output), false); unchanged(f.inputDir, before);
});
test('dirty builder or receiver bytes cannot claim a committed code ref', t => {
  const f = fixture(t);
  for (const relative of workbook.CODE_PATHS) {
    const file = path.join(f.repositoryRoot, relative), before = fs.readFileSync(file); fs.appendFileSync(file, '\n// dirty\n');
    assert.throws(() => workbook.buildWorkbook(f), /builder_code_not_committed/); fs.writeFileSync(file, before);
  }
  assert.equal(fs.existsSync(f.output), false);
});
test('tampered, incomplete and unexpected input fails before an output is created', t => {
  const f = fixture(t), file = path.join(f.inputDir, 'boats.csv'), before = fs.readFileSync(file);
  fs.appendFileSync(file, 'bad'); assert.throws(() => workbook.buildWorkbook(f)); fs.writeFileSync(file, before);
  fs.writeFileSync(path.join(f.inputDir, 'extra.txt'), 'extra'); assert.throws(() => workbook.buildWorkbook(f)); fs.unlinkSync(path.join(f.inputDir, 'extra.txt'));
  resign(f, status => { status.status = 'blocked'; status.csvGenerated = false; }); assert.throws(() => workbook.buildWorkbook(f), /complete_csv_batch_required/);
  assert.equal(fs.existsSync(f.output), false);
});
test('existing, linked, managed, Git and input output targets are refused without overwrites', t => {
  const f = fixture(t), before = snapshot(f.inputDir), sentinel = Buffer.from('keep existing');
  fs.writeFileSync(f.output, sentinel); assert.throws(() => workbook.buildWorkbook(f), /output_already_exists/); assert.deepEqual(fs.readFileSync(f.output), sentinel); fs.unlinkSync(f.output);
  fs.symlinkSync(path.join(f.inputDir, 'status.json'), f.output); assert.throws(() => workbook.buildWorkbook(f), /symlink/); fs.unlinkSync(f.output);
  fs.linkSync(path.join(f.inputDir, 'status.json'), f.output); assert.throws(() => workbook.buildWorkbook(f)); fs.unlinkSync(f.output);
  for (const output of [path.join(f.inputDir, 'bad.xlsx'), path.join(f.repositoryRoot, 'bad.xlsx')]) { assert.throws(() => workbook.buildWorkbook({...f, output})); assert.equal(fs.existsSync(output), false); }
  for (const marker of ['.chappy-excel-root.json', 'receipt.json', 'backup.json']) {
    const dir = fs.mkdtempSync(path.join(f.area, 'managed-')); fs.writeFileSync(path.join(dir, marker), '{}');
    assert.throws(() => workbook.buildWorkbook({...f, output: path.join(dir, 'bad.xlsx')}), /managed_root/);
  }
  const linkdir = path.join(f.area, 'linked'); fs.symlinkSync(f.area, linkdir); assert.throws(() => workbook.buildWorkbook({...f, output: path.join(linkdir, 'bad.xlsx')}), /symlink/);
  unchanged(f.inputDir, before);
});
test('all XML text boundaries preserve literals and reject lossy values', () => {
  assert.equal(workbook.cellText('_x0041_ _x005F_'), '_x005F_x0041_ _x005F_x005F_');
  assert.equal(workbook.cellText(' \t\r\n&<>"🚤 '), ' \t&#13;\n&amp;&lt;&gt;&quot;🚤 ');
  assert.equal(workbook.cellText('a'.repeat(32767)).length, 32767);
  for (const value of ['a'.repeat(32768), '🚤'.repeat(16384), '\u0000', '\u000b', '\ufffe', '\uffff', '\ud800', '\udc00']) assert.throws(() => workbook.cellText(value));
});
test('oversized and invalid saved dashboard strings fail without partial workbook', t => {
  const f = fixture(t);
  resign(f, status => { status.extraSavedString = 'a'.repeat(32768); }); assert.throws(() => workbook.buildWorkbook(f), /excel_cell_text_limit/); assert.equal(fs.existsSync(f.output), false);
  resign(f, status => { status.extraSavedString = '\u0000'; }); assert.throws(() => workbook.buildWorkbook(f), /invalid_xml_character/); assert.equal(fs.existsSync(f.output), false);
});
test('a failed write removes only the newly created partial output', t => {
  const f = fixture(t), original = fs.writeFileSync;
  fs.writeFileSync = function(file, ...args) { if (typeof file === 'number') { original(file, Buffer.from('partial')); throw new Error('simulated output write failure'); } return original(file, ...args); };
  try { assert.throws(() => workbook.buildWorkbook(f), /simulated output write failure/); } finally { fs.writeFileSync = original; }
  assert.equal(fs.existsSync(f.output), false);
});
test('CLI writes only a fixed bundle view and rejects missing, duplicate or unknown options', t => {
  const f = fixture(t), script = path.join(f.repositoryRoot, workbook.CODE_PATHS[0]);
  const args = ['--input-dir', f.inputDir, '--output', f.output, '--status-sha256', f.statusSha256, '--source-ref', f.sourceRef, '--code-ref', f.codeRef, '--builder-ref', f.builderRef, '--date', f.date, '--run-id', f.runId, '--run-attempt', f.runAttempt];
  const result = JSON.parse(execFileSync(process.execPath, [script, ...args], {encoding: 'utf8'})); assert.equal(result.status, 'written'); read(f.output);
  for (const bad of [[], [...args, '--date', f.date], [...args, '--publish', 'true'], args.slice(0, -1)]) {
    const run = spawnSync(process.execPath, [script, ...bad], {encoding: 'utf8'}); assert.equal(run.status, 1); assert.match(run.stderr, /EXCEL_WORKBOOK_FAILED/); assert.equal(run.stdout, '');
  }
});
