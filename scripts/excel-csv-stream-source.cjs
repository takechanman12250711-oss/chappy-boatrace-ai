#!/usr/bin/env node
'use strict';

// A private, bounded reader for the existing CSV contract. Every input byte and
// JSON token is checked; only already-exported fields survive in memory.
const fs = require('node:fs');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const v8 = require('node:v8');
const {TextDecoder} = require('node:util');
const COLLECTIONS = ['predictions', 'verificationPredictions', 'shadowV2Predictions'];
const DEFAULTS = Object.freeze({sourceBytes: 1024 * 1024 * 1024, archiveBytes: 32 * 1024 * 1024, recordBytes: 16 * 1024 * 1024,
  projectionBytes: 64 * 1024 * 1024, rootValueBytes: 16 * 1024, keyBytes: 64 * 1024, numberChars: 1024, depth: 128, snapshots: 5000});
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function pick(value, keys) {
  if (!plain(value)) return value;
  return Object.fromEntries(keys.filter(key => own(value, key)).map(key => [key, value[key]]));
}
function mapped(value, fn) { return Array.isArray(value) ? value.map(fn) : value; }
function ticket(row) { return pick(row, ['ticket','combination','text','notation','line','formation','category','role','odds','oddsSource','source','oddsFetchedAt']); }
function evidence(value) { return pick(value, ['generation']); }
function ledger(value) {
  const result = pick(value, ['forecasts']);
  if (plain(result) && own(result, 'forecasts')) result.forecasts = mapped(result.forecasts, row => {
    const out = pick(row, ['formation']);
    if (plain(out) && own(out, 'formation')) out.formation = pick(out.formation, ['expandedTickets']);
    if (plain(out?.formation) && own(out.formation, 'expandedTickets')) out.formation.expandedTickets = mapped(out.formation.expandedTickets, ticket);
    return out;
  });
  return result;
}
function conditions(value) {
  const out = pick(value, ['schemaVersion','sourceTiming','officialResultUsed','source','dataSource','sourceFetchedAt','boats','entries','weather']);
  if (!plain(out)) return out;
  for (const name of ['boats','entries']) if (own(out, name)) out[name] = mapped(out[name], row => pick(row,
    ['boatNo','boat','course','courseOfficial','avgST','currentST','exhibitionST','exhibitionTime','exhibitionStartMarker','marker']));
  if (own(out, 'weather')) out.weather = pick(out.weather, ['windSpeed','waveHeight','waterTemperature','tideStatus']);
  return out;
}
const ENVELOPE = ['raceKey','date','raceDate','targetDate','jcd','placeCode','raceNo','rno','race','selectedAt','capturedAt','createdAt','deadlineAt','deadline',
  'officialResultUsedForPrediction','officialResultUsedForEvaluation','isRetrospective','verificationMode'];
const PREDICTION = ['officialResultUsedForPrediction','officialResultUsedForEvaluation','isRetrospective','predictionMode','preRaceConditions','verificationEvidence',
  'practicalTickets','practicalSelection','mainSheet','manshuSheet','ticketRanks','candidate24Tickets','ticketSheets','manshuForecastLedger','aiCore'];
