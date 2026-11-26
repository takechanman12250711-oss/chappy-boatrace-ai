// scripts/test-repair-recent-results.js
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  normalizeDateKey,
  getRecentDateKeys,
  isCompleteResultFile,
  hasUnsettledPredictions,
  hasMatchableUnsettledPredictions,
  hasPredictionsNeedingResultUpdate,
  refreshOfficialResultFile
} = require("./repair-recent-results");
const {
  verificationInputFingerprint
} = require("./match-predictions");

assert.equal(normalizeDateKey("2026-07-22"), "20260722");
assert.deepEqual(
  getRecentDateKeys("20260301"),
  ["20260227", "20260228", "20260301"]
);

const tempDirectory = fs.mkdtempSync(
  path.join(os.tmpdir(), "repair-recent-results-")
);
const resultPath = path.join(tempDirectory, "20260720.json");
const predictionPath = path.join(tempDirectory, "predictions.json");

fs.writeFileSync(resultPath, JSON.stringify({
  source: "boatrace-official",
  date: "20260720",
  raceCount: 156,
  completedRaces: 156,
  pendingRaces: 0,
  failedRaces: 0,
  complete: true
}));
assert.equal(isCompleteResultFile(resultPath, "20260720"), true);

fs.writeFileSync(resultPath, JSON.stringify({
  source: "boatrace-official",
  date: "20260720",
  raceCount: 156,
  completedRaces: 144,
  voidRaces: 12,
  resolvedRaces: 156,
  pendingRaces: 0,
  failedRaces: 0,
  complete: true
}));
assert.equal(
  isCompleteResultFile(resultPath, "20260720"),
  true,
  "完走と不成立の合計が全レースなら完成済みと判定する"
);
const refreshCalls = [];
const unchangedRefresh =
  refreshOfficialResultFile(
    resultPath,
    "20260720",
    (scriptName, args) => {
      refreshCalls.push({
        scriptName,
        args
      });
    }
  );
assert.deepEqual(
  refreshCalls,
  [{
    scriptName:
      "collect-results.js",
    args: [
      "--date=20260720"
    ]
  }],
  "完成済みでも公式訂正確認を実行する"
);
assert.deepEqual(
  unchangedRefresh,
  {
    wasComplete: true,
    changed: false
  },
  "変更がなければ再集計対象にしない"
);
const correctedRefresh =
  refreshOfficialResultFile(
    resultPath,
    "20260720",
    () => {
      const corrected =
        JSON.parse(
          fs.readFileSync(
            resultPath,
            "utf8"
          )
        );
      corrected.correctionTest =
        true;
      fs.writeFileSync(
        resultPath,
        JSON.stringify(
          corrected
        )
      );
    }
  );
assert.deepEqual(
  correctedRefresh,
  {
    wasComplete: true,
    changed: true
  },
  "公式訂正があれば再集計対象にする"
);

fs.writeFileSync(resultPath, JSON.stringify({
  source: "boatrace-official",
  date: "20260720",
  raceCount: 156,
  completedRaces: 0,
  pendingRaces: 156,
  failedRaces: 0,
  complete: false
}));
assert.equal(isCompleteResultFile(resultPath, "20260720"), false);

fs.writeFileSync(resultPath, JSON.stringify({
  source: "boatrace-official",
  date: "20260720",
  raceCount: 144,
  completedRaces: 142,
  pendingRaces: 2,
  failedRaces: 0,
  complete: false,
  races: [{
    jcd: "24",
    raceNo: 11,
    resultAvailable: true,
    trifecta: {
      combination: "1-2-3",
      payout: 1230,
      popularity: 4
    },
    winningMethod: "逃げ"
  }, {
    jcd: "24",
    raceNo: 12,
    resultAvailable: false
  }]
}));

