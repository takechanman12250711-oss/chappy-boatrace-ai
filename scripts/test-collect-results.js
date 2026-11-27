"use strict";

const assert =
  require("node:assert/strict");
const fs =
  require("node:fs");
const os =
  require("node:os");
const path =
  require("node:path");
const {
  collectOneRace,
  isVoidRace,
  normalizeResolvedRace,
  mergeOfficialResults,
  hasMaterialResultChange,
  readExistingResults,
  writeJsonAtomic
} = require(
  "./collect-results"
);
const {
  parseResult
} = require(
  "../api/result"
);

function race(
  jcd,
  raceNo,
  options = {}
) {
  return {
    ok:
      options.ok ??
      true,
    source:
      "boatrace-official",
    date:
      "20260728",
    jcd,
    place:
      options.place ||
      "江戸川",
    raceNo,
    resultAvailable:
      options.resultAvailable ??
      false,
    status:
      options.status,
    void:
      options.void,
    finishers:
      options.finishers,
    starts:
      options.starts,
    trifecta:
      options.trifecta,
    error:
      options.error
  };
}

const known =
  race("03", 1, {
    resultAvailable: true,
    trifecta: {
      combination: "1-2-3",
      payout: 1230
    }
  });
const existing = {
  schemaVersion: 1,
  source:
    "boatrace-official",
  date: "20260728",
  collectedAt:
    "2026-07-28T15:00:00.000Z",
  venueCount: 1,
  raceCount: 2,
  completedRaces: 1,
  pendingRaces: 1,
  failedRaces: 0,
  complete: false,
  venues: [{
    jcd: "03",
    place: "江戸川"
  }],
  races: [
    known,
    race("03", 2)
  ]
};
const retry = {
  schemaVersion: 1,
  source:
    "boatrace-official",
  date: "20260728",
  collectedAt:
    "2026-07-28T15:15:00.000Z",
  venues: [{
    jcd: "03",
    place: "江戸川"
  }, {
    jcd: "24",
    place: "大村"
  }],
  races: [
    race("03", 1, {
      ok: false,
      error:
        "一時的な取得失敗"
    }),
    race("03", 2, {
      resultAvailable: true,
      trifecta: {
        combination:
          "2-1-3",
        payout: 980
      }
    }),
    race("24", 12, {
      place: "大村",
      error: ""
    })
  ]
};

const merged =
  mergeOfficialResults(
    existing,
    retry
  );
const preserved =
  merged.races.find(
    item =>
      item.jcd === "03" &&
      item.raceNo === 1
  );

assert.equal(
  preserved.resultAvailable,
  true,
  "再取得失敗で取得済み結果を消さない"
);
assert.equal(
  preserved
    .trifecta
    .combination,
  "1-2-3"
);
assert.equal(
  preserved.error,
  undefined,
  "再取得失敗のエラーを確定済み結果へ混ぜない"
);
assert.equal(
  merged.completedRaces,
  2
);
assert.equal(
  merged.voidRaces,
  0
);
assert.equal(
  merged.resolvedRaces,
  2
);
assert.equal(
  merged.pendingRaces,
  1
);
assert.deepEqual(
  merged.pendingRaceKeys,
  ["24-12"]
);
assert.equal(
  merged.failedRaces,
  0
);
assert.equal(
  merged.raceCount,
  3
);
assert.equal(
  merged.venueCount,
  2
);
assert.equal(
  merged.complete,
  false
);
assert.match(
  merged.sourcePolicy,
  /取得済み結果を保持/
);

const corrected =
  mergeOfficialResults(
    merged,
    {
      ...retry,
      races: [
        race("03", 1, {
          resultAvailable:
            true,
          trifecta: {
            combination:
              "1-3-2",
            payout: 1500
          }
        }),
        race("24", 12, {
          place: "大村",
          resultAvailable:
            true,
          trifecta: {
            combination:
              "1-2-4",
            payout: 640
          }
        })
      ]
    }
  );
assert.equal(
  corrected.races.find(
    item =>
      item.jcd === "03" &&
      item.raceNo === 1
  ).trifecta.combination,
  "1-3-2",
  "新しい公式確定値は既存値を更新する"
);
assert.equal(
  corrected.completedRaces,
  3
);
assert.equal(
  corrected.resolvedRaces,
  3
);
assert.equal(
  corrected.complete,
  true
);
assert.equal(
  hasMaterialResultChange(
    corrected,
    {
      ...corrected,
      collectedAt:
        "2026-07-28T16:00:00.000Z"
    }
  ),
  false,
  "確認時刻だけの差で結果ファイルを書き換えない"
);
assert.equal(
  hasMaterialResultChange(
    corrected,
    {
      ...corrected,
      races:
        corrected.races.map(
          item =>
            item.jcd === "03" &&
            item.raceNo === 1
              ? {
                  ...item,
                  trifecta: {
                    ...item.trifecta,
                    payout:
                      1600
                  }
                }
              : item
        )
    }
  ),
  true,
  "公式訂正は実質変更として保存する"
);

