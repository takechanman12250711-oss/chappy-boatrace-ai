'use strict';

const input = require('./analysis-input-contract');
const { courseMap, historicalRace } = require('./research-escape-partners.cjs');

const ARMS = ['current', 'allMethods', 'escapeOnly'];
const MATCHUPS = [
  ['allMethodsVsCurrent', 'current', 'allMethods'],
  ['escapeOnlyVsCurrent', 'current', 'escapeOnly'],
  ['escapeOnlyVsAllMethods', 'allMethods', 'escapeOnly'],
];

function validateSnapshot(receipt) {
  const snapshot = receipt?.snapshot;
  const selected = Date.parse(snapshot?.selectedAt);
  const deadline = Date.parse(snapshot?.deadlineAt);
  const confirmed = Date.parse(receipt?.artifact?.confirmedAt);
  if (!snapshot || typeof snapshot.raceKey !== 'string' || input.raceKey(snapshot) !== snapshot.raceKey ||
      !snapshot.raceKey || !/^[a-f0-9]{64}$/.test(receipt.snapshotHash || '') ||
      !(selected <= confirmed && confirmed < deadline) ||
      typeof snapshot.method !== 'string' || !snapshot.method.trim() ||
      !Number.isInteger(snapshot.headBoatNo) || snapshot.headBoatNo < 1 || snapshot.headBoatNo > 6) return false;

  const mapping = snapshot.courseByBoat;
  if (!mapping || Object.keys(mapping).length !== 6 ||
      Object.entries(mapping).some(([boat, course]) => !/^[1-6]$/.test(boat) || !Number.isInteger(course)) ||
      !courseMap(Object.entries(mapping).map(([boat, course]) => ({ boat, course }))) ||
      mapping[snapshot.headBoatNo] !== 1 || !Array.isArray(snapshot.groups) || snapshot.groups.length > 5) return false;

  const pairs = new Set();
  return snapshot.groups.every(group => {
    if (!group || !/^[1-6]-[1-6]$/.test(group.pair || '') || Number(group.pair[0]) !== snapshot.headBoatNo ||
        group.pair[0] === group.pair[2] || pairs.has(group.pair) || typeof group.source !== 'string' || !group.source.trim() ||
        !Array.isArray(group.options) || group.options.length < 1 || group.options.length > 4 ||
        new Set(group.options).size !== group.options.length || group.options.some(ticket =>
          typeof ticket !== 'string' || input.normalizeTicket(ticket) !== ticket || ticket.slice(0, 3) !== group.pair) ||
        !ARMS.every(arm => group.options.includes(group[arm]))) return false;
    pairs.add(group.pair);
    return true;
  });
}

function evaluate(snapshot, result) {
  if (!result) return { status: 'pending' };
  if (!input.isOfficialResultSource(result) || input.raceKey(result) !== snapshot.raceKey) {
    return { status: 'invalid-official-result' };
  }
  if (result.void || result.status === 'void' || result.refund || result.refunded || result.refunds?.length) {
    return { status: 'refund-or-void' };
  }
  if (result.resultAvailable !== true) return { status: 'pending' };
  const method = input.winningMethod(result);
  if (!method) return { status: 'official-method-unavailable' };
  if (method !== '逃げ') return { status: 'non-escape' };

  if (!Array.isArray(result.starts) || !result.starts.every(Boolean) ||
      !Array.isArray(result.finishers) || !result.finishers.every(Boolean) || !historicalRace(result)) {
    return { status: 'official-escape-evidence-unavailable' };
  }
  const actual = input.actualTicket(result);
  const actualCourses = courseMap(result.starts);
  if (Number(actual[0]) !== snapshot.headBoatNo ||
      Object.entries(snapshot.courseByBoat).some(([boat, course]) => actualCourses[boat] !== course)) {
    return { status: 'actual-course-mismatch', actual, actualCourses };
  }

  const group = snapshot.groups.find(group => group.pair === actual.slice(0, 3));
  if (!group) return { status: 'first-second-group-missing', actual };
  if (!group.options.includes(actual)) return { status: 'third-candidate-missing', actual, group };
  return { status: 'comparable', actual, group };
}

