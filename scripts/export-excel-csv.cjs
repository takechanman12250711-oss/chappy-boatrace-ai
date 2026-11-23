#!/usr/bin/env node
'use strict';

// Offline, one-day derivative export. Never collects, settles, or rewrites sources.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const v8 = require('node:v8');
const streamContract = require('./excel-csv-stream-source.cjs');
const { execFileSync } = require('node:child_process');
const archiveContract = require('./daily-prediction-source-archive');
const input = require('./analysis-input-contract');
const { practicalTickets, generationOf } = require('./build-continuous-performance-ledger.cjs');

const SOURCE_REPOSITORY = 'takechanman12250711-oss/chappy-boatrace-ai';
const VERSION = 'excel-csv-contract-v1-prototype';
const LIMITS = Object.freeze({ sourceBytes: 1024 * 1024 * 1024, archiveBytes: 32 * 1024 * 1024,
  jsonBytes: 8 * 1024 * 1024, metadataBytes: 16 * 1024, snapshots: 5000, rows: 100000,
  outputBytes: 64 * 1024 * 1024, cellBytes: 64 * 1024, recordBytes: 16 * 1024 * 1024, projectionBytes: 64 * 1024 * 1024, rootValueBytes: 16 * 1024, keyBytes: 64 * 1024, numberChars: 1024, depth: 128 });
