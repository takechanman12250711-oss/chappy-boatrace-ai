'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const receiver=require('./receive-excel-weekly-ledger.cjs'),weekly=require('./export-excel-weekly-ledger.cjs');
const {sha256}=require('./export-excel-csv.cjs');
const TIME='2026-11-21T23:01:02.000Z',ID='6904533594';
function fixture(t,changeReport=()=>{}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'週次 query fixture ')),repositoryRoot=path.join(root,'repo');fs.mkdirSync(repositoryRoot);
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const relative of receiver.CODE_PATHS){const full=path.join(repositoryRoot,relative);fs.mkdirSync(path.dirname(full),{recursive:true});fs.copyFileSync(path.join(__dirname,'..',relative),full);}
  const git=args=>execFileSync('git',['-C',repositoryRoot,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git(['init','-q']);git(['remote','add','origin','https://github.com/'+weekly.SOURCE_REPOSITORY]);git(['add','.']);
  git(['-c','user.name=Weekly Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic receiver code']);
  const ref=git(['rev-parse','HEAD']),metrics={races:10,hits:3,hitRate:30,stakeYen:1000,returnYen:700,profitYen:-300,roi:70};
  const arm={races:20,tickets:40,cost:4000,returned:3200,hits:3,hitRate:15,roi:80};
  const report={generatedAt:'2026-11-16T01:09:17.539Z',week:{from:'20261109',to:'20261115'},
    chappy:{ledgerGeneratedAt:'2026-11-14T23:25:33.216Z',week:metrics,cumulative:{...metrics,profitYen:0,extra:{zero:0,observed:false,missing:null,instruction:'$(never execute)'}}},
    holdPickupForward:{status:'checkpoint-reached',period:{from:'20261029',to:'20261115',days:18,races:20,remainingToCheckpoint:0},generatedAt:'2026-11-16T01:09:04.587Z',
      summary:{main:{baseline:arm,data:{...arm,roi:75,returned:3000},roiDiff:-5,roiDiffCi95:{low:-19.4,high:14.8}},formation:{baseline:arm,data:arm,roiDiff:0,roiDiffCi95:{low:0,high:0}}}},
    boatraceEv:{notFlattened:true}};
  changeReport(report);
  const body='Saved weekly.\n\n<details><summary>集計データ（JSON）</summary>\n\n```json\n'+JSON.stringify(report)+'\n```\n</details>\n';
  const comment={id:Number(ID),url:'https://api.github.com/repos/'+weekly.SOURCE_REPOSITORY+'/issues/comments/'+ID,issue_url:'https://api.github.com/repos/'+weekly.SOURCE_REPOSITORY+'/issues/1442',html_url:'https://github.com/'+weekly.SOURCE_REPOSITORY+'/issues/1442#issuecomment-'+ID,user:{login:'github-actions[bot]',type:'Bot'},created_at:'2026-11-16T01:09:21Z',updated_at:'2026-11-16T01:09:21Z',body};
  const sourceComment=path.join(root,'source.json');fs.writeFileSync(sourceComment,JSON.stringify(comment,null,2)+'\n');
  const inputDir=path.join(root,'input'),bodySha256=sha256(Buffer.from(body));
  const status=weekly.exportWeekly({repositoryRoot,sourceComment,readRef:ref,commentId:ID,commentUpdatedAt:comment.updated_at,expectedBodySha256:bodySha256,retrievedAt:TIME,exportedAt:TIME,output:inputDir});
  return {root,repositoryRoot,git,inputDir,output:path.join(root,'received'),statusSha256:status.statusSha256,readRef:ref,codeRef:ref,commentId:ID,commentUpdatedAt:comment.updated_at,bodySha256,receivedAtUtc:TIME,report};
}
function resign(f,mutate){
  const buffers=Object.fromEntries(receiver.FILES.map(n=>[n,fs.readFileSync(path.join(f.inputDir,n))]));mutate(buffers);
  const status=JSON.parse(buffers['status.json']);for(const n of Object.keys(status.files)){status.files[n]={bytes:buffers[n].length,sha256:sha256(buffers[n])};}
  buffers['status.json']=Buffer.from(JSON.stringify(status,null,2)+'\n');
  buffers.SHA256SUMS=Buffer.from(receiver.FILES.filter(n=>n!=='SHA256SUMS').map(n=>`${sha256(buffers[n])}  ${n}\n`).join(''));
  for(const n of receiver.FILES)fs.writeFileSync(path.join(f.inputDir,n),buffers[n]);f.statusSha256=sha256(buffers['status.json']);
}
test('externally pinned weekly bundle copies all eight original files and publishes receipt last',t=>{
  const f=fixture(t),before=Object.fromEntries(receiver.FILES.map(n=>[n,fs.readFileSync(path.join(f.inputDir,n))])),writes=[],write=fs.writeFileSync;
  fs.writeFileSync=(file,...args)=>{if(path.dirname(String(file))===f.output)writes.push(path.basename(String(file)));return write(file,...args);};
  let r;try{r=receiver.receiveWeekly(f);}finally{fs.writeFileSync=write;}
  assert.deepEqual(writes,[...receiver.FILES,'receipt.json']);assert.equal(r.status,'complete');assert.deepEqual(r.rows,{weekly:6,manifest:14});assert.equal(r.receiverCode.files.length,12);
  for(const n of receiver.FILES){assert.deepEqual(fs.readFileSync(path.join(f.inputDir,n)),before[n]);assert.deepEqual(fs.readFileSync(path.join(f.output,n)),before[n]);assert.equal(r.files[n].sha256,sha256(before[n]));}
  assert.equal(r.receiptSha256,sha256(fs.readFileSync(path.join(f.output,'receipt.json'))));assert.equal(r.validation.sourceFilesWritten,false);assert.equal(r.windowsExcelRefresh,'not_verified');assert.equal(r.accounting,'model-simulation-not-actual-purchase');
});
test('saved null, zero, negative profit, percentages and pp remain exact text/JSON values',t=>{
  const f=fixture(t),v=receiver.verifyWeekly(f),rows=receiver.parseCsv(v.buffers['weekly-ledger.csv'],weekly.HEADERS);
  assert.equal(rows[0].saved_model_profit_yen,'-300');assert.equal(rows[1].saved_model_profit_yen,'0');assert.equal(rows[1].period_from,'');assert.equal(rows[2].saved_model_profit_yen,'');
  assert.equal(rows[2].saved_roi_pct,'80');assert.equal(rows[3].saved_roi_pct,'75');assert.equal(rows[2].comparison_roi_diff_pp,'-5');assert.equal(rows[2].comparison_roi_diff_ci95_low_pp,'-19.4');assert.equal(rows[4].comparison_roi_diff_ci95_low_pp,'0');
  assert.deepEqual(JSON.parse(rows[1].saved_row_json).extra,{zero:0,observed:false,missing:null,instruction:'$(never execute)'});assert.equal(rows[0].source_issue,'1442');assert.equal(rows[0].source_comment_id,ID);
});
test('synthetic saved forward metadata survives pinned producer/receiver without changing the 46-column six-row ledger',t=>{
  const metadata={schemaVersion:0,id:'',usableForPrediction:false,automaticApplication:false,adoptionGate:null,prospectiveStartDate:'2026-11-22',
    variant:{empty:'',zero:0,no:false,missing:null,instruction:'$(never execute)'},checkpointRaces:0,frozenModuleSha256:[],actualModuleSha256:['a',null,false,0],
    unknown:{mustRemainSavedOnly:true},candidate_id:'must not fill the CSV'};
  const f=fixture(t,report=>{report.holdPickupForward.sourceMetadata=metadata;report.sourceMetadata={id:'wrong namespace'};report.holdPickupForward.id='wrong level';});
  const received=receiver.receiveWeekly(f),reportBytes=fs.readFileSync(path.join(f.output,'saved-report.json'));
  assert.deepEqual(JSON.parse(reportBytes).holdPickupForward.sourceMetadata,metadata);
  for(const name of receiver.FILES)assert.deepEqual(fs.readFileSync(path.join(f.output,name)),fs.readFileSync(path.join(f.inputDir,name)));
  const status=JSON.parse(fs.readFileSync(path.join(f.output,'status.json'))),manifest=receiver.parseCsv(fs.readFileSync(path.join(f.output,'manifest.csv')),weekly.MANIFEST_HEADERS);
  const saved=manifest.filter(row=>row.item_path==='saved-report.json');assert.equal(saved.length,1);assert.equal(saved[0].row_kind,'saved-input');
  for(const descriptor of [received.files['saved-report.json'],status.files['saved-report.json']]){assert.equal(descriptor.sha256,sha256(reportBytes));assert.equal(descriptor.bytes,reportBytes.length);}
  assert.equal(saved[0].sha256,sha256(reportBytes));assert.equal(saved[0].bytes,String(reportBytes.length));
  assert.equal(status.reportGeneratedAt,f.report.generatedAt);assert.equal(status.chappyLedgerGeneratedAt,f.report.chappy.ledgerGeneratedAt);assert.equal(status.forwardGeneratedAt,f.report.holdPickupForward.generatedAt);
  const rows=receiver.parseCsv(fs.readFileSync(path.join(f.output,'weekly-ledger.csv')),weekly.HEADERS);assert.equal(weekly.HEADERS.length,46);assert.equal(rows.length,6);
  for(const row of rows){assert.equal(row.candidate_id,'');assert.equal(row.generation_commit,'');assert.equal(row.generation_run,'');assert.equal(row.adoption_status,'not-established-by-weekly-snapshot');assert.equal(Object.hasOwn(JSON.parse(row.saved_row_json),'sourceMetadata'),false);}
  assert.equal(status.code.files.length,10);assert.equal(received.receiverCode.files.length,12);assert.equal(received.windowsExcelRefresh,'not_verified');
});
test('legacy absence and explicit saved metadata null remain distinct in received JSON',t=>{
  for(const present of [false,true]){
    const f=fixture(t,report=>{if(present)report.holdPickupForward.sourceMetadata={id:null};});receiver.receiveWeekly(f);
    const forward=JSON.parse(fs.readFileSync(path.join(f.output,'saved-report.json'))).holdPickupForward;
    assert.equal(Object.hasOwn(forward,'sourceMetadata'),present);if(present){assert.equal(Object.hasOwn(forward.sourceMetadata,'id'),true);assert.equal(forward.sourceMetadata.id,null);assert.equal(Object.hasOwn(forward.sourceMetadata,'schemaVersion'),false);}
  }
});
test('same-size metadata edits fail external hash and even rehashed reports fail the saved source projection',t=>{
  const f=fixture(t,report=>{report.holdPickupForward.sourceMetadata={id:'saved-a'};});
  const reportPath=path.join(f.inputDir,'saved-report.json'),original=fs.readFileSync(reportPath),changed=Buffer.from(original.toString().replace('saved-a','saved-b'));
  assert.equal(changed.length,original.length);fs.writeFileSync(reportPath,changed);assert.throws(()=>receiver.receiveWeekly(f),/payload_fingerprint/);
  fs.writeFileSync(reportPath,original);resign(f,b=>{b['saved-report.json']=changed;});assert.throws(()=>receiver.receiveWeekly(f),/saved_report_copy/);assert.equal(fs.existsSync(f.output),false);
});
test('receipt UTC is canonical Z even for an explicitly offset fixture clock; source timestamps are unchanged',t=>{
  const f=fixture(t),out=receiver.receiveWeekly({...f,receivedAtUtc:'2026-11-22T08:01:02+09:00'});
  assert.equal(out.receivedAtUtc,TIME);assert.equal(out.receiptClockSource,'fixture-injected-module-clock');assert.equal(out.reportGeneratedAt,f.report.generatedAt);
});
test('independent external status/body/comment and read/code pins are mandatory',t=>{
  const f=fixture(t);
  for(const changes of [{statusSha256:'a'.repeat(64)},{bodySha256:'b'.repeat(64)},{commentId:'123'},{commentId:'001'},{commentUpdatedAt:'2026-11-17T00:00:00Z'},{readRef:'c'.repeat(40)},{codeRef:'d'.repeat(40)},{readRef:'main'},{statusSha256:''}])assert.throws(()=>receiver.verifyWeekly({...f,...changes}));
  assert.equal(fs.existsSync(f.output),false);
});
test('missing/extra files, wrong contract, corrupt bytes and checksum ambiguity stop before output',t=>{
  const f=fixture(t);fs.writeFileSync(path.join(f.inputDir,'other.csv'),'x');assert.throws(()=>receiver.receiveWeekly(f),/exact_weekly_bundle/);fs.unlinkSync(path.join(f.inputDir,'other.csv'));
  const p=path.join(f.inputDir,'README.txt'),original=fs.readFileSync(p);fs.unlinkSync(p);assert.throws(()=>receiver.verifyWeekly(f),/exact_weekly_bundle/);fs.writeFileSync(p,original);
  fs.appendFileSync(p,'x');assert.throws(()=>receiver.verifyWeekly(f),/payload_fingerprint/);fs.writeFileSync(p,original);
  const sums=path.join(f.inputDir,'SHA256SUMS');fs.appendFileSync(sums,'\n');assert.throws(()=>receiver.verifyWeekly(f),/checksum_list/);
  assert.equal(fs.existsSync(f.output),false);
});
test('even rehashed payloads must match saved source projection and manifest identity',t=>{
  const cases=[b=>b['weekly-ledger.csv']=Buffer.from(b['weekly-ledger.csv'].toString().replace('"70"','"0.7"')),
    b=>b['weekly-ledger.csv']=Buffer.from(b['weekly-ledger.csv'].toString().replace('"-300"','"9007199254740992"')),
    b=>b['weekly-ledger.csv']=Buffer.from(b['weekly-ledger.csv'].toString().replace('"races","hits"','"races","races"')),
    b=>b['manifest.csv']=Buffer.from(b['manifest.csv'].toString().replace('"saved-input"','"code"')),
    b=>b['manifest.csv']=Buffer.from(b['manifest.csv'].toString().replace('"6"','"7"')),
    b=>b['source-comment.md']=Buffer.from('different source'),
    b=>b['saved-report.json']=Buffer.from('{}\n')];
  for(const mutate of cases){const f=fixture(t);resign(f,mutate);assert.throws(()=>receiver.receiveWeekly(f));assert.equal(fs.existsSync(f.output),false);}
});
test('wrong family and altered report/code metadata cannot become a successful receipt',t=>{
  for(const change of [s=>s.version='excel-csv-artifact-v1',s=>s.sourceIssue=1503,s=>s.rows=13,s=>s.reportGeneratedAt='2026-01-01T00:00:00Z',s=>s.code.files.pop(),s=>s.reportGenerationRun='invented']){
    const f=fixture(t);resign(f,b=>{const s=JSON.parse(b['status.json']);change(s);b['status.json']=Buffer.from(JSON.stringify(s,null,2)+'\n');});assert.throws(()=>receiver.receiveWeekly(f));assert.equal(fs.existsSync(f.output),false);
  }
});
test('strict CSV reader rejects BOM/header/quoting/newline/column and UTF8 errors',()=>{
  const headers=['a','b'],valid=Buffer.from('\ufeff"a","b"\r\n"1","x"\r\n');assert.deepEqual(receiver.parseCsv(valid,headers),[{a:'1',b:'x'}]);
  for(const bytes of [valid.subarray(3),Buffer.from('\ufeff"a","a"\r\n'),Buffer.from('\ufeffa,b\r\n'),Buffer.from('\ufeff"a","b"\n'),Buffer.from('\ufeff"a","b","c"\r\n'),Buffer.from([239,187,191,255])])assert.throws(()=>receiver.parseCsv(bytes,headers));
});
test('input hardlinks/symlinks, invalid UTF8 and size caps stop without a receipt',t=>{
  const f=fixture(t),file=path.join(f.inputDir,'README.txt'),original=fs.readFileSync(file),hard=path.join(f.root,'hard');fs.linkSync(file,hard);assert.throws(()=>receiver.receiveWeekly(f),/single_link/);fs.unlinkSync(hard);
  fs.unlinkSync(file);fs.writeFileSync(path.join(f.root,'target'),original);fs.symlinkSync(path.join(f.root,'target'),file);assert.throws(()=>receiver.receiveWeekly(f),/symlink/);fs.unlinkSync(file);fs.writeFileSync(file,original);
  const p=path.join(f.inputDir,'status.json');fs.writeFileSync(p,Buffer.from([255]));f.statusSha256=sha256(fs.readFileSync(p));assert.throws(()=>receiver.verifyWeekly(f),/invalid_utf8_or_json/);
  fs.writeFileSync(p,Buffer.alloc(weekly.OUTPUT_BYTES+1));assert.throws(()=>receiver.verifyWeekly(f),/source_bytes_limit/);assert.equal(fs.existsSync(f.output),false);
});
test('new dedicated destination rejects existing/Git/input and old prediction receiver roots',t=>{
  const f=fixture(t);fs.mkdirSync(f.output);fs.writeFileSync(path.join(f.output,'user.txt'),'keep');assert.throws(()=>receiver.receiveWeekly(f),/new_weekly_output/);assert.equal(fs.readFileSync(path.join(f.output,'user.txt'),'utf8'),'keep');
  for(const output of [path.join(f.inputDir,'nested'),f.root,path.join(f.repositoryRoot,'nested')])assert.throws(()=>receiver.receiveWeekly({...f,output}));
  const old=path.join(f.root,'old-receiver');fs.mkdirSync(old);fs.writeFileSync(path.join(old,'.chappy-excel-root.json'),'{}');assert.throws(()=>receiver.receiveWeekly({...f,output:path.join(old,'weekly')}),/managed_root/);
  const link=path.join(f.root,'linked');fs.symlinkSync(f.root,link,'dir');assert.throws(()=>receiver.receiveWeekly({...f,output:path.join(link,'new')}),/symlink/);
});
test('receiver/M dependencies must match the supplied committed code repository',t=>{
  const f=fixture(t);fs.appendFileSync(path.join(f.repositoryRoot,'docs/excel/ChappyWeekly.pq'),'\n// changed\n');f.git(['add','.']);f.git(['-c','user.name=Weekly Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','different query']);
  assert.throws(()=>receiver.receiveWeekly(f),/committed_receiver_query_dependencies/);assert.equal(fs.existsSync(f.output),false);
});
test('competing mkdir and interrupted copies preserve user files and leave no complete receipt',t=>{
  const f=fixture(t),mkdir=fs.mkdirSync;fs.mkdirSync=(file,...args)=>{if(String(file)===f.output){mkdir(file);fs.writeFileSync(path.join(file,'user.txt'),'keep');}return mkdir(file,...args);};
  try{assert.throws(()=>receiver.receiveWeekly(f));}finally{fs.mkdirSync=mkdir;}assert.deepEqual(fs.readdirSync(f.output),['user.txt']);
  const output=path.join(f.root,'partial'),write=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{if(String(file)===path.join(output,'manifest.csv'))throw Error('synthetic I/O');return write(file,...args);};
  try{assert.throws(()=>receiver.receiveWeekly({...f,output}));}finally{fs.writeFileSync=write;}assert.equal(fs.existsSync(path.join(output,'receipt.json')),false);assert.throws(()=>receiver.receiveWeekly({...f,output}),/new_weekly_output/);
});
test('standalone CLI uses system clock, has no force/fallback and redacts failing paths',t=>{
  const f=fixture(t),args=['--repository-root',f.repositoryRoot,'--input-dir',f.inputDir,'--output',f.output,'--status-sha256',f.statusSha256,'--read-ref',f.readRef,'--code-ref',f.codeRef,'--comment-id',f.commentId,'--comment-updated-at',f.commentUpdatedAt,'--body-sha256',f.bodySha256];
  const out=JSON.parse(execFileSync(process.execPath,[path.join(f.repositoryRoot,'scripts/receive-excel-weekly-ledger.cjs'),...args],{encoding:'utf8'}));assert.equal(out.receiptClockSource,'system-clock');assert.notEqual(out.receivedAtUtc,TIME);assert.equal(out.windowsExcelRefresh,'not_verified');
  for(const tail of [['--force'],['--received-at',TIME],['--read-ref',f.readRef]])assert.throws(()=>execFileSync(process.execPath,[path.join(f.repositoryRoot,'scripts/receive-excel-weekly-ledger.cjs'),...args,...tail],{stdio:'pipe'}),e=>e.status===1&&!String(e.stderr).includes(f.root)&&String(e.stderr).includes('invalid_or_duplicate_argument'));
});
test('separate M query column/type boundary matches the producer and keeps IDs/dates/JSON as text',()=>{
  const m=fs.readFileSync(path.join(__dirname,'../docs/excel/ChappyWeekly.pq'),'utf8');
  const list=text=>[...text.matchAll(/"([a-z0-9_]+)"/g)].map(x=>x[1]);
  const calls=[...m.matchAll(/ReadTable\("([^\"]+)", \{([^}]+)\},\s*\{([^}]*)\},\s*\{([^}]*)\}/g)];
  assert.equal(calls.length,2);assert.equal(calls[0][1],'weekly-ledger.csv');assert.deepEqual(list(calls[0][2]),weekly.HEADERS);assert.deepEqual(list(calls[0][3]),receiver.INTEGERS);assert.deepEqual(list(calls[0][4]),receiver.NUMBERS);
  assert.deepEqual(list(calls[1][2]),weekly.MANIFEST_HEADERS);assert.deepEqual(list(calls[1][3]),['bytes','row_count']);assert.deepEqual(list(calls[1][4]),[]);
  for(const column of ['source_issue','source_comment_id','period_from','period_to','saved_row_json','report_generated_at'])assert.equal(receiver.INTEGERS.includes(column)||receiver.NUMBERS.includes(column),false);
  assert.match(m,/does not hash bytes/);assert.match(m,/SET_TRUSTED_WEEKLY_STATUS_SHA256/);assert.doesNotMatch(m,/Web\.Contents|Expression\.Evaluate|Percentage\.Type|Date\.From|Table\.Combine|current\.json/);
});
