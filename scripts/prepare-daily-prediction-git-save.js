"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const { createHash } = require("node:crypto");
const {
  execFileSync,
  spawnSync
} = require("node:child_process");
const archiveApi = require(
  "./daily-prediction-source-archive"
);

function git(
  rootDirectory,
  args,
  options = {}
) {
  return execFileSync(
    "git",
    args,
    {
      cwd: rootDirectory,
      encoding: "utf8",
      stdio:
        options.stdio ||
        ["ignore", "pipe", "pipe"]
    }
  );
}

function isTracked(
  rootDirectory,
  relativePath
) {
  const result = spawnSync(
    "git",
    [
      "ls-files",
      "--error-unmatch",
      "--",
      relativePath
    ],
    {
      cwd: rootDirectory,
      encoding: "utf8",
      stdio: "ignore"
    }
  );
  return result.status === 0;
}

function relativeGitPath(
  rootDirectory,
  absolutePath
) {
  return path.relative(
    rootDirectory,
    absolutePath
  ).split(path.sep).join("/");
}

function rawSaveLimitFromEnv(
  env = process.env
) {
  const configured = Number(
    env
      .DAILY_PREDICTION_RAW_SAVE_LIMIT_BYTES ||
    archiveApi
      .DEFAULT_RAW_SAVE_LIMIT_BYTES
  );
  if (
    !Number.isInteger(configured) ||
    configured < 1 ||
    configured >=
      archiveApi.GIT_BLOB_LIMIT_BYTES
  ) {
    throw new Error(
      "日次予想原本のGit保存上限が不正です"
    );
  }
  return configured;
}

function datesFromPaths(paths) {
  return [
    ...new Set(
      (Array.isArray(paths) ? paths : [])
        .map(value =>
          String(value || "")
            .trim()
            .replaceAll("\\", "/")
        )
        .map(value => {
          const match = value.match(
            /^data\/predictions\/(\d{8})\.json$/
          );
          return match?.[1] || "";
        })
        .filter(Boolean)
    )
  ].sort();
}

function outputLines(value) {
  return String(value || "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean);
}

const MATCH_RESULT_ROOT_FIELDS = Object.freeze([
  "resultSummary", "verificationResultSummary", "resultsMatchedAt"
]);
const MATCH_RESULT_ARRAY_FIELDS = Object.freeze(["predictions", "verificationPredictions"]);
const INPUT_BASELINE_VERSION = "prediction-input-baseline-v1";

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value));
}

function predictionInputView(source, date) {
  if (!isPlainObject(source)) {
    throw new Error(`比較する日次予想baseline/原本が不正です：${date}`);
  }
  const input = Object.fromEntries(Object.entries(source).filter(([key]) =>
    !MATCH_RESULT_ROOT_FIELDS.includes(key)
  ));
  for (const name of MATCH_RESULT_ARRAY_FIELDS) {
    if (!Object.hasOwn(source, name)) {
      // matchPredictions materializes only these two missing legacy lists.
      input[name] = [];
    } else if (Array.isArray(source[name])) {
      input[name] = source[name].map(row => {
        if (
          !row || typeof row !== "object" || Array.isArray(row) ||
          ![Object.prototype, null].includes(Object.getPrototypeOf(row))
        ) return row;
        return Object.fromEntries(Object.entries(row).filter(([key]) => key !== "result"));
      });
    }
  }
  return input;
}