function projectPrediction(value) {
  const out = pick(value, PREDICTION); if (!plain(out)) return out;
  if (own(out, 'preRaceConditions')) out.preRaceConditions = conditions(out.preRaceConditions);
  if (own(out, 'verificationEvidence')) out.verificationEvidence = evidence(out.verificationEvidence);
  for (const name of ['practicalTickets','ticketRanks','candidate24Tickets']) if (own(out, name)) out[name] = mapped(out[name], ticket);
  if (own(out, 'practicalSelection')) {
    out.practicalSelection = pick(out.practicalSelection, ['tickets','verificationEvidence']);
    if (plain(out.practicalSelection)) {
      if (own(out.practicalSelection,'tickets')) out.practicalSelection.tickets = mapped(out.practicalSelection.tickets, ticket);
      if (own(out.practicalSelection,'verificationEvidence')) out.practicalSelection.verificationEvidence = evidence(out.practicalSelection.verificationEvidence);
    }
  }
  for (const [name, keys] of [['mainSheet',['tickets','coverTickets','flowTickets']],['manshuSheet',['tickets','forecastLedger']],['ticketSheets',['main','cover','flow','hole']]]) if (own(out,name)) {
    out[name] = pick(out[name], keys);
    if (plain(out[name])) for (const key of keys) if (own(out[name],key)) out[name][key] = key === 'forecastLedger' ? ledger(out[name][key]) : mapped(out[name][key],ticket);
  }
  if (own(out,'manshuForecastLedger')) out.manshuForecastLedger = ledger(out.manshuForecastLedger);
  if (own(out,'aiCore')) {
    out.aiCore = pick(out.aiCore,['manshuForecastLedger']);
    if (plain(out.aiCore) && own(out.aiCore,'manshuForecastLedger')) out.aiCore.manshuForecastLedger = ledger(out.aiCore.manshuForecastLedger);
  }
  return out;
}
function projectRecord(record) {
  if (!plain(record)) return record;
  const out = Object.assign(pick(record, ENVELOPE), projectPrediction(record));
  if (own(out,'race')) out.race = pick(out.race,['date','jcd','placeCode','raceNo','rno']);
  if (own(record,'prediction')) out.prediction = projectPrediction(record.prediction);
  return out;
}
function fail(reason) { throw new Error('stream_' + reason); }
function normalizeLimits(options = {}) {
  if (!plain(options) || Object.keys(options).some(key=>!own(DEFAULTS,key))) fail('invalid_limits');
  const limits={...DEFAULTS,...options};
  for(const [key,value] of Object.entries(limits)) if(!Number.isSafeInteger(value)||value<1||value>DEFAULTS[key])fail('invalid_limits');
  return limits;
}