fs.writeFileSync(predictionPath, JSON.stringify({
  predictions: [],
  verificationPredictions: [
    { raceKey: "20260720-24-11" }
  ]
}));
assert.equal(hasUnsettledPredictions(predictionPath), true);
assert.equal(
  hasMatchableUnsettledPredictions(
    predictionPath,
    resultPath
  ),
  true,
  "日全体が未完成でも、取得済みレースの事前予想は照合する"
);

const quarantineBoats = [
  "濱本優一",
  "末永祐輝",
  "島田一生",
  "竹内来",
  "梶原正",
  "加藤政彦"
].map((racerName, index) => ({
  boatNo: index + 1,
  racerName
}));
fs.writeFileSync(
  predictionPath,
  JSON.stringify({
    predictions: [],
    verificationPredictions: [{
      raceKey: "20260720-24-11",
      prediction: {
        preRaceConditions: {
          boats: quarantineBoats
        },
        mainSheet: {
          taikou: {
            boatNo: 1,
            name: "梶原正"
          }
        }
      }
    }]
  })
);
assert.equal(
  hasUnsettledPredictions(
    predictionPath
  ),
  false,
  "隔離済み予想を未精算待ちへ戻さない"
);
assert.equal(
  hasMatchableUnsettledPredictions(
    predictionPath,
    resultPath
  ),
  false,
  "隔離済み予想で結果照合を毎回再実行しない"
);

const fullyMatchedPrediction = {
  raceKey: "20260720-24-11",
  prediction: {
    practicalTickets: [{
      ticket: "1-2-3"
    }]
  },
  result: {
    settled: true,
    resultTicket: "1-2-3",
    payout: 1230,
    popularity: 4,
    winningMethod: "逃げ",
    finishers: [],
    starts: []
  }
};
fullyMatchedPrediction
  .result
  .verificationInputFingerprint =
    verificationInputFingerprint(
      fullyMatchedPrediction
    );
fs.writeFileSync(predictionPath, JSON.stringify({
  predictions: [
    fullyMatchedPrediction
  ],
  verificationPredictions: []
}));
assert.equal(hasUnsettledPredictions(predictionPath), false);
assert.equal(
  hasMatchableUnsettledPredictions(
    predictionPath,
    resultPath
  ),
  false
);

fullyMatchedPrediction
  .prediction
  .verificationEvidence = {
    roleSchemaVersion: 1
  };
fs.writeFileSync(predictionPath, JSON.stringify({
  predictions: [
    fullyMatchedPrediction
  ],
  verificationPredictions: []
}));
assert.equal(
  hasPredictionsNeedingResultUpdate(
    predictionPath,
    resultPath
  ),
  true,
  "公式結果が同一でも予想時点の支持根拠が変われば再照合する"
);

const enrichedResults =
  JSON.parse(
    fs.readFileSync(
      resultPath,
      "utf8"
    )
  );
enrichedResults.races[0]
  .finishers = [
    {
      rank: 1,
      boatNo: 1
    }
  ];
enrichedResults.races[0]
  .starts = [
    {
      boatNo: 1,
      st: 0.12
    }
  ];
fs.writeFileSync(
  resultPath,
  JSON.stringify(
    enrichedResults
  )
);
assert.equal(
  hasPredictionsNeedingResultUpdate(
    predictionPath,
    resultPath
  ),
  true,
  "後から着順・ST明細が補完された結果も再照合する"
);

fs.writeFileSync(
  predictionPath,
  JSON.stringify({
    predictions: [{
      raceKey:
        "20260720-24-11",
      result: {
        settled: true,
        resultTicket:
          "1-3-2",
        payout: 900,
        popularity: 5,
        winningMethod:
          "差し"
      }
    }],
    verificationPredictions:
      []
  })
);
assert.equal(
  hasPredictionsNeedingResultUpdate(
    predictionPath,
    resultPath
  ),
  true,
  "公式訂正と保存済み照合結果の差を再照合対象にする"
);

