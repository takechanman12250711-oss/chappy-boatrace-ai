'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const { buildAudit, matchNotes, normalObservation, independentObservation } = require('../scripts/audit-official-observation-links.cjs');

const date = '20261125', key = `${date}-08-9`;
const time = '2026-11-25T05:03:00.000Z', deadlineAt = '2026-11-25T14:19:00+09:00';
const selectedAt = '2026-11-25T05:04:00.000Z', auditedAt = '2026-11-25T05:04:01.000Z';
const sourceCommit = '1'.repeat(40);

function normal() {
  const boats = Array.from({ length: 6 }, (_, i) => {
    const boat = i + 1, st = (i + 1) / 100, registerNo = String(3000 + boat);
    const rank = { version: 'official-course-start-rank-v1', source: 'boatrace-official-course', status: 'available',
      registerNo, byCourse: { 1: null, 2: 2.1, 3: 3, 4: 4, 5: 5, 6: 6 }, sourceSha256: 'a'.repeat(64),
      sourceUrl: `https://www.boatrace.jp/owpc/pc/data/racersearch/course?toban=${registerNo}`,
      fetchedAt: time, referenceOnly: true, population: 'general-only-unconfirmed' };
    return { boatNo: boat, course: boat, courseOfficial: true, courseMappingSource: 'official-start-image', registerNo,
      exhibitionST: st, exhibitionTime: 6.75, exhibitionStartMarker: '', officialStartRank: rank,
      startExhibition: { boatNo: boat, course: boat, st, marker: '', isOfficialCourse: true, mappingSource: 'official-start-image' } };
  });
  const weather = { windDirection: '無風', windDirectionCode: 17, windSpeed: 0, waveHeight: 0, temperature: 14, waterTemperature: 15,
    tideLevel: null, tidePhase: '', liveTideAvailable: false };
  const tickets = [{ ticket: '1-2-3' }];
  return { version: 'note-draft-bundle-v1', capturedAt: selectedAt, sourceCommit, baselinePracticalTickets: tickets,
    generationAudit: { raceKey: key, contentReady: true, auditedAt },
    record: { raceKey: key, date, jcd: '08', raceNo: 9, selectedAt, deadlineAt, publicationPolicy: 'all-races-v1',
      exhibitionSnapshot: { version: 'note-exhibition-v1', ready: true, capturedAt: selectedAt,
        entries: boats.map(b => ({ boat: b.boatNo, exhibition: { displayTime: b.exhibitionTime } })),
        startExhibition: boats.map(b => ({ boat: b.boatNo, course: b.course, st: b.exhibitionST, mappingSource: 'official-start-image' })) },
      prediction: { preRaceConditions: { source: 'boatrace-official', sourceTiming: 'pre_deadline', officialResultUsed: false,
        sourceFetchedAt: time, boats, weather }, practicalTickets: tickets, candidate24Tickets: tickets } } };
}

function independent(bundle) {
  const pre = bundle.record.prediction.preRaceConditions;
  return { input: { raceKey: key, deadlineAt, observedAt: time, rows: pre.boats.map(b => ({ boat: b.boatNo, course: b.course,
    st: b.exhibitionST, marker: b.exhibitionStartMarker, displayTime: b.exhibitionTime })) },
  judgmentContext: { officialEntries: pre.boats.map(b => ({ boat: b.boatNo, registerNo: b.registerNo, officialStartRank: b.officialStartRank })),
    weather: { ...pre.weather, windDirectionCode: null, tideFlow: '' } } };
}

test('pairs the same saved observation and preserves a separate identity for each note', () => {
  const bundle = normal(), observation = normalObservation(bundle, key), sealed = independentObservation(independent(bundle));
  assert.deepEqual(observation, sealed);
  const note = { observation, sha256: 'b'.repeat(64), sourceCommit };
  const newest = { ...note, sha256: 'c'.repeat(64) };
  const result = matchNotes(key, [newest, note], { observation: sealed, sha256: 'd'.repeat(64), snapshotHash: 'e'.repeat(64), workflowHead: sourceCommit });
  assert.equal(result.status, 'multiple-exact-notes');
  assert.equal(result.latestVerifiedNoteMatches, true);
  assert.equal(result.exactCount, 2);
  assert.notEqual(result.normalVersions[0].linkId, result.normalVersions[1].linkId);
});

test('an equal numeric start rank cannot substitute a different source or capture', () => {
  const bundle = normal(), sealed = independentObservation(independent(bundle));
  const original = normalObservation(bundle, key);
  bundle.record.prediction.preRaceConditions.sourceFetchedAt = '2026-11-25T05:03:01.000Z';
  bundle.record.prediction.preRaceConditions.boats[0].officialStartRank.sourceSha256 = '0'.repeat(64);
  const newest = normalObservation(bundle, key);
  const result = matchNotes(key, [{ observation: newest }, { observation: original }], { observation: sealed });
  assert.equal(result.status, 'earlier-note-matches');
  assert.equal(result.latestVerifiedNoteMatches, false);
  assert.deepEqual(result.normalVersions[0].differences, ['observedAt', 'rankSourcesSha256']);
  assert.equal(result.normalVersions[0].linkId, null);
});