// Capture caller-supplied, parsed JSON before matching. The returned small,
// immutable digest retains no source references. This is not provenance or
// freshness proof, and does not validate historical duplicates or identities.
// Hash incrementally: no whole daily clone, projection or canonical JSON text.
function capturePredictionInputBaseline({ source, date }) {
  const targetDate = archiveApi.normalizeDate(date);
  const invalid = () => new Error(`比較する日次予想snapshot入力がJSON形式ではありません：${targetDate}`);
  if (!isPlainObject(source)) throw invalid();
  const hash = createHash("sha256");
  hash.update(`${INPUT_BASELINE_VERSION};${targetDate};`);
  const ancestors = new Set();
  function string(value) {
    // Length is in UTF-16 code units; raw UTF-16LE chunks distinguish lone
    // surrogates from replacement characters, including at chunk boundaries.
    hash.update(`s${value.length}:`);
    for (let offset = 0; offset < value.length; offset += 4096) {
      hash.update(Buffer.from(value.slice(offset, offset + 4096), "utf16le"));
    }
  }
  function visit(value, context = "value") {
    if (value === null) { hash.update("n;"); return; }
    if (typeof value === "string") { string(value); return; }
    if (typeof value === "boolean") { hash.update(value ? "t;" : "f;"); return; }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw invalid();
      hash.update(`d${Object.is(value, -0) ? "-0" : String(value)};`);
      return;
    }
    if (typeof value !== "object" || ancestors.has(value) || Object.getOwnPropertySymbols(value).length) {
      throw invalid();
    }
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (Object.getPrototypeOf(value) !== Array.prototype) throw invalid();
        // Check extra enumerable properties without materializing all array keys.
        for (const key in value) {
          if (Object.hasOwn(value, key) &&
            (!/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length)) throw invalid();
        }
        hash.update(`a${value.length}:[`);
        for (let index = 0; index < value.length; index += 1) {
          const descriptor = Object.getOwnPropertyDescriptor(value, index);
          if (!descriptor?.enumerable || !Object.hasOwn(descriptor, "value")) throw invalid();
          visit(descriptor.value, context === "match-list" ? "match-row" : "value");
        }
        hash.update("]");
        return;
      }
      if (!isPlainObject(value)) throw invalid();
      let keys = Object.keys(value);
      for (const key of keys) {
        if (!Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), "value")) throw invalid();
      }
      if (context === "root") {
        keys = keys.filter(key => !MATCH_RESULT_ROOT_FIELDS.includes(key));
        for (const name of MATCH_RESULT_ARRAY_FIELDS) {
          if (!Object.hasOwn(value, name)) keys.push(name);
        }
      } else if (context === "match-row") {
        keys = keys.filter(key => key !== "result");
      }
      keys.sort();
      // The old projection normalizes only root/direct match-row prototypes.
      const tag = context === "root" || context === "match-row" || Object.getPrototypeOf(value) !== null ? "o" : "p";
      hash.update(`${tag}${keys.length}:{`);
      for (const key of keys) {
        string(key);
        if (context === "root" && MATCH_RESULT_ARRAY_FIELDS.includes(key)) {
          if (!Object.hasOwn(value, key)) hash.update("a0:[]");
          else visit(value[key], "match-list");
        } else visit(value[key]);
      }
      hash.update("}");
    } finally {
      ancestors.delete(value);
    }
  }
  visit(source, "root");
  return Object.freeze({ version: INPUT_BASELINE_VERSION, date: targetDate, sha256: hash.digest("hex") });
}

function assertPredictionInputBaselinePreserved({ snapshot, after, date }) {
  const targetDate = archiveApi.normalizeDate(date);
  if (!isPlainObject(snapshot) || Object.getOwnPropertySymbols(snapshot).length ||
    Object.getOwnPropertyNames(snapshot).length !== 3 ||
    ["version", "date", "sha256"].some(key =>
      !Object.hasOwn(snapshot, key) || !Object.hasOwn(Object.getOwnPropertyDescriptor(snapshot, key), "value")) ||
    snapshot.version !== INPUT_BASELINE_VERSION || snapshot.date !== targetDate ||
    typeof snapshot.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(snapshot.sha256)) {
    throw new Error(`日次予想の比較snapshotが不正です：${targetDate}`);
  }
  if (capturePredictionInputBaseline({ source: after, date: targetDate }).sha256 !== snapshot.sha256) {
    throw new Error(`結果照合前後の予想入力が変わりました：${targetDate}`);
  }
  return { ok: true, date: targetDate };
}

// Compare with a caller-owned, independent snapshot captured before matching.
// This proves preservation relative to that baseline, not its historical validity.
function assertPredictionSourcePreserved({ before, after, date }) {
  if (!isDeepStrictEqual(predictionInputView(before, date), predictionInputView(after, date))) {
    // Do not expose original tickets or a full JSON diff in operational logs.
    throw new Error(`結果照合前後の予想入力が変わりました：${date}`);
  }
  return { ok: true, date };
}

function modifiedPredictionSourceDates(
  rootDirectory = process.cwd()
) {
  const paths = [
    ...outputLines(
      git(
        rootDirectory,
        [
          "diff",
          "--name-only",
          "--",
          "data/predictions"
        ]
      )
    ),
    ...outputLines(
      git(
        rootDirectory,
        [
          "diff",
          "--cached",
          "--name-only",
          "--",
          "data/predictions"
        ]
      )
    ),
    ...outputLines(
      git(
        rootDirectory,
        [
          "ls-files",
          "--others",
          "--exclude-standard",
          "--",
          "data/predictions"
        ]
      )
    )
  ];
  return datesFromPaths(paths);
}

