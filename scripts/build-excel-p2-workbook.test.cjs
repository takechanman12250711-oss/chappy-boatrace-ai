'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const workbook = require('./build-excel-p2-workbook.cjs'), view = require('./build-excel-workbook.cjs');
const research = require('./export-excel-research-ledger.cjs'), weekly = require('./export-excel-weekly-ledger.cjs');
const researchReceiver = require('./receive-excel-research-ledger.cjs'), weeklyReceiver = require('./receive-excel-weekly-ledger.cjs');
const {sha256} = require('./export-excel-csv.cjs');
const TIME = '2026-11-22T00:03:54.000Z', ID = '6904533594';
const FORWARD_FIELDS = ['schemaVersion','id','usableForPrediction','automaticApplication','adoptionGate',
  'prospectiveStartDate','variant','checkpointRaces','frozenModuleSha256','actualModuleSha256'];
function reports(){
  const rows7=['wall','rejected','blocked'].map((theoryId,i)=>({theoryId,builder:'saved_'+theoryId,candidate:{present:i===0,id:i===0?'wall-frozen':null},validationStatus:'SAVED',decisionStatus:['ADOPTED_BY_USER','REJECTED','PERMANENT_BLOCKER'][i],blockerCode:i===0?null:'FROZEN',productionAdoptionStatus:i===0?'OWNER_APPROVED_PURCHASE_SKIP_ACTIVE':'CURRENT_PRODUCTION_UNCHANGED',candidateAdoptionStatus:i===0?'APPROVED_IMPLEMENTED':'NOT_ADOPTED',nextAllowedAction:'SAVED_NEXT',productionChanged:false}));
  const rows8=rows7.map((row,i)=>({theoryId:row.theoryId,builder:row.builder,decisionStatus:row.decisionStatus,blockerCode:row.blockerCode,productionAdoptionStatus:row.productionAdoptionStatus,productionChanged:false,
    candidateDiscovery:{candidatePresent:row.candidate.present,candidate:i===0?{theoryId:row.theoryId,candidateId:'wall-frozen',fixedDefinition:'=SUM(1,2)\n"saved"',candidateFingerprint:'f'.repeat(64),sourceEvidence:['$(never execute)'],discoveryPeriod:{calendarRangeKnown:false},dataCount:{formalEvidence:null,validation:0,eligible:3}}:null},
    evidenceAccumulation:{raceCount:i===2?null:10,useCount:i===2?null:0,evaluatedCount:0,formalEvidenceAvailable:i===2?null:false},eligibility:{state:'SAVED'},nextAction:'SAVED_NEXT',
    validationHandoff:i===0?{productionAdoption:'STOP_AT_CANDIDATE_FOR_USER_APPROVAL',automaticProductionChange:false}:null,unknown:{missing:null,observed:false,count:0,instruction:'$(never execute)'}}));
  return {phase7:{schemaVersion:1,analysisId:'theory-validation-phase7-lifecycle-v1',sourceGeneratedAt:'2026-11-20T23:00:00+09:00',coreVersion:'saved',productionChanged:false,phaseComplete:true,summary:{theories:3},rows:rows7},phase8:{schemaVersion:1,analysisId:'theory-validation-phase8-cycle-v1',generatedAt:'2026-11-20T23:10:00+09:00',sourceCoverageGeneratedAt:'2026-11-20T13:00:00Z',coreVersion:'saved',productionChanged:false,phaseComplete:true,summary:{theories:3},rows:rows8}};
}
function fixture(t, v2 = false, alterReport = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), '研究週次 book fixture ')), repositoryRoot = path.join(root, 'repo'); fs.mkdirSync(repositoryRoot);
  t.after(() => fs.rmSync(root, {recursive: true, force: true}));
  for (const relative of workbook.CODE_PATHS) { const file = path.join(repositoryRoot, relative); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.copyFileSync(path.join(__dirname, '..', relative), file); }
  const saved = reports(),extra=v2?savedSameStake(saved):null;
  if(v2){const file=path.join(repositoryRoot,research.SAME_STAKE_PATH);fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,JSON.stringify(extra,null,2)+'\n');}
  saved.phase8.rows[0].candidateDiscovery.candidate.fixedDefinition += ' _x0041_ _x005F_x0041_ \t\r\n日本語🚤&<>';
  for (const [kind, relative] of Object.entries(research.SOURCE_PATHS)) { const file = path.join(repositoryRoot, relative); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, JSON.stringify(saved[kind], null, 2) + '\n'); }
  const git = args => execFileSync('git', ['-C', repositoryRoot, ...args], {encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
  git(['init', '-q']); git(['remote', 'add', 'origin', 'https://github.com/' + research.SOURCE_REPOSITORY]); git(['add', '.']);
  git(['-c','user.name=P2 Workbook Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic P2 workbook fixture']);
  const ref = git(['rev-parse', 'HEAD']), researchInputDir = path.join(root, 'research'), weeklyInputDir = path.join(root, 'weekly');
  const r = research.exportLedger({repositoryRoot, inputRoot: repositoryRoot, sourceRef: ref, output: researchInputDir, exportedAt: TIME,...(v2?{savedSameStake:research.SAME_STAKE_VERSION}:{})});
  const metrics = {races:10,hits:3,hitRate:30,stakeYen:1000,returnYen:700,profitYen:-300,roi:70};
  const arm = {races:20,tickets:40,cost:4000,returned:3200,hits:3,hitRate:15,roi:80};
  const report = {generatedAt:'2026-11-16T01:09:17.539Z',week:{from:'20261109',to:'20261115'},
    chappy:{ledgerGeneratedAt:'2026-11-14T23:25:33.216Z',week:metrics,cumulative:{...metrics,profitYen:0,extra:{count:0,observed:false,missing:null,instruction:'$(never execute)'}}},
    holdPickupForward:{status:'checkpoint-reached',period:{from:'20261029',to:'20261115',days:18,races:20,remainingToCheckpoint:0},generatedAt:'2026-11-16T01:09:04.587Z',
      summary:{main:{baseline:arm,data:{...arm,roi:75,returned:3000},roiDiff:-5,roiDiffCi95:{low:-19.4,high:14.8}},formation:{baseline:arm,data:arm,roiDiff:0,roiDiffCi95:{low:0,high:0}}}}};
  alterReport(report);
  const body = 'Saved weekly.\n\n<details><summary>集計データ（JSON）</summary>\n\n```json\n' + JSON.stringify(report) + '\n```\n</details>\n';
  const comment = {id:Number(ID),url:'https://api.github.com/repos/'+weekly.SOURCE_REPOSITORY+'/issues/comments/'+ID,issue_url:'https://api.github.com/repos/'+weekly.SOURCE_REPOSITORY+'/issues/1442',html_url:'https://github.com/'+weekly.SOURCE_REPOSITORY+'/issues/1442#issuecomment-'+ID,user:{login:'github-actions[bot]',type:'Bot'},created_at:'2026-11-16T01:09:21Z',updated_at:'2026-11-16T01:09:21Z',body};
  const sourceComment = path.join(root, 'comment.json'); fs.writeFileSync(sourceComment, JSON.stringify(comment, null, 2) + '\n');
  const weeklyBodySha256 = sha256(Buffer.from(body)), w = weekly.exportWeekly({repositoryRoot, sourceComment, readRef: ref, commentId: ID, commentUpdatedAt: comment.updated_at, expectedBodySha256: weeklyBodySha256, retrievedAt: TIME, exportedAt: TIME, output: weeklyInputDir});
  return {root, repositoryRoot, researchInputDir, researchStatusSha256: r.statusSha256, researchReadRef: ref, researchCodeRef: ref,
    weeklyInputDir, weeklyStatusSha256: w.statusSha256, weeklyReadRef: ref, weeklyCodeRef: ref, weeklyBodySha256, weeklyCommentId: ID,
    weeklyCommentUpdatedAt: comment.updated_at, builderRef: ref, output: path.join(root, 'p2.xlsx'), git};
}
const READ_XLSX = String.raw`
import sys,json,re,zipfile,xml.etree.ElementTree as ET
S='{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
R='{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 count=len(ET.fromstring(z.read('xl/workbook.xml')).find(S+'sheets'))
 assert count in [5,6]
 assert set(z.namelist())==set(['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/styles.xml']+['xl/worksheets/sheet%d.xml'%i for i in range(1,count+1)])
 assert len(z.namelist())==5+count
 roots={name:ET.fromstring(z.read(name)) for name in z.namelist()}
 assert all(e.get('TargetMode')!='External' and e.tag not in [S+'f',S+'hyperlinks',S+'externalReferences',S+'connections'] for root in roots.values() for e in root.iter())
 result={}
 rels={e.get('Id'):e.get('Target') for e in roots['xl/_rels/workbook.xml.rels']}
 for sheet in roots['xl/workbook.xml'].find(S+'sheets'):
  root=roots['xl/'+rels[sheet.get(R+'id')]]
  assert root.find(S+'autoFilter').get('ref')==root.find(S+'dimension').get('ref')
  assert root.find(S+'sheetViews/'+S+'sheetView/'+S+'pane').get('state')=='frozen'
  values=[]
  for row in root.find(S+'sheetData'):
   assert all(c.get('t')=='inlineStr' for c in row)
   values.append([re.sub(r'_x005F_(x[0-9A-Fa-f]{4}_)|_x([0-9A-Fa-f]{4})_',lambda m:'_'+m[1] if m[1] else chr(int(m[2],16)),''.join(c.find(S+'is').itertext())) for c in row])
  result[sheet.get('name')]=values
 print(json.dumps(result,ensure_ascii=False))
`;
function read(file) { return JSON.parse(execFileSync('python3', ['-c', READ_XLSX, file], {encoding:'utf8',maxBuffer:8*1024*1024})); }
function snapshot(f) { return Object.fromEntries([['research',f.researchInputDir],['weekly',f.weeklyInputDir]].map(([family,dir]) => [family,Object.fromEntries(fs.readdirSync(dir).map(name => [name,fs.readFileSync(path.join(dir,name))]))])); }
function unchanged(f,before) { for (const [family,dir] of [['research',f.researchInputDir],['weekly',f.weeklyInputDir]]) for (const [name,bytes] of Object.entries(before[family])) assert.deepEqual(fs.readFileSync(path.join(dir,name)),bytes); }
function csvRows(dir,file,headers) { return [headers,...weeklyReceiver.parseCsv(fs.readFileSync(path.join(dir,file)),headers).map(row => headers.map(key => row[key]))]; }
test('one book preserves both families independently, all saved CSV cells and missing linkage', t => {
  const f=fixture(t), before=snapshot(f), result=workbook.buildP2Workbook(f), sheets=read(f.output);
  assert.deepEqual(Object.keys(sheets),workbook.SHEETS); assert.deepEqual(result.sheets,workbook.SHEETS);
  for(const [name,dir,file,headers] of [['Research',f.researchInputDir,'research-ledger.csv',research.HEADERS],['ResearchManifest',f.researchInputDir,'manifest.csv',research.MANIFEST_HEADERS],['Weekly',f.weeklyInputDir,'weekly-ledger.csv',weekly.HEADERS],['WeeklyManifest',f.weeklyInputDir,'manifest.csv',weekly.MANIFEST_HEADERS]]) assert.deepEqual(sheets[name],csvRows(dir,file,headers));
  const d=Object.fromEntries(sheets.Dashboard.slice(1));
  assert.equal(d['workbook.crossLedgerRelation'],'not-recorded-no-inference'); assert.equal(d['workbook.settlement'],'not_performed');
  assert.equal(d['workbook.windowsExcelRefresh'],'not_verified'); assert.equal(d['workbook.adoptionChange'],'none'); assert.equal(d['workbook.researchExecution'],'not_performed');
  assert.equal(d['research.producer.reportGenerationCommit'],'null'); assert.equal(d['weekly.producer.reportGenerationRun'],'null');
  assert.equal(d['research.producer.readRef'],f.researchReadRef); assert.equal(d['weekly.producer.sourceComment.bodySha256'],f.weeklyBodySha256);
  assert.equal(d['research.files.status.json.sha256'],f.researchStatusSha256); assert.equal(d['weekly.files.status.json.sha256'],f.weeklyStatusSha256);
  assert.equal(sheets.Dashboard.filter(row=>row[0].startsWith('weekly.forwardMetadata.')).length,20);
  for(const field of FORWARD_FIELDS){assert.equal(d['weekly.forwardMetadata.'+field+'.recorded'],'false');assert.equal(d['weekly.forwardMetadata.'+field+'.value_json'],'');}
  assert.equal(JSON.parse(d['workbook.builder.files']).length,15);
  assert.ok(sheets.Research.some(row=>row.includes('OWNER_APPROVED_PURCHASE_SKIP_ACTIVE'))); assert.ok(sheets.Research.some(row=>row.includes('STOP_AT_CANDIDATE_FOR_USER_APPROVAL')));
  assert.ok(sheets.Research.some(row=>row.includes('PERMANENT_BLOCKER'))); assert.ok(sheets.Research.some(row=>row.includes('false'))); assert.ok(sheets.Research.some(row=>row.includes('0')));
  assert.ok(sheets.Weekly.some(row=>row.includes('-300'))); assert.equal(result.builder.files.length,15);
  assert.equal(result.workbookSha256,sha256(fs.readFileSync(f.output))); unchanged(f,before);
});
test('saved forward metadata round-trips as text with its recorded types and no inferred linkage', t => {
  const metadata={schemaVersion:0,id:'=SUM(1,2)\n_x0041_ 日本語🚤&<>',usableForPrediction:false,automaticApplication:false,
    adoptionGate:null,prospectiveStartDate:'',variant:{observed:false,values:[0,null,'$(never execute)']},checkpointRaces:0,
    frozenModuleSha256:[],actualModuleSha256:{id:'saved nested value'},unknown:'do not display'};
  const f=fixture(t,true,report=>{report.holdPickupForward.sourceMetadata=metadata;report.sourceMetadata={id:'wrong namespace'};report.holdPickupForward.id='wrong level';});
  const before=snapshot(f),result=workbook.buildP2Workbook(f),sheets=read(f.output),rows=sheets.Dashboard.filter(row=>row[0].startsWith('weekly.forwardMetadata.'));
  assert.deepEqual(rows.map(row=>row[0]),FORWARD_FIELDS.flatMap(field=>['weekly.forwardMetadata.'+field+'.recorded','weekly.forwardMetadata.'+field+'.value_json']));
  const d=Object.fromEntries(rows);
  for(const field of FORWARD_FIELDS){assert.equal(d['weekly.forwardMetadata.'+field+'.recorded'],'true');assert.deepEqual(JSON.parse(d['weekly.forwardMetadata.'+field+'.value_json']),metadata[field]);}
  assert.equal(d['weekly.forwardMetadata.adoptionGate.value_json'],'null');assert.equal(d['weekly.forwardMetadata.prospectiveStartDate.value_json'],'""');
  assert.equal(d['weekly.forwardMetadata.usableForPrediction.value_json'],'false');assert.equal(d['weekly.forwardMetadata.checkpointRaces.value_json'],'0');
  assert.equal(Object.fromEntries(sheets.Dashboard)['workbook.crossLedgerRelation'],'not-recorded-no-inference');assert.equal(result.adoptionChange,'none');
  for(const [name,dir,file,headers] of [['Research',f.researchInputDir,'research-ledger.csv',research.HEADERS],['ResearchManifest',f.researchInputDir,'manifest.csv',research.MANIFEST_HEADERS],['Weekly',f.weeklyInputDir,'weekly-ledger.csv',weekly.HEADERS],['WeeklyManifest',f.weeklyInputDir,'manifest.csv',weekly.MANIFEST_HEADERS],['SameStake',f.researchInputDir,research.SAME_STAKE_FILE,research.SAME_STAKE_HEADERS]])assert.deepEqual(sheets[name],csvRows(dir,file,headers));
  for(const row of weeklyReceiver.parseCsv(before.weekly['weekly-ledger.csv'],weekly.HEADERS)){assert.equal(row.candidate_id,'');assert.equal(row.generation_commit,'');assert.equal(row.generation_run,'');}
  assert.deepEqual(result.sheets,workbook.V2_SHEETS);assert.equal(result.version,workbook.V2_VERSION);unchanged(f,before);
});
test('partial metadata preserves explicit null without borrowing unknown or other namespace fields', t => {
  const f=fixture(t,false,report=>{report.holdPickupForward.sourceMetadata={id:null,unknown:{schemaVersion:99}};report.sourceMetadata={schemaVersion:3};report.holdPickupForward.schemaVersion=4;});
  const before=snapshot(f);workbook.buildP2Workbook(f);const d=Object.fromEntries(read(f.output).Dashboard);
  assert.equal(d['weekly.forwardMetadata.id.recorded'],'true');assert.equal(d['weekly.forwardMetadata.id.value_json'],'null');
  for(const field of FORWARD_FIELDS.filter(field=>field!=='id')){assert.equal(d['weekly.forwardMetadata.'+field+'.recorded'],'false');assert.equal(d['weekly.forwardMetadata.'+field+'.value_json'],'');}
  unchanged(f,before);
});
test('non-record saved metadata and modified saved report cannot produce a workbook', t => {
  for(const value of [null,false,0,'invalid',[]]){
    const f=fixture(t,false,report=>{report.holdPickupForward.sourceMetadata=value;}),before=snapshot(f);
    assert.throws(()=>workbook.buildP2Workbook(f),/saved_forward_metadata_record_required/);assert.equal(fs.existsSync(f.output),false);unchanged(f,before);
  }
  const f=fixture(t,false,report=>{report.holdPickupForward.sourceMetadata={id:'saved-a'};}),before=snapshot(f);
  const file=path.join(f.weeklyInputDir,'saved-report.json');fs.writeFileSync(file,before.weekly['saved-report.json'].toString().replace('saved-a','saved-b'));
  assert.throws(()=>workbook.buildP2Workbook(f),/fingerprint/);assert.equal(fs.existsSync(f.output),false);
  fs.writeFileSync(file,before.weekly['saved-report.json']);unchanged(f,before);
});
test('both external status/read/code sets, weekly body/comment and builder pins are required', t => {
  const f=fixture(t), before=snapshot(f);
  for(const key of ['researchStatusSha256','researchReadRef','researchCodeRef','weeklyStatusSha256','weeklyReadRef','weeklyCodeRef','weeklyBodySha256','weeklyCommentId','weeklyCommentUpdatedAt','builderRef']) {
    assert.throws(()=>workbook.buildP2Workbook({...f,[key]:undefined})); assert.throws(()=>workbook.buildP2Workbook({...f,[key]:'bad'}));
  }
  assert.equal(fs.existsSync(f.output),false); unchanged(f,before);
});
test('swapped families, corrupted or extra payloads cannot produce a workbook', t => {
  const f=fixture(t),before=snapshot(f);
  assert.throws(()=>workbook.buildP2Workbook({...f,researchInputDir:f.weeklyInputDir,weeklyInputDir:f.researchInputDir}));
  for(const [dir,file] of [[f.researchInputDir,'research-ledger.csv'],[f.weeklyInputDir,'weekly-ledger.csv']]) {
    const p=path.join(dir,file),bytes=fs.readFileSync(p);fs.appendFileSync(p,'bad');assert.throws(()=>workbook.buildP2Workbook(f));fs.writeFileSync(p,bytes);
    const extra=path.join(dir,'receipt.json');fs.writeFileSync(extra,'{}');assert.throws(()=>workbook.buildP2Workbook(f));fs.unlinkSync(extra);
  }
  assert.equal(fs.existsSync(f.output),false);unchanged(f,before);
});
test('all actual runtime imports match the 15-file fixed builder graph',t=>{
  const f=fixture(t), script=path.join(f.repositoryRoot,'scripts/build-excel-p2-workbook.cjs');
  const source='const path=require(\"node:path\");require(process.argv[1]);console.log(JSON.stringify(Object.keys(require.cache).map(f=>path.relative(process.argv[2],f)).sort()))';
  const actual=JSON.parse(execFileSync(process.execPath,['-e',source,script,f.repositoryRoot],{encoding:'utf8'}));
  assert.deepEqual(actual,[...workbook.CODE_PATHS].sort());
  for(const relative of workbook.CODE_PATHS) {const file=path.join(f.repositoryRoot,relative),bytes=fs.readFileSync(file);fs.appendFileSync(file,'\n// dirty\n');assert.throws(()=>workbook.buildP2Workbook(f),/committed_builder_runtime/);fs.writeFileSync(file,bytes);}
  f.git(['remote','set-url','origin','https://example.test/private']);assert.throws(()=>workbook.buildP2Workbook(f),/public_origin/);
  assert.equal(fs.existsSync(f.output),false);
});
test('both inputs, Git/managed roots, existing files and links are protected', t => {
  const f=fixture(t),before=snapshot(f),sentinel=Buffer.from('keep existing');
  fs.writeFileSync(f.output,sentinel);assert.throws(()=>workbook.buildP2Workbook(f));assert.deepEqual(fs.readFileSync(f.output),sentinel);fs.unlinkSync(f.output);
  for(const output of [path.join(f.researchInputDir,'bad.xlsx'),path.join(f.weeklyInputDir,'bad.xlsx'),path.join(f.repositoryRoot,'bad.xlsx')]) {assert.throws(()=>workbook.buildP2Workbook({...f,output}));assert.equal(fs.existsSync(output),false);}
  for(const marker of ['.chappy-excel-root.json','receipt.json','backup.json']) {const dir=fs.mkdtempSync(path.join(f.root,'managed-'));fs.writeFileSync(path.join(dir,marker),'{}');assert.throws(()=>workbook.buildP2Workbook({...f,output:path.join(dir,'bad.xlsx')}));}
  fs.symlinkSync(path.join(f.researchInputDir,'status.json'),f.output);assert.throws(()=>workbook.buildP2Workbook(f));fs.unlinkSync(f.output);
  fs.linkSync(path.join(f.weeklyInputDir,'status.json'),f.output);assert.throws(()=>workbook.buildP2Workbook(f));fs.unlinkSync(f.output);
  const link=path.join(f.root,'link');fs.symlinkSync(f.root,link);assert.throws(()=>workbook.buildP2Workbook({...f,output:path.join(link,'bad.xlsx')}));
  unchanged(f,before);
});
test('changed input or runtime during construction is rejected before output', t => {
  const f=fixture(t),before=snapshot(f),open=fs.openSync,trigger=path.join(f.researchInputDir,'README.txt'),csv=path.join(f.researchInputDir,'research-ledger.csv');let reads=0;
  fs.openSync=function(file,...args){if(file===trigger&&++reads===2)fs.appendFileSync(csv,'changed');return open(file,...args);};
  try{assert.throws(()=>workbook.buildP2Workbook(f));}finally{fs.openSync=open;fs.writeFileSync(csv,before.research['research-ledger.csv']);}
  assert.equal(fs.existsSync(f.output),false);
  const code=path.join(f.repositoryRoot,'js/prediction-calibration.js'),bytes=fs.readFileSync(code),codeTrigger=path.join(f.repositoryRoot,'scripts/build-excel-p2-workbook.cjs');reads=0;
  fs.openSync=function(file,...args){if(file===codeTrigger&&++reads===2)fs.appendFileSync(code,'\n// changed after initial verification\n');return open(file,...args);};
  try{assert.throws(()=>workbook.buildP2Workbook(f),/committed_builder_runtime/);}finally{fs.openSync=open;fs.writeFileSync(code,bytes);}
  assert.equal(fs.existsSync(f.output),false);unchanged(f,before);
});
test('invalid shared sheet names/grids cannot inject XML or produce lossy cells',()=>{
  for(const sheets of [[['Bad\"Name',[['x']]]],[['A',[['x']]],['a',[['y']]]],[['A',[['x'],[]]]],[['A',[['a'.repeat(32768)]]]]])assert.throws(()=>view.VIEW_IO.encodeWorkbook(sheets));
});
test('exclusive output race preserves competing file; failed write removes only owned partial',t=>{
  const f=fixture(t),open=fs.openSync,sentinel=Buffer.from('competing user file');let raced=false;
  fs.openSync=function(file,...args){if(file===f.output&&!raced){raced=true;fs.writeFileSync(file,sentinel);}return open(file,...args);};
  try{assert.throws(()=>workbook.buildP2Workbook(f));}finally{fs.openSync=open;}
  assert.deepEqual(fs.readFileSync(f.output),sentinel);fs.unlinkSync(f.output);
  const write=fs.writeFileSync;fs.writeFileSync=function(file,...args){if(typeof file==='number'){write(file,Buffer.from('partial'));throw Error('synthetic failed write');}return write(file,...args);};
  try{assert.throws(()=>workbook.buildP2Workbook(f),/synthetic failed write/);}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(f.output),false);
});
test('CLI generates one static view and rejects missing, duplicate, unknown and clock options',t=>{
  const f=fixture(t),script=path.join(f.repositoryRoot,'scripts/build-excel-p2-workbook.cjs');
  const keys={'research-input-dir':'researchInputDir','research-status-sha256':'researchStatusSha256','research-read-ref':'researchReadRef','research-code-ref':'researchCodeRef','weekly-input-dir':'weeklyInputDir','weekly-status-sha256':'weeklyStatusSha256','weekly-read-ref':'weeklyReadRef','weekly-code-ref':'weeklyCodeRef','weekly-comment-id':'weeklyCommentId','weekly-comment-updated-at':'weeklyCommentUpdatedAt','weekly-body-sha256':'weeklyBodySha256','builder-ref':'builderRef','output':'output'};
  const args=Object.entries(keys).flatMap(([key,value])=>['--'+key,f[value]]),result=JSON.parse(execFileSync(process.execPath,[script,...args],{encoding:'utf8'}));assert.equal(result.status,'written');read(f.output);
  for(const bad of [[],args.slice(0,-1),[...args,'--builder-ref',f.builderRef],[...args,'--generated-at',TIME],[...args,'--publish','true']]) {const run=spawnSync(process.execPath,[script,...bad],{encoding:'utf8'});assert.equal(run.status,1);assert.equal(run.stdout,'');assert.match(run.stderr,/EXCEL_P2_WORKBOOK_FAILED/);assert.ok(!run.stderr.includes(f.root));}
});

