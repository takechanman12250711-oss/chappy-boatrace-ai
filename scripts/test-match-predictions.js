// scripts/test-match-predictions.js
"use strict";

const assert = require("node:assert/strict");
const {
  RESULT_VERIFICATION_VERSION,
  normalizeTicket,
  classifyMiss,
  settlePrediction,
  verificationInputFingerprint,
  buildSelectionCohorts,
  matchPredictions
} = require("./match-predictions");

const currentGeneration = {
  logicFingerprint:
    "evaluated-scenarios-v1",
  confidenceDefinitionVersion:
    "internal-score-v1",
  ticketPolicyVersion:
    "practical-5-7-10-v1"
};
const currentEvidence = {
  roleSchemaVersion: 1,
  theorySchemaVersion: 1,
  theorySetFingerprint:
    "structured-ticket-support-v1:flow+holdPickup",
  generation:
    currentGeneration
};
const currentShadowReference = {
  recordKey:
    "record-current",
  cohortKey:
    "selector-cohort-current",
  evaluatorVersion:
    "shadow-selection-v2.0.0",
  logicFingerprint:
    "selector-logic-current",
  theoryInputVersion:
    "theory-input-v1.0.0"
};

assert.equal(normalizeTicket("2→1→4"), "2-1-4");
assert.equal(classifyMiss(["2-1-4"], "2-1-4"), "的中");
assert.equal(classifyMiss(["1-2-4"], "2-1-4"), "頭外れ");
assert.equal(classifyMiss(["2-4-1"], "2-1-4"), "着順違い");
assert.equal(classifyMiss(["2-1-5"], "2-1-4"), "相手抜け");
assert.equal(classifyMiss(["2-5-6"], "2-1-4"), "完全抜け");
assert.equal(
  RESULT_VERIFICATION_VERSION,
  "result-verification-v5-scenario-key-v2"
);

const scenarioRows = [
  ["escape", "1逃げ", 45],
  ["sashi", "2差し", 30],
  ["threeAttack", "3攻め", 15],
  ["fourAttack", "4カド", 10]
].map(([key, label, relativeLikelihood]) => ({
  key,
  label,
  relativeLikelihood
}));
const scenarioVariant = {
  scenarios: scenarioRows,
  leader: scenarioRows[0],
  runnerUp: scenarioRows[1],
  ambiguity: "lean"
};
const scenarioSettlement = settlePrediction({
  prediction: {},
  scenarioLikelihoodV5: scenarioVariant,
  scenarioLikelihoodV5Ab: {
    changed: false,
    a: scenarioVariant,
    b: scenarioVariant
  }
}, {
  resultAvailable: true,
  winningMethod: "逃げ",
  trifecta: {
    combination: "1-2-3"
  }
});
assert.equal(
  scenarioSettlement.scenarioLikelihoodV5Verification.leaderHit,
  true
);
assert.equal(
  scenarioSettlement.scenarioLikelihoodV5AbVerification.a.leaderHit,
  true
);

const legacyFingerprintRecord = {
  raceKey: "20260809-10-1",
  prediction: {},
  scenarioLikelihoodV5: scenarioVariant,
  scenarioLikelihoodV5Ab: {
    changed: false,
    a: scenarioVariant,
    b: scenarioVariant
  },
  result: {
    settled: true,
    resultTicket: "1-2-3",
    payout: 1200,
    popularity: 3,
    winningMethod: "逃げ",
    finishers: [],
    starts: [],
    verificationInputFingerprint: "legacy-v1",
    scenarioLikelihoodV5Verification: {
      comparable: true,
      leaderHit: false,
      top2Hit: false
    },
    scenarioLikelihoodV5AbVerification: {
      comparable: true,
      a: { leaderHit: false, topTwoHit: false },
      b: { leaderHit: false, topTwoHit: false }
    }
  }
};
const legacyOfficialResult = {
  date: "20260809",
  races: [{
    jcd: "10",
    raceNo: 1,
    resultAvailable: true,
    winningMethod: "逃げ",
    trifecta: {
      combination: "1-2-3",
      payout: 1200,
      popularity: 3
    }
  }]
};
const fingerprintRematched = matchPredictions({
  date: "20260809",
  predictions: [legacyFingerprintRecord],
  verificationPredictions: []
}, legacyOfficialResult);
const rematchedRecord = fingerprintRematched.predictions[0];
assert.equal(
  rematchedRecord.result.scenarioLikelihoodV5Verification.leaderHit,
  true
);
assert.equal(
  rematchedRecord.result.scenarioLikelihoodV5AbVerification.a.leaderHit,
  true
);
assert.equal(
  rematchedRecord.result.verificationInputFingerprint,
  verificationInputFingerprint(rematchedRecord)
);
assert.notEqual(
  rematchedRecord.result.verificationInputFingerprint,
  "legacy-v1"
);
assert.deepEqual(
  matchPredictions(fingerprintRematched, legacyOfficialResult),
  fingerprintRematched,
  "v5照合バージョン更新後の再照合は2回目以降に保存内容を変えない"
);