const allFalseStarts =
  Array.from(
    { length: 6 },
    (_, index) => ({
      course: index + 1,
      boat: index + 1,
      marker: "F",
      falseStart: true,
      lateStart: false,
      raw: "F.01"
    })
  );
const voidCandidate =
  race("24", 1, {
    place: "大村",
    resultAvailable: false,
    status: "not_finished",
    starts: allFalseStarts,
    trifecta: null
  });

assert.equal(
  isVoidRace(voidCandidate),
  true,
  "6艇すべてF/Lで着順・3連単がないレースを不成立と判定する"
);
assert.equal(
  normalizeResolvedRace(voidCandidate).status,
  "void"
);
const voidMerged =
  mergeOfficialResults(
    null,
    {
      schemaVersion: 1,
      source: "boatrace-official",
      date: "20260728",
      venues: [{
        jcd: "24",
        place: "大村"
      }],
      races: [voidCandidate]
    }
  );
assert.equal(
  voidMerged.completedRaces,
  0,
  "不成立レースを通常完走へ混ぜない"
);
assert.equal(
  voidMerged.voidRaces,
  1
);
assert.equal(
  voidMerged.resolvedRaces,
  1
);
assert.equal(
  voidMerged.pendingRaces,
  0,
  "不成立を未確定扱いしない"
);
assert.equal(
  voidMerged.failedRaces,
  0
);
assert.deepEqual(
  voidMerged.pendingRaceKeys,
  []
);
assert.deepEqual(
  voidMerged.voidRaceKeys,
  ["24-1"]
);
assert.equal(
  voidMerged.complete,
  true,
  "不成立を含め全レースが解決済みならcompleteにする"
);

const officialPartialVoidHtml = `
<table>
  <tr><th>着</th><th>枠</th><th>ボートレーサー</th><th>レースタイム</th></tr>
  <tr><td>1</td><td>1</td><td>4365 盛本 真輔</td><td>1'50\"7</td></tr>
  <tr><td>2</td><td>2</td><td>4730 土屋 実沙希</td><td>1'52\"7</td></tr>
  <tr><td>F</td><td>3</td><td>3928 林 恵祐</td><td></td></tr>
</table>
<table>
  <tr><th>勝式</th><th>組番</th><th>払戻金</th><th>人気</th></tr>
  <tr><th>3連単</th><td>不成立</td><td><span class="is-payout1">¥100</span></td><td></td></tr>
</table>
`;
const explicitVoid =
  parseResult(
    officialPartialVoidHtml
  );
assert.equal(
  explicitVoid.resultAvailable,
  false,
  "3連単不成立を通常の3連単結果へ混ぜない"
);
assert.equal(
  explicitVoid.void,
  true,
  "公式3連単不成立を解決済み不成立レースとして認識する"
);
assert.equal(
  explicitVoid.status,
  "void"
);
assert.equal(
  explicitVoid.trifecta,
  null
);

const cancelledRace = parseResult(`
  <div class="title12">
    <h3 class="title12_title is-type1">レース中止</h3>
  </div>
`);
assert.equal(
  cancelledRace.resultAvailable,
  false,
  "公式のレース中止を通常結果へ混ぜない"
);
assert.equal(
  cancelledRace.void,
  true,
  "公式のレース中止を解決済み不成立として認識する"
);
assert.equal(cancelledRace.status, "void");

// Missing payout text must reach downstream validation as null, even when the
// winning combination and finishers are already available. Explicit ¥0 is data.
const payoutFixture = payout => `
<table><tr><th>着</th></tr>
${[1, 2, 3].map(boat => `<tr><td>${boat}</td><td>${boat}</td><td>${4000 + boat} 合成選手</td><td>1.50.0</td></tr>`).join("")}
</table><table><tr><th>3連単</th><td>
<span class="numberSet1_number">1</span><span class="numberSet1_number">2</span><span class="numberSet1_number">3</span>
</td><td>${payout === null ? "" : `<span class="is-payout1">${payout}</span>`}</td><td>1</td></tr></table>`;
for (const [text, payout] of [
  [null, null], ["", null], [" &nbsp; ", null], ["¥", null], ["未取得", null], ["１２３０", null],
  ["---", null], ["¥0", 0], ["¥1,230", 1230]
]) {
  const parsed = parseResult(payoutFixture(text));
  assert.equal(parsed.trifecta.payout, payout, `払戻の欠測と明示数値を区別: ${String(text)}`);
  assert.equal(parsed.trifecta.combination, "1-2-3");
  assert.equal(parsed.resultAvailable, true);
  assert.equal(parsed.status, "finished", "払戻の欠測だけで既存の結果状態を変更しない");
  assert.equal(parsed.void, false);
  assert.equal(parsed.finishers.length, 3);
}

