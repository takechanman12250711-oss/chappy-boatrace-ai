"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const {
  execFileSync,
  spawnSync
} = require("node:child_process");
const archiveApi = require(
  "./daily-prediction-source-archive"
);
const {
  restorePredictionSources
} = require(
  "./restore-daily-prediction-source"
);
const {
  preparePredictionGitSave,
  capturePredictionInputBaseline,
  assertPredictionInputBaselinePreserved,
  cleanupRestoredPredictionSources,
  rawSaveLimitFromEnv
} = require(
  "./prepare-daily-prediction-git-save"
);

function git(rootDirectory, args) {
  return execFileSync(
    "git",
    args,
    {
      cwd: rootDirectory,
      encoding: "utf8"
    }
  );
}

assert.equal(
  archiveApi.getJstDate(
    new Date("2026-08-14T15:30:00.000Z")
  ),
  "20260815"
);
assert.equal(
  archiveApi.resolveTargetDate({
    argv: [],
    env: { COLLECT_DATE: "2026/08/16" },
    now: new Date("2026-08-14T15:30:00.000Z")
  }),
  "20260816"
);
assert.equal(
  rawSaveLimitFromEnv({
    DAILY_PREDICTION_RAW_SAVE_LIMIT_BYTES:
      "2048"
  }),
  2048
);
assert.throws(
  () => rawSaveLimitFromEnv({
    DAILY_PREDICTION_RAW_SAVE_LIMIT_BYTES:
      String(
        archiveApi.GIT_BLOB_LIMIT_BYTES
      )
  }),
  /Git保存上限/
);

const temporaryRoot = fs.mkdtempSync(
  path.join(
    os.tmpdir(),
    "chappy-daily-source-archive-"
  )
);

try {
  const predictionDirectory = path.join(
    temporaryRoot,
    "data",
    "predictions"
  );
  const summaryDirectory = path.join(
    predictionDirectory,
    "summaries"
  );
  fs.mkdirSync(
    summaryDirectory,
    { recursive: true }
  );

  git(temporaryRoot, ["init", "-b", "main"]);
  git(temporaryRoot, [
    "config",
    "user.name",
    "archive-test"
  ]);
  git(temporaryRoot, [
    "config",
    "user.email",
    "archive-test@example.com"
  ]);

  const date = "20260815";
  const sourcePath =
    archiveApi.sourcePathFor(
      temporaryRoot,
      date
    );
  const basePayload = {
    schemaVersion: 3,
    date,
    updatedAt:
      "2026-08-15T08:00:00.000Z",
    runs: [],
    predictions: [],
    verificationPredictions: [],
    shadowV2Predictions: []
  };
  const baseRaw =
    `${JSON.stringify(basePayload)}\n`;
  fs.writeFileSync(
    sourcePath,
    baseRaw,
    "utf8"
  );
  git(temporaryRoot, ["add", "."]);
  git(temporaryRoot, [
    "commit",
    "-m",
    "base prediction source"
  ]);

  const latestPayload = {
    ...basePayload,
    updatedAt:
      "2026-08-15T08:30:00.000Z",
    runs: [{
      runKey: "latest-run",
      checkedAt:
        "2026-08-15T08:30:00.000Z",
      threshold: 70,
      collectionHealth: {
        v2: {
          evaluatedCount: 6,
          readyCount: 1,
          qualifiedCount: 1,
          notReadyCount: 5,
          readinessRate: 16.7,
          missingReasons: [{
            code: "data.exhibitionST",
            label: "6艇の展示ST",
            count: 5
          }]
        }
      }
    }],
    verificationPredictions: [{
      raceKey: "20260815-12-7",
      completeEvidence:
        "展開・コース・ST・展示・残し拾い・当地水面・技量・モーター".repeat(
          500
        )
    }]
  };
  const latestRaw =
    `${JSON.stringify(latestPayload)}\n`;
  assert.ok(
    Buffer.byteLength(latestRaw) > 1024,
    "テスト原本を強制archive閾値より大きくする"
  );
  fs.writeFileSync(
    sourcePath,
    latestRaw,
    "utf8"
  );
  const summaryPath = path.join(
    summaryDirectory,
    `${date}.json`
  );
  fs.writeFileSync(
    summaryPath,
    `${JSON.stringify({
      schemaVersion: 1,
      date,
      runs: [latestPayload.runs[0]],
      predictions: []
    })}\n`,
    "utf8"
  );
  const restoreTemporaryName =
    `.${date}.json.restore-test`;
  fs.writeFileSync(
    path.join(
      predictionDirectory,
      restoreTemporaryName
    ),
    latestRaw,
    "utf8"
  );

  const prepared =
    preparePredictionGitSave({
      rootDirectory: temporaryRoot,
      date,
      rawSaveLimitBytes: 1024,
      argv: [],
      env: {}
    });
  assert.equal(
    prepared.archivedCount,
    1
  );
  assert.equal(
    prepared.rawGitSafeCount,
    0
  );

  const archivePath =
    archiveApi.archivePathFor(
      temporaryRoot,
      date
    );
  const metadataPath =
    archiveApi.metadataPathFor(
      temporaryRoot,
      date
    );
  assert.ok(fs.existsSync(archivePath));
  assert.ok(fs.existsSync(metadataPath));

  const metadata = JSON.parse(
    fs.readFileSync(
      metadataPath,
      "utf8"
    )
  );
  assert.equal(
    metadata.sourceBytes,
    Buffer.byteLength(latestRaw)
  );
  assert.equal(
    metadata.sourceSha256,
    archiveApi.sha256(
      Buffer.from(latestRaw)
    )
  );
  assert.equal(
    zlib.gunzipSync(
      fs.readFileSync(archivePath)
    ).toString("utf8"),
    latestRaw,
    "圧縮正本から全JSON証拠を欠落なく復元できる"
  );

  const staged = git(
    temporaryRoot,
    [
      "diff",
      "--cached",
      "--name-only"
    ]
  ).trim().split("\n").filter(Boolean);
  assert.ok(
    staged.includes(
      `data/predictions/source-archives/${date}.json.gz`
    )
  );
  assert.ok(
    staged.includes(
      `data/predictions/source-archives/${date}.meta.json`
    )
  );
  assert.ok(
    staged.includes(
      `data/predictions/summaries/${date}.json`
    ),
    "最新collectionHealth.v2要約をstagingする"
  );
  assert.ok(
    !staged.includes(
      `data/predictions/${date}.json`
    ),
    "GitHub上限を超える生JSONはcommit対象から外す"
  );
  assert.ok(
    !staged.includes(
      `data/predictions/${restoreTemporaryName}`
    ),
    "原本復元の一時ファイルはcommit対象から外す"
  );
  assert.equal(
    fs.readFileSync(
      sourcePath,
      "utf8"
    ),
    baseRaw,
    "commit前に追跡済み生JSONをHEAD版へ戻して作業ツリーを清潔にする"
  );

  const restored =
    restorePredictionSources({
      rootDirectory: temporaryRoot,
      date,
      argv: [],
      env: {}
    });
  assert.equal(
    restored[0].status,
    "restored"
  );
  assert.equal(
    fs.readFileSync(
      sourcePath,
      "utf8"
    ),
    latestRaw,
    "次回収集前に圧縮正本から最新日次原本を完全復元する"
  );

  const cleanedTracked =
    cleanupRestoredPredictionSources({
      rootDirectory: temporaryRoot,
      date,
      argv: [],
      env: {}
    });
  assert.equal(
    cleanedTracked.cleanedCount,
    1
  );
  assert.equal(
    cleanedTracked.cleanupResults[0].status,
    "tracked-restored"
  );
  assert.equal(
    fs.readFileSync(
      sourcePath,
      "utf8"
    ),
    baseRaw,
    "診断用に復元した追跡済み原本は再圧縮せずGit正本へ戻す"
  );

  restorePredictionSources({
    rootDirectory: temporaryRoot,
    date,
    argv: [],
    env: {}
  });

  const archiveBeforeCorruption =
    fs.readFileSync(archivePath);
  const corrupted = Buffer.from(
    archiveBeforeCorruption
  );
  corrupted[
    corrupted.length - 1
  ] ^= 0xff;
  fs.writeFileSync(
    archivePath,
    corrupted
  );
  assert.throws(
    () => archiveApi.restorePredictionSource({
      rootDirectory: temporaryRoot,
      date
    }),
    /fingerprint/
  );
  fs.writeFileSync(
    archivePath,
    archiveBeforeCorruption
  );

  const untrackedDate = "20260817";
  const untrackedSourcePath =
    archiveApi.sourcePathFor(
      temporaryRoot,
      untrackedDate
    );
  fs.writeFileSync(
    untrackedSourcePath,
    `${JSON.stringify({
      date: untrackedDate,
      evidence: "untracked".repeat(2000)
    })}\n`,
    "utf8"
  );
  archiveApi.archivePredictionSource({
    rootDirectory: temporaryRoot,
    date: untrackedDate,
    rawSaveLimitBytes: 1024
  });
  const cleanedUntracked =
    cleanupRestoredPredictionSources({
      rootDirectory: temporaryRoot,
      date: untrackedDate,
      argv: [],
      env: {}
    });
  assert.equal(
    cleanedUntracked.cleanupResults[0].status,
    "untracked-removed"
  );
  assert.equal(
    fs.existsSync(untrackedSourcePath),
    false,
    "診断用に復元した未追跡原本は既存archiveを再生成せず除去する"
  );

  const safeDate = "20260816";
  const safeSourcePath =
    archiveApi.sourcePathFor(
      temporaryRoot,
      safeDate
    );
  fs.writeFileSync(
    safeSourcePath,
    `${JSON.stringify({
      schemaVersion: 3,
      date: safeDate,
      runs: []
    })}\n`,
    "utf8"
  );
  const staleArchivePath =
    archiveApi.archivePathFor(
      temporaryRoot,
      safeDate
    );
  const staleMetadataPath =
    archiveApi.metadataPathFor(
      temporaryRoot,
      safeDate
    );
  fs.mkdirSync(
    path.dirname(staleArchivePath),
    { recursive: true }
  );
  fs.writeFileSync(
    staleArchivePath,
    "stale",
    "utf8"
  );
  fs.writeFileSync(
    staleMetadataPath,
    "{}\n",
    "utf8"
  );
  const safeResult =
    archiveApi.archivePredictionSource({
      rootDirectory: temporaryRoot,
      date: safeDate,
      rawSaveLimitBytes: 1024
    });
  assert.equal(
    safeResult.status,
    "raw-git-safe"
  );
  assert.equal(
    fs.existsSync(staleArchivePath),
    false,
    "生JSONを通常保存できる場合は古い圧縮正本を残さない"
  );
  assert.equal(
    fs.existsSync(staleMetadataPath),
    false
  );
} finally {
  fs.rmSync(
    temporaryRoot,
    {
      recursive: true,
      force: true
    }
  );
}

