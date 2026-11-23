"use strict";
const assert=require("node:assert/strict");const audit=require("../js/phase6-data-audit");const builder=require("./build-phase6-data-audit");
const base={raceKey:"20260806-20-01",result:{settled:true,practicalHit:false,missCauseAnalysis:{candidates:[],automaticApplication:false,usableForPrediction:false,uiVisible:false}},theoryEvaluationSnapshot:{evaluations:Array.from({length:12},(_,i)=>({theoryKey:String(i)})),automaticApplication:false,usableForPrediction:false,uiVisible:false}};
const healthy=audit.build([base],{improvement:{proposals:[]},adoption:{humanApprovalRequired:true,automaticApplication:false,usableForPrediction:false,theories:[]},pipeline:{status:"blocked",automaticApplication:false}});
assert.equal(healthy.status,"healthy");assert.equal(healthy.theoryEvaluationCoverage,100);assert.equal(healthy.missCauseCoverage,100);
const merged=builder.mergePredictionSources({predictions:[base],verificationPredictions:[structuredClone(base),{...structuredClone(base),raceKey:"20260806-20-02"}]});
assert.equal(merged.length,2,"通常予想と検証予想の同一レースは通常予想を優先する");
assert.equal(merged.filter(row=>row.raceKey==="20260806-20-01").length,1);
const bad=structuredClone(base);bad.result.practicalHit=true;bad.result.missCauseAnalysis.candidates=[{code:"x"}];
const report=audit.build([base,structuredClone(base),bad],{improvement:{proposals:[{}]},adoption:{humanApprovalRequired:false,automaticApplication:true,usableForPrediction:true,theories:[{approved:true}]},pipeline:{status:"ready",automaticApplication:true}});
assert.equal(report.status,"attention-required");
["duplicate-race","hit-classified-as-miss","proposal-before-100-races","unsafe-adoption-flags","unapproved-theory-enabled","unsafe-pipeline-flags"].forEach(code=>assert(report.issueCounts[code]>0,code));
assert.equal(report.automaticApplication,false);assert.equal(report.usableForPrediction,false);assert.equal(report.uiVisible,false);

// Only synthetic one-day inputs are read here; no saved race corpus is rebuilt.
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const input = require("./analysis-input-contract");
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-phase6-unjoined-"));
try {
  const predictionsDir = path.join(temporaryRoot, "predictions"), resultsDir = path.join(temporaryRoot, "results");
  fs.mkdirSync(predictionsDir); fs.mkdirSync(resultsDir);
  const date = "20261122";
  const prediction = raceNo => ({
    raceKey: `${date}-01-${raceNo}`, date, jcd: "01", raceNo,
    selectedAt: "2026-11-22T00:00:00Z", deadlineAt: "2026-11-22T01:00:00Z",
    prediction: { preRaceConditions: { sourceTiming: "pre_deadline", officialResultUsed: false } }
  });
  const result = raceNo => ({ date, jcd: "01", raceNo, source: "boatrace-official", resultAvailable: true, status: "finished", trifecta: { combination: "1-2-3" } });
  const write = (file, data) => fs.writeFileSync(file, JSON.stringify(data));
  const predictionsFile = path.join(predictionsDir, `${date}.json`), resultsFile = path.join(resultsDir, `${date}.json`);
  const collect = () => input.buildDefaultCohort({ predictionsDir, resultsDir });
  const assertUnjoined = (cohort, reasons, statuses = {}) => {
    assert.deepEqual(cohort.diagnostics.unjoinedPredictionReasonCounts, reasons);
    assert.deepEqual(cohort.diagnostics.unjoinedResultStatusCounts, statuses);
    assert.equal(cohort.diagnostics.unjoinedPredictionCount, Object.values(reasons).reduce((sum, count) => sum + count, 0));
    assert.equal(cohort.diagnostics.preDeadlinePredictionCount, cohort.records.length + cohort.diagnostics.unjoinedPredictionCount);
  };
  write(predictionsFile, { predictions: [prediction(1)] });
  assertUnjoined(collect(), { "result-file-not-saved": 1 });
  write(resultsFile, { date, races: [] });
  assertUnjoined(collect(), { "result-key-not-saved": 1 });
  for (const [row, reason] of [
    [{ ...result(1), resultAvailable: false, status: "not_finished" }, "result-unavailable:not_finished"],
    [{ ...result(1), resultAvailable: false, status: "fetch_error" }, "result-unavailable:fetch_error"],
    [{ ...result(1), resultAvailable: false, status: undefined }, "result-unavailable:unknown"],
    [{ ...result(1), resultAvailable: false, status: null }, "result-unavailable:unknown"],
    [{ ...result(1), resultAvailable: false, status: {} }, "result-unavailable:unknown"],
    [{ ...result(1), source: "fixture-unofficial" }, "unsupported-result-source"],
    [{ ...result(1), trifecta: { combination: "1-1-2" } }, "invalid-result-ticket"]
  ]) {
    write(resultsFile, { date, races: [row, structuredClone(row), result(12)] });
    assertUnjoined(collect(), { [reason]: 1 }, reason.startsWith("result-unavailable:") ? { [reason.slice("result-unavailable:".length)]: 1 } : {});
  }
  const valid = result(1), unavailable = { ...valid, resultAvailable: false, status: "pending" }, invalid = { ...valid, trifecta: null };
  for (const races of [[valid, unavailable, invalid], [unavailable, invalid, valid]]) {
    write(resultsFile, { date, races });
    const joined = collect();
    assertUnjoined(joined, {});
    assert.equal(joined.diagnostics.officialResultCount, 1);
    assert.deepEqual(joined.records, [{ ...prediction(1), __analysisRaceKey: `${date}-01-1`, __officialResult: valid }]);
    assert.deepEqual([...input.collectOfficialResults(resultsDir, new Set([`${date}-01-1`]))], [[`${date}-01-1`, valid]]);
  }
  write(resultsFile, { date, races: [unavailable, structuredClone(unavailable), { ...invalid, source: "fixture-unofficial" }] });
  assertUnjoined(collect(), { "multiple-unjoinable-result-states": 1 }, { pending: 1 });
  write(resultsFile, { date, races: [unavailable, structuredClone(unavailable), { ...unavailable, status: "fetch_error" }] });
  assertUnjoined(collect(), { "multiple-unjoinable-result-states": 1 }, { pending: 1, fetch_error: 1 });
  const excluded = { ...prediction(2), selectedAt: "2026-11-22T02:00:00Z" };
  write(predictionsFile, { predictions: [prediction(1), prediction(3), excluded], verificationPredictions: [prediction(1)] });
  write(resultsFile, { date, races: [valid, result(12)] });
  const cohort = collect();
  assertUnjoined(cohort, { "result-key-not-saved": 1 });
  assert.equal(cohort.diagnostics.canonicalPredictionCount, 3);
  assert.equal(cohort.diagnostics.excludedPredictionCount, 1);
  assert.equal(cohort.diagnostics.preDeadlinePredictionCount, 2);
  assert.equal(cohort.diagnostics.officialResultCount, 1);
  assert.deepEqual(cohort.records.map(row => row.__analysisRaceKey), [`${date}-01-1`]);
} finally {
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}
console.log("Phase6 data audit: 合格");
