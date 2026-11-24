'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const forward = require('../scripts/alternate-head-order-forward.cjs');

const hash = value => createHash('sha256').update(value).digest('hex');
const config = 'config/alternate-head-order-forward.json';
const receiptDir = 'data/experiments/alternate-head-order-forward/receipts';
const env = {
  GITHUB_REPOSITORY: 'takechanman12250711-oss/chappy-boatrace-ai', GITHUB_REF: 'refs/heads/main',
  GITHUB_RUN_ID: '10', GITHUB_RUN_ATTEMPT: '1', GITHUB_SHA: 'a'.repeat(40),
  GH_TOKEN: 'fixture', ALTERNATE_HEAD_ORDER_ARTIFACT_ID: '20', ALTERNATE_HEAD_ORDER_ARTIFACT_DIGEST: 'b'.repeat(64),
};

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'alternate-head-order-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, contents) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, contents);
  };
  write(config, fs.readFileSync(path.join(__dirname, '..', config)));
  const spec = forward.protocol(root), raceKey = '20261126-06-7';
  const note = 'verified-note', independent = 'verified-independent';
  const notePath = `data/note-drafts/20261126/${raceKey}-${hash(note)}.json`;
  const independentPath = `data/independent-autonomous-forward/20261126/${raceKey}-${hash(independent)}.json`;
  write(notePath, note);
  write(independentPath, independent);
  const run = { runId: '10', runAttempt: '1', workflowHead: 'a'.repeat(40) };
  const s = {
    version: spec.version, protocolHash: spec.hash, ...run,
    raceKey, date: '20261126', method: `method:${'a'.repeat(64)}`,
    observedAt: '2026-11-26T03:40:00.000Z', selectedAt: '2026-11-26T03:41:00.000Z',
    auditedAt: '2026-11-26T03:41:01.000Z', capturedAt: '2026-11-26T03:42:00.000Z', deadlineAt: '2026-11-26T03:44:00.000Z',
    note: { path: notePath, sha256: hash(note) },
    independent: { path: independentPath, sha256: hash(independent), snapshotHash: 'b'.repeat(64), confirmedAt: '2026-11-26T03:41:20.000Z' },
    profile: { path: 'data/stats/racer-skill-patterns.json', sha256: 'c'.repeat(64), commit: 'a'.repeat(40), lastDate: '20261125' },
    courses: { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 }, racers: { 1: '4101', 2: '4102', 3: '4103', 4: '4104', 5: '4105', 6: '4106' },
    decision: 'supported-order-differs', arms: { current: { tickets: ['1-4-3'] }, candidate: { tickets: ['1-3-4'] } }, evidence: { reference: 'fixture' },
  };
  const batch = `${JSON.stringify({ version: spec.version, protocolHash: spec.hash, ...run, snapshots: [s] })}\n`;
  write('staged/batch.json', batch);
  write('staged/downloaded/batch.json', batch);
  const responses = time => async url => new Response(JSON.stringify({ id: 20, digest: `sha256:${env.ALTERNATE_HEAD_ORDER_ARTIFACT_DIGEST}`,
    name: 'alternate-head-order-forward-10-1', url, expired: false, created_at: '2026-11-26T03:42:15Z',
    workflow_run: { id: 10, head_sha: env.GITHUB_SHA } }), { headers: { date: new Date(time).toUTCString() } });
  return { root, staged: path.join(root, 'staged'), spec, s, write, responses };
}

test('the registration and snapshot allow only one predeadline, same-head order change', t => {
  const { s, spec } = fixture(t);
  assert(forward.validSnapshot(s, spec));
  for (const invalid of [
    { ...s, capturedAt: s.deadlineAt }, { ...s, protocolHash: 'e'.repeat(64) },
    { ...s, profile: { ...s.profile, lastDate: s.date } },
    { ...s, arms: { ...s.arms, candidate: { tickets: ['2-3-4'] } } },
    { ...s, arms: { ...s.arms, candidate: { tickets: ['1-3-4', '1-4-3'] } } },
  ]) assert.equal(forward.validSnapshot(invalid, spec), false);
});

test('the minted receipt binds the uploaded bytes and never settles during the window', async t => {
  const { root, staged, s, responses } = fixture(t);
  assert.deepEqual(await forward.seal(root, staged, env, responses('2026-11-26T03:42:25Z')), { sealed: 1, late: 0 });
  const dir = path.join(root, receiptDir, s.date);
  assert.equal(fs.readdirSync(dir).length, 1);
  const mid = () => Date.parse('2026-11-26T06:00:00Z');
  assert.deepEqual(forward.reportInputs(root, mid), [`/${s.independent.path}`, `/${s.note.path}`]);
  const report = forward.report(root, mid);
  assert.equal(report.sealedRaces, 1);
  assert.equal(report.resultsJoined, false);
  const late = () => Date.parse('2026-12-24T00:00:00+09:00');
  assert(forward.reportInputs(root, late).includes(`/data/results/${s.date}.json`));
});

test('the cutoff rejects a remote confirmation at the deadline and rejects altered readback', async t => {
  const { root, staged, responses, write } = fixture(t);
  assert.deepEqual(await forward.seal(root, staged, env, responses('2026-11-26T03:43:59Z')), { sealed: 0, late: 1 });
  assert.equal(fs.existsSync(path.join(root, receiptDir)), false);
  write('staged/downloaded/batch.json', '{}');
  await assert.rejects(forward.seal(root, staged, env, responses('2026-11-26T03:42:25Z')), /artifact_bytes_unverified/);
});

test('before the window, capture reports zero and creates no batch or result input', t => {
  const { root, spec } = fixture(t);
  const now = () => Date.parse(spec.window.startAt) - 1;
  assert.deepEqual(forward.capture(root, path.join(root, 'out'), env, now), { examined: 0, captured: 0, rejected: {} });
  assert.equal(fs.existsSync(path.join(root, 'out')), false);
  assert.deepEqual(forward.reportInputs(root, now), []);
});