// Exercise staged/unstaged/absent raw sources together. Excluding expanded
// raws from add must keep the old reset/restore and archive-repair behavior.
const stagingRoot = fs.mkdtempSync(
  path.join(os.tmpdir(), "chappy-archive-staging-")
);
try {
  const sourcePath = date => archiveApi.sourcePathFor(stagingRoot, date);
  const small = date => `${JSON.stringify({ date, predictions: [] })}\n`;
  const large = date => `${JSON.stringify({
    date,
    predictions: [{ evidence: "preserve".repeat(2000) }]
  })}\n`;
  const write = (date, raw) => fs.writeFileSync(sourcePath(date), raw);
  fs.mkdirSync(path.dirname(sourcePath("20261001")), { recursive: true });
  git(stagingRoot, ["init", "-b", "main"]);
  const trackedDates = [
    "20261001", "20261002", "20261003", "20261006", "20261007", "20261009"
  ];
  trackedDates.forEach(date => write(date, small(date)));
  const indexPath = path.join(stagingRoot, "data/predictions/index.json");
  const hiddenPath = path.join(stagingRoot, "data/predictions/.hidden");
  fs.writeFileSync(indexPath, "frozen index\n");
  fs.writeFileSync(hiddenPath, "hidden file\n");
  git(stagingRoot, ["add", "."]);
  git(stagingRoot, [
    "-c", "user.name=archive-test", "-c", "user.email=archive@example.invalid",
    "commit", "-qm", "base sources"
  ]);
  const largeDates = [
    "20261001", "20261002", "20261003", "20261004", "20261005", "20261009"
  ];
  largeDates.forEach(date => write(date, large(date)));
  git(stagingRoot, ["add", "data/predictions/20261002.json", "data/predictions/20261005.json"]);
  git(stagingRoot, ["rm", "--cached", "-f", "data/predictions/20261003.json"]);
  fs.unlinkSync(sourcePath("20261006"));
  write("20261007", small("20261007").replace("[]", "[1]"));
  write("20261008", small("20261008"));
  archiveApi.archivePredictionSource({
    rootDirectory: stagingRoot, date: "20261009", rawSaveLimitBytes: 1024
  });
  fs.writeFileSync(archiveApi.archivePathFor(stagingRoot, "20261009"), "corrupt archive");
  fs.writeFileSync(indexPath, "must remain unstaged\n");
  fs.writeFileSync(hiddenPath, "must remain unstaged\n");
  const rawBlob = git(stagingRoot, [
    "hash-object", "data/predictions/20261001.json"
  ]).trim();

  const prepared = preparePredictionGitSave({
    rootDirectory: stagingRoot, all: true, rawSaveLimitBytes: 1024
  });
  assert.equal(prepared.archivedCount, 6);
  assert.equal(prepared.rawGitSafeCount, 2);
  assert.equal(prepared.missingCount, 1);
  for (const date of largeDates) {
    assert.equal(
      zlib.gunzipSync(fs.readFileSync(archiveApi.archivePathFor(stagingRoot, date))).toString("utf8"),
      large(date),
      `archive preserves every raw byte: ${date}`
    );
    if (trackedDates.includes(date)) {
      assert.equal(fs.readFileSync(sourcePath(date), "utf8"), small(date));
    } else {
      assert.equal(fs.existsSync(sourcePath(date)), false);
    }
  }
  assert.equal(prepared.archiveResults.find(result => result.date === "20261009").reused, false);
  const stagedPaths = git(stagingRoot, ["diff", "--cached", "--name-only"])
    .trim().split("\n").sort();
  assert.deepEqual(stagedPaths, [
    "data/predictions/20261006.json",
    "data/predictions/20261007.json",
    "data/predictions/20261008.json",
    ...largeDates.flatMap(date => [
      `data/predictions/source-archives/${date}.json.gz`,
      `data/predictions/source-archives/${date}.meta.json`
    ])
  ].sort());
  assert.equal(git(stagingRoot, ["show", ":data/predictions/index.json"]), "frozen index\n");
  assert.equal(git(stagingRoot, ["show", ":data/predictions/.hidden"]), "hidden file\n");
  assert.throws(
    () => execFileSync("git", ["cat-file", "-e", rawBlob], { cwd: stagingRoot, stdio: "pipe" }),
    "validated expanded raw must never be written as a temporary Git blob"
  );

  // A one-date save excludes only that successfully archived date. Other raw
  // paths retain the pre-existing broad-add behavior, even if they are large.
  write("20261010", large("20261010"));
  write("20261011", large("20261011"));
  preparePredictionGitSave({
    rootDirectory: stagingRoot, date: "20261010", rawSaveLimitBytes: 1024
  });
  assert.equal(fs.existsSync(sourcePath("20261010")), false);
  assert.equal(git(stagingRoot, ["show", ":data/predictions/20261011.json"]), large("20261011"));

  const indexBeforeInvalid = git(stagingRoot, ["ls-files", "-s"]);
  write("20261012", "invalid JSON");
  assert.throws(() => preparePredictionGitSave({
    rootDirectory: stagingRoot, date: "20261012", rawSaveLimitBytes: 1024
  }));
  assert.equal(git(stagingRoot, ["ls-files", "-s"]), indexBeforeInvalid);
} finally {
  fs.rmSync(stagingRoot, { recursive: true, force: true });
}

// The real CLI must distinguish new compression from reusing the same archive,
// while preserving the archive bytes, metadata and prepared Git stage.
const cliRoot = fs.mkdtempSync(
  path.join(os.tmpdir(), "chappy-archive-cli-")
);
try {
  const date = "20300101";
  const raw = Buffer.from(`${JSON.stringify({
    date, predictions: [{ evidence: "small-fixture".repeat(150) }]
  })}\n`);
  const sourcePath = archiveApi.sourcePathFor(cliRoot, date);
  const archivePath = archiveApi.archivePathFor(cliRoot, date);
  const metadataPath = archiveApi.metadataPathFor(cliRoot, date);
  fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
  git(cliRoot, ["init", "-b", "main"]);
  git(cliRoot, [
    "-c", "user.name=archive-test", "-c", "user.email=archive@example.invalid",
    "commit", "--allow-empty", "-qm", "CLI fixture"
  ]);
  const progressVersion = "daily-prediction-git-save-progress-v1";
  const detailOperations = [
    "source-read", "source-json", "source-sha256", "reuse-metadata",
    "reuse-archive-read", "reuse-archive-sha256", "gzip", "metadata-build",
    "archive-write", "metadata-write"
  ];
  const detailPhases = operations => operations.flatMap(operation => [
    [operation, "started"], [operation, "completed"]
  ]);
  const readProgress = result => {
    const records = result.stderr.split(/\r?\n/)
      .filter(line => line.startsWith(`{"version":"${progressVersion}"`))
      .map(line => JSON.parse(line));
    let previousElapsed = 0;
    for (const record of records) {
      assert.equal(record.version, progressVersion);
      assert.ok(Number.isFinite(record.elapsedMs) && record.elapsedMs >= previousElapsed);
      previousElapsed = record.elapsedMs;
      if (record.phase === "archive-detail") {
        assert.deepEqual(Object.keys(record).sort(), [
          "date", "elapsedMs", "operation", "phase", "status", "version"
        ]);
        assert.match(record.date, /^\d{8}$/);
        assert.ok(detailOperations.includes(record.operation));
        assert.ok(["started", "completed"].includes(record.status));
      } else {
        assert.ok(Object.keys(record).every(key => [
          "version", "phase", "status", "elapsedMs", "date", "count",
          "resultStatus", "reused", "sourceBytes", "archiveBytes"
        ].includes(key)), "outer progress keeps its bounded diagnostics");
      }
    }
    const details = records.filter(record => record.phase === "archive-detail");
    assert.ok(details.length <= 20, "one synthetic day has at most 20 detail events");
    return {
      outer: records.filter(record => record.phase !== "archive-detail"),
      details: details.map(record => [record.operation, record.status])
    };
  };
  const phases = records => records.map(record => [record.phase, record.status]);
  const completedPhases = [
    ["selection", "started"], ["selection", "completed"],
    ["archive", "started"], ["archive", "completed"],
    ["stage", "started"], ["stage", "completed"],
    ["cleanup", "started"], ["cleanup", "completed"]
  ];
  const runCli = (cwd = cliRoot) => spawnSync(process.execPath, [
    path.join(__dirname, "prepare-daily-prediction-git-save.js"), "--all"
  ], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, DAILY_PREDICTION_RAW_SAVE_LIMIT_BYTES: "1024" }
  });

  fs.writeFileSync(sourcePath, raw);
  const createdRun = runCli();
  assert.equal(createdRun.status, 0, createdRun.stderr);
  const { outer: createdProgress, details: createdDetails } = readProgress(createdRun);
  assert.deepEqual(createdDetails, detailPhases([
    "source-read", "source-json", "source-sha256", "gzip", "metadata-build",
    "archive-write", "metadata-write"
  ]), "new compression exposes every required operation in order");
  assert.deepEqual(phases(createdProgress), completedPhases,
    "CLI exposes each completed boundary before returning its final summary");
  assert.equal(createdProgress[1].count, 1);
  assert.equal(createdProgress[2].date, date);
  assert.equal(createdProgress[3].resultStatus, "archived");
  assert.equal(createdProgress[3].reused, false);
  assert.equal(createdProgress[3].sourceBytes, raw.length);
  assert.equal(createdProgress[6].date, date);
  const created = createdRun.stdout;
  assert.match(created, /日次予想原本を新規圧縮保存：20300101・2002 → \d+ bytes/);
  assert.doesNotMatch(created, /再利用/);
  const archiveBytes = fs.readFileSync(archivePath);
  const metadataBytes = fs.readFileSync(metadataPath);
  assert.deepEqual(zlib.gunzipSync(archiveBytes), raw);
  assert.equal(fs.existsSync(sourcePath), false);
  const staged = git(cliRoot, ["ls-files", "-s"]);
  assert.deepEqual(git(cliRoot, ["diff", "--cached", "--name-only"])
    .trim().split("\n").sort(), [
    `data/predictions/source-archives/${date}.json.gz`,
    `data/predictions/source-archives/${date}.meta.json`
  ]);

  fs.writeFileSync(sourcePath, raw);
  const reusedRun = runCli();
  assert.equal(reusedRun.status, 0, reusedRun.stderr);
  const { outer: reusedProgress, details: reusedDetails } = readProgress(reusedRun);
  assert.deepEqual(reusedDetails, detailPhases([
    "source-read", "source-json", "source-sha256", "reuse-metadata",
    "reuse-archive-read", "reuse-archive-sha256"
  ]), "reuse exposes checks without compression or writes");
  assert.deepEqual(phases(reusedProgress), completedPhases);
  assert.equal(reusedProgress[3].reused, true);
  const reused = reusedRun.stdout;
  assert.match(reused, /日次予想原本archiveを再利用：20300101・2002 → \d+ bytes/);
  assert.doesNotMatch(reused, /新規圧縮保存/);
  assert.deepEqual(fs.readFileSync(archivePath), archiveBytes);
  assert.deepEqual(fs.readFileSync(metadataPath), metadataBytes);
  assert.equal(git(cliRoot, ["ls-files", "-s"]), staged);
  assert.equal(fs.existsSync(sourcePath), false);
  const emptyRun = runCli();
  assert.equal(emptyRun.status, 0, emptyRun.stderr);
  const { outer: emptyProgress, details: emptyDetails } = readProgress(emptyRun);
  assert.deepEqual(emptyDetails, [], "empty selection has no archive operations");
  assert.deepEqual(phases(emptyProgress), [
    ["selection", "started"], ["selection", "completed"],
    ["stage", "started"], ["stage", "completed"]
  ]);
  assert.equal(emptyProgress[1].count, 0);
  assert.equal(emptyRun.stdout, "変更された日次予想原本はありません\n");

  const invalidPath = archiveApi.sourcePathFor(cliRoot, "20300102");
  fs.writeFileSync(invalidPath, "invalid synthetic JSON");
  const invalidRun = runCli();
  assert.notEqual(invalidRun.status, 0);
  assert.deepEqual(readProgress(invalidRun).details, [
    ["source-read", "started"], ["source-read", "completed"], ["source-json", "started"]
  ], "invalid JSON stops before hashes or writes");
  assert.deepEqual(phases(readProgress(invalidRun).outer), [
    ["selection", "started"], ["selection", "completed"], ["archive", "started"]
  ], "failed archive has no completion or later stage events");
  assert.equal(readProgress(invalidRun).outer.at(-1).date, "20300102");
  assert.equal(fs.readFileSync(invalidPath, "utf8"), "invalid synthetic JSON");
  assert.equal(git(cliRoot, ["ls-files", "-s"]), staged);
  fs.unlinkSync(invalidPath);

  const smallPath = archiveApi.sourcePathFor(cliRoot, "20300103");
  const smallRaw = "{\"date\":\"20300103\",\"predictions\":[]}\n";
  fs.writeFileSync(smallPath, smallRaw);
  const lockPath = path.join(cliRoot, ".git", "index.lock");
  fs.writeFileSync(lockPath, "synthetic lock owned by this fixture\n");
  let lockedRun;
  try { lockedRun = runCli(); }
  finally { fs.unlinkSync(lockPath); }
  assert.notEqual(lockedRun.status, 0);
  assert.match(lockedRun.stderr, /index\.lock/);
  assert.deepEqual(readProgress(lockedRun).details, detailPhases([
    "source-read", "source-json"
  ]), "raw-safe source is checked before the failed Git stage");
  assert.deepEqual(phases(readProgress(lockedRun).outer), [
    ["selection", "started"], ["selection", "completed"],
    ["archive", "started"], ["archive", "completed"], ["stage", "started"]
  ], "failed stage has no completion or cleanup events");
  assert.equal(fs.readFileSync(smallPath, "utf8"), smallRaw);
  assert.equal(git(cliRoot, ["ls-files", "-s"]), staged);

  const outsideGit = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-prepare-outside-git-"));
  try {
    const selectionRun = runCli(outsideGit);
    assert.notEqual(selectionRun.status, 0);
    assert.deepEqual(readProgress(selectionRun).details, []);
    assert.deepEqual(phases(readProgress(selectionRun).outer), [["selection", "started"]],
      "failed Git selection emits no completion or subsequent phase");
  } finally { fs.rmSync(outsideGit, { recursive: true, force: true }); }

  const silentRun = spawnSync(process.execPath, ["-e",
    `require(${JSON.stringify(path.join(__dirname, "prepare-daily-prediction-git-save.js"))})` +
    `.preparePredictionGitSave({all:true,rawSaveLimitBytes:1024})`
  ], { cwd: cliRoot, encoding: "utf8" });
  assert.equal(silentRun.status, 0, silentRun.stderr);
  assert.equal(silentRun.stdout, "");
  assert.equal(silentRun.stderr, "", "library defaults to no progress output");
  const stageBeforeObserver = git(cliRoot, ["ls-files", "-s"]);
  const observed = [];
  const observedResult = preparePredictionGitSave({
    rootDirectory: cliRoot, all: true, rawSaveLimitBytes: 1024,
    onProgress: record => observed.push(record)
  });
  assert.deepEqual(observedResult.dates, ["20300103"]);
  assert.deepEqual(phases(observed), [
    ["selection", "started"], ["selection", "completed"],
    ["archive", "started"], ["archive", "completed"],
    ["stage", "started"], ["stage", "completed"]
  ]);
  assert.equal(git(cliRoot, ["ls-files", "-s"]), stageBeforeObserver);
  assert.equal(fs.readFileSync(smallPath, "utf8"), smallRaw);
  assert.deepEqual(fs.readFileSync(archivePath), archiveBytes);
  assert.deepEqual(fs.readFileSync(metadataPath), metadataBytes);
  console.log("prepare progress fixtures: passed (stderr boundaries, failures, silent library, unchanged bytes/stage)");
  console.log("archive CLI fixtures: passed (new compression, reuse, unchanged bytes/stage)");
} finally {
  fs.rmSync(cliRoot, { recursive: true, force: true });
}

