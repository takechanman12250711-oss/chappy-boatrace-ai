#!/usr/bin/env node
'use strict';

// Validate and copy an already generated research bundle. Report instructions
// are inert data; no research, collection, adoption or settlement is executed.
const fs=require('node:fs'),path=require('node:path');
const research=require('./export-excel-research-ledger.cjs');
const weekly=require('./export-excel-weekly-ledger.cjs');
const {parseCsv}=require('./receive-excel-weekly-ledger.cjs');
const {csv,sha256,gitBlob}=require('./export-excel-csv.cjs');
const {inside,own,object,check,exists,noLinks,hasGitAncestor,regularBytes,git,sourceEntry,timestamp,parsedJson}=research.OFFLINE_IO;
const VERSION='chappy-research-receipt-v1',V2_VERSION='chappy-research-receipt-v2';
// Static README from the published v1 producer, independently checked against
// its fixed blob; status.files covers the two CSVs rather than this text.
const README_SHA256='74f4c98a3a7f4691f1dd8d235de42f527ae852872ab9a227bd1b6cfb1f4c1227';
const FILES=['README.txt','SHA256SUMS','manifest.csv','research-ledger.csv','status.json'];
const V2_FILES=[...FILES,research.SAME_STAKE_FILE].sort();
function filesForVersion(version){check([research.VERSION,research.V2_VERSION].includes(version),'research_status_contract_required');return version===research.V2_VERSION?V2_FILES:FILES;}
// Include every transitive runtime import, including the shared CSV parser.
const CODE_PATHS=[...new Set(['scripts/receive-excel-research-ledger.cjs','docs/excel/ChappyResearch.pq','scripts/receive-excel-weekly-ledger.cjs',...weekly.CODE_PATHS])];
const INTEGERS=['formal_evidence_count','validation_count','eligible_count','evidence_race_count','evidence_use_count','evidence_evaluated_count'];
const BOOLEANS=['phase7_candidate_present','phase8_candidate_present','calendar_range_known','evidence_formal_available','handoff_automatic_production_change'];
const HASH=/^[a-f0-9]{64}$/,REF=/^[a-f0-9]{40}$/;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function descriptor(entry){return object(entry)&&REF.test(entry.gitBlob||'')&&HASH.test(entry.sha256||'')&&Number.isSafeInteger(entry.bytes)&&entry.bytes>0&&entry.bytes<=research.SOURCE_BYTES;}
function verifyResearch(options){
  check(HASH.test(options.statusSha256||''),'external_status_hash_required');
  check(REF.test(options.readRef||'')&&REF.test(options.codeRef||''),'immutable_ref_pins_required');
  noLinks(options.inputDir);const input=fs.realpathSync(options.inputDir);check(fs.lstatSync(input).isDirectory(),'input_directory_required');
  // Authenticate the bounded status before its declared version selects any
  // additional file. Unknown versions and wrong identity pins never read it.
  const statusBytes=regularBytes(path.join(input,'status.json'),research.OUTPUT_BYTES);
  check(sha256(statusBytes)===options.statusSha256,'external_status_hash_mismatch');
  const status=parsedJson(statusBytes),files=filesForVersion(status.version),v2=status.version===research.V2_VERSION;
  check(status.status==='complete'&&status.csvGenerated===true&&status.sourceRepository===research.SOURCE_REPOSITORY,'research_status_contract_required');
  check(status.readRef===options.readRef&&status.code?.ref===options.codeRef,'research_status_identity_mismatch');
  check(same(fs.readdirSync(input).sort(),files),'exact_research_bundle_required');
  const buffers=Object.fromEntries(files.map(name=>[name,name==='status.json'?statusBytes:regularBytes(path.join(input,name),research.OUTPUT_BYTES)]));
  check(Object.values(buffers).reduce((sum,b)=>sum+b.length,0)<=research.OUTPUT_BYTES,'bundle_bytes_limit');
  check(timestamp(status.readCommittedAtUtc)&&new Date(status.readCommittedAtUtc).toISOString()===status.readCommittedAtUtc&&timestamp(status.exportedAtUtc)&&['system-clock','fixture-injected-module-clock'].includes(status.exportClockSource),'research_status_time_invalid');
  check(Number.isSafeInteger(status.rows)&&status.rows>0&&status.rows<=research.MAX_ROWS,'research_row_count_invalid');
  check(status.reportGenerationCommit===null&&status.reportGenerationRun===null&&status.validation?.fixedReadRefBlobs===true&&status.validation?.phase7Phase8IdAndSharedState===true&&status.validation?.sourceFilesWritten===false,'saved_generation_or_validation_metadata_invalid');
  check(object(status.files)&&same(Object.keys(status.files).sort(),v2?['manifest.csv','research-ledger.csv',research.SAME_STAKE_FILE]:['manifest.csv','research-ledger.csv']),'status_file_set_mismatch');
  for(const name of Object.keys(status.files)){const d=status.files[name];check(object(d)&&Number.isSafeInteger(d.bytes)&&d.bytes===buffers[name].length&&HASH.test(d.sha256||'')&&d.sha256===sha256(buffers[name]),'csv_fingerprint_mismatch');}
  const sums=files.filter(name=>name!=='SHA256SUMS').map(name=>`${sha256(buffers[name])}  ${name}\n`).join('');
  check(buffers.SHA256SUMS.equals(Buffer.from(sums)),'checksum_list_or_fingerprint_mismatch');
  check(v2?buffers['README.txt'].equals(Buffer.from(research.V2_README)):buffers['README.txt'].length===740&&sha256(buffers['README.txt'])===README_SHA256,v2?'published_v2_readme_required':'published_v1_readme_required');
  check(status.code.status==='committed-exporter-and-formatter-dependencies'&&Array.isArray(status.code.files)&&same(status.code.files.map(f=>f.path),research.CODE_PATHS),'producer_code_contract_mismatch');
  check(status.code.sha256===status.code.files[0].sha256&&status.code.files.every(descriptor),'producer_code_descriptor_invalid');
  const sourcePaths=v2?{...research.SOURCE_PATHS,sameStake:research.SAME_STAKE_PATH}:research.SOURCE_PATHS,kinds=Object.keys(sourcePaths);
  check(Array.isArray(status.inputs)&&status.inputs.length===kinds.length&&status.inputs.every((d,i)=>d.kind===kinds[i]&&d.path===sourcePaths[d.kind]&&descriptor(d)),'source_descriptor_invalid');
  check(!v2||status.sameStakeRows===6&&status.validation.savedSameStakeProjection===true,'same_stake_status_invalid');
  const rows=parseCsv(buffers['research-ledger.csv'],research.HEADERS),manifest=parseCsv(buffers['manifest.csv'],research.MANIFEST_HEADERS);
  check(rows.length===status.rows&&manifest.length===(v2?5:3)+research.CODE_PATHS.length,'research_row_count_mismatch');
  // Saved JSON semantic projection only: original report bytes are not fetched
  // or reconstructed, and their descriptors are not newly authenticated.
  const reports={};
  for(let i=0;i<kinds.length;i++){
    const kind=kinds[i],metadata=parsedJson(Buffer.from(manifest[i+(v2?2:1)].details_json));
    check(object(metadata)&&(kind==='sameStake'||!own(metadata,'rows')),'manifest_report_metadata_invalid');
    reports[kind]=kind==='sameStake'?metadata:{...metadata,rows:rows.map(row=>parsedJson(Buffer.from(row[kind+'_row_json'])))};
  }
  const projection={...reports,readRef:status.readRef,readCommittedAt:status.readCommittedAtUtc,exportedAt:status.exportedAtUtc};
  const projected=research.projectLedger(projection);
  check(buffers['research-ledger.csv'].equals(Buffer.from(csv(research.HEADERS,projected,research.OUTPUT_BYTES))),'research_saved_projection_mismatch');
  if(v2){
    const extra=research.projectSameStake({...projection,descriptor:status.inputs[2]});
    check(buffers[research.SAME_STAKE_FILE].equals(Buffer.from(csv(research.SAME_STAKE_HEADERS,extra,research.OUTPUT_BYTES))),'same_stake_saved_projection_mismatch');
  }
  const expected=research.researchManifest({version:status.version,readRef:status.readRef,readCommittedAt:status.readCommittedAtUtc,exportedAt:status.exportedAtUtc,code:status.code,inputs:status.inputs,loaded:reports,buffers,rows:rows.length});
  check(buffers['manifest.csv'].equals(Buffer.from(csv(research.MANIFEST_HEADERS,expected,research.OUTPUT_BYTES))),'research_manifest_mismatch');
  const fingerprints=Object.fromEntries(files.map(name=>[name,{bytes:buffers[name].length,sha256:sha256(buffers[name])}]));
  return {input,status,buffers,files:fingerprints,rows:{research:rows.length,manifest:manifest.length,...(v2?{sameStake:6}:{})},reportTimes:{phase7GeneratedAt:reports.phase7.generatedAt??null,phase6InputGeneratedAt:reports.phase7.sourceGeneratedAt,phase8GeneratedAt:reports.phase8.generatedAt,phase8CoverageGeneratedAt:reports.phase8.sourceCoverageGeneratedAt,...(v2?{sameStakeGeneratedAt:reports.sameStake.generatedAt,sameStakeActivatedAt:reports.sameStake.activatedAt}:{})}};
}
function receiverCode(repository){
  noLinks(repository);const root=fs.realpathSync(repository),origin=git(root,['remote','get-url','origin']).replace(/\.git$/,'');
  check(['https://github.com/'+research.SOURCE_REPOSITORY,'git@github.com:'+research.SOURCE_REPOSITORY].includes(origin),'configured_public_origin_required');
  const ref=git(root,['rev-parse','HEAD']);check(REF.test(ref),'receiver_code_commit_required');
  const files=CODE_PATHS.map(relative=>{const bytes=regularBytes(path.join(__dirname,'..',relative),research.SOURCE_BYTES),blob=sourceEntry(root,ref,relative);check(gitBlob(bytes)===blob,'committed_receiver_query_dependencies_required');return{path:relative,gitBlob:blob,sha256:sha256(bytes),bytes:bytes.length};});
  return {ref,status:'committed-receiver-query-and-projection-dependencies',files};
}
function managedAncestor(directory){
  let current=path.resolve(directory);for(;;){
    if(exists(path.join(current,'.chappy-excel-root.json'))||exists(path.join(current,'receipt.json')))return true;
    const parent=path.dirname(current);if(parent===current)return false;current=parent;
  }
}
function receiveResearch(options){
  const verified=verifyResearch(options),code=receiverCode(options.repositoryRoot);
  noLinks(options.output);const requested=path.resolve(options.output),parent=fs.realpathSync(path.dirname(requested)),output=path.join(parent,path.basename(requested));
  check(!exists(output),'new_research_output_directory_required');
  check(!hasGitAncestor(output)&&!managedAncestor(output)&&!inside(verified.input,output)&&!inside(output,verified.input),'research_output_overlap_or_managed_root');
  const receivedAtRaw=options.receivedAtUtc||new Date().toISOString();check(timestamp(receivedAtRaw)&&Date.parse(receivedAtRaw)>=Date.parse(verified.status.exportedAtUtc),'receipt_time_invalid');
  const status=verified.status,receipt={version:status.version===research.V2_VERSION?V2_VERSION:VERSION,status:'complete',sourceRepository:research.SOURCE_REPOSITORY,producerContract:status.version,statusSha256:options.statusSha256,readRef:options.readRef,producerCodeRef:options.codeRef,
    producerExportedAtUtc:status.exportedAtUtc,readCommittedAtUtc:status.readCommittedAtUtc,reportTimes:verified.reportTimes,producerInputs:status.inputs,
    receivedAtUtc:new Date(receivedAtRaw).toISOString(),receiptClockSource:options.receivedAtUtc?'fixture-injected-module-clock':'system-clock',rows:verified.rows,files:verified.files,receiverCode:code,
    validation:{externalStatusAndIdentityPins:true,...(status.version===research.V2_VERSION?{allSixFilesSha256:true}:{allFiveFilesSha256:true}),savedRowsAndManifestProjection:true,originalInputFilesRead:false,sourceFilesWritten:false},
    trustBoundary:'external status/ref pins from the recorded producer verification; original source descriptors preserved, not newly authenticated; version-specific published README and exact checksum list verified',
    refreshHashCheck:'external-receiver-before-copy; M checks identity/schema/size but does not recompute SHA256; revalidate before refresh after local changes',
    accounting:'saved-research-status-not-model-or-actual-purchase-settlement',windowsExcelRefresh:'not_verified'};
  const bytes=Buffer.from(JSON.stringify(receipt,null,2)+'\n');
  noLinks(parent);check(!hasGitAncestor(output)&&!managedAncestor(output),'research_output_overlap_or_managed_root');fs.mkdirSync(output,{mode:0o700});
  for(const name of Object.keys(verified.buffers)){noLinks(output);fs.writeFileSync(path.join(output,name),verified.buffers[name],{flag:'wx',mode:0o600});}
  noLinks(output);fs.writeFileSync(path.join(output,'receipt.json'),bytes,{flag:'wx',mode:0o600});
  return {...receipt,receiptSha256:sha256(bytes)};
}
function main(argv=process.argv.slice(2)){
  const names={'--repository-root':'repositoryRoot','--input-dir':'inputDir','--output':'output','--status-sha256':'statusSha256','--read-ref':'readRef','--code-ref':'codeRef'},options={};
  for(let i=0;i<argv.length;i++){const key=names[argv[i]];check(key&&!own(options,key)&&argv[i+1]&&!argv[i+1].startsWith('--'),'invalid_or_duplicate_argument');options[key]=argv[++i];}
  for(const key of Object.values(names))check(typeof options[key]==='string'&&options[key].length>0,'required_argument_'+key);
  const result=receiveResearch(options);process.stdout.write(JSON.stringify(result)+'\n');return result;
}
if(require.main===module){try{main();}catch(error){console.error('EXCEL_RESEARCH_RECEIVE_FAILED: '+(error.ledgerReason||'io_or_receive_failure'));process.exitCode=1;}}
module.exports={V2_VERSION,V2_FILES,filesForVersion,VERSION,FILES,CODE_PATHS,INTEGERS,BOOLEANS,parseCsv,verifyResearch,receiveResearch,main};
