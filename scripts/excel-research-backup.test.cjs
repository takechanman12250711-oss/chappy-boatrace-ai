'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const helper=require('./excel-research-backup.cjs'),research=require('./export-excel-research-ledger.cjs');
const {sha256,gitBlob}=require('./export-excel-csv.cjs');
const TIME='2026-11-22T00:55:34.000Z';
function fixture(t,v2=false){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'研究 backup fixture ')),repositoryRoot=path.join(root,'repo');fs.mkdirSync(repositoryRoot);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const relative of helper.CODE_PATHS){const file=path.join(repositoryRoot,relative);fs.mkdirSync(path.dirname(file),{recursive:true});fs.copyFileSync(path.join(__dirname,'..',relative),file);}
  const p7={theoryId:'wall',builder:'saved_wall',candidate:{present:false,id:null},validationStatus:'SAVED',decisionStatus:'ADOPTED_BY_USER',blockerCode:null,productionAdoptionStatus:'OWNER_APPROVED_PURCHASE_SKIP_ACTIVE',candidateAdoptionStatus:'APPROVED_IMPLEMENTED',nextAllowedAction:'SAVED_NEXT',productionChanged:false};
  const p8={theoryId:'wall',builder:p7.builder,decisionStatus:p7.decisionStatus,blockerCode:null,productionAdoptionStatus:p7.productionAdoptionStatus,productionChanged:false,candidateDiscovery:{candidatePresent:false,candidate:null},evidenceAccumulation:{raceCount:0,useCount:null,evaluatedCount:0,formalEvidenceAvailable:false},eligibility:{state:'SAVED'},nextAction:'SAVED_NEXT',validationHandoff:null,unknown:{missing:null,observed:false,count:0,instruction:'$(never execute)'}};
  const reports={phase7:{schemaVersion:1,analysisId:'theory-validation-phase7-lifecycle-v1',sourceGeneratedAt:'2026-11-20T23:00:00+09:00',coreVersion:'saved',productionChanged:false,phaseComplete:true,summary:{theories:1},rows:[p7]},phase8:{schemaVersion:1,analysisId:'theory-validation-phase8-cycle-v1',generatedAt:'2026-11-20T23:10:00+09:00',sourceCoverageGeneratedAt:'2026-11-20T13:00:00Z',coreVersion:'saved',productionChanged:false,phaseComplete:true,summary:{theories:1},rows:[p8]}};
  const extra=v2?savedSameStake(reports):null;if(v2){const file=path.join(repositoryRoot,research.SAME_STAKE_PATH);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(extra,null,2)+'\n');}
  for(const[k,relative]of Object.entries(research.SOURCE_PATHS)){const full=path.join(repositoryRoot,relative);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,JSON.stringify(reports[k],null,2)+'\n');}
  const git=args=>execFileSync('git',['-C',repositoryRoot,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();git(['init','-q']);git(['remote','add','origin','https://github.com/'+research.SOURCE_REPOSITORY]);
  const commit=()=>{git(['add','.']);git(['-c','user.name=Research Backup Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic backup restore fixture']);return git(['rev-parse','HEAD']);};
  const ref=commit(),sourceDir=path.join(root,'received'),status=research.exportLedger({repositoryRoot,inputRoot:repositoryRoot,sourceRef:ref,output:sourceDir,exportedAt:TIME,...(v2?{savedSameStake:research.SAME_STAKE_VERSION}:{})});
  const names=v2?helper.V2_FILES:helper.FILES,files=Object.fromEntries(names.filter(n=>n!=='receipt.json').map(n=>{const b=fs.readFileSync(path.join(sourceDir,n));return[n,{bytes:b.length,sha256:sha256(b)}];}));
  const oldCode={ref:'b'.repeat(40),status:'committed-receiver-query-and-projection-dependencies',files:[{path:'synthetic-historical-receiver.cjs',gitBlob:'c'.repeat(40),sha256:'d'.repeat(64),bytes:1}]};
  const receipt={version:'chappy-research-receipt-v1',status:'complete',sourceRepository:research.SOURCE_REPOSITORY,producerContract:research.VERSION,statusSha256:status.statusSha256,readRef:ref,producerCodeRef:ref,producerExportedAtUtc:TIME,readCommittedAtUtc:status.readCommittedAtUtc,reportTimes:{phase7GeneratedAt:null,phase6InputGeneratedAt:reports.phase7.sourceGeneratedAt,phase8GeneratedAt:reports.phase8.generatedAt,phase8CoverageGeneratedAt:reports.phase8.sourceCoverageGeneratedAt},producerInputs:status.inputs,receivedAtUtc:TIME,receiptClockSource:'fixture-injected-module-clock',rows:{research:1,manifest:12},files,receiverCode:oldCode,validation:{externalStatusAndIdentityPins:true,allFiveFilesSha256:true,savedRowsAndManifestProjection:true,originalInputFilesRead:false,sourceFilesWritten:false},accounting:'saved-research-status-not-model-or-actual-purchase-settlement',windowsExcelRefresh:'not_verified'};
  if(v2){receipt.version='chappy-research-receipt-v2';receipt.producerContract=research.V2_VERSION;receipt.rows={research:status.rows,manifest:14,sameStake:6};delete receipt.validation.allFiveFilesSha256;receipt.validation.allSixFilesSha256=true;receipt.reportTimes.sameStakeGeneratedAt=extra.generatedAt;receipt.reportTimes.sameStakeActivatedAt=extra.activatedAt;}
  const b=Buffer.from(JSON.stringify(receipt,null,2)+'\n');fs.writeFileSync(path.join(sourceDir,'receipt.json'),b);
  return {root,repositoryRoot,sourceDir,receiptSha256:sha256(b),output:path.join(root,'backup'),createdAtUtc:TIME,git,commit,names,extra};
}
function backup(f){const result=helper.backupResearch(f);return {...f,backupDir:f.output,output:path.join(f.root,'restored'),manifestSha256:result.backupManifestSha256,restoredAtUtc:TIME,backupResult:result};}
function resignReceipt(f,mutate){const p=path.join(f.sourceDir,'receipt.json'),r=JSON.parse(fs.readFileSync(p));mutate(r);const b=Buffer.from(JSON.stringify(r,null,2)+'\n');fs.writeFileSync(p,b);f.receiptSha256=sha256(b);}
test('backup saves six original bytes, reads each back and publishes manifest last with ten fixed code dependencies',t=>{
  const f=fixture(t),before=Object.fromEntries(helper.FILES.map(n=>[n,fs.readFileSync(path.join(f.sourceDir,n))])),writes=[],write=fs.writeFileSync;
  fs.writeFileSync=(file,...args)=>{if(path.dirname(String(file))===f.output)writes.push(path.basename(String(file)));return write(file,...args);};let r;try{r=helper.backupResearch(f);}finally{fs.writeFileSync=write;}
  assert.deepEqual(writes,[...helper.FILES,'backup.json']);assert.equal(r.backupCode.files.length,10);assert.equal(new Set(helper.CODE_PATHS).size,10);assert.equal(r.sourceIdentity.originalReceiverCodeRef,'b'.repeat(40));assert.notEqual(r.backupCode.ref,r.sourceIdentity.originalReceiverCodeRef);
  for(const n of helper.FILES){assert.deepEqual(fs.readFileSync(path.join(f.sourceDir,n)),before[n]);assert.deepEqual(fs.readFileSync(path.join(f.output,n)),before[n]);assert.equal(r.files[n].sha256,sha256(before[n]));}
  assert.equal(r.backupManifestSha256,sha256(fs.readFileSync(path.join(f.output,'backup.json'))));assert.equal(r.validation.researchRecomputed,false);assert.equal(r.independentLongTermBackup,'not_verified');assert.equal(r.windowsExcelRefresh,'not_verified');
});
test('restore to a new directory reads all six exact bytes back and preserves original receipt last',t=>{
  const f=backup(fixture(t)),writes=[],write=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{if(path.dirname(String(file))===f.output)writes.push(path.basename(String(file)));return write(file,...args);};let r;try{r=helper.restoreResearch(f);}finally{fs.writeFileSync=write;}
  assert.deepEqual(writes,helper.FILES);assert.deepEqual(fs.readdirSync(f.output).sort(),helper.FILES.slice().sort());assert.equal(r.status,'restore-verified');assert.equal(r.sourceReceiptSha256,f.receiptSha256);assert.equal(r.sourceIdentity.originalReceivedAtUtc,TIME);assert.equal(r.sourceIdentity.reportTimes.phase6InputGeneratedAt,'2026-11-20T23:00:00+09:00');assert.equal(r.sourceIdentity.reportTimes.phase7GeneratedAt,null);assert.equal(r.restoreCode.files.length,10);
  for(const n of helper.FILES)assert.deepEqual(fs.readFileSync(path.join(f.output,n)),fs.readFileSync(path.join(f.sourceDir,n)));
  assert.equal(r.validation.originalReceiptUnchanged,true);assert.equal(r.independentLongTermBackup,'not_verified');
});
test('external receipt and backup manifest pins are mandatory; source hash itself is not a new independent pin',t=>{
  const f=fixture(t);for(const receiptSha256 of ['',undefined,'f'.repeat(64)])assert.throws(()=>helper.verifyReceived({...f,receiptSha256}));assert.equal(fs.existsSync(f.output),false);
  const b=backup(f);for(const manifestSha256 of ['',undefined,'a'.repeat(64)])assert.throws(()=>helper.restoreResearch({...b,manifestSha256}));assert.equal(fs.existsSync(b.output),false);
});
test('source missing/extra/corrupt bytes and wrong receipt family stop before a backup is created',t=>{
  const f=fixture(t),p=path.join(f.sourceDir,'README.txt'),bytes=fs.readFileSync(p);fs.appendFileSync(p,'x');assert.throws(()=>helper.backupResearch(f),/fingerprint/);fs.writeFileSync(p,bytes);
  fs.writeFileSync(path.join(f.sourceDir,'extra'),'x');assert.throws(()=>helper.verifyReceived(f),/file_set/);fs.unlinkSync(path.join(f.sourceDir,'extra'));fs.unlinkSync(p);assert.throws(()=>helper.verifyReceived(f),/file_set/);fs.writeFileSync(p,bytes);
  resignReceipt(f,r=>r.version='chappy-weekly-receipt-v1');assert.throws(()=>helper.backupResearch(f),/contract/);assert.equal(fs.existsSync(f.output),false);
});
test('even re-pinned receipt must retain source hashes, ref/times, saved counts and no-write boundary',t=>{
  for(const change of [r=>r.files['README.txt'].bytes++,r=>r.statusSha256='a'.repeat(64),r=>r.readRef='e'.repeat(40),r=>r.producerCodeRef='e'.repeat(40),r=>r.rows.research=2,r=>r.producerExportedAtUtc='2026-01-01T00:00:00Z',r=>r.validation.sourceFilesWritten=true,r=>r.validation.originalInputFilesRead=true,r=>r.producerInputs=[],r=>r.receiverCode.ref='main']){
    const f=fixture(t);resignReceipt(f,change);assert.throws(()=>helper.backupResearch(f));assert.equal(fs.existsSync(f.output),false);
  }
});
test('backup payload corruption, missing complete marker and re-pinned forged manifest metadata stop restore',t=>{
  for(const change of [m=>m.sourceIdentity.readRef='a'.repeat(40),m=>m.files['receipt.json'].sha256='a'.repeat(64),m=>m.status='partial',m=>m.independentLongTermBackup='verified',m=>m.backupCode.files.pop(),m=>m.validation.researchRecomputed=true]){
    const f=backup(fixture(t)),p=path.join(f.backupDir,'backup.json'),m=JSON.parse(fs.readFileSync(p));change(m);const b=Buffer.from(JSON.stringify(m,null,2)+'\n');fs.writeFileSync(p,b);f.manifestSha256=sha256(b);assert.throws(()=>helper.restoreResearch(f));assert.equal(fs.existsSync(f.output),false);
  }
  const f=backup(fixture(t)),p=path.join(f.backupDir,'README.txt');fs.appendFileSync(p,'x');assert.throws(()=>helper.restoreResearch(f),/fingerprint/);fs.unlinkSync(path.join(f.backupDir,'backup.json'));assert.throws(()=>helper.restoreResearch(f),/file_set/);
});
test('symlink/hardlink inputs and non-UTF8 or oversized metadata are bounded and rejected',t=>{
  const f=fixture(t),p=path.join(f.sourceDir,'README.txt'),bytes=fs.readFileSync(p),hard=path.join(f.root,'hard');fs.linkSync(p,hard);assert.throws(()=>helper.backupResearch(f),/single_link/);fs.unlinkSync(hard);
  fs.unlinkSync(p);fs.writeFileSync(path.join(f.root,'target'),bytes);fs.symlinkSync(path.join(f.root,'target'),p);assert.throws(()=>helper.backupResearch(f),/symlink/);fs.unlinkSync(p);fs.writeFileSync(p,bytes);
  const r=path.join(f.sourceDir,'receipt.json');fs.writeFileSync(r,Buffer.from([255]));f.receiptSha256=sha256(fs.readFileSync(r));assert.throws(()=>helper.verifyReceived(f),/invalid_utf8_or_json/);
  fs.writeFileSync(r,Buffer.alloc(helper.METADATA_BYTES+1));assert.throws(()=>helper.verifyReceived(f),/source_bytes_limit/);assert.equal(fs.existsSync(f.output),false);
});
test('backup/restore protect existing and partial directories, Git, overlap, managed roots and linked ancestors',t=>{
  const f=fixture(t);fs.mkdirSync(f.output);fs.writeFileSync(path.join(f.output,'user'),'keep');assert.throws(()=>helper.backupResearch(f),/new_copy/);assert.equal(fs.readFileSync(path.join(f.output,'user'),'utf8'),'keep');
  for(const output of [path.join(f.sourceDir,'nested'),path.join(f.repositoryRoot,'nested'),f.root])assert.throws(()=>helper.backupResearch({...f,output}));
  for(const marker of ['receipt.json','backup.json','.chappy-excel-root.json']){const root=path.join(f.root,'managed-'+marker);fs.mkdirSync(root);fs.writeFileSync(path.join(root,marker),'{}');assert.throws(()=>helper.backupResearch({...f,output:path.join(root,'nested')}),/managed_root/);}
  const link=path.join(f.root,'link');fs.symlinkSync(f.root,link);assert.throws(()=>helper.backupResearch({...f,output:path.join(link,'new')}),/symlink/);
  const b=backup({...f,output:path.join(f.root,'valid-backup')});assert.throws(()=>helper.restoreResearch({...b,output:path.join(b.backupDir,'nested')}));fs.mkdirSync(b.output);assert.throws(()=>helper.restoreResearch(b),/new_copy/);
});
test('both actions require current public-origin code and every imported dependency at HEAD',t=>{
  const f=fixture(t),b=backup(f);f.git(['remote','set-url','origin','https://example.test/private']);assert.throws(()=>helper.backupResearch({...f,output:path.join(f.root,'new-backup')}),/public_origin/);assert.throws(()=>helper.restoreResearch(b),/public_origin/);
  f.git(['remote','set-url','origin','https://github.com/'+research.SOURCE_REPOSITORY]);fs.appendFileSync(path.join(f.repositoryRoot,'scripts/export-excel-research-ledger.cjs'),'\n// synthetic changed code\n');f.commit();assert.throws(()=>helper.restoreResearch(b),/committed_copy/);assert.throws(()=>helper.backupResearch({...f,output:path.join(f.root,'new-backup')}),/committed_copy/);
});
test('interruption preserves incomplete backup/restore without replacement or a false complete marker',t=>{
  const f=fixture(t),write=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{if(String(file)===path.join(f.output,'manifest.csv'))throw new Error('synthetic interruption');return write(file,...args);};try{assert.throws(()=>helper.backupResearch(f),/interruption/);}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(f.output,'backup.json')),false);assert.throws(()=>helper.backupResearch(f),/new_copy/);
  const b=backup({...f,output:path.join(f.root,'another-backup')});fs.writeFileSync=(file,...args)=>{if(String(file)===path.join(b.output,'receipt.json'))throw new Error('synthetic interruption');return write(file,...args);};try{assert.throws(()=>helper.restoreResearch(b),/interruption/);}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(b.output,'receipt.json')),false);assert.throws(()=>helper.restoreResearch(b),/new_copy/);
});
test('readback mismatch prevents complete backup manifest and original restore receipt publication',t=>{
  const f=fixture(t),write=fs.writeFileSync;fs.writeFileSync=(file,bytes,...args)=>write(file,path.basename(String(file))==='README.txt'?Buffer.from('bad'):bytes,...args);try{assert.throws(()=>helper.backupResearch(f),/readback/);}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(f.output,'backup.json')),false);assert.equal(fs.existsSync(path.join(f.output,'receipt.json')),false);
  const b=backup({...f,output:path.join(f.root,'another-backup')});fs.writeFileSync=(file,bytes,...args)=>write(file,path.dirname(String(file))===b.output&&path.basename(String(file))==='README.txt'?Buffer.from('bad'):bytes,...args);try{assert.throws(()=>helper.restoreResearch(b),/readback/);}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(b.output,'receipt.json')),false);
});
test('new operation clocks normalize to UTC while historical source/receive clock text is unchanged',t=>{
  const f=fixture(t),b=backup({...f,createdAtUtc:'2026-11-22T09:55:34+09:00'}),r=helper.restoreResearch({...b,restoredAtUtc:'2026-11-22T09:55:35+09:00'});assert.equal(b.backupResult.createdAtUtc,TIME);assert.equal(r.restoredAtUtc,'2026-11-22T00:55:35.000Z');assert.equal(r.sourceIdentity.originalReceivedAtUtc,TIME);
  assert.throws(()=>helper.backupResearch({...f,output:path.join(f.root,'bad-clock'),createdAtUtc:'2026-02-30T00:00:00Z'}),/clock/);
});
test('standalone CLI completes both actions using system clocks and rejects force/clock/duplicate flags',t=>{
  const f=fixture(t),script=path.join(f.repositoryRoot,'scripts/excel-research-backup.cjs'),args=['backup','--repository-root',f.repositoryRoot,'--source-dir',f.sourceDir,'--output',f.output,'--receipt-sha256',f.receiptSha256];
  const b=JSON.parse(execFileSync(process.execPath,[script,...args],{encoding:'utf8'}));assert.equal(b.clockSource,'system-clock');assert.match(b.createdAtUtc,/Z$/);
  const restored=path.join(f.root,'cli-restore'),r=JSON.parse(execFileSync(process.execPath,[script,'restore','--repository-root',f.repositoryRoot,'--backup-dir',f.output,'--output',restored,'--manifest-sha256',b.backupManifestSha256],{encoding:'utf8'}));assert.equal(r.status,'restore-verified');assert.equal(r.clockSource,'system-clock');
  for(const tail of [['--force'],['--created-at',TIME],['--receipt-sha256',f.receiptSha256]])assert.throws(()=>execFileSync(process.execPath,[script,...args,...tail],{stdio:'pipe'}),e=>e.status===1&&!String(e.stderr).includes(f.root)&&String(e.stderr).includes('invalid_or_duplicate_argument'));
});

