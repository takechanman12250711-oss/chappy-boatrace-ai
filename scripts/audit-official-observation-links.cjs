'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { assess } = require('./build-race-review-progress.js');
const autonomous = require('./independent-autonomous-forward.cjs');

const VERSION = 'official-observation-links-v1';
const NOTE = 'data/note-drafts';
const SEAL = 'data/independent-autonomous-forward';
const SHA = /^[a-f0-9]{64}$/;
const COMMIT = /^[a-f0-9]{40}$/;
const SOURCE_FILE = /^(20\d{6}-(?:0[1-9]|1\d|2[0-4])-(?:[1-9]|1[0-2]))-([a-f0-9]{64})\.json$/;
const BOATS = [1, 2, 3, 4, 5, 6];
const RANK_KEYS = ['version', 'source', 'status', 'registerNo', 'sourceUrl', 'sourceSha256', 'fetchedAt', 'referenceOnly', 'population'];
const WEATHER_NUMBERS = ['temperature', 'waterTemperature', 'windSpeed', 'waveHeight', 'tideLevel'];
const hash = value => createHash('sha256').update(value).digest('hex');
const digest = value => hash(JSON.stringify(value));
const time = Date.parse;

function dateValid(day) {
  if (typeof day !== 'string' || !/^20\d{6}$/.test(day)) return false;
  const iso = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(iso);
}

