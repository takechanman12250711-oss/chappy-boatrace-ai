"use strict";

const fs = require("node:fs");
const path = require("node:path");

const DATE_FILE = /^\d{8}\.json$/;
const ISO_TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const INPUT_KINDS = {
  predictions: "primary-prediction",
  verificationPredictions: "verification-prediction",
  results: "official-result",
  races: "official-result"
};
const OFFICIAL_SOURCE = /^(?:boatrace[-_ ]?official|BOAT\s*RACE公式)$/i;
const WINNING_METHODS = new Set(["逃げ", "差し", "まくり", "まくり差し", "抜き", "恵まれ"]);

function loadJson(filePath, fallback = null) {
  try { return JSON.parse(fs.readFileSync(filePath, "utf8")); }
  catch (error) { if (error?.code === "ENOENT") return fallback; throw error; }
}
function normalizeDate(value) { const date=String(value||"").replace(/\D/g,"").slice(0,8); return /^\d{8}$/.test(date)?date:""; }
function normalizeJcd(value) { const raw=String(value??"").replace(/\D/g,""); if(!raw)return""; const jcd=raw.padStart(2,"0").slice(-2); const number=Number(jcd); return number>=1&&number<=24?jcd:""; }
function normalizeRaceNo(value) { const raceNo=Number(value); return Number.isInteger(raceNo)&&raceNo>=1&&raceNo<=12?raceNo:0; }
function parseSchemaVersion(value) { if(value===undefined||value===null||String(value).trim()==="")return 0; const parsed=Number(value); return Number.isInteger(parsed)&&parsed>=1?parsed:NaN; }
function raceKey(record,fallbackDate="") { const direct=String(record?.raceKey||"").trim(); const directMatch=direct.match(/^(\d{8})-(\d{2})-([1-9]|1[0-2])$/); const validDirect=Boolean(directMatch&&normalizeDate(directMatch[1])===directMatch[1]&&normalizeJcd(directMatch[2])===directMatch[2]); const race=record?.race||{}; const date=normalizeDate(record?.date||record?.raceDate||record?.targetDate||race?.date||fallbackDate); const jcd=normalizeJcd(record?.jcd||record?.placeCode||race?.jcd||race?.placeCode); const raceNo=normalizeRaceNo(record?.raceNo||record?.rno||race?.raceNo||race?.rno); const derived=date&&jcd&&raceNo?`${date}-${jcd}-${raceNo}`:""; if(validDirect)return derived&&derived!==direct?"":direct; return derived; }
function mergePredictionSources(primaryRows=[],verificationRows=[]) { const byKey=new Map(); for(const record of verificationRows){const key=raceKey(record);if(key)byKey.set(key,record);} for(const record of primaryRows){const key=raceKey(record);if(key)byKey.set(key,record);} return [...byKey.entries()].sort(([l],[r])=>l.localeCompare(r)).map(([,record])=>record); }
function projectPredictionRows(rows, projector) { if(!Array.isArray(rows))return[]; if(typeof projector!=="function")return rows; return rows.map(record=>projector(record)).filter(record=>record&&typeof record==="object"); }
function collectCanonicalPredictions(predictionsDir,options={}) { if(!fs.existsSync(predictionsDir))return[]; const primaryRows=[],verificationRows=[]; const projector=options.compactPredictionRecord; for(const name of fs.readdirSync(predictionsDir).filter(name=>DATE_FILE.test(name)).sort()){const data=loadJson(path.join(predictionsDir,name),{});primaryRows.push(...projectPredictionRows(data?.predictions,projector));verificationRows.push(...projectPredictionRows(data?.verificationPredictions,projector));} return mergePredictionSources(primaryRows,verificationRows); }
function parseTimestamp(value){const raw=typeof value==="string"?value.trim():"";const match=raw.match(ISO_TIMESTAMP);if(!match)return NaN;const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]),hour=Number(match[4]),minute=Number(match[5]),second=Number(match[6]),timezone=match[7];const leapYear=year%4===0&&(year%100!==0||year%400===0);const daysInMonth=[31,leapYear?29:28,31,30,31,30,31,31,30,31,30,31];const timezoneParts=timezone==="Z"?[0,0]:timezone.slice(1).split(":").map(Number);if(month<1||month>12||day<1||day>daysInMonth[month-1]||hour>23||minute>59||second>59||timezoneParts[0]>23||timezoneParts[1]>59)return NaN;const timestamp=Date.parse(raw);return Number.isFinite(timestamp)?timestamp:NaN;}
function captureTime(record){return parseTimestamp(record?.selectedAt||record?.capturedAt||record?.createdAt||"");}
function deadlineTime(record){return parseTimestamp(record?.deadlineAt||record?.deadline||"");}
function preDeadlineReason(record){const prediction=record?.prediction||record||{};const conditions=prediction?.preRaceConditions||record?.preRaceConditions||{};if(conditions?.sourceTiming!=="pre_deadline")return"source-timing-not-pre-deadline";if(conditions?.officialResultUsed!==false)return"official-result-flag-not-false";if(record?.officialResultUsedForPrediction===true||prediction?.officialResultUsedForPrediction===true||record?.officialResultUsedForEvaluation===true||prediction?.officialResultUsedForEvaluation===true)return"official-result-used";if(record?.isRetrospective===true||prediction?.isRetrospective===true||/retrospective/i.test(String(record?.verificationMode||""))||/retrospective/i.test(String(prediction?.predictionMode||"")))return"retrospective-record";const capturedAt=captureTime(record),deadlineAt=deadlineTime(record);if(!Number.isFinite(capturedAt)||!Number.isFinite(deadlineAt))return"timestamp-missing";const source=String(conditions?.source||conditions?.dataSource||"").trim();const sourceFetchedAtRaw=String(conditions?.sourceFetchedAt||"").trim();const schemaVersion=parseSchemaVersion(conditions?.schemaVersion);if(!Number.isFinite(schemaVersion))return"schema-version-invalid";const requiresSourceFetchedAt=schemaVersion>=4;if(schemaVersion>=4&&!source)return"source-label-missing";if(schemaVersion>=4&&!OFFICIAL_SOURCE.test(source))return"unsupported-source";if(sourceFetchedAtRaw||requiresSourceFetchedAt){const sourceFetchedAt=parseTimestamp(sourceFetchedAtRaw);if(!Number.isFinite(sourceFetchedAt))return"source-fetch-timestamp-missing";if(sourceFetchedAt>=deadlineAt)return"source-fetched-at-or-after-deadline";if(sourceFetchedAt>capturedAt)return"source-fetched-after-capture";}if(capturedAt>=deadlineAt)return"captured-at-or-after-deadline";return"";}
function flattenInputRecords(value,file="",inputKind=""){if(Array.isArray(value))return value.flatMap(item=>flattenInputRecords(item,file,inputKind));if(!value||typeof value!=="object")return[];const lists=["verificationPredictions","predictions","results","races","records","items","data"].filter(key=>Array.isArray(value[key]));if(lists.length)return lists.flatMap(key=>value[key].flatMap(item=>flattenInputRecords(item,file,INPUT_KINDS[key]||inputKind)));return[{...value,__file:file||value.__file||"",__analysisInputKind:inputKind}];}
function normalizeTicket(value){if(value&&typeof value==="object"&&!Array.isArray(value))return normalizeTicket(value.combination||value.ticket||value.resultTicket||value.boats);const matches=Array.isArray(value)?value.slice(0,3):(String(value||"").match(/[1-6]/g)||[]);if(!Array.isArray(value)&&matches.length!==3)return"";const boats=matches.map(Number);if(boats.length!==3||boats.some(boat=>!Number.isInteger(boat)||boat<1||boat>6)||new Set(boats).size!==3)return"";return boats.join("-");}
function orderFromFinishers(value){if(!Array.isArray(value))return[];const topThree=value.map(item=>({rank:Number(item?.rank??item?.finish??item?.order),boat:Number(item?.boat??item?.boatNo??item?.frameNo??item?.number)})).filter(item=>Number.isInteger(item.rank)&&item.rank>=1&&item.rank<=6&&Number.isInteger(item.boat)&&item.boat>=1&&item.boat<=6).sort((l,r)=>l.rank-r.rank).slice(0,3);if(topThree.length!==3||topThree.some((item,index)=>item.rank!==index+1)||new Set(topThree.map(item=>item.boat)).size!==3)return[];return topThree.map(item=>item.boat);}
function finishOrder(result){const source=result?.__officialResult||result?.officialResult||result?.raceResult||result?.result||result||{};const order=source?.order||source?.finishOrder||source?.resultOrder||result?.finishOrder;if(Array.isArray(order)&&order.length>=3){const normalized=normalizeTicket(order);return normalized?normalized.split("-").map(Number):[];}const ticket=normalizeTicket(source?.resultTicket||source?.trifecta||source?.ticket||source?.result||result?.resultTicket||result?.actualTicket||result?.winningTicket||result?.trifecta||result?.ticket||result?.result);if(ticket)return ticket.split("-").map(Number);const finishers=orderFromFinishers(source?.finishers||result?.finishers);return finishers.length===3?finishers:[];}
function actualTicket(result){const order=finishOrder(result);return order.length===3?order.join("-"):"";}
function winningMethod(result){const source=result?.__officialResult||result?.officialResult||result?.raceResult||result?.result||result||{};const raw=String(source?.winningMethod||source?.kimarite||source?.decisiveMethod||result?.winningMethod||"").trim().replace(/\s+/g,"");return WINNING_METHODS.has(raw)?raw:"";}
function isOfficialResultSource(result){const source=String(result?.resultSource||result?.source||result?.dataSource||"").trim();return OFFICIAL_SOURCE.test(source);}
function collectOfficialResults(resultsDir, targetKeys = null, observations = null) {
  const byKey = new Map();
  if (!fs.existsSync(resultsDir)) return byKey;
  const wantedKeys = targetKeys instanceof Set ? targetKeys : null;
  const wantedDates = wantedKeys ? new Set([...wantedKeys].map(key => String(key).slice(0, 8))) : null;
  for (const name of fs.readdirSync(resultsDir).filter(name => DATE_FILE.test(name) && (!wantedDates || wantedDates.has(name.slice(0, 8)))).sort()) {
    const data = loadJson(path.join(resultsDir, name), {});
    const fallbackDate = normalizeDate(data?.date || name.slice(0, 8));
    if (observations) observations.fileDates.add(name.slice(0, 8));
    for (const result of Array.isArray(data?.races) ? data.races : []) {
      const key = raceKey(result, fallbackDate);
      if (!key || (wantedKeys && !wantedKeys.has(key))) continue;
      const reason = result?.resultAvailable !== true
        ? `result-unavailable:${typeof result?.status === "string" && result.status.trim() ? result.status : "unknown"}`
        : !isOfficialResultSource(result) ? "unsupported-result-source"
        : !actualTicket(result) ? "invalid-result-ticket" : "";
      if (reason) {
        if (observations) {
          if (!observations.reasons.has(key)) observations.reasons.set(key, new Set());
          observations.reasons.get(key).add(reason);
        }
        continue;
      }
      byKey.set(key, result);
    }
  }
  return byKey;
}
function buildDefaultCohort(options = {}) {
  const root = options.root || path.resolve(__dirname, "..");
  const predictionsDir = options.predictionsDir || path.join(root, "data", "predictions");
  const resultsDir = options.resultsDir || path.join(root, "data", "results");
  const predictions = collectCanonicalPredictions(predictionsDir, { compactPredictionRecord: options.compactPredictionRecord });
  const excludedReasons = {}, eligiblePredictions = [];
  for (const record of predictions) {
    const reason = preDeadlineReason(record);
    if (reason) { excludedReasons[reason] = (excludedReasons[reason] || 0) + 1; continue; }
    eligiblePredictions.push(record);
  }
  const targetKeys = new Set(eligiblePredictions.map(record => raceKey(record)).filter(Boolean));
  const observations = { fileDates: new Set(), reasons: new Map() };
  const officialResults = collectOfficialResults(resultsDir, targetKeys, observations);
  const records = [], unjoinedPredictionReasonCounts = {}, unjoinedResultStatusCounts = new Map();
  for (const record of eligiblePredictions) {
    const key = raceKey(record), officialResult = officialResults.get(key);
    if (!officialResult) {
      const reasons = observations.reasons.get(key);
      // Count each unmatched eligible race once; rejected duplicate rows cannot
      // erase a valid join or turn conflicting saved states into a guessed cause.
      const reason = reasons?.size > 1 ? "multiple-unjoinable-result-states"
        : reasons?.size === 1 ? [...reasons][0]
        : observations.fileDates.has(key.slice(0, 8)) ? "result-key-not-saved" : "result-file-not-saved";
      unjoinedPredictionReasonCounts[reason] = (unjoinedPredictionReasonCounts[reason] || 0) + 1;
      for (const observedReason of reasons || []) {
        if (!observedReason.startsWith("result-unavailable:")) continue;
        const status = observedReason.slice("result-unavailable:".length);
        unjoinedResultStatusCounts.set(status, (unjoinedResultStatusCounts.get(status) || 0) + 1);
      }
      continue;
    }
    records.push({ ...record, __analysisRaceKey: key, __officialResult: officialResult });
  }
  return { records, diagnostics: {
    canonicalPredictionCount: predictions.length,
    preDeadlinePredictionCount: eligiblePredictions.length,
    excludedPredictionCount: Object.values(excludedReasons).reduce((sum, count) => sum + count, 0),
    excludedReasons,
    officialResultCount: officialResults.size,
    settledJoinCount: records.length,
    unjoinedPredictionCount: eligiblePredictions.length - records.length,
    unjoinedPredictionReasonCounts,
    unjoinedResultStatusCounts: Object.fromEntries(unjoinedResultStatusCounts),
    deduplication: "predictions-preferred-over-verificationPredictions",
    sourceFiles: "data/predictions/YYYYMMDD.json + data/results/YYYYMMDD.json"
  } };
}
function buildCohortFromRecords(inputRecords=[],options={}){const predictions=new Map(),resultCandidates=new Map(),rejectedResultReasons={};const requireOfficialResultSource=options.requireOfficialResultSource!==false;function predictionPriority(record){if(record?.__analysisInputKind==="primary-prediction")return 3;if(record?.__analysisInputKind==="verification-prediction")return 2;return 1;}function addPrediction(key,record){const current=predictions.get(key),candidatePriority=predictionPriority(record),currentPriority=current?predictionPriority(current):0;if(!current||candidatePriority>currentPriority||(candidatePriority===currentPriority&&captureTime(record)>captureTime(current)))predictions.set(key,record);}function addResult(key,result,priority){if(!actualTicket(result))return;if(requireOfficialResultSource&&!isOfficialResultSource(result)){const reason="unsupported-result-source";rejectedResultReasons[reason]=(rejectedResultReasons[reason]||0)+1;return;}const current=resultCandidates.get(key);if(!current||priority>current.priority)resultCandidates.set(key,{result,priority});}for(const record of inputRecords){const key=raceKey(record);if(!key)continue;const hasPrediction=Boolean(record?.prediction?.preRaceConditions||record?.preRaceConditions);if(hasPrediction)addPrediction(key,record);if(record?.__officialResult&&!record?.__analysisInputKind&&!record?.__file)addResult(key,record.__officialResult,1);if(record?.__analysisInputKind==="official-result"&&record?.resultAvailable===true)addResult(key,record,3);}const targetKeys=new Set(predictions.keys());const officialResults=new Map([...resultCandidates].filter(([key])=>targetKeys.has(key)).map(([key,candidate])=>[key,candidate.result]));const excludedReasons={},records=[];for(const [key,record] of predictions){const reason=preDeadlineReason(record);if(reason){excludedReasons[reason]=(excludedReasons[reason]||0)+1;continue;}const officialResult=officialResults.get(key);if(!officialResult||!actualTicket(officialResult))continue;records.push({...record,__analysisRaceKey:key,__officialResult:officialResult});}const excludedPredictionCount=Object.values(excludedReasons).reduce((sum,count)=>sum+count,0);return{records,diagnostics:{canonicalPredictionCount:predictions.size,preDeadlinePredictionCount:predictions.size-excludedPredictionCount,excludedPredictionCount,excludedReasons,officialResultCount:officialResults.size,rejectedResultCount:Object.values(rejectedResultReasons).reduce((sum,count)=>sum+count,0),rejectedResultReasons,settledJoinCount:records.length,deduplication:"predictions-preferred-over-verificationPredictions",sourceFiles:"explicit input records"}};}
function referenceTagInput(record,options={}){const prediction=record?.prediction||record||{};const conditions=prediction?.preRaceConditions||record?.preRaceConditions||{};if(options.strictFrozenInputs===true)return{entries:conditions?.boats||conditions?.entries||[],weather:conditions?.weather||{},newEngineMode:conditions?.newEngineMode??false,engineMode:conditions?.newEngineMode===true?"新エンジン":""};return{...prediction,entries:prediction?.entries||prediction?.entry||conditions?.boats||conditions?.entries||[],weather:prediction?.weather||conditions?.weather||{},newEngineMode:prediction?.newEngineMode??conditions?.newEngineMode??false};}
module.exports={actualTicket,buildCohortFromRecords,buildDefaultCohort,collectCanonicalPredictions,collectOfficialResults,flattenInputRecords,finishOrder,isOfficialResultSource,mergePredictionSources,normalizeTicket,orderFromFinishers,parseSchemaVersion,preDeadlineReason,raceKey,referenceTagInput,winningMethod,WINNING_METHODS};