const matched = matchPredictions(
  {
    date: "20260719",
    predictions: [{
      raceKey: "20260719-01-1",
      prediction: {
        raceFlow: { title: "2差し本線" },
        mainSheet: { honmei: { boatNo: 2 } },
        practicalTickets: [{ ticket: "2-1-4", category: "本線" }]
      }
    }],
    verificationPredictions: [{
      raceKey: "20260719-01-1",
      scoreBand: "70_plus",
      selection: {
        evaluator:
          "shadow-selection-v2",
        score: 74,
        threshold: 70,
        ready: true,
        status: "ready"
      },
      shadowV2Reference:
        currentShadowReference,
      prediction: {
        raceFlow: { title: "2差し本線" },
        mainSheet: { honmei: { boatNo: 2 } },
        practicalTickets: [{ ticket: "2-1-4", category: "本線" }],
        verificationEvidence: {
          ...currentEvidence
        }
      }
    }, {
      raceKey: "20260719-01-2",
      scoreBand: "under_70",
      selection: {
        evaluator:
          "shadow-selection-v2",
        score: 66,
        threshold: 70,
        ready: true,
        status: "ready"
      },
      shadowV2Reference:
        currentShadowReference,
      prediction: {
        raceFlow: { title: "1逃げ本線" },
        mainSheet: { honmei: { boatNo: 1 } },
        practicalTickets: [{ ticket: "1-2-3", category: "本線" }],
        verificationEvidence: {
          ...currentEvidence
        }
      }
    }],
    shadowV2Predictions: [{
      recordKey: "20260719-01-1:logic-a:config-a",
      raceKey: "20260719-01-1",
      capturedAt: "2026-07-19T01:00:00Z",
      calibrationEligible: true,
      evaluation: {
        totalScore: 61.2
      },
      officialResultUsedForEvaluation: false
    }]
  },
  {
    date: "20260719",
    races: [{
      jcd: "01",
      raceNo: 1,
      resultAvailable: true,
      winningMethod: "差し",
      trifecta: {
        combination: "2-1-4",
        payout: 4080,
        popularity: 14
      }
    }, {
      jcd: "01",
      raceNo: 2,
      resultAvailable: true,
      winningMethod: "逃げ",
      trifecta: {
        combination: "1-3-2",
        payout: 1250,
        popularity: 5
      }
    }]
  }
);