function dateFiles(root, folder, day) {
  const dir = path.join(root, folder, day);
  return fs.existsSync(dir) ? fs.readdirSync(withinRoot(root, dir), { withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.json')).map(entry => entry.name).sort() : [];
}

function withinRoot(root, file) {
  const resolved = fs.realpathSync(file);
  const local = path.relative(root, resolved);
  if (path.isAbsolute(local) || local.split(path.sep)[0] === '..') throw new Error('source-outside-root');
  return resolved;
}

function sourceBytes(root, file, name) {
  const match = SOURCE_FILE.exec(name);
  if (!fs.lstatSync(file).isFile()) throw new Error('source-not-regular-file');
  const raw = fs.readFileSync(withinRoot(root, file));
  if (!match || hash(raw) === match[2]) return raw;
  // Git may check an LF archive out as CRLF on Windows. Recover it only when
  // the source filename proves the reconstructed bytes are the stored original.
  const lf = Buffer.from(raw.toString('utf8').replace(/\r\n/g, '\n'));
  return hash(lf) === match[2] ? lf : raw;
}

const iso = value => Number.isFinite(time(value)) ? new Date(time(value)).toISOString() : null;
const jstDay = value => Number.isFinite(time(value)) ? new Date(time(value) + 9 * 3600000).toISOString().slice(0, 10).replaceAll('-', '') : null;

function number(value) {
  if (value == null) return null;
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return Number.NaN;
  const text = value.trim();
  if (!text) return null;
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) ? Number(text) : Number.NaN;
}

function rankProjection(rank, registerNo, observedAt) {
  if (rank == null) return null;
  const fields = Object.fromEntries(RANK_KEYS.map(key => [key, rank[key]]));
  const values = BOATS.map(course => rank.byCourse?.[course]);
  if (rank.version !== 'official-course-start-rank-v1' || rank.source !== 'boatrace-official-course' ||
      rank.status !== 'available' || rank.registerNo !== registerNo || rank.referenceOnly !== true ||
      rank.population !== 'general-only-unconfirmed' ||
      rank.sourceUrl !== `https://www.boatrace.jp/owpc/pc/data/racersearch/course?toban=${registerNo}` ||
      !SHA.test(rank.sourceSha256) || !(time(rank.fetchedAt) <= time(observedAt)) ||
      jstDay(rank.fetchedAt) !== jstDay(observedAt) ||
      values.some(value => value !== null && (!Number.isFinite(value) || value < 1 || value > 6))) throw new Error('unverified-rank-source');
  return { ...fields, byCourse: values };
}

function weatherProjection(weather, tideKey) {
  if (!weather || typeof weather !== 'object') throw new Error('weather-unavailable');
  const fields = Object.fromEntries(WEATHER_NUMBERS.map(key => [key, number(weather[key])]));
  const windDirection = String(weather.windDirection || '');
  let directionCode = number(weather.windDirectionCode);
  if (windDirection === '無風' && directionCode === 17) directionCode = null;
  if (Object.values(fields).some(value => value !== null && !Number.isFinite(value)) ||
      directionCode !== null && (!Number.isInteger(directionCode) || directionCode < 0 || directionCode > 16) ||
      weather.windDirection != null && typeof weather.windDirection !== 'string' ||
      weather[tideKey] != null && typeof weather[tideKey] !== 'string' || typeof weather.liveTideAvailable !== 'boolean')
    throw new Error('weather-unavailable');
  return { ...fields, windDirection, directionCode, tideFlow: String(weather[tideKey] || ''), liveTideAvailable: weather.liveTideAvailable };
}

function finishObservation(key, deadlineAt, observedAt, boats, weather) {
  if (typeof observedAt !== 'string' || jstDay(observedAt) !== key.slice(0, 8) || jstDay(deadlineAt) !== key.slice(0, 8) ||
      !(time(observedAt) < time(deadlineAt)) ||
      boats.length !== 6 || boats.some((row, index) => row.boat !== BOATS[index] || !BOATS.includes(row.course) ||
        !/^\d{4}$/.test(row.registerNo) || !['', 'F', 'L'].includes(row.marker) || !Number.isFinite(row.st) || row.st < 0 ||
        !Number.isFinite(row.displayTime) || row.displayTime <= 0) ||
      new Set(boats.map(row => row.course)).size !== 6 || new Set(boats.map(row => row.registerNo)).size !== 6)
    throw new Error('incomplete-observation');
  const core = boats.map(({ rank, ...row }) => row);
  const ranks = boats.map(row => row.rank);
  const boatFactsSha256 = digest(core), rankSourcesSha256 = digest(ranks), weatherSha256 = digest(weather);
  const source = { key, deadlineAt: iso(deadlineAt), observedAt, boatFactsSha256, rankSourcesSha256, weatherSha256 };
  return { ...source, observationId: digest({ version: VERSION, ...source }), recordedRanks: ranks.filter(Boolean).length };
}

function normalObservation(bundle, key) {
  const reviewed = assess(bundle);
  if (reviewed.reason) throw new Error(reviewed.reason);
  const { record } = bundle, { selectedAt, deadlineAt, exhibitionSnapshot } = record;
  const pre = record.prediction.preRaceConditions, observedAt = pre?.sourceFetchedAt;
  if (key !== record.raceKey || !COMMIT.test(bundle.sourceCommit || '') || pre?.source !== 'boatrace-official' ||
      pre.sourceTiming !== 'pre_deadline' || pre.officialResultUsed !== false ||
      !(time(observedAt) <= time(exhibitionSnapshot.capturedAt) && time(selectedAt) === time(bundle.capturedAt) &&
        time(selectedAt) <= time(bundle.generationAudit.auditedAt) && time(bundle.generationAudit.auditedAt) < time(deadlineAt)) ||
      !Array.isArray(pre.boats) || pre.boats.length !== 6) throw new Error('invalid-normal-source');
  const boats = [...pre.boats].sort((a, b) => Number(a.boatNo) - Number(b.boatNo)).map(row => {
    const boat = Number(row.boatNo), course = Number(row.course), registerNo = String(row.registerNo || '');
    const st = number(row.exhibitionST), displayTime = number(row.exhibitionTime);
    const start = exhibitionSnapshot.startExhibition.find(entry => Number(entry.boat) === boat);
    const entry = exhibitionSnapshot.entries.find(entry => Number(entry.boat) === boat);
    const nested = row.startExhibition, marker = row.exhibitionStartMarker;
    if (row.courseOfficial !== true || row.courseMappingSource !== 'official-start-image' || start?.mappingSource !== 'official-start-image' ||
        Number(start.course) !== course || number(start.st) !== st || number(entry?.exhibition?.displayTime) !== displayTime ||
        nested?.isOfficialCourse !== true || nested.mappingSource !== 'official-start-image' || Number(nested.boatNo) !== boat ||
        Number(nested.course) !== course || number(nested.st) !== st || !['', 'F', 'L'].includes(marker) || nested.marker !== marker)
      throw new Error('normal-exhibition-conflict');
    return { boat, course, registerNo, st, marker, displayTime, rank: rankProjection(row.officialStartRank, registerNo, observedAt) };
  });
  return finishObservation(key, deadlineAt, observedAt, boats, weatherProjection(pre.weather, 'tidePhase'));
}

function independentObservation(snapshot) {
  const { input, judgmentContext } = snapshot;
  const { raceKey, deadlineAt, observedAt } = input;
  const boats = input.rows.map(row => {
    const official = judgmentContext.officialEntries.find(entry => entry.boat === row.boat);
    return { boat: row.boat, course: row.course, registerNo: official?.registerNo, st: row.st, marker: row.marker,
      displayTime: row.displayTime, rank: rankProjection(official?.officialStartRank, official?.registerNo, observedAt) };
  });
  return finishObservation(raceKey, deadlineAt, observedAt, boats, weatherProjection(judgmentContext.weather, 'tideFlow'));
}

function readNormal(root, day) {
  const rows = new Map(), archived = new Map(), rejected = [];
  for (const name of dateFiles(root, NOTE, day)) {
    const relative = `${NOTE}/${day}/${name}`;
    let tracked;
    try {
      const match = SOURCE_FILE.exec(name), bytes = sourceBytes(root, path.join(root, relative), name);
      if (!match || !match[1].startsWith(`${day}-`) || hash(bytes) !== match[2]) throw new Error('normal-file-fingerprint');
      const bundle = JSON.parse(bytes);
      const selectedAt = iso(bundle.record?.selectedAt);
      if (bundle.record?.raceKey === match[1] && selectedAt) {
        tracked = { path: relative, sha256: match[2], selectedAt, projectionRejected: null };
        const last = archived.get(match[1]);
        if (!last || selectedAt > last.selectedAt || (selectedAt === last.selectedAt && relative < last.path)) archived.set(match[1], tracked);
      }
      const observation = normalObservation(bundle, match[1]);
      const list = rows.get(match[1]) || [];
      list.push({ path: relative, sha256: match[2], selectedAt, auditedAt: iso(bundle.generationAudit.auditedAt),
        sourceCommit: bundle.sourceCommit, observation });
      rows.set(match[1], list);
    } catch (error) {
      const reason = error instanceof SyntaxError ? 'invalid-json' : error.code || error.message;
      if (tracked) tracked.projectionRejected = reason;
      rejected.push({ path: relative, reason });
    }
  }
  for (const group of rows.values()) group.sort((a, b) => b.selectedAt.localeCompare(a.selectedAt) || a.path.localeCompare(b.path));
  return { rows, archived, rejected };
}

function readIndependent(root, day, protocol) {
  const rows = new Map(), rejected = {};
  const names = dateFiles(root, SEAL, day);
  if (!names.length) return { rows, rejected };
  const temp = fs.realpathSync(os.tmpdir()), dir = fs.mkdtempSync(path.join(temp, 'chappy-observation-audit-'));
  try {
    const sub = path.join(dir, SEAL, day);
    fs.mkdirSync(sub, { recursive: true });
    for (const name of names) {
      try {
        const bytes = sourceBytes(root, path.join(root, SEAL, day, name), name);
        fs.writeFileSync(path.join(sub, name), bytes, { flag: 'wx' });
      } catch (error) {
        const reason = error.code || error.message;
        rejected[reason] = (rejected[reason] || 0) + 1;
      }
    }
    const data = autonomous.cohort(dir, protocol, day, { pairOnly: true });
    for (const [reason, count] of Object.entries(data.rejected)) rejected[reason] = (rejected[reason] || 0) + count;
    for (const entry of data.rows) {
      const { snapshot, artifact } = entry;
      try {
        const observation = independentObservation(snapshot);
        const sha256 = hash(autonomous.json(entry)), name = `${observation.key}-${sha256}.json`;
        if (!fs.existsSync(path.join(sub, name))) throw new Error('independent-file-not-canonical');
        rows.set(observation.key, { path: `${SEAL}/${day}/${name}`, sha256, snapshotHash: entry.snapshotHash,
          sealConfirmedAt: iso(artifact.confirmedAt), workflowHead: snapshot.workflowHead, observation });
      } catch (error) { rejected[error.message] = (rejected[error.message] || 0) + 1; }
    }
  } finally {
    const resolved = fs.realpathSync(dir);
    assert(path.dirname(resolved) === temp && path.basename(resolved).startsWith('chappy-observation-audit-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
  return { rows, rejected };
}

function matchNotes(key, notes, seal, latestArchived = null) {
  const compared = notes.map(note => {
    const observed = note.observation;
    const differences = seal ? ['deadlineAt', 'observedAt', 'boatFactsSha256', 'rankSourcesSha256', 'weatherSha256']
      .filter(field => observed[field] !== seal.observation[field]) : [];
    const sameInput = !!seal && observed.observationId === seal.observation.observationId;
    const linkId = sameInput ? digest({ version: VERSION, observationId: observed.observationId,
      noteSha256: note.sha256, sealSha256: seal.sha256, snapshotHash: seal.snapshotHash }) : null;
    return { ...note, sameInput, differences, linkId,
      sameWorkflowHead: seal ? note.sourceCommit === seal.workflowHead : null };
  });
  const exactCount = compared.filter(note => note.sameInput).length;
  const latest = compared[0] || null;
  let status;
  if (!seal) status = 'independent-unavailable';
  else if (latestArchived?.projectionRejected) status = 'latest-note-unverified';
  else if (!latest) status = 'normal-unavailable';
  else if (exactCount > 1) status = 'multiple-exact-notes';
  else if (latest.sameInput) status = 'latest-matches';
  else status = exactCount ? 'earlier-note-matches' : 'no-match';
  return { key, status, exactCount, independent: seal || null, latestArchived, latestVerifiedNoteSha256: latest?.sha256 || null,
    latestVerifiedNoteMatches: latest?.sameInput ?? false, normalVersions: compared };
}

function buildAudit(root, day) {
  if (!dateValid(day)) throw new Error('Expected a calendar date in YYYYMMDD format');
  const sourceRoot = fs.realpathSync(root);
  const protocol = autonomous.protocol(path.join(__dirname, '..'));
  const normal = readNormal(sourceRoot, day), independent = readIndependent(sourceRoot, day, protocol);
  const byStatus = {};
  const keys = [...new Set([...normal.archived.keys(), ...independent.rows.keys()])].sort();
  const races = keys.map(key => {
    const value = matchNotes(key, normal.rows.get(key) || [], independent.rows.get(key), normal.archived.get(key));
    byStatus[value.status] = (byStatus[value.status] || 0) + 1;
    return value;
  });
  return { version: VERSION, day, researchOnly: true, savedOfficialObservationsOnly: true, resultUsed: false,
    auditSourceSha256: hash(fs.readFileSync(__filename)), independentProtocols: { seal: protocol.hash, pair: protocol.pair.hash,
      flow: protocol.study.hash, partner: protocol.partner.hash, routeWater: protocol.water.hash, weather: protocol.weatherV2.hash },
    normalRejected: normal.rejected, independentRejected: independent.rejected, byStatus, races };
}

if (require.main === module) {
  const [day, root, output, ...extra] = process.argv.slice(2);
  if (extra.length || !day) throw new Error('Usage: node scripts/audit-official-observation-links.cjs YYYYMMDD [archive-root] [new-output.json]');
  const result = buildAudit(path.resolve(root || path.join(__dirname, '..')), day);
  const bytes = `${JSON.stringify(result, null, 2)}\n`;
  if (output) {
    fs.writeFileSync(output, bytes, { flag: 'wx' });
    console.log(JSON.stringify({ day, byStatus: result.byStatus, sha256: hash(bytes) }));
  } else process.stdout.write(bytes);
}

module.exports = { buildAudit, matchNotes, normalObservation, independentObservation };
