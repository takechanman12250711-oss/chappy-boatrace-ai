"use strict";

const fs = require("node:fs");
const path = require("node:path");

// Phase3 alone needs this projection. Keep the shared default/theory loaders
// unchanged and reuse their exported key, deduplication, deadline, result and
// normalization rules. The diagnostic shape/order is locked by synthetic tests.
module.exports = function createPhase3Collector({
  inputContract,
  theoryPerformance,
  phase3,
  readPredictionDocument
}) {
  function collectCohort(options = {}) {
    const root = options.root || path.resolve(__dirname, "..");
    const predictionsDir = options.predictionsDir ||
      path.join(root, "data", "predictions");
    const resultsDir = options.resultsDir ||
      path.join(root, "data", "results");
    const primaryRows = [];
    const verificationRows = [];
    const project = rows => Array.isArray(rows)
      ? rows.map(phase3.compactPredictionRecord)
        .filter(record => record && typeof record === "object")
      : [];

    if (fs.existsSync(predictionsDir)) {
      const files = fs.readdirSync(predictionsDir)
        .filter(name => /^\d{8}\.json$/.test(name))
        .sort();
      for (const name of files) {
        let data;
        try {
          data = readPredictionDocument(path.join(predictionsDir, name));
        } catch (error) {
          // Match the native loader's race with a file removed after listing.
          if (error?.code === "ENOENT") data = {};
          else throw error;
        }
        primaryRows.push(...project(data?.predictions));
        verificationRows.push(...project(data?.verificationPredictions));
      }
    }

    const canonical = inputContract.mergePredictionSources(
      primaryRows,
      verificationRows
    );
    const excludedReasons = {};
    const eligible = [];
    for (const record of canonical) {
      const reason = inputContract.preDeadlineReason(record);
      if (reason) {
        excludedReasons[reason] = (excludedReasons[reason] || 0) + 1;
        continue;
      }
      eligible.push(record);
    }

    const wanted = new Set(eligible
      .map(record => inputContract.raceKey(record))
      .filter(Boolean));
    const results = inputContract.collectOfficialResults(resultsDir, wanted);
    const records = [];
    for (const record of eligible) {
      const key = inputContract.raceKey(record);
      const officialResult = results.get(key);
      if (officialResult) {
        records.push({
          ...record,
          __analysisRaceKey: key,
          __officialResult: officialResult
        });
      }
    }

    return {
      records,
      diagnostics: {
        canonicalPredictionCount: canonical.length,
        preDeadlinePredictionCount: eligible.length,
        excludedPredictionCount: Object.values(excludedReasons)
          .reduce((sum, count) => sum + count, 0),
        excludedReasons,
        officialResultCount: results.size,
        settledJoinCount: records.length,
        deduplication: "predictions-preferred-over-verificationPredictions",
        sourceFiles: "data/predictions/YYYYMMDD.json + data/results/YYYYMMDD.json"
      }
    };
  }

  function collectTheory(options = {}) {
    const collected = collectCohort(options);
    return {
      records: collected.records
        .map(theoryPerformance.normalizeCohortRecord)
        .filter(Boolean),
      diagnostics: collected.diagnostics
    };
  }

  return { collectCohort, collectTheory };
};