// Artifact checks must leave the prepared stage intact. Stop on new changes
// instead of silently archiving or staging bytes that have not been validated.
function verifyPreparedPredictionGitSave({
  rootDirectory = process.cwd()
} = {}) {
  const options = {
    cwd: rootDirectory,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      GIT_OPTIONAL_LOCKS: "0"
    }
  };
  const tracked = spawnSync(
    "git",
    [
      "diff", "--quiet", "--no-ext-diff", "--no-textconv",
      "--exit-code", "--", "data/predictions"
    ],
    options
  );
  if (tracked.error || ![0, 1].includes(tracked.status)) {
    throw new Error("予想のGit保存準備を照合できません（diff）");
  }
  if (tracked.status === 1) {
    throw new Error("検証後に日次予想の未stage変更があります");
  }

  const untracked = spawnSync(
    "git",
    [
      "ls-files", "--others", "--exclude-standard", "-z",
      "--", "data/predictions"
    ],
    options
  );
  if (untracked.error || untracked.status !== 0) {
    throw new Error("予想のGit保存準備を照合できません（ls-files）");
  }
  if (untracked.stdout.length > 0) {
    throw new Error("検証後に日次予想の未stage新規ファイルがあります");
  }
  return { ok: true };
}

function cleanupRestoredPredictionSources({
  rootDirectory = process.cwd(),
  all = false,
  date = "",
  argv = process.argv.slice(2),
  env = process.env,
  now = new Date()
} = {}) {
  const dates = all
    ? archiveApi.archivedSourceDates(
        rootDirectory
      )
    : [
        date ||
        archiveApi.resolveTargetDate({
          argv,
          env,
          now
        })
      ];

  const cleanupResults = dates.map(
    targetDate => {
      const sourcePath =
        archiveApi.sourcePathFor(
          rootDirectory,
          targetDate
        );
      if (!fs.existsSync(sourcePath)) {
        return {
          date: targetDate,
          status: "source-missing"
        };
      }

      const archivePath =
        archiveApi.archivePathFor(
          rootDirectory,
          targetDate
        );
      const metadataPath =
        archiveApi.metadataPathFor(
          rootDirectory,
          targetDate
        );
      if (
        !fs.existsSync(archivePath) ||
        !fs.existsSync(metadataPath)
      ) {
        throw new Error(
          `復元済み原本のarchiveが不足しています：${targetDate}`
        );
      }

      const metadata =
        archiveApi.validateMetadata(
          JSON.parse(
            fs.readFileSync(
              metadataPath,
              "utf8"
            )
          ),
          targetDate
        );
      if (
        fs.statSync(sourcePath).size !==
          Number(metadata.sourceBytes)
      ) {
        throw new Error(
          `復元後に日次予想原本の容量が変わりました：${targetDate}`
        );
      }

      const rawPath = relativeGitPath(
        rootDirectory,
        sourcePath
      );
      if (isTracked(rootDirectory, rawPath)) {
        git(
          rootDirectory,
          [
            "restore",
            "--worktree",
            "--",
            rawPath
          ]
        );
        return {
          date: targetDate,
          status: "tracked-restored"
        };
      }

      fs.unlinkSync(sourcePath);
      return {
        date: targetDate,
        status: "untracked-removed"
      };
    }
  );

  return {
    dates,
    cleanupResults,
    cleanedCount:
      cleanupResults.filter(result =>
        result.status !== "source-missing"
      ).length
  };
}