assert.equal(matched.resultSummary.settledCount, 1);
assert.equal(matched.resultSummary.practicalHits, 1);
assert.equal(matched.predictions[0].result.practicalHit, true);
assert.equal(matched.predictions[0].result.payout, 4080);
assert.equal(matched.predictions[0].result.scenarioMatched, true);
assert.equal(matched.predictions[0].result.hitCategory, "本線");
assert.equal(matched.predictions[0].result.priorityReview.primaryStage, "的中");
assert.equal(matched.predictions[0].result.verification.marks[0].finishLabel, "1着");
assert.equal(matched.resultSummary.scenarioMatchRate, 100);
assert.equal(matched.resultSummary.simulatedStake, 100);
assert.equal(matched.resultSummary.simulatedReturn, 4080);
assert.equal(matched.verificationPredictions.length, 2);
assert.equal(matched.verificationResultSummary.score70Plus.settledCount, 1);
assert.equal(matched.verificationResultSummary.score60To69.settledCount, 1);
assert.equal(matched.verificationResultSummary.under70.settledCount, 1);
assert.equal(matched.verificationResultSummary.under70.practicalHits, 0);
assert.equal(matched.verificationResultSummary.readyBelow60.settledCount, 0);
assert.equal(matched.verificationResultSummary.notReady.settledCount, 0);
assert.equal(matched.verificationResultSummary.legacy.settledCount, 0);
assert.equal(
  matched
    .verificationResultSummary
    .missingGeneration
    .settledCount,
  0
);
assert.equal(
  matched
    .verificationResultSummary
    .otherGeneration
    .settledCount,
  0
);
assert.deepEqual(
  matched.shadowV2Predictions,
  [{
    recordKey: "20260719-01-1:logic-a:config-a",
    raceKey: "20260719-01-1",
    capturedAt: "2026-07-19T01:00:00Z",
    calibrationEligible: true,
    evaluation: {
      totalScore: 61.2
    },
    officialResultUsedForEvaluation: false
  }],
  "V2シャドーは現行の結果照合から独立して保持する"
);
assert.deepEqual(
  matchPredictions(
    matched,
    {
      date: "20260719",
      races: [{
        jcd: "01",
        raceNo: 1,
        resultAvailable: true,
        winningMethod: "差し",
        trifecta: {
          combination: "2-1-4",
          payout: 4080,
          popularity: 14
        }
      }, {
        jcd: "01",
        raceNo: 2,
        resultAvailable: true,
        winningMethod: "逃げ",
        trifecta: {
          combination: "1-3-2",
          payout: 1250,
          popularity: 5
        }
      }]
    }
  ),
  matched,
  "同じ公式結果を再照合しても保存内容と時刻を変えない"
);

const enrichedOfficial = {
  date: "20260719",
  races: [{
    jcd: "01",
    raceNo: 1,
    resultAvailable: true,
    winningMethod: "差し",
    trifecta: {
      combination: "2-1-4",
      payout: 4080,
      popularity: 14
    },
    finishers: [{
      rank: 1,
      boatNo: 2
    }],
    starts: [{
      boatNo: 2,
      st: 0.08
    }]
  }, {
    jcd: "01",
    raceNo: 2,
    resultAvailable: true,
    winningMethod: "逃げ",
    trifecta: {
      combination: "1-3-2",
      payout: 1250,
      popularity: 5
    }
  }]
};
const enriched =
  matchPredictions(
    matched,
    enrichedOfficial
  );
assert.deepEqual(
  enriched
    .predictions[0]
    .result
    .finishers,
  [{
    rank: 1,
    boatNo: 2
  }],
  "後から補完された着順明細で再照合する"
);
assert.deepEqual(
  enriched
    .predictions[0]
    .result
    .starts,
  [{
    boatNo: 2,
    st: 0.08
  }],
  "後から補完されたST明細で理論検証を更新する"
);
assert.deepEqual(
  matchPredictions(
    enriched,
    enrichedOfficial
  ),
  enriched,
  "補完済み明細も同一なら再保存しない"
);

const cohorts =
  buildSelectionCohorts([
    {
      raceKey: "ready-65",
      selection: {
        evaluator:
          "shadow-selection-v2",
        score: 65,
        threshold: 70,
        ready: true,
        status: "ready"
      },
      shadowV2Reference:
        currentShadowReference,
      prediction: {
        verificationEvidence: {
          ...currentEvidence
        }
      }
    },
    {
      raceKey: "not-ready",
      selection: {
        evaluator:
          "shadow-selection-v2",
        score: null,
        threshold: 70,
        ready: false,
        status: "incomplete"
      },
      shadowV2Reference:
        currentShadowReference,
      prediction: {
        verificationEvidence: {
          ...currentEvidence
        }
      }
    },
    {
      raceKey: "legacy-80",
      selection: {
        score: 80,
        ready: true
      }
    }
  ]);
