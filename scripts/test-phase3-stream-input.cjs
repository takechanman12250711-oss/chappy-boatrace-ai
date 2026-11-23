"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { TextDecoder } = require("node:util");
const phase3 = require("./build-improvement-proposal-report");
const theory = require("./build-theory-performance-report");
const input = require("./analysis-input-contract");
const reader = require("./excel-csv-stream-source.cjs");
const readJson = require("./read-json-projection-sync.cjs");
const createCollector = require("./phase3-input-collector.cjs");
const exporter = require("./export-excel-csv.cjs");

// Every value in this file is synthetic. The expected ledger below is authored
// directly from the case specification, without calling a repository function.
const key = (date, jcd, raceNo) => `${date}-${jcd}-${raceNo}`;
function prediction(date, jcd, raceNo, marker, overrides = {}) {
  return {
    raceKey: key(date,jcd,raceNo), date, jcd, raceNo, marker,
    selectedAt: `${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}T09:00:00Z`,
    deadlineAt: `${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}T10:00:00Z`,
    prediction: {
      practicalTickets: [{ticket:'1-2-3', odds:12.3}],
      mainSheet: {honmei:{boatNo:1},taikou:{boatNo:2},ana:{boatNo:3},osae:{boatNo:4}},
      predictedScenarioTitle: 'イン逃げ',
      preRaceConditions: {
        schemaVersion:4, source:'boatrace-official', sourceTiming:'pre_deadline',
        sourceFetchedAt:`${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}T08:59:00Z`,
        officialResultUsed:false,
        boats:[{boatNo:1,course:1,exhibitionST:0.12}],weather:{windSpeed:2}
      },
      verificationEvidence:{generation:{key:'synthetic-v1',zero:0,no:false,nil:null},extra:{keep:'保存'}},
      practicalSelection:{tickets:[{ticket:'1-3-2'}],verificationEvidence:{generation:{key:'selection-v1'},all:{no:false,nil:null,zero:0}}},
      raceFlow:{title:'合成流れ',scenario:{title:'合成枝',unused:'drop'},unused:'drop'},
      internalEvaluation:{syntheticMarker:marker,values:[null,false,0,'🌊']},
      aiCore:{stSlitTheory:{syntheticMarker:marker}}
    },
    theoryTagSnapshot:{schemaVersion:1,tags:[],nil:null,no:false,zero:0,utf8:'艇🌊𠮷'},
    place:'合成水面',
    unusedRuntimePayload:{nested:{text:'捨てても母数を変えない 🛥️ "escape" \\ newline\n'}},
    ...overrides
  };
}
function result(date,jcd,raceNo,marker,overrides={}) {
  return {date,jcd,raceNo,marker,source:'boatrace-official',resultAvailable:true,
    status:'finished',resultTicket:'1-2-3',payout:1200,winningMethod:'逃げ',...overrides};
}
function invalid(reason,raceNo) {
  const p=prediction('20260102','02',raceNo,`exclude-${reason}`), c=p.prediction.preRaceConditions;
  switch(reason) {
    case 'source-timing-not-pre-deadline': c.sourceTiming='after_deadline'; c.officialResultUsed=true; break;
    case 'official-result-flag-not-false': c.officialResultUsed='false';p.officialResultUsedForPrediction=true;break;
    case 'official-result-used': p.prediction.officialResultUsedForEvaluation=true;p.isRetrospective=true;break;
    case 'retrospective-record': p.verificationMode='RETROSPECTIVE';p.selectedAt='invalid';break;
    case 'timestamp-missing': p.selectedAt='2026-02-30T09:00:00Z';c.schemaVersion='invalid';break;
    case 'schema-version-invalid': c.schemaVersion=2.5;c.source='';break;
    case 'source-label-missing': c.source='';c.sourceFetchedAt='';break;
    case 'unsupported-source': c.source='third-party';c.sourceFetchedAt='';break;
    case 'source-fetch-timestamp-missing': c.sourceFetchedAt='';break;
    case 'source-fetched-at-or-after-deadline': c.sourceFetchedAt=p.deadlineAt;p.selectedAt=p.deadlineAt;break;
    case 'source-fetched-after-capture': c.sourceFetchedAt='2026-01-02T09:01:00Z';break;
    case 'captured-at-or-after-deadline': p.selectedAt=p.deadlineAt;break;
    default: throw new Error('unknown_synthetic_case');
  }
  return p;
}
const reasons = [
  'source-timing-not-pre-deadline','official-result-flag-not-false','official-result-used',
  'retrospective-record','timestamp-missing','schema-version-invalid','source-label-missing',
  'unsupported-source','source-fetch-timestamp-missing','source-fetched-at-or-after-deadline',
  'source-fetched-after-capture','captured-at-or-after-deadline'
];
function buildFixture() {
  const p=(n,m,o)=>prediction('20260101','01',n,m,o), b=(n,m,o)=>prediction('20260102','01',n,m,o);
  const a3=p(3,'primary-invalid-no-verification-fallback');a3.prediction.preRaceConditions.sourceTiming='after_deadline';
  const day1={date:'20260101',predictions:[
    p(1,'primary-same-day-first'),p(1,'primary-same-day-last',{selectedAt:'2026-01-01T08:50:00Z'}),
    p(2,'primary-earlier-file-beats-later-verification'),a3,
    p(4,'primary-cross-day-first'),...Array.from({length:7},(_,i)=>p(i+6,`primary-a${i+6}`)),
    p(6,'invalid-key-conflict',{raceKey:'20260101-01-7'})
  ],verificationPredictions:[p(1,'verification-a1'),p(2,'verification-a2'),p(3,'verification-valid-must-not-revive'),p(4,'verification-a4'),p(5,'verification-cross-day-first')],
  shadowV2Predictions:[p(6,'shadow-must-not-overwrite'),b(5,'shadow-only-must-not-enter')],ignoredTopLevel:[{notAnInput:true}]};
  // Last array/file order wins even when the replacement was captured earlier.
  day1.predictions[1].prediction.preRaceConditions.sourceFetchedAt='2026-01-01T08:49:00Z';
  const cross=p(4,'primary-cross-day-last-earlier-capture',{selectedAt:'2026-01-01T08:40:00Z'});
  cross.prediction.preRaceConditions.sourceFetchedAt='2026-01-01T08:39:00Z';
  const day2={date:'20260102',predictions:[cross,
    b(1,'primary-b1-fallback-result-date'),b(2,'primary-b2-last-valid-result'),b(3,'primary-b3-missing-result'),
    b(6,'primary-b6-result-availability-string'),b(7,'primary-b7-japanese-official'),
    b(8,'primary-b8-invalid-later-results-do-not-erase'),b(9,'primary-b9-false-start-is-not-a-contract-gate'),
    ...reasons.map((reason,i)=>invalid(reason,i+1))
  ],verificationPredictions:[p(2,'verification-later-file-still-loses-to-primary'),p(5,'verification-cross-day-last'),
    b(4,'invalid-verification-key-conflict',{raceKey:'20260102-01-3'})],
  shadowV2Predictions:[b(10,'shadow-only-day2')]};
  const r=(n,m,o)=>result('20260101','01',n,m,o), s=(n,m,o)=>result('20260102','01',n,m,o);
  const results1={date:'20260101',races:[
    r(1,'official-a1'),r(2,'official-a2'),r(3,'official-excluded-primary'),r(4,'official-a4'),r(5,'official-a5'),r(6,'official-a6'),
    r(7,'nonofficial',{source:'third-party'}),r(8,'unavailable',{resultAvailable:false}),
    r(9,'not-finished-without-ticket',{status:'not_finished',resultTicket:''}),
    r(10,'void-without-ticket',{status:'void',resultTicket:''}),
    r(11,'not-finished-with-ticket',{status:'not_finished'}),r(12,'void-with-ticket',{status:'void'})
  ]};
  const fallback=s(1,'official-b1-fallback-date');delete fallback.date;
  const results2={date:'20260102',races:[fallback,
    s(2,'official-b2-first'),s(2,'official-b2-last',{resultTicket:'3-2-1',payout:0,winningMethod:'差し'}),
    s(5,'official-shadow-only'),s(6,'availability-not-boolean',{resultAvailable:'true'}),
    s(7,'official-japanese-source',{source:'BOAT RACE公式'}),s(8,'official-b8-retained'),
    s(8,'later-nonofficial-ignored',{source:'third-party',resultTicket:'6-5-4'}),
    s(8,'later-unavailable-ignored',{resultAvailable:false,resultTicket:'6-5-4'}),
    s(8,'later-invalid-ticket-ignored',{resultTicket:'1-1-1'}),
    s(9,'official-false-start-not-filtered',{starts:[{boat:1,falseStart:true}]}),
    ...reasons.map((reason,i)=>result('20260102','02',i+1,`official-excluded-${reason}`))
  ]};
  return {predictions:{'20260101.json':day1,'20260102.json':day2},results:{'20260101.json':results1,'20260102.json':results2}};
}