test('retains F/L markers, rejects disagreement, and distinguishes missing wave height from zero', () => {
  const bundle = normal();
  bundle.record.prediction.preRaceConditions.boats[2].exhibitionStartMarker = 'F';
  assert.throws(() => normalObservation(bundle, key), /normal-exhibition-conflict/);
  bundle.record.prediction.preRaceConditions.boats[2].startExhibition.marker = 'F';
  const original = normalObservation(bundle, key), s = independent(bundle);
  assert.equal(independentObservation(s).observationId, original.observationId);
  s.judgmentContext.weather.waveHeight = null;
  s.input.rows[2].marker = '';
  const different = independentObservation(s);
  assert.notEqual(different.weatherSha256, original.weatherSha256);
  assert.notEqual(different.boatFactsSha256, original.boatFactsSha256);
});

test('a missing marker or blank wind speed cannot establish the saved observation', () => {
  const bundle = normal(), original = normalObservation(bundle, key);
  bundle.record.prediction.preRaceConditions.weather.windSpeed = ' ';
  assert.notEqual(normalObservation(bundle, key).weatherSha256, original.weatherSha256);
  delete bundle.record.prediction.preRaceConditions.boats[0].exhibitionStartMarker;
  delete bundle.record.prediction.preRaceConditions.boats[0].startExhibition.marker;
  assert.throws(() => normalObservation(bundle, key), /normal-exhibition-conflict/);
});

test('a rejected latest archive does not give its status to an earlier verified match', () => {
  const bundle = normal(), observation = normalObservation(bundle, key);
  const saved = { observation, sha256: 'a'.repeat(64), sourceCommit };
  const newest = { sha256: 'b'.repeat(64), projectionRejected: 'weather-unavailable' };
  const report = matchNotes(key, [saved], { observation, sha256: 'c'.repeat(64), snapshotHash: 'd'.repeat(64), workflowHead: sourceCommit }, newest);
  assert.equal(report.status, 'latest-note-unverified');
  assert.equal(report.exactCount, 1);
  assert.equal(report.latestArchived, newest);
  assert.equal(report.latestVerifiedNoteSha256, saved.sha256);
});

test('requires independent source timing, never rewrites an archived JSON, and detects a corrupt filename hash', () => {
  const temp = fs.realpathSync(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'chappy-observation-test-'));
  try {
    const late = normal();
    late.generationAudit.auditedAt = deadlineAt;
    assert.throws(() => normalObservation(late, key), /auditUnconfirmed/);
    assert.throws(() => buildAudit(root, '20260230'), /calendar date/);
    const bundle = normal(), lf = `${JSON.stringify(bundle, null, 2)}\n`, crlf = lf.replace(/\n/g, '\r\n');
    const fingerprint = createHash('sha256').update(lf).digest('hex');
    const dir = path.join(root, 'data/note-drafts', date);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${key}-${fingerprint}.json`);
    fs.writeFileSync(file, crlf);
    fs.writeFileSync(path.join(dir, `${key}-${'0'.repeat(64)}.json`), crlf);
    const report = buildAudit(root, date);
    assert.deepEqual(report.byStatus, { 'independent-unavailable': 1 });
    assert.equal(report.normalRejected[0].reason, 'normal-file-fingerprint');
    assert.equal(fs.readFileSync(file, 'utf8'), crlf);
  } finally {
    const resolved = fs.realpathSync(root);
    assert(path.dirname(resolved) === temp && path.basename(resolved).startsWith('chappy-observation-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});

test('does not follow a daily archive directory outside the source root', context => {
  const temp = fs.realpathSync(os.tmpdir()), run = fs.mkdtempSync(path.join(temp, 'chappy-observation-test-'));
  try {
    const root = path.join(run, 'source'), outside = path.join(run, 'outside');
    const allowed = path.join(root, 'data/note-drafts');
    fs.mkdirSync(allowed, { recursive: true });
    fs.mkdirSync(outside);
    try {
      fs.symlinkSync(outside, path.join(allowed, date), process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if (process.platform === 'win32' && error.code === 'EPERM') {
        context.skip('Windows runner does not permit creating a junction');
        return;
      }
      throw error;
    }
    assert.throws(() => buildAudit(root, date), /source-outside-root/);
  } finally {
    const resolved = fs.realpathSync(run);
    assert(path.dirname(resolved) === temp && path.basename(resolved).startsWith('chappy-observation-test-'));
    fs.rmSync(resolved, { recursive: true, force: true });
  }
});