assert.equal(cohorts.score60To69.length, 1);
assert.equal(cohorts.score70Plus.length, 0);
assert.equal(cohorts.notReady.length, 1);
assert.equal(cohorts.legacy.length, 1);
assert.equal(
  cohorts.legacy[0].raceKey,
  "legacy-80",
  "旧評価80点をV2の70点以上へ混ぜない"
);
assert.equal(
  buildSelectionCohorts([{
    raceKey:
      "v2-without-generation",
    selection: {
      evaluator:
        "shadow-selection-v2",
      score: 75,
      threshold: 70,
      ready: true,
      status: "ready"
    }
  }]).missingGeneration.length,
  1,
  "世代不明のV2記録を70点以上へ混ぜない"
);

const splitCohorts =
  buildSelectionCohorts([
    {
      raceKey: "support-v1",
      selectedAt:
        "2026-07-29T01:00:00Z",
      selection: {
        evaluator:
          "shadow-selection-v2",
        score: 75,
        threshold: 70,
        ready: true,
        status: "ready"
      },
      shadowV2Reference:
        currentShadowReference,
      prediction: {
        verificationEvidence: {
          ...currentEvidence
        }
      }
    },
    {
      raceKey: "support-v2",
      selectedAt:
        "2026-07-29T02:00:00Z",
      selection: {
        evaluator:
          "shadow-selection-v2",
        score: 76,
        threshold: 60,
        ready: true,
        status: "ready"
      },
      shadowV2Reference: {
        ...currentShadowReference,
        cohortKey:
          "selector-cohort-next"
      },
      prediction: {
        verificationEvidence: {
          ...currentEvidence,
          theorySetFingerprint:
            "structured-ticket-support-v2"
        }
      }
    }
  ]);
assert.equal(
  splitCohorts.score70Plus.length,
  1,
  "理論帰属または評価器世代が違うV2を同じ70点以上母集団へ混ぜない"
);
assert.equal(
  splitCohorts.otherGeneration.length,
  1
);

const sameOfficial = {
  date: "20260719",
  races: [{
    jcd: "01",
    raceNo: 1,
    resultAvailable: true,
    winningMethod: "差し",
    trifecta: {
      combination: "2-1-4",
      payout: 4080,
      popularity: 14
    }
  }, {
    jcd: "01",
    raceNo: 2,
    resultAvailable: true,
    winningMethod: "逃げ",
    trifecta: {
      combination: "1-3-2",
      payout: 1250,
      popularity: 5
    }
  }]
};
const evidenceUpdated =
  JSON.parse(
    JSON.stringify(matched)
  );
evidenceUpdated
  .verificationPredictions[0]
  .prediction
  .verificationEvidence
  .theorySetFingerprint =
  "structured-ticket-support-v2";
const rematched =
  matchPredictions(
    evidenceUpdated,
    sameOfficial
  );
assert.notEqual(
  rematched
    .verificationPredictions[0]
    .result
    .verificationInputFingerprint,
  matched
    .verificationPredictions[0]
    .result
    .verificationInputFingerprint,
  "公式結果が同じでも事前理論根拠が更新されたら照合をやり直す"
);
assert.equal(
  rematched
    .verificationPredictions[0]
    .result
    .supportIdentity
    .theorySetFingerprint,
  "structured-ticket-support-v2"
);
assert.deepEqual(
  matchPredictions(
    rematched,
    sameOfficial
  ),
  rematched,
  "事前根拠と公式結果が同一なら再照合時刻を変えない"
);

