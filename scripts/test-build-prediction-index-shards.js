"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  COLLECTIONS,
  MAX_SHARD_BYTES,
  activeShardPaths,
  buildArtifacts,
  generationIdFor,
  reconstructIndex,
  sha256,
  splitCollection,
  writePredictionIndexShards
} = require(
  "./build-prediction-index-shards"
);
const {
  writePredictionIndex
} = require(
  "./build-prediction-index"
);
const {
  compactPredictionIndexFile
} = require(
  "./compact-prediction-index"
);

const frozenLegacyPath = path.join(
  __dirname,
  "..",
  "data",
  "predictions",
  "index.json"
);
assert.throws(
  () => writePredictionIndex(
    path.dirname(frozenLegacyPath),
    frozenLegacyPath
  ),
  /fallback用に凍結/,
  "require経由でもlegacy indexを更新しない"
);
assert.throws(
  () => compactPredictionIndexFile(
    frozenLegacyPath
  ),
  /fallback用に凍結/,
  "require経由でもlegacy indexを圧縮しない"
);

function verificationRecord(index) {
  const raceNo = index % 12 + 1;
  return {
    raceKey:
      `20260808-12-${raceNo}-${index}`,
    date: "20260808",
    jcd: "12",
    place: "住之江",
    raceNo,
    selectedAt:
      `2026-08-08T${String(
        index % 24
      ).padStart(2, "0")}:00:00Z`,
    selection: {
      evaluator:
        "shadow-selection-v2",
      score: 70 + index % 10,
      threshold: 70,
      ready: true,
      qualified: true,
      selected: false,
      status: "ready"
    },
    prediction: {
      raceFlow: {
        title: "1号艇逃げ",
        summary:
          "分割境界を検証する説明"
      },
      practicalTickets: [{
        ticket: "1-2-3",
        category: "本線"
      }]
    }
  };
}

const sourceIndex = {
  schemaVersion: 4,
  generatedAt:
    "2026-08-08T00:00:00Z",
  sourceFileCount: 1,
  sourceRecordCounts: {
    runs: 1,
    predictions: 1,
    verificationPredictions: 80,
    shadowV2Predictions: 1
  },
  quarantinedRecordCounts: {
    predictions: 0,
    verificationPredictions: 0,
    shadowV2Predictions: 0
  },
  retentionLimits: {
    runs: 100,
    predictions: 100,
    verificationPredictions: 300,
    shadowV2Predictions: 600
  },
  runs: [{
    runKey: "run-1",
    checkedAt:
      "2026-08-08T00:00:00Z",
    selected: true
  }],
  predictions: [
    verificationRecord(999)
  ],
  verificationPredictions:
    Array.from(
      { length: 80 },
      (_, index) =>
        verificationRecord(index)
    ),
  shadowV2Predictions: [{
    recordKey: "shadow-1",
    raceKey: "20260808-12-1",
    capturedAt:
      "2026-08-08T00:00:00Z"
  }]
};

const smallShards = splitCollection(
  "verificationPredictions",
  sourceIndex.verificationPredictions,
  {
    targetBytes: 5_000,
    maxBytes: 8_000
  }
);
assert.ok(
  smallShards.length > 1,
  "検証履歴をbyte境界で分割する"
);
let expectedOffset = 0;
smallShards.forEach(
  (item, order) => {
    assert.equal(
      item.descriptor.order,
      order
    );
    assert.equal(
      item.descriptor.offset,
      expectedOffset
    );
    assert.ok(
      item.descriptor.bytes < 8_000
    );
    expectedOffset +=
      item.descriptor.count;
  }
);
assert.equal(expectedOffset, 80);
assert.throws(
  () => splitCollection(
    "verificationPredictions",
    [{ oversized: "x".repeat(2_000) }],
    {
      targetBytes: 500,
      maxBytes: 1_000
    }
  ),
  /1件がshard上限/,
  "単一レコードが絶対上限を超えたら停止する"
);