// Entirely synthetic saved-value fixture; no repository data or builder is read.
test('v2 adds one separate six-row text sheet while every original research and weekly cell stays unchanged',t=>{
  const f=fixture(t,true),before=snapshot(f),result=workbook.buildP2Workbook(f),sheets=read(f.output);
  assert.deepEqual(result.sheets,workbook.V2_SHEETS);assert.deepEqual(Object.keys(sheets),workbook.V2_SHEETS);assert.equal(result.version,workbook.V2_VERSION);
  for(const [name,dir,file,headers] of [['Research',f.researchInputDir,'research-ledger.csv',research.HEADERS],['ResearchManifest',f.researchInputDir,'manifest.csv',research.MANIFEST_HEADERS],['Weekly',f.weeklyInputDir,'weekly-ledger.csv',weekly.HEADERS],['WeeklyManifest',f.weeklyInputDir,'manifest.csv',weekly.MANIFEST_HEADERS],['SameStake',f.researchInputDir,research.SAME_STAKE_FILE,research.SAME_STAKE_HEADERS]])assert.deepEqual(sheets[name],csvRows(dir,file,headers));
  assert.equal(sheets.SameStake.length,7);assert.ok(sheets.SameStake.some(r=>r.includes('-43390')));assert.ok(sheets.SameStake.some(r=>r.includes('39.2')));assert.ok(sheets.Dashboard.some(r=>r.some(x=>x.includes('回顧分割監査'))));
  assert.equal(result.research.rows.sameStake,6);assert.equal(result.adoptionChange,'none');unchanged(f,before);
});
function savedSameStake(data) {
  const source=research.SAME_STAKE_PATH;
  const p7={theoryId:'holdPickup',builder:'saved_holdPickup',candidate:{present:true,id:null},validationStatus:'HOLDOUT_VALIDATED',decisionStatus:'REJECTED',blockerCode:'REJECTED_HOLDOUT_ROI_WORSE',productionAdoptionStatus:'CURRENT_PRODUCTION_UNCHANGED',candidateAdoptionStatus:'NOT_ADOPTED',nextAllowedAction:'NONE_CANDIDATE_REJECTED',lastEvaluation:{cohort:source,fingerprint:'synthetic-frozen'},source:[source,'PR #863'],productionChanged:false};
  const p8={theoryId:p7.theoryId,builder:p7.builder,decisionStatus:p7.decisionStatus,blockerCode:p7.blockerCode,productionAdoptionStatus:p7.productionAdoptionStatus,productionChanged:false,evidenceAccumulation:{raceCount:700,useCount:500,evaluatedCount:500,formalEvidenceAvailable:true},candidateDiscovery:{candidatePresent:true,candidate:{theoryId:'holdPickup',candidateId:'existing-remain-pickup-same-stake-v1',candidateFingerprint:'a'.repeat(64),sourceEvidence:[source,'PR #863'],discoveryPeriod:{sourceCohort:'synthetic retrospective split',calendarRangeKnown:false},dataCount:{formalEvidence:500,validation:102,eligible:null},antiPosthoc:{definitionFrozen:true,newThresholdInvented:false,mayRetestRejectedFingerprint:false,requiresChangedEvidenceBasisToReopen:true}}},eligibility:{state:'DUPLICATE_REJECTED'},nextAction:'NONE_REJECTED_FINGERPRINT_LOCKED',validationHandoff:null};
  data.phase7.rows.push(p7);data.phase8.rows.push(p8);data.phase7.summary.theories++;data.phase8.summary.theories++;
  const group=(n,cost)=>({A:{settledRaceCount:n,affectedRaceCount:2,hitCount:3,returnYen:700,rescueCount:0,lostHitCount:0,investmentYen:cost,hitRate:23.5,recoveryRate:41.2,profitYen:-41980},B:{settledRaceCount:n,affectedRaceCount:2,hitCount:3,returnYen:600,rescueCount:1,lostHitCount:1,investmentYen:cost,hitRate:23.5,recoveryRate:39.2,profitYen:-43390},delta:{hitCount:0,returnYen:-100,recoveryRatePoints:-2,rescueCount:1,lostHitCount:1}});
  return {schemaVersion:1,version:research.SAME_STAKE_VERSION,generatedAt:'2001-09-08T21:50:46.986Z',activatedAt:'2001-09-01T10:19:20.000Z',status:'candidate-fails-retrospective-holdout-100',productionChanged:false,productionAUnchanged:true,automaticApplication:false,adoptionCandidate:false,usableForPrediction:false,actualPurchase:false,ticketCount:7,stakePerTicketYen:100,discoveryCount:100,holdoutGate:100,discovery:group(100,70000),holdout:group(102,71400),all:group(202,141400),candidateB:{description:'=synthetic candidate',removalGuard:'synthetic fixed guard',oddsUsed:false},decision:'reject-and-advance',methodology:{sourceTiming:'pre_deadline only',officialResultUse:'evaluation only',sameStake:true,sameTicketCount:true,noOutcomeBasedPerRaceSelection:true,warning:'synthetic retrospective split'},unknownRoot:{none:null,observed:false,count:0,instruction:'$(never execute)'}};
}