// Entirely synthetic saved values; no real report or original snapshot is read.
function savedSameStake(data){
  const source=research.SAME_STAKE_PATH;
  const p7={theoryId:'holdPickup',builder:'saved_holdPickup',candidate:{present:true,id:null},validationStatus:'HOLDOUT_VALIDATED',decisionStatus:'REJECTED',blockerCode:'REJECTED_HOLDOUT_ROI_WORSE',productionAdoptionStatus:'CURRENT_PRODUCTION_UNCHANGED',candidateAdoptionStatus:'NOT_ADOPTED',nextAllowedAction:'NONE_CANDIDATE_REJECTED',lastEvaluation:{cohort:source,fingerprint:'synthetic-frozen'},source:[source,'PR #863'],productionChanged:false};
  const p8={theoryId:p7.theoryId,builder:p7.builder,decisionStatus:p7.decisionStatus,blockerCode:p7.blockerCode,productionAdoptionStatus:p7.productionAdoptionStatus,productionChanged:false,evidenceAccumulation:{raceCount:700,useCount:500,evaluatedCount:500,formalEvidenceAvailable:true},candidateDiscovery:{candidatePresent:true,candidate:{theoryId:'holdPickup',candidateId:'existing-remain-pickup-same-stake-v1',candidateFingerprint:'a'.repeat(64),sourceEvidence:[source,'PR #863'],discoveryPeriod:{sourceCohort:'synthetic retrospective split',calendarRangeKnown:false},dataCount:{formalEvidence:500,validation:102,eligible:null},antiPosthoc:{definitionFrozen:true,newThresholdInvented:false,mayRetestRejectedFingerprint:false,requiresChangedEvidenceBasisToReopen:true}}},eligibility:{state:'DUPLICATE_REJECTED'},nextAction:'NONE_REJECTED_FINGERPRINT_LOCKED',validationHandoff:null};
  data.phase7.rows.push(p7);data.phase8.rows.push(p8);data.phase7.summary.theories++;data.phase8.summary.theories++;
  const group=(n,cost)=>({A:{settledRaceCount:n,affectedRaceCount:2,hitCount:3,returnYen:700,rescueCount:0,lostHitCount:0,investmentYen:cost,hitRate:23.5,recoveryRate:41.2,profitYen:-41980},B:{settledRaceCount:n,affectedRaceCount:2,hitCount:3,returnYen:600,rescueCount:1,lostHitCount:1,investmentYen:cost,hitRate:23.5,recoveryRate:39.2,profitYen:-43390},delta:{hitCount:0,returnYen:-100,recoveryRatePoints:-2,rescueCount:1,lostHitCount:1}});
  return {schemaVersion:1,version:research.SAME_STAKE_VERSION,generatedAt:'2001-09-08T21:50:46.986Z',activatedAt:'2001-09-01T10:19:20.000Z',status:'candidate-fails-retrospective-holdout-100',productionChanged:false,productionAUnchanged:true,automaticApplication:false,adoptionCandidate:false,usableForPrediction:false,actualPurchase:false,ticketCount:7,stakePerTicketYen:100,discoveryCount:100,holdoutGate:100,discovery:group(100,70000),holdout:group(102,71400),all:group(202,141400),candidateB:{description:'=synthetic candidate',removalGuard:'synthetic fixed guard',oddsUsed:false},decision:'reject-and-advance',methodology:{sourceTiming:'pre_deadline only',officialResultUse:'evaluation only',sameStake:true,sameTicketCount:true,noOutcomeBasedPerRaceSelection:true,warning:'synthetic retrospective split'},unknownRoot:{none:null,observed:false,count:0,instruction:'$(never execute)'}};
}
function resignPayload(f,mutate){
  const names=f.names.filter(n=>n!=='receipt.json'),buffers=Object.fromEntries(names.map(n=>[n,fs.readFileSync(path.join(f.sourceDir,n))]));mutate(buffers);
  const status=JSON.parse(buffers['status.json']);for(const n of Object.keys(status.files))status.files[n]={bytes:buffers[n].length,sha256:sha256(buffers[n])};
  buffers['status.json']=Buffer.from(JSON.stringify(status,null,2)+'\n');buffers.SHA256SUMS=Buffer.from(names.filter(n=>n!=='SHA256SUMS').map(n=>`${sha256(buffers[n])}  ${n}\n`).join(''));
  for(const n of names)fs.writeFileSync(path.join(f.sourceDir,n),buffers[n]);
  resignReceipt(f,r=>{r.statusSha256=sha256(buffers['status.json']);r.files=Object.fromEntries(names.map(n=>[n,{bytes:buffers[n].length,sha256:sha256(buffers[n])}]));});
}
function resignManifest(f,mutate){const file=path.join(f.backupDir,'backup.json'),manifest=JSON.parse(fs.readFileSync(file));mutate(manifest);const bytes=Buffer.from(JSON.stringify(manifest,null,2)+'\n');fs.writeFileSync(file,bytes);f.manifestSha256=sha256(bytes);}
test('v2 backup and restore preserve seven exact files, receipt last and all historical saved values without reprojecting',t=>{
  const f=fixture(t,true),before=Object.fromEntries(f.names.map(n=>[n,fs.readFileSync(path.join(f.sourceDir,n))])),writes=[],write=fs.writeFileSync;
  const original=Object.fromEntries(['projectLedger','projectSameStake','exportLedger'].map(n=>[n,research[n]]));for(const n of Object.keys(original))research[n]=()=>{throw new Error('must not reproject or export');};
  fs.writeFileSync=(file,...args)=>{writes.push(String(file));return write(file,...args);};let b,r;try{b=backup(f);r=helper.restoreResearch(b);}finally{fs.writeFileSync=write;Object.assign(research,original);}
  assert.equal(b.backupResult.version,helper.V2_VERSION);assert.equal(r.version,helper.V2_VERSION);assert.match(r.scope,/seven-files-only/);
  assert.deepEqual(writes.filter(p=>path.dirname(p)===f.output).map(p=>path.basename(p)),[...helper.V2_FILES,'backup.json']);assert.deepEqual(writes.filter(p=>path.dirname(p)===b.output).map(p=>path.basename(p)),helper.V2_FILES);
  assert.deepEqual(fs.readdirSync(f.output).sort(),[...f.names,'backup.json'].sort());assert.deepEqual(fs.readdirSync(b.output).sort(),f.names.slice().sort());
  assert.deepEqual(r.sourceIdentity.rows,{research:2,manifest:14,sameStake:6});assert.equal(r.sourceIdentity.reportTimes.sameStakeGeneratedAt,f.extra.generatedAt);assert.equal(r.sourceIdentity.reportTimes.sameStakeActivatedAt,f.extra.activatedAt);
  assert.equal(r.validation.allSevenFilesSha256,true);assert.equal(r.validation.allSixFilesSha256,undefined);assert.equal(b.backupResult.validation.researchRecomputed,false);assert.equal(r.restoreCode.files.length,10);assert.equal(r.independentLongTermBackup,'not_verified');assert.equal(r.windowsExcelRefresh,'not_verified');
  for(const n of f.names){assert.deepEqual(fs.readFileSync(path.join(f.sourceDir,n)),before[n]);assert.deepEqual(fs.readFileSync(path.join(f.output,n)),before[n]);assert.deepEqual(fs.readFileSync(path.join(b.output,n)),before[n]);assert.equal(r.files[n].sha256,sha256(before[n]));}
  assert.match(before[research.SAME_STAKE_FILE].toString(),/-43390/);assert.match(before[research.SAME_STAKE_FILE].toString(),/39\.2/);assert.match(before['manifest.csv'].toString(),/unknownRoot/);assert.match(before['manifest.csv'].toString(),/never execute/);assert.equal(r.sourceReceiptSha256,f.receiptSha256);
});
test('v2 receipt pins and known contract versions authenticate before any comparison file is opened',t=>{
  for(const change of ['missing-pin','wrong-pin','unknown-version','wrong-family','wrong-producer']){
    const f=fixture(t,true);if(change==='unknown-version')resignReceipt(f,r=>r.version='chappy-research-receipt-v3');if(change==='wrong-family')resignReceipt(f,r=>r.version='chappy-weekly-receipt-v2');if(change==='wrong-producer')resignReceipt(f,r=>r.producerContract=research.VERSION);
    const opened=[],open=fs.openSync;fs.openSync=(file,...args)=>{opened.push(path.basename(String(file)));return open(file,...args);};try{assert.throws(()=>helper.backupResearch({...f,...(change==='missing-pin'?{receiptSha256:''}:change==='wrong-pin'?{receiptSha256:'f'.repeat(64)}:{})}));}finally{fs.openSync=open;}
    assert.deepEqual(opened,change==='missing-pin'?[]:['receipt.json']);assert.equal(fs.existsSync(f.output),false);
  }
});
test('v2 rejects missing/extra/corrupt seventh files, cross-version status and re-pinned saved count or boundary changes',t=>{
  for(const mutate of [r=>r.rows.manifest=12,r=>r.rows.sameStake=5,r=>r.rows.research=3,r=>r.validation.allSixFilesSha256=false,r=>{delete r.validation.allSixFilesSha256;r.validation.allFiveFilesSha256=true;},r=>r.validation.savedRowsAndManifestProjection=false,r=>r.validation.sourceFilesWritten=true,r=>r.validation.originalInputFilesRead=true,r=>r.producerInputs.pop(),r=>delete r.files[research.SAME_STAKE_FILE]]){
    const f=fixture(t,true);resignReceipt(f,mutate);assert.throws(()=>helper.backupResearch(f));assert.equal(fs.existsSync(f.output),false);
  }
  for(const mutate of [s=>s.version=research.VERSION,s=>s.sameStakeRows=5,s=>s.validation.savedSameStakeProjection=false,s=>s.reportGenerationRun='invented']){
    const f=fixture(t,true);resignPayload(f,b=>{const s=JSON.parse(b['status.json']);mutate(s);b['status.json']=Buffer.from(JSON.stringify(s)+'\n');});assert.throws(()=>helper.backupResearch(f));assert.equal(fs.existsSync(f.output),false);
  }
  const f=fixture(t,true),file=path.join(f.sourceDir,research.SAME_STAKE_FILE),bytes=fs.readFileSync(file);fs.appendFileSync(file,'corrupt');assert.throws(()=>helper.backupResearch(f),/fingerprint/);fs.unlinkSync(file);assert.throws(()=>helper.backupResearch(f),/file_set/);fs.writeFileSync(file,bytes);fs.writeFileSync(path.join(f.sourceDir,'extra.csv'),'x');assert.throws(()=>helper.backupResearch(f),/file_set/);
  const legacy=fixture(t);resignReceipt(legacy,r=>{r.version='chappy-research-receipt-v2';r.producerContract=research.V2_VERSION;});assert.throws(()=>helper.backupResearch(legacy),/file_set/);
});
test('v2 backup manifest pin/version/scope and original receipt version cannot fall back to legacy',t=>{
  for(const change of ['missing-pin','wrong-pin','unknown-version','wrong-family','legacy-version']){
    const f=backup(fixture(t,true));if(change==='unknown-version')resignManifest(f,m=>m.version='chappy-research-backup-v3');if(change==='wrong-family')resignManifest(f,m=>m.version='chappy-weekly-backup-v2');if(change==='legacy-version')resignManifest(f,m=>m.version=helper.VERSION);
    const opened=[],open=fs.openSync;fs.openSync=(file,...args)=>{opened.push(path.basename(String(file)));return open(file,...args);};try{assert.throws(()=>helper.restoreResearch({...f,...(change==='missing-pin'?{manifestSha256:''}:change==='wrong-pin'?{manifestSha256:'f'.repeat(64)}:{})}));}finally{fs.openSync=open;}
    assert.deepEqual(opened,change==='missing-pin'?[]:['backup.json']);assert.equal(fs.existsSync(f.output),false);
  }
  for(const mutate of [m=>m.scope='received-research-six-files-only; same-host-copy-not-independent-long-term-backup',m=>m.validation.allSevenFilesSha256=false,m=>{delete m.validation.allSevenFilesSha256;m.validation.allSixFilesSha256=true;},m=>m.sourceIdentity.rows.sameStake=5,m=>m.files[research.SAME_STAKE_FILE].sha256='f'.repeat(64),m=>m.validation.researchRecomputed=true]){
    const f=backup(fixture(t,true));resignManifest(f,mutate);assert.throws(()=>helper.restoreResearch(f));assert.equal(fs.existsSync(f.output),false);
  }
  const f=backup(fixture(t,true)),file=path.join(f.backupDir,'receipt.json'),receipt=JSON.parse(fs.readFileSync(file));receipt.version='chappy-research-receipt-v1';receipt.producerContract=research.VERSION;const bytes=Buffer.from(JSON.stringify(receipt)+'\n');fs.writeFileSync(file,bytes);resignManifest(f,m=>m.sourceReceiptSha256=sha256(bytes));assert.throws(()=>helper.restoreResearch(f));assert.equal(fs.existsSync(f.output),false);
});
test('v2 preserves link, managed/Git/overlap, existing directory, readback and interruption protections',t=>{
  const f=fixture(t,true),file=path.join(f.sourceDir,research.SAME_STAKE_FILE),hard=path.join(f.root,'hard'),bytes=fs.readFileSync(file);fs.linkSync(file,hard);assert.throws(()=>helper.backupResearch(f),/single_link/);fs.unlinkSync(hard);fs.unlinkSync(file);fs.writeFileSync(hard,bytes);fs.symlinkSync(hard,file);assert.throws(()=>helper.backupResearch(f),/symlink/);fs.unlinkSync(file);fs.writeFileSync(file,bytes);
  for(const output of [path.join(f.sourceDir,'nested'),path.join(f.repositoryRoot,'nested'),f.root])assert.throws(()=>helper.backupResearch({...f,output}));
  for(const marker of ['receipt.json','backup.json','.chappy-excel-root.json']){const parent=path.join(f.root,'managed-'+marker);fs.mkdirSync(parent);fs.writeFileSync(path.join(parent,marker),'{}');assert.throws(()=>helper.backupResearch({...f,output:path.join(parent,'nested')}),/managed_root/);}
  const write=fs.writeFileSync;fs.writeFileSync=(p,b,...args)=>write(p,path.dirname(String(p))===f.output&&path.basename(String(p))===research.SAME_STAKE_FILE?Buffer.from('bad'):b,...args);try{assert.throws(()=>helper.backupResearch(f),/readback/);}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(f.output,'backup.json')),false);assert.equal(fs.existsSync(path.join(f.output,'receipt.json')),false);assert.throws(()=>helper.backupResearch(f),/new_copy/);
  const b=backup({...f,output:path.join(f.root,'valid-backup')});fs.writeFileSync=(p,...args)=>{if(String(p)===path.join(b.output,research.SAME_STAKE_FILE))throw new Error('synthetic v2 interruption');return write(p,...args);};try{assert.throws(()=>helper.restoreResearch(b),/interruption/);}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(b.output,'receipt.json')),false);assert.throws(()=>helper.restoreResearch(b),/new_copy/);
});
test('v2 enforces UTF8 and original bundle byte limits after a trusted receipt is re-pinned',t=>{
  for(const bytes of [Buffer.from([255]),Buffer.alloc(research.OUTPUT_BYTES+1)]){
    const f=fixture(t,true);resignPayload(f,b=>b[research.SAME_STAKE_FILE]=bytes);assert.throws(()=>helper.backupResearch(f));assert.equal(fs.existsSync(f.output),false);
  }
});
test('v1 frozen backup descriptors and v2 CLI both restore without changing the original receipt',t=>{
  const old=backup(fixture(t));resignManifest(old,m=>m.backupCode.ref='e'.repeat(40));const r=helper.restoreResearch(old);assert.equal(r.version,helper.VERSION);assert.equal(r.originalBackupCodeRef,'e'.repeat(40));assert.equal(r.validation.allSixFilesSha256,true);assert.deepEqual(fs.readFileSync(path.join(old.output,'receipt.json')),fs.readFileSync(path.join(old.sourceDir,'receipt.json')));
  const f=fixture(t,true),script=path.join(f.repositoryRoot,'scripts/excel-research-backup.cjs');const b=JSON.parse(execFileSync(process.execPath,[script,'backup','--repository-root',f.repositoryRoot,'--source-dir',f.sourceDir,'--output',f.output,'--receipt-sha256',f.receiptSha256],{encoding:'utf8'}));const output=path.join(f.root,'cli-v2-restore');const restored=JSON.parse(execFileSync(process.execPath,[script,'restore','--repository-root',f.repositoryRoot,'--backup-dir',f.output,'--output',output,'--manifest-sha256',b.backupManifestSha256],{encoding:'utf8'}));assert.equal(restored.version,helper.V2_VERSION);assert.equal(restored.clockSource,'system-clock');assert.equal(restored.validation.allSevenFilesSha256,true);for(const n of f.names)assert.deepEqual(fs.readFileSync(path.join(output,n)),fs.readFileSync(path.join(f.sourceDir,n)));
});