const karatsuBoats = [
  [1, "濱本優一"],
  [2, "末永祐輝"],
  [3, "島田一生"],
  [4, "竹内来"],
  [5, "梶原正"],
  [6, "加藤政彦"]
].map(([boatNo, racerName]) => ({
  boatNo,
  racerName
}));
const invalidKaratsuPrediction = {
  raceKey: "20260801-23-2",
  selection: {
    evaluator:
      "shadow-selection-v2",
    score: 79.5,
    threshold: 70,
    ready: true,
    status: "ready"
  },
  shadowV2Reference:
    currentShadowReference,
  prediction: {
    preRaceConditions: {
      boats: karatsuBoats
    },
    mainSheet: {
      taikou: {
        boatNo: 1,
        name: "梶原正"
      }
    },
    practicalTickets: [{
      ticket: "2-1-3",
      category: "本線"
    }],
    verificationEvidence: {
      ...currentEvidence
    }
  }
};
const quarantined = matchPredictions(
  {
    date: "20260801",
    predictions: [
      invalidKaratsuPrediction
    ],
    verificationPredictions: [
      invalidKaratsuPrediction
    ]
  },
  {
    date: "20260801",
    races: [{
      jcd: "23",
      raceNo: 2,
      resultAvailable: true,
      trifecta: {
        combination: "2-1-3",
        payout: 1000,
        popularity: 1
      }
    }]
  }
);
assert.equal(
  quarantined.predictions[0].result,
  undefined,
  "既存の艇番不整合予想を結果で上書きせず隔離する"
);
assert.equal(
  quarantined.resultSummary
    .sourcePredictionCount,
  1
);
assert.equal(
  quarantined.resultSummary
    .predictionCount,
  0,
  "隔離予想を精度集計の分母へ入れない"
);
assert.equal(
  quarantined.resultSummary
    .quarantinedCount,
  1
);
assert.equal(
  quarantined
    .verificationResultSummary
    .all
    .quarantinedCount,
  1
);
assert.equal(
  quarantined
    .verificationResultSummary
    .score70Plus
    .predictionCount,
  0,
  "79.5点でも艇番不整合なら70点以上の精度母集団へ入れない"
);