// A validating JSON recognizer. Selected array elements use bounded raw slices
// and native JSON.parse, retaining last-key-wins and exact native scalar values.
class ProjectionParser {
  constructor(options = {}) {
    this.limits = normalizeLimits(options.limits); this.audit = options.auditRecord;
    this.recordProjector = options.recordProjector === undefined ? projectRecord : options.recordProjector;
    if (typeof this.recordProjector !== 'function') fail('invalid_record_projector');
    this.collections = options.collections === undefined ? COLLECTIONS : options.collections;
    if (!Array.isArray(this.collections) || this.collections.some(key => !COLLECTIONS.includes(key)) || new Set(this.collections).size !== this.collections.length) fail('invalid_collections');
    this.predictions = {}; this.ignored = new Map(); this.stack = []; this.lex = null;
    this.started = false; this.done = false; this.capture = null; this.projected = new Map();
    this.metrics = {records:0,maxRecordBytes:0,retainedProjectionBytes:0,maxRetainedProjectionBytes:0,auditedRecords:0};
  }
  top() { return this.stack[this.stack.length - 1]; }
  begin(i, c) {
    const parent = this.top();
    if (!parent || !['value','valueOrEnd'].includes(parent.state)) fail('json_value_expected');
    if (parent.collection) this.startCapture(i, 'record', parent);
    if (this.stack.length === 1) {
      const key = parent.key; this.ignored.delete(key);
      if (this.collections.includes(key)) {
        this.projected.set(key,0); Object.defineProperty(this.predictions,key,{value:undefined,writable:true,enumerable:true,configurable:true});
        if (c === '[') this.predictions[key] = []; else this.startCapture(i,'root',parent);
      } else if (key === 'date') this.startCapture(i,'root',parent);
    }
  }
  startCapture(i, kind, parent) {
    if (this.capture) return;
    this.capture = {kind,parent,parts:[],bytes:0}; this.start = i;
  }
  append(s) {
    if (!this.capture || !s) return;
    this.capture.bytes += Buffer.byteLength(s);
    if (this.capture.bytes > (this.capture.kind === 'record' ? this.limits.recordBytes : this.limits.rootValueBytes)) fail('record_or_root_value_bytes_limit');
    this.capture.parts.push(s);
  }
  complete(type, count, end) {
    const parent = this.top();
    if (!parent) { this.done = true; return; }
    if (this.capture?.parent === parent) {
      this.append(this.chunk.slice(this.start,end)); this.start = null;
      const capture = this.capture; this.capture = null;
      const value = JSON.parse(capture.parts.join(''));
      if (capture.kind === 'record') {
        const key = parent.collection, projected = this.recordProjector(value);
        if (this.audit) { this.audit(value,projected,key,parent.count); this.metrics.auditedRecords++; }
        const size = v8.serialize(projected).length;
        this.projected.set(key,(this.projected.get(key)||0)+size);
        const retained = [...this.projected.values()].reduce((a,b)=>a+b,0);
        if (retained > this.limits.projectionBytes) fail('retained_projection_bytes_limit');
        this.metrics.retainedProjectionBytes = retained;
        this.metrics.maxRetainedProjectionBytes = Math.max(retained,this.metrics.maxRetainedProjectionBytes);
        this.metrics.maxRecordBytes = Math.max(capture.bytes,this.metrics.maxRecordBytes); this.metrics.records++;
        this.predictions[key].push(projected);
        if (this.collections.reduce((n,k)=>n+(Array.isArray(this.predictions[k])?this.predictions[k].length:0),0)>this.limits.snapshots) fail('snapshot_count_limit');
      } else Object.defineProperty(this.predictions,parent.key,{value,writable:true,enumerable:true,configurable:true});
    }
    if (parent.type === 'array') { parent.count++; parent.state = 'commaOrEnd'; }
    else {
      if (this.stack.length === 1 && type === 'array' && !this.collections.includes(parent.key)) this.ignored.set(parent.key,count);
      parent.state = 'commaOrEnd';
    }
  }
  feed(chunk) {
    this.chunk = chunk; this.start = this.capture ? 0 : null;
    for (let i=0;i<chunk.length;i++) {
      const c = chunk[i];
      if (this.lex) {
        const token = this.lex;
        if (token.kind === 'string') {
          if (token.raw !== null) { token.raw += c; if (Buffer.byteLength(token.raw)>this.limits.keyBytes) fail('root_key_bytes_limit'); }
          if (token.unicode) { if (!/[0-9a-fA-F]/.test(c)) fail('json_unicode_escape'); token.unicode--; continue; }
          if (token.escape) { token.escape=false; if(c==='u')token.unicode=4;else if(!'"\\/bfnrt'.includes(c))fail('json_escape');continue; }
          if (c==='\\') {token.escape=true;continue;}
          if (c==='"') {
            this.lex=null;
            if(token.key){const frame=this.top();frame.key=token.raw===null?'':JSON.parse(token.raw);frame.state='colon';}
            else this.complete('scalar',0,i+1);
          } else if(c.charCodeAt(0)<32)fail('json_control_character');
          continue;
        }
        if (token.kind === 'literal') {
          if(c!==token.word[token.index++])fail('json_literal');
          if(token.index===token.word.length){this.lex=null;this.complete('scalar',0,i+1);}continue;
        }
        if (/[0-9eE.+-]/.test(c)) {token.raw+=c;if(token.raw.length>this.limits.numberChars)fail('number_token_limit');continue;}
        if(!/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/.test(token.raw))fail('json_number');
        this.lex=null;this.complete('scalar',0,i);i--;continue;
      }
      if (' \t\r\n'.includes(c)) continue;
      if(this.done)fail('json_trailing_content');
      if(!this.started){if(c!=='{')fail('root_object_required');this.started=true;this.stack.push({type:'object',state:'keyOrEnd',root:true});continue;}
      const parent=this.top();
      if(c==='}'||c===']'){
        if(!parent||parent.type!==(c==='}'?'object':'array')||!['keyOrEnd','valueOrEnd','commaOrEnd'].includes(parent.state))fail('json_container_end');
        this.stack.pop();this.complete(parent.type,parent.count||0,i+1);continue;
      }
      if(c===','){if(parent?.state!=='commaOrEnd')fail('json_comma');parent.state=parent.type==='object'?'key':'value';continue;}
      if(c===':'){if(parent?.state!=='colon')fail('json_colon');parent.state='value';continue;}
      if(parent?.type==='object'&&['key','keyOrEnd'].includes(parent.state)){
        if(c!=='"')fail('json_key');this.lex={kind:'string',key:true,raw:this.stack.length===1?'"':null};continue;
      }
      this.begin(i,c);
      if(c==='{'||c==='['){
        if(this.stack.length>=this.limits.depth)fail('depth_limit');
        const collection=c==='['&&this.stack.length===1&&this.collections.includes(parent.key)?parent.key:null;
        this.stack.push({type:c==='{'?'object':'array',state:c==='{'?'keyOrEnd':'valueOrEnd',count:0,collection});continue;
      }
      if(c==='"'){this.lex={kind:'string',key:false,raw:null};continue;}
      if(c==='t'||c==='f'||c==='n'){this.lex={kind:'literal',word:c==='t'?'true':c==='f'?'false':'null',index:1};continue;}
      if(c==='-'||/[0-9]/.test(c)){this.lex={kind:'number',raw:c};continue;}
      fail('json_token');
    }
    if(this.capture)this.append(chunk.slice(this.start));
    this.chunk='';this.start=null;
  }
  finish() {
    // A root object always terminates with }, so an unfinished token is invalid.
    if(!this.done||this.stack.length||this.lex||this.capture)fail('json_incomplete');
    return {predictions:this.predictions,ignoredCollections:Object.fromEntries(this.ignored),metrics:this.metrics};
  }
}
async function readArchive(file, metadata, options={}) {
  const limits=normalizeLimits(options.limits);
  if(Number(metadata.sourceBytes)>limits.sourceBytes)fail('source_bytes_limit');
  if(Number(metadata.archiveBytes)>limits.archiveBytes)fail('archive_bytes_limit');
  const started=process.hrtime.bigint();
  const scanner=new ProjectionParser({limits,auditRecord:options.auditRecord,recordProjector:options.recordProjector,collections:options.collections});
  const compressedHash=crypto.createHash('sha256'),rawHash=crypto.createHash('sha256');
  let compressedBytes=0,sourceBytes=0;
  const source=fs.createReadStream(file,{highWaterMark:64*1024}),inflate=zlib.createGunzip({chunkSize:64*1024});
  const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
  source.on('data',chunk=>{compressedBytes+=chunk.length;if(compressedBytes>limits.archiveBytes){source.destroy(new Error('stream_archive_bytes_limit'));return;}compressedHash.update(chunk);});
  source.on('error',error=>inflate.destroy(error));source.pipe(inflate);
  try {
    for await(const chunk of inflate){sourceBytes+=chunk.length;if(sourceBytes>limits.sourceBytes)fail('source_bytes_limit');rawHash.update(chunk);scanner.feed(decoder.decode(chunk,{stream:true}));}
    scanner.feed(decoder.decode());
    if(compressedBytes!==Number(metadata.archiveBytes)||compressedHash.digest('hex')!==metadata.archiveSha256)fail('archive_fingerprint_mismatch');
    if(sourceBytes!==Number(metadata.sourceBytes)||rawHash.digest('hex')!==metadata.sourceSha256)fail('source_fingerprint_mismatch');
    const result=scanner.finish();
    if(result.predictions.date&&result.predictions.date!==metadata.date)fail('prediction_date_mismatch');
    return {...result,resource:{...result.metrics,sourceBytes,compressedBytes,maxRssKiB:process.resourceUsage().maxRSS,userCpuMicros:process.resourceUsage().userCPUTime,systemCpuMicros:process.resourceUsage().systemCPUTime,elapsedMillis:Number(process.hrtime.bigint()-started)/1e6,reader:'bounded-stream-json-projection-v1',limits}};
  } finally {source.destroy();inflate.destroy();}
}
function recordAudit(metadata) {
  const {isDeepStrictEqual}=require('node:util'),exporter=require('./export-excel-csv.cjs');
  const files=Object.fromEntries(['results','schedule','before'].map(k=>[k,{absent:true}]));
  return (original,projected,collection)=>{
    const evaluate=record=>exporter.createTables({sourceRef:'0'.repeat(40),date:metadata.date,files,metadata,predictions:{[collection]:[record]}});
    if(!isDeepStrictEqual(evaluate(original),evaluate(projected)))fail('record_projection_semantics_mismatch');
  };
}
module.exports={DEFAULTS,normalizeLimits,COLLECTIONS,projectRecord,ProjectionParser,readArchive,recordAudit};
if(require.main===module){
  (async()=>{
    const [file,metadataJson,limitsJson,audit]=process.argv.slice(2),metadata=JSON.parse(metadataJson),limits=normalizeLimits(JSON.parse(limitsJson));
    const result=await readArchive(file,metadata,{limits,auditRecord:audit==='audit'?recordAudit(metadata):undefined});
    const bytes=v8.serialize(result);if(bytes.length>limits.projectionBytes)fail('serialized_projection_bytes_limit');
    process.stdout.write(bytes);
  })().catch(error=>{process.stderr.write((/^stream_[a-z_]+$/.test(error.message)?error.message:'stream_source_validation_failed')+'\n');process.exitCode=1;});
}
