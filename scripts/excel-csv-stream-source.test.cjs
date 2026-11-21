'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),zlib=require('node:zlib'),v8=require('node:v8');
const {TextDecoder}=require('node:util');
const reader=require('./excel-csv-stream-source.cjs'),exporter=require('./export-excel-csv.cjs'),archive=require('./daily-prediction-source-archive');
const DATE='20261121';
function parse(text,chunkBytes=7,options={}) {
  const parser=new reader.ProjectionParser(options),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),bytes=Buffer.from(text);
  for(let i=0;i<bytes.length;i+=chunkBytes)parser.feed(decoder.decode(bytes.subarray(i,i+chunkBytes),{stream:true}));
  parser.feed(decoder.decode());return parser.finish();
}
function sample() {
  return {raceKey:DATE+'-01-1',date:DATE,jcd:'01',raceNo:1,selectedAt:'2026-11-21T01:00:00Z',deadlineAt:'2026-11-21T02:00:00Z',prediction:{
    practicalTickets:[{ticket:'=1-2-3',category:'本線',role:'本命',odds:0},{combination:'1-2-4'}],
    practicalSelection:{tickets:[{text:'1-2-3'}],verificationEvidence:{generation:{ticketPolicyVersion:'policy'}}},
    mainSheet:{tickets:[{notation:'1-3-2'}],coverTickets:['1-4-2'],flowTickets:['1-5-2']},
    manshuSheet:{tickets:['6-1-2'],forecastLedger:{forecasts:[{formation:{expandedTickets:[{line:'2-3-1'}]}}]}},
    manshuForecastLedger:{forecasts:[{formation:{expandedTickets:['3-2-1']}}]},aiCore:{manshuForecastLedger:{forecasts:[{formation:{expandedTickets:['4-2-1']}}]}},
    ticketRanks:[{formation:{notation:'3-1-2'},category:'旧分類',role:'旧役割',source:'保存',oddsFetchedAt:'saved'}],candidate24Tickets:['2-1-3'],ticketSheets:{main:['1-2-3'],cover:['1-3-2'],flow:['1-4-2'],hole:['6-1-2']},
    preRaceConditions:{schemaVersion:4,source:'boatrace-official',sourceTiming:'pre_deadline',officialResultUsed:false,sourceFetchedAt:'2026-11-21T00:59:00Z',
      boats:[{boatNo:1,currentST:0,avgST:null,exhibitionST:'F.01',exhibitionStartMarker:'F',exhibitionTime:false},{boatNo:1,course:2,courseOfficial:false},null],weather:{windSpeed:0,waveHeight:null,waterTemperature:false,tideStatus:'満潮'}}}};
}
function tables(predictions,ignoredCollections={}) {
  return exporter.createTables({date:DATE,sourceRef:'a'.repeat(40),metadata:{sourceSha256:'b'.repeat(64)},predictions,ignoredCollections,
    files:{results:{absent:true},schedule:{absent:true},before:{absent:true}}});
}
test('every chunk boundary preserves JSON escapes, UTF-8, source positions, every ticket alias and CSV bytes',()=>{
  const first=sample(),duplicate=structuredClone(first),shadow=structuredClone(first);duplicate.selectedAt=duplicate.deadlineAt;
  first.prediction.unusedHugeDetail='日本語😀\\\"\n'.repeat(1000);
  const root={date:DATE,predictions:[first,null,duplicate,{date:'wrong',jcd:'01',raceNo:1}],verificationPredictions:[shadow],shadowV2Predictions:[shadow],runs:[{ignored:'日本語😀'}],other:[1,null,false]};
  const original=tables(root),text=JSON.stringify(root);
  for(const chunkBytes of [1,2,3,7,65536]) {
    const projected=parse(text,chunkBytes),actual=tables(projected.predictions,projected.ignoredCollections);
    assert.deepEqual(actual,original);
    for(const name of ['coverage','races','tickets','boats'])assert.equal(exporter.csv(exporter.TABLES[name],actual.tables[name]),exporter.csv(exporter.TABLES[name],original.tables[name]));
    assert.equal(projected.predictions.predictions.length,4);assert.equal(projected.metrics.records,6);assert.ok(projected.metrics.retainedProjectionBytes<Buffer.byteLength(text));
  }
});
test('duplicate root collections and unknown members use native last-wins instead of appending',()=>{
  const text='{"date":"wrong","predictions":[null,null],"runs":[1,2,3],"predictions":['+JSON.stringify(sample())+'],"runs":{},"date":"'+DATE+'","constructor":[true,false],"__proto__":[null],"other":[1],"other":[1,2]}';
  const out=parse(text,1);assert.deepEqual(tables(out.predictions,out.ignoredCollections),tables(JSON.parse(text)));
  assert.deepEqual(Object.keys(out.ignoredCollections),['constructor','__proto__','other']);assert.equal(out.ignoredCollections.__proto__,1);assert.equal(Object.prototype.polluted,undefined);
});
test('native numeric values including Infinity and negative zero survive binary child transport',()=>{
  const text='{"date":"'+DATE+'","predictions":[{"date":"'+DATE+'","jcd":"01","raceNo":1,"prediction":{"verificationEvidence":{"generation":{"ticketPolicyVersion":1e999}},"preRaceConditions":{"weather":{"windSpeed":-0}}}}]}';
  const out=parse(text,1),roundtrip=v8.deserialize(v8.serialize(out));
  assert.equal(roundtrip.predictions.predictions[0].prediction.verificationEvidence.generation.ticketPolicyVersion,Infinity);
  assert.ok(Object.is(roundtrip.predictions.predictions[0].prediction.preRaceConditions.weather.windSpeed,-0));
  assert.deepEqual(tables(roundtrip.predictions),tables(JSON.parse(text)));
});
test('fallback truthiness, wrong types, invalid records and own properties retain existing semantics',()=>{
  const variants=[];
  for(const value of [null,false,0,'',[],true,'text']){const row=sample();Object.assign(row,row.prediction);row.prediction=value;variants.push(row);}
  variants.push(JSON.parse('{"__proto__":{"polluted":true},"date":"'+DATE+'","jcd":"01","raceNo":1,"prediction":{"practicalTickets":[{"ticket":"1-2-3","__proto__":{"polluted":true}}]}}'));
  for(const row of variants)assert.deepEqual(tables({predictions:[reader.projectRecord(row)]}),tables({predictions:[row]}));
  for(const raw of [false,null,0,''])assert.deepEqual(parse(JSON.stringify({predictions:raw})).predictions.predictions,raw);
  assert.equal(Object.prototype.polluted,undefined);
});
test('ignored giant strings are scanned without retention and ignored arrays are counted out of band',()=>{
  const text='{"date":"'+DATE+'","predictions":[],"opaque":"'+('x'.repeat(1024*1024))+'","runs":['+Array(10000).fill('{"payload":"abcd"}').join(',')+']}';
  const out=parse(text,65536,{limits:{recordBytes:1024,projectionBytes:1024}});
  assert.equal(out.ignoredCollections.runs,10000);assert.equal(out.metrics.retainedProjectionBytes,0);assert.deepEqual(Object.keys(out.predictions),['date','predictions']);
});
test('invalid syntax is rejected even in ignored subtrees and after the completed root',()=>{
  const bad=['{"runs":[1,]}','{"runs":{"x":}}','{"runs":[01]}','{"runs":[1.]}','{"runs":[1e+]}','{"runs":[tru]}','{"runs":[nullx]}','{"runs":["\\x"]}','{"runs":["\\u12x4"]}','{"runs":["\u0001"]}','{"runs":[1]','{} trailing','{}{}','{"x":1,}','[]','null','\uFEFF{}'];
  for(const text of bad)assert.throws(()=>parse(text,1),undefined,text);
});
test('depth, numeric token, root value, record, snapshot and retained projection limits reject explicitly',()=>{
  assert.throws(()=>parse('{"x":[[[0]]]}',1,{limits:{depth:3}}),/depth_limit/);
  assert.throws(()=>parse('{"x":12345}',1,{limits:{numberChars:3}}),/number_token/);
  assert.throws(()=>parse('{"date":"'+DATE+'"}',1,{limits:{rootValueBytes:4}}),/root_value_bytes_limit/);
  assert.throws(()=>parse('{"predictions":['+JSON.stringify(sample())+']}',7,{limits:{recordBytes:50}}),/record_or_root_value_bytes_limit/);
  assert.throws(()=>parse('{"predictions":[null,null]}',1,{limits:{snapshots:1}}),/snapshot_count/);
  assert.throws(()=>parse('{"predictions":['+JSON.stringify(sample())+']}',7,{limits:{projectionBytes:50}}),/retained_projection/);
});
test('resource limits cannot be disabled, expanded, or replaced by nonnumeric values through either API',()=>{
  for(const key of Object.keys(reader.DEFAULTS)) for(const value of [Infinity,NaN,undefined,null,0,-1,1.5,'1',reader.DEFAULTS[key]+1]) {
    assert.throws(()=>new reader.ProjectionParser({limits:{[key]:value}}),/invalid_limits/);
  }
  for(const key of Object.keys(exporter.LIMITS))for(const value of [Infinity,NaN,undefined,null,0,-1,1.5,'1',exporter.LIMITS[key]+1])assert.throws(()=>exporter.normalizeLimits({[key]:value}),/invalid export limits/);
  assert.throws(()=>new reader.ProjectionParser({limits:{unknown:1}}),/invalid_limits/);
  assert.throws(()=>exporter.normalizeLimits({unknown:1}),/invalid export limits/);
  assert.equal(reader.normalizeLimits({recordBytes:1}).recordBytes,1);assert.equal(exporter.normalizeLimits({rows:1}).rows,1);
});
test('gzip member boundaries and full source hashes are checked while all records are audited',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'excel-stream-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const raw=Buffer.from(JSON.stringify({date:DATE,predictions:[sample()],runs:[{payload:'😀'.repeat(1000)}]})),cut=37;
  const compressed=Buffer.concat([zlib.gzipSync(raw.subarray(0,cut)),zlib.gzipSync(raw.subarray(cut))]),file=path.join(root,'source.gz');fs.writeFileSync(file,compressed);
  const metadata=archive.metadataFor({date:DATE,raw,archive:compressed,parsed:JSON.parse(raw)}),out=await reader.readArchive(file,metadata,{auditRecord:reader.recordAudit(metadata)});
  assert.equal(out.resource.sourceBytes,raw.length);assert.equal(out.resource.compressedBytes,compressed.length);assert.equal(out.resource.auditedRecords,1);
  assert.deepEqual(tables(out.predictions,out.ignoredCollections),tables(JSON.parse(raw)));
  await assert.rejects(()=>reader.readArchive(file,{...metadata,sourceSha256:'0'.repeat(64)}),/source_fingerprint/);
  await assert.rejects(()=>reader.readArchive(file,{...metadata,archiveSha256:'0'.repeat(64)}),/archive_fingerprint/);
  await assert.rejects(()=>reader.readArchive(file,{...metadata,sourceBytes:1},{limits:{sourceBytes:100}}),/source_bytes_limit/);
});
test('malformed UTF-8, corrupt gzip and JSON inside ignored data fail before a projection is returned',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'excel-stream-bad-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  for(const raw of [Buffer.from('{"runs":[1,]}'),Buffer.concat([Buffer.from('{"x":"'),Buffer.from([0xc3,0x28]),Buffer.from('"}')])]){
    const compressed=zlib.gzipSync(raw),file=path.join(root,'bad.gz');fs.writeFileSync(file,compressed);
    const metadata=archive.metadataFor({date:DATE,raw,archive:compressed,parsed:{}});await assert.rejects(()=>reader.readArchive(file,metadata));
  }
  const file=path.join(root,'broken.gz');fs.writeFileSync(file,'broken');await assert.rejects(()=>reader.readArchive(file,{sourceBytes:1,archiveBytes:6,archiveSha256:'a'.repeat(64),sourceSha256:'b'.repeat(64),date:DATE}));
});