// Archive details are opt-in, synchronous and independent of outer progress.
// Use only small synthetic sources to cover fallback and observer failures.
const operationRoot = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-archive-operations-"));
try {
  const date = "20300105";
  const generatedAt = "2030-01-06T00:00:00.000Z";
  const sourcePath = archiveApi.sourcePathFor(operationRoot, date);
  const archivePath = archiveApi.archivePathFor(operationRoot, date);
  const metadataPath = archiveApi.metadataPathFor(operationRoot, date);
  const raw = JSON.stringify({ date, predictions: [{ evidence: "private-synthetic-source" }] }) + "\n";
  fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
  git(operationRoot, ["init", "-b", "main"]);
  git(operationRoot, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid",
    "commit", "--allow-empty", "-qm", "operation fixture"]);
  fs.writeFileSync(path.join(operationRoot, "unrelated.txt"), "preexisting stage\n");
  git(operationRoot, ["add", "--", "unrelated.txt"]);

  const save = onProgress => archiveApi.archivePredictionSource({
    rootDirectory: operationRoot, date, rawSaveLimitBytes: 1, generatedAt, onProgress
  });
  const resetPair = () => {
    fs.writeFileSync(sourcePath, raw);
    fs.rmSync(archivePath, { force: true });
    fs.rmSync(metadataPath, { force: true });
    save();
  };
  const snapshot = () => {
    const files = {};
    const walk = directory => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        if (entry.name === ".git") continue;
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(file);
        else files[path.relative(operationRoot, file)] = fs.readFileSync(file).toString("base64");
      }
    };
    walk(operationRoot);
    return { files, stage: git(operationRoot, ["ls-files", "-s"]) };
  };
  const observedSave = () => {
    const events = [];
    const result = save(record => events.push(record));
    assert.ok(events.length <= 20, "archive details have a fixed per-day limit");
    for (const event of events) {
      assert.deepEqual(Object.keys(event).sort(), ["date", "operation", "status"]);
      assert.equal(event.date, date);
      assert.ok(["started", "completed"].includes(event.status));
    }
    return { result, starts: events.filter(event => event.status === "started").map(event => event.operation) };
  };

  resetPair();
  fs.writeFileSync(metadataPath, "invalid synthetic metadata");
  let observed = observedSave();
  assert.equal(observed.result.reused, false);
  assert.deepEqual(observed.starts, ["source-read", "source-json", "source-sha256",
    "reuse-metadata", "gzip", "metadata-build", "archive-write", "metadata-write"]);
  const corruptArchive = fs.readFileSync(archivePath);
  corruptArchive[corruptArchive.length - 1] ^= 1;
  fs.writeFileSync(archivePath, corruptArchive);
  observed = observedSave();
  assert.equal(observed.result.reused, false);
  assert.deepEqual(observed.starts, ["source-read", "source-json", "source-sha256",
    "reuse-metadata", "reuse-archive-read", "reuse-archive-sha256", "gzip",
    "metadata-build", "archive-write", "metadata-write"]);
  const changedRaw = JSON.stringify({ date, predictions: [{ evidence: "changed synthetic source" }] }) + "\n";
  fs.writeFileSync(sourcePath, changedRaw);
  observed = observedSave();
  assert.equal(observed.result.reused, false);
  assert.ok(!observed.starts.includes("reuse-archive-sha256"),
    "source mismatch keeps the existing short-circuit before the gzip hash");
  assert.deepEqual(zlib.gunzipSync(fs.readFileSync(archivePath)), Buffer.from(changedRaw));

  resetPair();
  for (const operation of ["reuse-metadata", "reuse-archive-read", "reuse-archive-sha256"]) {
    for (const status of ["started", "completed"]) {
      for (const failure of [new Error("synthetic observer failure"), undefined, null, false, 0]) {
        const before = snapshot();
        const outer = [];
        const details = [];
        const originalGzip = zlib.gzipSync;
        let gzipCalls = 0;
        let threw = false;
        zlib.gzipSync = (...args) => { gzipCalls += 1; return originalGzip(...args); };
        try {
          preparePredictionGitSave({
            rootDirectory: operationRoot, all: true, rawSaveLimitBytes: 1,
            onProgress: record => outer.push(record),
            onArchiveProgress: record => {
              details.push(record);
              if (record.operation === operation && record.status === status) throw failure;
            }
          });
        } catch (error) {
          threw = true;
          assert.ok(Object.is(error, failure), "observer throw identity is preserved, including falsy values");
        } finally {
          zlib.gzipSync = originalGzip;
        }
        assert.ok(threw);
        assert.equal(gzipCalls, 0, "observer failure never becomes a reuse fallback");
        assert.deepEqual(snapshot(), before, "observer failure preserves all files and the Git stage");
        assert.deepEqual(outer.map(record => [record.phase, record.status]), [
          ["selection", "started"], ["selection", "completed"], ["archive", "started"]
        ], "observer failure does not complete archive or enter stage/cleanup");
        assert.deepEqual([details.at(-1).operation, details.at(-1).status], [operation, status]);
      }
    }
  }

  for (const status of ["started", "completed"]) {
    resetPair();
    fs.writeFileSync(sourcePath, changedRaw);
    const before = snapshot();
    const failure = new Error("synthetic first-write observer failure");
    const outer = [];
    assert.throws(() => preparePredictionGitSave({
      rootDirectory: operationRoot, all: true, rawSaveLimitBytes: 1,
      onProgress: record => outer.push(record),
      onArchiveProgress: record => {
        if (record.operation === "archive-write" && record.status === status) throw failure;
      }
    }), error => error === failure);
    const after = snapshot();
    assert.equal(after.stage, before.stage, "first-write observer failure never stages");
    if (status === "started") assert.deepEqual(after, before);
    else {
      assert.notEqual(after.files[path.relative(operationRoot, archivePath)], before.files[path.relative(operationRoot, archivePath)]);
      assert.deepEqual(zlib.gunzipSync(fs.readFileSync(archivePath)), Buffer.from(changedRaw));
      assert.equal(after.files[path.relative(operationRoot, metadataPath)], before.files[path.relative(operationRoot, metadataPath)],
        "archive replacement still precedes metadata replacement");
      assert.equal(fs.readFileSync(sourcePath, "utf8"), changedRaw, "raw source has not been cleaned");
    }
    assert.deepEqual(outer.map(record => [record.phase, record.status]), [
      ["selection", "started"], ["selection", "completed"], ["archive", "started"]
    ]);
  }

  resetPair();
  const normalOuter = [];
  preparePredictionGitSave({ rootDirectory: operationRoot, date, rawSaveLimitBytes: 1,
    onProgress: record => normalOuter.push(record) });
  const normalFiles = snapshot();
  fs.writeFileSync(sourcePath, raw);
  const legacyDate = "/-".repeat(1000) + "2030/01-05";
  const legacyOuter = [];
  const legacyDetails = [];
  preparePredictionGitSave({ rootDirectory: operationRoot, date: legacyDate, rawSaveLimitBytes: 1,
    onProgress: record => legacyOuter.push(record), onArchiveProgress: record => legacyDetails.push(record) });
  assert.deepEqual(snapshot(), normalFiles, "legacy date spelling saves the same file and stage bytes");
  const stableOuter = records => records.map(({ elapsedMs, date: eventDate, ...record }) => ({
    ...record, ...(eventDate === undefined ? {} : { date: eventDate === legacyDate ? date : eventDate })
  }));
  assert.deepEqual(stableOuter(legacyOuter), stableOuter(normalOuter), "legacy date keeps every existing outer event");
  assert.ok(legacyOuter.some(record => record.phase === "archive" && record.date === legacyDate),
    "existing outer date remains unchanged for library callers");
  assert.equal(legacyDetails.length, 12);
  assert.ok(legacyDetails.every(record => record.date === date), "new detail dates use the already-normalized eight digits");
  assert.ok(!JSON.stringify(legacyDetails).includes("private-synthetic-source"));
  assert.ok(!JSON.stringify(legacyDetails).includes(operationRoot));
  console.log("archive operation progress fixtures: passed (fallbacks, 30 falsy/error observers, partial writes, bounded legacy date)");
} finally {
  fs.rmSync(operationRoot, { recursive: true, force: true });
}