const tempDirectory =
  fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      "collect-results-"
    )
  );
const outputPath =
  path.join(
    tempDirectory,
    "results.json"
  );
writeJsonAtomic(
  outputPath,
  corrected
);
assert.deepEqual(
  readExistingResults(
    outputPath
  ),
  JSON.parse(
    JSON.stringify(
      corrected
    )
  ),
  "結果JSONを原子的に保存して再読込できる"
);
fs.rmSync(
  tempDirectory,
  {
    recursive: true,
    force: true
  }
);

async function testResultUrlFailurePreservesKnownResult() {
  const date = "20990101";
  const venue = { jcd: "01", place: "合成場" };
  const resultUrl = "https://www.boatrace.jp/owpc/pc/race/raceresult?hd=20990101&jcd=01&rno=1";
  const savedRace = {
    ok: true, source: "boatrace-official", date, jcd: "01", raceNo: 1,
    place: venue.place, eventTitle: "合成開催", eventGrade: "synthetic",
    resultAvailable: true, status: "finished", void: false,
    checkedAt: "2099-01-01T03:00:00.000Z", resultUrl,
    finishers: [1, 2, 3].map(boat => ({
      rank: boat, boat, registerNo: String(9000 + boat), racerName: `合成選手${boat}`, raceTime: "1.50.0"
    })),
    starts: [1, 2, 3, 4, 5, 6].map(boat => ({
      course: boat, boat, st: 0.12, marker: "", falseStart: false, lateStart: false, raw: ".12"
    })),
    winningMethod: "合成決まり手",
    trifecta: { combination: "1-2-3", boats: [1, 2, 3], payout: 1230, payoutText: "1230", popularity: 1 },
    provenance: { source: "synthetic-only", originalId: "synthetic-preserved-result" }
  };
  const saved = {
    schemaVersion: 1, source: "boatrace-official", date,
    collectedAt: "2099-01-01T03:00:00.000Z",
    venues: [venue], races: [savedRace]
  };
  function freeze(value) {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  freeze(saved);
  const savedBytes = JSON.stringify(saved);
  const savedRaceBytes = JSON.stringify(savedRace);
  const originalFetch = global.fetch;
  let fetchCalls = 0;
  let textCalls = 0;
  let unexpectedFetchCalls = 0;
  let syntheticDirectory;
  try {
    global.fetch = async url => {
      fetchCalls += 1;
      if (url !== resultUrl) {
        unexpectedFetchCalls += 1;
        throw new Error("Unexpected fetch in the synthetic collector regression");
      }
      return {
        ok: true, status: 200,
        url: resultUrl.replace("rno=1", "rno=2"), redirected: true,
        async text() {
          textCalls += 1;
          throw new Error("The rejected response HTML must not be read");
        }
      };
    };
    // The real result API's URL rejection passes through callApi/collectOneRace.
    // No official response body, live collection or saved data file is used.
    const failed = await collectOneRace(date, venue, 1);
    assert.deepEqual(failed, {
      ok: false, source: "boatrace-official", date, jcd: "01", place: venue.place,
      raceNo: 1, resultAvailable: false, error: "公式結果の取得URLが要求と一致しません"
    });
    assert.equal(fetchCalls, 1);
    assert.equal(unexpectedFetchCalls, 0);
    assert.equal(textCalls, 0);

    const retried = {
      schemaVersion: 1, source: "boatrace-official", date,
      collectedAt: "2099-01-01T03:15:00.000Z", venues: [venue], races: [failed]
    };
    freeze(retried);
    const retriedBytes = JSON.stringify(retried);
    const result = mergeOfficialResults(saved, retried);
    assert.deepEqual(result.races, [savedRace]);
    assert.equal(JSON.stringify(result.races[0]), savedRaceBytes, "keep every saved result field and timestamp");
    assert.equal(result.races[0].error, undefined, "a failed refresh must not pollute a finished result");
    assert.deepEqual({
      venueCount: result.venueCount, raceCount: result.raceCount,
      completedRaces: result.completedRaces, voidRaces: result.voidRaces,
      resolvedRaces: result.resolvedRaces, pendingRaces: result.pendingRaces,
      failedRaces: result.failedRaces, complete: result.complete,
      pendingRaceKeys: result.pendingRaceKeys, voidRaceKeys: result.voidRaceKeys
    }, {
      venueCount: 1, raceCount: 1, completedRaces: 1, voidRaces: 0,
      resolvedRaces: 1, pendingRaces: 0, failedRaces: 0, complete: true,
      pendingRaceKeys: [], voidRaceKeys: []
    });
    assert.equal(result.collectedAt, retried.collectedAt, "document refresh time is separate from the saved race timestamp");
    assert.equal(JSON.stringify(saved), savedBytes, "the saved input stays unchanged");
    assert.equal(JSON.stringify(retried), retriedBytes, "the failed input stays unchanged");

    syntheticDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "collect-results-url-failure-"));
    const syntheticOutput = path.join(syntheticDirectory, "results.json");
    writeJsonAtomic(syntheticOutput, result);
    const reloaded = readExistingResults(syntheticOutput);
    assert.deepEqual(reloaded, JSON.parse(JSON.stringify(result)), "the derived document survives save and reload");
    assert.equal(JSON.stringify(reloaded.races[0]), savedRaceBytes, "save and reload retain the complete saved race");
    assert.equal(JSON.stringify(saved), savedBytes);
    assert.equal(JSON.stringify(retried), retriedBytes);
  } finally {
    global.fetch = originalFetch;
    if (syntheticDirectory) fs.rmSync(syntheticDirectory, { recursive: true, force: true });
  }
}