// Independent, literal oracle: no fixture iteration or repository import is used.
const expected = {
  canonicalMarkers: [
    ['20260101-01-1','primary-same-day-last'],['20260101-01-10','primary-a10'],['20260101-01-11','primary-a11'],['20260101-01-12','primary-a12'],
    ['20260101-01-2','primary-earlier-file-beats-later-verification'],['20260101-01-3','primary-invalid-no-verification-fallback'],
    ['20260101-01-4','primary-cross-day-last-earlier-capture'],['20260101-01-5','verification-cross-day-last'],
    ['20260101-01-6','primary-a6'],['20260101-01-7','primary-a7'],['20260101-01-8','primary-a8'],['20260101-01-9','primary-a9'],
    ['20260102-01-1','primary-b1-fallback-result-date'],['20260102-01-2','primary-b2-last-valid-result'],['20260102-01-3','primary-b3-missing-result'],
    ['20260102-01-6','primary-b6-result-availability-string'],['20260102-01-7','primary-b7-japanese-official'],
    ['20260102-01-8','primary-b8-invalid-later-results-do-not-erase'],['20260102-01-9','primary-b9-false-start-is-not-a-contract-gate'],
    ['20260102-02-1','exclude-source-timing-not-pre-deadline'],['20260102-02-10','exclude-source-fetched-at-or-after-deadline'],
    ['20260102-02-11','exclude-source-fetched-after-capture'],['20260102-02-12','exclude-captured-at-or-after-deadline'],
    ['20260102-02-2','exclude-official-result-flag-not-false'],['20260102-02-3','exclude-official-result-used'],
    ['20260102-02-4','exclude-retrospective-record'],['20260102-02-5','exclude-timestamp-missing'],
    ['20260102-02-6','exclude-schema-version-invalid'],['20260102-02-7','exclude-source-label-missing'],
    ['20260102-02-8','exclude-unsupported-source'],['20260102-02-9','exclude-source-fetch-timestamp-missing']
  ],
  diagnostics:{canonicalPredictionCount:31,preDeadlinePredictionCount:18,excludedPredictionCount:13,
    excludedReasons:{'source-timing-not-pre-deadline':2,'source-fetched-at-or-after-deadline':1,'source-fetched-after-capture':1,
      'captured-at-or-after-deadline':1,'official-result-flag-not-false':1,'official-result-used':1,'retrospective-record':1,
      'timestamp-missing':1,'schema-version-invalid':1,'source-label-missing':1,'unsupported-source':1,'source-fetch-timestamp-missing':1},
    officialResultCount:12,settledJoinCount:12,deduplication:'predictions-preferred-over-verificationPredictions',
    sourceFiles:'data/predictions/YYYYMMDD.json + data/results/YYYYMMDD.json'},
  joined:[
    ['20260101-01-1','primary-same-day-last','official-a1'],['20260101-01-11','primary-a11','not-finished-with-ticket'],
    ['20260101-01-12','primary-a12','void-with-ticket'],['20260101-01-2','primary-earlier-file-beats-later-verification','official-a2'],
    ['20260101-01-4','primary-cross-day-last-earlier-capture','official-a4'],['20260101-01-5','verification-cross-day-last','official-a5'],
    ['20260101-01-6','primary-a6','official-a6'],['20260102-01-1','primary-b1-fallback-result-date','official-b1-fallback-date'],
    ['20260102-01-2','primary-b2-last-valid-result','official-b2-last'],['20260102-01-7','primary-b7-japanese-official','official-japanese-source'],
    ['20260102-01-8','primary-b8-invalid-later-results-do-not-erase','official-b8-retained'],
    ['20260102-01-9','primary-b9-false-start-is-not-a-contract-gate','official-false-start-not-filtered']
  ]
};