const artifacts = buildArtifacts(
  sourceIndex,
  {
    targetBytes: 5_000,
    maxBytes: 8_000
  }
);
assert.deepEqual(
  Object.keys(
    artifacts.manifest.collections
  ),
  COLLECTIONS
);
assert.equal(
  artifacts.manifest.collections
    .verificationPredictions.count,
  80
);
assert.ok(
  artifacts.shards.every(
    item =>
      item.descriptor.bytes <
        8_000 &&
      item.descriptor.shardId ===
        sha256(item.content)
  )
);
assert.match(
  artifacts.manifest.generationId,
  /^[a-f0-9]{64}$/
);
assert.equal(
  generationIdFor({
    ...sourceIndex,
    generatedAt:
      "2099-01-01T00:00:00Z"
  }),
  generationIdFor(sourceIndex),
  "生成時刻だけでは世代を変えない"
);

const changedPredictionSource =
  JSON.parse(
    JSON.stringify(sourceIndex)
  );
changedPredictionSource.predictions[0]
  .prediction.practicalTickets[0]
  .category = "押さえ";
const changedPredictionArtifacts =
  buildArtifacts(
    changedPredictionSource,
    {
      targetBytes: 5_000,
      maxBytes: 8_000
    }
  );
assert.notEqual(
  changedPredictionArtifacts.manifest
    .generationId,
  artifacts.manifest.generationId
);
COLLECTIONS.filter(
  collection =>
    collection !== "predictions"
).forEach(collection => {
  assert.deepEqual(
    changedPredictionArtifacts.manifest
      .collections[collection].shards
      .map(item => item.path),
    artifacts.manifest.collections[
      collection
    ].shards.map(item => item.path),
    `${collection}が不変ならshardを再利用する`
  );
});

const directory = fs.mkdtempSync(
  path.join(
    os.tmpdir(),
    "chappy-index-shards-"
  )
);

