'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const {execFileSync} = require('node:child_process');
const receiver = require('./receive-excel-csv.cjs'), artifact = require('./build-excel-csv-artifact.cjs');
const exporter = require('./export-excel-csv.cjs'), archive = require('./daily-prediction-source-archive');
const DATE = '20261120';
function fixture(t) {
  const area = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-receive-test-')), repositoryRoot = path.join(area, 'repo');
  t.after(() => fs.rmSync(area, {recursive: true, force: true})); fs.mkdirSync(repositoryRoot);
  const prediction = {raceKey: `${DATE}-01-1`, date: DATE, jcd: '01', raceNo: 1, selectedAt: '2026-11-20T01:00:00Z', deadlineAt: '2026-11-20T02:00:00Z', prediction: {
    practicalTickets: [{ticket: '1-2-3', category: '=1+1', odds: 0}, {ticket: '=cmd', category: 'quote"\nline', odds: null}],
    preRaceConditions: {schemaVersion: 4, source: 'boatrace-official', sourceTiming: 'pre_deadline', officialResultUsed: false, sourceFetchedAt: '2026-11-20T00:59:59Z',
      boats: [{boatNo: 1.5, course: 1.5, avgST: null, currentST: 0, exhibitionST: -0.1, exhibitionTime: 6.75}], weather: {windSpeed: 0}}}};
  const parsed = {date: DATE, predictions: [prediction]}, raw = Buffer.from(JSON.stringify(parsed)), compressed = zlib.gzipSync(raw);
  const metadata = archive.metadataFor({date: DATE, raw, archive: compressed, parsed, generatedAt: '2026-11-21T01:00:00.000Z'});
  const inputs = {archive: compressed, metadata: Buffer.from(JSON.stringify(metadata))};
  for (const [kind, bytes] of Object.entries(inputs)) { const file = path.join(repositoryRoot, artifact.sourcePaths(DATE)[kind]); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, bytes); }
  const code = ['scripts/build-excel-csv-artifact.cjs','scripts/export-excel-csv.cjs','scripts/excel-csv-stream-source.cjs','scripts/daily-prediction-source-archive.js','scripts/analysis-input-contract.js','scripts/build-continuous-performance-ledger.cjs','scripts/report-input-projection.cjs','scripts/final-ticket-candidate-evaluator.cjs','js/prediction-calibration.js'];
  for (const name of code) { const file = path.join(repositoryRoot, name); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.copyFileSync(path.join(__dirname, '..', name), file); }
  const git = args => execFileSync('git', ['-C', repositoryRoot, ...args], {encoding: 'utf8', stdio: ['ignore','pipe','pipe']});
  git(['init','-q']); git(['remote','add','origin','https://github.com/' + exporter.SOURCE_REPOSITORY]); git(['add','.']);
  git(['-c','user.name=CSV Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic receiver fixture']);
  const sourceRef = git(['rev-parse','HEAD']).trim(), inputDir = path.join(area, 'extracted');
  const report = artifact.buildArtifact({repositoryRoot, sourceRef, output: inputDir, now: '2026-11-21T01:00:00.000Z', runId: '123', runAttempt: '2'});
  assert.equal(report.status, 'complete');
  return {area, repositoryRoot, report, inputDir, root: path.join(area,'received'), sourceRef, codeRef: sourceRef, date: DATE, runId: '123', runAttempt: '2', statusSha256: receiver.sha256(fs.readFileSync(path.join(inputDir,'status.json')))};
}
function resign(f) {
  fs.writeFileSync(path.join(f.inputDir,'status.json'), JSON.stringify(f.report, null, 2) + '\n');
  fs.writeFileSync(path.join(f.inputDir,'SHA256SUMS'), receiver.FILES.filter(name => name !== 'SHA256SUMS').map(name => `${receiver.sha256(fs.readFileSync(path.join(f.inputDir,name)))}  ${name}\n`).join(''));
  f.statusSha256 = receiver.sha256(fs.readFileSync(path.join(f.inputDir,'status.json')));
}
function changeCsv(f, name, transform) {
  const old = f.report.export.files[name], bytes = Buffer.from(transform(fs.readFileSync(path.join(f.inputDir,name),'utf8')));
  fs.writeFileSync(path.join(f.inputDir,name), bytes); f.report.export.files[name] = {sha256: receiver.sha256(bytes), bytes: bytes.length};
  f.report.export.totalBytes += bytes.length - old.bytes; resign(f);
}
test('receiver and M preserve the existing schemas and explicit nullable types', () => {
  assert.deepEqual(receiver.TABLES, exporter.TABLES);
  const m = fs.readFileSync(path.join(__dirname,'../docs/excel/ChappyBatch.pq'),'utf8');
  for (const [name, headers] of Object.entries(exporter.TABLES)) {
    const line = m.split('\n').find(line => line.trimStart().startsWith(`${name} = ReadTable(`));
    assert.ok(line); const lists = [...line.matchAll(/\{([^}]+)\}|\{\}/g)].map(match => match[1] ? [...match[1].matchAll(/"([^"]+)"/g)].map(value => value[1]) : []);
    assert.deepEqual(lists, [headers, receiver.INTEGERS[name], receiver.NUMBERS[name], receiver.BOOLEANS[name]]);
  }
  assert.match(m, /Pointer\[batchId\] = ExpectedStatusSha256/); assert.match(m, /Binary\.Buffer\(File\.Contents/);
  assert.doesNotMatch(m, /Binary\.Hash|Crypto\.|Web\.Contents|Folder\.Files/);
  for (const name of ['boat_no','course']) assert.ok(receiver.NUMBERS.boats.includes(name));
});
test('actual synthetic producer to receiver preserves all eight buffers, snapshots, null/zero and escaped cells', t => {
  const f = fixture(t), verified = receiver.verifyBatch(f), result = receiver.receiveBatch(f);
  assert.equal(result.status,'received'); assert.equal(result.rows.races,1); assert.equal(result.rows.tickets,2); assert.equal(result.rows.boats,1);
  const batch = path.join(f.root,'batches',f.statusSha256), receipt = JSON.parse(fs.readFileSync(path.join(batch,'receipt.json')));
  for (const name of receiver.FILES) assert.deepEqual(fs.readFileSync(path.join(batch,name)), verified.buffers[name]);
  assert.equal(receipt.sourceRef,f.sourceRef); assert.equal(receipt.codeRef,f.codeRef); assert.equal(receipt.windowsExcelRefresh,'not_verified');
  assert.equal(receipt.statusSha256,f.statusSha256); assert.equal(receipt.rows.manifest,verified.rows.manifest);
  const boats = receiver.parseCsv(verified.buffers['boats.csv'],'boats')[0];
  assert.deepEqual([boats.boat_no,boats.course,boats.avg_st,boats.current_st,boats.exhibition_st,boats.wind_speed],['1.5','1.5','','0','-0.1','0']);
  const tickets = receiver.parseCsv(verified.buffers['tickets.csv'],'tickets');
  assert.equal(tickets[0].original_category,"'=1+1"); assert.equal(tickets[1].original_ticket,"'=cmd"); assert.equal(tickets[1].original_category,'quote"\nline');
  assert.equal(receiver.parseCsv(verified.buffers['coverage.csv'],'coverage')[0].jcd,'01');
  const before = fs.readFileSync(path.join(f.root,'current.json')); assert.equal(receiver.receiveBatch(f).status,'already_current');
  assert.deepEqual(fs.readFileSync(path.join(f.root,'current.json')), before); assert.deepEqual(JSON.parse(fs.readFileSync(path.join(batch,'receipt.json'))),receipt);
  assert.doesNotMatch(JSON.stringify(receipt), new RegExp(f.area.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
});
test('an external status hash and the exact expected date/source/code/run are mandatory', t => {
  const f = fixture(t);
  for (const changes of [{statusSha256:undefined},{statusSha256:'0'.repeat(64)},{sourceRef:'a'.repeat(40)},{codeRef:'b'.repeat(40)},{date:'20261119'},{date:'20260230'},{runId:'124'},{runAttempt:'1'}]) assert.throws(() => receiver.receiveBatch({...f,...changes}));
  assert.equal(fs.existsSync(f.root),false);
  f.report.status='blocked'; f.report.csvGenerated=false; resign(f); assert.throws(() => receiver.receiveBatch(f),/complete_csv_batch_required/);
});
test('status, CSV and checksum tampering or extra files never create a receiver root', t => {
  const f = fixture(t), csv = path.join(f.inputDir,'races.csv'), original = fs.readFileSync(csv);
  fs.appendFileSync(csv,'x'); assert.throws(() => receiver.receiveBatch(f),/file_bytes_limit|csv_fingerprint_mismatch/); fs.writeFileSync(csv,original);
  fs.appendFileSync(path.join(f.inputDir,'README.txt'),'changed'); assert.throws(() => receiver.receiveBatch(f),/checksum_mismatch/);
  fs.writeFileSync(path.join(f.inputDir,'private.txt'),'private'); assert.throws(() => receiver.receiveBatch(f),/allowlist/); assert.equal(fs.existsSync(f.root),false);
});
test('trusted-hash packages still need a valid CSV schema, CRLF, formula guard, booleans and row counts', t => {
  const f = fixture(t), original = fs.readFileSync(path.join(f.inputDir,'coverage.csv'),'utf8'), report = JSON.parse(JSON.stringify(f.report));
  for (const [transform, pattern] of [[text=>text.replace('"jcd"','"wrong"'),/schema_mismatch/],[text=>text.replaceAll('\r\n','\n'),/crlf/],[text=>text.replace('"01"','"=cmd"'),/formula_guard/],[text=>text.replace('"false"','"0"'),/boolean/]]) {
    f.report=JSON.parse(JSON.stringify(report)); fs.writeFileSync(path.join(f.inputDir,'coverage.csv'),original); changeCsv(f,'coverage.csv',transform); assert.throws(()=>receiver.receiveBatch(f),pattern);
  }
  f.report=report; fs.writeFileSync(path.join(f.inputDir,'coverage.csv'),original); f.report.export.rows.coverage++; resign(f); assert.throws(()=>receiver.receiveBatch(f),/row_count_mismatch/);
  assert.equal(fs.existsSync(f.root),false);
});
test('working-tree code or altered manifest provenance is rejected rather than relabeled committed', t => {
  const f=fixture(t); f.report.wrapperCode.matchesCodeHead=false; resign(f); assert.throws(()=>receiver.receiveBatch(f),/committed_wrapper/);
  f.report.wrapperCode.matchesCodeHead=true; resign(f); changeCsv(f,'manifest.csv',text=>text.replaceAll(f.sourceRef,'a'.repeat(40))); assert.throws(()=>receiver.receiveBatch(f),/manifest_provenance/);
});
test('user folders, source/repository overlap, symlinks, hardlinks and missing bytes are protected', t => {
  const f=fixture(t); fs.mkdirSync(f.root); fs.writeFileSync(path.join(f.root,'user.csv'),'keep');
  assert.throws(()=>receiver.receiveBatch(f),/unmanaged_root/); assert.equal(fs.readFileSync(path.join(f.root,'user.csv'),'utf8'),'keep');
  for (const root of [f.inputDir,path.join(f.inputDir,'nested'),f.repositoryRoot,path.join(f.repositoryRoot,'new-receiver-root'),path.join(__dirname,'test-receive-output')]) assert.throws(()=>receiver.receiveBatch({...f,root}));
  const linked=path.join(f.area,'linked'); fs.symlinkSync(f.inputDir,linked,'dir'); assert.throws(()=>receiver.receiveBatch({...f,inputDir:linked}),/symlink/);
  const parent=path.join(f.area,'linked-parent'); fs.symlinkSync(f.area,parent,'dir'); assert.throws(()=>receiver.receiveBatch({...f,root:path.join(parent,'new-root')}),/symlink/);
  const csv=path.join(f.inputDir,'boats.csv'); fs.linkSync(csv,path.join(f.area,'hardlink.csv')); assert.throws(()=>receiver.receiveBatch({...f,root:path.join(f.area,'new-root')}),/single_link/);
});
test('exclusive lock, altered managed pointer and changed immutable bytes stop without overwriting them', t => {
  const f=fixture(t); receiver.receiveBatch(f); const current=path.join(f.root,'current.json'), before=fs.readFileSync(current), lock=path.join(f.root,'.receive.lock');
  fs.writeFileSync(lock,'another receiver'); assert.throws(()=>receiver.receiveBatch(f),/busy_or_stale_lock/); assert.deepEqual(fs.readFileSync(current),before); fs.unlinkSync(lock);
  fs.writeFileSync(current,'{"user":"keep"}'); assert.throws(()=>receiver.receiveBatch(f),/managed_current/); assert.equal(fs.readFileSync(current,'utf8'),'{"user":"keep"}'); fs.writeFileSync(current,before);
  fs.appendFileSync(path.join(f.root,'batches',f.statusSha256,'races.csv'),'changed'); assert.throws(()=>receiver.receiveBatch(f),/file_bytes_limit|existing_batch_fingerprint/); assert.deepEqual(fs.readFileSync(current),before); assert.equal(fs.existsSync(lock),false);
});
test('an outside pointer replacement during receipt is detected; no pre-unlink or silent overwrite', t => {
  const f=fixture(t), rename=fs.renameSync;
  fs.renameSync=(from,to)=>{ const result=rename(from,to); if(to===path.join(f.root,'batches',f.statusSha256)) fs.writeFileSync(path.join(f.root,'current.json'),'{"user":"keep"}'); return result; };
  try { assert.throws(()=>receiver.receiveBatch(f),/managed_current/); } finally { fs.renameSync=rename; }
  assert.equal(fs.readFileSync(path.join(f.root,'current.json'),'utf8'),'{"user":"keep"}'); assert.equal(fs.existsSync(path.join(f.root,'.receive.lock')),false);
});
test('CLI uses only an explicit extracted directory and safe JSON receipt output', t => {
  const f=fixture(t), argv=['--input-dir',f.inputDir,'--root',f.root,'--status-sha256',f.statusSha256,'--source-ref',f.sourceRef,'--code-ref',f.codeRef,'--date',f.date,'--run-id',f.runId,'--run-attempt',f.runAttempt];
  // The distributed receiver works outside a clone with no sibling dependencies.
  const tools=path.join(f.area,'tools'); fs.mkdirSync(tools); const standalone=path.join(tools,'receive-excel-csv.cjs'); fs.copyFileSync(path.join(__dirname,'receive-excel-csv.cjs'),standalone);
  const result=JSON.parse(execFileSync(process.execPath,[standalone,...argv],{encoding:'utf8'}));
  assert.equal(result.status,'received'); assert.equal(result.targetDate,DATE); assert.equal(result.statusSha256,f.statusSha256);
  assert.throws(()=>execFileSync(process.execPath,[path.join(__dirname,'receive-excel-csv.cjs'),...argv,'--force'],{stdio:'pipe'}),error=>error.status===1);
});