async function testUnresolvedRefreshPreservesKnownVoid() {
  const date = "20990102";
  const venue = { jcd: "01", place: "合成場", eventTitle: "合成開催", eventGrade: "synthetic" };
  // Both persisted void markers are already accepted by the collector's counts.
  const savedRaces = [{ void: true, status: "void" }, { void: true }, { status: "void" }].map((flags, index) => ({
    ok: true, source: "boatrace-official", date, jcd: venue.jcd, raceNo: index + 1,
    place: venue.place, eventTitle: venue.eventTitle, eventGrade: venue.eventGrade,
    resultAvailable: false, ...flags,
    checkedAt: "2099-01-02T03:00:00.000Z",
    resultUrl: `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${date}&jcd=01&rno=${index + 1}`,
    finishers: [], starts: [], trifecta: null,
    provenance: { source: "synthetic-only", originalId: `saved-void-${index + 1}` }
  }));
  const saved = {
    schemaVersion: 1, source: "boatrace-official", date,
    collectedAt: "2099-01-02T03:00:00.000Z", venues: [venue], races: savedRaces
  };
  function freeze(value) {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  freeze(saved);
  const savedBytes = JSON.stringify(saved);
  const raceBytes = JSON.stringify(savedRaces);
  const originalFetch = global.fetch;
  let mode = "failure";
  let fetchCalls = 0;
  let textCalls = 0;
  let unexpectedFetchCalls = 0;
  let syntheticDirectory;
  try {
    global.fetch = async url => {
      fetchCalls += 1;
      if (!savedRaces.some(item => item.resultUrl === url)) {
        unexpectedFetchCalls += 1;
        throw new Error("Unexpected fetch in the synthetic void regression");
      }
      return {
        ok: mode === "pending", status: mode === "pending" ? 200 : 503, url,
        async text() { textCalls += 1; return ""; }
      };
    };
    syntheticDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "collect-results-void-refresh-"));
    for (mode of ["failure", "pending"]) {
      const refreshedRaces = [];
      for (const item of savedRaces) refreshedRaces.push(await collectOneRace(date, venue, item.raceNo));
      for (const item of refreshedRaces) {
        assert.equal(item.resultAvailable, false);
        assert.equal(item.ok, mode === "pending");
        if (mode === "failure") assert.equal(item.error, "公式結果取得失敗: 503");
        else assert.equal(item.status, "not_finished");
      }
      const refreshed = freeze({ ...saved, collectedAt: "2099-01-02T03:15:00.000Z", races: refreshedRaces });
      const refreshedBytes = JSON.stringify(refreshed);
      const result = mergeOfficialResults(saved, refreshed);
      assert.equal(JSON.stringify(result.races), raceBytes, `${mode}: retain every saved void field and timestamp`);
      assert.deepEqual({
        raceCount: result.raceCount, completedRaces: result.completedRaces, voidRaces: result.voidRaces,
        resolvedRaces: result.resolvedRaces, pendingRaces: result.pendingRaces, failedRaces: result.failedRaces,
        complete: result.complete, pendingRaceKeys: result.pendingRaceKeys, voidRaceKeys: result.voidRaceKeys
      }, {
        raceCount: 3, completedRaces: 0, voidRaces: 3, resolvedRaces: 3, pendingRaces: 0, failedRaces: 0,
        complete: true, pendingRaceKeys: [], voidRaceKeys: ["01-1", "01-2", "01-3"]
      });
      assert.equal(result.collectedAt, refreshed.collectedAt, "document refresh time remains separate from saved race time");
      const syntheticOutput = path.join(syntheticDirectory, `${mode}.json`);
      writeJsonAtomic(syntheticOutput, result);
      const reloaded = readExistingResults(syntheticOutput);
      assert.deepEqual(reloaded, JSON.parse(JSON.stringify(result)));
      assert.equal(JSON.stringify(reloaded.races), raceBytes, "saved void rows survive atomic save and reload");
      assert.equal(JSON.stringify(saved), savedBytes, "saved input stays unchanged");
      assert.equal(JSON.stringify(refreshed), refreshedBytes, "refresh input stays unchanged");
    }
    assert.equal(fetchCalls, 6);
    assert.equal(textCalls, 3, "HTTP failures do not read response bodies");
    assert.equal(unexpectedFetchCalls, 0);
    assert.deepEqual(fs.readdirSync(syntheticDirectory).sort(), ["failure.json", "pending.json"], "atomic saves leave no temporary files");
    for (const resolved of [
      { resultAvailable: true, status: "finished", void: false, trifecta: { combination: "1-2-3", payout: 1230 } },
      { resultAvailable: false, status: "void", void: true, trifecta: null }
    ]) {
      const correctedRaces = savedRaces.map(item => ({ ...item, ...resolved, checkedAt: "2099-01-02T03:30:00.000Z" }));
      const corrected = mergeOfficialResults(saved, { ...saved, races: correctedRaces });
      assert.deepEqual(corrected.races, correctedRaces, "new resolved official results can still replace every saved void representation");
    }
    assert.equal(JSON.stringify(saved), savedBytes);
  } finally {
    global.fetch = originalFetch;
    if (syntheticDirectory) fs.rmSync(syntheticDirectory, { recursive: true, force: true });
  }
}

