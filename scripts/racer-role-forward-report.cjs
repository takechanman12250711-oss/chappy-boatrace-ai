'use strict';

const { outcome, summarize } = require('./compare-racer-role-ranks.cjs');

const POSITIONS = [2, 3];
const PENDING = new Set(['official-result-missing', 'official-result-pending']);

function summarizeMethod(method, { receipts, duplicateReceipts }, officialResults, targetRaces) {
  const locked = [...receipts.values()].slice(0, targetRaces);
  const byPosition = { 2: [], 3: [] };
  const resultStatusCounts = {};
  let racesWithTiedGroup = 0;
  let comparableResults = 0;
  let comparableRacesWithTiedGroup = 0;
  let pendingRaces = 0;
  let excludedRaces = 0;

  const rows = locked.map(({ snapshot, snapshotHash, artifact }) => {
    const { raceKey, selectedAt, deadlineAt, courses, racers, positions } = snapshot;
    const boats = new Map(Object.entries(racers).map(([boat, registerNo]) => [Number(boat), { registerNo }]));
    const result = outcome(officialResults.get(raceKey), { key: raceKey, deadlineAt, courses, boats });
    const resultStatus = result.excluded || 'comparable';
    resultStatusCounts[resultStatus] = (resultStatusCounts[resultStatus] || 0) + 1;
    if (result.actual) comparableResults++;
    else if (PENDING.has(resultStatus)) pendingRaces++;
    else excludedRaces++;

    const tiedPositions = POSITIONS.filter(position => positions[position]?.fixedPairRanks.length > 0);
    if (tiedPositions.length) {
      racesWithTiedGroup++;
      if (result.actual) comparableRacesWithTiedGroup++;
    }
    for (const position of tiedPositions) {
      const { fixedPairRanks, eligibleGroups } = positions[position];
      byPosition[position].push({ key: raceKey, position, eligibleGroups, ...fixedPairRanks[0], fixedPairRanks, result });
    }

    return { raceKey, snapshotHash, selectedAt, deadlineAt, confirmedAt: artifact.confirmedAt,
      status: tiedPositions.length ? resultStatus : 'no-tied-groups', tiedPositions, positions, result };
  });

  const status = racesWithTiedGroup === 0 ? 'no-tied-groups' :
    comparableRacesWithTiedGroup === 0 ? 'awaiting-comparable-results' : 'comparable-results-available';
  return { method, status, confirmedDistinctRaces: receipts.size, duplicateReceipts,
    fixedCohortRaces: locked.length, outsideFixedCohort: receipts.size - locked.length,
    targetReached: locked.length === targetRaces,
    opportunityCoverage: { screenedRaces: locked.length, racesWithTiedGroup,
      racesWithoutTiedGroup: locked.length - racesWithTiedGroup,
      racesWithSecondPlaceGroup: byPosition[2].length, racesWithThirdPlaceGroup: byPosition[3].length },
    comparableResults, comparableRacesWithTiedGroup, pendingRaces, excludedRaces, resultStatusCounts,
    summaries: Object.fromEntries(POSITIONS.map(position => [position, summarize(byPosition[position])])), rows };
}

function build({ receipts, officialResults, targetRaces = 100 }) {
  if (!Array.isArray(receipts) || !(officialResults instanceof Map) ||
      !Number.isSafeInteger(targetRaces) || targetRaces < 1) throw new TypeError('Invalid racer-role forward report inputs');

  // The caller verifies each receipt and replays its sealed rankings. Fix the
  // first unique races and the cohort limit before consulting official results.
  const cohorts = new Map();
  const ordered = [...receipts].sort((a, b) => Date.parse(a.artifact.confirmedAt) - Date.parse(b.artifact.confirmedAt) ||
    a.snapshotHash.localeCompare(b.snapshotHash));
  for (const receipt of ordered) {
    const { method, raceKey } = receipt.snapshot;
    if (!cohorts.has(method)) cohorts.set(method, { receipts: new Map(), duplicateReceipts: 0 });
    const cohort = cohorts.get(method);
    if (cohort.receipts.has(raceKey)) cohort.duplicateReceipts++;
    else cohort.receipts.set(raceKey, receipt);
  }
  const methods = [...cohorts.keys()].sort().map(method =>
    summarizeMethod(method, cohorts.get(method), officialResults, targetRaces));
  return { version: 'racer-role-forward-report-v1', receiptCount: receipts.length, targetRacesPerMethod: targetRaces,
    status: methods.length ? 'cohorts-available' : 'no-receipts', methods,
    resultUsedForRanking: false, productionChanged: false, usableForPrediction: false, automaticApplication: false,
    decisionGate: { status: 'INSUFFICIENT_EVIDENCE', reason: 'No registered adoption gate' } };
}

module.exports = { build };