const repositoryRoot = path.resolve(
  __dirname,
  ".."
);
const workflowFiles = [
  "collect-predictions.yml",
  "collect-frame-rise-fall-shadow-ab.yml",
  "collect-results.yml",
  "build-learning-analysis-pipeline.yml"
].map(name => ({
  name,
  source: fs.readFileSync(
    path.join(
      repositoryRoot,
      ".github",
      "workflows",
      name
    ),
    "utf8"
  )
}));

workflowFiles.forEach(({ name, source }) => {
  assert.ok(
    source.includes(
      "node scripts/restore-daily-prediction-source.js"
    ),
    `${name}は処理前に圧縮正本を復元する`
  );
  if (name !== "build-learning-analysis-pipeline.yml") {
    assert.ok(
      source.includes(
        "node scripts/prepare-daily-prediction-git-save.js"
      ),
      `${name}は保存前にGit上限対応を行う`
    );
  }
});
assert.ok(
  workflowFiles.find(item =>
    item.name === "collect-results.yml"
  ).source.includes(
    "node scripts/restore-daily-prediction-source.js --all"
  ),
  "結果収集は複数日の日次原本を復元する"
);
assert.ok(
  workflowFiles.find(item =>
    item.name === "build-learning-analysis-pipeline.yml"
  ).source.includes("git push origin main") === false,
  "結果後の学習集計はread-only検証として重複保存しない"
);

// Rebuild the artifact from canonical archives without expanded source writes.
// Only tiny synthetic dates are used; requiring the artifact gate must not run
// the repository's full-data CLI.
const reportBuilder = require("./build-practical-priority-shadow-report");
const reportApi = require("../js/practical-priority-shadow-report");
const priorityApi = require("../js/practical-priority-shadow");
const artifactGate = require("./test-practical-priority-shadow-artifact");
const artifactRoot = fs.mkdtempSync(
  path.join(os.tmpdir(), "chappy-read-only-priority-artifact-")
);
try {
  const predictionDirectory = archiveApi.predictionDirectory(artifactRoot);
  const resultDirectory = path.join(artifactRoot, "data", "results");
  const reportPath = path.join(
    artifactRoot, "data", "stats", "practical-priority-shadow-report.json"
  );
  fs.mkdirSync(predictionDirectory, { recursive: true });
  fs.mkdirSync(resultDirectory, { recursive: true });
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  const dates = ["20260812", "20260815", "20260816", "20260817"];
  assert.ok(dates[0] < reportApi.CONTRACT_START_DATE);
  const generatedAt = "2026-08-18T01:02:03.000Z";
  const row = (date, raceNo) => {
    const day = date.slice(0, 4) + "-" + date.slice(4, 6) + "-" + date.slice(6);
    return {
      raceKey: date + "-01-" + raceNo,
      date,
      deadlineAt: day + "T12:00:00.000Z",
      selectedAt: day + "T11:00:00.000Z",
      practicalPriorityShadow: {
        eligible: true,
        logicFingerprint: priorityApi.LOGIC_FINGERPRINT,
        cohortContractFingerprint: reportApi.CONTRACT_FINGERPRINT,
        sourceSelectionFingerprint: reportApi.REGISTERED_CONTRACT.sourceSelectionFingerprint,
        capturedAt: day + "T11:00:00.000Z",
        sourceCommit: "a".repeat(40),
        baseTickets: ["1-2-3"],
        shadowTickets: ["1-3-2"],
        replacement: {
          addedTicket: "1-3-2", removedTicket: "1-2-3",
          addedPriorityScore: 80, removedPriorityScore: 70
        }
      }
    };
  };
  const payload = (date, raceNo = 1) => ({
    date, predictions: [row(date, raceNo)], verificationPredictions: []
  });
  const raw = value => JSON.stringify(value) + "\n";
  const rawSources = new Map();
  for (const date of dates) {
    const data = payload(date);
    if (date === dates[1]) {
      // A selected record still wins over a verification record with the same
      // race key; a distinct verification record remains in the cohort.
      data.verificationPredictions = [
        { ...row(date, 1), practicalPriorityShadow: { eligible: false } },
        row(date, 2)
      ];
    }
    rawSources.set(date, raw(data));
    fs.writeFileSync(archiveApi.sourcePathFor(artifactRoot, date), rawSources.get(date));
    if (date !== dates[3]) {
      archiveApi.archivePredictionSource({
        rootDirectory: artifactRoot, date, rawSaveLimitBytes: 1,
        generatedAt
      });
    }
  }
  fs.writeFileSync(path.join(resultDirectory, dates[1] + ".json"), raw({
    date: dates[1],
    races: [{
      date: dates[1], jcd: "01", raceNo: 1,
      resultAvailable: true, status: "finished",
      trifecta: { combination: "1-2-3", payout: 1230 }
    }, {
      date: dates[1], jcd: "01", raceNo: 2, void: true
    }]
  }));

  // Build the same expected report using the previous restore-all -> raw
  // builder path, then recreate stale/absent expanded raws before the new gate.
  restorePredictionSources({ rootDirectory: artifactRoot, all: true });
  const expected = {
    generatedAt,
    ...reportApi.build(reportBuilder.predictionRows({
      predictionDirectory, resultDirectory
    }))
  };
  assert.equal(expected.cohortCount, 4);
  assert.equal(expected.metrics.baseReturn, 1230);
  assert.equal(expected.metrics.voidCount, 1);
  fs.writeFileSync(reportPath, raw(expected));
  const staleRaw = raw(payload(dates[1], 9));
  fs.writeFileSync(archiveApi.sourcePathFor(artifactRoot, dates[1]), staleRaw);
  fs.unlinkSync(archiveApi.sourcePathFor(artifactRoot, dates[2]));

  const snapshot = (rootDirectory = artifactRoot) => {
    const files = {};
    const visit = directory => {
      for (const name of fs.readdirSync(directory).sort()) {
        const file = path.join(directory, name);
        if (fs.statSync(file).isDirectory()) visit(file);
        else files[path.relative(rootDirectory, file)] =
          fs.readFileSync(file).toString("base64");
      }
    };
    visit(rootDirectory);
    return files;
  };
  const readOnly = (operation, rootDirectory = artifactRoot) => {
    const before = snapshot(rootDirectory);
    const originalWrite = fs.writeFileSync;
    const originalRename = fs.renameSync;
    let writes = 0;
    const rejectWrite = () => {
      writes += 1;
      throw new Error("artifact gate must not write prediction sources");
    };
    fs.writeFileSync = rejectWrite;
    fs.renameSync = rejectWrite;
    try { return operation(); }
    finally {
      fs.writeFileSync = originalWrite;
      fs.renameSync = originalRename;
      assert.equal(writes, 0, "artifact gate never writes even temporary sources");
      assert.deepEqual(snapshot(rootDirectory), before, "all input/report bytes are unchanged");
    }
  };

  const archiveReads = [];
  const parsedCounts = new Map();
  const originalParse = JSON.parse;
  JSON.parse = function(value, ...rest) {
    const text = String(value);
    if ([...rawSources.values()].includes(text)) {
      parsedCounts.set(text, (parsedCounts.get(text) || 0) + 1);
    }
    return originalParse.call(this, value, ...rest);
  };
  let rebuilt;
  try {
    rebuilt = readOnly(() => artifactGate.verifyArtifact({
      rootDirectory: artifactRoot,
      readArchive(options) {
        archiveReads.push(options.date);
        return archiveApi.readPredictionSourceArchive(options);
      }
    }));
  } finally { JSON.parse = originalParse; }
  assert.deepEqual(rebuilt, expected);
  assert.equal(rebuilt.generatedAt, generatedAt);
  assert.deepEqual(archiveReads, dates.slice(0, 3), "all archives, including pre-contract, read once");
  for (const date of dates) {
    assert.equal(parsedCounts.get(rawSources.get(date)), 1, "parse each canonical date only once: " + date);
  }
  assert.equal(fs.readFileSync(archiveApi.sourcePathFor(artifactRoot, dates[1]), "utf8"), staleRaw);
  assert.equal(fs.existsSync(archiveApi.sourcePathFor(artifactRoot, dates[2])), false);

  const badDate = dates[1];
  const archivePath = archiveApi.archivePathFor(artifactRoot, badDate);
  const metadataPath = archiveApi.metadataPathFor(artifactRoot, badDate);
  const validArchive = fs.readFileSync(archivePath);
  const validMetadata = fs.readFileSync(metadataPath);
  const expectGateFailure = expression => assert.throws(
    () => readOnly(() => artifactGate.verifyArtifact({ rootDirectory: artifactRoot })),
    expression
  );

  // The read helper and old restore keep their precise output separation.
  const source = readOnly(() => archiveApi.readPredictionSourceArchive({
    rootDirectory: artifactRoot, date: badDate
  }));
  assert.equal(source.status, "archive-read");
  assert.equal(source.raw.toString("utf8"), rawSources.get(badDate));
  const restored = archiveApi.restorePredictionSource({
    rootDirectory: artifactRoot, date: badDate
  });
  assert.equal(restored.status, "restored");
  assert.equal(Object.hasOwn(restored, "raw"), false);
  assert.equal(Object.hasOwn(restored, "parsed"), false);
  fs.writeFileSync(archiveApi.sourcePathFor(artifactRoot, badDate), staleRaw);

  const corrupted = Buffer.from(validArchive);
  corrupted[corrupted.length - 1] ^= 0xff;
  fs.writeFileSync(archivePath, corrupted);
  expectGateFailure(/fingerprint/); // valid expanded raw must never be a fallback
  fs.writeFileSync(archivePath, validArchive);

  const metadata = JSON.parse(validMetadata.toString("utf8"));
  fs.writeFileSync(metadataPath, raw({ ...metadata, schemaVersion: 2 }));
  expectGateFailure(/metadata/);
  fs.writeFileSync(metadataPath, raw({ ...metadata, sourceSha256: "0".repeat(64) }));
  expectGateFailure(/fingerprint/);
  fs.writeFileSync(metadataPath, validMetadata);

  const olderPath = archiveApi.archivePathFor(artifactRoot, dates[0]);
  const olderArchive = fs.readFileSync(olderPath);
  fs.writeFileSync(olderPath, Buffer.from("broken pre-contract archive"));
  expectGateFailure(/fingerprint/);
  fs.writeFileSync(olderPath, olderArchive);

  fs.unlinkSync(archivePath);
  expectGateFailure(/構成ファイル/);
  fs.writeFileSync(archivePath, validArchive);

  const invalidRaw = Buffer.from("not valid JSON\n");
  const invalidArchive = zlib.gzipSync(invalidRaw);
  fs.writeFileSync(archivePath, invalidArchive);
  fs.writeFileSync(metadataPath, raw(archiveApi.metadataFor({
    date: badDate, raw: invalidRaw, archive: invalidArchive, parsed: {}, generatedAt
  })));
  expectGateFailure(/JSONが不正/);
  fs.writeFileSync(archivePath, validArchive);
  fs.writeFileSync(metadataPath, validMetadata);

  const rawOnlyPath = archiveApi.sourcePathFor(artifactRoot, dates[3]);
  fs.writeFileSync(rawOnlyPath, "broken raw-only JSON");
  expectGateFailure(/JSON|Unexpected token/);
  fs.writeFileSync(rawOnlyPath, rawSources.get(dates[3]));

  fs.writeFileSync(reportPath, raw({
    ...expected, metrics: { ...expected.metrics, baseReturn: 999999 }
  }));
  expectGateFailure(/保存済み順位候補/);
  fs.writeFileSync(reportPath, raw(expected));

  const noArchiveRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "chappy-artifact-no-archive-")
  );
  try {
    fs.mkdirSync(path.join(noArchiveRoot, "data", "stats"), { recursive: true });
    fs.mkdirSync(archiveApi.predictionDirectory(noArchiveRoot), { recursive: true });
    fs.writeFileSync(path.join(noArchiveRoot, "data", "stats", path.basename(reportPath)), raw(expected));
    assert.throws(() => readOnly(
      () => artifactGate.verifyArtifact({ rootDirectory: noArchiveRoot }),
      noArchiveRoot
    ), /archive原本が必要/);
  } finally { fs.rmSync(noArchiveRoot, { recursive: true, force: true }); }

  console.log("read-only priority artifact fixtures: passed");
} finally {
  fs.rmSync(artifactRoot, { recursive: true, force: true });
}