function testMismatchedDocumentDatesDoNotOverwriteSavedResults() {
  const date = "20990103";
  const otherDate = "20990104";
  const saved = mergeOfficialResults(null, {
    schemaVersion: 1, source: "boatrace-official", date,
    collectedAt: "2099-01-03T03:00:00.000Z",
    venues: [{ jcd: "01", place: "合成場" }],
    races: [
      { ...race("01", 1, { resultAvailable: true, trifecta: { combination: "1-2-3", payout: 1230 } }), date },
      { ...race("01", 2, { status: "void", void: true, trifecta: null }), date }
    ]
  });
  const foreign = {
    ...saved, date: otherDate, collectedAt: "2099-01-04T03:00:00.000Z",
    races: [1, 3].map(raceNo => ({
      ...race("01", raceNo, { resultAvailable: true, trifecta: { combination: "2-1-3", payout: 4320 } }),
      date: otherDate
    }))
  };
  function freeze(value) {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  freeze(saved);
  freeze(foreign);
  const savedBytes = JSON.stringify(saved);
  const foreignBytes = JSON.stringify(foreign);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "collect-results-date-mismatch-"));
  const output = path.join(directory, `${date}.json`);
  try {
    writeJsonAtomic(output, saved);
    const before = fs.readFileSync(output, "utf8");
    let error;
    let result;
    let writes = 0;
    try {
      // The collector merges the loaded document before deciding whether to save.
      result = mergeOfficialResults(readExistingResults(output), foreign);
      writes += 1;
      writeJsonAtomic(output, result);
    } catch (caught) {
      error = caught;
    }
    assert.ok(error, `different document dates must stop before save; observed ${JSON.stringify({
      date: result?.date, raceDates: result?.races.map(item => item.date), writes
    })}`);
    assert.equal(error.message, "既存結果と再取得結果の日付が一致しません");
    assert.equal(writes, 0);
    assert.equal(fs.readFileSync(output, "utf8"), before, "rejection preserves the complete saved file bytes");
    assert.deepEqual(fs.readdirSync(directory), [`${date}.json`], "rejection leaves no temporary files");
    assert.equal(JSON.stringify(saved), savedBytes);
    assert.equal(JSON.stringify(foreign), foreignBytes);

    const sameDay = freeze({ ...foreign, date, races: foreign.races.map(item => ({ ...item, date })) });
    const sameDayBytes = JSON.stringify(sameDay);
    const corrected = mergeOfficialResults(saved, sameDay);
    assert.equal(corrected.date, date);
    assert.equal(corrected.races.find(item => item.raceNo === 1).trifecta.payout, 4320, "same-day corrections remain accepted");
    assert.deepEqual(corrected.races.find(item => item.raceNo === 2), saved.races[1], "same-day partial collection keeps the known void row");
    assert.equal(corrected.races.length, 3);
    assert.equal(corrected.completedRaces, 2);
    assert.equal(corrected.voidRaces, 1);
    assert.equal(corrected.complete, true);
    writeJsonAtomic(output, corrected);
    assert.deepEqual(readExistingResults(output), JSON.parse(JSON.stringify(corrected)));
    assert.equal(JSON.stringify(sameDay), sameDayBytes);
    assert.equal(JSON.stringify(saved), savedBytes);
    assert.equal(mergeOfficialResults(null, foreign).date, otherDate, "initial collection is still accepted");
    const withoutDate = document => {
      const copy = { ...document };
      delete copy.date;
      return copy;
    };
    assert.equal(mergeOfficialResults(withoutDate(saved), sameDay).date, date, "legacy missing saved date remains compatible");
    assert.equal(mergeOfficialResults(saved, withoutDate(sameDay)).date, date, "missing refresh date retains the existing merge behavior");
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function testRowDateMismatchStopsBeforeSaving() {
  const date = "20990106";
  const otherDate = "20990107";
  const saved = mergeOfficialResults(null, {
    schemaVersion: 1, source: "boatrace-official", date,
    collectedAt: "2099-01-06T03:00:00.000Z",
    venues: [{ jcd: "01", place: "合成場" }],
    races: [
      { ...race("01", 1, { resultAvailable: true, trifecta: { combination: "1-2-3", payout: 1230 } }), date },
      { ...race("01", 2, { status: "void", void: true, trifecta: null }), date }
    ]
  });
  const refreshed = {
    ...saved, collectedAt: "2099-01-06T03:15:00.000Z",
    races: [{ ...saved.races[0], trifecta: { combination: "2-1-3", payout: 4320 } }]
  };
  function freeze(value) {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  freeze(saved);
  freeze(refreshed);
  const savedBytes = JSON.stringify(saved);
  const refreshedBytes = JSON.stringify(refreshed);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "collect-results-row-date-"));
  const output = path.join(directory, `${date}.json`);
  try {
    for (const location of ["collected", "saved"]) {
      const prior = freeze(location === "saved" ? {
        ...saved, races: saved.races.map(item => item.raceNo === 2 ? { ...item, date: otherDate } : item)
      } : saved);
      const next = freeze(location === "collected" ? {
        ...refreshed, races: refreshed.races.map(item => ({ ...item, date: otherDate }))
      } : refreshed);
      const priorBytes = JSON.stringify(prior);
      const nextBytes = JSON.stringify(next);
      writeJsonAtomic(output, prior);
      const before = fs.readFileSync(output, "utf8");
      const loaded = freeze(readExistingResults(output));
      const loadedBytes = JSON.stringify(loaded);
      let error;
      let result;
      let writes = 0;
      try {
        result = mergeOfficialResults(loaded, next);
        writes += 1;
        writeJsonAtomic(output, result);
      } catch (caught) {
        error = caught;
      }
      assert.ok(error, `${location}: conflicting row dates must stop before save; observed ${JSON.stringify({
        date: result?.date, raceDates: result?.races.map(item => item.date), writes
      })}`);
      assert.equal(error.message, "公式結果の行日付が文書の日付と一致しません");
      assert.equal(writes, 0);
      assert.equal(fs.readFileSync(output, "utf8"), before, "keep every saved byte when rejecting inconsistent rows");
      assert.deepEqual(fs.readdirSync(directory), [`${date}.json`]);
      assert.equal(JSON.stringify(loaded), loadedBytes);
      assert.equal(JSON.stringify(prior), priorBytes);
      assert.equal(JSON.stringify(next), nextBytes);
    }
    const corrected = mergeOfficialResults(saved, refreshed);
    assert.equal(corrected.races[0].trifecta.payout, 4320, "same-day official corrections remain accepted");
    assert.deepEqual(corrected.races[1], saved.races[1], "same-day partial refresh retains the known void row");
    assert.equal(corrected.completedRaces, 1);
    assert.equal(corrected.voidRaces, 1);
    assert.equal(corrected.resolvedRaces, 2);
    assert.equal(corrected.complete, true);
    writeJsonAtomic(output, corrected);
    assert.deepEqual(readExistingResults(output), JSON.parse(JSON.stringify(corrected)));
    const compatible = freeze({
      ...refreshed,
      races: [undefined, null, "", 0, false, Number(date)].map((rowDate, index) => ({
        ...refreshed.races[0], raceNo: index + 1, date: rowDate
      }))
    });
    const compatibleBytes = JSON.stringify(compatible);
    assert.equal(mergeOfficialResults(null, compatible).completedRaces, 6, "preserve checkpoint fallback and matching numeric row-date coercion");
    assert.equal(JSON.stringify(compatible), compatibleBytes);
    const withoutHeader = { ...refreshed, races: [{ ...refreshed.races[0], date: otherDate }] };
    delete withoutHeader.date;
    freeze(withoutHeader);
    assert.equal(mergeOfficialResults(null, withoutHeader).races[0].date, otherDate, "missing document date keeps legacy behavior");
    assert.equal(JSON.stringify(saved), savedBytes);
    assert.equal(JSON.stringify(refreshed), refreshedBytes);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function testConflictingSourcesStopBeforeSaving() {
  const date = "20990108";
  const saved = mergeOfficialResults(null, {
    schemaVersion: 1, source: "boatrace-official", date,
    collectedAt: "2099-01-08T03:00:00.000Z",
    venues: [{ jcd: "01", place: "合成場" }],
    races: [
      { ...race("01", 1, { resultAvailable: true, trifecta: { combination: "1-2-3", payout: 1230 } }), date },
      { ...race("01", 2, { status: "void", void: true, trifecta: null }), date }
    ]
  });
  const refreshed = {
    ...saved, collectedAt: "2099-01-08T03:15:00.000Z",
    races: [{ ...saved.races[0], trifecta: { combination: "2-1-3", payout: 4320 } }]
  };
  function freeze(value) {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  function withSource(document, level, source) {
    return level === "document" ? { ...document, source } : {
      ...document, races: document.races.map((item, index) => index === 0 ? { ...item, source } : item)
    };
  }
  freeze(saved);
  freeze(refreshed);
  const savedBytes = JSON.stringify(saved);
  const refreshedBytes = JSON.stringify(refreshed);
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "collect-results-source-conflict-"));
  const output = path.join(directory, `${date}.json`);
  try {
    for (const location of ["collected", "saved"]) {
      for (const level of ["document", "row"]) {
        const prior = freeze(location === "saved" ? withSource(saved, level, "synthetic-other") : saved);
        const next = freeze(location === "collected" ? withSource(refreshed, level, "synthetic-other") : refreshed);
        const priorBytes = JSON.stringify(prior);
        const nextBytes = JSON.stringify(next);
        writeJsonAtomic(output, prior);
        const before = fs.readFileSync(output);
        const loaded = freeze(readExistingResults(output));
        const loadedBytes = JSON.stringify(loaded);
        let error;
        let result;
        let writes = 0;
        try {
          // Match the collector's load -> merge -> atomic save boundary.
          result = mergeOfficialResults(loaded, next);
          writes += 1;
          writeJsonAtomic(output, result);
        } catch (caught) {
          error = caught;
        }
        assert.ok(error, `${location}/${level}: conflicting sources must stop before save; observed ${JSON.stringify({
          source: result?.source, rowSources: result?.races.map(item => item.source), writes,
          savedBytesChanged: !fs.readFileSync(output).equals(before)
        })}`);
        assert.equal(error.message, "公式結果の出典がboatrace-officialと一致しません");
        assert.equal(writes, 0);
        assert.deepEqual(fs.readFileSync(output), before, "keep the complete UTF-8 file bytes when rejecting conflicting sources");
        assert.deepEqual(fs.readdirSync(directory), [`${date}.json`], "rejection leaves no temporary files");
        assert.equal(JSON.stringify(loaded), loadedBytes);
        assert.equal(JSON.stringify(prior), priorBytes);
        assert.equal(JSON.stringify(next), nextBytes);
      }
    }
    const corrected = mergeOfficialResults(saved, refreshed);
    assert.equal(corrected.source, "boatrace-official");
    assert.equal(corrected.races[0].trifecta.payout, 4320, "same-day official correction remains accepted");
    assert.deepEqual(corrected.races[1], saved.races[1], "partial refresh retains the known official void row");
    assert.deepEqual({
      completed: corrected.completedRaces, void: corrected.voidRaces, resolved: corrected.resolvedRaces,
      pending: corrected.pendingRaces, failed: corrected.failedRaces, complete: corrected.complete
    }, { completed: 1, void: 1, resolved: 2, pending: 0, failed: 0, complete: true });
    writeJsonAtomic(output, corrected);
    assert.deepEqual(readExistingResults(output), JSON.parse(JSON.stringify(corrected)));
    for (const source of [undefined, null, "", 0, false]) {
      const legacy = freeze({
        ...saved, source, races: saved.races.map(item => ({ ...item, source }))
      });
      const refresh = freeze({
        ...refreshed, source, races: refreshed.races.map(item => ({ ...item, source }))
      });
      const legacyBytes = JSON.stringify(legacy);
      const refreshBytes = JSON.stringify(refresh);
      for (const previous of [null, legacy]) {
        const compatible = mergeOfficialResults(previous, refresh);
        assert.equal(compatible.source, "boatrace-official", "legacy falsey document source keeps the official default");
        assert.equal(compatible.races[0].source, source, "legacy falsey row source remains compatible");
        assert.equal(compatible.races[0].trifecta.payout, 4320);
      }
      assert.equal(JSON.stringify(legacy), legacyBytes);
      assert.equal(JSON.stringify(refresh), refreshBytes);
    }
    assert.equal(JSON.stringify(saved), savedBytes);
    assert.equal(JSON.stringify(refreshed), refreshedBytes);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

function testDuplicateRaceKeysStopBeforeSaving() {
  const date = "20990109";
  const saved = mergeOfficialResults(null, {
    schemaVersion: 1, source: "boatrace-official", date,
    collectedAt: "2099-01-09T03:00:00.000Z",
    venues: [{ jcd: "01", place: "合成場" }],
    races: [
      { ...race("01", 1, { resultAvailable: true, trifecta: { combination: "1-2-3", payout: 1230 } }), date },
      { ...race("01", 2, { status: "void", void: true, trifecta: null }), date },
      { ...race("01", 3), date }
    ]
  });
  const correctedRace = { ...saved.races[0], jcd: "1", trifecta: { combination: "2-1-3", payout: 4320 } };
  const refreshed = { ...saved, collectedAt: "2099-01-09T03:15:00.000Z", races: [correctedRace] };
  function freeze(value) {
    if (value && typeof value === "object") {
      Object.values(value).forEach(freeze);
      Object.freeze(value);
    }
    return value;
  }
  freeze(saved);
  freeze(refreshed);
  const savedBytes = JSON.stringify(saved);
  const refreshedBytes = JSON.stringify(refreshed);
  const duplicates = {
    "conflict-ab": [...saved.races, correctedRace],
    "conflict-ba": [correctedRace, ...saved.races.slice(1), saved.races[0]],
    identical: [...saved.races, { ...saved.races[0] }],
    alias: [...saved.races, { ...saved.races[0], jcd: "1" }]
  };
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "collect-results-duplicate-"));
  const output = path.join(directory, `${date}.json`);
  try {
    for (const location of ["saved", "collected"]) {
      for (const [kind, races] of Object.entries(duplicates)) {
        const duplicate = freeze({ ...saved, races });
        const prior = location === "saved" ? duplicate : saved;
        const next = location === "collected" ? duplicate : refreshed;
        const priorBytes = JSON.stringify(prior);
        const nextBytes = JSON.stringify(next);
        writeJsonAtomic(output, prior);
        const before = fs.readFileSync(output);
        const loaded = freeze(readExistingResults(output));
        const loadedBytes = JSON.stringify(loaded);
        let error;
        let result;
        let writes = 0;
        try {
          // Match the collector's load -> merge -> atomic save boundary.
          result = mergeOfficialResults(loaded, next);
          writes += 1;
          writeJsonAtomic(output, result);
        } catch (caught) {
          error = caught;
        }
        assert.ok(error, `${location}/${kind}: duplicate race keys must stop before save; observed ${JSON.stringify({
          outputRows: result?.races.length, writes, savedBytesChanged: !fs.readFileSync(output).equals(before)
        })}`);
        assert.equal(error.message, "公式結果の同じ文書内でレースが重複しています：01-1");
        assert.equal(writes, 0);
        assert.deepEqual(fs.readFileSync(output), before, "rejection preserves all saved UTF-8 bytes");
        assert.deepEqual(fs.readdirSync(directory), [`${date}.json`], "rejection leaves no temporary files");
        assert.equal(JSON.stringify(loaded), loadedBytes);
        assert.equal(JSON.stringify(prior), priorBytes);
        assert.equal(JSON.stringify(next), nextBytes);
      }
    }
    for (const [previous, next, payout] of [[saved, refreshed, 4320], [refreshed, saved, 1230]]) {
      const corrected = mergeOfficialResults(previous, next);
      assert.equal(corrected.races[0].trifecta.payout, payout, "one row per document permits an official correction in either direction");
      assert.deepEqual(corrected.races.slice(1), saved.races.slice(1), "retain distinct void and pending rows");
      assert.deepEqual(corrected.races.map(item => item.raceNo), [1, 2, 3], "keep race ordering");
      assert.deepEqual({
        completed: corrected.completedRaces, void: corrected.voidRaces, resolved: corrected.resolvedRaces,
        pending: corrected.pendingRaces, failed: corrected.failedRaces, complete: corrected.complete
      }, { completed: 1, void: 1, resolved: 2, pending: 1, failed: 0, complete: false });
      writeJsonAtomic(output, corrected);
      assert.deepEqual(readExistingResults(output), JSON.parse(JSON.stringify(corrected)));
    }
    const ignored = freeze({ ...saved, races: [...saved.races, { raceNo: 0 }, { raceNo: 0 }] });
    assert.deepEqual(mergeOfficialResults(null, ignored).races, saved.races, "repeated empty keys retain their existing ignored behavior");
    assert.equal(JSON.stringify(saved), savedBytes);
    assert.equal(JSON.stringify(refreshed), refreshedBytes);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

testResultUrlFailurePreservesKnownResult().then(testUnresolvedRefreshPreservesKnownVoid).then(testMismatchedDocumentDatesDoNotOverwriteSavedResults).then(testRowDateMismatchStopsBeforeSaving).then(testConflictingSourcesStopBeforeSaving).then(testDuplicateRaceKeysStopBeforeSaving).then(() => {
  console.log(
    "公式結果の部分取得保持・不成立分類テスト: 合格"
  );
}).catch(error => {
  console.error(error);
  process.exitCode = 1;
});
