'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const ledger = require('./export-excel-research-ledger.cjs');
const research = ledger;
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const TIME = '2026-11-21T20:03:52.000Z';
function reports() {
  const rows7 = ['wall','newEnvironment','raceTrend','flow'].map(theoryId=>({theoryId,builder:'build_'+theoryId,candidate:{present:['wall','flow'].includes(theoryId),id:theoryId==='wall'?'wall-frozen':null},validationStatus:theoryId==='wall'?'PROSPECTIVE_GATE_VALIDATED':'SAVED_STATE',decisionStatus:theoryId==='wall'?'ADOPTED_BY_USER':theoryId==='flow'?'REJECTED':'PERMANENT_BLOCKER',blockerCode:theoryId==='wall'?null:'LOCKED_'+theoryId,productionAdoptionStatus:theoryId==='wall'?'OWNER_APPROVED_PURCHASE_SKIP_ACTIVE':'CURRENT_PRODUCTION_UNCHANGED',candidateAdoptionStatus:theoryId==='wall'?'APPROVED_IMPLEMENTED':'NOT_ADOPTED',nextAllowedAction:theoryId==='flow'?'NONE_CANDIDATE_REJECTED':'SAVED_NEXT',source:['PR #123','data/stats/public-evidence.json'],productionChanged:false}));
  rows7[0].approval={approvedAt:'2026-09-22T23:26:22Z',source:'config/wall-purchase-approval.json'};
  const rows8 = rows7.map(row=>({theoryId:row.theoryId,builder:row.builder,decisionStatus:row.decisionStatus,blockerCode:row.blockerCode,productionAdoptionStatus:row.productionAdoptionStatus,productionChanged:false,
    evidenceAccumulation:row.theoryId==='raceTrend'?{raceCount:null,useCount:null,evaluatedCount:null,formalEvidenceAvailable:null}:{raceCount:10,useCount:0,evaluatedCount:0,formalEvidenceAvailable:false},
    candidateDiscovery:{candidatePresent:row.candidate.present,candidate:row.candidate.present?{theoryId:row.theoryId,candidateId:row.candidate.id||'historical-frozen',candidateFingerprint:'f'.repeat(64),sourceEvidence:['PR #123','$(not executed)'],fixedDefinition:'=SUM(1,2)\n"frozen"',cohortFingerprint:'saved-cohort',discoveryPeriod:{sourceCohort:'saved discovery',calendarRangeKnown:false},dataCount:{formalEvidence:null,validation:0,eligible:3},antiPosthoc:{definitionFrozen:true,newThresholdInvented:false},standaloneCounterfactual:true}:null},
    eligibility:{state:row.theoryId==='wall'?'ELIGIBLE_FOR_VALIDATION':row.theoryId==='flow'?'DUPLICATE_REJECTED':'NO_CANDIDATE',reason:'SAVED_REASON'},nextAction:row.theoryId==='flow'?'NONE_REJECTED_FINGERPRINT_LOCKED':'SAVED_NEXT',validationHandoff:row.theoryId==='wall'?{productionAdoption:'STOP_AT_CANDIDATE_FOR_USER_APPROVAL',automaticProductionChange:false,gate:{current:445,required:100,automaticAtGate:true}}:null,
    unknownFuture:{missing:null,observed:false,count:0,quote:'"value"',line:'one\ntwo'}}));
  return {phase7:{schemaVersion:1,analysisId:'theory-validation-phase7-lifecycle-v1',sourceGeneratedAt:'2026-11-20T22:33:08.854Z',coreVersion:'frozen-core',productionChanged:false,phaseComplete:true,summary:{theories:4,userApproval:0},rows:rows7},phase8:{schemaVersion:1,analysisId:'theory-validation-phase8-cycle-v1',generatedAt:'2026-11-20T22:47:57.723Z',sourceCoverageGeneratedAt:'2026-11-20T21:09:36.835Z',coreVersion:'frozen-core',productionChanged:false,phaseComplete:true,policy:{automaticProductionAdoption:false},summary:{theories:4,userApproval:0},rows:rows8}};
}
function project(data) { return ledger.projectLedger({...data,readRef:'a'.repeat(40),readCommittedAt:TIME,exportedAt:TIME}); }
function fixture(t, v2 = false) {
  const area=fs.mkdtempSync(path.join(os.tmpdir(),'研究 ledger fixture ')),repositoryRoot=path.join(area,'repo');fs.mkdirSync(repositoryRoot);
  t.after(()=>fs.rmSync(area,{recursive:true,force:true}));
  const data=reports(),extra=v2?savedSameStake(data):null;
  if(v2){const file=path.join(repositoryRoot,research.SAME_STAKE_PATH);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(extra,null,2)+'\n');}
  for(const[k,relative]of Object.entries(ledger.SOURCE_PATHS)){const full=path.join(repositoryRoot,relative);fs.mkdirSync(path.dirname(full),{recursive:true});fs.writeFileSync(full,JSON.stringify(data[k],null,2)+'\n');}
  for(const relative of ledger.CODE_PATHS){const full=path.join(repositoryRoot,relative);fs.mkdirSync(path.dirname(full),{recursive:true});fs.copyFileSync(path.join(__dirname,'..',relative),full);}
  const git=args=>execFileSync('git',['-C',repositoryRoot,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git(['init','-q']);git(['remote','add','origin','https://github.com/'+ledger.SOURCE_REPOSITORY]);git(['add','.']);
  const commit=()=>{git(['add','.']);git(['-c','user.name=Research Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic saved research fixture']);return git(['rev-parse','HEAD']);};
  const sourceRef=commit();return{area,repositoryRoot,inputRoot:repositoryRoot,sourceRef,output:path.join(area,'output'),exportedAt:TIME,data,extra,...(v2?{savedSameStake:research.SAME_STAKE_VERSION}:{}),git,commit};
}
// An independent consumer decoder for the emitted quoted CSV dialect.
function decodeCsv(bytes) {
  assert.deepEqual([...bytes.subarray(0,3)],[239,187,191]);
  const text=bytes.subarray(3).toString('utf8'),rows=[];let i=0;
  while(i<text.length){const row=[];for(;;){assert.equal(text[i++],'"');let cell='';for(;;){assert.ok(i<text.length);const c=text[i++];if(c!=='"'){cell+=c;continue;}if(text[i]==='"'){cell+='"';i++;continue;}break;}row.push(cell);if(text[i]===','){i++;continue;}assert.equal(text.slice(i,i+2),'\r\n');i+=2;break;}rows.push(row);}
  const headers=rows.shift();return{headers,rows:rows.map(values=>Object.fromEntries(headers.map((h,index)=>[h,values[index]])))};
}
test('saved adopted state, nested STOP, separate next actions and unknown row fields are copied without operations',()=>{
  const data=reports(),before=clone(data);data.phase8.rows.reverse();const output=project(data),wall=output[0];
  assert.deepEqual(output.map(x=>x.theory_id),['wall','newEnvironment','raceTrend','flow']);
  assert.equal(wall.phase7_decision_status,'ADOPTED_BY_USER');assert.equal(wall.production_adoption_status,'OWNER_APPROVED_PURCHASE_SKIP_ACTIVE');assert.equal(wall.candidate_adoption_status,'APPROVED_IMPLEMENTED');
  assert.equal(wall.handoff_production_adoption,'STOP_AT_CANDIDATE_FOR_USER_APPROVAL');assert.equal(wall.handoff_automatic_production_change,false);
  assert.equal(JSON.parse(wall.handoff_json).gate.automaticAtGate,true);assert.equal(wall.phase7_report_generated_at_utc,null);assert.equal(wall.phase6_input_generated_at_utc,data.phase7.sourceGeneratedAt);
  assert.equal(wall.phase8_report_generated_at_utc,data.phase8.generatedAt);assert.equal(wall.phase8_coverage_generated_at_utc,data.phase8.sourceCoverageGeneratedAt);
  assert.notEqual(output[3].phase7_next_allowed_action,output[3].phase8_next_action);assert.match(output[3].missing_evidence_json,/no inference or recomputation/);
  for(const row of output){assert.deepEqual(JSON.parse(row.phase7_row_json),before.phase7.rows.find(x=>x.theoryId===row.theory_id));assert.deepEqual(JSON.parse(row.phase8_row_json),before.phase8.rows.find(x=>x.theoryId===row.theory_id));}
  data.phase8.rows.reverse();assert.deepEqual(data,before);
});
test('null, absent, false, zero and original candidate JSON retain distinct meanings',()=>{
  const data=reports(),rows=project(data),zero=rows[1],missing=rows[2];
  assert.equal(zero.evidence_use_count,0);assert.equal(zero.evidence_formal_available,false);assert.equal(missing.evidence_use_count,null);assert.equal(missing.evidence_formal_available,null);
  assert.equal(rows[0].formal_evidence_count,null);assert.equal(rows[0].validation_count,0);assert.equal(rows[0].eligible_count,3);assert.equal(rows[0].calendar_range_known,false);
  assert.equal(rows[0].report_generation_commit_status,'not-recorded-in-selected-saved-report-contracts');
  assert.equal(missing.candidate_id,null);assert.equal(JSON.parse(missing.phase8_row_json).candidateDiscovery.candidate,null);assert.equal(Object.hasOwn(JSON.parse(missing.phase8_row_json),'approval'),false);
});
test('unsupported report contracts, duplicates, missing IDs and contradictory saved shared states stop',()=>{
  const alterations=[d=>d.phase7.schemaVersion=2,d=>d.phase8.analysisId='other',d=>d.phase8.coreVersion='other',d=>d.phase8.rows.pop(),d=>d.phase8.rows[1].theoryId='wall',d=>d.phase8.rows[0].decisionStatus='CANDIDATE_FOR_USER_APPROVAL',d=>d.phase8.rows[0].productionAdoptionStatus='NOT_ADOPTED',d=>d.phase8.rows[0].blockerCode='x',d=>d.phase8.rows[0].productionChanged=true,d=>d.phase8.rows[0].builder='other',d=>d.phase8.rows[0].candidateDiscovery.candidate.candidateId='other',d=>d.phase8.rows[1].candidateDiscovery.candidatePresent=true,d=>d.phase7.sourceGeneratedAt='2026-02-30T00:00:00Z',d=>d.phase8.generatedAt='not a time'];
  for(const alter of alterations){const d=reports();alter(d);assert.throws(()=>project(d));}
});
test('full row JSON never silently changes nonfinite, negative-zero, unsafe-integer or non-JSON values',()=>{
  for(const value of [Infinity,-Infinity,NaN,-0,9007199254740992,undefined,BigInt(1),new Date()]){const d=reports();d.phase8.rows[0].unknownFuture.value=value;assert.throws(()=>project(d),/unsupported_json/);}
});
test('known flat scalar and container types cannot become misleading CSV strings or zero/false',()=>{
  const alterations=[d=>d.phase8.rows[0].candidateDiscovery.candidate.dataCount.formalEvidence={bad:1},d=>d.phase8.rows[0].evidenceAccumulation.formalEvidenceAvailable='false',d=>{d.phase7.rows[0].blockerCode=[];d.phase8.rows[0].blockerCode=[];},d=>d.phase8.rows[0].candidateDiscovery.candidate.fixedDefinition={instruction:'x'},d=>d.phase8.rows[0].candidateDiscovery.candidate.dataCount=[],d=>d.phase8.rows[0].candidateDiscovery.candidate.discoveryPeriod=[],d=>d.phase8.rows[0].candidateDiscovery.candidate.discoveryPeriod.calendarRangeKnown=0,d=>d.phase8.rows[0].candidateDiscovery.candidate.sourceEvidence={},d=>d.phase8.rows[0].candidateDiscovery.candidate.antiPosthoc.definitionFrozen='true',d=>d.phase8.rows[0].candidateDiscovery.candidate.standaloneCounterfactual=1,d=>d.phase8.rows[0].validationHandoff.automaticProductionChange='false',d=>d.phase8.rows[0].validationHandoff.gate.current=-1,d=>d.phase8.rows[0].validationHandoff.gate.automaticAtGate=1,d=>d.phase7.rows[0].candidate.id={},d=>d.phase7.rows[0].candidateAdoptionStatus=false,d=>d.phase7.rows[0].approval=[],d=>d.phase8.rows[0].eligibility.reason={},d=>d.phase8.rows[0].nextAction=[]];
  for(const alter of alterations){const data=reports();alter(data);assert.throws(()=>project(data));}
});
test('fixed-ref exporter preserves sources and produces a separate five-file checked bundle with status last',t=>{
  const f=fixture(t),before=Object.fromEntries(Object.entries(ledger.SOURCE_PATHS).map(([k,p])=>[k,fs.readFileSync(path.join(f.inputRoot,p))]));
  const writes=[],write=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{if(path.dirname(String(file))===f.output)writes.push(path.basename(String(file)));return write(file,...args);};
  let result;try{result=ledger.exportLedger(f);}finally{fs.writeFileSync=write;}
  assert.deepEqual(writes,['research-ledger.csv','manifest.csv','README.txt','SHA256SUMS','status.json']);assert.equal(result.rows,4);assert.equal(result.code.status,'committed-exporter-and-formatter-dependencies');assert.equal(result.reportGenerationCommit,null);assert.equal(result.reportGenerationRun,null);
  assert.equal(result.validation.sourceFilesWritten,false);assert.equal(result.windowsExcelRefresh,'not_verified');
  assert.deepEqual(fs.readdirSync(f.output).sort(),['README.txt','SHA256SUMS','manifest.csv','research-ledger.csv','status.json']);
  for(const[k,p]of Object.entries(ledger.SOURCE_PATHS))assert.deepEqual(fs.readFileSync(path.join(f.inputRoot,p)),before[k]);
  for(const[name,entry]of Object.entries(result.files)){const bytes=fs.readFileSync(path.join(f.output,name));assert.equal(bytes.length,entry.bytes);assert.equal(hash(bytes),entry.sha256);}
  assert.equal(result.statusSha256,hash(fs.readFileSync(path.join(f.output,'status.json'))));
  for(const line of fs.readFileSync(path.join(f.output,'SHA256SUMS'),'utf8').trimEnd().split('\n')){const[digest,name]=line.split('  ');assert.equal(hash(fs.readFileSync(path.join(f.output,name))),digest);}
  const decoded=decodeCsv(fs.readFileSync(path.join(f.output,'research-ledger.csv')));assert.deepEqual(decoded.headers,ledger.HEADERS);assert.equal(decoded.rows[0].fixed_definition,"'=SUM(1,2)\n\"frozen\"");
  assert.equal(JSON.parse(decoded.rows[0].phase8_row_json).candidateDiscovery.candidate.fixedDefinition,'=SUM(1,2)\n"frozen"');assert.equal(decoded.rows[1].evidence_use_count,'0');assert.equal(decoded.rows[1].evidence_formal_available,'false');assert.equal(decoded.rows[2].evidence_use_count,'');
  const manifest=decodeCsv(fs.readFileSync(path.join(f.output,'manifest.csv')));assert.deepEqual(manifest.headers,ledger.MANIFEST_HEADERS);assert.equal(manifest.rows.filter(x=>x.row_kind==='input').length,2);
  assert.equal(manifest.rows.find(x=>x.item_path===ledger.SOURCE_PATHS.phase7).report_generated_at_utc,'');assert.equal(JSON.parse(manifest.rows.find(x=>x.item_path===ledger.SOURCE_PATHS.phase7).details_json).summary.userApproval,0);
  assert.throws(()=>ledger.exportLedger(f),/new_output_directory_required/);
});
test('tampered blobs, uncommitted runtime code and unsupported origins never create output',t=>{
  const f=fixture(t),file=path.join(f.inputRoot,ledger.SOURCE_PATHS.phase7),original=fs.readFileSync(file);
  fs.appendFileSync(file,' ');assert.throws(()=>ledger.exportLedger(f),/fixed_read_ref_blob_mismatch/);fs.writeFileSync(file,original);
  f.git(['remote','set-url','origin','https://example.test/private']);assert.throws(()=>ledger.exportLedger(f),/configured_public_origin_required/);f.git(['remote','set-url','origin','https://github.com/'+ledger.SOURCE_REPOSITORY]);
  const code=path.join(f.repositoryRoot,ledger.CODE_PATHS[0]);fs.appendFileSync(code,'\n// committed different bytes\n');f.sourceRef=f.commit();assert.throws(()=>ledger.exportLedger(f),/committed_exporter_and_formatter_dependencies/);assert.equal(fs.existsSync(f.output),false);
});
test('a Git +09:00 read commit retains its instant and exports UTC Z without rewriting saved report times',t=>{
  const f=fixture(t),raw='2026-11-22T03:57:37+09:00',expected='2026-11-21T18:57:37.000Z';
  f.data.phase7.sourceGeneratedAt='2026-11-21T07:33:08.854+09:00';f.data.phase8.generatedAt='2026-11-21T07:47:57.723+09:00';f.data.phase8.sourceCoverageGeneratedAt='2026-11-21T06:09:36.835+09:00';
  for(const[k,relative]of Object.entries(ledger.SOURCE_PATHS))fs.writeFileSync(path.join(f.inputRoot,relative),JSON.stringify(f.data[k],null,2)+'\n');f.git(['add','.']);
  execFileSync('git',['-C',f.repositoryRoot,'-c','user.name=Research Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','--allow-empty','-qm','offset timestamp fixture'],{stdio:['ignore','pipe','pipe'],env:{...process.env,GIT_AUTHOR_DATE:raw,GIT_COMMITTER_DATE:raw}});
  f.sourceRef=f.git(['rev-parse','HEAD']);assert.equal(f.git(['show','-s','--format=%cI',f.sourceRef]),raw);
  const result=ledger.exportLedger(f);assert.equal(result.readCommittedAtUtc,expected);assert.equal(Date.parse(result.readCommittedAtUtc),Date.parse(raw));
  assert.ok(ledger.projectLedger({...f.data,readRef:f.sourceRef,readCommittedAt:raw,exportedAt:TIME}).every(row=>row.read_ref_committed_at_utc===expected));
  const rows=decodeCsv(fs.readFileSync(path.join(f.output,'research-ledger.csv'))).rows;
  const manifest=decodeCsv(fs.readFileSync(path.join(f.output,'manifest.csv'))).rows;
  assert.ok(rows.every(row=>row.read_ref_committed_at_utc===expected));assert.ok(manifest.every(row=>row.read_ref_committed_at_utc===expected));
  assert.equal(rows[0].phase6_input_generated_at_utc,f.data.phase7.sourceGeneratedAt);assert.equal(rows[0].phase8_report_generated_at_utc,f.data.phase8.generatedAt);assert.equal(rows[0].phase8_coverage_generated_at_utc,f.data.phase8.sourceCoverageGeneratedAt);
  for(const[k,relative]of Object.entries(ledger.SOURCE_PATHS))assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.inputRoot,relative))),f.data[k]);
});
test('existing user files, Git/input overlap and source links remain untouched',t=>{
  const f=fixture(t);fs.mkdirSync(f.output);fs.writeFileSync(path.join(f.output,'user.txt'),'keep');assert.throws(()=>ledger.exportLedger(f),/new_output_directory_required/);assert.equal(fs.readFileSync(path.join(f.output,'user.txt'),'utf8'),'keep');
  for(const output of [path.join(f.repositoryRoot,'new-output'),f.area])assert.throws(()=>ledger.exportLedger({...f,output}));
  const link=path.join(f.area,'link');fs.symlinkSync(f.repositoryRoot,link,'dir');assert.throws(()=>ledger.exportLedger({...f,inputRoot:link,output:path.join(f.area,'new-output')}),/symlink/);
  const source=path.join(f.repositoryRoot,ledger.SOURCE_PATHS.phase7);fs.linkSync(source,path.join(f.area,'linked-source'));assert.throws(()=>ledger.exportLedger({...f,output:path.join(f.area,'new-output')}),/single_link/);
});
test('exclusive output reservation refuses a directory appearing after validation',t=>{
  const f=fixture(t),mkdir=fs.mkdirSync;
  fs.mkdirSync=(file,...args)=>{if(String(file)===f.output){mkdir(f.output);fs.writeFileSync(path.join(f.output,'user.txt'),'keep');}return mkdir(file,...args);};
  try{assert.throws(()=>ledger.exportLedger(f));}finally{fs.mkdirSync=mkdir;}
  assert.deepEqual(fs.readdirSync(f.output),['user.txt']);assert.equal(fs.readFileSync(path.join(f.output,'user.txt'),'utf8'),'keep');
});
test('an I/O stop leaves an explicit incomplete directory and never removes or overwrites a foreign file',t=>{
  const f=fixture(t),write=fs.writeFileSync;
  fs.writeFileSync=(file,...args)=>{if(String(file)===path.join(f.output,'manifest.csv')){write(path.join(f.output,'user.txt'),'keep',{flag:'wx'});const e=new Error('synthetic denial');e.code='EPERM';throw e;}return write(file,...args);};
  try{assert.throws(()=>ledger.exportLedger(f));}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(f.output,'status.json')),false);assert.equal(fs.readFileSync(path.join(f.output,'user.txt'),'utf8'),'keep');assert.throws(()=>ledger.exportLedger(f),/new_output_directory_required/);
});
test('source growth after stat is bounded and rejected before output creation',t=>{
  const f=fixture(t),source=path.join(f.repositoryRoot,ledger.SOURCE_PATHS.phase7),read=fs.readSync;let injected=false;
  fs.readSync=(...args)=>{if(!injected){injected=true;fs.appendFileSync(source,'x'.repeat(2048));}return read(...args);};
  try{assert.throws(()=>ledger.exportLedger(f),/source_changed_or_bytes_limit/);}finally{fs.readSync=read;}
  assert.equal(fs.existsSync(f.output),false);
});
test('committed invalid UTF8/JSON numbers are refused and CLI errors do not expose local paths',t=>{
  const f=fixture(t),file=path.join(f.repositoryRoot,ledger.SOURCE_PATHS.phase7);fs.writeFileSync(file,Buffer.from([255,254]));f.sourceRef=f.commit();assert.throws(()=>ledger.exportLedger(f),/invalid_utf8_or_json/);assert.equal(fs.existsSync(f.output),false);
  assert.throws(()=>execFileSync(process.execPath,[path.join(__dirname,'export-excel-research-ledger.cjs'),'--force'],{stdio:['ignore','pipe','pipe']}),error=>error.status===1&&!String(error.stderr).includes(f.area)&&String(error.stderr).includes('invalid_or_duplicate_argument'));
});
test('standalone CLI within a committed checkout produces safe receipt JSON without traversing references',t=>{
  const f=fixture(t),args=['--repository-root',f.repositoryRoot,'--input-root',f.inputRoot,'--source-ref',f.sourceRef,'--output',f.output];
  const result=JSON.parse(execFileSync(process.execPath,[path.join(f.repositoryRoot,'scripts/export-excel-research-ledger.cjs'),...args],{encoding:'utf8'}));
  assert.equal(result.status,'complete');assert.equal(result.rows,4);assert.equal(result.readRef,f.sourceRef);assert.notEqual(result.exportedAtUtc,TIME);assert.doesNotMatch(JSON.stringify(result),new RegExp(f.area.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  assert.throws(()=>execFileSync(process.execPath,[path.join(f.repositoryRoot,'scripts/export-excel-research-ledger.cjs'),...args,'--exported-at',TIME],{stdio:'pipe'}),error=>error.status===1);
});

// Entirely synthetic saved-value fixture; no repository data or builder is read.
test('explicit v2 projects six saved arms, preserves full third source and leaves legacy research bytes unchanged',t=>{
  const f=fixture(t,true),before=fs.readFileSync(path.join(f.inputRoot,ledger.SAME_STAKE_PATH));
  const legacy=ledger.exportLedger({...f,savedSameStake:undefined,output:path.join(f.area,'legacy')}),out=ledger.exportLedger(f);
  assert.equal(legacy.version,ledger.VERSION);assert.equal(out.version,ledger.V2_VERSION);assert.equal(out.sameStakeRows,6);assert.equal(out.inputs.length,3);
  assert.deepEqual(fs.readFileSync(path.join(f.output,'research-ledger.csv')),fs.readFileSync(path.join(f.area,'legacy/research-ledger.csv')));
  assert.equal(ledger.HEADERS.length,46);assert.equal(out.inputs[2].sha256,hash(before));assert.equal(out.inputs[2].bytes,before.length);
  assert.deepEqual(fs.readdirSync(f.output).sort(),['README.txt','SHA256SUMS','manifest.csv','research-ledger.csv','same-stake-ledger.csv','status.json']);
  const result=decodeCsv(fs.readFileSync(path.join(f.output,ledger.SAME_STAKE_FILE))),rows=result.rows;
  assert.deepEqual(result.headers,ledger.SAME_STAKE_HEADERS);assert.deepEqual(rows.map(r=>[r.cohort,r.arm]),[['discovery','A'],['discovery','B'],['holdout','A'],['holdout','B'],['all','A'],['all','B']]);
  assert.equal(new Set(rows.map(r=>r.source_git_blob+':'+r.cohort+':'+r.arm)).size,6);
  for(const row of rows){const raw=f.extra[row.cohort][row.arm];assert.equal(row.saved_profit_yen,String(raw.profitYen));assert.equal(row.saved_roi_pct,String(raw.recoveryRate));assert.equal(row.delta_return_yen,String(f.extra[row.cohort].delta.returnYen));assert.equal(row.actual_purchase,'false');assert.equal(row.production_a_unchanged,'true');assert.equal(row.calendar_range_status,'not-recorded-in-original-report');assert.match(row.evidence_scope,/retrospective/);assert.equal(Object.hasOwn(row,'candidate_id'),false);assert.equal(JSON.parse(row.phase8_reference_json).candidateId,'existing-remain-pickup-same-stake-v1');}
  const manifest=decodeCsv(fs.readFileSync(path.join(f.output,'manifest.csv'))).rows,source=manifest.find(r=>r.item_path===ledger.SAME_STAKE_PATH);
  assert.equal(manifest.length,14);assert.equal(source.row_count,'');assert.deepEqual(JSON.parse(source.details_json),f.extra);
  assert.deepEqual(JSON.parse(source.details_json).unknownRoot,{none:null,observed:false,count:0,instruction:'$(never execute)'});
  assert.deepEqual(fs.readFileSync(path.join(f.inputRoot,ledger.SAME_STAKE_PATH)),before);
  assert.match(decodeCsv(fs.readFileSync(path.join(f.output,'research-ledger.csv'))).rows.at(-1).missing_evidence_json,/not dedicated fields in these two reports/);
});
test('v2 rejects unknown mode, absent or unpinned source, unsafe metrics and unreferenced or reopened evidence',t=>{
  const f=fixture(t,true);assert.throws(()=>ledger.exportLedger({...f,savedSameStake:'guessed-v3'}),/unsupported_saved_same_stake_mode/);
  const original=fs.readFileSync(path.join(f.inputRoot,ledger.SAME_STAKE_PATH));fs.appendFileSync(path.join(f.inputRoot,ledger.SAME_STAKE_PATH),' ');assert.throws(()=>ledger.exportLedger(f),/fixed_read_ref_blob_mismatch/);fs.writeFileSync(path.join(f.inputRoot,ledger.SAME_STAKE_PATH),original);
  const project=()=>ledger.projectSameStake({...f.data,sameStake:f.extra,descriptor:{kind:'sameStake',path:ledger.SAME_STAKE_PATH,gitBlob:'a'.repeat(40),sha256:'b'.repeat(64),bytes:100},readRef:f.sourceRef,readCommittedAt:TIME,exportedAt:TIME});
  const changes=[()=>f.extra.ticketCount=8,()=>f.extra.actualPurchase=true,()=>f.extra.holdout.B.profitYen='-1',()=>f.extra.all.delta.returnYen=null,()=>f.extra.holdout.B.investmentYen++,()=>f.extra.methodology.sameStake=false,()=>f.extra.holdout.A.hitRate=Infinity,()=>f.data.phase7.rows.at(-1).source=['other'],()=>f.data.phase7.rows.at(-1).lastEvaluation.cohort='other',()=>f.data.phase8.rows.at(-1).candidateDiscovery.candidate.candidateId='guessed',()=>f.data.phase8.rows.at(-1).candidateDiscovery.candidate.antiPosthoc.mayRetestRejectedFingerprint=true];
  for(const mutate of changes){const data=clone(f.data),raw=clone(f.extra);mutate();assert.throws(project);f.data=data;f.extra=raw;}
  assert.equal(fs.existsSync(f.output),false);
});
function savedSameStake(data) {
  const source=research.SAME_STAKE_PATH;
  const p7={theoryId:'holdPickup',builder:'saved_holdPickup',candidate:{present:true,id:null},validationStatus:'HOLDOUT_VALIDATED',decisionStatus:'REJECTED',blockerCode:'REJECTED_HOLDOUT_ROI_WORSE',productionAdoptionStatus:'CURRENT_PRODUCTION_UNCHANGED',candidateAdoptionStatus:'NOT_ADOPTED',nextAllowedAction:'NONE_CANDIDATE_REJECTED',lastEvaluation:{cohort:source,fingerprint:'synthetic-frozen'},source:[source,'PR #863'],productionChanged:false};
  const p8={theoryId:p7.theoryId,builder:p7.builder,decisionStatus:p7.decisionStatus,blockerCode:p7.blockerCode,productionAdoptionStatus:p7.productionAdoptionStatus,productionChanged:false,evidenceAccumulation:{raceCount:700,useCount:500,evaluatedCount:500,formalEvidenceAvailable:true},candidateDiscovery:{candidatePresent:true,candidate:{theoryId:'holdPickup',candidateId:'existing-remain-pickup-same-stake-v1',candidateFingerprint:'a'.repeat(64),sourceEvidence:[source,'PR #863'],discoveryPeriod:{sourceCohort:'synthetic retrospective split',calendarRangeKnown:false},dataCount:{formalEvidence:500,validation:102,eligible:null},antiPosthoc:{definitionFrozen:true,newThresholdInvented:false,mayRetestRejectedFingerprint:false,requiresChangedEvidenceBasisToReopen:true}}},eligibility:{state:'DUPLICATE_REJECTED'},nextAction:'NONE_REJECTED_FINGERPRINT_LOCKED',validationHandoff:null};
  data.phase7.rows.push(p7);data.phase8.rows.push(p8);data.phase7.summary.theories++;data.phase8.summary.theories++;
  const group=(n,cost)=>({A:{settledRaceCount:n,affectedRaceCount:2,hitCount:3,returnYen:700,rescueCount:0,lostHitCount:0,investmentYen:cost,hitRate:23.5,recoveryRate:41.2,profitYen:-41980},B:{settledRaceCount:n,affectedRaceCount:2,hitCount:3,returnYen:600,rescueCount:1,lostHitCount:1,investmentYen:cost,hitRate:23.5,recoveryRate:39.2,profitYen:-43390},delta:{hitCount:0,returnYen:-100,recoveryRatePoints:-2,rescueCount:1,lostHitCount:1}});
  return {schemaVersion:1,version:research.SAME_STAKE_VERSION,generatedAt:'2001-09-08T21:50:46.986Z',activatedAt:'2001-09-01T10:19:20.000Z',status:'candidate-fails-retrospective-holdout-100',productionChanged:false,productionAUnchanged:true,automaticApplication:false,adoptionCandidate:false,usableForPrediction:false,actualPurchase:false,ticketCount:7,stakePerTicketYen:100,discoveryCount:100,holdoutGate:100,discovery:group(100,70000),holdout:group(102,71400),all:group(202,141400),candidateB:{description:'=synthetic candidate',removalGuard:'synthetic fixed guard',oddsUsed:false},decision:'reject-and-advance',methodology:{sourceTiming:'pre_deadline only',officialResultUse:'evaluation only',sameStake:true,sameTicketCount:true,noOutcomeBasedPerRaceSelection:true,warning:'synthetic retrospective split'},unknownRoot:{none:null,observed:false,count:0,instruction:'$(never execute)'}};
}
