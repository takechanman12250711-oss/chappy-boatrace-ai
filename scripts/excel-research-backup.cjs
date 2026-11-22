#!/usr/bin/env node
'use strict';

// Portable copies of a previously received research snapshot only. This is not
// a source archive, independent storage service, research run or Excel refresh.
const fs=require('node:fs'),path=require('node:path');
const research=require('./export-excel-research-ledger.cjs');
const {sha256,gitBlob}=require('./export-excel-csv.cjs');
const {inside,own,object,check,exists,noLinks,hasGitAncestor,regularBytes,git,sourceEntry,timestamp,parsedJson}=research.OFFLINE_IO;
const VERSION='chappy-research-backup-v1',RECEIPT_VERSION='chappy-research-receipt-v1';
const V2_VERSION='chappy-research-backup-v2',V2_RECEIPT_VERSION='chappy-research-receipt-v2';
const PAYLOAD=['README.txt','SHA256SUMS','manifest.csv','research-ledger.csv','status.json'];
const FILES=[...PAYLOAD,'receipt.json'];
const V2_PAYLOAD=[...PAYLOAD,research.SAME_STAKE_FILE].sort(),V2_FILES=[...V2_PAYLOAD,'receipt.json'];
const CODE_PATHS=['scripts/excel-research-backup.cjs',...research.CODE_PATHS];
const METADATA_BYTES=128*1024,HASH=/^[a-f0-9]{64}$/,REF=/^[a-f0-9]{40}$/;
const SCOPE='received-research-six-files-only; same-host-copy-not-independent-long-term-backup';
const V2_SCOPE='received-research-seven-files-only; same-host-copy-not-independent-long-term-backup';
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const canonicalTime=value=>timestamp(value)&&new Date(value).toISOString()===value;
function contract(v2){return {version:v2?V2_VERSION:VERSION,receiptVersion:v2?V2_RECEIPT_VERSION:RECEIPT_VERSION,producerVersion:v2?research.V2_VERSION:research.VERSION,payload:v2?V2_PAYLOAD:PAYLOAD,files:v2?V2_FILES:FILES,scope:v2?V2_SCOPE:SCOPE,receiptHashFlag:v2?'allSixFilesSha256':'allFiveFilesSha256',copyHashFlag:v2?'allSevenFilesSha256':'allSixFilesSha256',v2};}
function receiptContract(receipt){check([RECEIPT_VERSION,V2_RECEIPT_VERSION].includes(receipt.version),'received_research_contract_required');const selected=contract(receipt.version===V2_RECEIPT_VERSION);check(receipt.producerContract===selected.producerVersion,'received_research_contract_required');return selected;}
function fileDescriptors(buffers,names){return Object.fromEntries(names.map(name=>[name,{bytes:buffers[name].length,sha256:sha256(buffers[name])}]));}
function codeDescriptor(value){return object(value)&&REF.test(value.ref||'')&&Array.isArray(value.files)&&value.files.length>0&&value.files.length<=64&&new Set(value.files.map(f=>f.path)).size===value.files.length&&value.files.every(f=>typeof f.path==='string'&&f.path.length>0&&f.path.length<=256&&REF.test(f.gitBlob||'')&&HASH.test(f.sha256||'')&&Number.isSafeInteger(f.bytes)&&f.bytes>0&&f.bytes<=research.SOURCE_BYTES);}
function receivedBuffers(buffers,receiptSha256){
  check(HASH.test(receiptSha256||''),'external_receipt_hash_required');
  check(sha256(buffers['receipt.json'])===receiptSha256,'external_receipt_hash_mismatch');
  const receipt=parsedJson(buffers['receipt.json']),status=parsedJson(buffers['status.json']);
  const selected=receiptContract(receipt),{payload,files:names,v2}=selected;
  check(names.every(n=>buffers[n].length<=(n==='receipt.json'?METADATA_BYTES:research.OUTPUT_BYTES))&&Object.values(buffers).reduce((sum,b)=>sum+b.length,0)<=research.OUTPUT_BYTES+METADATA_BYTES,'received_bundle_bytes_limit');
  if(v2)check(payload.reduce((sum,n)=>sum+buffers[n].length,0)<=research.OUTPUT_BYTES,'received_bundle_bytes_limit');
  check(receipt.status==='complete'&&receipt.sourceRepository===research.SOURCE_REPOSITORY,'received_research_contract_required');
  check(HASH.test(receipt.statusSha256||'')&&REF.test(receipt.readRef||'')&&REF.test(receipt.producerCodeRef||'')&&codeDescriptor(receipt.receiverCode),'received_identity_invalid');
  check(canonicalTime(receipt.receivedAtUtc)&&canonicalTime(receipt.readCommittedAtUtc)&&timestamp(receipt.producerExportedAtUtc)&&Date.parse(receipt.receivedAtUtc)>=Date.parse(receipt.producerExportedAtUtc),'received_time_invalid');
  check(receipt.validation?.externalStatusAndIdentityPins===true&&receipt.validation?.[selected.receiptHashFlag]===true&&receipt.validation?.savedRowsAndManifestProjection===true&&receipt.validation?.originalInputFilesRead===false&&receipt.validation?.sourceFilesWritten===false&&receipt.accounting==='saved-research-status-not-model-or-actual-purchase-settlement','received_validation_boundary_invalid');
  check(object(receipt.files)&&same(Object.keys(receipt.files).sort(),payload.slice().sort()),'received_payload_set_mismatch');
  for(const name of payload){const d=receipt.files[name];check(object(d)&&Number.isSafeInteger(d.bytes)&&d.bytes===buffers[name].length&&HASH.test(d.sha256||'')&&d.sha256===sha256(buffers[name]),'received_file_fingerprint_mismatch');}
  check(receipt.statusSha256===sha256(buffers['status.json'])&&status.version===selected.producerVersion&&status.status==='complete'&&status.csvGenerated===true&&status.sourceRepository===receipt.sourceRepository&&status.readRef===receipt.readRef&&status.code?.ref===receipt.producerCodeRef&&status.exportedAtUtc===receipt.producerExportedAtUtc&&status.readCommittedAtUtc===receipt.readCommittedAtUtc,'received_status_identity_mismatch');
  check(Number.isSafeInteger(status.rows)&&status.rows>0&&status.rows<=research.MAX_ROWS&&receipt.rows?.research===status.rows&&receipt.rows?.manifest===(v2?14:12)&&status.reportGenerationCommit===null&&status.reportGenerationRun===null&&same(status.inputs,receipt.producerInputs),'received_saved_metadata_mismatch');
  if(v2)check(receipt.rows.sameStake===6&&status.sameStakeRows===6&&status.validation?.savedSameStakeProjection===true,'received_same_stake_metadata_mismatch');
  const csvFiles=v2?['manifest.csv','research-ledger.csv',research.SAME_STAKE_FILE]:['manifest.csv','research-ledger.csv'];
  check(object(status.files)&&same(Object.keys(status.files).sort(),csvFiles)&&csvFiles.every(n=>same(status.files[n],receipt.files[n])),'received_status_files_mismatch');
  const sums=payload.filter(n=>n!=='SHA256SUMS').map(n=>`${sha256(buffers[n])}  ${n}\n`).join('');
  check(buffers.SHA256SUMS.equals(Buffer.from(sums)),'received_checksum_list_mismatch');
  // Strict UTF8 decoding without evaluating report text or redoing projection.
  for(const name of ['README.txt',...csvFiles]){try{new TextDecoder('utf-8',{fatal:true}).decode(buffers[name]);}catch{check(false,'received_text_utf8_invalid');}}
  const files=fileDescriptors(buffers,names),identity={receiptVersion:receipt.version,statusSha256:receipt.statusSha256,readRef:receipt.readRef,producerCodeRef:receipt.producerCodeRef,originalReceiverCodeRef:receipt.receiverCode.ref,readCommittedAtUtc:receipt.readCommittedAtUtc,producerExportedAtUtc:receipt.producerExportedAtUtc,originalReceivedAtUtc:receipt.receivedAtUtc,reportTimes:receipt.reportTimes,rows:receipt.rows};
  return {buffers,receipt,files,identity,receiptSha256,contract:selected};
}
function readFiles(directory,names,known={}){
  noLinks(directory);const input=fs.realpathSync(directory);check(fs.lstatSync(input).isDirectory(),'input_directory_required');
  check(same(fs.readdirSync(input).sort(),names.slice().sort()),'exact_research_copy_file_set_required');
  const buffers=Object.fromEntries(names.map(n=>[n,known[n]||regularBytes(path.join(input,n),['receipt.json','backup.json'].includes(n)?METADATA_BYTES:research.OUTPUT_BYTES)]));
  return {input,buffers};
}
function pinnedMetadata(directory,name,expected,kind){
  check(HASH.test(expected||''),'external_'+kind+'_hash_required');noLinks(directory);
  const input=fs.realpathSync(directory);check(fs.lstatSync(input).isDirectory(),'input_directory_required');
  check(exists(path.join(input,name)),'exact_research_copy_file_set_required');
  const bytes=regularBytes(path.join(input,name),METADATA_BYTES);check(sha256(bytes)===expected,'external_'+kind+'_hash_mismatch');return {input,bytes,value:parsedJson(bytes)};
}
function verifyReceived(options){
  // Authenticate the bounded receipt before its known version selects files.
  // Its saved projection attestation is preserved, not executed again here.
  const pinned=pinnedMetadata(options.sourceDir,'receipt.json',options.receiptSha256,'receipt'),selected=receiptContract(pinned.value);
  const loaded=readFiles(pinned.input,selected.files,{'receipt.json':pinned.bytes});return {...receivedBuffers(loaded.buffers,options.receiptSha256),input:loaded.input};
}
function currentCode(repository){
  noLinks(repository);const root=fs.realpathSync(repository),origin=git(root,['remote','get-url','origin']).replace(/\.git$/,'');
  check(['https://github.com/'+research.SOURCE_REPOSITORY,'git@github.com:'+research.SOURCE_REPOSITORY].includes(origin),'configured_public_origin_required');
  const ref=git(root,['rev-parse','HEAD']);check(REF.test(ref),'copy_code_commit_required');
  const files=CODE_PATHS.map(relative=>{const bytes=regularBytes(path.join(__dirname,'..',relative),research.SOURCE_BYTES),blob=sourceEntry(root,ref,relative);check(gitBlob(bytes)===blob,'committed_copy_dependencies_required');return {path:relative,gitBlob:blob,sha256:sha256(bytes),bytes:bytes.length};});
  return {ref,status:'committed-backup-restore-and-import-dependencies',files};
}
function managedAncestor(directory){let current=path.resolve(directory);for(;;){if(['.chappy-excel-root.json','receipt.json','backup.json'].some(n=>exists(path.join(current,n))))return true;const parent=path.dirname(current);if(parent===current)return false;current=parent;}}
function destination(requested,input){
  noLinks(requested);const absolute=path.resolve(requested),parent=fs.realpathSync(path.dirname(absolute)),output=path.join(parent,path.basename(absolute));
  check(!exists(output),'new_copy_directory_required');
  check(!hasGitAncestor(output)&&!managedAncestor(output)&&!inside(input,output)&&!inside(output,input),'copy_output_overlap_or_managed_root');
  return {output,parent};
}
function reserve(target){noLinks(target.parent);check(!hasGitAncestor(target.output)&&!managedAncestor(target.output),'copy_output_overlap_or_managed_root');fs.mkdirSync(target.output,{mode:0o700});}
function writeReadback(directory,name,bytes){noLinks(directory);const file=path.join(directory,name);fs.writeFileSync(file,bytes,{flag:'wx',mode:0o600});check(regularBytes(file,bytes.length).equals(bytes),'copy_readback_mismatch');}
function clock(value,earliest){const raw=value||new Date().toISOString();check(timestamp(raw)&&Date.parse(raw)>=Date.parse(earliest),'copy_clock_invalid');return new Date(raw).toISOString();}
function backupResearch(options){
  const source=verifyReceived(options),code=currentCode(options.repositoryRoot),target=destination(options.output,source.input),createdAtUtc=clock(options.createdAtUtc,source.receipt.receivedAtUtc);
  const selected=source.contract,manifest={version:selected.version,status:'complete',scope:selected.scope,sourceRepository:research.SOURCE_REPOSITORY,sourceReceiptSha256:source.receiptSha256,sourceIdentity:source.identity,files:source.files,
    createdAtUtc,clockSource:options.createdAtUtc?'fixture-injected-module-clock':'system-clock',backupCode:code,
    validation:{externalReceiptPin:true,[selected.copyHashFlag]:true,allCopiedBytesReadBack:true,originalReceiptUnchanged:true,researchRecomputed:false,sourceFilesWritten:false},
    independentLongTermBackup:'not_verified',windowsExcelRefresh:'not_verified'};
  const bytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');check(bytes.length<=METADATA_BYTES,'backup_manifest_bytes_limit');reserve(target);
  for(const name of selected.files)writeReadback(target.output,name,source.buffers[name]);
  writeReadback(target.output,'backup.json',bytes);
  return {...manifest,backupManifestSha256:sha256(bytes)};
}
function verifyBackup(options){
  const pinned=pinnedMetadata(options.backupDir,'backup.json',options.manifestSha256,'backup_manifest'),manifest=pinned.value;
  check([VERSION,V2_VERSION].includes(manifest.version),'backup_contract_required');const selected=contract(manifest.version===V2_VERSION);
  check(manifest.status==='complete'&&manifest.scope===selected.scope&&manifest.sourceRepository===research.SOURCE_REPOSITORY,'backup_contract_required');
  const loaded=readFiles(pinned.input,[...selected.files,'backup.json'],{'backup.json':pinned.bytes});
  check(canonicalTime(manifest.createdAtUtc)&&['system-clock','fixture-injected-module-clock'].includes(manifest.clockSource)&&codeDescriptor(manifest.backupCode)&&manifest.backupCode.status==='committed-backup-restore-and-import-dependencies'&&same(manifest.backupCode.files.map(f=>f.path),CODE_PATHS),'backup_code_or_time_invalid');
  check(manifest.validation?.externalReceiptPin===true&&manifest.validation?.[selected.copyHashFlag]===true&&manifest.validation?.allCopiedBytesReadBack===true&&manifest.validation?.originalReceiptUnchanged===true&&manifest.validation?.researchRecomputed===false&&manifest.validation?.sourceFilesWritten===false&&manifest.independentLongTermBackup==='not_verified','backup_validation_boundary_invalid');
  const buffers=Object.fromEntries(selected.files.map(n=>[n,loaded.buffers[n]])),source=receivedBuffers(buffers,manifest.sourceReceiptSha256);
  check(source.contract.version===selected.version,'backup_receipt_version_mismatch');
  check(same(manifest.files,source.files)&&same(manifest.sourceIdentity,source.identity)&&Date.parse(manifest.createdAtUtc)>=Date.parse(source.receipt.receivedAtUtc),'backup_snapshot_metadata_mismatch');
  return {...source,input:loaded.input,manifest,manifestSha256:options.manifestSha256};
}
function restoreResearch(options){
  const source=verifyBackup(options),code=currentCode(options.repositoryRoot),target=destination(options.output,source.input),restoredAtUtc=clock(options.restoredAtUtc,source.manifest.createdAtUtc);reserve(target);
  // Preserve the original receipt exactly and copy it last, after every other
  // original file has been independently read back. No new receive is claimed.
  const selected=source.contract;for(const name of selected.files)writeReadback(target.output,name,source.buffers[name]);
  return {version:selected.version,status:'restore-verified',scope:selected.scope,sourceRepository:research.SOURCE_REPOSITORY,backupManifestSha256:source.manifestSha256,sourceReceiptSha256:source.receiptSha256,sourceIdentity:source.identity,files:source.files,
    restoredAtUtc,clockSource:options.restoredAtUtc?'fixture-injected-module-clock':'system-clock',originalBackupCodeRef:source.manifest.backupCode.ref,restoreCode:code,
    validation:{[selected.copyHashFlag]:true,allCopiedBytesReadBack:true,originalReceiptUnchanged:true,sourceFilesWritten:false},independentLongTermBackup:'not_verified',windowsExcelRefresh:'not_verified'};
}
function main(argv=process.argv.slice(2)){
  const action=argv[0];check(['backup','restore'].includes(action),'backup_or_restore_action_required');
  const names=action==='backup'?{'--repository-root':'repositoryRoot','--source-dir':'sourceDir','--output':'output','--receipt-sha256':'receiptSha256'}:{'--repository-root':'repositoryRoot','--backup-dir':'backupDir','--output':'output','--manifest-sha256':'manifestSha256'},options={};
  for(let i=1;i<argv.length;i++){const key=names[argv[i]];check(key&&!own(options,key)&&argv[i+1]&&!argv[i+1].startsWith('--'),'invalid_or_duplicate_argument');options[key]=argv[++i];}
  for(const key of Object.values(names))check(typeof options[key]==='string'&&options[key].length>0,'required_argument_'+key);
  const result=action==='backup'?backupResearch(options):restoreResearch(options);process.stdout.write(JSON.stringify(result)+'\n');return result;
}
if(require.main===module){try{main();}catch(error){console.error('EXCEL_RESEARCH_COPY_FAILED: '+(error.ledgerReason||'io_or_copy_failure'));process.exitCode=1;}}
module.exports={VERSION,V2_VERSION,FILES,V2_FILES,CODE_PATHS,METADATA_BYTES,verifyReceived,backupResearch,verifyBackup,restoreResearch,main};