// The load-performance gate uses the same index projection and compaction as
// the former restore-all -> raw reader path, with tiny synthetic inputs only.
const indexBuilder = require("./build-prediction-index");
const { compactIndex } = require("./compact-prediction-index");
const indexRoot = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-read-only-source-index-"));
try {
  const directory = archiveApi.predictionDirectory(indexRoot);
  fs.mkdirSync(directory, { recursive: true });
  const dates = ["20260812", "20260815", "20260816", "20260817"];
  const encode = value => JSON.stringify(value) + "\n";
  const stamp = (date, number = 0) => new Date(Date.UTC(
    Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1,
    Number(date.slice(6)), 1, 0, number
  )).toISOString();
  const quarantineBoats = ["濱本優一", "末永祐輝", "島田一生", "竹内来", "梶原正", "加藤政彦"]
    .map((racerName, index) => ({ boatNo: index + 1, racerName }));
  const payload = (date, overflow = false) => {
    const count = limit => overflow ? limit + 2 : 1;
    const data = {
      date,
      runs: Array.from({ length: count(indexBuilder.RUN_LIMIT) }, (_, i) => ({
        runKey: `fixture-run-${date}-${i}`, checkedAt: stamp(date, i), selected: false
      })),
      predictions: Array.from({ length: count(indexBuilder.PREDICTION_LIMIT) }, (_, i) => ({
        raceKey: `fixture-selected-${date}-${i}`, selectedAt: stamp(date, i)
      })),
      verificationPredictions: Array.from({ length: count(indexBuilder.VERIFICATION_LIMIT) }, (_, i) => ({
        raceKey: `fixture-verification-${date}-${i}`, selectedAt: stamp(date, i)
      })),
      shadowV2Predictions: Array.from({ length: count(indexBuilder.SHADOW_V2_LIMIT) }, (_, i) => ({
        recordKey: `fixture-shadow-${date}-${i}`, raceKey: `fixture-shadow-${date}-${i}`,
        capturedAt: stamp(date, i)
      }))
    };
    if (overflow) {
      const raceKey = `${date}-23-2`;
      const invalid = {
        raceKey, selectedAt: stamp(date, 2000),
        prediction: {
          preRaceConditions: { boats: quarantineBoats },
          mainSheet: { taikou: { boatNo: 1, name: "梶原正" } }
        }
      };
      data.predictions.push(invalid);
      data.verificationPredictions.push(invalid);
      data.shadowV2Predictions.push({
        raceKey, capturedAt: stamp(date, 2000), snapshot: { boats: quarantineBoats },
        predictionReference: { marks: { taikou: { boatNo: 1, name: "梶原正" } } }
      });
      data.runs.push({ checkedAt: stamp(date, 2000), best: { raceKey } });
    }
    return data;
  };
  const sources = new Map();
  for (const date of dates) {
    sources.set(date, encode(payload(date, date === dates[1])));
    fs.writeFileSync(archiveApi.sourcePathFor(indexRoot, date), sources.get(date));
    if (date !== dates[3]) archiveApi.archivePredictionSource({
      rootDirectory: indexRoot, date, rawSaveLimitBytes: 1,
      generatedAt: "2026-08-18T00:00:00.000Z"
    });
  }
  restorePredictionSources({ rootDirectory: indexRoot, all: true });
  const normalize = index => ({ ...index, generatedAt: "" });
  const expected = normalize(indexBuilder.buildPredictionIndex(directory));
  const expectedCompact = normalize(compactIndex(JSON.parse(JSON.stringify(expected))));
  assert.equal(expected.sourceFileCount, 4);
  assert.deepEqual(expected.quarantinedRecordCounts, {
    predictions: 1, verificationPredictions: 1, shadowV2Predictions: 1
  });
  for (const [key, limit] of Object.entries(expected.retentionLimits)) {
    assert.equal(expected.sourceRecordCounts[key], limit + 5, "counts precede retention: " + key);
    assert.equal(expected[key].length, limit, "retained nonempty collection limit: " + key);
  }
  const staleRaw = encode(payload(dates[1]));
  fs.writeFileSync(archiveApi.sourcePathFor(indexRoot, dates[1]), staleRaw);
  fs.unlinkSync(archiveApi.sourcePathFor(indexRoot, dates[2]));
  const snapshot = rootDirectory => {
    const entries = {};
    const visit = current => {
      for (const name of fs.readdirSync(current).sort()) {
        const file = path.join(current, name);
        if (fs.statSync(file).isDirectory()) {
          entries[path.relative(rootDirectory, file) + "/"] = "directory";
          visit(file);
        } else entries[path.relative(rootDirectory, file)] = fs.readFileSync(file).toString("base64");
      }
    };
    visit(rootDirectory);
    return entries;
  };
  const readOnly = (operation, rootDirectory = indexRoot) => {
    const before = snapshot(rootDirectory);
    const methods = ["writeFileSync", "renameSync", "mkdirSync", "mkdtempSync", "linkSync", "copyFileSync", "rmSync", "unlinkSync"];
    const original = Object.fromEntries(methods.map(name => [name, fs[name]]));
    let writes = 0;
    for (const name of methods) fs[name] = () => {
      writes += 1;
      throw new Error("read-only index must not write input files");
    };
    try { return operation(); }
    finally {
      for (const name of methods) fs[name] = original[name];
      assert.equal(writes, 0, "no source/temp/directory mutations");
      assert.deepEqual(snapshot(rootDirectory), before, "all source/archive/meta bytes remain unchanged");
    }
  };
  const reads = [], parsed = new Map(), parse = JSON.parse;
  JSON.parse = function(value, ...args) {
    const text = String(value);
    if ([...sources.values()].includes(text)) parsed.set(text, (parsed.get(text) || 0) + 1);
    return parse.call(this, value, ...args);
  };
  let rebuilt;
  try {
    rebuilt = readOnly(() => indexBuilder.buildArchiveBackedPredictionIndex({
      rootDirectory: indexRoot,
      readArchive(options) { reads.push(options.date); return archiveApi.readPredictionSourceArchive(options); }
    }));
  } finally { JSON.parse = parse; }
  assert.deepEqual(normalize(rebuilt), expected, "entire pre-compaction index matches former restored raw inputs");
  assert.deepEqual(normalize(compactIndex(rebuilt)), expectedCompact, "entire compact index matches the existing load-performance gate");
  assert.deepEqual(reads, dates.slice(0, 3), "all archives are validated exactly once, oldest included");
  for (const date of dates) assert.equal(parsed.get(sources.get(date)), 1, "canonical JSON parsed once: " + date);
  assert.equal(fs.readFileSync(archiveApi.sourcePathFor(indexRoot, dates[1]), "utf8"), staleRaw);
  assert.equal(fs.existsSync(archiveApi.sourcePathFor(indexRoot, dates[2])), false);

  const badDate = dates[1], archivePath = archiveApi.archivePathFor(indexRoot, badDate);
  const metadataPath = archiveApi.metadataPathFor(indexRoot, badDate);
  const goodArchive = fs.readFileSync(archivePath), goodMetadata = fs.readFileSync(metadataPath);
  const fail = expression => assert.throws(() => readOnly(
    () => indexBuilder.buildArchiveBackedPredictionIndex({ rootDirectory: indexRoot })
  ), expression);
  const corrupted = Buffer.from(goodArchive); corrupted[corrupted.length - 1] ^= 0xff;
  fs.writeFileSync(archivePath, corrupted); fail(/fingerprint/);
  fs.writeFileSync(archivePath, goodArchive);
  const metadata = JSON.parse(goodMetadata.toString("utf8"));
  fs.writeFileSync(metadataPath, encode({ ...metadata, schemaVersion: 2 })); fail(/metadata/);
  fs.writeFileSync(metadataPath, encode({ ...metadata, sourceSha256: "0".repeat(64) })); fail(/fingerprint/);
  fs.writeFileSync(metadataPath, goodMetadata);
  const oldPath = archiveApi.archivePathFor(indexRoot, dates[0]), oldArchive = fs.readFileSync(oldPath);
  fs.writeFileSync(oldPath, "broken earliest archive"); fail(/fingerprint/);
  fs.writeFileSync(oldPath, oldArchive);
  fs.unlinkSync(archivePath); fail(/構成ファイル/); fs.writeFileSync(archivePath, goodArchive);
  const invalid = Buffer.from("invalid canonical JSON\n"), invalidArchive = zlib.gzipSync(invalid);
  fs.writeFileSync(archivePath, invalidArchive);
  fs.writeFileSync(metadataPath, encode(archiveApi.metadataFor({
    date: badDate, raw: invalid, archive: invalidArchive, parsed: {}, generatedAt: "2026-08-18T00:00:00.000Z"
  })));
  fail(/JSONが不正/);
  fs.writeFileSync(archivePath, goodArchive); fs.writeFileSync(metadataPath, goodMetadata);
  const rawPath = archiveApi.sourcePathFor(indexRoot, dates[3]);
  fs.writeFileSync(rawPath, "invalid raw-only JSON"); fail(/JSON|Unexpected token/);
  fs.writeFileSync(rawPath, sources.get(dates[3]));
  const noArchiveRoot = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-index-no-archive-"));
  try {
    fs.mkdirSync(archiveApi.predictionDirectory(noArchiveRoot), { recursive: true });
    fs.writeFileSync(archiveApi.sourcePathFor(noArchiveRoot, dates[3]), sources.get(dates[3]));
    assert.throws(() => readOnly(() => indexBuilder.buildArchiveBackedPredictionIndex({
      rootDirectory: noArchiveRoot
    }), noArchiveRoot), /archive原本が必要/);
  } finally { fs.rmSync(noArchiveRoot, { recursive: true, force: true }); }
  console.log("read-only load-performance index fixtures: passed (4 dates, 4 retained arrays, 8 negative gates)");
} finally { fs.rmSync(indexRoot, { recursive: true, force: true }); }