function preparePredictionGitSave({
  rootDirectory = process.cwd(),
  all = false,
  date = "",
  argv = process.argv.slice(2),
  env = process.env,
  now = new Date(),
  rawSaveLimitBytes =
    rawSaveLimitFromEnv(env),
  onProgress = null,
  // Keep optional archive details separate from the existing outer observer.
  onArchiveProgress = null,
  sourceBaselines,
  sourceBaselineSnapshots
} = {}) {
  const startedAt = process.hrtime.bigint();
  const progress = (phase, status, details = {}) => {
    if (typeof onProgress === "function") {
      onProgress({
        version: "daily-prediction-git-save-progress-v1",
        phase,
        status,
        ...details,
        elapsedMs: Number(process.hrtime.bigint() - startedAt) / 1e6
      });
    }
  };
  progress("selection", "started");
  const dates = all
    ? modifiedPredictionSourceDates(
        rootDirectory
      )
    : [
        date ||
        archiveApi.resolveTargetDate({
          argv,
          env,
          now
        })
      ];
  progress("selection", "completed", { count: dates.length });
  // Opt-in scope: selected expanded daily raw sources only. Archive/meta-only
  // staged edits are outside this comparison; existing CLI calls do not opt in.
  if (sourceBaselines !== undefined && sourceBaselineSnapshots !== undefined) {
    throw new Error("日次予想の比較baselineとsnapshotは同時に指定できません");
  }
  if (sourceBaselines !== undefined || sourceBaselineSnapshots !== undefined) {
    const baselines = sourceBaselineSnapshots === undefined ? sourceBaselines : sourceBaselineSnapshots;
    if (!isPlainObject(baselines)) {
      throw new Error("日次予想の比較baselineが不正です");
    }
    // Check every selected day before any archive write, Git stage or cleanup.
    for (const date of dates) {
      const targetDate = archiveApi.normalizeDate(date);
      if (!Object.hasOwn(baselines, targetDate)) {
        throw new Error(`日次予想の比較baselineがありません：${targetDate}`);
      }
      let raw;
      try {
        raw = fs.readFileSync(archiveApi.sourcePathFor(rootDirectory, targetDate), "utf8");
      } catch {
        throw new Error(`比較する日次予想原本を読めません：${targetDate}`);
      }
      let after;
      try {
        after = JSON.parse(raw);
      } catch {
        throw new Error(`比較する日次予想原本JSONが不正です：${targetDate}`);
      }
      if (sourceBaselineSnapshots === undefined) {
        assertPredictionSourcePreserved({ before: baselines[targetDate], after, date: targetDate });
      } else {
        assertPredictionInputBaselinePreserved({ snapshot: baselines[targetDate], after, date: targetDate });
      }
    }
  }
  const archiveResults = dates.map(targetDate => {
      progress("archive", "started", { date: targetDate });
      const result = archiveApi.archivePredictionSource({
        rootDirectory,
        date: targetDate,
        rawSaveLimitBytes,
        onProgress: typeof onArchiveProgress === "function"
          ? ({ date: archiveDate, operation, status }) => onArchiveProgress({
              version: "daily-prediction-git-save-progress-v1",
              phase: "archive-detail",
              status,
              date: archiveDate,
              operation,
              elapsedMs: Number(process.hrtime.bigint() - startedAt) / 1e6
            })
          : null
      });
      progress("archive", "completed", {
        date: targetDate,
        resultStatus: result.status,
        reused: result.reused === true,
        sourceBytes: result.sourceBytes,
        archiveBytes: result.archiveBytes
      });
      return result;
  });
  const archivedResults = archiveResults.filter(
    result => result.status === "archived"
  );
  // Only validated archives replace their expanded raw JSON. Do not create
  // temporary raw Git blobs that the reset below would immediately unstage.
  const archivedRawPaths = archivedResults.map(
    result => relativeGitPath(
      rootDirectory,
      result.sourcePath
    )
  );

  progress("stage", "started", { count: dates.length });
  git(
    rootDirectory,
    [
      "add",
      "--",
      "data/predictions",
      ":(exclude)data/predictions/index.json",
      ":(exclude)data/predictions/.*",
      ...archivedRawPaths.map(rawPath =>
        `:(exclude)${rawPath}`
      )
    ]
  );
  progress("stage", "completed", { count: dates.length });

  archivedResults
    .forEach(result => {
      progress("cleanup", "started", { date: result.date });
      const rawPath = relativeGitPath(
        rootDirectory,
        result.sourcePath
      );
      git(
        rootDirectory,
        ["reset", "--no-refresh", "--", rawPath]
      );

      if (
        isTracked(
          rootDirectory,
          rawPath
        )
      ) {
        git(
          rootDirectory,
          [
            "restore",
            "--worktree",
            "--",
            rawPath
          ]
        );
      } else if (
        fs.existsSync(result.sourcePath)
      ) {
        fs.unlinkSync(result.sourcePath);
      }
      progress("cleanup", "completed", { date: result.date });
    });

  return {
    dates,
    archiveResults,
    archivedCount:
      archiveResults.filter(result =>
        result.status === "archived"
      ).length,
    rawGitSafeCount:
      archiveResults.filter(result =>
        result.status === "raw-git-safe"
      ).length,
    missingCount:
      archiveResults.filter(result =>
        result.status === "source-missing"
      ).length
  };
}