function compare(rows, baselineArm, candidateArm) {
  let gained = 0, lost = 0, bothHit = 0, bothMiss = 0, changedTop = 0;
  for (const { actual, group } of rows) {
    const baselineHit = group[baselineArm] === actual;
    const candidateHit = group[candidateArm] === actual;
    if (baselineHit && candidateHit) bothHit++;
    else if (!baselineHit && !candidateHit) bothMiss++;
    else if (candidateHit) gained++;
    else lost++;
    changedTop += Number(group[baselineArm] !== group[candidateArm]);
  }
  return { comparable: rows.length, changedTop, unchangedTop: rows.length - changedTop,
    baselineHits: bothHit + lost, candidateHits: bothHit + gained, gained, lost, bothHit, bothMiss, net: gained - lost };
}

function build({ receipts, officialResults, validateReceipt, targetRaces = 100 }) {
  if (!Array.isArray(receipts) || !(officialResults instanceof Map) || typeof validateReceipt !== 'function' ||
      !Number.isSafeInteger(targetRaces) || targetRaces < 1) throw new TypeError('Invalid forward report inputs');

  const outcomes = new Map();
  const valid = [];
  const rejected = { invalidSnapshot: 0, unconfirmedReceipt: 0 };
  for (const receipt of receipts) {
    if (!validateSnapshot(receipt)) {
      rejected.invalidSnapshot++;
      continue;
    }
    let confirmed;
    try { confirmed = validateReceipt(receipt); } catch { confirmed = false; }
    if (confirmed !== true) {
      rejected.unconfirmedReceipt++;
      continue;
    }
    valid.push(receipt);
  }
  // Fix the first confirmed cohort without reading the result map.
  valid.sort((a, b) => Date.parse(a.artifact.confirmedAt) - Date.parse(b.artifact.confirmedAt) ||
    a.snapshotHash.localeCompare(b.snapshotHash));
  for (const receipt of valid) {
    const { method, raceKey } = receipt.snapshot;
    if (!outcomes.has(method)) outcomes.set(method, { races: new Map(), duplicateReceipts: 0 });
    const cohort = outcomes.get(method);
    if (cohort.races.has(raceKey)) cohort.duplicateReceipts++;
    else cohort.races.set(raceKey, receipt);
  }

  const lockedCohorts = [...outcomes].map(([method, { races, duplicateReceipts }]) => ({
    method, confirmedDistinctRaces: races.size, duplicateReceipts, locked: [...races.values()].slice(0, targetRaces),
  }));
  const methods = lockedCohorts.map(({ method, confirmedDistinctRaces, duplicateReceipts, locked }) => {
    const rows = locked.map(({ snapshot, snapshotHash, artifact }) => ({
      raceKey: snapshot.raceKey,
      selectionKey: snapshotHash,
      selectedAt: snapshot.selectedAt,
      confirmedAt: artifact.confirmedAt,
      groups: snapshot.groups,
      ...evaluate(snapshot, officialResults.get(snapshot.raceKey)),
    }));
    const statusCounts = rows.reduce((counts, row) => {
      counts[row.status] = (counts[row.status] || 0) + 1;
      return counts;
    }, {});
    const comparable = rows.filter(row => row.status === 'comparable');
    const firstSecondGroupRows = rows.filter(row => row.status === 'comparable' || row.status === 'third-candidate-missing');
    const firstSecondGroupRaces = firstSecondGroupRows.length;
    return { method, confirmedDistinctRaces, duplicateReceipts,
      fixedCohortRaces: locked.length, outsideFixedCohort: confirmedDistinctRaces - locked.length,
      targetReached: locked.length === targetRaces, statusCounts,
      officialEscapeMatchingRaces: firstSecondGroupRaces + (statusCounts['first-second-group-missing'] || 0),
      firstSecondGroupRaces, thirdIncludedRaces: comparable.length,
      comparisons: Object.fromEntries(MATCHUPS.map(([key, a, b]) => [key, compare(firstSecondGroupRows, a, b)])), rows };
  });

  return { version: 'escape-third-forward-report-v1', receiptCount: receipts.length, validReceiptCount: valid.length,
    targetRacesPerMethod: targetRaces, rejected, methods, resultUsedForSelection: false,
    productionChanged: false, usableForPrediction: false, automaticApplication: false,
    decisionGate: { status: 'INSUFFICIENT_EVIDENCE', reason: 'No registered adoption gate' } };
}

module.exports = { build };
