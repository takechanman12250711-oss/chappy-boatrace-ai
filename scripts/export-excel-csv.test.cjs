'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const zlib=require('node:zlib');
const {execFileSync}=require('node:child_process');
const exporter=require('./export-excel-csv.cjs');
const archive=require('./daily-prediction-source-archive');
require('./test-ticket-type-coverage.cjs');

const DATE='20261120', EXPORTED='2026-11-21T14:00:00.000Z';
const copy=value=>JSON.parse(JSON.stringify(value));
function prediction(raceNo=1) {
  return {raceKey:`${DATE}-01-${raceNo}`,date:DATE,jcd:'01',raceNo,selectedAt:'2026-11-20T01:00:00Z',deadlineAt:'2026-11-20T02:00:00Z',prediction:{
    practicalTickets:[{ticket:'1-2-3',category:'本線',odds:null},{ticket:'1-2-4',category:'独立展開',odds:0}],
    practicalSelection:{tickets:[{ticket:'1-2-3',category:'本線'},{ticket:'1-2-4',category:'独立展開'}]},
    mainSheet:{tickets:['1-2-3'],coverTickets:['1-3-2'],flowTickets:['1-4-2']},manshuSheet:{tickets:['4-1-2']},
    ticketRanks:[{ticket:'3-2-1',category:'旧区分',role:'本命'}],candidate24Tickets:[{ticket:'2-1-3',category:'候補'}],ticketSheets:{main:['1-2-3']},
    manshuForecastLedger:{forecasts:[{formation:{expandedTickets:['1-2-3','2-3-1']}}]},
    preRaceConditions:{schemaVersion:4,source:'boatrace-official',sourceTiming:'pre_deadline',officialResultUsed:false,sourceFetchedAt:'2026-11-20T00:59:59Z',boats:[{boatNo:1,course:1,courseOfficial:true,avgST:null,currentST:0,exhibitionST:0.12,exhibitionTime:6.75},{boatNo:2,avgST:false,exhibitionST:'F.01',exhibitionStartMarker:'F',exhibitionTime:null}],weather:{windSpeed:0,waveHeight:null,waterTemperature:15,tideStatus:'unavailable'}}}};
}
function result(raceNo=1) { return {date:DATE,jcd:'01',raceNo,source:'boatrace-official',resultAvailable:true,status:'finished',checkedAt:'2026-11-20T02:30:00Z',resultUrl:`https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${DATE}&jcd=01&rno=${raceNo}`,trifecta:{combination:'1-2-3',payout:1200}}; }
function data() {
  const primary=prediction(),verification=prediction(2),shadow=prediction();
  return {predictions:{date:DATE,updatedAt:'2026-11-20T02:00:00Z',predictions:[primary],verificationPredictions:[copy(primary),verification],shadowV2Predictions:[shadow],runs:[{runKey:'fixture'}]},
    results:{date:DATE,collectedAt:'2026-11-20T03:00:00Z',races:[result(),{...result(2),resultAvailable:false,status:'not_finished'},{...result(3),resultAvailable:false,status:'void',void:true,trifecta:null}]},
    schedule:{date:DATE,generatedAt:'2026-11-20T05:00:00Z',source:'boatrace.jp racelist (official)',venues:[{jcd:'01',races:[1,2,3].map(raceNo=>({raceNo,deadline:'11:00',boats:[{avgST:0.99}]}))}]},before:{date:DATE,generatedAt:'2026-11-20T01:30:00Z',races:{'01-1':{boats:[{avgST:0.88}]}}}};
}
function fixture(t,mutate=()=>{}) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'excel-csv-fixture-')),repositoryRoot=path.join(root,'repo'),inputRoot=path.join(root,'input');
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(repositoryRoot);fs.mkdirSync(inputRoot);
  const d=data(),custom={};mutate(d,custom);
  const raw=Buffer.from(JSON.stringify(d.predictions)),compressed=custom.archive || zlib.gzipSync(raw),metadata=archive.metadataFor({date:DATE,raw,archive:compressed,parsed:d.predictions,generatedAt:EXPORTED});
  if(custom.metadata)Object.assign(metadata,custom.metadata);
  const files={['data/predictions/source-archives/'+DATE+'.json.gz']:compressed,['data/predictions/source-archives/'+DATE+'.meta.json']:Buffer.from(JSON.stringify(metadata))};
  for(const key of ['results','schedule','before'])if(!custom.omit?.includes(key))files[(key==='results'?'data/results/':key==='schedule'?'data/site/days/':'data/site/before/')+DATE+'.json']=Buffer.from(JSON.stringify(d[key]));
  for(const [name,buffer]of Object.entries(files))for(const target of [repositoryRoot,inputRoot]){fs.mkdirSync(path.dirname(path.join(target,name)),{recursive:true});fs.writeFileSync(path.join(target,name),buffer);}
  const git=args=>execFileSync('git',['-C',repositoryRoot,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  git(['init','-q']);git(['remote','add','origin','https://github.com/'+exporter.SOURCE_REPOSITORY+'.git']);git(['add','.']);git(['-c','user.name=CSV Fixture','-c','user.email=csv-fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic input']);
  return {root,files,d,metadata,repositoryRoot,inputRoot,sourceRef:git(['rev-parse','HEAD']).trim(),date:DATE,output:path.join(root,'output'),exportedAt:EXPORTED};
}
function loaded(options) { return exporter.readSources(options); }
function tables(options) { return exporter.createTables({...options,...loaded(options)}); }
function parseCsv(value) {
  value=value.replace(/^\ufeff/,'');let row=[],rows=[],cell='',quoted=false;
  for(let i=0;i<value.length;i++){const c=value[i];if(c==='"'){if(quoted&&value[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===','&&!quoted){row.push(cell);cell='';}else if(c==='\r'&&value[i+1]==='\n'&&!quoted){row.push(cell);rows.push(row);row=[];cell='';i++;}else cell+=c;}
  assert.equal(quoted,false);return rows.slice(1).map(row=>Object.fromEntries(rows[0].map((key,index)=>[key,row[index]])));
}
test('one real calendar day and immutable commit are mandatory',t=>{
  for(const value of ['20261120,20261121','20260229','20261301','main','2026112'])assert.throws(()=>exporter.validDate(value));
  assert.equal(exporter.validDate('20240229'),'20240229');
  const f=fixture(t);assert.throws(()=>loaded({...f,sourceRef:'main'}),/immutable/);assert.throws(()=>exporter.main([]),/required/);
});
test('CSV preserves quoted text, zero/null, UTF-8, CRLF and neutralizes formula text',()=>{
  const output=exporter.csv(['id','ticket','reason','amount','unknown'],[{id:'01',ticket:'1-2-3',reason:'=SUM(1,2)\r\n"波"',amount:0,unknown:null},{id:'02',ticket:'@remote',reason:'safe',amount:-0.04}]);
  assert.equal(output.charCodeAt(0),0xfeff);assert.ok(output.endsWith('\r\n'));
  const rows=parseCsv(output);assert.equal(rows[0].id,'01');assert.equal(rows[0].ticket,'1-2-3');assert.equal(rows[0].reason,'\'=SUM(1,2)\r\n"波"');assert.equal(rows[0].amount,'0');assert.equal(rows[0].unknown,'');assert.equal(rows[1].amount,'-0.04');assert.equal(rows[1].ticket,"'@remote");
  assert.throws(()=>exporter.csvCell('x'.repeat(exporter.LIMITS.cellBytes+1)),/cell size/);
});
test('fixed Git bytes and both archive fingerprints are verified before export',t=>{
  const f=fixture(t);assert.equal(loaded(f).metadata.sourceSha256,f.metadata.sourceSha256);
  fs.appendFileSync(path.join(f.inputRoot,'data/results/'+DATE+'.json'),' ');assert.throws(()=>loaded(f),/blob mismatch/);assert.equal(fs.existsSync(f.output),false);
  const broken=fixture(t,(d,c)=>{c.archive=Buffer.from('broken gzip');c.metadata={archiveSha256:'f'.repeat(64)};});assert.throws(()=>loaded(broken),/archive fingerprint/);
  const partial=fixture(t);fs.unlinkSync(path.join(partial.inputRoot,'data/predictions/source-archives/'+DATE+'.meta.json'));assert.throws(()=>loaded(partial),/ENOENT/);
});
test('false metadata and concatenated gzip cannot exceed the actual expansion cap',t=>{
  const bomb=fixture(t,(d,c)=>{c.archive=Buffer.concat([zlib.gzipSync(Buffer.alloc(5000,65)),zlib.gzipSync(Buffer.alloc(5000,66))]);c.metadata={sourceBytes:10,sourceSha256:'f'.repeat(64)};});
  assert.throws(()=>loaded({...bomb,limits:{...exporter.LIMITS,sourceBytes:1000}}),/stream_source_bytes_limit/);assert.equal(fs.existsSync(bomb.output),false);
  const declared=fixture(t);assert.throws(()=>loaded({...declared,limits:{...exporter.LIMITS,sourceBytes:10}}),/metadata size limit/);
});
test('coverage keeps missing predictions and result states without inventing snapshots',t=>{
  const f=fixture(t),out=tables(f);assert.equal(out.tables.coverage.length,3);assert.equal(out.tables.races.length,4);
  const three=out.tables.coverage.find(r=>r.race_no===3);assert.equal(three.snapshot_count,0);assert.equal(three.result_validation_status,'void');assert.match(three.missing_reason,/prediction-not-saved/);
  const pending=out.tables.races.find(r=>r.race_no===2);assert.equal(pending.result_status,'not_finished');assert.equal(pending.result_validation_status,'pending');assert.equal(pending.official_trifecta,'');assert.equal(pending.payout_yen_per_100,null);
  assert.equal(out.diagnostics.canonicalCount,2);assert.equal(out.diagnostics.legacyLedgerBasisCount,1);assert.equal(out.diagnostics.csvAnalysisEligibleCount,1);
  assert.equal(out.tables.coverage.find(r=>r.race_no===1).snapshot_count,3);
});
test('canonical primary selection precedes deadline exclusion and retains all duplicates',t=>{
  const f=fixture(t,d=>{const bad=copy(d.predictions.predictions[0]);bad.selectedAt=bad.deadlineAt;d.predictions.predictions.push(bad);});
  const out=tables(f),canonical=out.tables.races.filter(r=>r.race_no===1&&r.canonical);
  assert.equal(canonical.length,1);assert.equal(canonical[0].source_collection,'predictions');assert.equal(canonical[0].exclusion_reason,'captured-at-or-after-deadline');assert.equal(canonical[0].legacy_ledger_basis_eligible,false);assert.equal(out.diagnostics.duplicatePredictionKeys,1);
  const coverage=out.tables.coverage.find(r=>r.race_no===1);assert.equal(coverage.snapshot_count,4);assert.equal(coverage.eligible_snapshot_count,3);
});
test('source-fetch inversion and missing labels remain exclusions',t=>{
  const f=fixture(t,d=>{d.predictions.predictions[0].prediction.preRaceConditions.sourceFetchedAt='2026-11-20T01:00:01Z';delete d.predictions.verificationPredictions[1].prediction.preRaceConditions.source;});
  const rows=tables(f).tables.races;assert.equal(rows[0].exclusion_reason,'source-fetched-after-capture');assert.ok(rows.some(r=>r.exclusion_reason==='source-label-missing'));
});
test('saved ticket categories, order, aliases and reference expansions survive without regeneration',t=>{
  const f=fixture(t,d=>{d.predictions.predictions[0].prediction.practicalTickets.push({ticket:'=1-2-3',category:'=分類'});d.predictions.predictions[0].prediction.mainSheet.flowFormations=[{notation:'1-23-456'}];});
  const out=tables(f),id=out.tables.races[0].snapshot_id,rows=out.tables.tickets.filter(r=>r.snapshot_id===id);
  assert.deepEqual(rows.filter(r=>r.source_field==='prediction.practicalTickets').map(r=>[r.original_position,r.original_category,r.original_ticket]),[[0,'本線','1-2-3'],[1,'独立展開','1-2-4'],[2,'=分類','=1-2-3']]);
  assert.ok(rows.some(r=>r.source_field==='prediction.ticketRanks'&&r.original_category==='旧区分'&&r.original_role==='本命'));
  assert.equal(rows.filter(r=>r.source_field.includes('expandedTickets')).length,2);assert.ok(rows.some(r=>r.source_field==='prediction.candidate24Tickets'));assert.ok(rows.some(r=>r.source_field==='prediction.ticketSheets.main'));
  assert.ok(!rows.some(r=>r.original_ticket==='1-3-4'));assert.match(out.diagnostics.unexpandedSources,/not expanded/);
});
test('snapshot boats never take later day/before values and null/bool do not become zero',t=>{
  const out=tables(fixture(t)),rows=out.tables.boats.slice(0,2);assert.equal(rows[0].avg_st,null);assert.equal(rows[0].current_st,0);assert.equal(rows[0].wind_speed,0);assert.equal(rows[0].wave_height,null);assert.equal(rows[1].avg_st,null);assert.equal(rows[1].exhibition_st,null);assert.equal(rows[1].exhibition_st_raw,'F.01');assert.equal(rows[1].exhibition_marker,'F');assert.match(rows[1].missing_reason,/avg_st/);
});
test('result provenance, missing payout, refunds and duplicate results quarantine derived analysis',t=>{
  const deadline='2026-11-20T02:00:00Z';
  const cases=[{...result(),resultUrl:result(2).resultUrl},{...result(),checkedAt:'2026-11-20T01:59:59Z'},{...result(),checkedAt:'2026-11-20'},{...result(),trifecta:{combination:'1-2-3',payout:null}},{...result(),refund:true},{...result(),finishers:[{rank:1,boat:1},{rank:1,boat:2}]}];
  for(const row of cases){const view=exporter.resultView(row,false,deadline);assert.equal(view.status,'review_required');assert.equal(view.ticket,'');assert.equal(view.payout,null);}
  assert.equal(exporter.resultView(result()).reason,'result-deadline-unverified');
  const f=fixture(t,d=>{d.results.races.push(copy(d.results.races[0]));}),out=tables(f);assert.equal(out.diagnostics.duplicateResultKeys,1);assert.equal(out.tables.races[0].result_validation_status,'review_required');assert.equal(out.tables.races[0].legacy_ledger_basis_eligible,true);assert.equal(out.tables.races[0].csv_analysis_eligible,false);
});
test('explicit official start flags quarantine finished refunds without rewriting results',()=>{
  const deadline='2026-11-20T02:00:00Z';
  for(const [flag,marker] of [['falseStart','F'],['lateStart','L']]){
    const record={...result(),starts:[{course:1,boat:4,st:0.01,marker,falseStart:false,lateStart:false,[flag]:true,raw:marker+'.01'}]},before=copy(record);
    const view=exporter.resultView(record,false,deadline);
    assert.equal(view.status,'review_required',flag);assert.equal(view.reason,'refund-or-dead-heat');assert.equal(view.ticket,'');assert.equal(view.payout,null);
    assert.equal(view.checkedAt,record.checkedAt);assert.equal(view.url,record.resultUrl);assert.deepEqual(record,before);
    const voidView=exporter.resultView({...record,void:true,status:'void',resultAvailable:false,trifecta:null},false,deadline);
    assert.equal(voidView.status,'void');assert.equal(voidView.reason,'void-not-a-losing-ticket');assert.equal(voidView.payout,null);
  }
});
test('non-refund starts keep missing, null and false flags distinct from explicit true',()=>{
  const ordinary={course:1,boat:1,st:0.12,marker:'',raw:'.12'};
  const startsCases=[undefined,null,false,{},[],[null,ordinary],[ordinary],[{...ordinary,falseStart:false,lateStart:false}]];
  for(const marker of ['F','L'])startsCases.push([{...ordinary,marker}],[{...ordinary,marker,falseStart:false,lateStart:false}]);
  for(const value of [null,false,0,1,'false','true'])for(const flag of ['falseStart','lateStart'])startsCases.push([{...ordinary,[flag]:value}]);
  for(const starts of startsCases){
    const record={...result(),starts},view=exporter.resultView(record,false,'2026-11-20T02:00:00Z');
    assert.equal(view.status,'finished');assert.equal(view.ticket,'1-2-3');assert.equal(view.payout,1200);
  }
});
test('start refunds quarantine CSV coverage and snapshots while retaining ticket ledgers',t=>{
  const baseline=tables(fixture(t));
  for(const flag of ['falseStart','lateStart']){
    const f=fixture(t,d=>{d.results.races[0].starts=[{course:1,boat:4,[flag]:true}];}),original=copy(f.d.results.races[0]),out=tables(f);
    const coverage=out.tables.coverage.find(row=>row.race_no===1),snapshots=out.tables.races.filter(row=>row.race_no===1);
    assert.equal(coverage.result_status,'finished');assert.equal(coverage.result_validation_status,'review_required');assert.equal(coverage.result_reason,'refund-or-dead-heat');
    assert.equal(snapshots.length,3);
    for(const row of snapshots){assert.equal(row.result_status,'finished');assert.equal(row.result_validation_status,'review_required');assert.equal(row.result_reason,'refund-or-dead-heat');assert.equal(row.official_trifecta,'');assert.equal(row.payout_yen_per_100,null);assert.equal(row.csv_analysis_eligible,false);assert.equal(row.accounting_kind,'model-input-not-actual-purchase');}
    assert.equal(snapshots.find(row=>row.canonical).legacy_ledger_basis_eligible,true);assert.equal(out.diagnostics.legacyLedgerBasisCount,baseline.diagnostics.legacyLedgerBasisCount);assert.equal(out.diagnostics.csvAnalysisEligibleCount,0);
    assert.deepEqual(out.tables.tickets,baseline.tables.tickets);assert.deepEqual(out.tables.boats,baseline.tables.boats);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.inputRoot,'data/results/'+DATE+'.json'),'utf8')).races[0],original);
  }
});
test('coverage and snapshot agree on before-deadline result quarantine',t=>{
  const f=fixture(t,d=>{d.results.races[0].checkedAt='2026-11-20T01:59:59Z';}),out=tables(f);
  assert.equal(out.tables.coverage[0].result_reason,'result-checked-before-deadline');assert.equal(out.tables.races[0].result_reason,'result-checked-before-deadline');
});
test('result timestamp rejects normalized calendar dates and 24-hour rollover',()=>{
  for(const checkedAt of ['2026-02-30T02:30:00Z','2026-11-20T24:00:00Z','2026-11-20T02:30:00'])assert.equal(exporter.resultView({...result(),checkedAt},false,'2026-11-20T02:00:00Z').status,'review_required');
  assert.equal(exporter.resultView({...result(),trifecta:{combination:'1-2-3',payout:0}},false,'2026-11-20T02:00:00Z').payout,0);
});
test('void and finished require a verified post-deadline check while pending stays pending',()=>{
  for(const record of [result(),{...result(),void:true,status:'void',resultAvailable:false,trifecta:null}]){
    const early=exporter.resultView({...record,checkedAt:'2026-11-20T01:59:59Z'},false,'2026-11-20T02:00:00Z');
    assert.equal(early.status,'review_required');assert.equal(early.reason,'result-checked-before-deadline');
    assert.equal(exporter.resultView(record,false,'').reason,'result-deadline-unverified');
  }
  const pending=exporter.resultView({...result(),status:'not_finished',resultAvailable:false,checkedAt:'2026-11-20T01:59:59Z'},false,'');assert.equal(pending.status,'pending');assert.equal(pending.payout,null);
});
test('invalid before keys cannot invent coverage races',t=>{
  const f=fixture(t,d=>{Object.assign(d.before.races,{'99-1':{},'00-2':{},'25-1':{},'01-13':{},'bad':{}});}),out=tables(f);
  assert.equal(out.tables.coverage.length,3);assert.deepEqual(out.diagnostics.invalidBeforeKeys,['99-1','00-2','25-1','01-13','bad']);assert.ok(out.tables.coverage.every(row=>row.jcd==='01'));
});
test('boat identity gaps and duplicates retain raw positions without dropping or zero filling',t=>{
  const f=fixture(t,d=>{const boats=d.predictions.predictions[0].prediction.preRaceConditions.boats;d.predictions.predictions[0].prediction.preRaceConditions.boats=[boats[0],copy(boats[0]),{boatNo:null},{boatNo:99},{boatNo:'2'},null];}),out=tables(f),id=out.tables.races[0].snapshot_id,rows=out.tables.boats.filter(row=>row.snapshot_id===id);
  assert.deepEqual(rows.map(row=>row.source_position),[0,1,2,3,4,5]);assert.equal(rows.length,6);assert.match(rows[0].missing_reason,/duplicate-boat/);assert.match(rows[1].missing_reason,/duplicate-boat/);assert.equal(rows[2].boat_no,null);assert.equal(rows[3].boat_no,99);assert.equal(rows[4].boat_no,null);assert.equal(rows[4].boat_no_raw,'2');assert.equal(rows[5].boat_no,null);assert.equal(out.diagnostics.invalidBoatRows,4);assert.equal(out.diagnostics.duplicateBoatRows,2);
});
test('wrong-date records do not enter the one-day canonical population',t=>{
  const f=fixture(t,d=>{const wrong=prediction();wrong.date='20261119';wrong.raceKey='20261119-01-1';d.predictions.predictions.push(wrong);});
  const out=tables(f);assert.equal(out.diagnostics.invalidPredictionKeys,1);assert.equal(out.diagnostics.canonicalCount,2);assert.equal(out.diagnostics.invalidPredictionPositions[0].index,1);assert.ok(out.tables.races.every(row=>row.date===DATE));
});
test('source absence is explicit, a missing local copy is an error, rows/bytes cap before publishing',t=>{
  const missing=fixture(t,(d,c)=>{c.omit=['schedule','before','results'];});const out=tables(missing);assert.ok(out.tables.coverage.every(r=>r.schedule_status==='unknown_schedule'&&r.result_validation_status==='missing'));
  const f=fixture(t);assert.throws(()=>tables({...f,limits:{...exporter.LIMITS,rows:2}}),/row count/);assert.throws(()=>exporter.exportBatch({...f,limits:{...exporter.LIMITS,outputBytes:100}}),/byte limit/);assert.equal(fs.existsSync(f.output),false);
});
test('one complete atomic batch has verifiable CSV hashes and never rewrites sources or existing output',t=>{
  const f=fixture(t),before=Object.fromEntries(Object.keys(f.files).map(p=>[p,exporter.sha256(fs.readFileSync(path.join(f.inputRoot,p)))]));
  const summary=exporter.exportBatch(f);assert.deepEqual(Object.keys(summary.files).sort(),['boats.csv','coverage.csv','manifest.csv','races.csv','tickets.csv']);
  const manifest=parseCsv(fs.readFileSync(path.join(f.output,'manifest.csv'),'utf8'));
  for(const row of manifest.filter(r=>r.row_kind==='output'))assert.equal(exporter.sha256(fs.readFileSync(path.join(f.output,row.item_path))),row.sha256);
  assert.ok(!manifest.some(r=>r.row_kind==='output'&&r.item_path==='manifest.csv'));assert.equal(summary.exporterCodeSha,'');assert.match(summary.exporterCodeStatus,/working-tree/);assert.equal(manifest.filter(r=>r.row_kind==='code').length,8);
  for(const p of Object.keys(f.files))assert.equal(exporter.sha256(fs.readFileSync(path.join(f.inputRoot,p))),before[p]);
  assert.throws(()=>exporter.exportBatch(f),/new directory/);assert.throws(()=>exporter.exportBatch({...f,output:path.join(f.repositoryRoot,'out')}),/outside/);assert.throws(()=>exporter.exportBatch({...f,output:path.join(f.inputRoot,'out')}),/outside/);
  assert.ok(fs.readdirSync(f.root).every(name=>!name.startsWith('.excel-csv-')));
});
test('symlinked source and broken output link are rejected',t=>{
  const f=fixture(t),file='data/results/'+DATE+'.json';fs.unlinkSync(path.join(f.inputRoot,file));fs.symlinkSync(path.join(f.repositoryRoot,file),path.join(f.inputRoot,file));assert.throws(()=>loaded(f),/regular file/);
  const clean=fixture(t);fs.symlinkSync(path.join(clean.root,'missing-target'),clean.output);assert.throws(()=>exporter.exportBatch(clean),/new directory/);
});
test('committed code provenance covers every used local dependency separately from data ref',t=>{
  const f=fixture(t),files=['scripts/export-excel-csv.cjs','scripts/excel-csv-stream-source.cjs','scripts/daily-prediction-source-archive.js','scripts/analysis-input-contract.js','scripts/build-continuous-performance-ledger.cjs','scripts/report-input-projection.cjs','scripts/final-ticket-candidate-evaluator.cjs','js/prediction-calibration.js'];
  for(const file of files){const target=path.join(f.repositoryRoot,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(__dirname,'..',file),target);}
  const git=args=>execFileSync('git',['-C',f.repositoryRoot,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
  const commit=()=>{git(['add','.']);git(['-c','user.name=CSV Fixture','-c','user.email=csv-fixture@example.test','-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-qm','synthetic code']);};
  commit();const summary=exporter.exportBatch(f);assert.equal(summary.exporterCodeSha,git(['rev-parse','HEAD']).trim());assert.notEqual(summary.exporterCodeSha,f.sourceRef);
  fs.writeFileSync(path.join(f.repositoryRoot,'scripts/analysis-input-contract.js'),'synthetic different committed dependency');commit();
  const dirty=exporter.exportBatch({...f,output:path.join(f.root,'second-output')});assert.equal(dirty.exporterCodeSha,'');assert.match(dirty.exporterCodeStatus,/working-tree/);
});
