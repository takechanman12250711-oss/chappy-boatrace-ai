#!/usr/bin/env node
'use strict';

// Offline receipt of an extracted, externally pinned Actions batch. Node 20+,
// standard library only; no network, ZIP extraction, source/export regeneration.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {TextDecoder} = require('node:util');
const VERSION = 'chappy-excel-receipt-v1';
const SOURCE_REPOSITORY = 'takechanman12250711-oss/chappy-boatrace-ai';
const CONTRACT = 'excel-csv-contract-v1-prototype';
// Compatibility boundary, checked against the producer by the fixture suite.
const TABLES = {
  coverage: ['date','jcd','race_no','race_key','schedule_status','schedule_source','schedule_generated_at','snapshot_count','eligible_snapshot_count','canonical_snapshot_id','canonical_exclusion','before_saved','result_status','result_validation_status','result_reason','missing_reason'],
  races: ['snapshot_id','race_key','date','jcd','race_no','source_collection','source_position','canonical','pre_deadline_eligible','exclusion_reason','generation_key','selected_at','source_fetched_at','deadline_at','official_source','result_status','result_validation_status','result_reason','official_trifecta','payout_yen_per_100','result_checked_at','result_url','legacy_ledger_basis_eligible','csv_analysis_eligible','ledger_ticket_count','accounting_kind','source_ref','prediction_source_sha256'],
  tickets: ['snapshot_id','race_key','source_field','original_position','original_category','original_role','original_ticket','original_ticket_sha256','csv_text_escaped','normalized_ticket','ticket_valid','odds','odds_source','odds_fetched_at','accounting_kind'],
  boats: ['snapshot_id','race_key','source_position','boat_no','boat_no_raw','source_kind','course','course_official','avg_st','current_st','exhibition_st','exhibition_st_raw','exhibition_marker','exhibition_time','wind_speed','wave_height','water_temperature','tide_status','source_fetched_at','missing_reason'],
  manifest: ['contract_version','source_repo','source_ref','target_date','exported_at_utc','exporter_code_sha','exporter_code_status','exporter_sha256','population_id','row_kind','item_path','git_blob','sha256','bytes','generated_at','row_count','details_json']
};
const INTEGERS = {coverage: ['race_no','snapshot_count','eligible_snapshot_count'], races: ['race_no','source_position','ledger_ticket_count'], tickets: ['original_position'], boats: ['source_position'], manifest: ['bytes','row_count']};
const NUMBERS = {coverage: [], races: ['payout_yen_per_100'], tickets: ['odds'], boats: ['boat_no','course','avg_st','current_st','exhibition_st','exhibition_time','wind_speed','wave_height','water_temperature'], manifest: []};
const BOOLEANS = {coverage: ['before_saved'], races: ['canonical','pre_deadline_eligible','legacy_ledger_basis_eligible','csv_analysis_eligible'], tickets: ['csv_text_escaped','ticket_valid'], boats: ['course_official'], manifest: []};
const CSV_FILES = Object.keys(TABLES).map(name => name + '.csv').sort();
const FILES = [...CSV_FILES, 'README.txt', 'SHA256SUMS', 'status.json'].sort();
const ROOT_MARKER = JSON.stringify({version: 'chappy-excel-root-v1', sourceRepository: SOURCE_REPOSITORY}) + '\n';
const HASH = /^[a-f0-9]{64}$/, REF = /^[a-f0-9]{40}$/;
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const jsonBytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
function fail(reason) { const error = new Error(reason); error.receiptReason = reason; throw error; }
function check(value, reason) { if (!value) fail(reason); }
function exists(file) { try { fs.lstatSync(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }
const inside = (root, candidate) => candidate === root || candidate.startsWith(root + path.sep);
function noLinks(file) {
  let current = path.resolve(file);
  for (;;) {
    if (exists(current)) check(!fs.lstatSync(current).isSymbolicLink(), 'symlink_or_junction_not_allowed');
    const parent = path.dirname(current); if (parent === current) break; current = parent;
  }
}
function hasGitAncestor(file) {
  let current = path.resolve(file);
  for (;;) {
    if (exists(path.join(current, '.git'))) return true;
    const parent = path.dirname(current); if (parent === current) return false; current = parent;
  }
}
function regularBytes(file, cap) {
  noLinks(file);
  const descriptor = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const stat = fs.fstatSync(descriptor);
    check(stat.isFile() && stat.nlink === 1, 'regular_single_link_file_required');
    check(stat.size <= cap, 'file_bytes_limit');
    // Read at most the original size plus one, even if an outside writer grows
    // the file after fstat. No unbounded readFile on an untrusted descriptor.
    const buffer = Buffer.alloc(stat.size + 1); let length = 0;
    while (length < buffer.length) { const count = fs.readSync(descriptor, buffer, length, buffer.length - length, null); if (!count) break; length += count; }
    check(length === stat.size && length <= cap, 'file_changed_or_bytes_limit');
    return buffer.subarray(0, length);
  } finally { fs.closeSync(descriptor); }
}
function decode(bytes) { try { return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes); } catch { fail('invalid_utf8'); } }
function readJson(bytes) { try { return JSON.parse(decode(bytes)); } catch (error) { if (error.receiptReason) throw error; fail('invalid_json'); } }
function iso(value) { return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value)); }
function validDate(value) {
  check(typeof value === 'string' && /^\d{8}$/.test(value), 'invalid_expected_date');
  const date = new Date(`${value.slice(0,4)}-${value.slice(4,6)}-${value.slice(6,8)}T00:00:00Z`);
  check(Number.isFinite(date.getTime()) && date.toISOString().slice(0,10).replaceAll('-', '') === value, 'invalid_expected_date');
}
function expectedOptions(options) {
  check(HASH.test(options.statusSha256 || ''), 'external_status_sha256_required');
  check(REF.test(options.sourceRef || '') && REF.test(options.codeRef || ''), 'immutable_expected_refs_required');
  check(/^\d+$/.test(options.runId || '') && /^[1-9]\d*$/.test(options.runAttempt || ''), 'expected_run_identity_required');
  validDate(options.date);
}
// Strict producer dialect: BOM, quoted cells, doubled quotes, CRLF records.
// Quoted embedded newlines remain unchanged. Never split a CSV on line breaks.
function parseCsv(bytes, name) {
  check(bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191, 'csv_bom_required');
  const text = decode(bytes.subarray(3)), rows = []; let offset = 0;
  while (offset < text.length) {
    const row = [];
    for (;;) {
      check(text[offset++] === '"', 'csv_quoted_cell_required'); let value = '', closed = false;
      while (offset < text.length) {
        const char = text[offset++];
        if (char !== '"') { value += char; continue; }
        if (text[offset] === '"') { value += '"'; offset++; } else { closed = true; break; }
      }
      check(closed && Buffer.byteLength(value) <= 65537, 'csv_cell_invalid_or_limit'); row.push(value);
      if (text[offset] === ',') { offset++; continue; }
      check(text.slice(offset, offset + 2) === '\r\n', 'csv_crlf_required'); offset += 2; break;
    }
    check(row.length === TABLES[name].length, 'csv_column_count_mismatch'); rows.push(row);
    check(rows.length <= 100001, 'csv_row_limit');
  }
  check(rows.length > 0 && JSON.stringify(rows.shift()) === JSON.stringify(TABLES[name]), 'csv_schema_mismatch');
  return rows.map(values => {
    const row = Object.fromEntries(TABLES[name].map((key, index) => [key, values[index]]));
    for (const [key, value] of Object.entries(row)) {
      const numeric = INTEGERS[name].includes(key) || NUMBERS[name].includes(key);
      const finiteNumber = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value) && Number.isFinite(Number(value));
      if (value && numeric) check(finiteNumber && (!INTEGERS[name].includes(key) || Number.isSafeInteger(Number(value))), 'csv_numeric_value_invalid');
      if (value && BOOLEANS[name].includes(key)) check(value === 'true' || value === 'false', 'csv_boolean_value_invalid');
      if (/^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(value)) check(numeric && finiteNumber, 'csv_formula_guard_missing');
    }
    return row;
  });
}
function verifyBatch(options) {
  expectedOptions(options); noLinks(options.inputDir);
  const source = fs.realpathSync(options.inputDir); check(fs.statSync(source).isDirectory(), 'input_directory_required');
  check(JSON.stringify(fs.readdirSync(source).sort()) === JSON.stringify(FILES), 'extracted_batch_allowlist_mismatch');
  const buffers = {};
  // Pin status before trusting its declarations; the hash must come from outside this folder.
  buffers['status.json'] = regularBytes(path.join(source, 'status.json'), 1024 * 1024);
  check(sha256(buffers['status.json']) === options.statusSha256, 'external_status_sha256_mismatch');
  const status = readJson(buffers['status.json']), exp = status.export;
  check(status.version === 'excel-csv-artifact-v1' && status.status === 'complete' && status.csvGenerated === true && status.reason === '', 'complete_csv_batch_required');
  check(status.sourceRepository === SOURCE_REPOSITORY && status.sourceRef === options.sourceRef && status.targetDate === options.date && exp?.sourceRef === options.sourceRef && exp.date === options.date, 'source_or_date_mismatch');
  check(status.run?.id === options.runId && status.run?.attempt === options.runAttempt, 'run_identity_mismatch');
  check(status.wrapperCode?.path === 'scripts/build-excel-csv-artifact.cjs' && status.wrapperCode.matchesCodeHead === true && status.wrapperCode.codeCommit === options.codeRef && REF.test(status.wrapperCode.gitBlob || '') && HASH.test(status.wrapperCode.sha256 || ''), 'committed_wrapper_required');
  check(exp?.version === CONTRACT && exp.exporterCodeSha === options.codeRef && exp.exporterCodeStatus === 'committed-exporter-and-dependencies' && HASH.test(exp.exporterSha256 || '') && HASH.test(exp.populationId || ''), 'committed_exporter_required');
  check(iso(status.selectedAtUtc) && iso(status.sourceCommittedAt) && iso(status.completedAtUtc) && iso(exp.exportedAt), 'producer_timestamp_invalid');
  check(status.validation?.metadata === 'fixed_blob_and_structure_verified' && status.validation.archive === 'fixed_blob_and_restored_source_verified_by_exporter' && status.validation.csv === 'five_file_hashes_verified', 'producer_validation_missing');
  const inputPaths = {metadata: `data/predictions/source-archives/${options.date}.meta.json`, archive: `data/predictions/source-archives/${options.date}.json.gz`, results: `data/results/${options.date}.json`, schedule: `data/site/days/${options.date}.json`, before: `data/site/before/${options.date}.json`};
  check(JSON.stringify(Object.keys(status.inputs || {}).sort()) === JSON.stringify(Object.keys(inputPaths).sort()), 'producer_inputs_missing');
  for (const [kind, relative] of Object.entries(inputPaths)) {
    const input = status.inputs[kind]; check(input?.path === relative, 'producer_input_path_mismatch');
    if (input.existsAtSourceRef === true) check(input.retrieval === 'fixed_blob_verified' && REF.test(input.gitBlob || '') && HASH.test(input.sha256 || '') && Number.isSafeInteger(input.bytes) && input.bytes >= 0, 'producer_input_validation_missing');
    else check(!['metadata','archive'].includes(kind) && input.existsAtSourceRef === false && input.retrieval === 'absent_at_fixed_ref' && input.gitBlob === null && input.sha256 === null && input.bytes === null, 'producer_input_absence_invalid');
  }
  check(HASH.test(status.metadata?.declaredSourceSha256 || '') && status.metadata.declaredArchiveSha256 === status.inputs.archive.sha256 && Number.isSafeInteger(status.metadata.sourceBytes) && status.metadata.sourceBytes > 0 && status.metadata.archiveBytes === status.inputs.archive.bytes, 'producer_archive_metadata_mismatch');
  check(JSON.stringify(Object.keys(exp.files || {}).sort()) === JSON.stringify(CSV_FILES), 'five_csv_fingerprints_required');
  const tables = {}; let total = 0, rows = 0;
  for (const name of CSV_FILES) {
    const entry = exp.files[name]; check(HASH.test(entry?.sha256 || '') && Number.isSafeInteger(entry.bytes) && entry.bytes > 0 && entry.bytes <= 64 * 1024 * 1024, 'csv_fingerprint_invalid');
    const bytes = regularBytes(path.join(source, name), entry.bytes); total += bytes.length;
    check(total <= 64 * 1024 * 1024 && bytes.length === entry.bytes && sha256(bytes) === entry.sha256, 'csv_fingerprint_mismatch');
    buffers[name] = bytes; const table = name.slice(0, -4); tables[table] = parseCsv(bytes, table);
    if (table !== 'manifest') { rows += tables[table].length; check(Number.isSafeInteger(exp.rows?.[table]) && exp.rows[table] === tables[table].length, 'csv_row_count_mismatch'); }
  }
  check(total === exp.totalBytes && rows <= 100000 && JSON.stringify(Object.keys(exp.rows || {}).sort()) === JSON.stringify(['boats','coverage','races','tickets']), 'csv_totals_mismatch');
  for (const row of tables.manifest) for (const [key, value] of Object.entries({contract_version: CONTRACT, source_repo: SOURCE_REPOSITORY, source_ref: options.sourceRef, target_date: options.date, exporter_code_sha: options.codeRef, exporter_code_status: exp.exporterCodeStatus, exporter_sha256: exp.exporterSha256, population_id: exp.populationId, exported_at_utc: exp.exportedAt})) check(row[key] === value, 'manifest_provenance_mismatch');
  const outputs = tables.manifest.filter(row => row.row_kind === 'output');
  check(outputs.length === 4 && new Set(outputs.map(row => row.item_path)).size === 4, 'manifest_outputs_mismatch');
  for (const row of outputs) {
    const descriptor = exp.files[row.item_path]; check(descriptor && row.item_path !== 'manifest.csv' && row.sha256 === descriptor.sha256 && Number(row.bytes) === descriptor.bytes && Number(row.row_count) === tables[row.item_path.slice(0,-4)].length, 'manifest_output_mismatch');
  }
  for (const row of [...tables.coverage, ...tables.races]) check(row.date === options.date, 'csv_row_date_mismatch');
  for (const row of tables.races) check(row.source_ref === options.sourceRef && row.prediction_source_sha256 === status.metadata.declaredSourceSha256 && row.accounting_kind === 'model-input-not-actual-purchase', 'csv_row_provenance_mismatch');
  for (const row of tables.tickets) check(row.accounting_kind === 'model-input-not-actual-purchase', 'csv_accounting_kind_mismatch');
  buffers['README.txt'] = regularBytes(path.join(source, 'README.txt'), 16 * 1024);
  buffers.SHA256SUMS = regularBytes(path.join(source, 'SHA256SUMS'), 8192);
  const sums = decode(buffers.SHA256SUMS), lines = sums.split('\n'); check(lines.pop() === '' && lines.length === FILES.length - 1, 'checksum_list_invalid');
  const summed = new Set();
  for (const line of lines) {
    const match = line.match(/^([a-f0-9]{64})  ([a-zA-Z0-9_.]+)$/); check(match && match[2] !== 'SHA256SUMS' && buffers[match[2]] && !summed.has(match[2]), 'checksum_list_invalid');
    check(sha256(buffers[match[2]]) === match[1], 'checksum_mismatch'); summed.add(match[2]);
  }
  return {source, buffers, status, rows: Object.fromEntries(Object.entries(tables).map(([key, value]) => [key, value.length]))};
}
function managedRoot(root) {
  check(fs.lstatSync(root).isDirectory(), 'managed_root_directory_required');
  const allowed = ['.chappy-excel-root.json','.receive.lock','batches','current.json'];
  check(fs.readdirSync(root).every(name => allowed.includes(name)), 'unmanaged_root_entries');
  check(regularBytes(path.join(root, '.chappy-excel-root.json'), 1024).toString() === ROOT_MARKER, 'managed_root_marker_required');
  const batches = path.join(root, 'batches'); noLinks(batches); check(fs.lstatSync(batches).isDirectory(), 'managed_batches_directory_required');
  if (exists(path.join(root, 'current.json'))) {
    const current = readJson(regularBytes(path.join(root, 'current.json'), 65536));
    check(current.version === 'chappy-excel-current-v1' && current.sourceRepository === SOURCE_REPOSITORY && HASH.test(current.batchId || '') && current.statusSha256 === current.batchId, 'managed_current_required');
  }
}
function receiveBatch(options) {
  const verified = verifyBatch(options), requested = path.resolve(options.root); noLinks(requested);
  const parent = fs.realpathSync(path.dirname(requested)), root = path.join(parent, path.basename(requested));
  check(!hasGitAncestor(root) && !inside(root, fs.realpathSync(__filename)) && !inside(verified.source, root) && !inside(root, verified.source), 'receiver_root_overlap');
  if (!exists(root)) {
    fs.mkdirSync(root, {mode: 0o700});
    fs.writeFileSync(path.join(root, '.chappy-excel-root.json'), ROOT_MARKER, {flag: 'wx', mode: 0o600});
    fs.mkdirSync(path.join(root, 'batches'), {mode: 0o700});
  }
  managedRoot(root);
  const lock = path.join(root, '.receive.lock'); let lockDescriptor;
  try { lockDescriptor = fs.openSync(lock, 'wx', 0o600); } catch (error) { if (error.code === 'EEXIST') fail('receiver_busy_or_stale_lock'); throw error; }
  let stage, pointerTemporary;
  try {
    // The exclusive lock belongs to this invocation. No forced/stale-lock removal.
    managedRoot(root); const batchId = options.statusSha256, batch = path.join(root, 'batches', batchId);
    const current = path.join(root, 'current.json');
    const previousPointer = exists(current) ? regularBytes(current, 65536) : null;
    const exp = verified.status.export;
    const identity = {version: VERSION, batchId, statusSha256: batchId, sourceRepository: SOURCE_REPOSITORY, sourceRef: options.sourceRef, codeRef: options.codeRef, targetDate: options.date, run: {id: options.runId, attempt: options.runAttempt}, exportedAtUtc: exp.exportedAt, rows: verified.rows, files: exp.files};
    let receipt, receiptBytes;
    if (exists(batch)) {
      noLinks(batch); check(fs.lstatSync(batch).isDirectory() && JSON.stringify(fs.readdirSync(batch).sort()) === JSON.stringify([...FILES, 'receipt.json'].sort()), 'existing_batch_invalid');
      for (const name of FILES) check(regularBytes(path.join(batch, name), verified.buffers[name].length).equals(verified.buffers[name]), 'existing_batch_fingerprint_mismatch');
      receiptBytes = regularBytes(path.join(batch, 'receipt.json'), 65536); receipt = readJson(receiptBytes);
      for (const [key, value] of Object.entries(identity)) check(JSON.stringify(receipt[key]) === JSON.stringify(value), 'existing_receipt_mismatch');
      check(iso(receipt.receivedAtUtc) && HASH.test(receipt.receiverSha256 || ''), 'existing_receipt_invalid');
    } else {
      receipt = {...identity, receivedAtUtc: new Date().toISOString(), receiverSha256: sha256(fs.readFileSync(__filename)), verification: 'external-status-sha256-and-unchanged-eight-file-batch', windowsExcelRefresh: 'not_verified'};
      receiptBytes = jsonBytes(receipt); stage = fs.mkdtempSync(path.join(root, 'batches', '.receive-'));
      for (const name of FILES) fs.writeFileSync(path.join(stage, name), verified.buffers[name], {flag: 'wx', mode: 0o600});
      fs.writeFileSync(path.join(stage, 'receipt.json'), receiptBytes, {flag: 'wx', mode: 0o600});
      check(!exists(batch), 'batch_appeared_during_receive'); fs.renameSync(stage, batch); stage = undefined;
    }
    const pointer = {...identity, version: 'chappy-excel-current-v1', receivedAtUtc: receipt.receivedAtUtc, receiptSha256: sha256(receiptBytes)};
    const pointerBytes = jsonBytes(pointer);
    managedRoot(root);
    const currentPointer = exists(current) ? regularBytes(current, 65536) : null;
    check(previousPointer === null ? currentPointer === null : currentPointer !== null && currentPointer.equals(previousPointer), 'managed_pointer_changed_during_receive');
    if (currentPointer?.equals(pointerBytes)) return {...pointer, status: 'already_current'};
    pointerTemporary = path.join(root, `.current-${crypto.randomBytes(16).toString('hex')}.tmp`);
    fs.writeFileSync(pointerTemporary, pointerBytes, {flag: 'wx', mode: 0o600});
    // Replace only this tool's managed pointer; never unlink the previous one first.
    fs.renameSync(pointerTemporary, current); pointerTemporary = undefined;
    return {...pointer, status: 'received'};
  } finally {
    if (stage) fs.rmSync(stage, {recursive: true, force: true});
    if (pointerTemporary) fs.rmSync(pointerTemporary, {force: true});
    fs.closeSync(lockDescriptor); fs.unlinkSync(lock);
  }
}
function main(argv = process.argv.slice(2)) {
  const names = {'--input-dir':'inputDir','--root':'root','--status-sha256':'statusSha256','--source-ref':'sourceRef','--code-ref':'codeRef','--date':'date','--run-id':'runId','--run-attempt':'runAttempt'}, options = {};
  for (let i = 0; i < argv.length; i++) { const key = names[argv[i]]; check(key && options[key] === undefined && argv[i+1] && !argv[i+1].startsWith('--'), 'invalid_or_duplicate_argument'); options[key] = argv[++i]; }
  for (const key of Object.values(names)) check(typeof options[key] === 'string' && options[key], 'required_argument_' + key);
  const result = receiveBatch(options); process.stdout.write(JSON.stringify(result) + '\n'); return result;
}
if (require.main === module) { try { main(); } catch (error) { console.error('EXCEL_CSV_RECEIVE_FAILED: ' + (error.receiptReason || 'io_or_receipt_failure')); process.exitCode = 1; } }
module.exports = {VERSION, SOURCE_REPOSITORY, CONTRACT, TABLES, INTEGERS, NUMBERS, BOOLEANS, FILES, ROOT_MARKER, sha256, parseCsv, verifyBatch, receiveBatch, main};
