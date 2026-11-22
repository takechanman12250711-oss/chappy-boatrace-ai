'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const receiver=require('./receive-excel-research-ledger.cjs'),research=require('./export-excel-research-ledger.cjs');
const {csv,sha256}=require('./export-excel-csv.cjs');
const TIME='2026-11-22T00:03:54.000Z';
function reports(){
  const rows7=['wall','rejected','blocked'].map((theoryId,i)=>({theoryId,builder:'saved_'+theoryId,candidate:{present:i===0,id:i===0?'wall-frozen':null},validationStatus:'SAVED',decisionStatus:['ADOPTED_BY_USER','REJECTED','PERMANENT_BLOCKER'][i],blockerCode:i===0?null:'FROZEN',productionAdoptionStatus:i===0?'OWNER_APPROVED_PURCHASE_SKIP_ACTIVE':'CURRENT_PRODUCTION_UNCHANGED',candidateAdoptionStatus:i===0?'APPROVED_IMPLEMENTED':'NOT_ADOPTED',nextAllowedAction:'SAVED_NEXT',productionChanged:false}));
  const rows8=rows7.map((row,i)=>({theoryId:row.theoryId,builder:row.builder,decisionStatus:row.decisionStatus,blockerCode:row.blockerCode,productionAdoptionStatus:row.productionAdoptionStatus,productionChanged:false,
    candidateDiscovery:{candidatePresent:row.candidate.present,candidate:i===0?{theoryId:row.theoryId,candidateId:'wall-frozen',fixedDefinition:'=SUM(1,2)\n"saved"',candidateFingerprint:'f'.repeat(64),sourceEvidence:['$(never execute)'],discoveryPeriod:{calendarRangeKnown:false},dataCount:{formalEvidence:null,validation:0,eligible:3}}:null},
    evidenceAccumulation:{raceCount:i===2?null:10,useCount:i===2?null:0,evaluatedCount:0,formalEvidenceAvailable:i===2?null:false},eligibility:{state:'SAVED'},nextAction:'SAVED_NEXT',
    validationHandoff:i===0?{productionAdoption:'STOP_AT_CANDIDATE_FOR_USER_APPROVAL',automaticProductionChange:false}:null,unknown:{missing:null,observed:false,count:0,instruction:'$(never execute)'}}));
  return {phase7:{schemaVersion:1,analysisId:'theory-validation-phase7-lifecycle-v1',sourceGeneratedAt:'2026-11-20T23:00:00+09:00',coreVersion:'saved',productionChanged:false,phaseComplete:true,summary:{theories:3},rows:rows7},phase8:{schemaVersion:1,analysisId:'theory-validation-phase8-cycle-v1',generatedAt:'2026-11-20T23:10:00+09:00',sourceCoverageGeneratedAt:'2026-11-20T13:00:00Z',coreVersion:'saved',productionChanged:false,phaseComplete:true,summary:{theories:3},rows:rows8}};
}
function fixture(t,v2=false){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'研究 query fixture ')),repositoryRoot=path.join(root,'repo');fs.mkdirSync(repositoryRoot);t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const relative of receiver.CODE_PATHS){const full=path.join(repositoryRoot,relative);fs.mkdirSync(path.dirname(full),{recursive:true});fs.copyFileSync(path.join(__dirname,'..',relative),full);}
  const data=reports(),extra=v2?savedSameStake(data):null;if(v2){const file=path.join(repositoryRoot,research.SAME_STAKE_PATH);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(extra,null,2)+'\n');}for(const[k,relative]of Object.entries(research.SOURCE_PATHS)){const full=path.join(repositoryRoot,relative);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,JSON.stringify(data[k],null,2)+'\n');}
  const git=args=>execFileSync('git',['-C',repositoryRoot,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();git(['init','-q']);git(['remote','add','origin','https://github.com/'+research.SOURCE_REPOSITORY]);
  const commit=()=>{git(['add','.']);git(['-c','user.name=Research Query Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic research query']);return git(['rev-parse','HEAD']);};
  const readRef=commit(),inputDir=path.join(root,'input'),status=research.exportLedger({repositoryRoot,inputRoot:repositoryRoot,sourceRef:readRef,output:inputDir,exportedAt:TIME,...(v2?{savedSameStake:research.SAME_STAKE_VERSION}:{})});
  return {root,repositoryRoot,git,commit,data,extra,inputDir,output:path.join(root,'received'),statusSha256:status.statusSha256,readRef,codeRef:readRef,receivedAtUtc:TIME};
}
function resign(f,mutate){
  const fileNames=receiver.filesForVersion(JSON.parse(fs.readFileSync(path.join(f.inputDir,'status.json'))).version);
  const b=Object.fromEntries(fileNames.map(n=>[n,fs.readFileSync(path.join(f.inputDir,n))]));mutate(b);
  const s=JSON.parse(b['status.json']);for(const n of Object.keys(s.files))s.files[n]={bytes:b[n].length,sha256:sha256(b[n])};
  b['status.json']=Buffer.from(JSON.stringify(s,null,2)+'\n');b.SHA256SUMS=Buffer.from(fileNames.filter(n=>n!=='SHA256SUMS').map(n=>`${sha256(b[n])}  ${n}\n`).join(''));
  for(const n of fileNames)fs.writeFileSync(path.join(f.inputDir,n),b[n]);f.statusSha256=sha256(b['status.json']);
}
function changeRows(b,mutate){const rows=receiver.parseCsv(b['research-ledger.csv'],research.HEADERS);mutate(rows);b['research-ledger.csv']=Buffer.from(csv(research.HEADERS,rows,research.OUTPUT_BYTES));}
test('pinned research copies all five exact files, proves 13 runtime dependencies and writes receipt last',t=>{
  const f=fixture(t),before=Object.fromEntries(receiver.FILES.map(n=>[n,fs.readFileSync(path.join(f.inputDir,n))])),writes=[],write=fs.writeFileSync;
  fs.writeFileSync=(file,...args)=>{if(path.dirname(String(file))===f.output)writes.push(path.basename(String(file)));return write(file,...args);};
  let out;try{out=receiver.receiveResearch(f);}finally{fs.writeFileSync=write;}
  assert.deepEqual(writes,[...receiver.FILES,'receipt.json']);assert.deepEqual(out.rows,{research:3,manifest:12});assert.equal(out.receiverCode.files.length,13);assert.equal(new Set(receiver.CODE_PATHS).size,13);
  for(const n of receiver.FILES){assert.deepEqual(fs.readFileSync(path.join(f.inputDir,n)),before[n]);assert.deepEqual(fs.readFileSync(path.join(f.output,n)),before[n]);assert.equal(out.files[n].sha256,sha256(before[n]));}
  assert.equal(out.receiptSha256,sha256(fs.readFileSync(path.join(f.output,'receipt.json'))));assert.equal(out.validation.originalInputFilesRead,false);assert.equal(out.validation.sourceFilesWritten,false);assert.equal(out.windowsExcelRefresh,'not_verified');assert.equal(out.accounting,'saved-research-status-not-model-or-actual-purchase-settlement');
});
test('saved adopted/nested STOP, null/0/false, literal null JSON and original source timestamps remain separate',t=>{
  const f=fixture(t),v=receiver.verifyResearch(f),rows=receiver.parseCsv(v.buffers['research-ledger.csv'],research.HEADERS);
  assert.equal(rows[0].production_adoption_status,'OWNER_APPROVED_PURCHASE_SKIP_ACTIVE');assert.equal(rows[0].candidate_adoption_status,'APPROVED_IMPLEMENTED');assert.equal(rows[0].handoff_production_adoption,'STOP_AT_CANDIDATE_FOR_USER_APPROVAL');
  assert.equal(rows[0].formal_evidence_count,'');assert.equal(rows[0].validation_count,'0');assert.equal(rows[0].calendar_range_known,'false');assert.equal(rows[1].phase7_candidate_present,'false');assert.equal(rows[1].handoff_json,'null');assert.equal(rows[1].handoff_automatic_production_change,'');
  assert.equal(rows[1].evidence_use_count,'0');assert.equal(rows[1].evidence_formal_available,'false');assert.equal(rows[2].evidence_use_count,'');assert.equal(rows[2].evidence_formal_available,'');assert.equal(rows[0].phase7_report_generated_at_utc,'');assert.equal(v.reportTimes.phase7GeneratedAt,null);assert.equal(v.reportTimes.phase6InputGeneratedAt,f.data.phase7.sourceGeneratedAt);
  assert.equal(JSON.parse(rows[0].phase8_row_json).candidateDiscovery.candidate.fixedDefinition,'=SUM(1,2)\n"saved"');assert.deepEqual(JSON.parse(rows[0].phase8_row_json).unknown,f.data.phase8.rows[0].unknown);
});
test('receive clock normalizes an offset to UTC Z without changing saved report text',t=>{
  const f=fixture(t),out=receiver.receiveResearch({...f,receivedAtUtc:'2026-11-22T09:03:54+09:00'});assert.equal(out.receivedAtUtc,TIME);assert.equal(out.reportTimes.phase6InputGeneratedAt,'2026-11-20T23:00:00+09:00');assert.equal(out.receiptClockSource,'fixture-injected-module-clock');
});
test('external status/read/producer pins are mandatory and distinct from current receiver code',t=>{
  const f=fixture(t);for(const changes of [{statusSha256:''},{statusSha256:'f'.repeat(64)},{readRef:'main'},{readRef:'a'.repeat(40)},{codeRef:'b'.repeat(40)}])assert.throws(()=>receiver.verifyResearch({...f,...changes}));
  resign(f,b=>{const s=JSON.parse(b['status.json']);s.code.ref='c'.repeat(40);b['status.json']=Buffer.from(JSON.stringify(s,null,2)+'\n');const m=receiver.parseCsv(b['manifest.csv'],research.MANIFEST_HEADERS);for(const r of m)r.exporter_code_ref=s.code.ref;b['manifest.csv']=Buffer.from(csv(research.MANIFEST_HEADERS,m,research.OUTPUT_BYTES));});
  f.codeRef='c'.repeat(40);assert.equal(receiver.receiveResearch(f).producerCodeRef,f.codeRef);
});
test('missing/extra files, checksum ambiguity and unpinned corrupt bytes stop before output',t=>{
  const f=fixture(t),p=path.join(f.inputDir,'README.txt'),original=fs.readFileSync(p);fs.writeFileSync(path.join(f.inputDir,'extra'),'x');assert.throws(()=>receiver.receiveResearch(f),/exact_research_bundle/);fs.unlinkSync(path.join(f.inputDir,'extra'));
  fs.unlinkSync(p);assert.throws(()=>receiver.verifyResearch(f),/exact_research_bundle/);fs.writeFileSync(p,original);fs.appendFileSync(p,'x');assert.throws(()=>receiver.verifyResearch(f),/checksum/);fs.writeFileSync(p,original);
  fs.appendFileSync(path.join(f.inputDir,'SHA256SUMS'),'\n');assert.throws(()=>receiver.verifyResearch(f),/checksum/);assert.equal(fs.existsSync(f.output),false);
});
test('published v1 README stays protected even if README and checksum list are re-signed together',t=>{
  const f=fixture(t);resign(f,b=>{b['README.txt']=Buffer.from(b['README.txt'].toString().replace('Saved','Other'));});assert.throws(()=>receiver.receiveResearch(f),/published_v1_readme/);assert.equal(fs.existsSync(f.output),false);
});
test('wrong family, incomplete/generation metadata, unknown producer paths and source descriptor changes fail',t=>{
  for(const change of [s=>s.version='excel-weekly-ledger-v1-prototype',s=>s.status='partial',s=>s.reportGenerationRun='invented',s=>s.validation.sourceFilesWritten=true,s=>s.code.files.pop(),s=>s.code.files[0].bytes=-1,s=>s.inputs[0].path='other.json',s=>s.inputs[1].gitBlob='bad',s=>s.rows=0]){
    const f=fixture(t);resign(f,b=>{const s=JSON.parse(b['status.json']);change(s);b['status.json']=Buffer.from(JSON.stringify(s,null,2)+'\n');});assert.throws(()=>receiver.receiveResearch(f));assert.equal(fs.existsSync(f.output),false);
  }
});
test('rehashed flat counts/booleans, duplicate IDs, shared state and unsafe saved row values cannot pass projection',t=>{
  const cases=[r=>r[0].validation_count='9007199254740992',r=>r[0].calendar_range_known='0',r=>r[0].formal_evidence_count='0',r=>r[1].theory_id='wall',r=>r[0].handoff_json='',r=>{const j=JSON.parse(r[0].phase8_row_json);j.decisionStatus='OTHER';r[0].phase8_row_json=JSON.stringify(j);},r=>{const j=JSON.parse(r[0].phase8_row_json);j.evidenceAccumulation.useCount=-1;r[0].phase8_row_json=JSON.stringify(j);},r=>{const j=JSON.parse(r[0].phase8_row_json);j.unknown.count=9007199254740992;r[0].phase8_row_json=JSON.stringify(j);}];
  for(const change of cases){const f=fixture(t);resign(f,b=>changeRows(b,change));assert.throws(()=>receiver.receiveResearch(f));assert.equal(fs.existsSync(f.output),false);}
});
test('rehashed manifest metadata, row counts, time attribution and column order cannot pass',t=>{
  for(const change of [m=>m[0].row_count='4',m=>m[1].phase6_input_generated_at_utc='',m=>m[1].report_generated_at_utc='2026-11-20T23:00:00Z',m=>m[3].sha256='a'.repeat(64),m=>{const j=JSON.parse(m[1].details_json);j.rows=[];m[1].details_json=JSON.stringify(j);}]){
    const f=fixture(t);resign(f,b=>{const m=receiver.parseCsv(b['manifest.csv'],research.MANIFEST_HEADERS);change(m);b['manifest.csv']=Buffer.from(csv(research.MANIFEST_HEADERS,m,research.OUTPUT_BYTES));});assert.throws(()=>receiver.receiveResearch(f));
  }
  const f=fixture(t);resign(f,b=>b['research-ledger.csv']=Buffer.from(b['research-ledger.csv'].toString().replace('"theory_id","builder"','"builder","theory_id"')));assert.throws(()=>receiver.receiveResearch(f),/csv_schema/);
});
test('hardlinks/symlinks, invalid UTF8 and bounded reads stop without writing a receipt',t=>{
  const f=fixture(t),p=path.join(f.inputDir,'README.txt'),bytes=fs.readFileSync(p),hard=path.join(f.root,'hard');fs.linkSync(p,hard);assert.throws(()=>receiver.receiveResearch(f),/single_link/);fs.unlinkSync(hard);
  fs.unlinkSync(p);fs.writeFileSync(path.join(f.root,'target'),bytes);fs.symlinkSync(path.join(f.root,'target'),p);assert.throws(()=>receiver.receiveResearch(f),/symlink/);fs.unlinkSync(p);fs.writeFileSync(p,bytes);
  const s=path.join(f.inputDir,'status.json');fs.writeFileSync(s,Buffer.from([255]));f.statusSha256=sha256(fs.readFileSync(s));assert.throws(()=>receiver.verifyResearch(f),/invalid_utf8_or_json/);
  fs.writeFileSync(s,Buffer.alloc(research.OUTPUT_BYTES+1));assert.throws(()=>receiver.verifyResearch(f),/source_bytes_limit/);assert.equal(fs.existsSync(f.output),false);
});
test('existing/partial/Git/input, old prediction roots and weekly received roots are protected',t=>{
  const f=fixture(t);fs.mkdirSync(f.output);fs.writeFileSync(path.join(f.output,'user'),'keep');assert.throws(()=>receiver.receiveResearch(f),/new_research_output/);assert.equal(fs.readFileSync(path.join(f.output,'user'),'utf8'),'keep');
  for(const output of [path.join(f.inputDir,'nested'),path.join(f.repositoryRoot,'nested'),f.root])assert.throws(()=>receiver.receiveResearch({...f,output}));
  for(const marker of ['.chappy-excel-root.json','receipt.json']){const parent=path.join(f.root,marker[0]==='.'?'predictions':'weekly');fs.mkdirSync(parent);fs.writeFileSync(path.join(parent,marker),'{}');assert.throws(()=>receiver.receiveResearch({...f,output:path.join(parent,'nested')}),/managed_root/);}
  const linked=path.join(f.root,'linked');fs.symlinkSync(f.root,linked);assert.throws(()=>receiver.receiveResearch({...f,output:path.join(linked,'new')}),/symlink/);
});
test('receiver/query/transitive parser must match fixed HEAD and public origin',t=>{
  const f=fixture(t);f.git(['remote','set-url','origin','https://example.test/private']);assert.throws(()=>receiver.receiveResearch(f),/public_origin/);f.git(['remote','set-url','origin','https://github.com/'+research.SOURCE_REPOSITORY]);
  fs.appendFileSync(path.join(f.repositoryRoot,'scripts/receive-excel-weekly-ledger.cjs'),'\n// synthetic different dependency\n');f.commit();assert.throws(()=>receiver.receiveResearch(f),/committed_receiver_query/);assert.equal(fs.existsSync(f.output),false);
});
test('interrupted exclusive copy leaves a protected incomplete directory with no receipt',t=>{
  const f=fixture(t),write=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{if(String(file)===path.join(f.output,'manifest.csv'))throw new Error('synthetic interrupted copy');return write(file,...args);};
  try{assert.throws(()=>receiver.receiveResearch(f),/interrupted/);}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(f.output,'receipt.json')),false);assert.ok(fs.existsSync(path.join(f.output,'README.txt')));assert.throws(()=>receiver.receiveResearch(f),/new_research_output/);
});
test('standalone CLI uses system UTC and rejects force/clock/duplicate options with sanitized errors',t=>{
  const f=fixture(t),script=path.join(f.repositoryRoot,'scripts/receive-excel-research-ledger.cjs'),args=['--repository-root',f.repositoryRoot,'--input-dir',f.inputDir,'--output',f.output,'--status-sha256',f.statusSha256,'--read-ref',f.readRef,'--code-ref',f.codeRef];
  const out=JSON.parse(execFileSync(process.execPath,[script,...args],{encoding:'utf8'}));assert.equal(out.receiptClockSource,'system-clock');assert.match(out.receivedAtUtc,/Z$/);assert.equal(out.windowsExcelRefresh,'not_verified');
  for(const tail of [['--force'],['--received-at',TIME],['--read-ref',f.readRef]])assert.throws(()=>execFileSync(process.execPath,[script,...args,...tail],{stdio:'pipe'}),e=>e.status===1&&!String(e.stderr).includes(f.root)&&String(e.stderr).includes('invalid_or_duplicate_argument'));
});
test('M has exact 46/19 schemas with only six counts/five booleans typed and JSON/ISO/IDs retained as text',()=>{
  const m=fs.readFileSync(path.join(__dirname,'../docs/excel/ChappyResearch.pq'),'utf8'),list=s=>[...s.matchAll(/"([a-z0-9_]+)"/g)].map(x=>x[1]);
  const calls=[...m.matchAll(/ReadTable\("([^\"]+)", \{([^}]+)\},\s*\{([^}]*)\},\s*\{([^}]*)\}/g)];assert.equal(calls.length,3);assert.equal(calls[0][1],'research-ledger.csv');assert.deepEqual(list(calls[0][2]),research.HEADERS);assert.deepEqual(list(calls[0][3]),receiver.INTEGERS);assert.deepEqual(list(calls[0][4]),receiver.BOOLEANS);
  assert.deepEqual(list(calls[1][2]),research.MANIFEST_HEADERS);assert.deepEqual(list(calls[1][3]),['bytes','row_count']);assert.deepEqual(list(calls[1][4]),[]);assert.deepEqual(list(calls[2][2]),research.SAME_STAKE_HEADERS);assert.deepEqual(list(calls[2][3]),research.SAME_STAKE_INTEGERS);assert.deepEqual(list(calls[2][4]),research.SAME_STAKE_BOOLEANS);assert.equal(research.HEADERS.length-receiver.INTEGERS.length-receiver.BOOLEANS.length,35);
  assert.match(m,/does not hash bytes/);assert.match(m,/SET_TRUSTED_RESEARCH_STATUS_SHA256/);assert.match(m,/if value = "" then null else value/);assert.doesNotMatch(m,/Web\.Contents|Expression\.Evaluate|Percentage\.Type|Date\.From|Table\.Combine|current\.json/);
});