// An explicit result-matching baseline protects inputs before archive/stage.
// These are independent synthetic snapshots, never historical repository data.
function preservationPayload(date) {
  const prediction = ticket => ({
    practicalTickets: [{ ticket }, { ticket: "1-3-4" }],
    result: { evidence: "original prediction evidence" }
  });
  return {
    schemaVersion: 3,
    date,
    updatedAt: "2026-08-19T01:00:00.000Z",
    runs: [{ runKey: "run-1", result: { original: true } }],
    predictions: [
      { raceKey: `${date}-01-1`, prediction: prediction("1-2-3") },
      { raceKey: `${date}-01-2`, prediction: prediction("2-1-3") }
    ],
    verificationPredictions: [{
      recordKey: "verification-1", raceKey: `${date}-01-1`,
      selection: { score: 75 }, prediction: prediction("1-2-3")
    }, {
      recordKey: "verification-2", raceKey: `${date}-01-1`,
      selection: { score: 68 }, prediction: prediction("2-1-3")
    }],
    shadowV2Predictions: [{
      recordKey: "shadow-1", raceKey: `${date}-01-1`,
      result: { original: true }, prediction: prediction("3-1-2")
    }]
  };
}

function preservationSnapshot(rootDirectory) {
  const entries = [];
  function visit(directory) {
    for (const name of fs.readdirSync(directory).sort()) {
      const file = path.join(directory, name);
      if (fs.statSync(file).isDirectory()) visit(file);
      else entries.push([
        path.relative(rootDirectory, file),
        fs.readFileSync(file).toString("base64")
      ]);
    }
  }
  visit(archiveApi.predictionDirectory(rootDirectory));
  return { entries, stage: git(rootDirectory, ["diff", "--cached", "--binary"]) };
}

let preservationCases = 0;
function withPreservationFixture(payloads, check) {
  const rootDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "chappy-source-baseline-"));
  try {
    git(rootDirectory, ["init", "-b", "main"]);
    git(rootDirectory, ["config", "user.name", "preservation-test"]);
    git(rootDirectory, ["config", "user.email", "preservation-test@example.invalid"]);
    for (const payload of payloads) {
      const file = archiveApi.sourcePathFor(rootDirectory, payload.date);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `${JSON.stringify(payload)}\n`);
      archiveApi.archivePredictionSource({
        rootDirectory, date: payload.date, rawSaveLimitBytes: 1
      });
    }
    git(rootDirectory, ["add", "."]);
    git(rootDirectory, ["commit", "-m", "synthetic baseline"]);
    const marker = path.join(archiveApi.predictionDirectory(rootDirectory), "summaries", "marker.json");
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, '{"preexistingStage":true}\n');
    git(rootDirectory, ["add", "."]);
    check(rootDirectory);
    preservationCases += 1;
  } finally {
    fs.rmSync(rootDirectory, { recursive: true, force: true });
  }
}

const preservationDate = "20260819";
const preservationBefore = preservationPayload(preservationDate);
const rejectedChanges = [
  ["ticket", value => { value.predictions[0].prediction.practicalTickets[0].ticket = "1-3-2"; }],
  ["ticket order", value => value.predictions[0].prediction.practicalTickets.reverse()],
  ["row order", value => value.predictions.reverse()],
  ["row missing", value => value.predictions.pop()],
  ["row duplicated", value => value.predictions.push(structuredClone(value.predictions[0]))],
  ["recordKey missing", value => { delete value.verificationPredictions[0].recordKey; }],
  ["recordKey duplicated", value => { value.verificationPredictions[1].recordKey = "verification-1"; }],
  ["raceKey changed", value => { value.predictions[0].raceKey = `${preservationDate}-01-9`; }],
  ["array missing", value => { delete value.shadowV2Predictions; }],
  ["array type changed", value => { value.verificationPredictions = {}; }],
  ["nested prediction result", value => { value.predictions[0].prediction.result.evidence = "changed"; }],
  ["run result", value => { value.runs[0].result.original = false; }],
  ["shadow result", value => { value.shadowV2Predictions[0].result.original = false; }],
  ["unknown result field", value => { value.resultUnexpected = "not an allowed annotation"; }],
  ["original metadata", value => { value.updatedAt = "2026-08-19T02:00:00.000Z"; }]
];
for (const [name, change] of rejectedChanges) {
  withPreservationFixture([preservationBefore], rootDirectory => {
    const after = structuredClone(preservationBefore);
    change(after);
    fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), `${JSON.stringify(after)}\n`);
    const beforeSave = preservationSnapshot(rootDirectory);
    const progress = [];
    assert.throws(() => preparePredictionGitSave({
      rootDirectory, date: preservationDate, rawSaveLimitBytes: 1,
      sourceBaselines: { [preservationDate]: structuredClone(preservationBefore) },
      onProgress: row => progress.push(row)
    }), /結果照合前後の予想入力/, name);
    assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave,
      `${name}: reject before archive/meta/raw/stage changes`);
    assert.ok(progress.every(row => row.phase === "selection"),
      `${name}: reject before the first archive boundary`);
  });
}

withPreservationFixture([preservationBefore], rootDirectory => {
  const after = structuredClone(preservationBefore);
  after.resultSummary = { settledCount: 2 };
  after.verificationResultSummary = { settledCount: 2 };
  after.resultsMatchedAt = "2026-08-19T03:00:00.000Z";
  after.predictions.forEach(row => { row.result = { settled: true }; });
  after.verificationPredictions.forEach(row => { row.result = { settled: true }; });
  const raw = `${JSON.stringify(Object.fromEntries(Object.entries(after).reverse()), null, 2)}\n`;
  fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), raw);
  preparePredictionGitSave({
    rootDirectory, date: preservationDate, rawSaveLimitBytes: 1,
    sourceBaselines: { [preservationDate]: structuredClone(preservationBefore) }
  });
  assert.equal(archiveApi.readPredictionSourceArchive({ rootDirectory, date: preservationDate }).raw.toString(), raw,
    "allowed result annotations/format/object-key order preserve every archived input byte");
});

// Missing legacy match arrays become empty only for the two arrays match writes.
const legacyBefore = { date: preservationDate, predictions: [{ raceKey: `${preservationDate}-01-1` }] };
withPreservationFixture([legacyBefore], rootDirectory => {
  const after = { ...structuredClone(legacyBefore), verificationPredictions: [] };
  fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), JSON.stringify(after));
  preparePredictionGitSave({ rootDirectory, date: preservationDate, rawSaveLimitBytes: 1,
    sourceBaselines: { [preservationDate]: structuredClone(legacyBefore) } });
});
const absentMatchLists = { date: preservationDate };
withPreservationFixture([absentMatchLists], rootDirectory => {
  fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), JSON.stringify({
    ...absentMatchLists, predictions: [], verificationPredictions: []
  }));
  preparePredictionGitSave({ rootDirectory, date: preservationDate, rawSaveLimitBytes: 1,
    sourceBaselines: { [preservationDate]: structuredClone(absentMatchLists) } });
});
const historicalDuplicate = structuredClone(preservationBefore);
historicalDuplicate.verificationPredictions[1] = structuredClone(historicalDuplicate.verificationPredictions[0]);
withPreservationFixture([historicalDuplicate], rootDirectory => {
  preparePredictionGitSave({ rootDirectory, date: preservationDate, rawSaveLimitBytes: 1,
    sourceBaselines: { [preservationDate]: structuredClone(historicalDuplicate) } });
});

for (const [name, baseline, alter] of [
  ["missing baseline", {}, () => {}],
  ["null baseline map", null, () => {}],
  ["array baseline map", [], () => {}],
  ["null daily baseline", { [preservationDate]: null }, () => {}],
  ["missing source", { [preservationDate]: preservationBefore }, file => fs.unlinkSync(file)],
  ["invalid source JSON", { [preservationDate]: preservationBefore }, file => fs.writeFileSync(file, "invalid JSON")],
  ["legacy null is not empty", { [preservationDate]: { ...legacyBefore, verificationPredictions: null } }, file =>
    fs.writeFileSync(file, JSON.stringify({ ...legacyBefore, verificationPredictions: [] }))],
  ["runs absence is not empty", { [preservationDate]: legacyBefore }, file =>
    fs.writeFileSync(file, JSON.stringify({ ...legacyBefore, runs: [] }))],
  ["shadow absence is not empty", { [preservationDate]: legacyBefore }, file =>
    fs.writeFileSync(file, JSON.stringify({ ...legacyBefore, shadowV2Predictions: [] }))]
]) {
  withPreservationFixture([preservationBefore], rootDirectory => {
    alter(archiveApi.sourcePathFor(rootDirectory, preservationDate));
    const beforeSave = preservationSnapshot(rootDirectory);
    assert.throws(() => preparePredictionGitSave({ rootDirectory, date: preservationDate,
      rawSaveLimitBytes: 1, sourceBaselines: baseline }), /予想入力|baseline|JSON|原本/, name);
    assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave, `${name}: no write/stage/cleanup`);
  });
}

withPreservationFixture([preservationBefore], rootDirectory => {
  const beforeSave = preservationSnapshot(rootDirectory);
  assert.throws(() => preparePredictionGitSave({ rootDirectory, all: true,
    sourceBaselines: new Date("2026-08-19T01:00:00Z") }), /baselineが不正/,
  "invalid baseline map cannot bypass validation when no daily sources changed");
  assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave);
});

// Validate every selected day before archiving even the first valid day.
const secondDate = "20260820";
const secondBefore = preservationPayload(secondDate);
withPreservationFixture([preservationBefore, secondBefore], rootDirectory => {
  const firstAfter = { ...structuredClone(preservationBefore), resultSummary: { settledCount: 1 } };
  const secondAfter = structuredClone(secondBefore);
  secondAfter.predictions[0].prediction.practicalTickets[0].ticket = "4-5-6";
  for (const value of [firstAfter, secondAfter]) {
    fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, value.date), JSON.stringify(value));
  }
  const beforeSave = preservationSnapshot(rootDirectory);
  assert.throws(() => preparePredictionGitSave({ rootDirectory, all: true, rawSaveLimitBytes: 1,
    sourceBaselines: { [preservationDate]: structuredClone(preservationBefore), [secondDate]: structuredClone(secondBefore) }
  }), /結果照合前後の予想入力/);
  assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave, "second-day mismatch preserves both prior archives and the entire prepared stage");
});

withPreservationFixture([preservationBefore], rootDirectory => {
  const after = structuredClone(preservationBefore);
  after.predictions[0].prediction.practicalTickets[0].ticket = "4-5-6";
  const raw = JSON.stringify(after);
  fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), raw);
  preparePredictionGitSave({ rootDirectory, date: preservationDate, rawSaveLimitBytes: 1 });
  assert.equal(archiveApi.readPredictionSourceArchive({ rootDirectory, date: preservationDate }).raw.toString(), raw,
    "without an explicit result-matching baseline the existing caller behavior is unchanged");
});
console.log(`prediction source baseline fixtures: passed (${preservationCases} synthetic save-boundary cases)`);