const selection = {
  recordProjector: phase3.compactPredictionRecord,
  collections: ["predictions", "verificationPredictions"]
};
const sha256 = value => crypto.createHash("sha256").update(value).digest("hex");

function parse(text, options = selection, chunkBytes = 7) {
  const parser = new reader.ProjectionParser(options);
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const bytes = Buffer.from(text);
  for (let index = 0; index < bytes.length; index += chunkBytes) {
    parser.feed(decoder.decode(bytes.subarray(index, index + chunkBytes), {
      stream: true
    }));
  }
  parser.feed(decoder.decode());
  return parser.finish();
}

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "phase3-stream-input-"));
  const originalDate = global.Date;
  const originalRead = fs.readFileSync;
  const originalStream = fs.createReadStream;
  const originalOpen = fs.openSync;
  const options = {
    root,
    predictionsDir: path.join(root, "data", "predictions"),
    resultsDir: path.join(root, "data", "results")
  };
  const compactOptions = {
    ...options,
    compactPredictionRecord: phase3.compactPredictionRecord
  };
  const fixture = buildFixture();
  const sourceFiles = [];
  let groups = 0;
  const check = async (name, fn) => {
    await fn();
    groups++;
    console.log("phase3 stream: " + name);
  };
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);
  };
  const collector = createCollector({
    inputContract: input,
    theoryPerformance: theory,
    phase3,
    readPredictionDocument: file => readJson(file, selection).predictions
  });

  try {
    // Only generated fixture paths can supply data, including lazy source reads.
    const allowRead = file => {
      const resolved = path.resolve(String(file));
      if (!resolved.startsWith(root + path.sep) && !/\.(?:js|cjs)$/.test(resolved)) {
        throw new Error("synthetic_data_path_required");
      }
    };
    fs.readFileSync = function(file, ...args) {
      allowRead(file);
      return originalRead.call(this, file, ...args);
    };
    fs.createReadStream = function(file, ...args) {
      allowRead(file);
      return originalStream.call(this, file, ...args);
    };
    fs.openSync = function(file, ...args) {
      allowRead(file);
      return originalOpen.call(this, file, ...args);
    };
    global.Date = class FrozenDate extends originalDate {
      constructor(...args) {
        super(...(args.length ? args : ["2026-01-03T00:00:00.000Z"]));
      }
      static now() { return originalDate.parse("2026-01-03T00:00:00.000Z"); }
    };

    for (const kind of ["predictions", "results"]) {
      for (const [name, document] of Object.entries(fixture[kind]).reverse()) {
        const file = path.join(root, "data", kind, name);
        write(file, JSON.stringify(document));
        sourceFiles.push(file);
      }
    }
    write(path.join(options.resultsDir, "19990101.json"), "invalid JSON: unwanted date");
    const before = sourceFiles.map(file => sha256(fs.readFileSync(file)));

    await check("independent literal winners, twelve exclusion reasons and diagnostics", () => {
      assert.deepEqual(input.collectCanonicalPredictions(options.predictionsDir)
        .map(row => [input.raceKey(row), row.marker]), expected.canonicalMarkers);
      const baseline = input.buildDefaultCohort(compactOptions);
      const actual = collector.collectCohort(options);
      assert.deepEqual(actual, baseline);
      assert.deepEqual(actual.diagnostics, expected.diagnostics);
      assert.deepEqual(actual.records.map(row => [
        row.__analysisRaceKey, row.marker, row.__officialResult.marker
      ]), expected.joined);
      const normalized = theory.collect(compactOptions);
      assert.deepEqual(collector.collectTheory(options), normalized);
      assert.deepEqual(phase3.collectAnalysis(options), {
        records: normalized.records.map(phase3.normalizeAnalysisRecord).filter(Boolean),
        diagnostics: normalized.diagnostics
      });
    });

    await check("Phase3 projection idempotence, every retained subtree and input immutability", () => {
      for (const day of Object.values(fixture.predictions)) {
        for (const collection of selection.collections) {
          for (const record of day[collection]) {
            const beforeRecord = structuredClone(record);
            const once = phase3.compactPredictionRecord(record);
            assert.deepEqual(phase3.compactPredictionRecord(once), once);
            assert.deepEqual(record, beforeRecord);
          }
        }
      }
      const actual = phase3.collectAnalysis(options).records[0];
      const raw = fixture.predictions["20260101.json"].predictions[1];
      const projected = phase3.compactPredictionRecord(raw);
      for (const key of Object.keys(projected)) assert.deepEqual(actual[key], projected[key]);
      for (const key of ["practicalTickets", "verificationEvidence", "practicalSelection",
        "mainSheet", "preRaceConditions", "raceFlow", "internalEvaluation", "aiCore"]) {
        assert.deepEqual(actual.prediction[key], projected.prediction[key]);
      }
    });

    await check("default CSV projection, tables and serialized output remain unchanged", () => {
      for (const day of Object.values(fixture.predictions)) {
        const projected = parse(JSON.stringify(day), {});
        const args = {
          sourceRef: "0".repeat(40), date: day.date,
          metadata: { sourceSha256: "0".repeat(64) },
          files: Object.fromEntries(["results", "schedule", "before"]
            .map(name => [name, { absent: true }]))
        };
        const expectedTables = exporter.createTables({ ...args, predictions: day });
        const actualTables = exporter.createTables({ ...args,
          predictions: projected.predictions,
          ignoredCollections: projected.ignoredCollections });
        assert.deepEqual(actualTables, expectedTables);
        for (const [name, rows] of Object.entries(actualTables.tables)) {
          assert.equal(exporter.csv(exporter.TABLES[name], rows),
            exporter.csv(exporter.TABLES[name], expectedTables.tables[name]));
        }
      }
    });

    await check("shadow null ignored, native -0/Infinity and undefined survive direct memory", () => {
      const nativeRoot = path.join(root, "native");
      const nativeOptions = { root: nativeRoot };
      const record = prediction("20260101", "03", 1, "native-scalars");
      record.prediction.internalEvaluation.native = "SENTINEL";
      const raw = JSON.stringify({ predictions: [record], shadowV2Predictions: [null, false, 0] })
        .replace('"SENTINEL"', "[-0,1e400]");
      const file = path.join(nativeRoot, "data", "predictions", "20260101.json");
      write(file, raw);
      write(path.join(nativeRoot, "data", "results", "20260101.json"),
        JSON.stringify({ races: [result("20260101", "03", 1, "native-result")] }));
      const parsed = readJson(file, selection);
      const values = parsed.predictions.predictions[0].prediction.internalEvaluation.native;
      assert.ok(Object.is(values[0], -0));
      assert.equal(values[1], Infinity);
      assert.equal(parsed.predictions.predictions[0].capturedAt, undefined);
      assert.equal(Object.hasOwn(parsed.predictions, "shadowV2Predictions"), false);
      const baseline = theory.collect({ ...nativeOptions,
        compactPredictionRecord: phase3.compactPredictionRecord });
      assert.deepEqual(phase3.collectAnalysis(nativeOptions), {
        records: baseline.records.map(phase3.normalizeAnalysisRecord).filter(Boolean),
        diagnostics: baseline.diagnostics
      });
      const projected = phase3.compactPredictionRecord(JSON.parse(raw).predictions[0]);
      assert.deepEqual(phase3.compactPredictionRecord(projected), projected);
      assert.notDeepEqual(JSON.parse(JSON.stringify(projected)), projected);
      assert.throws(() => parse(raw, { recordProjector: phase3.compactPredictionRecord }), TypeError);
    });

    await check("duplicate root collections use native last-key-wins", () => {
      const first = prediction("20260101", "01", 1, "first");
      const last = prediction("20260101", "01", 1, "last");
      const text = '{"predictions":[' + JSON.stringify(first) +
        '],"predictions":[' + JSON.stringify(last) +
        '],"verificationPredictions":null,"shadowV2Predictions":[null]}';
      const actual = parse(text, selection, 1);
      assert.deepEqual(actual.predictions.predictions,
        JSON.parse(text).predictions.map(phase3.compactPredictionRecord));
      assert.equal(actual.predictions.verificationPredictions, null);
      assert.equal(actual.ignoredCollections.shadowV2Predictions, 1);
    });

    await check("nonarray collections ignored and selected null fails like baseline", () => {
      const variant = path.join(root, "variant");
      const opts = { root: variant, compactPredictionRecord: phase3.compactPredictionRecord };
      const file = path.join(variant, "data", "predictions", "20260101.json");
      for (const value of [null, false, 0, {}, "🌊"]) {
        write(file, JSON.stringify({ predictions: value }));
        assert.deepEqual(collector.collectCohort(opts), input.buildDefaultCohort(opts));
      }
      write(file, '{"predictions":[null]}');
      assert.throws(() => collector.collectCohort(opts), TypeError);
      assert.throws(() => input.buildDefaultCohort(opts), TypeError);
    });

    await check("every JSON token validated, including ignored shadow data", () => {
      for (const text of ['{"shadowV2Predictions":[{"ignored":@}]}', '{"x":01}',
        '{"x":truX}', '{"x":"\\q"}', '{"x":"\\u00xx"}', '{"x":[1,]}',
        '{"x":"\u0001"}', '{} false', '{"predictions":[{}]']) {
        assert.throws(() => parse(text, selection, 1));
      }
      for (const text of ["null", "[]", "false", "0", '"text"']) {
        assert.doesNotThrow(() => JSON.parse(text));
        assert.throws(() => parse(text), /stream_root_object_required/);
      }
    });

    await check("parser limits remain enforced; ignored shadow does not consume selected caps", () => {
      const cases = [
        ['{"predictions":[{"x":"12345678"}]}', { recordBytes: 4 }],
        ['{"date":"20260101"}', { rootValueBytes: 4 }],
        ['{"longkey":0}', { keyBytes: 4 }],
        ['{"ignore":123}', { numberChars: 2 }],
        ['{"ignore":[[[]]]}', { depth: 2 }],
        ['{"predictions":[{},{}]}', { snapshots: 1 }],
        ['{"predictions":[{}]}', { projectionBytes: 1 }]
      ];
      for (const [text, limits] of cases) {
        assert.throws(() => parse(text, { ...selection, limits }), /stream_/);
      }
      assert.throws(() => reader.normalizeLimits({ sourceBytes: reader.DEFAULTS.sourceBytes + 1 }), /stream_invalid_limits/);
      assert.throws(() => new reader.ProjectionParser({ recordProjector: null }), /stream_invalid_record_projector/);
      assert.throws(() => new reader.ProjectionParser({ collections: ["unknown"] }), /stream_invalid_collections/);
      assert.throws(() => new reader.ProjectionParser({ collections: ["predictions", "predictions"] }), /stream_invalid_collections/);
      const text = '{"shadowV2Predictions":[null,{"unused":"' + "x".repeat(1000) + '"}]}';
      const ignored = parse(text, { ...selection,
        limits: { recordBytes: 8, snapshots: 1, projectionBytes: 8 } });
      assert.equal(ignored.metrics.records, 0);
      assert.equal(ignored.metrics.retainedProjectionBytes, 0);
      assert.throws(() => parse(text, { limits: { recordBytes: 8 } }), /stream_record_or_root_value_bytes_limit/);
    });

    await check("strict UTF8, 64KiB read boundary, source fingerprint and byte cap", () => {
      const file = path.join(root, "boundary.json");
      const raw = Buffer.from('{"unused":"' + "x".repeat(65523) +
        '🌊𠮷","predictions":[],"verificationPredictions":[]}');
      write(file, raw);
      const metadata = { sourceBytes: raw.length, sourceSha256: sha256(raw) };
      assert.equal(readJson(file, { ...selection, metadata }).sourceSha256, metadata.sourceSha256);
      assert.throws(() => readJson(file, { ...selection,
        metadata: { ...metadata, sourceSha256: "0".repeat(64) } }), /stream_source_fingerprint_mismatch/);
      assert.throws(() => readJson(file, { ...selection,
        limits: { sourceBytes: raw.length - 1 } }), /stream_source_bytes_limit/);
      const text = JSON.stringify({ predictions: [prediction("20260101", "01", 1, "🌊𠮷")] });
      for (const width of [1, 2, 3, 4, 7, 65536]) {
        assert.deepEqual(parse(text, selection, width).predictions.predictions,
          JSON.parse(text).predictions.map(phase3.compactPredictionRecord));
      }
      write(file, Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xc3, 0x28, 0x22, 0x7d]));
      assert.doesNotThrow(() => JSON.parse(fs.readFileSync(file, "utf8")));
      assert.throws(() => readJson(file, selection), /encoded data/);
    });

    await check("synthetic gzip fingerprints, UTF8 and bounds remain enforced", async () => {
      const raw = Buffer.from(JSON.stringify(fixture.predictions["20260101.json"]));
      const compressed = zlib.gzipSync(raw);
      const file = path.join(root, "synthetic.gz");
      write(file, compressed);
      const metadata = { date: "20260101", sourceBytes: raw.length,
        sourceSha256: sha256(raw), archiveBytes: compressed.length,
        archiveSha256: sha256(compressed) };
      const actual = await reader.readArchive(file, metadata, selection);
      assert.deepEqual(actual.predictions.predictions,
        JSON.parse(raw).predictions.map(phase3.compactPredictionRecord));
      for (const field of ["sourceSha256", "archiveSha256"]) {
        await assert.rejects(reader.readArchive(file, { ...metadata,
          [field]: "0".repeat(64) }, selection), /stream_.*_fingerprint_mismatch/);
      }
      for (const field of ["sourceBytes", "archiveBytes"]) {
        await assert.rejects(reader.readArchive(file, metadata, { ...selection,
          limits: { [field]: metadata[field] - 1 } }), /stream_.*_bytes_limit/);
        await assert.rejects(reader.readArchive(file, { ...metadata, [field]: 1 }, {
          ...selection, limits: { [field]: metadata[field] - 1 }
        }), /stream_.*_bytes_limit/);
      }
      const bad = Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0xc3, 0x28, 0x22, 0x7d]);
      const badCompressed = zlib.gzipSync(bad);
      write(file, badCompressed);
      await assert.rejects(reader.readArchive(file, { ...metadata, sourceBytes: bad.length,
        sourceSha256: sha256(bad), archiveBytes: badCompressed.length,
        archiveSha256: sha256(badCompressed) }, selection), /encoded data/);
    });

    await check("ENOENT-only fallback matches native loader; every other error propagates", () => {
      const missing = Object.assign(new Error("removed after listing"), { code: "ENOENT" });
      const guardedRead = fs.readFileSync;
      let baseline;
      try {
        fs.readFileSync = function(file, ...args) {
          if (file.startsWith(options.predictionsDir + path.sep)) throw missing;
          return guardedRead.call(this, file, ...args);
        };
        baseline = input.buildDefaultCohort(compactOptions);
      } finally {
        fs.readFileSync = guardedRead;
      }
      const failing = error => createCollector({ inputContract: input,
        theoryPerformance: theory, phase3,
        readPredictionDocument() { throw error; } });
      assert.deepEqual(failing(missing).collectCohort(options), baseline);
      for (const error of [Object.assign(new Error("no access"), { code: "EACCES" }),
        new SyntaxError("invalid JSON"), new Error("stream_source_bytes_limit"),
        new TypeError("invalid UTF8")]) {
        assert.throws(() => failing(error).collectCohort(options), caught => caught === error);
      }
    });

    assert.deepEqual(sourceFiles.map(file => sha256(fs.readFileSync(file))), before);
    assert.throws(() => fs.readFileSync(path.join(__dirname, "..", "data", "predictions", "20260101.json")), /synthetic_data_path_required/);
    console.log(`phase3 stream input: ${groups} synthetic groups passed`);
  } finally {
    global.Date = originalDate;
    fs.readFileSync = originalRead;
    fs.createReadStream = originalStream;
    fs.openSync = originalOpen;
    fs.rmSync(root, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.stack);
    process.exitCode = 1;
  });
}
module.exports = { main };

