#!/usr/bin/env node
'use strict';

// PR-only representative check. One archived day, one bounded decompression,
// no collectors, source changes, fallback dates, or performance recomputation.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync,spawn}=require('node:child_process');
const artifact=require('./build-excel-csv-artifact.cjs');
const exporter=require('./export-excel-csv.cjs');
const receiver=require('./receive-excel-csv.cjs');
const SOURCE_REF='908405f9bdfe681cb725236263ef4005113ab06f',DATE='20261121';
// Fixture selection time fixes the historical input day; export timestamps use the actual clock.
const NOW='2026-11-21T17:00:15.000Z';
function git(repo,args,retrieve=false){return execFileSync('git',['-C',repo,...args],{encoding:'utf8',maxBuffer:1024*1024,stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_NO_LAZY_FETCH:retrieve?'0':'1',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}}).trim();}
function check(value,reason){if(!value)throw new Error(reason);}
async function fingerprint(repo,relative,retrieve){
  const raw=git(repo,['ls-tree','-z',SOURCE_REF,'--',relative]);
  if(!raw)return {path:relative,absent:true};
  const match=raw.match(/^100644 blob ([a-f0-9]{40})\t([^\0]+)\0$/);check(match&&match[2]===relative,'source_entry_invalid');
  const blob=match[1],size=Number(git(repo,['cat-file','-s',blob],retrieve));
  const cap=relative.endsWith('.gz')?exporter.LIMITS.archiveBytes:relative.endsWith('.meta.json')?exporter.LIMITS.metadataBytes:exporter.LIMITS.jsonBytes;
  check(Number.isSafeInteger(size)&&size>=0&&size<=cap,'source_size_limit');
  const hash=crypto.createHash('sha256'),gitHash=crypto.createHash('sha1').update(`blob ${size}\0`);let bytes=0;
  const child=spawn('git',['-C',repo,'cat-file','blob',blob],{stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}});
  let stderr='';child.stderr.on('data',chunk=>{if(stderr.length<1024)stderr+=chunk.toString();});
  const exit=new Promise((resolve,reject)=>{child.once('error',reject);child.once('close',code=>resolve(code));});
  for await(const chunk of child.stdout){bytes+=chunk.length;if(bytes>cap){child.kill('SIGKILL');throw new Error('source_size_limit');}hash.update(chunk);gitHash.update(chunk);}
  check(await exit===0&&bytes===size&&gitHash.digest('hex')===blob,'source_blob_mismatch');
  return {path:relative,blob,bytes,sha256:hash.digest('hex')};
}
async function main(){
  const repo=fs.realpathSync(process.cwd()),root=fs.realpathSync(process.env.RUNNER_TEMP||process.argv[2]||'');
  check(root!==repo&&!root.startsWith(repo+path.sep),'output_outside_repository_required');
  const output=path.join(root,'excel-csv-representative'),receipt=path.join(root,'excel-csv-resource-verification.json');
  check(!fs.existsSync(output)&&!fs.existsSync(receipt),'new_output_required');
  const startedAt=new Date().toISOString(),started=process.hrtime.bigint(),head=git(repo,['rev-parse','HEAD']),statusBefore=git(repo,['status','--porcelain']);
  const verification={sourceRef:SOURCE_REF,targetDate:DATE,codeHead:head,selectionTimeFixture:NOW,startedAt,status:'failed',csvGenerated:false};
  try{
    check(git(repo,['cat-file','-t',SOURCE_REF])==='commit','fixed_source_ref_unavailable');
    const before=[];for(const relative of Object.values(artifact.sourcePaths(DATE)))before.push(await fingerprint(repo,relative,true));
    const report=artifact.buildArtifact({repositoryRoot:repo,sourceRef:SOURCE_REF,output,now:NOW,runId:process.env.GITHUB_RUN_ID||'',runAttempt:process.env.GITHUB_RUN_ATTEMPT||''});
    Object.assign(verification,{exportStatus:report.status,exportReason:report.reason,csvGenerated:report.csvGenerated,metadata:report.metadata,validation:report.validation,inputs:report.inputs});
    check(report.csvGenerated&&report.status==='complete','representative_csv_not_generated');
    check(report.metadata.sourceBytes===302837291,'representative_source_size_mismatch');
    const after=[];for(const relative of Object.values(artifact.sourcePaths(DATE)))after.push(await fingerprint(repo,relative,false));
    check(JSON.stringify(before)===JSON.stringify(after),'source_fingerprint_changed');
    check(git(repo,['status','--porcelain'])===statusBefore,'repository_changed');
    check(report.export.sourceRef===SOURCE_REF&&report.export.exporterCodeSha===head&&report.wrapperCode.codeCommit===head,'code_or_input_ref_mismatch');
    const stats=report.export.streamResource,totalRecords=Object.values(report.export.diagnostics.snapshotCounts).reduce((a,b)=>a+b,0);
    check(stats.sourceBytes===302837291&&stats.auditedRecords===totalRecords&&totalRecords>0,'record_semantics_audit_missing');
    for(const [name,expected]of Object.entries(report.export.files)){const bytes=fs.readFileSync(path.join(output,name));check(bytes.length===expected.bytes&&exporter.sha256(bytes)===expected.sha256,'output_fingerprint_mismatch');}
    check(fs.readdirSync(output).length===8,'artifact_allowlist_mismatch');
    // Reuse these exact generated buffers. No second archive read/decompression.
    const statusSha256=exporter.sha256(fs.readFileSync(path.join(output,'status.json')));
    const received=receiver.receiveBatch({inputDir:output,root:path.join(root,'excel-csv-received'),statusSha256,sourceRef:SOURCE_REF,codeRef:head,date:DATE,runId:report.run.id,runAttempt:report.run.attempt});
    check(received.status==='received'&&received.statusSha256===statusSha256,'receiver_not_published');
    for(const[name,expected]of Object.entries(report.export.files)){const bytes=fs.readFileSync(path.join(root,'excel-csv-received','batches',statusSha256,name));check(bytes.length===expected.bytes&&exporter.sha256(bytes)===expected.sha256,'received_csv_fingerprint_mismatch');}
    const current=JSON.parse(fs.readFileSync(path.join(root,'excel-csv-received','current.json')));
    check(current.batchId===statusSha256&&current.sourceRef===SOURCE_REF&&current.codeRef===head&&current.run.id===process.env.GITHUB_RUN_ID&&current.run.attempt===process.env.GITHUB_RUN_ATTEMPT,'received_pointer_identity_mismatch');
    const parentRss=process.resourceUsage().maxRSS,elapsedMillis=Number(process.hrtime.bigint()-started)/1e6;
    check(parentRss<=768*1024&&stats.maxRssKiB<=768*1024&&elapsedMillis<=180000,'representative_resource_budget_exceeded');
    Object.assign(verification,{status:'passed',csvGenerated:true,sourceFingerprints:before,sourceUnchanged:true,workingTreeUnchanged:true,
      rows:report.export.rows,diagnostics:report.export.diagnostics,streamResource:stats,parentMaxRssKiB:parentRss,elapsedMillis,
      outputFiles:report.export.files,totalBytes:report.export.totalBytes,metadata:report.metadata,wrapperCode:report.wrapperCode,exporterCodeSha:report.export.exporterCodeSha,exportedAt:report.export.exportedAt,
      statusSha256,receiver:{status:received.status,batchId:received.batchId,receivedAtUtc:received.receivedAtUtc,rows:received.rows,filesUnchanged:true,pointerIdentityVerified:true,windowsExcelRefresh:'not_verified'}});
  }catch(error){verification.reason=/^[a-z_]+$/.test(error.message)?error.message:'representative_verification_failed';process.exitCode=1;}
  verification.completedAt=new Date().toISOString();fs.writeFileSync(receipt,JSON.stringify(verification,null,2)+'\n',{flag:'wx'});process.stdout.write(JSON.stringify(verification)+'\n');
}
if(require.main===module)main().catch(()=>{console.error('representative_setup_failed');process.exitCode=1;});