// Capture before matching without retaining a mutable reference to the source.
let captureCases = 0;
let captureSaveCases = 0;
function captureCase(check) { check(); captureCases += 1; }
function withCaptureSaveFixture(payloads, check) {
  withPreservationFixture(payloads, check);
  captureSaveCases += 1;
}
const captureInput = source => capturePredictionInputBaseline({ source, date: preservationDate });
withCaptureSaveFixture([preservationBefore], rootDirectory => {
  const mutableBefore = structuredClone(preservationBefore);
  const baseline = capturePredictionInputBaseline({ source: mutableBefore, date: preservationDate });
  mutableBefore.predictions[0].prediction.practicalTickets[0].ticket = "4-5-6";
  fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), JSON.stringify(mutableBefore));
  const beforeSave = preservationSnapshot(rootDirectory);
  assert.throws(() => preparePredictionGitSave({ rootDirectory, date: preservationDate,
    rawSaveLimitBytes: 1, sourceBaselineSnapshots: { [preservationDate]: baseline }
  }), /結果照合前後の予想入力/, "captured fingerprint detects later in-place changes to the same before reference");
  assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave, "captured mismatch stops before every save effect");
});

captureCase(() => {
  const snapshot = captureInput(preservationBefore);
  assert.equal(Object.isFrozen(snapshot), true);
  assert.deepEqual(Object.keys(snapshot).sort(), ["date", "sha256", "version"]);
  assert.equal(snapshot.date, preservationDate);
  assert.match(snapshot.sha256, /^[a-f0-9]{64}$/);
  assert.ok(JSON.stringify(snapshot).length < 200, "snapshot size does not grow with daily input");
  assert.throws(() => { snapshot.sha256 = "0".repeat(64); }, TypeError);
  assertPredictionInputBaselinePreserved({ snapshot: JSON.parse(JSON.stringify(snapshot)),
    after: preservationBefore, date: preservationDate });
});

// Only small string chunks and per-object key sorting are needed by capture.
captureCase(() => {
  const source = { ...preservationBefore, text: `${"x".repeat(4095)}\ud83d\ude80${"y".repeat(4095)}\ud800` };
  const originalStringify = JSON.stringify;
  const originalClone = global.structuredClone;
  try {
    JSON.stringify = value => {
      assert.ok(value === null || typeof value !== "object", "capture must not stringify whole objects or arrays");
      return originalStringify(value);
    };
    global.structuredClone = () => { throw new Error("capture must not deep-clone daily input"); };
    assert.match(captureInput(source).sha256, /^[a-f0-9]{64}$/);
  } finally {
    JSON.stringify = originalStringify;
    global.structuredClone = originalClone;
  }
});

const capturedBefore = captureInput(preservationBefore);
for (const [name, change] of rejectedChanges) {
  captureCase(() => {
    const after = structuredClone(preservationBefore);
    change(after);
    assert.throws(() => assertPredictionInputBaselinePreserved({ snapshot: capturedBefore, after,
      date: preservationDate }), /結果照合前後の予想入力/, `snapshot protects ${name}`);
  });
}

withCaptureSaveFixture([preservationBefore], rootDirectory => {
  const after = structuredClone(preservationBefore);
  after.resultSummary = { settledCount: 2 };
  after.verificationResultSummary = { settledCount: 2 };
  after.resultsMatchedAt = "2026-08-19T03:00:00.000Z";
  after.predictions.forEach(row => { row.result = { settled: true }; });
  after.verificationPredictions.forEach(row => { row.result = { settled: true }; });
  after.predictions[0].prediction = Object.fromEntries(Object.entries(after.predictions[0].prediction).reverse());
  const raw = `${JSON.stringify(Object.fromEntries(Object.entries(after).reverse()), null, 2)}\n`;
  fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), raw);
  preparePredictionGitSave({ rootDirectory, date: preservationDate, rawSaveLimitBytes: 1,
    sourceBaselineSnapshots: { [preservationDate]: JSON.parse(JSON.stringify(capturedBefore)) } });
  assert.equal(archiveApi.readPredictionSourceArchive({ rootDirectory, date: preservationDate }).raw.toString(), raw,
    "snapshot permits allowed annotations, formatting and object-key order while preserving archived bytes");
});

for (const [before, after] of [
  [{ date: preservationDate }, { date: preservationDate, predictions: [], verificationPredictions: [] }],
  [{ date: preservationDate, predictions: [], verificationPredictions: [] }, { date: preservationDate }],
  [historicalDuplicate, structuredClone(historicalDuplicate)],
  [{ predictions: [null, 7, "legacy", [{ result: "nested" }]], verificationPredictions: null },
    { predictions: [null, 7, "legacy", [{ result: "nested" }]], verificationPredictions: null }],
  [{ predictions: { wrongType: "historical" }, verificationPredictions: false },
    { predictions: { wrongType: "historical" }, verificationPredictions: false }]
]) {
  captureCase(() => assertPredictionInputBaselinePreserved({ snapshot: captureInput(before), after, date: preservationDate }));
}
for (const [before, after] of [
  [{ text: "\ud800" }, { text: "\ufffd" }],
  [{ text: "\ud83d\ude80" }, { text: "\ud83d\ufffd" }],
  [{ number: -0 }, { number: 0 }],
  [{ a: "bc", d: "e" }, { a: "b", cd: "e" }],
  [{ values: ["a", "b"] }, { values: ["a,b"] }],
  [{ predictions: [[{ result: 1 }]] }, { predictions: [[{ result: 2 }]] }],
  [{ predictions: null }, {}],
  [{ nested: Object.create(null) }, { nested: {} }]
]) {
  captureCase(() => assert.notEqual(captureInput(before).sha256, captureInput(after).sha256,
    "scalar types, framing, array-row boundaries, prototypes and null remain distinct"));
}
captureCase(() => {
  const before = Object.assign(Object.create(null), { predictions: [Object.assign(Object.create(null), { raceKey: "legacy" })] });
  assert.equal(captureInput(before).sha256, captureInput({ predictions: [{ raceKey: "legacy" }] }).sha256,
    "only root and direct match-row prototypes are normalized like the existing projection");
});

for (const invalid of [
  [], { payload: undefined }, { payload: () => {} }, { payload: 1n }, { payload: Infinity },
  { payload: new Date() }, { payload: [,"hole"] }, { payload: Object.assign([], { extra: true }) },
  { payload: { [Symbol("unsupported")]: true } },
  { get payload() { throw new Error("capture must not invoke accessors"); } },
  (() => { const source = {}; source.cycle = source; return source; })()
]) {
  captureCase(() => assert.throws(() => captureInput(invalid), /snapshot入力がJSON形式/));
}

withCaptureSaveFixture([preservationBefore], rootDirectory => {
  const beforeSave = preservationSnapshot(rootDirectory);
  const invalidSnapshots = [
    null, [], {}, { ...capturedBefore, version: "future-version" },
    { ...capturedBefore, date: secondDate }, { ...capturedBefore, sha256: "a".repeat(63) },
    { ...capturedBefore, sha256: "Z".repeat(64) }, { ...capturedBefore, extra: "not a snapshot field" },
    { date: preservationDate, sha256: capturedBefore.sha256,
      get version() { throw new Error("snapshot getter must not execute"); } }
  ];
  for (const snapshot of invalidSnapshots) {
    assert.throws(() => preparePredictionGitSave({ rootDirectory, date: preservationDate, rawSaveLimitBytes: 1,
      sourceBaselineSnapshots: { [preservationDate]: snapshot } }), /比較snapshotが不正/);
    assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave, "invalid snapshot cannot change archive/raw/stage");
    captureCases += 1;
  }
  for (const options of [
    { sourceBaselineSnapshots: {} }, { sourceBaselineSnapshots: null },
    { sourceBaselineSnapshots: [] },
    { sourceBaselines: { [preservationDate]: preservationBefore }, sourceBaselineSnapshots: { [preservationDate]: capturedBefore } }
  ]) {
    assert.throws(() => preparePredictionGitSave({ rootDirectory, date: preservationDate, rawSaveLimitBytes: 1,
      ...options }), /baseline|snapshot/);
    assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave);
    captureCases += 1;
  }
  assert.throws(() => preparePredictionGitSave({ rootDirectory, all: true,
    sourceBaselineSnapshots: new Date() }), /baselineが不正/,
  "invalid snapshot map is rejected even without selected daily sources");
  assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave);
  captureCases += 1;
});

withCaptureSaveFixture([preservationBefore, secondBefore], rootDirectory => {
  const firstAfter = { ...structuredClone(preservationBefore), resultSummary: { settledCount: 1 } };
  const secondAfter = structuredClone(secondBefore);
  secondAfter.predictions[0].prediction.practicalTickets[0].ticket = "4-5-6";
  for (const value of [firstAfter, secondAfter]) {
    fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, value.date), JSON.stringify(value));
  }
  const beforeSave = preservationSnapshot(rootDirectory);
  const secondSnapshot = capturePredictionInputBaseline({ source: secondBefore, date: secondDate });
  for (const snapshot of [secondSnapshot, { ...secondSnapshot, date: preservationDate }]) {
    const progress = [];
    assert.throws(() => preparePredictionGitSave({ rootDirectory, all: true, rawSaveLimitBytes: 1,
      sourceBaselineSnapshots: { [preservationDate]: capturedBefore, [secondDate]: snapshot },
      onProgress: row => progress.push(row)
    }), /予想入力|snapshot/);
    assert.deepEqual(preservationSnapshot(rootDirectory), beforeSave,
      "second-day invalid/mismatched snapshot leaves both days and the full stage unchanged");
    assert.ok(progress.every(row => row.phase === "selection"));
    captureCases += 1;
  }
});
console.log(`prediction input capture fixtures: passed (${captureCases} contract cases, ${captureSaveCases} synthetic save-boundary fixtures)`);

// The opt-in CLI consumes a caller-captured map, never a daily source or an
// automatically staged predictions file. Exercise the real process boundary.
let baselineCliCases = 0;
const baselineCliPath = path.join(__dirname, "prepare-daily-prediction-git-save.js");
function runBaselineCli(rootDirectory, args, limit = "1") {
  const result = spawnSync(process.execPath, [
    baselineCliPath, "--date=" + preservationDate, ...args
  ], {
    cwd: rootDirectory, encoding: "utf8",
    env: { ...process.env, DAILY_PREDICTION_RAW_SAVE_LIMIT_BYTES: limit }
  });
  assert.equal(result.error, undefined);
  return result;
}
function writeCliBaseline(rootDirectory, value, relativePath = "inputs/baseline input.json") {
  const file = path.join(rootDirectory, relativePath);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
  return file;
}
function rejectBaselineCli(rootDirectory, args, pattern) {
  const before = preservationSnapshot(rootDirectory);
  const result = runBaselineCli(rootDirectory, args);
  assert.notEqual(result.status, 0, "explicit CLI baseline must reject before saving");
  assert.match(result.stderr, pattern);
  assert.equal(result.stdout, "");
  assert.doesNotMatch(result.stderr, /SENSITIVE-SNAPSHOT-BODY/);
  assert.deepEqual(preservationSnapshot(rootDirectory), before,
    "failed CLI transfer preserves all prediction files and the complete Git stage");
  baselineCliCases += 1;
}
withPreservationFixture([preservationBefore], rootDirectory => {
  const input = writeCliBaseline(rootDirectory, { [preservationDate]: captureInput(preservationBefore) });
  const changed = structuredClone(preservationBefore);
  changed.predictions[0].prediction.practicalTickets[0].ticket = "4-5-6";
  fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), JSON.stringify(changed));
  rejectBaselineCli(rootDirectory, ["--baseline-snapshots", input], /結果照合前後の予想入力/);
});