const TABLES = {
  coverage: ['date','jcd','race_no','race_key','schedule_status','schedule_source','schedule_generated_at','snapshot_count','eligible_snapshot_count','canonical_snapshot_id','canonical_exclusion','before_saved','result_status','result_validation_status','result_reason','missing_reason'],
  races: ['snapshot_id','race_key','date','jcd','race_no','source_collection','source_position','canonical','pre_deadline_eligible','exclusion_reason','generation_key','selected_at','source_fetched_at','deadline_at','official_source','result_status','result_validation_status','result_reason','official_trifecta','payout_yen_per_100','result_checked_at','result_url','legacy_ledger_basis_eligible','csv_analysis_eligible','ledger_ticket_count','accounting_kind','source_ref','prediction_source_sha256'],
  tickets: ['snapshot_id','race_key','source_field','original_position','original_category','original_role','original_ticket','original_ticket_sha256','csv_text_escaped','normalized_ticket','ticket_valid','odds','odds_source','odds_fetched_at','accounting_kind'],
  boats: ['snapshot_id','race_key','source_position','boat_no','boat_no_raw','source_kind','course','course_official','avg_st','current_st','exhibition_st','exhibition_st_raw','exhibition_marker','exhibition_time','wind_speed','wave_height','water_temperature','tide_status','source_fetched_at','missing_reason'],
  manifest: ['contract_version','source_repo','source_ref','target_date','exported_at_utc','exporter_code_sha','exporter_code_status','exporter_sha256','population_id','row_kind','item_path','git_blob','sha256','bytes','generated_at','row_count','details_json']
};
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const gitBlob = value => crypto.createHash('sha1').update(`blob ${value.length}\0`).update(value).digest('hex');
const inside = (root, candidate) => candidate === root || candidate.startsWith(root + path.sep);
const finite = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const text = value => typeof value === 'string' ? value : '';
function validDate(value) {
  if (typeof value!=='string' || !/^\d{8}$/.test(value)) throw new Error('date must be one YYYYMMDD day');
  const iso = `${value.slice(0,4)}-${value.slice(4,6)}-${value.slice(6,8)}`;
  const parsed = new Date(iso + 'T00:00:00Z');
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== iso) throw new Error('date is not a calendar day');
  return value;
}
function validTimestamp(value) {
  if(typeof value!=='string')return false;
  const match=value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/);
  if(!match)return false;
  try{validDate(match[1]+match[2]+match[3]);}catch{return false;}
  if(Number(match[4])>23||Number(match[5])>59||Number(match[6])>59)return false;
  if(match[7]!=='Z'){const [hours,minutes]=match[7].slice(1).split(':').map(Number);if(hours>23||minutes>59)return false;}
  return Number.isFinite(Date.parse(value));
}
function git(repositoryRoot, args) {
  return execFileSync('git', ['-C',repositoryRoot,...args], { encoding: 'utf8', maxBuffer: 1024 * 1024,
    env: { ...process.env, GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' } });
}
function sourceEntry(repositoryRoot, ref, file) {
  const output = git(repositoryRoot, ['ls-tree','-z',ref,'--',file]);
  if (!output) return null;
  const match = output.match(/^100644 blob ([a-f0-9]{40})\t([^\0]+)\0$/);
  if (!match || match[2] !== file) throw new Error(`unsupported source entry: ${file}`);
  return match[1];
}
function sourcePaths(date) {
  return { archive: `data/predictions/source-archives/${date}.json.gz`, metadata: `data/predictions/source-archives/${date}.meta.json`,
    results: `data/results/${date}.json`, schedule: `data/site/days/${date}.json`, before: `data/site/before/${date}.json` };
}
function normalizeLimits(options = {}) {
  if (!options || typeof options!=='object' || Array.isArray(options) || Object.keys(options).some(key=>!Object.prototype.hasOwnProperty.call(LIMITS,key))) throw new Error('invalid export limits');
  const limits={...LIMITS,...options};
  for(const [key,value] of Object.entries(limits)) if(!Number.isSafeInteger(value)||value<1||value>LIMITS[key])throw new Error('invalid export limits');
  return limits;
}
function readSources({ repositoryRoot, inputRoot, sourceRef, date, limits = LIMITS, auditRecords = false }) {
  limits=normalizeLimits(limits);
  if (!/^[a-f0-9]{40}$/.test(sourceRef)) throw new Error('source-ref must be an immutable 40-hex commit');
  const origin=git(repositoryRoot,['remote','get-url','origin']).trim().replace(/\.git$/,'');
  if (![ 'https://github.com/'+SOURCE_REPOSITORY, 'git@github.com:'+SOURCE_REPOSITORY ].includes(origin)) throw new Error('repository origin is not the configured public source repository');
  if (git(repositoryRoot,['cat-file','-t',sourceRef]).trim() !== 'commit') throw new Error('source-ref is not a local commit');
  const root = fs.realpathSync(inputRoot), files = {}, paths = sourcePaths(validDate(date));
  for (const [kind, relative] of Object.entries(paths)) {
    const expectedBlob = sourceEntry(repositoryRoot,sourceRef,relative);
    if (!expectedBlob) {
      if (kind === 'archive' || kind === 'metadata') throw new Error(`archive source absent at fixed ref: ${relative}`);
      files[kind] = { path: relative, absent: true, blob: '' }; continue;
    }
    const full = path.join(root,relative), stat = fs.lstatSync(full);
    if (!stat.isFile() || stat.isSymbolicLink() || !inside(root,fs.realpathSync(full))) throw new Error(`source is not a contained regular file: ${relative}`);
    const cap = kind === 'archive' ? limits.archiveBytes : kind === 'metadata' ? limits.metadataBytes : limits.jsonBytes;
    if (stat.size > cap) throw new Error(`source size limit: ${relative}`);
    const bytes = fs.readFileSync(full);
    if (bytes.length > cap || gitBlob(bytes) !== expectedBlob) throw new Error(`fixed-ref blob mismatch: ${relative}`);
    files[kind] = { path: relative, blob: expectedBlob, bytes: bytes.length, sha256: sha256(bytes), buffer: bytes };
  }
  const metadata = archiveContract.validateMetadata(JSON.parse(files.metadata.buffer.toString('utf8')),date);
  if (metadata.sourceBytes > limits.sourceBytes || metadata.archiveBytes > limits.archiveBytes) throw new Error('archive metadata size limit');
  const compressed = files.archive.buffer;
  if (compressed.length !== metadata.archiveBytes || archiveContract.sha256(compressed) !== metadata.archiveSha256) throw new Error('archive fingerprint mismatch');
  // Isolate bounded streaming JSON validation/projection from the parent. Binary
  // v8 IPC preserves native JSON.parse Infinity/-0 and own-property semantics.
  let compact;
  try { compact = execFileSync(process.execPath, ['--max-old-space-size=512', path.join(__dirname,'excel-csv-stream-source.cjs'),
    path.join(root,paths.archive), JSON.stringify({...metadata,date}), JSON.stringify(Object.fromEntries(Object.keys(streamContract.DEFAULTS).map(key=>[key,limits[key]]))), auditRecords ? 'audit' : ''],
    {maxBuffer: limits.projectionBytes + 1, timeout: 180000, killSignal: 'SIGKILL', stdio: ['ignore','pipe','pipe']});
  } catch(error) {
    const message=String(error.stderr||'').trim();
    const reason=/^stream_[a-z_]+$/.test(message)?message:(error.signal||error.code==='ENOBUFS'?'stream_child_resource_limit':'stream_child_validation_failed');
    const safe=new Error(reason);safe.artifactReason=reason;throw safe;
  }
  if (compact.length > limits.projectionBytes) { const error=new Error('stream_serialized_projection_bytes_limit');error.artifactReason=error.message;throw error; }
  const streamed = v8.deserialize(compact), predictions = streamed.predictions;
  for (const kind of ['results','schedule','before']) {
    if (!files[kind].absent) {
      files[kind].parsed = JSON.parse(files[kind].buffer.toString('utf8'));
      if (files[kind].parsed.date !== date) throw new Error(`${kind} date mismatch`);
    }
  }
  return { files, metadata, predictions, ignoredCollections: streamed.ignoredCollections, streamResource: streamed.resource };
}
function needsEscape(value) { return typeof value === 'string' && /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/.test(value); }
function csvCell(value) {
  let valueText = value == null ? '' : String(value);
  if (Buffer.byteLength(valueText)>LIMITS.cellBytes) throw new Error('CSV cell size limit');
  if (needsEscape(value)) valueText = "'" + valueText;
  return '"' + valueText.replaceAll('"','""') + '"';
}
function csv(headers, rows, maxBytes=LIMITS.outputBytes) {
  const chunks=['\ufeff'];let bytes=3;
  function add(row) { const line=row.map(csvCell).join(',')+'\r\n';bytes+=Buffer.byteLength(line);if(bytes>maxBytes)throw new Error('output byte limit');chunks.push(line); }
  add(headers);for(const row of rows)add(headers.map(key=>row[key]));return chunks.join('');
}
function rawTicket(row) { return typeof row === 'string' ? row : text(row?.ticket || row?.combination || row?.text || row?.notation || row?.line || row?.formation?.notation || (typeof row?.formation==='string'?row.formation:'')); }
function resultView(result, duplicate = false, deadline = '') {
  const empty = { status: 'missing', reason: 'result-not-saved', ticket: '', payout: null, checkedAt: '', url: '' };
  if (!result) return empty;
  const base = { ...empty, checkedAt: text(result.checkedAt), url: text(result.resultUrl) };
  if (duplicate) return { ...base, status:'review_required', reason:'duplicate-result-key' };
  if (!input.isOfficialResultSource(result)) return { ...base, status:'review_required', reason:'unsupported-result-source' };
  if (!validTimestamp(base.checkedAt) || !/^https:\/\/www\.boatrace\.jp\/owpc\/pc\/race\/raceresult\?/.test(base.url)) return { ...base,status:'review_required',reason:'result-provenance-missing' };
  const url=new URL(base.url), sourceKey=input.raceKey(result),parts=sourceKey.split('-');
  if (!sourceKey || ['hd','jcd','rno'].some(key=>url.searchParams.getAll(key).length!==1) || url.searchParams.get('hd')!==parts[0] || url.searchParams.get('jcd')!==parts[1] || url.searchParams.get('rno')!==parts[2]) return { ...base,status:'review_required',reason:'result-url-race-mismatch' };
  const voidResult=result.void === true || result.status === 'void';
  if(voidResult || result.resultAvailable===true){
    if(!validTimestamp(deadline))return {...base,status:'review_required',reason:'result-deadline-unverified'};
    if(Date.parse(base.checkedAt)<Date.parse(deadline))return {...base,status:'review_required',reason:'result-checked-before-deadline'};
  }
  if (voidResult) return { ...base,status:'void',reason:'void-not-a-losing-ticket' };
  const refundDetails=result.refunds && typeof result.refunds==='object' && Object.keys(result.refunds).length>0;
  const startRefund=Array.isArray(result.starts) && result.starts.some(row=>row?.falseStart===true || row?.lateStart===true);
  const ranks=(Array.isArray(result.finishers)?result.finishers:[]).map(row=>Number(row.rank)).filter(rank=>rank>=1&&rank<=3);
  if (/refund|返還|同着|dead.?heat/i.test(String(result.status || '')) || result.refund === true || result.deadHeat === true || refundDetails || startRefund || new Set(ranks).size!==ranks.length) return { ...base,status:'review_required',reason:'refund-or-dead-heat' };
  if (result.resultAvailable !== true) return { ...base,status: result.status === 'not_finished' || result.status === 'pending' ? 'pending' : 'fetch_error',reason: text(result.status) || 'result-unavailable' };
  const ticket = input.actualTicket(result), payout = finite(result.trifecta?.payout);
  if (!ticket || payout === null || payout < 0) return { ...base,status:'review_required',reason:'finished-result-incomplete' };
  return { ...base,status:'finished',reason:'',ticket,payout };
}
function createTables({ sourceRef, date, files, metadata, predictions, limits = LIMITS, ignoredCollections = {} }) {
  limits=normalizeLimits(limits);
  const tables = { coverage: [], races: [], tickets: [], boats: [] }, schedule = new Map(), results = new Map(), resultDuplicates = new Set(), before = new Set();
  const diagnostics = { snapshotCounts:{}, excludedReasons:{}, duplicatePredictionKeys:0, duplicateResultKeys:0, duplicateScheduleKeys:0, invalidPredictionKeys:0, invalidPredictionPositions:[], invalidResultKeys:0, invalidScheduleKeys:0,invalidBeforeKeys:[],invalidBoatRows:0,duplicateBoatRows:0, canonicalCount:0, canonicalEligibleCount:0, legacyLedgerBasisCount:0,csvAnalysisEligibleCount:0,missingFields:{}, ignoredCollections:{},ticketSources:'saved practical/practicalSelection/main/cover/flow/manshu/ticketRanks/candidate24/ticketSheets/reference expandedTickets; aliases retained separately',unexpandedSources:'formation strings/flowFormations and evaluatedScenarioCandidates are not expanded or reclassified'};
  const addMissing = field => { diagnostics.missingFields[field] = (diagnostics.missingFields[field] || 0) + 1; };
  let outputRows=0;
  const addRow=(name,row)=>{ if (++outputRows>limits.rows) throw new Error('output row count limit'); tables[name].push(row); };
  const keyFor = row => { const key=input.raceKey(row,date); return key.startsWith(date + '-') ? key : ''; };
  if (!files.results.absent && !Array.isArray(files.results.parsed?.races)) throw new Error('invalid result rows');
  if (!files.schedule.absent && !Array.isArray(files.schedule.parsed?.venues)) throw new Error('invalid schedule venues');
  if (!files.before.absent && (!files.before.parsed?.races || Array.isArray(files.before.parsed.races) || typeof files.before.parsed.races!=='object')) throw new Error('invalid before rows');
  for (const venue of files.schedule.parsed?.venues || []) for (const race of venue.races || []) {
    const key=keyFor({date,jcd:venue.jcd,raceNo:race.raceNo});
    if (!key) { diagnostics.invalidScheduleKeys++; continue; }
    if (schedule.has(key)) diagnostics.duplicateScheduleKeys++;
    schedule.set(key,race);
  }
  for (const row of files.results.parsed?.races || []) {
    const key=keyFor(row); if (!key) { diagnostics.invalidResultKeys++; continue; }
    if (results.has(key)) { resultDuplicates.add(key); diagnostics.duplicateResultKeys++; }
    results.set(key,row);
  }
  for (const key of Object.keys(files.before.parsed?.races || {})) {
    const match=key.match(/^(\d{2})-([1-9]|1[0-2])$/),normalized=match?keyFor({date,jcd:match[1],raceNo:Number(match[2])}):'';
    if(normalized)before.add(normalized);else diagnostics.invalidBeforeKeys.push(key);
  }
  const collections=['predictions','verificationPredictions','shadowV2Predictions'], snapshots=[], byRace=new Map(), seenKeys=new Map();
  if (collections.reduce((count,key)=>count+(Array.isArray(predictions[key])?predictions[key].length:0),0)>limits.snapshots) throw new Error('snapshot count limit');
  for (const collection of collections) {
    const rows=predictions[collection] || []; if (!Array.isArray(rows)) throw new Error(`prediction collection is not an array: ${collection}`);
    diagnostics.snapshotCounts[collection]=rows.length;
    for (let index=0;index<rows.length;index++) {
      if (snapshots.length >= limits.snapshots) throw new Error('snapshot count limit');
      const record=rows[index],key=keyFor(record);
      if (!key) { diagnostics.invalidPredictionKeys++; diagnostics.invalidPredictionPositions.push({collection,index,reason:'invalid-or-wrong-date-key'}); continue; }
      const seen=collection + ':' + key; if (seenKeys.has(seen)) diagnostics.duplicatePredictionKeys++; seenKeys.set(seen,true);
      const snapshot={record,key,collection,index,id:sha256(`${metadata.sourceSha256}\0${collection}\0${index}`)};
      snapshots.push(snapshot); if (!byRace.has(key)) byRace.set(key,[]); byRace.get(key).push(snapshot);
    }
  }
  diagnostics.ignoredCollections = Object.fromEntries([...Object.entries(predictions).filter(([key,value])=>Array.isArray(value)&&!collections.includes(key)).map(([key,value])=>[key,value.length]),...Object.entries(ignoredCollections)]);
  const canonical = new Map(input.mergePredictionSources(snapshots.filter(row=>row.collection==='predictions').map(row=>row.record),snapshots.filter(row=>row.collection==='verificationPredictions').map(row=>row.record)).map(row=>[input.raceKey(row),row]));
  diagnostics.canonicalCount=canonical.size;
  const selectedIds=new Map();
  for (const snapshot of snapshots) {
    const {record,key,collection,index,id}=snapshot, prediction=record.prediction || record, conditions=prediction.preRaceConditions || record.preRaceConditions || {}, weather=conditions.weather || {};
    const reason=input.preDeadlineReason(record), isCanonical=collection !== 'shadowV2Predictions' && canonical.get(key) === record;
    // mergePredictionSources uses the last row within each collection. Match the
    // original object identity, retaining other snapshots without double counting.
    if (isCanonical) { selectedIds.set(key,id); if (!reason) diagnostics.canonicalEligibleCount++; }
    if (reason) diagnostics.excludedReasons[reason]=(diagnostics.excludedReasons[reason] || 0)+1;
    const result=resultView(results.get(key),resultDuplicates.has(key),text(record.deadlineAt || record.deadline)), ticketCount=practicalTickets(prediction).length;
    const rawResult=results.get(key),legacyLedgerBasis=isCanonical&&!reason&&rawResult?.resultAvailable===true&&input.isOfficialResultSource(rawResult)&&Boolean(input.actualTicket(rawResult))&&ticketCount>0&&ticketCount<=10;
    const csvEligible=legacyLedgerBasis&&result.status==='finished';
    if(legacyLedgerBasis)diagnostics.legacyLedgerBasisCount++;if(csvEligible)diagnostics.csvAnalysisEligibleCount++;
    const [,jcd,raceNo]=key.split('-');
    addRow('races',{snapshot_id:id,race_key:key,date,jcd,race_no:Number(raceNo),source_collection:collection,source_position:index,canonical:isCanonical,pre_deadline_eligible:!reason,exclusion_reason:reason,generation_key:generationOf(record),selected_at:text(record.selectedAt || record.capturedAt),source_fetched_at:text(conditions.sourceFetchedAt),deadline_at:text(record.deadlineAt || record.deadline),official_source:text(conditions.source || conditions.dataSource),result_status:text(rawResult?.status)||'missing',result_validation_status:result.status,result_reason:result.reason,official_trifecta:result.ticket,payout_yen_per_100:result.payout,result_checked_at:result.checkedAt,result_url:result.url,legacy_ledger_basis_eligible:legacyLedgerBasis,csv_analysis_eligible:csvEligible,ledger_ticket_count:ticketCount,accounting_kind:'model-input-not-actual-purchase',source_ref:sourceRef,prediction_source_sha256:metadata.sourceSha256});
    const sources=[['practicalTickets',prediction.practicalTickets],['practicalSelection.tickets',prediction.practicalSelection?.tickets],['mainSheet.tickets',prediction.mainSheet?.tickets],['mainSheet.coverTickets',prediction.mainSheet?.coverTickets],['mainSheet.flowTickets',prediction.mainSheet?.flowTickets],['manshuSheet.tickets',prediction.manshuSheet?.tickets],['ticketRanks',prediction.ticketRanks],['candidate24Tickets',prediction.candidate24Tickets],...['main','cover','flow','hole'].map(key=>['ticketSheets.'+key,prediction.ticketSheets?.[key]])];
    for(const [field,ledger] of [['manshuForecastLedger',prediction.manshuForecastLedger],['manshuSheet.forecastLedger',prediction.manshuSheet?.forecastLedger],['aiCore.manshuForecastLedger',prediction.aiCore?.manshuForecastLedger]]) if(Array.isArray(ledger?.forecasts)) for(let forecastIndex=0;forecastIndex<ledger.forecasts.length;forecastIndex++) sources.push([`${field}.forecasts[${forecastIndex}].formation.expandedTickets`,ledger.forecasts[forecastIndex]?.formation?.expandedTickets]);
    for (const [field,rows] of sources) if (Array.isArray(rows)) for (let position=0;position<rows.length;position++) {
      const row=rows[position], raw=rawTicket(row), normalized=input.normalizeTicket(raw);
      addRow('tickets',{snapshot_id:id,race_key:key,source_field:(record.prediction?'prediction.':'')+field,original_position:position,original_category:text(row?.category),original_role:text(row?.role),original_ticket:raw,original_ticket_sha256:sha256(raw),csv_text_escaped:needsEscape(raw),normalized_ticket:normalized,ticket_valid:Boolean(normalized),odds:finite(row?.odds),odds_source:text(row?.oddsSource || row?.source),odds_fetched_at:text(row?.oddsFetchedAt),accounting_kind:'model-input-not-actual-purchase'});
    }
    const boats=Array.isArray(conditions.boats)?conditions.boats:Array.isArray(conditions.entries)?conditions.entries:[];
    if (!boats.length) addMissing('snapshot_boats');
    const boatCounts=new Map();
    for(const boat of boats){const number=finite(boat?.boatNo ?? boat?.boat);if(Number.isInteger(number)&&number>=1&&number<=6)boatCounts.set(number,(boatCounts.get(number)||0)+1);}
    for (let boatIndex=0;boatIndex<boats.length;boatIndex++) {
      const storedBoat=boats[boatIndex],boat=storedBoat&&typeof storedBoat==='object'&&!Array.isArray(storedBoat)?storedBoat:{},rawBoatNo=boat.boatNo ?? boat.boat,boatNo=finite(rawBoatNo),missing=[];
      if(!Number.isInteger(boatNo)||boatNo<1||boatNo>6){missing.push('boat-identity-missing-or-invalid');diagnostics.invalidBoatRows++;}
      if((boatCounts.get(boatNo)||0)>1){missing.push('duplicate-boat-identity');diagnostics.duplicateBoatRows++;}
      if(boat!==storedBoat)missing.push('invalid-boat-row');
      for (const [field,value] of [['avg_st',boat.avgST],['exhibition_st',boat.exhibitionST],['exhibition_time',boat.exhibitionTime]]) if (finite(value)===null) { missing.push(field);addMissing(field); }
      addRow('boats',{snapshot_id:id,race_key:key,source_position:boatIndex,boat_no:boatNo,boat_no_raw:rawBoatNo==null?'':typeof rawBoatNo==='string'||typeof rawBoatNo==='number'||typeof rawBoatNo==='boolean'?String(rawBoatNo):'unsupported-type',source_kind:'saved-preRaceConditions',course:finite(boat.course),course_official:typeof boat.courseOfficial==='boolean'?boat.courseOfficial:null,avg_st:finite(boat.avgST),current_st:finite(boat.currentST),exhibition_st:finite(boat.exhibitionST),exhibition_st_raw:text(boat.exhibitionST),exhibition_marker:text(boat.exhibitionStartMarker || boat.marker),exhibition_time:finite(boat.exhibitionTime),wind_speed:finite(weather.windSpeed),wave_height:finite(weather.waveHeight),water_temperature:finite(weather.waterTemperature),tide_status:text(weather.tideStatus),source_fetched_at:text(conditions.sourceFetchedAt),missing_reason:missing.join(';')});
    }
  }
  const allKeys=new Set([...schedule.keys(),...byRace.keys(),...results.keys(),...before]);
  for (const key of [...allKeys].sort()) {
    const rows=byRace.get(key) || [], canonicalRecord=canonical.get(key),close=schedule.get(key)?.deadline;
    const scheduleDeadline=/^\d{1,2}:\d{2}$/.test(close||'')?`${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}T${close.padStart(5,'0')}:00+09:00`:'';
    const result=resultView(results.get(key),resultDuplicates.has(key),canonicalRecord?.deadlineAt || canonicalRecord?.deadline || scheduleDeadline);
    const reasons=[]; if (!rows.length) reasons.push('prediction-not-saved'); if (!before.has(key)) reasons.push('before-not-saved'); if (!results.has(key)) reasons.push('result-not-saved');
    const [,jcd,raceNo]=key.split('-');
    addRow('coverage',{date,jcd,race_no:Number(raceNo),race_key:key,schedule_status:files.schedule.absent?'unknown_schedule':schedule.has(key)?'in_saved_schedule':'not_in_saved_schedule',schedule_source:text(files.schedule.parsed?.source),schedule_generated_at:text(files.schedule.parsed?.generatedAt),snapshot_count:rows.length,eligible_snapshot_count:rows.filter(x=>!input.preDeadlineReason(x.record)).length,canonical_snapshot_id:selectedIds.get(key)||'',canonical_exclusion:canonicalRecord?input.preDeadlineReason(canonicalRecord):'canonical-prediction-not-saved',before_saved:before.has(key),result_status:text(results.get(key)?.status)||'missing',result_validation_status:result.status,result_reason:result.reason,missing_reason:reasons.join(';')});
  }
  const rowCount=Object.values(tables).reduce((n,rows)=>n+rows.length,0);
  if (rowCount>limits.rows) throw new Error('output row count limit');
  return { tables, diagnostics };
}
function codeProvenance(repositoryRoot) {
  const bytes=fs.readFileSync(__filename), fingerprint=sha256(bytes);
  const head=git(repositoryRoot,['rev-parse','HEAD']).trim();
  const dependencies=['scripts/export-excel-csv.cjs','scripts/excel-csv-stream-source.cjs','scripts/daily-prediction-source-archive.js','scripts/analysis-input-contract.js','scripts/build-continuous-performance-ledger.cjs','scripts/report-input-projection.cjs','scripts/final-ticket-candidate-evaluator.cjs','js/prediction-calibration.js'];
  const dependencyFiles=dependencies.map(file=>{const buffer=fs.readFileSync(path.join(__dirname,'..',file)),expected=sourceEntry(repositoryRoot,head,file);return{path:file,sha256:sha256(buffer),git_blob:gitBlob(buffer),matches_head:expected===gitBlob(buffer)};});
  const committed=dependencyFiles.every(row=>row.matches_head);
  return {sha:committed?head:'',status:committed?'committed-exporter-and-dependencies':'working-tree-code-or-dependency',fingerprint,dependencyFiles};
}
function exportBatch(options) {
  const {repositoryRoot,inputRoot,sourceRef,date,output}=options, limits=normalizeLimits(options.limits);
  validDate(date);
  const repository=fs.realpathSync(repositoryRoot), source=fs.realpathSync(inputRoot), requested=path.resolve(output);
  const outputParent=fs.realpathSync(path.dirname(requested)),outputPath=path.join(outputParent,path.basename(requested));
  const exists=value=>{try{fs.lstatSync(value);return true;}catch(error){if(error.code==='ENOENT')return false;throw error;}};
  if (inside(repository,outputParent) || inside(fs.realpathSync(path.join(__dirname,'..')),outputParent) || inside(source,outputParent) || exists(outputPath)) throw new Error('output must be a new directory outside repository and inputs');
  const exportedAt=options.exportedAt || new Date().toISOString();
  if (!validTimestamp(exportedAt)) throw new Error('invalid exported-at');
  const loaded=readSources({repositoryRoot:repository,inputRoot:source,sourceRef,date,limits,auditRecords:options.auditRecords===true});
  const {tables,diagnostics}=createTables({sourceRef,date,...loaded,limits});
  const code=codeProvenance(repository), populationId=sha256(`${sourceRef}\0${date}\0${loaded.metadata.sourceSha256}`);
  const csvFiles={}, manifestRows=[], common={contract_version:VERSION,source_repo:SOURCE_REPOSITORY,source_ref:sourceRef,target_date:date,exported_at_utc:exportedAt,exporter_code_sha:code.sha,exporter_code_status:code.status,exporter_sha256:code.fingerprint,population_id:populationId};
  for (const [name,rows] of Object.entries(tables)) {
    const remaining=limits.outputBytes-Object.values(csvFiles).reduce((n,b)=>n+b.length,0);
    const bytes=Buffer.from(csv(TABLES[name],rows,remaining));csvFiles[name+'.csv']=bytes;
    manifestRows.push({...common,row_kind:'output',item_path:name+'.csv',sha256:sha256(bytes),bytes:bytes.length,row_count:rows.length});
  }
  for (const [kind,file] of Object.entries(loaded.files)) manifestRows.push({...common,row_kind:'input',item_path:file.path,git_blob:file.blob,sha256:file.sha256 || '',bytes:file.bytes ?? null,generated_at:text(file.parsed?.generatedAt || file.parsed?.collectedAt || (kind==='metadata'?loaded.metadata.generatedAt:'')),details_json:JSON.stringify(file.absent?{source_absent_at_fixed_ref:true}:kind==='archive'?{sourceSha256:loaded.metadata.sourceSha256,sourceBytes:loaded.metadata.sourceBytes,sourceUpdatedAt:loaded.metadata.sourceUpdatedAt}:{})});
  for(const file of code.dependencyFiles)manifestRows.push({...common,row_kind:'code',item_path:file.path,git_blob:file.git_blob,sha256:file.sha256,details_json:JSON.stringify({matches_code_head:file.matches_head})});
  manifestRows.push({...common,row_kind:'audit',item_path:'stream-resource',details_json:JSON.stringify(loaded.streamResource)});
  manifestRows.push({...common,row_kind:'audit',item_path:'diagnostics',details_json:JSON.stringify(diagnostics)});
  csvFiles['manifest.csv']=Buffer.from(csv(TABLES.manifest,manifestRows,limits.outputBytes-Object.values(csvFiles).reduce((n,b)=>n+b.length,0)));
  const bytes=Object.values(csvFiles).reduce((n,b)=>n+b.length,0);
  if (bytes>limits.outputBytes) throw new Error('output byte limit');
  let stage;
  try {
    stage=fs.mkdtempSync(path.join(outputParent,'.excel-csv-'));
    fs.chmodSync(stage,0o700);
    for (const [name,buffer] of Object.entries(csvFiles)) fs.writeFileSync(path.join(stage,name),buffer,{flag:'wx',mode:0o600});
    if (exists(outputPath)) throw new Error('output appeared while exporting');
    fs.renameSync(stage,outputPath);stage=null;
  } finally { if (stage) fs.rmSync(stage,{recursive:true,force:true}); }
  return {version:VERSION,date,sourceRef,output:outputPath,populationId,exportedAt,exporterCodeSha:code.sha,exporterCodeStatus:code.status,exporterSha256:code.fingerprint,rows:Object.fromEntries(Object.entries(tables).map(([k,v])=>[k,v.length])),diagnostics,streamResource:loaded.streamResource,totalBytes:bytes,files:Object.fromEntries(Object.entries(csvFiles).map(([name,b])=>[name,{sha256:sha256(b),bytes:b.length}])),manifestSelfHash:'returned here; intentionally not embedded in manifest.csv'};
}
function main(argv=process.argv.slice(2)) {
  const options={}, names={'--repository-root':'repositoryRoot','--input-root':'inputRoot','--source-ref':'sourceRef','--date':'date','--output':'output','--exported-at':'exportedAt','--audit-records':'auditRecords'};
  for (let index=0;index<argv.length;index++) { const key=names[argv[index]]; if (!key || options[key]!==undefined || !argv[index+1] || argv[index+1].startsWith('--')) throw new Error('invalid or duplicate argument'); options[key]=argv[++index]; if(key==='auditRecords'){if(options[key]!=='true')throw new Error('audit-records must be true');options[key]=true;} }
  for (const key of ['repositoryRoot','inputRoot','sourceRef','date','output']) if (!options[key]) throw new Error(`required argument: ${key}`);
  process.stdout.write(JSON.stringify(exportBatch(options))+'\n');
}
if (require.main===module) { try { main(); } catch(error) { console.error('EXCEL_CSV_EXPORT_FAILED: '+error.message);process.exitCode=1; } }
module.exports={SOURCE_REPOSITORY,VERSION,LIMITS,normalizeLimits,TABLES,validDate,csvCell,csv,readSources,resultView,createTables,exportBatch,main,sha256,gitBlob};
