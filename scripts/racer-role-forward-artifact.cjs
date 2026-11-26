'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

const REPOSITORY = 'takechanman12250711-oss/chappy-boatrace-ai';
const RETRY_DELAYS = [2000, 4000];
const BATCH_FILE = 'batch.json';
const BATCH_PREFIXES = new Set(['racer-role-rank-forward', 'four-kado-head-forward', 'alternate-head-order-forward', 'escape-partner-order-forward']);

function utcInstant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) return NaN;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return NaN;
  const normalized = new Date(time).toISOString();
  return value === normalized || value === normalized.replace('.000Z', 'Z') ? time : NaN;
}

function verifiedBatchBytes(out) {
  const local = path.join(out, BATCH_FILE);
  const archive = path.join(out, 'downloaded');
  const downloaded = path.join(archive, BATCH_FILE);
  if (!fs.lstatSync(local, { throwIfNoEntry: false })?.isFile() ||
      !fs.lstatSync(archive, { throwIfNoEntry: false })?.isDirectory() ||
      fs.readdirSync(archive).join() !== BATCH_FILE ||
      !fs.lstatSync(downloaded, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('racer_role_artifact_bytes_unverified');
  }
  const bytes = fs.readFileSync(local);
  if (!bytes.equals(fs.readFileSync(downloaded))) throw new Error('racer_role_artifact_bytes_unverified');
  return bytes;
}

async function confirmArtifactNamed(out, spec, prefix, fetcher = fetch, sleep = delay) {
  const id = Number(spec?.id);
  const runId = String(spec?.runId ?? '');
  const runAttempt = String(spec?.runAttempt ?? '');
  const digest = `sha256:${String(spec?.digest ?? '').replace(/^sha256:/, '')}`;
  const { workflowHead, token } = spec ?? {};
  if (!BATCH_PREFIXES.has(prefix) || !/^[1-9]\d*$/.test(String(spec?.id)) || !Number.isSafeInteger(id) ||
      !/^[1-9]\d*$/.test(runId) || !/^[1-9]\d*$/.test(runAttempt) ||
      !/^sha256:[a-f0-9]{64}$/.test(digest) || !/^[a-f0-9]{40}$/.test(workflowHead ?? '') ||
      typeof token !== 'string' || !token.trim()) {
    throw new Error('racer_role_artifact_input_invalid');
  }

  const bytes = verifiedBatchBytes(out);
  const batch = JSON.parse(bytes.toString('utf8'));
  const batchHash = createHash('sha256').update(bytes).digest('hex');
  const url = `https://api.github.com/repos/${REPOSITORY}/actions/artifacts/${id}`;
  let response;
  // Metadata can become visible shortly after the artifact is downloadable.
  for (let attempt = 0; ; attempt++) {
    response = await fetcher(url, {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    });
    const retryable = response.status === 404 || (response.status >= 500 && response.status <= 599);
    if (response.ok || !retryable || attempt === RETRY_DELAYS.length) break;
    await sleep(RETRY_DELAYS[attempt]);
  }
  if (!response.ok) throw new Error('racer_role_artifact_unavailable');

  const metadata = await response.json();
  const rawDate = response.headers.get('date');
  const serverTime = Date.parse(rawDate);
  const confirmedTime = serverTime + 1000;
  const createdAt = metadata?.created_at;
  const name = `${prefix}-${runId}-${runAttempt}`;
  if (!Number.isFinite(serverTime) || new Date(serverTime).toUTCString() !== rawDate ||
      !(utcInstant(createdAt) <= confirmedTime) ||
      metadata.id !== id || metadata.digest !== digest || metadata.name !== name || metadata.url !== url ||
      metadata.expired !== false || String(metadata.workflow_run?.id) !== runId ||
      metadata.workflow_run?.head_sha !== workflowHead) {
    throw new Error('racer_role_artifact_identity');
  }

  // Only the successful remote response supplies time. The caller checks it
  // against each snapshot's cutoff after this bounded retry loop returns.
  return { batch, batchHash, artifact: { id, digest, name, runId, workflowHead, createdAt,
    confirmedAt: new Date(confirmedTime).toISOString() } };
}

function confirmArtifact(out, spec, fetcher, sleep) {
  return confirmArtifactNamed(out, spec, 'racer-role-rank-forward', fetcher, sleep);
}

module.exports = { confirmArtifact, confirmArtifactNamed };