// Entirely synthetic saved-value fixture; no repository data or builder is read.
test('v2 receiver verifies saved projection and exact six payload files, preserves seven received bytes for pinned backup',t=>{
  const f=fixture(t,true),original=Object.fromEntries(receiver.V2_FILES.map(n=>[n,fs.readFileSync(path.join(f.inputDir,n))]));
  const out=receiver.receiveResearch(f);assert.equal(out.version,receiver.V2_VERSION);assert.equal(out.producerContract,research.V2_VERSION);assert.deepEqual(out.rows,{research:4,manifest:14,sameStake:6});
  assert.equal(out.validation.allSixFilesSha256,true);assert.equal(out.validation.originalInputFilesRead,false);assert.equal(out.producerInputs[2].path,research.SAME_STAKE_PATH);
  for(const [name,bytes] of Object.entries(original))assert.deepEqual(fs.readFileSync(path.join(f.output,name)),bytes);
  assert.equal(fs.readdirSync(f.output).length,7);assert.equal(out.reportTimes.sameStakeGeneratedAt,f.extra.generatedAt);assert.equal(out.reportTimes.sameStakeActivatedAt,f.extra.activatedAt);
  const saved=require('./excel-research-backup.cjs').verifyReceived({sourceDir:f.output,receiptSha256:out.receiptSha256});assert.deepEqual(saved.receipt.rows,out.rows);assert.equal(Object.keys(saved.files).length,7);
});
test('unknown version or bad external identity pins never open the v2 comparison file',t=>{
  for(const change of ['hash','read','code','version']){
    const f=fixture(t,true);
    if(change==='version')resign(f,b=>{const s=JSON.parse(b['status.json']);s.version='unrecognised-v3';b['status.json']=Buffer.from(JSON.stringify(s)+'\n');});
    const opened=[],open=fs.openSync;fs.openSync=(file,...args)=>{opened.push(String(file));return open(file,...args);};
    try{assert.throws(()=>receiver.verifyResearch({...f,...(change==='hash'?{statusSha256:'f'.repeat(64)}:change==='read'?{readRef:'f'.repeat(40)}:change==='code'?{codeRef:'f'.repeat(40)}:{})}));}finally{fs.openSync=open;}
    assert.deepEqual(opened.map(p=>path.basename(p)),['status.json']);assert.equal(fs.existsSync(f.output),false);
  }
});
test('v2 rehashed duplicate arms, changed flat values, unsafe raw report and broken lineage cannot pass',t=>{
  const mutations=[
    b=>{const r=receiver.parseCsv(b[research.SAME_STAKE_FILE],research.SAME_STAKE_HEADERS);r[1]={...r[0]};b[research.SAME_STAKE_FILE]=Buffer.from(csv(research.SAME_STAKE_HEADERS,r,research.OUTPUT_BYTES));},
    b=>{const r=receiver.parseCsv(b[research.SAME_STAKE_FILE],research.SAME_STAKE_HEADERS);r[0].saved_roi_pct='0.412';b[research.SAME_STAKE_FILE]=Buffer.from(csv(research.SAME_STAKE_HEADERS,r,research.OUTPUT_BYTES));},
    b=>{const m=receiver.parseCsv(b['manifest.csv'],research.MANIFEST_HEADERS),r=m.find(x=>x.item_path===research.SAME_STAKE_PATH),j=JSON.parse(r.details_json);j.actualPurchase=true;r.details_json=JSON.stringify(j);b['manifest.csv']=Buffer.from(csv(research.MANIFEST_HEADERS,m,research.OUTPUT_BYTES));},
    b=>changeRows(b,r=>{const h=r.find(x=>x.theory_id==='holdPickup'),j=JSON.parse(h.phase8_row_json);j.candidateDiscovery.candidate.sourceEvidence=['unrelated'];h.phase8_row_json=JSON.stringify(j);})
  ];
  for(const mutate of mutations){const f=fixture(t,true);resign(f,mutate);assert.throws(()=>receiver.receiveResearch(f));assert.equal(fs.existsSync(f.output),false);}
  const f=fixture(t,true);fs.unlinkSync(path.join(f.inputDir,research.SAME_STAKE_FILE));assert.throws(()=>receiver.verifyResearch(f),/exact_research_bundle/);
});
function savedSameStake(data) {
  const source=research.SAME_STAKE_PATH;
  const p7={theoryId:'holdPickup',builder:'saved_holdPickup',candidate:{present:true,id:null},validationStatus:'HOLDOUT_VALIDATED',decisionStatus:'REJECTED',blockerCode:'REJECTED_HOLDOUT_ROI_WORSE',productionAdoptionStatus:'CURRENT_PRODUCTION_UNCHANGED',candidateAdoptionStatus:'NOT_ADOPTED',nextAllowedAction:'NONE_CANDIDATE_REJECTED',lastEvaluation:{cohort:source,fingerprint:'synthetic-frozen'},source:[source,'PR #863'],productionChanged:false};
  const p8={theoryId:p7.theoryId,builder:p7.builder,decisionStatus:p7.decisionStatus,blockerCode:p7.blockerCode,productionAdoptionStatus:p7.productionAdoptionStatus,productionChanged:false,evidenceAccumulation:{raceCount:700,useCount:500,evaluatedCount:500,formalEvidenceAvailable:true},candidateDiscovery:{candidatePresent:true,candidate:{theoryId:'holdPickup',candidateId:'existing-remain-pickup-same-stake-v1',candidateFingerprint:'a'.repeat(64),sourceEvidence:[source,'PR #863'],discoveryPeriod:{sourceCohort:'synthetic retrospective split',calendarRangeKnown:false},dataCount:{formalEvidence:500,validation:102,eligible:null},antiPosthoc:{definitionFrozen:true,newThresholdInvented:false,mayRetestRejectedFingerprint:false,requiresChangedEvidenceBasisToReopen:true}}},eligibility:{state:'DUPLICATE_REJECTED'},nextAction:'NONE_REJECTED_FINGERPRINT_LOCKED',validationHandoff:null};
  data.phase7.rows.push(p7);data.phase8.rows.push(p8);data.phase7.summary.theories++;data.phase8.summary.theories++;
  const group=(n,cost)=>({A:{settledRaceCount:n,affectedRaceCount:2,hitCount:3,returnYen:700,rescueCount:0,lostHitCount:0,investmentYen:cost,hitRate:23.5,recoveryRate:41.2,profitYen:-41980},B:{settledRaceCount:n,affectedRaceCount:2,hitCount:3,returnYen:600,rescueCount:1,lostHitCount:1,investmentYen:cost,hitRate:23.5,recoveryRate:39.2,profitYen:-43390},delta:{hitCount:0,returnYen:-100,recoveryRatePoints:-2,rescueCount:1,lostHitCount:1}});
  return {schemaVersion:1,version:research.SAME_STAKE_VERSION,generatedAt:'2001-09-08T21:50:46.986Z',activatedAt:'2001-09-01T10:19:20.000Z',status:'candidate-fails-retrospective-holdout-100',productionChanged:false,productionAUnchanged:true,automaticApplication:false,adoptionCandidate:false,usableForPrediction:false,actualPurchase:false,ticketCount:7,stakePerTicketYen:100,discoveryCount:100,holdoutGate:100,discovery:group(100,70000),holdout:group(102,71400),all:group(202,141400),candidateB:{description:'=synthetic candidate',removalGuard:'synthetic fixed guard',oddsUsed:false},decision:'reject-and-advance',methodology:{sourceTiming:'pre_deadline only',officialResultUse:'evaluation only',sameStake:true,sameTicketCount:true,noOutcomeBasedPerRaceSelection:true,warning:'synthetic retrospective split'},unknownRoot:{none:null,observed:false,count:0,instruction:'$(never execute)'}};
}