// Explicit CLI transfer only: the caller must capture this map before matching.
// The file is read-only and must stay outside the broad predictions Git stage.
// This does not establish capture provenance, freshness or concurrent-writer safety.
function cliBaselineSnapshots(
  argv = process.argv.slice(2),
  rootDirectory = process.cwd()
) {
  const flag = "--baseline-snapshots";
  let inputPath;
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument !== flag && !argument.startsWith(flag + "=")) continue;
    if (inputPath !== undefined) {
      throw new Error("--baseline-snapshots は1回だけ指定してください");
    }
    const value = argument === flag ? argv[++index] : argument.slice(flag.length + 1);
    if (typeof value !== "string" || !value.trim() ||
      (argument === flag && value.startsWith("--"))) {
      throw new Error("--baseline-snapshots に入力JSONファイルを指定してください");
    }
    inputPath = value;
  }
  if (inputPath === undefined) return undefined;
  if (argv.includes("--verify-prepared") || argv.includes("--cleanup-restored")) {
    throw new Error("--baseline-snapshots はverify-prepared/cleanup-restoredと併用できません");
  }
  const contained = (directory, file) => {
    const relative = path.relative(directory, file);
    return relative === "" || (relative !== ".." &&
      !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative));
  };
  const sourceDirectory = path.resolve(archiveApi.predictionDirectory(rootDirectory));
  const file = path.resolve(rootDirectory, inputPath);
  const unsafePath = () => new Error("snapshot入力ファイルは予想のGit保存範囲外に置いてください");
  // A lexical in-tree symlink is itself staged even if its target is outside.
  if (contained(sourceDirectory, file)) throw unsafePath();
  let canonicalFile;
  let canonicalSourceDirectory;
  try {
    canonicalFile = fs.realpathSync(file);
    if (!fs.statSync(canonicalFile).isFile()) throw new Error("not a regular file");
    canonicalSourceDirectory = fs.existsSync(sourceDirectory)
      ? fs.realpathSync(sourceDirectory)
      : path.join(fs.realpathSync(rootDirectory), "data", "predictions");
  } catch {
    throw new Error("snapshot入力ファイルを読めません");
  }
  // Also reject an outside file/directory alias resolving into predictions.
  if (contained(canonicalSourceDirectory, canonicalFile)) throw unsafePath();
  let raw;
  try {
    raw = fs.readFileSync(canonicalFile, "utf8");
  } catch {
    throw new Error("snapshot入力ファイルを読めません");
  }
  let snapshots;
  try {
    snapshots = JSON.parse(raw);
  } catch {
    // Do not expose parser snippets from a caller's input file.
    throw new Error("snapshot入力JSONが不正です");
  }
  if (!isPlainObject(snapshots)) throw new Error("snapshot入力mapが不正です");
  // Selected dates/snapshot fields are checked by the existing save preflight.
  return snapshots;
}

function main() {
  const sourceBaselineSnapshots = cliBaselineSnapshots();
  if (archiveApi.hasFlag("verify-prepared")) {
    verifyPreparedPredictionGitSave();
    console.log("検証済み予想のGit stageを確認（再圧縮なし）");
    return;
  }
  const all = archiveApi.hasFlag("all");
  if (
    archiveApi.hasFlag(
      "cleanup-restored"
    )
  ) {
    const result =
      cleanupRestoredPredictionSources({
        all
      });
    console.log(
      `復元済み日次予想原本を片付け：${result.cleanedCount}件`
    );
    return;
  }
  const reportProgress = record => {
    // Synchronous stderr keeps a start visible before blocking Git/archive work.
    fs.writeSync(2, `${JSON.stringify(record)}\n`);
  };
  const result = preparePredictionGitSave({
    all,
    sourceBaselineSnapshots,
    onProgress: reportProgress,
    onArchiveProgress: reportProgress
  });

  if (!result.archiveResults.length) {
    console.log(
      "変更された日次予想原本はありません"
    );
    return;
  }

  result.archiveResults.forEach(item => {
    if (item.status === "archived") {
      const action = item.reused === true
        ? "日次予想原本archiveを再利用"
        : "日次予想原本を新規圧縮保存";
      console.log(
        `${action}：${item.date}・` +
        `${item.sourceBytes} → ${item.archiveBytes} bytes` +
        "（生JSONはGit commit対象外）"
      );
      return;
    }
    if (item.status === "raw-git-safe") {
      console.log(
        `日次予想原本を通常保存：${item.date}・` +
        `${item.sourceBytes} bytes`
      );
      return;
    }
    console.log(
      `日次予想原本なし：${item.date}`
    );
  });
}

if (require.main === module) {
  main();
}

module.exports = {
  git,
  isTracked,
  relativeGitPath,
  rawSaveLimitFromEnv,
  datesFromPaths,
  outputLines,
  assertPredictionSourcePreserved,
  capturePredictionInputBaseline,
  assertPredictionInputBaselinePreserved,
  modifiedPredictionSourceDates,
  verifyPreparedPredictionGitSave,
  cleanupRestoredPredictionSources,
  preparePredictionGitSave,
  cliBaselineSnapshots,
  main
};
