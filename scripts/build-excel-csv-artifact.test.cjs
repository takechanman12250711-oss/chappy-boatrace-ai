'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const {execFileSync} = require('node:child_process');
const artifact = require('./build-excel-csv-artifact.cjs');
const exporter = require('./export-excel-csv.cjs');
const archive = require('./daily-prediction-source-archive');
const DATE = '20261120', NOW = '2026-11-21T01:00:00.000Z';
const CODE = ['scripts/build-excel-csv-artifact.cjs', 'scripts/export-excel-csv.cjs','scripts/excel-csv-stream-source.cjs', 'scripts/daily-prediction-source-archive.js',
  'scripts/analysis-input-contract.js', 'scripts/build-continuous-performance-ledger.cjs', 'scripts/report-input-projection.cjs',
  'scripts/final-ticket-candidate-evaluator.cjs', 'js/prediction-calibration.js'];
function fixture(t, {omit = [], changeMetadata = () => {}, wrapperTracked = true} = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'excel-artifact-test-')), repositoryRoot = path.join(root, 'repo');
  t.after(() => fs.rmSync(root, {recursive: true, force: true})); fs.mkdirSync(repositoryRoot);
  const prediction = {raceKey: `${DATE}-01-1`, date: DATE, jcd: '01', raceNo: 1, selectedAt: '2026-11-20T01:00:00Z', deadlineAt: '2026-11-20T02:00:00Z', prediction: {
    practicalTickets: [{ticket: '1-2-3', category: '本線'}], preRaceConditions: {schemaVersion: 4, source: 'boatrace-official', sourceTiming: 'pre_deadline', officialResultUsed: false,
      sourceFetchedAt: '2026-11-20T00:59:59Z', boats: [{boatNo: 1, avgST: null, exhibitionST: 0.12, exhibitionTime: 6.75}], weather: {windSpeed: 0}}}};
  const raw = Buffer.from(JSON.stringify({date: DATE, updatedAt: '2026-11-20T02:00:00Z', predictions: [prediction]})), compressed = zlib.gzipSync(raw);
  const metadata = archive.metadataFor({date: DATE, raw, archive: compressed, parsed: JSON.parse(raw), generatedAt: NOW}); changeMetadata(metadata);
  const paths = artifact.sourcePaths(DATE), files = {metadata: Buffer.from(JSON.stringify(metadata)), archive: compressed,
    results: Buffer.from(JSON.stringify({date: DATE, collectedAt: '2026-11-20T03:00:00Z', races: [{date: DATE, jcd: '01', raceNo: 1, source: 'boatrace-official', status: 'not_finished', resultAvailable: false,
      checkedAt: '2026-11-20T03:00:00Z', resultUrl: `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${DATE}&jcd=01&rno=1`}]})),
    schedule: Buffer.from(JSON.stringify({date: DATE, generatedAt: '2026-11-20T00:00:00Z', venues: [{jcd: '01', races: [{raceNo: 1, deadline: '11:00'}]}]})),
    before: Buffer.from(JSON.stringify({date: DATE, generatedAt: '2026-11-20T00:30:00Z', races: {}}))};
  for (const [kind, bytes] of Object.entries(files)) if (!omit.includes(kind)) {
    const target = path.join(repositoryRoot, paths[kind]); fs.mkdirSync(path.dirname(target), {recursive: true}); fs.writeFileSync(target, bytes);
  }
  for (const name of CODE) if (wrapperTracked || name !== CODE[0]) {
    const target = path.join(repositoryRoot, name); fs.mkdirSync(path.dirname(target), {recursive: true}); fs.copyFileSync(path.join(__dirname, '..', name), target);
  }
  fs.writeFileSync(path.join(repositoryRoot, 'unrelated-private.csv'), 'NEVER EXPORT THIS FILE');
  const git = args => execFileSync('git', ['-C', repositoryRoot, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']});
  git(['init', '-q']); git(['remote', 'add', 'origin', 'https://github.com/' + exporter.SOURCE_REPOSITORY + '.git']);
  const commit = () => { git(['add', '.']); git(['-c', 'user.name=CSV Fixture', '-c', 'user.email=fixture@example.test', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'synthetic fixture']); return git(['rev-parse', 'HEAD']).trim(); };
  const sourceRef = commit();
  return {root, repositoryRoot, sourceRef, output: path.join(root, 'artifact'), now: NOW, runId: '123', runAttempt: '2', git, commit, paths, files};
}
function checkPackage(f, report) {
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.output, 'status.json'))), report);
  const names = fs.readdirSync(f.output).sort();
  assert.deepEqual(names, [...(report.csvGenerated ? artifact.CSV_FILES : []), 'README.txt', 'SHA256SUMS', 'status.json'].sort());
  for (const line of fs.readFileSync(path.join(f.output, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
    const [hash, name] = line.split('  '); assert.equal(exporter.sha256(fs.readFileSync(path.join(f.output, name))), hash);
  }
  assert.equal(fs.readdirSync(f.root).some(name => name.startsWith('.excel-artifact-')), false);
}
test('JST previous calendar day is selected once across midnight, year and leap boundaries', () => {
  assert.equal(artifact.previousJstDate('2026-11-21T14:59:59.999Z'), '20261120');
  assert.equal(artifact.previousJstDate('2026-11-21T15:00:00.000Z'), '20261121');
  assert.equal(artifact.previousJstDate('2027-01-01T00:00:00.000Z'), '20261231');
  assert.equal(artifact.previousJstDate('2024-03-01T00:00:00.000Z'), '20240229');
  for (const now of ['2026-02-30T00:00:00.000Z', '2026-11-21', '2026-11-21T00:00:00+09:00']) assert.throws(() => artifact.previousJstDate(now), /invalid_selection_time/);
});
test('a complete fixed snapshot produces only five CSVs and verifiable derived receipts', t => {
  const f = fixture(t), before = f.git(['status', '--porcelain']), hashes = Object.fromEntries(Object.entries(f.paths).map(([k, p]) => [k, exporter.sha256(fs.readFileSync(path.join(f.repositoryRoot, p)))]));
  const report = artifact.buildArtifact(f); assert.equal(report.status, 'complete'); assert.equal(report.csvGenerated, true); assert.equal(report.targetDate, DATE);
  assert.equal(report.export.sourceRef, f.sourceRef); assert.equal(report.export.exporterCodeSha, f.sourceRef); assert.equal(report.wrapperCode.codeCommit, f.sourceRef);
  assert.deepEqual(report.run, {id: '123', attempt: '2'}); assert.equal(report.export.rows.races, 1); assert.equal(report.export.rows.tickets, 1);
  assert.equal(report.validation.archive, 'fixed_blob_and_restored_source_verified_by_exporter');
  assert.ok(Object.values(report.inputs).every(row => row.retrieval === 'fixed_blob_verified'));
  checkPackage(f, report); assert.equal(f.git(['status', '--porcelain']), before);
  for (const [kind, relative] of Object.entries(f.paths)) assert.equal(exporter.sha256(fs.readFileSync(path.join(f.repositoryRoot, relative))), hashes[kind]);
  assert.ok(!fs.readFileSync(path.join(f.output, 'status.json'), 'utf8').includes('NEVER EXPORT'));
  assert.ok(!fs.readFileSync(path.join(f.output, 'status.json'), 'utf8').includes(f.root));
  assert.match(fs.readFileSync(path.join(f.output, 'races.csv'), 'utf8'), /pending/);
});
test('CLI logs the exact packaged status SHA256 as an external receipt anchor', t => {
  const f = fixture(t);
  const output = execFileSync(process.execPath, [path.join(__dirname,'build-excel-csv-artifact.cjs'),'--repository-root',f.repositoryRoot,'--source-ref',f.sourceRef,'--output',f.output,'--now',f.now,'--run-id',f.runId,'--run-attempt',f.runAttempt], {encoding:'utf8'});
  const logged = JSON.parse(output);
  assert.equal(logged.status,'complete'); assert.equal(logged.csvGenerated,true);
  assert.equal(logged.statusSha256,exporter.sha256(fs.readFileSync(path.join(f.output,'status.json'))));
  assert.doesNotMatch(output,/unrelated-private|fixture@example|repo\/|artifact-test-/);
});
test('data ref remains fixed when HEAD and working-tree results have changed', t => {
  const f = fixture(t), sourceRef = f.sourceRef, resultFile = path.join(f.repositoryRoot, f.paths.results);
  fs.writeFileSync(resultFile, JSON.stringify({date: DATE, races: []})); const nextHead = f.commit(); fs.writeFileSync(resultFile, 'uncommitted invalid JSON');
  const report = artifact.buildArtifact(f); assert.equal(report.status, 'complete'); assert.equal(report.sourceRef, sourceRef);
  assert.equal(report.export.exporterCodeSha, nextHead); assert.equal(report.wrapperCode.codeCommit, nextHead);
  assert.equal(report.inputs.results.sha256, exporter.sha256(f.files.results)); assert.equal(fs.readFileSync(resultFile, 'utf8'), 'uncommitted invalid JSON');
  checkPackage(f, report);
});
test('optional fixed-ref absences stay absent in the receipt and manifest without filling zeroes', t => {
  const f = fixture(t, {omit: ['results', 'schedule', 'before']}), report = artifact.buildArtifact(f);
  assert.equal(report.status, 'complete');
  for (const kind of ['results', 'schedule', 'before']) assert.deepEqual([report.inputs[kind].existsAtSourceRef, report.inputs[kind].retrieval, report.inputs[kind].bytes], [false, 'absent_at_fixed_ref', null]);
  const manifest = fs.readFileSync(path.join(f.output, 'manifest.csv'), 'utf8'); assert.match(manifest, /source_absent_at_fixed_ref/);
  assert.match(fs.readFileSync(path.join(f.output, 'coverage.csv'), 'utf8'), /unknown_schedule/); checkPackage(f, report);
});
test('an oversized source declaration blocks before retrieving or inflating the archive and CLI exits one', t => {
  const f = fixture(t, {changeMetadata: meta => { meta.sourceBytes = exporter.LIMITS.sourceBytes + 1; }});
  const archiveBlob = f.git(['rev-parse', `${f.sourceRef}:${f.paths.archive}`]).trim();
  fs.unlinkSync(path.join(f.repositoryRoot, '.git', 'objects', archiveBlob.slice(0, 2), archiveBlob.slice(2)));
  const originalInflate = zlib.gunzipSync; let inflates = 0; zlib.gunzipSync = () => { inflates++; throw Error('must not inflate'); };
  let report; try { report = artifact.buildArtifact(f); } finally { zlib.gunzipSync = originalInflate; }
  assert.equal(inflates, 0); assert.equal(report.reason, 'source_bytes_limit'); assert.equal(report.csvGenerated, false);
  assert.equal(report.inputs.archive.retrieval, 'not_retrieved'); assert.equal(report.inputs.archive.bytes, null); assert.equal(report.validation.archive, 'not_checked');
  assert.equal(report.metadata.sourceBytes, exporter.LIMITS.sourceBytes + 1); assert.equal(report.export, null); checkPackage(f, report);
  assert.throws(() => execFileSync(process.execPath, [path.join(__dirname, 'build-excel-csv-artifact.cjs'), '--repository-root', f.repositoryRoot, '--source-ref', f.sourceRef, '--output', path.join(f.root, 'cli-blocked'), '--now', NOW], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}), error => {
    assert.equal(error.status, 1); assert.equal(JSON.parse(error.stdout).reason, 'source_bytes_limit'); return true;
  });
});
test('missing requested-day archive never falls back to another saved date', t => {
  const f = fixture(t), report = artifact.buildArtifact({...f, now: '2026-11-23T01:00:00.000Z'});
  assert.equal(report.targetDate, '20261122'); assert.equal(report.reason, 'archive_source_absent'); assert.equal(report.csvGenerated, false);
  assert.ok(Object.values(report.inputs).every(row => !row.existsAtSourceRef)); checkPackage(f, report);
});
test('export validation failure publishes diagnostic-only status with no partial CSV', t => {
  const f = fixture(t, {changeMetadata: meta => { meta.sourceSha256 = '0'.repeat(64); }}), report = artifact.buildArtifact(f);
  assert.equal(report.status, 'blocked'); assert.equal(report.reason, 'stream_source_fingerprint_mismatch'); assert.equal(report.export, null); assert.equal(report.csvGenerated, false); checkPackage(f, report);
});
test('working-tree wrapper is distinguished from committed exporter dependencies', t => {
  const f = fixture(t, {wrapperTracked: false}), report = artifact.buildArtifact(f);
  assert.equal(report.status, 'complete'); assert.equal(report.export.exporterCodeSha, f.sourceRef);
  assert.equal(report.wrapperCode.matchesCodeHead, false); assert.equal(report.wrapperCode.codeCommit, null); assert.match(report.wrapperCode.sha256, /^[a-f0-9]{64}$/); checkPackage(f, report);
});
test('invalid refs, foreign origins, existing outputs and repository outputs cannot overwrite sources', t => {
  const f = fixture(t); assert.throws(() => artifact.buildArtifact({...f, sourceRef: 'main'}), /immutable/);
  assert.throws(() => artifact.buildArtifact({...f, output: path.join(f.repositoryRoot, 'out')}), /outside_repository/);
  fs.mkdirSync(f.output); fs.writeFileSync(path.join(f.output, 'sentinel'), 'keep'); assert.throws(() => artifact.buildArtifact(f), /new_output/); assert.equal(fs.readFileSync(path.join(f.output, 'sentinel'), 'utf8'), 'keep');
  f.git(['remote', 'set-url', 'origin', 'https://github.com/example/foreign.git']);
  const report = artifact.buildArtifact({...f, output: path.join(f.root, 'foreign')}); assert.equal(report.reason, 'unexpected_source_repository'); assert.equal(report.csvGenerated, false);
});
