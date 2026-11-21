#!/usr/bin/env node
'use strict';

// Reuse the offline exporter on one immutable public Git snapshot. No collection,
// source writes, retries, fallback dates, publication, or performance calculation.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const exporter = require('./export-excel-csv.cjs');
const archive = require('./daily-prediction-source-archive');

const VERSION = 'excel-csv-artifact-v1';
const CSV_FILES = ['boats.csv', 'coverage.csv', 'manifest.csv', 'races.csv', 'tickets.csv'];
const inside = (root, candidate) => candidate === root || candidate.startsWith(root + path.sep);
const exists = value => { try { fs.lstatSync(value); return true; } catch (e) { if (e.code === 'ENOENT') return false; throw e; } };
function fail(reason) { const error = new Error(reason); error.artifactReason = reason; throw error; }
function git(repositoryRoot, args, {binary = false, cap = 1024 * 1024, retrieve = false} = {}) {
  return execFileSync('git', ['-C', repositoryRoot, ...args], {
    encoding: binary ? null : 'utf8', maxBuffer: cap, stdio: ['ignore', 'pipe', 'pipe'],
    env: {...process.env, GIT_NO_LAZY_FETCH: retrieve ? '0' : '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0'}
  });
}
function previousJstDate(now) {
  if (typeof now !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(now)) fail('invalid_selection_time');
  const instant = new Date(now);
  if (!Number.isFinite(instant.getTime()) || instant.toISOString() !== now) fail('invalid_selection_time');
  return exporter.validDate(new Date(instant.getTime() + 9 * 3600000 - 86400000).toISOString().slice(0, 10).replace(/-/g, ''));
}
function sourcePaths(date) {
  return {metadata: `data/predictions/source-archives/${date}.meta.json`, archive: `data/predictions/source-archives/${date}.json.gz`,
    results: `data/results/${date}.json`, schedule: `data/site/days/${date}.json`, before: `data/site/before/${date}.json`};
}
function entry(repositoryRoot, ref, relative) {
  const line = git(repositoryRoot, ['ls-tree', '-z', ref, '--', relative]);
  if (!line) return null;
  const match = line.match(/^100644 blob ([a-f0-9]{40})\t([^\0]+)\0$/);
  if (!match || match[2] !== relative) fail('unsupported_source_entry');
  return match[1];
}
function readBlob(repositoryRoot, descriptor, cap) {
  const size = Number(git(repositoryRoot, ['cat-file', '-s', descriptor.gitBlob], {retrieve: true}).trim());
  if (!Number.isSafeInteger(size) || size < 0 || size > cap) fail('input_bytes_limit');
  const bytes = git(repositoryRoot, ['cat-file', 'blob', descriptor.gitBlob], {binary: true, cap: cap + 1, retrieve: true});
  if (bytes.length !== size || exporter.gitBlob(bytes) !== descriptor.gitBlob) fail('input_blob_mismatch');
  Object.assign(descriptor, {bytes: bytes.length, sha256: exporter.sha256(bytes), retrieval: 'fixed_blob_verified'});
  return bytes;
}
function buildArtifact({repositoryRoot, sourceRef, output, now = new Date().toISOString(), runId = '', runAttempt = ''}) {
  const date = previousJstDate(now);
  if (!/^[a-f0-9]{40}$/.test(sourceRef || '')) fail('immutable_source_ref_required');
  if ((runId && !/^\d+$/.test(runId)) || (runAttempt && !/^[1-9]\d*$/.test(runAttempt))) fail('invalid_run_identity');
  const repository = fs.realpathSync(repositoryRoot), requested = path.resolve(output);
  const parent = fs.realpathSync(path.dirname(requested)), target = path.join(parent, path.basename(requested));
  if (inside(repository, parent) || inside(fs.realpathSync(path.join(__dirname, '..')), parent) || exists(target)) fail('new_output_outside_repository_required');
  const work = fs.mkdtempSync(path.join(parent, '.excel-artifact-'));
  fs.chmodSync(work, 0o700);
  const inputRoot = path.join(work, 'input'), artifactRoot = path.join(work, 'artifact'), csvRoot = path.join(work, 'csv');
  fs.mkdirSync(inputRoot, {mode: 0o700}); fs.mkdirSync(artifactRoot, {mode: 0o700});
  const report = {version: VERSION, status: 'blocked', reason: '', csvGenerated: false, targetDate: date,
    datePolicy: 'previous-calendar-day-Asia/Tokyo-at-selection-time', selectedAtUtc: now,
    sourceRepository: exporter.SOURCE_REPOSITORY, sourceRef, sourceCommittedAt: '',
    run: {id: runId || null, attempt: runAttempt || null}, inputs: {},
    limits: {sourceBytes: exporter.LIMITS.sourceBytes, archiveBytes: exporter.LIMITS.archiveBytes, jsonBytes: exporter.LIMITS.jsonBytes, metadataBytes: exporter.LIMITS.metadataBytes, recordBytes: exporter.LIMITS.recordBytes, projectionBytes: exporter.LIMITS.projectionBytes, depth: exporter.LIMITS.depth},
    metadata: null, validation: {metadata: 'not_checked', archive: 'not_checked', csv: 'not_generated'},
    wrapperCode: null, export: null};
  try {
    try {
      const origin = git(repository, ['remote', 'get-url', 'origin']).trim().replace(/\.git$/, '');
      if (!['https://github.com/' + exporter.SOURCE_REPOSITORY, 'git@github.com:' + exporter.SOURCE_REPOSITORY].includes(origin)) fail('unexpected_source_repository');
      if (git(repository, ['cat-file', '-t', sourceRef]).trim() !== 'commit') fail('source_ref_not_local_commit');
      report.sourceCommittedAt = git(repository, ['show', '-s', '--format=%cI', sourceRef]).trim();
      const codeHead = git(repository, ['rev-parse', 'HEAD']).trim(), wrapper = fs.readFileSync(__filename);
      const wrapperBlob = exporter.gitBlob(wrapper), wrapperMatches = entry(repository, codeHead, 'scripts/build-excel-csv-artifact.cjs') === wrapperBlob;
      report.wrapperCode = {path: 'scripts/build-excel-csv-artifact.cjs', sha256: exporter.sha256(wrapper), gitBlob: wrapperBlob,
        matchesCodeHead: wrapperMatches, codeCommit: wrapperMatches ? codeHead : null};
      // Tree metadata only: do not retrieve a gzip blob just to inspect its size.
      for (const [kind, relative] of Object.entries(sourcePaths(date))) {
        const blob = entry(repository, sourceRef, relative);
        report.inputs[kind] = {path: relative, existsAtSourceRef: Boolean(blob), gitBlob: blob, bytes: null, sha256: null,
          retrieval: blob ? 'not_retrieved' : 'absent_at_fixed_ref'};
      }
      if (!report.inputs.metadata.existsAtSourceRef || !report.inputs.archive.existsAtSourceRef) fail('archive_source_absent');
      const metadataBytes = readBlob(repository, report.inputs.metadata, exporter.LIMITS.metadataBytes);
      const metadata = archive.validateMetadata(JSON.parse(metadataBytes.toString('utf8')), date);
      report.metadata = {sourceBytes: metadata.sourceBytes, archiveBytes: metadata.archiveBytes,
        generatedAt: metadata.generatedAt || null, sourceUpdatedAt: metadata.sourceUpdatedAt || null,
        declaredSourceSha256: metadata.sourceSha256, declaredArchiveSha256: metadata.archiveSha256};
      report.validation.metadata = 'fixed_blob_and_structure_verified';
      if (metadata.sourceBytes > exporter.LIMITS.sourceBytes) fail('source_bytes_limit');
      if (metadata.archiveBytes > exporter.LIMITS.archiveBytes) fail('archive_bytes_limit');
      for (const [kind, descriptor] of Object.entries(report.inputs)) {
        if (!descriptor.existsAtSourceRef) continue;
        const bytes = kind === 'metadata' ? metadataBytes : readBlob(repository, descriptor, kind === 'archive' ? exporter.LIMITS.archiveBytes : exporter.LIMITS.jsonBytes);
        const file = path.join(inputRoot, descriptor.path);
        fs.mkdirSync(path.dirname(file), {recursive: true, mode: 0o700}); fs.writeFileSync(file, bytes, {flag: 'wx', mode: 0o400});
      }
      const result = exporter.exportBatch({repositoryRoot: repository, inputRoot, sourceRef, date, output: csvRoot, exportedAt: new Date().toISOString(), auditRecords: true});
      if (JSON.stringify(Object.keys(result.files).sort()) !== JSON.stringify(CSV_FILES)) fail('unexpected_export_files');
      for (const name of CSV_FILES) {
        const bytes = fs.readFileSync(path.join(csvRoot, name)), expected = result.files[name];
        if (bytes.length !== expected.bytes || exporter.sha256(bytes) !== expected.sha256) fail('export_fingerprint_mismatch');
      }
      for (const name of CSV_FILES) fs.copyFileSync(path.join(csvRoot, name), path.join(artifactRoot, name), fs.constants.COPYFILE_EXCL);
      const {output: ignoredTemporaryPath, ...summary} = result;
      report.export = summary; report.status = 'complete'; report.csvGenerated = true;
      report.validation.archive = 'fixed_blob_and_restored_source_verified_by_exporter'; report.validation.csv = 'five_file_hashes_verified';
    } catch (error) {
      // A blocked artifact is a diagnostic, never a partial/successful CSV batch.
      for (const name of fs.readdirSync(artifactRoot)) fs.rmSync(path.join(artifactRoot, name), {recursive: true, force: true});
      report.reason = error.artifactReason || 'source_or_export_validation_failed';
      report.status = 'blocked'; report.csvGenerated = false; report.export = null;
      report.validation.csv = 'not_generated';
    }
    report.completedAtUtc = new Date().toISOString();
    fs.writeFileSync(path.join(artifactRoot, 'status.json'), JSON.stringify(report, null, 2) + '\n', {flag: 'wx', mode: 0o600});
    fs.writeFileSync(path.join(artifactRoot, 'README.txt'), report.csvGenerated
      ? 'CSV generated from one fixed public Git snapshot. Read status.json and manifest.csv before import.\nMissing/pending/review rows are not losses or actual purchases. Different runs for the same date are snapshots, not additive populations.\nCheck SHA256SUMS after download. Windows/Excel refresh and delivery are not verified by this artifact.\n'
      : 'BLOCKED: no CSV was generated. This artifact contains diagnostics only; it does not prove an export or Excel update succeeded.\nRead status.json for the fixed source ref, target date, reason and unverified inputs. No fallback date or source regeneration was used.\n', {flag: 'wx', mode: 0o600});
    const names = fs.readdirSync(artifactRoot).sort();
    fs.writeFileSync(path.join(artifactRoot, 'SHA256SUMS'), names.map(name => `${exporter.sha256(fs.readFileSync(path.join(artifactRoot, name)))}  ${name}\n`).join(''), {flag: 'wx', mode: 0o600});
    if (exists(target)) fail('output_appeared_during_export');
    fs.renameSync(artifactRoot, target);
    return report;
  } finally { fs.rmSync(work, {recursive: true, force: true}); }
}
function main(argv = process.argv.slice(2)) {
  const names = {'--repository-root': 'repositoryRoot', '--source-ref': 'sourceRef', '--output': 'output', '--now': 'now', '--run-id': 'runId', '--run-attempt': 'runAttempt'}, options = {};
  for (let i = 0; i < argv.length; i++) {
    const key = names[argv[i]];
    if (!key || options[key] !== undefined || !argv[i + 1] || argv[i + 1].startsWith('--')) fail('invalid_or_duplicate_argument');
    options[key] = argv[++i];
  }
  for (const key of ['repositoryRoot', 'sourceRef', 'output']) if (!options[key]) fail('required_argument_' + key);
  const report = buildArtifact(options);
  // External trust anchor for the offline receiver. Do not copy the expected
  // value out of the downloaded status/SHA256SUMS that it is meant to verify.
  const statusSha256 = exporter.sha256(fs.readFileSync(path.join(options.output, 'status.json')));
  process.stdout.write(JSON.stringify({status: report.status, reason: report.reason, targetDate: report.targetDate, sourceRef: report.sourceRef, csvGenerated: report.csvGenerated, statusSha256}) + '\n');
  if (!report.csvGenerated) process.exitCode = 1;
  return report;
}
if (require.main === module) { try { main(); } catch (error) { console.error('EXCEL_CSV_ARTIFACT_FAILED: ' + (error.artifactReason || 'artifact_failed')); process.exitCode = 1; } }
module.exports = {VERSION, CSV_FILES, previousJstDate, sourcePaths, buildArtifact, main};
