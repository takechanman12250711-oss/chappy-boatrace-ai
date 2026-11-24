'use strict';

const { outcome } = require('./compare-racer-role-ranks.cjs');
const { pointBudgetComparison } = require('./frozen-comparison-fairness.cjs');

const VERSION = 'alternate-head-order-forward-report-v1';
const PENDING_RESULTS = new Set(['official-result-missing', 'official-result-pending']);
const increment = (counts, key) => { counts[key] = (counts[key] || 0) + 1; };

function firstReceipts(receipts, startAt, endAt, now) {
  const eligible = [];
  let outsideWindowReceipts = 0, lateReceipts = 0, unavailableAtReportReceipts = 0;
  for (const receipt of receipts) {
    const confirmed = Date.parse(receipt.artifact.confirmedAt);
    if (!(confirmed >= startAt && confirmed < endAt)) outsideWindowReceipts++;
    else if (!(confirmed < Date.parse(receipt.snapshot.deadlineAt))) lateReceipts++;
    else if (confirmed > now) unavailableAtReportReceipts++;
    else eligible.push(receipt);
  }
  const firstByRace = new Map();
  eligible.sort((a, b) => Date.parse(a.artifact.confirmedAt) - Date.parse(b.artifact.confirmedAt) ||
    a.snapshotHash.localeCompare(b.snapshotHash));
  for (const receipt of eligible) {
    const { raceKey } = receipt.snapshot;
    if (!firstByRace.has(raceKey)) firstByRace.set(raceKey, receipt);
  }
  return { firstByRace, duplicateReceipts: eligible.length - firstByRace.size,
    outsideWindowReceipts, lateReceipts, unavailableAtReportReceipts };
}

function project(receipt) {
  const { snapshot, snapshotHash, artifact } = receipt;
  const { raceKey, date, deadlineAt, arms, decision } = snapshot;
  const { current, candidate } = arms;
  if (current.tickets.length !== 1 || candidate.tickets.length !== 1) {
    throw new Error('Alternate head order comparison requires one ticket per arm');
  }
  return { raceKey, date, deadlineAt, snapshotHash, confirmedAt: artifact.confirmedAt, decision,
    current, candidate, changed: current.tickets[0] !== candidate.tickets[0] };
}

function settle(receipt, officialResults) {
  const row = project(receipt);
  const { courses, racers } = receipt.snapshot;
  const boats = new Map(Object.entries(racers).map(([boat, registerNo]) => [Number(boat), { registerNo }]));
  const official = outcome(officialResults.get(row.raceKey), { key: row.raceKey, deadlineAt: row.deadlineAt, courses, boats });
  return { ...row, status: official.excluded || 'comparable',
    result: PENDING_RESULTS.has(official.excluded) ? {} : official };
}

function summarizeMethod(method, receipts, officialResults) {
  const rows = receipts.map(receipt => officialResults ? settle(receipt, officialResults) : project(receipt));
  const changed = rows.filter(row => row.changed);
  const decisionCounts = {};
  for (const row of rows) increment(decisionCounts, typeof row.decision === 'string' ? row.decision : row.decision?.code || row.decision?.status || 'unclassified');
  const changedExamples = changed.slice(0, 10).map(({ raceKey, date, current, candidate, confirmedAt, status, result }) => ({
    raceKey, date, current: current.tickets[0], candidate: candidate.tickets[0], confirmedAt,
    ...(status ? { status, ...(result?.actual ? { actual: result.actual } : {}) } : {}),
  }));
  const progress = { method, sealedRaces: rows.length, changedRaces: changed.length, decisionCounts, changedExamples };
  if (!officialResults) return progress;

  const statuses = {};
  for (const row of rows) increment(statuses, row.status);
  return { ...progress, statuses, all: pointBudgetComparison(rows), changed: pointBudgetComparison(changed), rows };
}

function buildReport(inputs) {
  const { receipts, protocol, now } = inputs;
  const window = protocol?.window;
  const startAt = Date.parse(window?.startAt), endAt = Date.parse(window?.endAt);
  const clock = typeof now === 'number' ? now : Date.parse(now);
  if (!Array.isArray(receipts) || !(startAt < endAt) || !Number.isFinite(clock)) {
    throw new TypeError('Invalid alternate head order report inputs');
  }

  // Lock the first remotely confirmed receipt per race before consulting outcomes.
  const { firstByRace, ...receiptExclusions } = firstReceipts(receipts, startAt, endAt, clock);
  const byMethod = new Map();
  for (const receipt of firstByRace.values()) {
    const { method } = receipt.snapshot;
    if (!byMethod.has(method)) byMethod.set(method, []);
    byMethod.get(method).push(receipt);
  }

  let status = 'period-ended';
  if (clock < startAt) status = 'not-started';
  else if (clock < endAt) status = 'progress-only';
  else if (!firstByRace.size) status = 'no-sealed-races';

  // Do not even access the results argument while the observation window is open.
  const officialResults = status === 'period-ended' ? inputs.officialResults : null;
  if (status === 'period-ended' && !(officialResults instanceof Map)) {
    throw new TypeError('Official result map is required after the observation window');
  }
  const methods = [...byMethod.keys()].sort().map(method => summarizeMethod(method, byMethod.get(method), officialResults));
  return { version: VERSION, status, window, resultsJoined: officialResults !== null, receiptCount: receipts.length,
    sealedRaces: firstByRace.size, changedRaces: methods.reduce((sum, method) => sum + method.changedRaces, 0),
    ...receiptExclusions, methods, resultUsedForRanking: false, productionChanged: false,
    usableForPrediction: false, automaticApplication: false };
}

module.exports = { buildReport };