// Exercise the real entrypoint with a local collector fixture. sources-only
// must still collect all dates, while standalone repair keeps its derived work.
const { execFileSync } = require("node:child_process");
for (const sourcesOnly of [true, false]) {
  const root = path.join(tempDirectory, sourcesOnly ? "sources-only" : "standalone");
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "scripts", "collect-results.js"), `
    const fs = require('node:fs');
    const date = process.argv.find(x => x.startsWith('--date=')).slice(7);
    fs.mkdirSync('data/results', { recursive: true });
    fs.writeFileSync('data/results/' + date + '.json', JSON.stringify({ date, source: 'fixture' }));
  `);
  const derived = ["build-prediction-index-shards.js", "build-prediction-calibration.js", "build-improvement-review.js", "build-race-stats.js"];
  for (const script of derived) fs.writeFileSync(path.join(root, "scripts", script),
    `require('node:fs').appendFileSync('derived.txt', ${JSON.stringify(script + "\n")});`);
  execFileSync(process.execPath, [path.join(__dirname, "repair-recent-results.js"), "--date=20261005", ...(sourcesOnly ? ["--sources-only"] : [])],
    { cwd: root, stdio: "pipe" });
  assert.deepEqual(fs.readdirSync(path.join(root, "data", "results")).sort(), ["20261003.json", "20261004.json", "20261005.json"]);
  if (sourcesOnly) assert.equal(fs.existsSync(path.join(root, "derived.txt")), false);
  else assert.deepEqual(fs.readFileSync(path.join(root, "derived.txt"), "utf8").trim().split("\n"), derived);
}
// The locked entrypoint must not refresh results, and must match the current
// prediction files using the acquisition date even after the wall clock moves.
{
  const root = path.join(tempDirectory, "match-only");
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.mkdirSync(path.join(root, "data/results"), { recursive: true });
  fs.mkdirSync(path.join(root, "data/predictions"), { recursive: true });
  fs.writeFileSync(path.join(root, "scripts/collect-results.js"),
    "require('node:fs').writeFileSync('collector-called.txt', 'unexpected'); throw Error('network collector must not run');");
  fs.writeFileSync(path.join(root, "scripts/match-predictions.js"), `
    const fs=require('node:fs');
    const date=process.argv.find(x=>x.startsWith('--date=')).slice(7);
    const prediction=JSON.parse(fs.readFileSync('data/predictions/'+date+'.json'));
    if(prediction.predictions[0].currentMain!==true)throw Error('stale prediction');
    fs.appendFileSync('matched.txt', date+'\\n');
    prediction.resultsMatchedAt='fixture-result-annotation';
    fs.writeFileSync('data/predictions/'+date+'.json',JSON.stringify(prediction));
    if(process.env.CHAPPY_REPAIR_PREFLIGHT_MUTATE_DATE) {
      fs.writeFileSync('data/results/'+process.env.CHAPPY_REPAIR_PREFLIGHT_MUTATE_DATE+'.json','{}');
    }
  `);
  const dates = ['20260227','20260228','20260301'];
  const bothFlags = ['--sources-only', '--match-only'];
  let boundaryCases = 0;
  const run = (flags = bothFlags, env = {}) => {
    boundaryCases += 1;
    return execFileSync(process.execPath, [path.join(__dirname, 'repair-recent-results.js'), ...flags], {
      cwd: root,
      env: { ...process.env, COLLECT_DATE: '20260301', PREDICT_DATE: '20990101', CHAPPY_REPAIR_PREFLIGHT_MUTATE_DATE: '', ...env },
      stdio: 'pipe'
    });
  };
  const reset = () => {
    for (const name of ['matched.txt', 'collector-called.txt']) fs.rmSync(path.join(root, name), { force: true });
    for (const date of dates) {
      fs.writeFileSync(path.join(root, `data/results/${date}.json`), JSON.stringify({
        date, source:'boatrace-official', races:[{jcd:'01',raceNo:1,resultAvailable:true,trifecta:{combination:'1-2-3'}}]
      }));
      fs.writeFileSync(path.join(root, `data/predictions/${date}.json`), JSON.stringify({
        predictions:[{raceKey:`${date}-01-1`,currentMain:true,result:null,tickets:['1-2-3'],unknown:{result:'keep'}}]
      }));
    }
  };
  const calls = () => fs.existsSync(path.join(root, 'matched.txt'))
    ? fs.readFileSync(path.join(root, 'matched.txt'), 'utf8').trim().split('\n') : [];
  const dataBytes = () => Object.fromEntries(['results', 'predictions'].flatMap(directory =>
    fs.readdirSync(path.join(root, 'data', directory)).sort().map(name =>
      [`${directory}/${name}`, fs.readFileSync(path.join(root, 'data', directory, name), 'utf8')])));

  reset();
  run();
  assert.deepEqual(calls(), dates, 'valid source-only matching keeps the existing ascending date window and ignores PREDICT_DATE');
  assert.equal(fs.existsSync(path.join(root, 'collector-called.txt')), false);

  // A later invalid acquired result must stop the entire source-only window
  // before any child matcher can annotate an earlier synthetic raw source.
  const invalid = [
    { kind: 'missing', index: 0 }, { kind: 'missing', index: 1 }, { kind: 'missing', index: 2 },
    { kind: 'bad-json', index: 2 }, { kind: 'source', index: 2 },
    { kind: 'date', index: 2 }, { kind: 'races', index: 2 }
  ];
  for (const { kind, index } of invalid) {
    reset();
    const file = path.join(root, `data/results/${dates[index]}.json`);
    if (kind === 'missing') fs.unlinkSync(file);
    else if (kind === 'bad-json') fs.writeFileSync(file, '{');
    else {
      const result = JSON.parse(fs.readFileSync(file, 'utf8'));
      result[kind] = kind === 'races' ? {} : 'invalid-fixture';
      fs.writeFileSync(file, JSON.stringify(result));
    }
    const before = dataBytes();
    assert.throws(() => run(), `${kind}/${index}: acquired input must fail without a network repair`);
    assert.deepEqual(calls(), [], `${kind}/${index}: no date may be partially matched`);
    assert.deepEqual(dataBytes(), before, `${kind}/${index}: original synthetic result and prediction bytes stay unchanged`);
    assert.equal(fs.existsSync(path.join(root, 'collector-called.txt')), false);
  }

  reset();
  for (const date of dates) fs.writeFileSync(path.join(root, `data/results/${date}.json`),
    JSON.stringify({ date, source: 'boatrace-official', races: [], complete: false }));
  const incompleteBefore = dataBytes();
  const output = run().toString();
  assert.deepEqual(calls(), [], 'shape-valid empty/incomplete results remain allowed');
  assert.deepEqual(dataBytes(), incompleteBefore);
  assert.ok(output.includes('直近3日間の公式結果・予想照合はすべて完成済みです'), 'existing no-match early return stays intact');

  reset();
  run([...bothFlags, '--date=20260301'], { COLLECT_DATE: '20261231' });
  assert.deepEqual(calls(), dates, 'explicit --date continues to override COLLECT_DATE');

  reset();
  fs.unlinkSync(path.join(root, `data/results/${dates[2]}.json`));
  assert.throws(() => run(['--match-only']), 'standalone match-only still fails at its existing per-date boundary');
  assert.deepEqual(calls(), dates.slice(0, 2), 'the earlier full-window check is limited to the combination of both flags');

  reset();
  assert.throws(() => run(bothFlags, { CHAPPY_REPAIR_PREFLIGHT_MUTATE_DATE: dates[1] }),
    'the existing per-date recheck still rejects a result changed after preflight');
  assert.deepEqual(calls(), [dates[0]], 'preflight does not replace per-date checks or claim a writer lock');
  console.log(`公式結果入力preflight境界：${boundaryCases} CLI合成例に合格しました`);
}
fs.rmSync(tempDirectory, { recursive: true, force: true });

console.log("直近3日間の結果自動復旧・予想照合テストに合格しました");