try {
  const daily = {
    date: "20260808",
    runs: sourceIndex.runs,
    predictions:
      sourceIndex.predictions,
    verificationPredictions:
      sourceIndex
        .verificationPredictions,
    shadowV2Predictions:
      sourceIndex
        .shadowV2Predictions
  };
  fs.writeFileSync(
    path.join(
      directory,
      "20260808.json"
    ),
    JSON.stringify(daily),
    "utf8"
  );
  const legacyPath = path.join(
    directory,
    "index.json"
  );
  fs.writeFileSync(
    legacyPath,
    "LEGACY-FROZEN\n",
    "utf8"
  );

  const first =
    writePredictionIndexShards(
      directory,
      {
        targetBytes: 5_000,
        maxBytes: 8_000
      }
    );
  assert.equal(first.changed, true);
  assert.equal(
    fs.readFileSync(
      legacyPath,
      "utf8"
    ),
    "LEGACY-FROZEN\n",
    "旧indexは更新せずfallbackとして凍結する"
  );
  const reconstructed =
    reconstructIndex(
      first.manifestPath
    );
  assert.deepEqual(
    reconstructed,
    first.index,
    "manifestと全shardから圧縮indexを完全再構成する"
  );

  const manifestBefore =
    fs.readFileSync(
      first.manifestPath,
      "utf8"
    );
  const tamperedManifest =
    JSON.parse(manifestBefore);
  tamperedManifest.collections.runs
    .shards[0].firstKey = "broken";
  fs.writeFileSync(
    first.manifestPath,
    JSON.stringify(tamperedManifest) +
      "\n",
    "utf8"
  );
  assert.throws(
    () => reconstructIndex(
      first.manifestPath
    ),
    /shard構造が不一致/,
    "manifestの境界key破損をcommit前に検出する"
  );
  fs.writeFileSync(
    first.manifestPath,
    manifestBefore,
    "utf8"
  );
  const orphanPath = path.join(
    directory,
    "index-shards",
    "orphan.json"
  );
  fs.writeFileSync(
    orphanPath,
    "{}\n",
    "utf8"
  );
  const second =
    writePredictionIndexShards(
      directory,
      {
        targetBytes: 5_000,
        maxBytes: 8_000
      }
    );
  assert.equal(
    second.changed,
    false,
    "入力が同じなら世代ファイルを書き換えない"
  );
  assert.equal(
    fs.readFileSync(
      first.manifestPath,
      "utf8"
    ),
    manifestBefore
  );
  assert.equal(
    fs.existsSync(orphanPath),
    false,
    "同一世代でもmanifest未参照shardを残さない"
  );

  daily.verificationPredictions.push(
    verificationRecord(1000)
  );
  fs.writeFileSync(
    path.join(
      directory,
      "20260808.json"
    ),
    JSON.stringify(daily),
    "utf8"
  );
  const third =
    writePredictionIndexShards(
      directory,
      {
        targetBytes: 5_000,
        maxBytes: 8_000
      }
    );
  assert.equal(third.changed, true);
  assert.notEqual(
    third.manifest.generationId,
    first.manifest.generationId
  );
  assert.deepEqual(
    reconstructIndex(
      third.manifestPath
    ),
    third.index
  );
  assert.equal(
    third.manifest.previousGeneration
      .generationId,
    first.manifest.generationId,
    "直前manifestで取得済みのshardを1世代保持する"
  );
  third.manifest.previousGeneration
    .shards.forEach(descriptor => {
      assert.equal(
        fs.existsSync(
          path.join(
            directory,
            descriptor.path
          )
        ),
        true,
        `${descriptor.path} を直前世代用に保持する`
      );
    });
  const expectedShardNames =
    new Set(
      activeShardPaths(
        third.manifest
      ).map(value =>
        path.basename(value)
      )
    );
  assert.deepEqual(
    fs.readdirSync(
      path.join(
        directory,
        "index-shards"
      )
    ).sort(),
    [...expectedShardNames].sort(),
    "現世代＋直前世代以外のshardを残さない"
  );

  const thirdManifestBefore =
    fs.readFileSync(
      third.manifestPath,
      "utf8"
    );
  const fourth =
    writePredictionIndexShards(
      directory,
      {
        targetBytes: 5_000,
        maxBytes: 8_000
      }
    );
  assert.equal(fourth.changed, false);
  assert.equal(
    fs.readFileSync(
      third.manifestPath,
      "utf8"
    ),
    thirdManifestBefore,
    "同一世代の再実行でも直前世代情報を維持する"
  );

  daily.verificationPredictions.push(
    verificationRecord(1001)
  );
  fs.writeFileSync(
    path.join(
      directory,
      "20260808.json"
    ),
    JSON.stringify(daily),
    "utf8"
  );
  const fifth =
    writePredictionIndexShards(
      directory,
      {
        targetBytes: 5_000,
        maxBytes: 8_000
      }
    );
  assert.equal(fifth.changed, true);
  assert.equal(
    fifth.manifest.previousGeneration
      .generationId,
    third.manifest.generationId,
    "新世代では保持対象を直前1世代へ進める"
  );
  const rotatedShardNames =
    new Set(
      activeShardPaths(
        fifth.manifest
      ).map(value =>
        path.basename(value)
      )
    );
  assert.deepEqual(
    fs.readdirSync(
      path.join(
        directory,
        "index-shards"
      )
    ).sort(),
    [...rotatedShardNames].sort(),
    "2世代前の固有shardを残さない"
  );
} finally {
  fs.rmSync(
    directory,
    { recursive: true, force: true }
  );
}

assert.ok(
  MAX_SHARD_BYTES > 900_000
);
console.log(
  "prediction index shard tests passed"
);

