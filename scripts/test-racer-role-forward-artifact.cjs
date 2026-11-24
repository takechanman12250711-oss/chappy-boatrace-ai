'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createHash } = require('node:crypto');
const { confirmArtifact, confirmArtifactNamed } = require('./racer-role-forward-artifact.cjs');

const URL = 'https://api.github.com/repos/takechanman12250711-oss/chappy-boatrace-ai/actions/artifacts/204';
const SPEC = { id: '204', digest: 'a'.repeat(64), runId: '301', runAttempt: '2', workflowHead: 'b'.repeat(40), token: 'fixture' };
const CREATED = '2030-10-06T01:02:08Z';
const SERVER_DATE = 'Sun, 06 Oct 2030 01:02:10 GMT';
const METADATA = { id: 204, digest: `sha256:${SPEC.digest}`, name: 'racer-role-rank-forward-301-2', url: URL,
  expired: false, created_at: CREATED, workflow_run: { id: 301, head_sha: SPEC.workflowHead } };
const BATCH = { snapshots: [{ raceKey: '20301006-14-5', deadlineAt: '2030-10-06T01:02:11Z' }] };
const BATCH_BYTES = `${JSON.stringify(BATCH)}\n`;

function fixture(t) {
  const temp = fs.realpathSync(os.tmpdir());
  const out = fs.mkdtempSync(path.join(temp, 'chappy-racer-artifact-'));
  t.after(() => {
    assert.equal(path.dirname(fs.realpathSync(out)), temp);
    assert.ok(path.basename(out).startsWith('chappy-racer-artifact-'));
    fs.rmSync(out, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(out, 'downloaded'));
  fs.writeFileSync(path.join(out, 'batch.json'), BATCH_BYTES);
  fs.writeFileSync(path.join(out, 'downloaded', 'batch.json'), BATCH_BYTES);
  return out;
}

function ok(metadata = METADATA, date = SERVER_DATE) {
  return Response.json(metadata, { headers: { date } });
}

test('checks exact bytes and artifact identity at the fixed GitHub API endpoint', async t => {
  const out = fixture(t);
  const confirmed = await confirmArtifact(out, SPEC, async (url, options) => {
    assert.equal(url, URL);
    assert.equal(options.redirect, 'error');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.Authorization, 'Bearer fixture');
    assert.equal(options.headers.Accept, 'application/vnd.github+json');
    return ok();
  });
  assert.deepEqual(confirmed, { batch: BATCH, batchHash: createHash('sha256').update(BATCH_BYTES).digest('hex'),
    artifact: { id: 204, digest: METADATA.digest, name: METADATA.name, runId: '301',
      workflowHead: SPEC.workflowHead, createdAt: CREATED, confirmedAt: '2030-10-06T01:02:11.000Z' } });
});

test('uses only the successful remote response time after bounded 404 and 503 retries', async t => {
  const out = fixture(t);
  const waited = [];
  const responses = [new Response('', { status: 404, headers: { date: SERVER_DATE } }), new Response('', { status: 503 }),
    ok(METADATA, 'Sun, 06 Oct 2030 01:02:16 GMT')];
  const spec = { ...SPEC, digest: METADATA.digest };
  const confirmed = await confirmArtifact(out, spec, async () => responses.shift(), async ms => { waited.push(ms); });
  assert.deepEqual(waited, [2000, 4000]);
  assert.equal(confirmed.artifact.confirmedAt, '2030-10-06T01:02:17.000Z');
  assert.ok(Date.parse(confirmed.artifact.confirmedAt) >= Date.parse(BATCH.snapshots[0].deadlineAt));
});

test('rejects other HTTP errors immediately and stops repeated 404s after three calls', async t => {
  const out = fixture(t);
  for (const [status, expectedCalls] of [[403, 1], [429, 1], [404, 3]]) {
    let calls = 0;
    const waited = [];
    await assert.rejects(confirmArtifact(out, SPEC, async () => {
      calls++;
      return new Response('', { status });
    }, async ms => { waited.push(ms); }), /racer_role_artifact_unavailable/);
    assert.equal(calls, expectedCalls);
    assert.equal(waited.length, expectedCalls - 1);
  }
});

test('rejects digest, id, name, URL, run, head, expiry and remote timestamp inconsistencies', async t => {
  const out = fixture(t);
  const changed = [
    { digest: `sha256:${'c'.repeat(64)}` }, { id: 205 }, { name: 'racer-role-rank-forward-301-1' },
    { url: URL.replace('/204', '/205') }, { expired: true },
    { workflow_run: { ...METADATA.workflow_run, id: 302 } },
    { workflow_run: { ...METADATA.workflow_run, head_sha: 'c'.repeat(40) } },
    { created_at: '2030-10-06T01:02:11.001Z' }, { created_at: '2030-02-30T00:00:00Z' },
  ];
  for (const entry of changed) {
    await assert.rejects(confirmArtifact(out, SPEC, async () => ok({ ...METADATA, ...entry })), /racer_role_artifact_identity/);
  }
  for (const date of ['Saturday, 06-Oct-30 01:02:10 GMT', '']) {
    await assert.rejects(confirmArtifact(out, SPEC, async () => ok(METADATA, date)), /racer_role_artifact_identity/);
  }
});

test('rejects modified or additional downloaded files before accessing metadata', async t => {
  const out = fixture(t);
  const unreachable = async () => assert.fail('metadata lookup must follow archive verification');
  const downloaded = path.join(out, 'downloaded', 'batch.json');
  fs.writeFileSync(downloaded, BATCH_BYTES.replace('\n', '\r\n'));
  await assert.rejects(confirmArtifact(out, SPEC, unreachable), /racer_role_artifact_bytes_unverified/);
  fs.writeFileSync(downloaded, BATCH_BYTES);
  fs.writeFileSync(path.join(out, 'downloaded', 'extra.json'), '{}');
  await assert.rejects(confirmArtifact(out, SPEC, unreachable), /racer_role_artifact_bytes_unverified/);
});

test('requires the separate four-kado artifact name without widening the existing racer-role caller', async t => {
  const out = fixture(t);
  const fourKado = { ...METADATA, name: 'four-kado-head-forward-301-2' };
  const confirmed = await confirmArtifactNamed(out, SPEC, 'four-kado-head-forward', async () => ok(fourKado));
  assert.equal(confirmed.artifact.name, fourKado.name);
  await assert.rejects(confirmArtifact(out, SPEC, async () => ok(fourKado)), /racer_role_artifact_identity/);
  await assert.rejects(confirmArtifactNamed(out, SPEC, 'four-kado-head-forward', async () => ok()), /racer_role_artifact_identity/);
  await assert.rejects(confirmArtifactNamed(out, SPEC, 'other-research', async () => {
    assert.fail('unsupported artifact family must fail before accessing metadata');
  }), /racer_role_artifact_input_invalid/);
});