function testMissingOfficialPayoutPreservesRows() {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { spawnSync } = require("node:child_process");
  const date = "20990110";
  const stamp = "2000-01-02T00:00:00.000Z";
  const official = (raceNo, payout) => ({
    jcd: "01", raceNo, resultAvailable: true, winningMethod: "逃げ",
    trifecta: { combination: "1-2-3", payout, popularity: 3 },
    finishers: [{ rank: 1, boatNo: 1 }], starts: []
  });
  const record = raceNo => ({
    raceKey: date + "-01-" + raceNo,
    marker: { source: "合成予想", values: [0, null, "保持"] },
    prediction: {
      raceFlow: { title: "1逃げ" },
      mainSheet: { honmei: { boatNo: 1 } },
      practicalTickets: [{ ticket: "1-2-3", category: "本線", odds: 12 }]
    }
  });
  function settledRecord() {
    const row = record(2);
    return {
      ...row,
      result: {
        ...settlePrediction(row, official(2, 1200)), settledAt: stamp,
        extension: { marker: "既精算の全field", nested: [false, null, { value: 7 }] }
      }
    };
  }
  function freeze(value) {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  const input = freeze({
    date, resultsMatchedAt: stamp,
    predictions: [record(1), settledRecord()],
    verificationPredictions: [record(1), settledRecord()]
  });
  const before = JSON.stringify(input);
  const unavailable = [
    ["null", null], ["missing", undefined], ["empty", ""], ["whitespace", " \t\r\n"],
    ["unreadable", "not-a-payout"], ["NaN", NaN], ["Infinity", Infinity], ["negative-Infinity", -Infinity]
  ];
  for (const [label, payout] of unavailable) {
    const results = freeze({ date, races: [official(1, payout), official(2, payout)] });
    const resultBefore = JSON.stringify(results);
    const output = matchPredictions(input, results);
    for (const key of ["predictions", "verificationPredictions"]) {
      for (let index = 0; index < input[key].length; index += 1) {
        assert.strictEqual(output[key][index], input[key][index], label + "/" + key + ": keep the entire row");
      }
      assert.equal(output[key][0].result, undefined, label + ": do not fabricate a zero-payout result");
      assert.equal(output[key][1].result.extension.marker, "既精算の全field");
    }
    assert.equal(output.resultsMatchedAt, stamp, label + ": skipped rows do not refresh match time");
    assert.equal(output.resultSummary.settledCount, 1);
    assert.equal(output.resultSummary.simulatedReturn, 1200);
    assert.equal(output.verificationResultSummary.all.settledCount, 1);
    assert.equal(output.verificationResultSummary.all.simulatedReturn, 1200);
    assert.equal(JSON.stringify(input), before);
    assert.equal(JSON.stringify(results), resultBefore);
  }
  const compatible = [
    [0, 0, 0], ["0", 0, 0], [1200, 1200, 1200], [" 1200 ", 1200, 1200],
    [false, 0, 0], [true, 1, 1], [-7, -7, 0], [12.5, 12.5, 12.5]
  ];
  for (const [payout, outerPayout, verifiedPayout] of compatible) {
    const output = matchPredictions(input, freeze({ date, races: [official(1, payout), official(2, payout)] }));
    for (const key of ["predictions", "verificationPredictions"]) {
      assert.equal(output[key][0].result.settled, true);
      assert.equal(output[key][0].result.payout, outerPayout);
      assert.equal(output[key][0].result.verification.payoutPer100, verifiedPayout);
      assert.equal(output[key][0].result.simulatedReturn, verifiedPayout);
      assert.deepEqual(output[key][0].prediction, input[key][0].prediction, "saved tickets and odds stay unchanged");
    }
    const again = matchPredictions(output, { date, races: [official(1, payout), official(2, payout)] });
    assert.deepEqual(again, output, "available payout follows the existing idempotent settlement path");
  }
  const mixed = matchPredictions(input, freeze({ date, races: [official(1, null), official(2, 1500)] }));
  const recovered = matchPredictions(mixed, freeze({ date, races: [official(1, 1500), official(2, 1500)] }));
  for (const key of ["predictions", "verificationPredictions"]) {
    assert.strictEqual(mixed[key][0], input[key][0], "an unavailable race does not block another race");
    assert.equal(mixed[key][1].result.payout, 1500);
    assert.equal(recovered[key][0].result.settled, true);
    assert.equal(recovered[key][0].result.payout, 1500);
    assert.strictEqual(recovered[key][1], mixed[key][1], "recovery keeps already-current settlement");
  }
  assert.equal(JSON.stringify(input), before);

  // Exercise the unchanged CLI save on a dedicated synthetic directory.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "matcher-missing-payout-"));
  try {
    const predictions = path.join(root, "data/predictions");
    const results = path.join(root, "data/results");
    fs.mkdirSync(predictions, { recursive: true });
    fs.mkdirSync(results, { recursive: true });
    const output = path.join(predictions, date + ".json");
    const resultFile = path.join(results, date + ".json");
    const otherFile = path.join(predictions, "20990111.json");
    const originalResults = Buffer.from(JSON.stringify({ date, races: [official(1, null), official(2, null)] }) + "\n");
    fs.writeFileSync(output, before + "\n");
    fs.writeFileSync(resultFile, originalResults);
    fs.writeFileSync(otherFile, "unrelated source");
    const run = spawnSync(process.execPath, [require.resolve("./match-predictions"), "--date=" + date], { cwd: root, encoding: "utf8" });
    assert.ifError(run.error);
    assert.equal(run.status, 0, run.stderr);
    const saved = JSON.parse(fs.readFileSync(output, "utf8"));
    assert.deepEqual(saved.predictions, input.predictions);
    assert.deepEqual(saved.verificationPredictions, input.verificationPredictions);
    assert.equal(saved.resultsMatchedAt, stamp);
    assert.equal(saved.resultSummary.settledCount, 1);
    assert.equal(saved.resultSummary.simulatedReturn, 1200);
    assert.match(run.stdout, /結果照合完了：1\/2R、的中1R/);
    assert.deepEqual(fs.readFileSync(resultFile), originalResults);
    assert.equal(fs.readFileSync(otherFile, "utf8"), "unrelated source");
    assert.deepEqual(fs.readdirSync(predictions).sort(), [date + ".json", "20990111.json"].sort());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log("matcher missing payout fixtures: passed (8 unavailable inputs, 8 finite controls, mixed recovery, saved rows)");
}

function testAtomicMatcherSave() {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const vm = require("node:vm");
  const { createRequire } = require("node:module");
  const { spawnSync } = require("node:child_process");
  const matcherPath = require.resolve("./match-predictions");
  const source = fs.readFileSync(matcherPath, "utf8");
  const nativeRequire = createRequire(matcherPath);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "matcher-atomic-"));
  const date = "20000101";
  const input = { date, marker: "合成原本", predictions: [], verificationPredictions: [], resultsMatchedAt: "2000-01-02T00:00:00.000Z" };
  const results = { date, races: [] };
  const original = Buffer.from(JSON.stringify(input) + "\n");
  const expected = Buffer.from(JSON.stringify(matchPredictions(input, results), null, 2) + "\n");
  const primary = new Error("synthetic primary I/O failure");
  primary.code = "ENOSPC";
  const cleanupError = new Error("synthetic cleanup failure");
  const cases = ["success", "umask", "partial-write", "rename", "chmod", "cleanup", "collision", "readonly", "require-only", "missing-prediction", "missing-result", "parse", "parse-result", "serialize"];
  try {
    for (const kind of cases) {
      const directory = path.join(root, kind);
      const predictions = path.join(directory, "data/predictions");
      const resultDirectory = path.join(directory, "data/results");
      fs.mkdirSync(predictions, { recursive: true });
      fs.mkdirSync(resultDirectory, { recursive: true });
      const output = path.join(predictions, `${date}.json`);
      const resultFile = path.join(resultDirectory, `${date}.json`);
      const otherDate = path.join(predictions, "20000102.json");
      const preexisting = path.join(predictions, `${date}.json.old.tmp`);
      fs.writeFileSync(output, kind === "parse" ? "{invalid" : original, { mode: 0o600 });
      if (kind === "umask") fs.chmodSync(output, 0o644);
      fs.writeFileSync(resultFile, kind === "parse-result" ? "{invalid" : JSON.stringify(results));
      fs.writeFileSync(otherDate, "unrelated date");
      fs.writeFileSync(preexisting, "unrelated temp");
      if (kind === "missing-prediction") fs.unlinkSync(output);
      if (kind === "missing-result") fs.unlinkSync(resultFile);
      const before = fs.existsSync(output) ? fs.readFileSync(output) : null;
      const logs = [];
      const errors = [];
      const opened = [];
      const written = [];
      const removed = [];
      const shim = Object.create(fs);
      shim.accessSync = (...args) => {
        if (kind === "readonly") throw primary;
        return fs.accessSync(...args);
      };
      shim.openSync = (file, ...args) => {
        opened.push(file);
        if (kind === "collision") fs.writeFileSync(file, "preexisting collision");
        return fs.openSync(file, ...args);
      };
      shim.writeFileSync = (file, value, options) => {
        written.push(file);
        if (kind === "partial-write" || kind === "cleanup") {
          fs.writeFileSync(file, String(value).slice(0, 13), options);
          throw primary;
        }
        return fs.writeFileSync(file, value, options);
      };
      shim.renameSync = (...args) => {
        if (kind === "rename") throw primary;
        return fs.renameSync(...args);
      };
      shim.fchmodSync = (...args) => {
        if (kind === "chmod") throw primary;
        return fs.fchmodSync(...args);
      };
      shim.unlinkSync = file => {
        removed.push(file);
        if (kind === "cleanup") throw cleanupError;
        return fs.unlinkSync(file);
      };
      const moduleRecord = { exports: {} };
      const loader = name => name === "node:fs" ? shim : nativeRequire(name);
      loader.main = kind === "require-only" ? {} : moduleRecord;
      const processRecord = { argv: ["node", matcherPath, `--date=${date}`], env: {}, pid: process.pid, cwd: () => directory, exitCode: undefined };
      const json = kind === "serialize" ? { parse: JSON.parse, stringify() { throw primary; } } : JSON;
      const previousUmask = process.umask();
      try {
        if (kind === "umask") process.umask(0o077);
        vm.runInNewContext(source, { require: loader, module: moduleRecord, exports: moduleRecord.exports, process: processRecord,
          console: { log: value => logs.push(value), error: value => errors.push(value) }, Buffer, JSON: json },
        { filename: matcherPath, timeout: 5000 });
      } finally {
        process.umask(previousUmask);
      }
      assert.equal(fs.readFileSync(otherDate, "utf8"), "unrelated date", `${kind}: selected date only`);
      assert.equal(fs.readFileSync(preexisting, "utf8"), "unrelated temp", `${kind}: unrelated temp retained`);
      if (kind === "success" || kind === "umask") {
        assert.deepEqual(fs.readFileSync(output), expected, "successful bytes keep old JSON/UTF-8/newline");
        assert.equal(fs.statSync(output).mode & 0o777, kind === "umask" ? 0o644 : 0o600, "successful replacement keeps destination mode despite umask");
        assert.deepEqual(logs, ["結果照合完了：0/0R、的中0R"]);
        assert.deepEqual(errors, []);
        assert.equal(processRecord.exitCode, undefined);
      } else {
        assert.deepEqual(fs.existsSync(output) ? fs.readFileSync(output) : null, before, `${kind}: original retained`);
        if (["partial-write", "rename", "chmod", "cleanup", "readonly", "serialize"].includes(kind)) {
          assert.deepEqual(errors, [primary.stack], `${kind}: primary error retained`);
          assert.equal(processRecord.exitCode, 1);
          assert.deepEqual(logs, []);
        } else if (["collision", "parse", "parse-result"].includes(kind)) {
          assert.equal(processRecord.exitCode, 1);
          assert.equal(errors.length, 1);
          assert.deepEqual(logs, []);
        } else {
          assert.equal(processRecord.exitCode, undefined);
          assert.deepEqual(errors, []);
          assert.deepEqual(logs, kind === "missing-prediction" ? [`${date}の自動予想はありません`] : kind === "missing-result" ? [`${date}の公式結果はまだありません`] : []);
        }
      }
      if (["require-only", "missing-prediction", "missing-result", "parse", "parse-result", "serialize", "readonly"].includes(kind)) {
        assert.deepEqual(opened, [], `${kind}: no temporary creation`);
        assert.deepEqual(written, [], `${kind}: no write`);
      }
      if (kind === "collision") {
        assert.equal(fs.readFileSync(opened[0], "utf8"), "preexisting collision");
        assert.deepEqual(written, [], "exclusive create does not overwrite collision");
        assert.deepEqual(removed, [], "unowned collision is not removed");
      } else if (kind === "cleanup") {
        assert.equal(removed.length, 1, "cleanup attempted once despite secondary failure");
        assert(fs.existsSync(opened[0]), "failed cleanup can leave only the owned temp");
      } else {
        for (const file of opened) assert(!fs.existsSync(file), `${kind}: no owned temp remains`);
      }
      assert.deepEqual(Object.keys(moduleRecord.exports).sort(), Object.keys(nativeRequire(matcherPath)).sort(), "public exports unchanged");
    }

    // chmod alone does not enforce read-only files when tests run as root.
    // Use an unprivileged child in that case and compare with the old write.
    if (typeof process.getuid === "function") {
      const directory = path.join(root, "real-readonly");
      const predictions = path.join(directory, "data/predictions");
      fs.mkdirSync(predictions, { recursive: true });
      fs.mkdirSync(path.join(directory, "data/results"), { recursive: true });
      const output = path.join(predictions, `${date}.json`);
      fs.writeFileSync(output, original, { mode: 0o444 });
      fs.writeFileSync(path.join(directory, "data/results", `${date}.json`), JSON.stringify(results));
      fs.chmodSync(root, 0o755);
      fs.chmodSync(predictions, 0o777);
      const identity = process.getuid() === 0 ? { uid: 65534, gid: 65534 } : {};
      const options = { cwd: directory, encoding: "utf8", ...identity };
      const old = spawnSync(process.execPath, ["-e", "require('node:fs').writeFileSync(process.argv[1], 'unexpected', 'utf8')", output], options);
      const current = spawnSync(process.execPath, [matcherPath, `--date=${date}`], options);
      assert.ifError(old.error);
      assert.ifError(current.error);
      assert.equal(old.status, 1, "old direct write rejects destination-only read-only");
      assert.equal(current.status, 1, "atomic save keeps destination-only read-only failure");
      assert.match(old.stderr, /EACCES/);
      assert.match(current.stderr, /EACCES/);
      assert.deepEqual(fs.readFileSync(output), original);
      assert.deepEqual(fs.readdirSync(predictions), [`${date}.json`], "no temporary file on read-only failure");
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log("matcher atomic save fixtures: passed (bytes, partial write, rename, mode, cleanup error, readonly, collision, unchanged CLI boundaries)");
}

testMissingOfficialPayoutPreservesRows();
testAtomicMatcherSave();
console.log("自動予想・公式結果照合テスト: 合格");