{
  // Fixed oracle: the two functions below are copied without changes from
  // native main fa1158bd7d6f0a4b86d4b9c84ae6065fb45a5b57. Keep the old repeated
  // candidate serialization here so the fast path is checked independently.
  const vm = require("node:vm");
  const api = require("./build-prediction-index-shards");
  const { compactIndex } = require("./compact-prediction-index");
  const legacy = vm.runInNewContext("function splitCollection(\n  collection,\n  records,\n  options = {}\n) {\n  const targetBytes = Number(\n    options.targetBytes ||\n    TARGET_SHARD_BYTES\n  );\n  const maxBytes = Number(\n    options.maxBytes ||\n    MAX_SHARD_BYTES\n  );\n  assertShardLimits(\n    targetBytes,\n    maxBytes\n  );\n\n  const source = Array.isArray(records)\n    ? records\n    : [];\n  const groups = [];\n  let current = [];\n  let offset = 0;\n\n  source.forEach(record => {\n    const single = shardPayload(\n      collection,\n      offset + current.length,\n      [record]\n    );\n    if (\n      jsonBytes(single) + 1 >\n      maxBytes\n    ) {\n      throw new Error(\n        `${collection}の1件がshard上限を超えています`\n      );\n    }\n\n    const candidate = shardPayload(\n      collection,\n      offset,\n      [...current, record]\n    );\n    if (\n      current.length &&\n      jsonBytes(candidate) + 1 >\n        targetBytes\n    ) {\n      groups.push({\n        offset,\n        records: current\n      });\n      offset += current.length;\n      current = [record];\n      return;\n    }\n    current.push(record);\n  });\n\n  if (current.length) {\n    groups.push({\n      offset,\n      records: current\n    });\n  }\n\n  return groups.map(\n    (group, order) => {\n      const payload = shardPayload(\n        collection,\n        group.offset,\n        group.records\n      );\n      const content =\n        JSON.stringify(payload) + \"\\n\";\n      const shardId = sha256(content);\n      const bytes = Buffer.byteLength(\n        content,\n        \"utf8\"\n      );\n      if (bytes >= maxBytes) {\n        throw new Error(\n          `${collection} shardが絶対上限を超えています (${bytes} bytes)`\n        );\n      }\n      const filename =\n        `${shardId}-` +\n        `${collection}-` +\n        `${String(order).padStart(3, \"0\")}.json`;\n      return {\n        descriptor: {\n          path:\n            `${SHARD_DIRECTORY}/${filename}`,\n          order,\n          offset: group.offset,\n          count:\n            group.records.length,\n          bytes,\n          firstKey:\n            recordKey(group.records[0]),\n          lastKey:\n            recordKey(\n              group.records[\n                group.records.length - 1\n              ]\n            ),\n          shardId\n        },\n        payload,\n        content\n      };\n    }\n  );\n}\nfunction buildArtifacts(\n  sourceIndex,\n  options = {}\n) {\n  const index = compactIndex(\n    cloneJson(sourceIndex)\n  );\n  const generationId =\n    generationIdFor(index);\n  const collectionManifest = {};\n  const shards = [];\n\n  COLLECTIONS.forEach(collection => {\n    const records = Array.isArray(\n      index[collection]\n    )\n      ? index[collection]\n      : [];\n    const collectionShards =\n      splitCollection(\n        collection,\n        records,\n        options\n      );\n    shards.push(...collectionShards);\n    collectionManifest[collection] = {\n      count: records.length,\n      shards:\n        collectionShards.map(\n          item => item.descriptor\n        )\n    };\n  });\n\n  const manifest = {\n    format:\n      \"chappy-prediction-index-manifest\",\n    manifestSchemaVersion:\n      MANIFEST_SCHEMA_VERSION,\n    indexSchemaVersion:\n      Number(index.schemaVersion || 0),\n    generationId,\n    generatedAt:\n      String(index.generatedAt || \"\"),\n    sourceFileCount:\n      Number(index.sourceFileCount || 0),\n    sourceRecordCounts:\n      index.sourceRecordCounts || {},\n    quarantinedRecordCounts:\n      index.quarantinedRecordCounts || {},\n    retentionLimits:\n      index.retentionLimits || {},\n    targetShardBytes: Number(\n      options.targetBytes ||\n      TARGET_SHARD_BYTES\n    ),\n    maxShardBytes: Number(\n      options.maxBytes ||\n      MAX_SHARD_BYTES\n    ),\n    collections:\n      collectionManifest\n  };\n\n  return {\n    index,\n    manifest,\n    shards\n  };\n}\n({ splitCollection, buildArtifacts });", {
    JSON, Buffer,
    COLLECTIONS,
    TARGET_SHARD_BYTES: api.TARGET_SHARD_BYTES,
    MAX_SHARD_BYTES,
    MANIFEST_SCHEMA_VERSION: api.MANIFEST_SCHEMA_VERSION,
    SHARD_SCHEMA_VERSION: api.SHARD_SCHEMA_VERSION,
    SHARD_DIRECTORY: api.SHARD_DIRECTORY,
    compactIndex,
    generationIdFor,
    sha256,
    cloneJson: value => JSON.parse(JSON.stringify(value)),
    jsonBytes: value => Buffer.byteLength(JSON.stringify(value), "utf8"),
    recordKey: record => String(record?.runKey || record?.recordKey || record?.raceKey || ""),
    shardPayload: (collection, offset, records) => ({
      schemaVersion: api.SHARD_SCHEMA_VERSION,
      collection, offset, count: records.length, records
    }),
    assertShardLimits: (targetBytes, maxBytes) => {
      if (!Number.isInteger(targetBytes) || !Number.isInteger(maxBytes) ||
          targetBytes < 1 || maxBytes < targetBytes) {
        throw new TypeError("予想index shardの容量上限が不正です");
      }
    }
  });
  let sizingChecks = 0;
  function outcome(run) {
    try { return { ok: true, value: JSON.stringify(run()) }; }
    catch (error) { return { ok: false, name: error.name, message: error.message }; }
  }
  function compareArtifacts(source, options, label) {
    const original = JSON.stringify(source);
    const expected = outcome(() => legacy.buildArtifacts(source, options));
    const actual = outcome(() => buildArtifacts(source, options));
    assert.deepEqual(actual, expected, label);
    assert.equal(JSON.stringify(source), original, label + ": source must stay unchanged");
    sizingChecks += 2;
    return expected;
  }
  function sizingIndex(records) {
    return {
      schemaVersion: 4,
      generatedAt: "2026-11-26T16:00:00.000Z",
      sourceFileCount: 2,
      predictions: records,
      verificationPredictions: records.slice(0, 3),
      shadowV2Predictions: [],
      runs: []
    };
  }
  function sizingRecord(index) {
    return {
      raceKey: "sizing-" + index,
      content: ["日本語🚤", "quote:\" slash:\\", "\n\t\u0000", "ASCII"][index % 4],
      nested: { minusZero: -0, finite: index / 10, array: [null, true, false, index] }
    };
  }
  for (const count of [0, 1, 9, 10, 11, 99, 100, 101]) {
    const source = sizingIndex(Array.from({ length: count }, (_, i) => sizingRecord(i)));
    for (const options of [
      { targetBytes: 300, maxBytes: 800 },
      { targetBytes: 1_500, maxBytes: 2_000 },
      { targetBytes: 50_000, maxBytes: 60_000 }
    ]) compareArtifacts(source, options, "size/count/offset boundaries: " + count);
  }
  const numeric = sizingIndex([{
    raceKey: "numeric",
    negativeZero: -0, nonFinite: JSON.parse("1e999"),
    missing: undefined, sparse: [, undefined, NaN, Infinity],
    nested: { value: "🚤\\\"\n" }
  }]);
  compareArtifacts(numeric, { targetBytes: 1_000, maxBytes: 2_000 }, "JSON clone normalization");
  for (const options of [
    { targetBytes: -1, maxBytes: 100 },
    { targetBytes: 10, maxBytes: 9 },
    { targetBytes: 1.5, maxBytes: 100 },
    { targetBytes: 1, maxBytes: Infinity }
  ]) compareArtifacts(sizingIndex([]), options, "same invalid limit error");
  const one = sizingIndex([sizingRecord(1)]);
  const oneBytes = legacy.buildArtifacts(one, { targetBytes: 1_000, maxBytes: 2_000 })
    .shards.find(item => item.descriptor.path.includes("-predictions-")).descriptor.bytes;
  for (const delta of [-1, 0, 1]) {
    compareArtifacts(one, { targetBytes: 1, maxBytes: oneBytes + delta },
      "single > limit and final >= limit: " + delta);
  }
  const three = sizingIndex([sizingRecord(0), sizingRecord(1), sizingRecord(2)]);
  const threeBytes = legacy.buildArtifacts(three, { targetBytes: 2_000, maxBytes: 3_000 })
    .shards.find(item => item.descriptor.path.includes("-predictions-")).descriptor.bytes;
  for (const delta of [-1, 0, 1]) {
    compareArtifacts(three, { targetBytes: threeBytes + delta, maxBytes: 3_000 },
      "target boundary: " + delta);
  }
  // Public splitCollection is still the original, non-normalized path:
  // preserve side-effect order, key-dependent toJSON and thrown errors.
  function publicProbe(splitter, type) {
    const trace = [];
    const rows = [0, 1, 2].map(index => ({
      raceKey: "effect-" + index,
      get value() {
        trace.push("get:" + index);
        if (type === "throw" && index === 1) throw new Error("synthetic getter failure");
        return index;
      },
      toJSON(key) {
        trace.push("toJSON:" + index + ":" + key);
        return { raceKey: this.raceKey, key, value: this.value };
      }
    }));
    const result = outcome(() => splitter("predictions", rows,
      { targetBytes: 150, maxBytes: 300 }));
    return { result, trace };
  }
  for (const type of ["keys", "throw"]) {
    assert.deepEqual(publicProbe(splitCollection, type), publicProbe(legacy.splitCollection, type));
    sizingChecks += 1;
  }
  for (const rows of [[undefined, NaN, -0], Array(3), [null, false, "日本語🚤"]]) {
    assert.deepEqual(
      outcome(() => splitCollection("runs", rows, { targetBytes: 100, maxBytes: 500 })),
      outcome(() => legacy.splitCollection("runs", rows, { targetBytes: 100, maxBytes: 500 }))
    );
    sizingChecks += 1;
  }
  assert.equal(splitCollection.length, legacy.splitCollection.length, "public arity stays three-argument compatible");
  sizingChecks += 1;

  // Count actual record visits inside JSON serialization, not elapsed time.
  // A single sufficiently large shard now serializes each normalized record
  // once for sizing and once for final content; the oracle revisits prefixes.
  function serializedRecordVisits(run) {
    const stringify = JSON.stringify;
    let visits = 0;
    JSON.stringify = function(value, ...args) {
      if (Array.isArray(value) && value.length === 1 && value[0]?.sizingProbe === true) visits += 1;
      if (Array.isArray(value?.records)) visits += value.records.filter(row => row?.sizingProbe === true).length;
      return stringify.call(this, value, ...args);
    };
    try { run(); } finally { JSON.stringify = stringify; }
    return visits;
  }
  const workEvidence = [];
  for (const count of [40, 80]) {
    const source = sizingIndex(Array.from({ length: count }, (_, i) => ({
      raceKey: "work-" + i, sizingProbe: true, content: "x".repeat(40)
    })));
    source.verificationPredictions = [];
    const options = { targetBytes: 100_000, maxBytes: 110_000 };
    const fastVisits = serializedRecordVisits(() => buildArtifacts(source, options));
    const oldVisits = serializedRecordVisits(() => legacy.buildArtifacts(source, options));
    assert.equal(fastVisits, 2 * count, "fast size and final payload only");
    assert.equal(oldVisits, count * (count + 1) / 2 + 2 * count - 1, "oracle keeps repeated growing candidates");
    workEvidence.push({ count, fastVisits, oldVisits });
    sizingChecks += 2;
  }
  console.log("prediction index shard sizing regression: " + sizingChecks +
    " checks passed; work=" + JSON.stringify(workEvidence));
}
