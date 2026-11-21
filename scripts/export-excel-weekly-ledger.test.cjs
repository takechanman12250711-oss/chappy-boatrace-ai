'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const weekly = require('./export-excel-weekly-ledger.cjs');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const TIME = '2026-11-21T22:04:07.000Z', ID = '6904533594';
function report() {
  const m = {races:10,hits:2,hitRate:20,stakeYen:1000,returnYen:700,profitYen:-300,roi:70};
  const a = {races:20,tickets:40,cost:4000,returned:3200,hits:3,hitRate:15,roi:80};
  const b = {...a,returned:3000,hits:4,hitRate:20,roi:75};
  return {generatedAt:'2026-11-16T01:09:17.539Z',week:{from:'20261109',to:'20261115'},
    chappy:{ledgerGeneratedAt:'2026-11-14T23:25:33.216Z',week:m,cumulative:{...m,races:100,hits:30,profitYen:0,unknownFuture:{absent:null,observed:false,count:0}}},
    holdPickupForward:{status:'checkpoint-reached',period:{from:'20261029',to:'20261115',days:18,races:20,remainingToCheckpoint:0},
      summary:{main:{baseline:a,data:b,roiDiff:-5,roiDiffCi95:{low:-19.4,high:14.8}},formation:{baseline:{...a},data:{...a},roiDiff:0,roiDiffCi95:{low:0,high:0}},placement:{original:82.8}},generatedAt:'2026-11-16T01:09:04.587Z'},
    boatraceEv:{scope:'preserved-only',pendingRaces:2},unknownFuture:{instruction:'$(do not execute)',formula:'=HYPERLINK("https://example.test")',zero:0,no:false,missing:null}};
}
function body(data) { return 'Saved weekly tables are not parsed.\n\n<details><summary>集計データ（JSON）</summary>\n\n```json\n'+JSON.stringify(data)+'\n```\n</details>\n'; }
function comment(data = report()) {
  const root = 'https://api.github.com/repos/'+weekly.SOURCE_REPOSITORY;
  return {id:Number(ID),url:root+'/issues/comments/'+ID,html_url:'https://github.com/'+weekly.SOURCE_REPOSITORY+'/issues/1442#issuecomment-'+ID,
    issue_url:root+'/issues/1442',user:{login:'github-actions[bot]',type:'Bot'},created_at:'2026-11-16T01:09:21Z',updated_at:'2026-11-16T01:09:21Z',body:body(data)};
}
function options(c = comment()) { return {comment:c,commentId:ID,commentUpdatedAt:c.updated_at,expectedBodySha256:hash(c.body),retrievedAt:TIME,readRef:'a'.repeat(40),readCommittedAt:TIME,exportedAt:TIME}; }
function fixture(t) {
  const area=fs.mkdtempSync(path.join(os.tmpdir(),'週次 ledger fixture ')),repositoryRoot=path.join(area,'repo');fs.mkdirSync(repositoryRoot);
  t.after(()=>fs.rmSync(area,{recursive:true,force:true}));
  for(const relative of weekly.CODE_PATHS){const full=path.join(repositoryRoot,relative);fs.mkdirSync(path.dirname(full),{recursive:true});fs.copyFileSync(path.join(__dirname,'..',relative),full);}
  const git=args=>execFileSync('git',['-C',repositoryRoot,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git(['init','-q']);git(['remote','add','origin','https://github.com/'+weekly.SOURCE_REPOSITORY]);git(['add','.']);
  git(['-c','user.name=Weekly Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic saved weekly fixture']);
  const c=comment(),sourceComment=path.join(area,'source-comment.json');fs.writeFileSync(sourceComment,JSON.stringify(c,null,2)+'\n');
  return{...options(c),area,repositoryRoot,sourceComment,readRef:git(['rev-parse','HEAD']),output:path.join(area,'output'),git};
}
function decodeCsv(bytes) {
  assert.deepEqual([...bytes.subarray(0,3)],[239,187,191]);
  const text=bytes.subarray(3).toString('utf8'),rows=[];let i=0;
  while(i<text.length){const row=[];for(;;){assert.equal(text[i++],'"');let cell='';for(;;){assert.ok(i<text.length);const c=text[i++];if(c!=='"'){cell+=c;continue;}if(text[i]==='"'){cell+='"';i++;continue;}break;}row.push(cell);if(text[i]===','){i++;continue;}assert.equal(text.slice(i,i+2),'\r\n');i+=2;break;}rows.push(row);}
  const headers=rows.shift();return{headers,rows:rows.map(values=>Object.fromEntries(headers.map((h,index)=>[h,values[index]])))};
}
test('six saved rows copy model values and object confidence intervals without inferring missing or live/adoption facts',()=>{
  const data=report(),c=comment(data),before=clone(c),out=weekly.projectWeekly(options(c));
  assert.equal(out.rows.length,6);assert.deepEqual(out.report,data);assert.deepEqual(c,before);
  const[w,cumulative,baseline,candidate,formation]=out.rows;
  assert.equal(w.model_stake_yen,1000);assert.equal(w.saved_model_profit_yen,-300);assert.equal(w.saved_roi_pct,70);
  assert.equal(cumulative.saved_model_profit_yen,0);assert.equal(cumulative.period_from,null);assert.match(cumulative.period_scope,/start-not-recorded/);
  assert.equal(baseline.saved_model_profit_yen,null);assert.equal(candidate.model_return_yen,3000);assert.equal(candidate.saved_roi_pct,75);
  assert.equal(candidate.comparison_roi_diff_pp,-5);assert.equal(candidate.comparison_roi_diff_ci95_low_pp,-19.4);assert.equal(candidate.comparison_roi_diff_ci95_high_pp,14.8);
  assert.equal(formation.comparison_roi_diff_ci95_low_pp,0);assert.equal(formation.same_stake_basis,'saved-equal-races-tickets-cost');
  for(const row of out.rows){assert.equal(row.pending_races,null);assert.equal(row.refund_yen,null);assert.equal(row.candidate_id,null);assert.equal(row.generation_commit,null);assert.equal(row.generation_run,null);assert.equal(row.adoption_status,'not-established-by-weekly-snapshot');assert.equal(row.accounting_basis,'model-simulation-not-actual-purchase');assert.equal(row.freshness_status,'saved-snapshot-not-live');}
  assert.equal(out.rows.some(x=>/ev/.test(x.series)),false);assert.equal(JSON.parse(cumulative.saved_row_json).unknownFuture.observed,false);
});
test('explicit null metrics and zero values remain different; no ROI or profit recomputation',()=>{
  const data=report();data.chappy.week.hitRate=null;data.chappy.week.roi=null;delete data.chappy.week.profitYen;
  data.holdPickupForward.summary.main.roiDiff=null;data.holdPickupForward.summary.main.roiDiffCi95=null;
  const out=weekly.projectWeekly(options(comment(data))).rows;
  assert.equal(out[0].saved_hit_rate_pct,null);assert.equal(out[0].saved_roi_pct,null);assert.equal(out[0].saved_model_profit_yen,null);
  assert.equal(out[1].saved_model_profit_yen,0);assert.equal(out[2].comparison_roi_diff_pp,null);assert.equal(out[2].comparison_roi_diff_ci95_low_pp,null);
  data.chappy.week.roi=12.3;data.chappy.week.profitYen=999; // Copy saved fields even when arithmetic would differ.
  assert.equal(weekly.projectWeekly(options(comment(data))).rows[0].saved_roi_pct,12.3);
  assert.equal(weekly.projectWeekly(options(comment(data))).rows[0].saved_model_profit_yen,999);
});
test('external body pin, repo/issue/comment identity, bot envelope and chronological times must agree',()=>{
  const mutations=[o=>o.expectedBodySha256='f'.repeat(64),o=>o.comment.body+=' ',o=>o.comment.id++,o=>o.comment.issue_url=o.comment.issue_url.replace('1442','1503'),o=>o.comment.url+='?other',o=>o.comment.html_url=o.comment.html_url.replace(ID,'123'),o=>o.comment.user.login='owner',o=>o.comment.user.type='User',o=>o.commentUpdatedAt='2026-11-16T01:09:22Z',o=>o.comment.created_at='2026-11-17T01:09:21Z',o=>o.retrievedAt='2026-11-15T00:00:00Z',o=>o.exportedAt='2026-11-20T00:00:00Z',o=>o.commentId='001',o=>o.readRef='main'];
  for(const alter of mutations){const o=options();alter(o);assert.throws(()=>weekly.projectWeekly(o));}
});
test('only the producer single compact embedded JSON is accepted; duplicate keys or blocks and invalid UTF8 stop',()=>{
  const source=comment();
  for(const text of [source.body+source.body,source.body+'\n```json\n{}\n```',source.body.replace('<summary>集計データ（JSON）</summary>','<summary>other</summary>'),source.body.replace('{"generatedAt"','{"generatedAt":"fake","generatedAt"'),source.body.replace('```json\n','```json\n '),source.body.replace('"races":10','"races":1e1')]){
    const c={...source,body:text};assert.throws(()=>weekly.projectWeekly(options(c)));
  }
});
test('invalid saved types, stopped/error sections, dates, unequal comparison basis and malformed intervals stop',()=>{
  const mutations=[d=>d.week.from='20260230',d=>d.week.from='00000000',d=>d.week.to='20260101',d=>d.generatedAt='2026-12-01T00:00:00Z',d=>d.chappy.ledgerGeneratedAt='invalid',d=>d.chappy.error='missing',d=>d.chappy.week.races='10',d=>d.chappy.week.hits=11,d=>d.chappy.week.stakeYen=false,d=>d.chappy.week.roi='70',d=>d.chappy.week.profitYen={},d=>d.chappy.week.hitRate=101,d=>delete d.chappy.cumulative,
    d=>d.holdPickupForward.status='frozen-module-mismatch',d=>d.holdPickupForward.error='failed',d=>d.holdPickupForward.generatedAt='2026-12-01T00:00:00Z',d=>d.holdPickupForward.summary.main.data.cost++,d=>d.holdPickupForward.summary.main.data.tickets++,d=>d.holdPickupForward.summary.main.data.races++,d=>d.holdPickupForward.period.races++,d=>d.holdPickupForward.summary.main.roiDiffCi95=[-2,2],d=>d.holdPickupForward.summary.main.roiDiffCi95.low=20,d=>d.holdPickupForward.summary.main.roiDiffCi95.high=null,d=>d.holdPickupForward.summary.formation.roiDiff='0',d=>d.holdPickupForward.period.remainingToCheckpoint=-1];
  for(const alter of mutations){const d=report();alter(d);assert.throws(()=>weekly.projectWeekly(options(comment(d))));}
});
test('full JSON cannot silently normalize nonfinite, negative-zero, unsafe integer or non-JSON values',()=>{
  for(const value of [Infinity,-Infinity,NaN,-0,9007199254740992,undefined,BigInt(1),new Date()]){const o=options();o.comment.future=value;assert.throws(()=>weekly.projectWeekly(o),/unsupported_json/);}
});
test('bundle preserves exact envelope/body and report semantics, checks every byte, writes complete status last',t=>{
  const f=fixture(t),original=fs.readFileSync(f.sourceComment),writes=[],write=fs.writeFileSync;
  fs.writeFileSync=(file,...args)=>{if(path.dirname(String(file))===f.output)writes.push(path.basename(String(file)));return write(file,...args);};
  let out;try{out=weekly.exportWeekly(f);}finally{fs.writeFileSync=write;}
  assert.deepEqual(writes,['source-comment.json','source-comment.md','saved-report.json','weekly-ledger.csv','manifest.csv','README.txt','SHA256SUMS','status.json']);
  assert.deepEqual(fs.readFileSync(f.sourceComment),original);assert.deepEqual(fs.readFileSync(path.join(f.output,'source-comment.json')),original);
  assert.equal(fs.readFileSync(path.join(f.output,'source-comment.md'),'utf8'),f.comment.body);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.output,'saved-report.json'))),report());
  assert.equal(out.sourceComment.bodySha256,hash(f.comment.body));assert.equal(out.sourceComment.envelopeSha256,hash(original));assert.equal(out.rows,6);assert.equal(out.validation.sourceFilesWritten,false);assert.equal(out.reportGenerationCommit,null);assert.equal(out.reportGenerationRun,null);assert.equal(out.windowsExcelRefresh,'not_verified');
  for(const[name,entry]of Object.entries(out.files)){const bytes=fs.readFileSync(path.join(f.output,name));assert.equal(bytes.length,entry.bytes);assert.equal(hash(bytes),entry.sha256);}
  assert.equal(out.statusSha256,hash(fs.readFileSync(path.join(f.output,'status.json'))));
  for(const line of fs.readFileSync(path.join(f.output,'SHA256SUMS'),'utf8').trimEnd().split('\n')){const[digest,name]=line.split('  ');assert.equal(hash(fs.readFileSync(path.join(f.output,name))),digest);}
  const decoded=decodeCsv(fs.readFileSync(path.join(f.output,'weekly-ledger.csv')));assert.deepEqual(decoded.headers,weekly.HEADERS);assert.equal(decoded.rows[2].saved_model_profit_yen,'');assert.equal(decoded.rows[1].saved_model_profit_yen,'0');assert.equal(decoded.rows[4].comparison_roi_diff_ci95_low_pp,'0');
  const manifest=decodeCsv(fs.readFileSync(path.join(f.output,'manifest.csv')));assert.deepEqual(manifest.headers,weekly.MANIFEST_HEADERS);assert.equal(manifest.rows.filter(x=>x.row_kind==='code').length,weekly.CODE_PATHS.length);
  assert.throws(()=>weekly.exportWeekly(f),/new_output_directory_required/);
});
test('unknown/stopped status cannot become success; formula-like references remain unexecuted saved JSON',t=>{
  const f=fixture(t),d=report();d.chappy.week.reference='=HYPERLINK("https://example.test")';f.comment=comment(d);f.expectedBodySha256=hash(f.comment.body);fs.writeFileSync(f.sourceComment,JSON.stringify(f.comment));
  weekly.exportWeekly(f);const rows=decodeCsv(fs.readFileSync(path.join(f.output,'weekly-ledger.csv'))).rows;
  assert.equal(JSON.parse(rows[0].saved_row_json).reference,d.chappy.week.reference);assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.output,'saved-report.json'))),d);
  for(const status of ['stopped','failed','future-new-state','=HYPERLINK("https://example.test")']){const changed=report();changed.holdPickupForward.status=status;assert.throws(()=>weekly.projectWeekly(options(comment(changed))),/unsupported_or_stopped/);}
  d.holdPickupForward.status='collecting';assert.equal(weekly.projectWeekly(options(comment(d))).rows.length,6);
});
test('a timezone-bearing read commit is UTC labelled; saved report times retain their exact source strings',t=>{
  const f=fixture(t),d=report();d.generatedAt='2026-11-16T10:09:17.539+09:00';d.chappy.ledgerGeneratedAt='2026-11-15T08:25:33.216+09:00';
  f.comment=comment(d);f.expectedBodySha256=hash(f.comment.body);fs.writeFileSync(f.sourceComment,JSON.stringify(f.comment));
  const raw='2026-11-22T03:57:37+09:00';execFileSync('git',['-C',f.repositoryRoot,'-c','user.name=Weekly Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','--allow-empty','-qm','offset fixture'],{stdio:'pipe',env:{...process.env,GIT_AUTHOR_DATE:raw,GIT_COMMITTER_DATE:raw}});f.readRef=f.git(['rev-parse','HEAD']);
  const out=weekly.exportWeekly(f);assert.equal(out.readCommittedAtUtc,'2026-11-21T18:57:37.000Z');
  const rows=decodeCsv(fs.readFileSync(path.join(f.output,'weekly-ledger.csv'))).rows;assert.ok(rows.every(r=>r.read_ref_committed_at_utc===out.readCommittedAtUtc));assert.equal(rows[0].report_generated_at,d.generatedAt);assert.equal(rows[0].chappy_ledger_generated_at,d.chappy.ledgerGeneratedAt);
});
test('invalid UTF8, source/body caps and growth after stat are refused before reserving output',t=>{
  const f=fixture(t),original=fs.readFileSync(f.sourceComment);fs.writeFileSync(f.sourceComment,Buffer.from([255,254]));assert.throws(()=>weekly.exportWeekly(f),/invalid_utf8_or_json/);
  fs.writeFileSync(f.sourceComment,Buffer.alloc(weekly.SOURCE_BYTES+1));assert.throws(()=>weekly.exportWeekly(f),/source_bytes_limit/);fs.writeFileSync(f.sourceComment,original);
  const read=fs.readSync;let injected=false;fs.readSync=(...args)=>{if(!injected){injected=true;fs.appendFileSync(f.sourceComment,'x'.repeat(2048));}return read(...args);};
  try{assert.throws(()=>weekly.exportWeekly(f),/source_changed_or_bytes_limit/);}finally{fs.readSync=read;}
  assert.equal(fs.existsSync(f.output),false);
});
test('uncommitted runtime bytes and unsupported origins do not create successful output',t=>{
  const f=fixture(t);f.git(['remote','set-url','origin','https://example.test/private']);assert.throws(()=>weekly.exportWeekly(f),/configured_public_origin_required/);f.git(['remote','set-url','origin','https://github.com/'+weekly.SOURCE_REPOSITORY]);
  fs.appendFileSync(path.join(f.repositoryRoot,weekly.CODE_PATHS[0]),'\n// changed\n');f.git(['add','.']);f.git(['-c','user.name=Weekly Fixture','-c','user.email=fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','different committed runtime']);f.readRef=f.git(['rev-parse','HEAD']);
  assert.throws(()=>weekly.exportWeekly(f),/committed_exporter_and_formatter_dependencies/);assert.equal(fs.existsSync(f.output),false);
});
test('existing user files, Git/input overlap and linked input/parent paths are protected',t=>{
  const f=fixture(t);fs.mkdirSync(f.output);fs.writeFileSync(path.join(f.output,'user.txt'),'keep');assert.throws(()=>weekly.exportWeekly(f),/new_output_directory_required/);assert.equal(fs.readFileSync(path.join(f.output,'user.txt'),'utf8'),'keep');
  for(const output of [path.join(f.repositoryRoot,'new-output'),f.area])assert.throws(()=>weekly.exportWeekly({...f,output}));
  const link=path.join(f.area,'linked-source');fs.symlinkSync(f.sourceComment,link);assert.throws(()=>weekly.exportWeekly({...f,sourceComment:link,output:path.join(f.area,'other-output')}),/symlink/);
  const hard=path.join(f.area,'hard-source');fs.linkSync(f.sourceComment,hard);assert.throws(()=>weekly.exportWeekly({...f,output:path.join(f.area,'other-output')}),/single_link/);
  const dirLink=path.join(f.area,'dir-link');fs.symlinkSync(f.area,dirLink,'dir');assert.throws(()=>weekly.exportWeekly({...f,output:path.join(dirLink,'other-output')}),/symlink/);
});
test('a competing directory reservation or interrupted write is never overwritten or reported complete',t=>{
  const f=fixture(t),mkdir=fs.mkdirSync;fs.mkdirSync=(file,...args)=>{if(String(file)===f.output){mkdir(f.output);fs.writeFileSync(path.join(f.output,'user.txt'),'keep');}return mkdir(file,...args);};
  try{assert.throws(()=>weekly.exportWeekly(f));}finally{fs.mkdirSync=mkdir;}
  assert.deepEqual(fs.readdirSync(f.output),['user.txt']);assert.equal(fs.readFileSync(path.join(f.output,'user.txt'),'utf8'),'keep');
  const next=path.join(f.area,'interrupted'),write=fs.writeFileSync;fs.writeFileSync=(file,...args)=>{if(String(file)===path.join(next,'weekly-ledger.csv')){write(path.join(next,'user.txt'),'keep',{flag:'wx'});throw new Error('synthetic I/O stop');}return write(file,...args);};
  try{assert.throws(()=>weekly.exportWeekly({...f,output:next}));}finally{fs.writeFileSync=write;}
  assert.equal(fs.existsSync(path.join(next,'status.json')),false);assert.equal(fs.readFileSync(path.join(next,'user.txt'),'utf8'),'keep');assert.throws(()=>weekly.exportWeekly({...f,output:next}),/new_output_directory_required/);
});
test('standalone committed CLI uses the actual system clock and error messages do not expose paths',t=>{
  const f=fixture(t),args=['--repository-root',f.repositoryRoot,'--read-ref',f.readRef,'--source-comment',f.sourceComment,'--comment-id',ID,'--comment-updated-at',f.commentUpdatedAt,'--expected-body-sha256',f.expectedBodySha256,'--retrieved-at',TIME,'--output',f.output];
  const out=JSON.parse(execFileSync(process.execPath,[path.join(f.repositoryRoot,'scripts/export-excel-weekly-ledger.cjs'),...args],{encoding:'utf8'}));
  assert.equal(out.exportClockSource,'system-clock');assert.notEqual(out.exportedAtUtc,TIME);assert.equal(out.rows,6);assert.doesNotMatch(JSON.stringify(out),new RegExp(f.area.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
  for(const tail of [['--force'],['--exported-at',TIME],['--read-ref',f.readRef]])assert.throws(()=>execFileSync(process.execPath,[path.join(f.repositoryRoot,'scripts/export-excel-weekly-ledger.cjs'),...args,...tail],{stdio:'pipe'}),e=>e.status===1&&!String(e.stderr).includes(f.area)&&String(e.stderr).includes('invalid_or_duplicate_argument'));
});
