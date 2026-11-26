"use strict";

const fs = require("node:fs");
const archiveApi = require("./daily-prediction-source-archive");
const {
  assertPredictionInputBaselinePreserved,
  modifiedPredictionSourceDates,
  cliBaselineSnapshots
} = require("./prepare-daily-prediction-git-save");

// Optional read-only boundary, not an enabled workflow:
// restore -> capture (including explicit repair dates) -> match -> check -> builders.
// Check before theory/scenario builders: their annotations remain protected.
// Compare every captured date even if matching made its raw source Git-clean,
// plus every currently modified raw date so an uncaptured source cannot pass.
// No archive, stage, cleanup or write API is called. This proves preservation
// against the supplied map, not authenticity, freshness, capture time or locks.
function checkPredictionInputBaselines({
  rootDirectory = process.cwd(),
  sourceBaselineSnapshots
} = {}) {
  const snapshots = sourceBaselineSnapshots;
  const invalid = () => new Error("日次予想の比較snapshot mapが不正です");
  if (snapshots === null || typeof snapshots !== "object" || Array.isArray(snapshots) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(snapshots)) ||
    Object.getOwnPropertySymbols(snapshots).length) throw invalid();
  const capturedDates = Object.getOwnPropertyNames(snapshots);
  for (const date of capturedDates) {
    const descriptor = Object.getOwnPropertyDescriptor(snapshots, date);
    if (date.length !== 8 || !/^\d{8}$/.test(date) ||
      !descriptor.enumerable || !Object.hasOwn(descriptor, "value")) throw invalid();
  }
  const dates = [...new Set([
    ...capturedDates,
    ...modifiedPredictionSourceDates(rootDirectory)
  ])].sort();
  for (const date of dates) {
    if (!Object.hasOwn(snapshots, date)) {
      throw new Error(`日次予想の比較snapshotがありません：${date}`);
    }
    let raw;
    try {
      raw = fs.readFileSync(archiveApi.sourcePathFor(rootDirectory, date), "utf8");
    } catch {
      throw new Error(`比較する日次予想原本を読めません：${date}`);
    }
    let after;
    try {
      after = JSON.parse(raw);
    } catch {
      throw new Error(`比較する日次予想原本JSONが不正です：${date}`);
    }
    assertPredictionInputBaselinePreserved({ snapshot: snapshots[date], after, date });
  }
  return { dates, comparedCount: dates.length, status: dates.length ? "preserved" : "no-sources" };
}

function main(argv = process.argv.slice(2)) {
  const flag = "--baseline-snapshots";
  // This entry always checks the union. Reject selection/write flags rather
  // than silently accepting a date-limited or save/cleanup interpretation.
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === flag) index += 1;
    else if (typeof argument !== "string" || !argument.startsWith(flag + "=")) {
      throw new Error("比較CLIに未対応の引数です");
    }
  }
  const rootDirectory = process.cwd();
  const sourceBaselineSnapshots = cliBaselineSnapshots(argv, rootDirectory);
  if (sourceBaselineSnapshots === undefined) {
    throw new Error("--baseline-snapshots に入力JSONファイルを指定してください");
  }
  const result = checkPredictionInputBaselines({ rootDirectory, sourceBaselineSnapshots });
  console.log(result.comparedCount
    ? `結果照合前後の日次予想入力を比較：${result.comparedCount}件`
    : "比較対象の日次予想原本はありません（比較0件・保全未検証）");
  return result;
}

if (require.main === module) main();

module.exports = { checkPredictionInputBaselines, main };
