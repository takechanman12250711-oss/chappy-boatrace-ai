#!/usr/bin/env node
'use strict';

// Offline validation/copy of the separate, already generated weekly bundle.
// Never collects, regenerates weekly statistics, follows report links or runs M.
const fs = require('node:fs');
const path = require('node:path');
const {TextDecoder} = require('node:util');
const weekly = require('./export-excel-weekly-ledger.cjs');
const {csv,sha256,gitBlob} = require('./export-excel-csv.cjs');
const {inside,own,object,check,exists,noLinks,hasGitAncestor,regularBytes,git,sourceEntry,timestamp,parsedJson} = require('./export-excel-research-ledger.cjs').OFFLINE_IO;
const VERSION = 'chappy-weekly-receipt-v1';
const FILES = ['README.txt','SHA256SUMS','manifest.csv','saved-report.json','source-comment.json','source-comment.md','status.json','weekly-ledger.csv'];
const PAYLOAD_FILES = FILES.filter(name=>!['SHA256SUMS','status.json'].includes(name));
const CODE_PATHS = ['scripts/receive-excel-weekly-ledger.cjs','docs/excel/ChappyWeekly.pq',...weekly.CODE_PATHS];
const INTEGERS = ['races','hits','tickets','model_stake_yen','model_return_yen','saved_model_profit_yen','pending_races','refund_yen'];
const NUMBERS = ['saved_hit_rate_pct','saved_roi_pct','comparison_roi_diff_pp','comparison_roi_diff_ci95_low_pp','comparison_roi_diff_ci95_high_pp'];
const HASH = /^[a-f0-9]{64}$/, REF = /^[a-f0-9]{40}$/;
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
function decode(bytes) { try { return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes); } catch { check(false,'invalid_utf8'); } }
// Adapt the existing receiver's bounded quoted-CSV reader, without changing
// its prediction-only contract or triggering its large representative job.
function parseCsv(bytes, headers) {
  check(bytes[0]===239 && bytes[1]===187 && bytes[2]===191,'csv_bom_required');
  const text = decode(bytes.subarray(3)), rows = []; let offset = 0;
  while (offset < text.length) {
    const row = [];
    for (;;) {
      check(text[offset++]==='"','csv_quoted_cell_required'); let value='',closed=false;
      while (offset < text.length) {
        const char=text[offset++]; if(char!=='"'){value+=char;continue;}
        if(text[offset]==='"'){value+='"';offset++;}else{closed=true;break;}
      }
      check(closed && Buffer.byteLength(value)<=65537,'csv_cell_invalid_or_limit');row.push(value);
      if(text[offset]===','){offset++;continue;}
      check(text.slice(offset,offset+2)==='\r\n','csv_crlf_required');offset+=2;break;
    }
    check(row.length===headers.length,'csv_column_count_mismatch');rows.push(row);
    check(rows.length<=1001,'csv_row_limit');
  }
  check(rows.length>0 && same(rows.shift(),headers),'csv_schema_mismatch');
  return rows.map(values=>Object.fromEntries(headers.map((key,index)=>[key,values[index]])));
}
function identity(options) {
  check(HASH.test(options.statusSha256||'') && HASH.test(options.bodySha256||''),'external_hash_pins_required');
  check(REF.test(options.readRef||'') && REF.test(options.codeRef||''),'immutable_ref_pins_required');
  check(/^[1-9]\d*$/.test(options.commentId||'') && Number.isSafeInteger(Number(options.commentId)) && timestamp(options.commentUpdatedAt),'comment_identity_pins_required');
}
function verifyWeekly(options) {
  identity(options);noLinks(options.inputDir);
  const input=fs.realpathSync(options.inputDir);check(fs.lstatSync(input).isDirectory(),'input_directory_required');
  check(same(fs.readdirSync(input).sort(),FILES),'exact_weekly_bundle_required');
  const buffers=Object.fromEntries(FILES.map(name=>[name,regularBytes(path.join(input,name),weekly.OUTPUT_BYTES)]));
  check(Object.values(buffers).reduce((sum,b)=>sum+b.length,0)<=weekly.OUTPUT_BYTES,'bundle_bytes_limit');
  check(sha256(buffers['status.json'])===options.statusSha256,'external_status_hash_mismatch');
  const status=parsedJson(buffers['status.json']),sc=status.sourceComment;
  check(status.version===weekly.VERSION && status.status==='complete' && status.csvGenerated===true && status.sourceRepository===weekly.SOURCE_REPOSITORY && status.sourceIssue===weekly.SOURCE_ISSUE,'weekly_status_contract_required');
  check(status.readRef===options.readRef && status.code?.ref===options.codeRef && sc?.id===Number(options.commentId) && sc.updatedAt===options.commentUpdatedAt && sc.bodySha256===options.bodySha256,'weekly_status_identity_mismatch');
  check(timestamp(status.readCommittedAtUtc) && timestamp(status.exportedAtUtc) && timestamp(sc.retrievedAtUtc) && ['system-clock','fixture-injected-module-clock'].includes(status.exportClockSource),'weekly_status_time_invalid');
  check(object(status.files) && same(Object.keys(status.files).sort(),PAYLOAD_FILES),'status_file_set_mismatch');
  for(const name of PAYLOAD_FILES){const d=status.files[name];check(object(d) && Number.isSafeInteger(d.bytes) && d.bytes===buffers[name].length && HASH.test(d.sha256||'') && d.sha256===sha256(buffers[name]),'payload_fingerprint_mismatch');}
  const expectedSums=FILES.filter(name=>name!=='SHA256SUMS').map(name=>`${sha256(buffers[name])}  ${name}\n`).join('');
  check(buffers.SHA256SUMS.equals(Buffer.from(expectedSums)),'checksum_list_or_fingerprint_mismatch');
  const comment=parsedJson(buffers['source-comment.json']);
  check(sc.envelopeSha256===sha256(buffers['source-comment.json']) && sc.createdAt===comment.created_at && sc.url===comment.html_url && buffers['source-comment.md'].equals(Buffer.from(comment.body)),'source_snapshot_mismatch');
  const projected=weekly.projectWeekly({comment,commentId:options.commentId,commentUpdatedAt:options.commentUpdatedAt,expectedBodySha256:options.bodySha256,retrievedAt:sc.retrievedAtUtc,readRef:options.readRef,readCommittedAt:status.readCommittedAtUtc,exportedAt:status.exportedAtUtc});
  check(buffers['saved-report.json'].equals(Buffer.from(JSON.stringify(projected.report,null,2)+'\n')),'saved_report_copy_mismatch');
  check(buffers['weekly-ledger.csv'].equals(Buffer.from(csv(weekly.HEADERS,projected.rows,weekly.OUTPUT_BYTES))),'weekly_projection_mismatch');
  const rows=parseCsv(buffers['weekly-ledger.csv'],weekly.HEADERS),manifest=parseCsv(buffers['manifest.csv'],weekly.MANIFEST_HEADERS);
  check(status.rows===6 && rows.length===6 && manifest.length===4+weekly.CODE_PATHS.length,'weekly_row_count_mismatch');
  check(status.reportGeneratedAt===projected.report.generatedAt && status.chappyLedgerGeneratedAt===projected.report.chappy.ledgerGeneratedAt && status.forwardGeneratedAt===projected.report.holdPickupForward.generatedAt && status.reportGenerationCommit===null && status.reportGenerationRun===null,'saved_generation_metadata_mismatch');
  check(status.code.status==='committed-exporter-and-formatter-dependencies' && Array.isArray(status.code.files) && same(status.code.files.map(f=>f.path),weekly.CODE_PATHS),'producer_code_contract_mismatch');
  check(status.code.sha256===status.code.files[0].sha256,'producer_code_fingerprint_mismatch');
  for(const f of status.code.files)check(REF.test(f.gitBlob||'') && HASH.test(f.sha256||'') && Number.isSafeInteger(f.bytes) && f.bytes>0 && f.bytes<=weekly.SOURCE_BYTES,'producer_code_descriptor_invalid');
  const common={contract_version:weekly.VERSION,source_repo:weekly.SOURCE_REPOSITORY,read_ref:status.readRef,read_ref_committed_at_utc:status.readCommittedAtUtc,exported_at_utc:status.exportedAtUtc};
  const inputNames=['source-comment.json','source-comment.md','saved-report.json','weekly-ledger.csv'];
  for(let index=0;index<manifest.length;index++){
    const row=manifest[index];for(const[key,value]of Object.entries(common))check(row[key]===value,'manifest_identity_mismatch');
    if(index<4){const name=inputNames[index];check(row.row_kind===(index===3?'output':'saved-input') && row.item_path===name && row.sha256===sha256(buffers[name]) && row.bytes===String(buffers[name].length) && row.git_blob==='' && row.row_count===(index===3?'6':''),'manifest_input_mismatch');
      if(index===0){const d=parsedJson(Buffer.from(row.details_json));check(d.commentId===comment.id && d.updatedAt===comment.updated_at && d.bodySha256===options.bodySha256 && timestamp(d.retrievedAt) && Date.parse(d.retrievedAt)===Date.parse(sc.retrievedAtUtc),'manifest_source_details_mismatch');}
      else check(row.details_json==='','manifest_unexpected_details');
    }else{const f=status.code.files[index-4];check(row.row_kind==='code' && row.item_path===f.path && row.git_blob===f.gitBlob && row.sha256===f.sha256 && row.bytes===String(f.bytes) && row.row_count==='' && row.details_json==='','manifest_code_mismatch');}
  }
  const files=Object.fromEntries(FILES.map(name=>[name,{bytes:buffers[name].length,sha256:sha256(buffers[name])}]));
  return {input,status,buffers,files,rows:{weekly:rows.length,manifest:manifest.length}};
}
function receiverCode(repository) {
  noLinks(repository);const root=fs.realpathSync(repository),origin=git(root,['remote','get-url','origin']).replace(/\.git$/,'');
  check(['https://github.com/'+weekly.SOURCE_REPOSITORY,'git@github.com:'+weekly.SOURCE_REPOSITORY].includes(origin),'configured_public_origin_required');
  const ref=git(root,['rev-parse','HEAD']);check(REF.test(ref),'receiver_code_commit_required');
  const files=CODE_PATHS.map(relative=>{const bytes=regularBytes(path.join(__dirname,'..',relative),weekly.SOURCE_BYTES),blob=sourceEntry(root,ref,relative);check(gitBlob(bytes)===blob,'committed_receiver_query_dependencies_required');return{path:relative,gitBlob:blob,sha256:sha256(bytes),bytes:bytes.length};});
  return {ref,status:'committed-receiver-query-and-projection-dependencies',files};
}
function oldReceiverAncestor(directory) {
  let current=path.resolve(directory);for(;;){if(exists(path.join(current,'.chappy-excel-root.json')))return true;const parent=path.dirname(current);if(parent===current)return false;current=parent;}
}
function receiveWeekly(options) {
  const verified=verifyWeekly(options),code=receiverCode(options.repositoryRoot);
  noLinks(options.output);const requested=path.resolve(options.output),parent=fs.realpathSync(path.dirname(requested)),output=path.join(parent,path.basename(requested));
  check(!exists(output),'new_weekly_output_directory_required');
  check(!hasGitAncestor(output) && !oldReceiverAncestor(output) && !inside(verified.input,output) && !inside(output,verified.input),'weekly_output_overlap_or_managed_root');
  const receivedAtRaw=options.receivedAtUtc||new Date().toISOString();check(timestamp(receivedAtRaw) && Date.parse(receivedAtRaw)>=Date.parse(verified.status.exportedAtUtc),'receipt_time_invalid');
  const receivedAtUtc=new Date(receivedAtRaw).toISOString();
  const status=verified.status,receipt={version:VERSION,status:'complete',sourceRepository:weekly.SOURCE_REPOSITORY,producerContract:weekly.VERSION,
    statusSha256:options.statusSha256,readRef:options.readRef,producerCodeRef:options.codeRef,sourceComment:status.sourceComment,
    producerExportedAtUtc:status.exportedAtUtc,readCommittedAtUtc:status.readCommittedAtUtc,reportGeneratedAt:status.reportGeneratedAt,
    chappyLedgerGeneratedAt:status.chappyLedgerGeneratedAt,forwardGeneratedAt:status.forwardGeneratedAt,receivedAtUtc,
    receiptClockSource:options.receivedAtUtc?'fixture-injected-module-clock':'system-clock',rows:verified.rows,files:verified.files,
    receiverCode:code,validation:{externalStatusAndIdentityPins:true,allEightFilesSha256:true,sourceAndSavedProjection:true,sourceFilesWritten:false},
    refreshHashCheck:'external-receiver-before-copy; M checks identity/schema/size but does not recompute SHA256; rerun validation before refresh after local changes',
    accounting:'model-simulation-not-actual-purchase',windowsExcelRefresh:'not_verified'};
  const receiptBytes=Buffer.from(JSON.stringify(receipt,null,2)+'\n');
  noLinks(parent);check(!hasGitAncestor(output) && !oldReceiverAncestor(output),'weekly_output_overlap_or_managed_root');fs.mkdirSync(output,{mode:0o700});
  for(const name of FILES){noLinks(output);fs.writeFileSync(path.join(output,name),verified.buffers[name],{flag:'wx',mode:0o600});}
  noLinks(output);fs.writeFileSync(path.join(output,'receipt.json'),receiptBytes,{flag:'wx',mode:0o600});
  return {...receipt,receiptSha256:sha256(receiptBytes)};
}
function main(argv=process.argv.slice(2)) {
  const names={'--repository-root':'repositoryRoot','--input-dir':'inputDir','--output':'output','--status-sha256':'statusSha256','--read-ref':'readRef','--code-ref':'codeRef','--comment-id':'commentId','--comment-updated-at':'commentUpdatedAt','--body-sha256':'bodySha256'},options={};
  for(let index=0;index<argv.length;index++){const key=names[argv[index]];check(key && !own(options,key) && argv[index+1] && !argv[index+1].startsWith('--'),'invalid_or_duplicate_argument');options[key]=argv[++index];}
  for(const key of Object.values(names))check(typeof options[key]==='string' && options[key].length>0,'required_argument_'+key);
  const result=receiveWeekly(options);process.stdout.write(JSON.stringify(result)+'\n');return result;
}
if(require.main===module){try{main();}catch(error){console.error('EXCEL_WEEKLY_RECEIVE_FAILED: '+(error.ledgerReason||'io_or_receive_failure'));process.exitCode=1;}}
module.exports={VERSION,FILES,CODE_PATHS,INTEGERS,NUMBERS,parseCsv,verifyWeekly,receiveWeekly,main};