for (const archive of [false, true]) {
  withPreservationFixture([preservationBefore], rootDirectory => {
    const relativeInput = archive ? "inputs/baseline input.json" : "data/predictions-other/baseline input.json";
    const input = writeCliBaseline(rootDirectory, { [preservationDate]: captureInput(preservationBefore) }, relativeInput);
    const inputBytes = fs.readFileSync(input);
    const outsideMarker = path.join(rootDirectory, "outside-stage.txt");
    fs.writeFileSync(outsideMarker, "pre-existing unrelated stage\n");
    git(rootDirectory, ["add", "--", "outside-stage.txt"]);
    const after = structuredClone(preservationBefore);
    after.resultSummary = { settledCount: 2 };
    after.predictions[0].result = { settled: true };
    const raw = JSON.stringify(Object.fromEntries(Object.entries(after).reverse()), null, 2) + "\n";
    fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), raw);
    const args = archive ? ["--baseline-snapshots=" + relativeInput] : ["--baseline-snapshots", relativeInput];
    const result = runBaselineCli(rootDirectory, args, archive ? "1" : "1000000");
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, archive ? /新規圧縮保存/ : /通常保存/);
    assert.equal(git(rootDirectory, ["show", ":outside-stage.txt"]), "pre-existing unrelated stage\n");
    assert.doesNotMatch(git(rootDirectory, ["diff", "--cached", "--name-only"]), /baseline input/);
    assert.deepEqual(fs.readFileSync(input), inputBytes, "snapshot input is read-only");
    if (archive) {
      const archived = archiveApi.readPredictionSourceArchive({ rootDirectory, date: preservationDate });
      assert.equal(archived.raw.toString(), raw);
      const beforeReuse = preservationSnapshot(rootDirectory);
      fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, preservationDate), raw);
      const reused = runBaselineCli(rootDirectory, args);
      assert.equal(reused.status, 0, reused.stderr);
      assert.match(reused.stdout, /archiveを再利用/);
      assert.deepEqual(preservationSnapshot(rootDirectory), beforeReuse);
      baselineCliCases += 1;
    } else {
      assert.equal(git(rootDirectory, ["show", ":data/predictions/" + preservationDate + ".json"]), raw);
    }
    baselineCliCases += 1;
  });
}

withPreservationFixture([preservationBefore, secondBefore], rootDirectory => {
  const input = writeCliBaseline(rootDirectory, {
    [preservationDate]: captureInput(preservationBefore),
    [secondDate]: capturePredictionInputBaseline({ source: secondBefore, date: secondDate })
  });
  const first = { ...preservationBefore, resultSummary: { settledCount: 1 } };
  const second = structuredClone(secondBefore);
  second.verificationPredictions[0].prediction.practicalTickets.reverse();
  for (const value of [first, second]) {
    fs.writeFileSync(archiveApi.sourcePathFor(rootDirectory, value.date), JSON.stringify(value));
  }
  rejectBaselineCli(rootDirectory, ["--all", "--baseline-snapshots", input], /結果照合前後の予想入力/);
});

withPreservationFixture([preservationBefore], rootDirectory => {
  const map = { [preservationDate]: captureInput(preservationBefore) };
  const input = writeCliBaseline(rootDirectory, map);
  for (const args of [
    ["--baseline-snapshots"], ["--baseline-snapshots="], ["--baseline-snapshots", "   "],
    ["--baseline-snapshots", "--all"],
    ["--baseline-snapshots", input, "--baseline-snapshots=" + input],
    ["--baseline-snapshots=" + input, "--baseline-snapshots=" + input],
    ["--verify-prepared", "--baseline-snapshots", input],
    ["--cleanup-restored", "--baseline-snapshots=" + input]
  ]) rejectBaselineCli(rootDirectory, args, /baseline-snapshots/);
  for (const badPath of [path.join(rootDirectory, "missing-input.json"), path.dirname(input)]) {
    rejectBaselineCli(rootDirectory, ["--baseline-snapshots", badPath], /snapshot入力ファイルを読めません/);
  }
  fs.writeFileSync(input, '{"SENSITIVE-SNAPSHOT-BODY":');
  rejectBaselineCli(rootDirectory, ["--baseline-snapshots", input], /snapshot入力JSONが不正/);
  for (const invalid of [null, [], 7]) {
    fs.writeFileSync(input, JSON.stringify(invalid));
    rejectBaselineCli(rootDirectory, ["--all", "--baseline-snapshots", input], /snapshot入力mapが不正/);
  }
  for (const invalid of [
    {}, { [preservationDate]: { ...map[preservationDate], date: secondDate } },
    { [preservationDate]: { ...map[preservationDate], sha256: "a".repeat(63) } }
  ]) {
    fs.writeFileSync(input, JSON.stringify(invalid));
    rejectBaselineCli(rootDirectory, ["--baseline-snapshots", input], /baselineがありません|比較snapshotが不正/);
  }
});

withPreservationFixture([preservationBefore], rootDirectory => {
  const map = { [preservationDate]: captureInput(preservationBefore) };
  const outside = writeCliBaseline(rootDirectory, map);
  const inside = writeCliBaseline(rootDirectory, map, "data/predictions/baseline-input.json");
  const insideLink = path.join(rootDirectory, "data/predictions/input-link.json");
  const outsideLink = path.join(rootDirectory, "inputs/internal-link.json");
  const directoryAlias = path.join(rootDirectory, "prediction-alias");
  fs.symlinkSync(outside, insideLink);
  fs.symlinkSync(inside, outsideLink);
  fs.symlinkSync(archiveApi.predictionDirectory(rootDirectory), directoryAlias, "dir");
  for (const file of [inside, insideLink, outsideLink, path.join(directoryAlias, "baseline-input.json")]) {
    rejectBaselineCli(rootDirectory, ["--baseline-snapshots", file], /snapshot入力ファイルは予想のGit保存範囲外/);
  }
});
console.log("prediction baseline CLI fixtures: passed (" + baselineCliCases + " real subprocess cases)");

// Archive writes need only the root timestamp, while public reads still return
// the full parsed source. Legacy roots and timestamp coercion keep their prior
// behavior for both new archives and byte-preserving reuse.
const metadataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "prediction-metadata-"));
try {
  const date = "20310203";
  const generatedAt = "2031-02-04T00:00:00.000Z";
  const sourcePath = archiveApi.sourcePathFor(metadataRoot, date);
  const archivePath = archiveApi.archivePathFor(metadataRoot, date);
  const metadataPath = archiveApi.metadataPathFor(metadataRoot, date);
  fs.mkdirSync(path.dirname(sourcePath), { recursive: true });
  const payloads = [
    { updatedAt: "2031-02-03T00:00:00.000Z", predictions: [{ evidence: { detail: [1, 2, 3] } }] },
    ...[false, 0, null, "", [1, 2], { nested: true }].map(updatedAt => ({ updatedAt, predictions: [] })),
    { predictions: [{ legacy: true }] }, [], [1, { legacy: true }], "legacy", 42, null
  ];
  for (const payload of payloads) {
    fs.rmSync(path.dirname(archivePath), { recursive: true, force: true });
    const raw = Buffer.from(JSON.stringify(payload) + "\n");
    fs.writeFileSync(sourcePath, raw);
    assert.deepEqual(archiveApi.parsePredictionJson(raw, sourcePath), payload,
      "public parser keeps the complete source, including legacy roots");
    const created = archiveApi.archivePredictionSource({
      rootDirectory: metadataRoot, date, rawSaveLimitBytes: 1, generatedAt
    });
    const archive = fs.readFileSync(archivePath);
    const metadata = fs.readFileSync(metadataPath);
    assert.equal(created.reused, false);
    assert.deepEqual(created.metadata, archiveApi.metadataFor({
      date, raw, archive, parsed: payload, generatedAt
    }), "archive metadata matches the public full-source metadata contract");
    const read = archiveApi.readPredictionSourceArchive({ rootDirectory: metadataRoot, date });
    assert.deepEqual(read.raw, raw);
    assert.deepEqual(read.parsed, payload, "archive readers retain all source fields");
    const reused = archiveApi.archivePredictionSource({
      rootDirectory: metadataRoot, date, rawSaveLimitBytes: 1,
      generatedAt: "2099-01-01T00:00:00.000Z"
    });
    assert.equal(reused.reused, true);
    assert.deepEqual(reused.metadata, created.metadata);
    assert.deepEqual(fs.readFileSync(archivePath), archive);
    assert.deepEqual(fs.readFileSync(metadataPath), metadata);
    assert.deepEqual(fs.readFileSync(sourcePath), raw);
  }

  // An unusual JSON timestamp can fail coercion only on a new write. A valid
  // matching archive is still reusable without coercing its source timestamp.
  fs.rmSync(path.dirname(archivePath), { recursive: true, force: true });
  const coercionRaw = Buffer.from('{"updatedAt":{"toString":4},"predictions":[]}\n');
  fs.writeFileSync(sourcePath, coercionRaw);
  assert.throws(() => archiveApi.archivePredictionSource({
    rootDirectory: metadataRoot, date, rawSaveLimitBytes: 1, generatedAt
  }), TypeError);
  assert.equal(fs.existsSync(archivePath), false);
  assert.equal(fs.existsSync(metadataPath), false);
  assert.deepEqual(fs.readFileSync(sourcePath), coercionRaw);
  const coercionArchive = zlib.gzipSync(coercionRaw);
  const coercionMetadata = archiveApi.metadataFor({
    date, raw: coercionRaw, archive: coercionArchive, parsed: {}, generatedAt
  });
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });
  fs.writeFileSync(archivePath, coercionArchive);
  fs.writeFileSync(metadataPath, JSON.stringify(coercionMetadata) + "\n");
  assert.equal(archiveApi.archivePredictionSource({
    rootDirectory: metadataRoot, date, rawSaveLimitBytes: 1, generatedAt
  }).reused, true);

  // Matching fingerprints do not allow malformed JSON through the reuse path.
  const invalidRaw = Buffer.from('{"updatedAt":"matching-hashes","predictions":]\n');
  const invalidArchive = zlib.gzipSync(invalidRaw);
  const invalidMetadata = Buffer.from(JSON.stringify(archiveApi.metadataFor({
    date, raw: invalidRaw, archive: invalidArchive, parsed: {}, generatedAt
  })) + "\n");
  fs.writeFileSync(sourcePath, invalidRaw);
  fs.writeFileSync(archivePath, invalidArchive);
  fs.writeFileSync(metadataPath, invalidMetadata);
  assert.throws(() => archiveApi.archivePredictionSource({
    rootDirectory: metadataRoot, date, rawSaveLimitBytes: 1, generatedAt
  }), /日次予想原本JSONが不正/);
  assert.deepEqual(fs.readFileSync(sourcePath), invalidRaw);
  assert.deepEqual(fs.readFileSync(archivePath), invalidArchive);
  assert.deepEqual(fs.readFileSync(metadataPath), invalidMetadata);
} finally {
  fs.rmSync(metadataRoot, { recursive: true, force: true });
}
console.log("prediction archive metadata preservation fixtures: passed");

console.log(
  "日次予想原本archive・Git保存テスト: 合格"
);
