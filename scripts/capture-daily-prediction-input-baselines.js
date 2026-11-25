"use strict";

const fs = require("node:fs");
const path = require("node:path");
const archiveApi = require("./daily-prediction-source-archive");
const {
  capturePredictionInputBaseline,
  modifiedPredictionSourceDates
} = require("./prepare-daily-prediction-git-save");

// Optional caller sequence, not an enabled workflow:
// restore required raw sources -> capture BEFORE matching -> match -> prepare.
// node scripts/capture-daily-prediction-input-baselines.js --all --output "$RUNNER_TEMP/before.json"
// node scripts/prepare-daily-prediction-git-save.js --all --baseline-snapshots "$RUNNER_TEMP/before.json"
// Check each exit status; use a fresh output path for each attempt. --all uses
// the save CLI's current modified-raw selection, not every historical archive.
// With --all, repeat --include-date DATE (or =DATE) for currently clean raw
// sources that the caller plans to match. Include only explicit, existing
// sources; this does not infer a repair window or enable the full workflow.
// Later builders can change protected fields and need a separate contract.
// Added dates fail the later save preflight if their baseline is absent. This
// does not lock writers or prove source authenticity, freshness or capture time.
// The selected date identifies the map entry; source.date is hashed unchanged,
// without adding a new historical source-date validation rule.

function capturePredictionInputBaselines({
  rootDirectory = process.cwd(),
  all = false,
  argv = process.argv.slice(2),
  env = process.env,
  now = new Date(),
  includeDates = []
} = {}) {
  if (!Array.isArray(includeDates)) throw new Error("includeDates は日付文字列の配列で指定してください");
  const additionalDates = [];
  for (const value of includeDates) {
    if (typeof value !== "string" || !value.trim()) {
      throw new Error("includeDates は空でない日付文字列で指定してください");
    }
    additionalDates.push(archiveApi.normalizeDate(value));
  }
  if (additionalDates.length && !all) throw new Error("--include-date/includeDates は --all と併用してください");
  const dates = all
    ? [...new Set([...modifiedPredictionSourceDates(rootDirectory), ...additionalDates])].sort()
    : [archiveApi.resolveTargetDate({ argv, env, now })];
  const snapshots = {};
  for (const date of dates) {
    let raw;
    try {
      raw = fs.readFileSync(archiveApi.sourcePathFor(rootDirectory, date), "utf8");
    } catch {
      throw new Error(`捕捉する日次予想原本を読めません：${date}`);
    }
    let source;
    try {
      source = JSON.parse(raw);
    } catch {
      throw new Error(`捕捉する日次予想原本JSONが不正です：${date}`);
    }
    // Keep only the small snapshot between dates; never clone a whole day.
    snapshots[date] = capturePredictionInputBaseline({ source, date });
  }
  return snapshots;
}

function includeDateArguments(argv) {
  const flag = "--include-date";
  const dates = [];
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument !== flag && !argument.startsWith(flag + "=")) continue;
    const value = argument === flag ? argv[++index] : argument.slice(flag.length + 1);
    if (typeof value !== "string" || !value.trim() ||
      (argument === flag && value.startsWith("--"))) {
      throw new Error("--include-date に追加する日付を指定してください");
    }
    dates.push(value);
  }
  return dates;
}

function outputArgument(argv) {
  const flag = "--output";
  let output;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument !== flag && !argument.startsWith(flag + "=")) continue;
    if (output !== undefined) throw new Error("--output は1回だけ指定してください");
    const value = argument === flag ? argv[++index] : argument.slice(flag.length + 1);
    if (typeof value !== "string" || !value.trim() ||
      (argument === flag && value.startsWith("--"))) {
      throw new Error("--output に新規出力JSONファイルを指定してください");
    }
    output = value;
  }
  if (output === undefined) throw new Error("--output に新規出力JSONファイルを指定してください");
  return output;
}

function contained(directory, file) {
  const relative = path.relative(directory, file);
  return relative === "" || (relative !== ".." &&
    !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative));
}

function canonicalPath(file) {
  try {
    return fs.realpathSync(file);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    const parent = path.dirname(file);
    if (parent === file) throw error;
    return path.join(canonicalPath(parent), path.basename(file));
  }
}

function outputPath(rootDirectory, value) {
  const file = path.resolve(rootDirectory, value);
  const predictionDirectory = path.resolve(archiveApi.predictionDirectory(rootDirectory));
  const unsafe = () => new Error("snapshot出力ファイルは予想のGit保存範囲外に置いてください");
  // A lexical in-tree symlink is staged even when its target is outside.
  if (contained(predictionDirectory, file)) throw unsafe();
  let canonicalFile;
  let canonicalPredictions;
  try {
    canonicalFile = path.join(fs.realpathSync(path.dirname(file)), path.basename(file));
    canonicalPredictions = canonicalPath(predictionDirectory);
  } catch {
    throw new Error("snapshot出力先の既存ディレクトリを読めません");
  }
  if (contained(canonicalPredictions, canonicalFile)) throw unsafe();
  try {
    fs.lstatSync(file);
  } catch (error) {
    if (error.code === "ENOENT") return file;
    throw new Error("snapshot出力先を確認できません");
  }
  throw new Error("snapshot出力ファイルは既存のため上書きできません");
}

function main(argv = process.argv.slice(2)) {
  const rootDirectory = process.cwd();
  const file = outputPath(rootDirectory, outputArgument(argv));
  const snapshots = capturePredictionInputBaselines({
    rootDirectory,
    all: archiveApi.hasFlag("all", argv),
    argv,
    includeDates: includeDateArguments(argv)
  });
  let descriptor;
  let created;
  try {
    // No file is created until every selected source has been captured.
    descriptor = fs.openSync(file, "wx", 0o600);
    created = fs.fstatSync(descriptor);
    fs.writeFileSync(descriptor, JSON.stringify(snapshots, null, 2) + "\n", "utf8");
    fs.closeSync(descriptor);
    descriptor = undefined;
  } catch {
    if (descriptor !== undefined) {
      try { fs.closeSync(descriptor); } catch { /* Preserve the original failure. */ }
    }
    if (created) {
      try {
        const current = fs.lstatSync(file);
        if (current.dev === created.dev && current.ino === created.ino) fs.unlinkSync(file);
      } catch { /* A failed attempt never reports a successful map. */ }
    }
    throw new Error("snapshot出力ファイルを新規保存できません");
  }
  console.log(`日次予想入力baselineを捕捉：${Object.keys(snapshots).length}日分`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error?.message || "日次予想入力baselineの捕捉に失敗しました");
    process.exitCode = 1;
  }
}

module.exports = { capturePredictionInputBaselines, main };
