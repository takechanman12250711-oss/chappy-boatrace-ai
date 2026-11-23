'use strict';

// Retrospective candidate-stage study. This module does not write predictions.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const input = require('./analysis-input-contract');
const { dates, readDay } = require('./eight-ticket-promotion-report-source.cjs');
const { pointBudgetComparison } = require('./frozen-comparison-fairness.cjs');
const { courseMap } = require('./research-escape-partners.cjs');
const { buildBaselines, rateEvidence, verifiedOptions } = require('../js/racer-role-strengths.cjs');

const version = 'racer-role-candidate-ranks-retrospective-v1';
const profilePath = 'data/stats/racer-skill-patterns.json';
const root = path.join(__dirname, '..');
const positions = { 2: 'seconds', 3: 'thirds' };
const sha256 = raw => createHash('sha256').update(raw).digest('hex');
function validDate(date) {
  if (typeof date !== 'string' || !/^\d{8}$/.test(date)) return false;
  const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`;
  const parsed = new Date(`${iso}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(iso);
}
const validTicket = ticket => typeof ticket === 'string' && /^([1-6]-){2}[1-6]$/.test(ticket) &&
  new Set(ticket.split('-')).size === 3;

function historyValid(data, availableAt, raceDate, capturedAt) {
  return data?.schemaVersion === 1 && data.source === 'boatrace-official' && data.racers && typeof data.racers === 'object' &&
    validDate(data.firstDate) && validDate(data.lastDate) && data.firstDate <= data.lastDate &&
    data.lastDate === data.analysisWindow?.latestDate && data.lastDate < raceDate &&
    Date.parse(data.generatedAt) <= Date.parse(availableAt) && Date.parse(availableAt) <= Date.parse(capturedAt);
}

function gitHistory(repo, revision) {
  const git = (...args) => execFileSync('git', args, { cwd: repo, maxBuffer: 32 * 1024 * 1024 });
  const versions = git('log', '--first-parent', '--format=%H%x09%cI', revision, '--', profilePath)
    .toString('utf8').trim().split(/\r?\n/).filter(Boolean).map(line => line.split('\t'));
  let cached;
  return (raceDate, capturedAt) => {
    const entry = versions.find(([, time]) => Date.parse(time) <= Date.parse(capturedAt));
    if (!entry) return null;
    const [commit, availableAt] = entry;
    if (cached?.source.commit !== commit) {
      const raw = git('show', `${commit}:${profilePath}`);
      const data = JSON.parse(raw.toString('utf8'));
      const { generatedAt, lastDate, raceCount } = data;
      cached = { data, source: { commit, availableAt, generatedAt, lastDate, raceCount, sha256: sha256(raw) },
        baselines: buildBaselines(data.racers || {}) };
    }
    return historyValid(cached.data, availableAt, raceDate, capturedAt) ? cached : null;
  };
}

function anchoredGroup(options, tickets, position) {
  const groups = new Map();
  const savedOrder = new Map(tickets.map((ticket, index) => [ticket, index]));
  // Rank groups using only existing priority and final saved ticket order.
  // Selection, eligibility and point budgets are identical in the three arms.
  for (const option of options) {
    if (!validTicket(option.ticket) || option.scenarioId !== `canonical:${option.tickets[0]}`) continue;
    const fixed = option.tickets.filter((_, i) => i !== position - 1).join('-');
    const key = JSON.stringify([option.scenario, fixed]);
    if (!groups.has(key)) groups.set(key, { key, fixed, source: option.source, scenario: option.scenarioId, choices: new Map() });
    const choices = groups.get(key).choices;
    if (!choices.has(option.ticket) || choices.get(option.ticket).priority < option.priority) choices.set(option.ticket, option);
  }
  const groupOrder = (a, b) => a.savedIndex - b.savedIndex || b.priority - a.priority || a.key.localeCompare(b.key);
  const tied = [];
  for (const group of groups.values()) {
    const candidates = [...group.choices.values()];
    const priority = Math.max(...candidates.map(row => row.priority));
    const choices = candidates.filter(row => row.priority === priority);
    const savedIndex = tickets.findIndex(ticket => choices.some(row => row.ticket === ticket));
    if (savedIndex < 0 || choices.length < 2) continue;
    choices.sort((a, b) => (savedOrder.get(a.ticket) ?? tickets.length) -
      (savedOrder.get(b.ticket) ?? tickets.length) || a.ticket.localeCompare(b.ticket));
    tied.push({ ...group, savedIndex, priority, choices });
  }
  const byFixed = new Map();
  for (const group of tied.sort(groupOrder)) {
    if (!byFixed.has(group.fixed)) byFixed.set(group.fixed, group);
  }
  return { eligibleGroups: tied.length, group: tied[0] || null, groups: [...byFixed.values()] };
}

function rank(group, position, boats, history) {
  const fixed = group.fixed, metric = positions[position];
  const current = group.choices[0].ticket;
  const outcome = { fixed, source: group.source, scenario: group.scenario, priority: group.priority,
    current: { tickets: [current] }, courseOnly: { tickets: [current] }, racer: { tickets: [current] },
    status: 'history-unavailable', alternatives: group.choices.map(row => row.ticket) };
  if (!history) return outcome;
  const scoring = group.choices.map(choice => {
    const boat = boats.get(choice.tickets[position - 1]);
    const racer = history.data.racers[boat.registerNo];
    const course = Number(boat.course);
    if (racer?.registerNo !== String(boat.registerNo)) return null;
    const recent = rateEvidence(racer, history.baselines, 'recent1Year', course, metric);
    const previous = rateEvidence(racer, history.baselines, 'previous2Years', course, metric);
    if (!recent || !previous || recent.starts < 30) return null;
    const pooled = history.baselines.recent1Year[course][metric];
    const courseRate = pooled.count / pooled.starts;
    const supported = recent.supported && previous.supported;
    const racerRate = courseRate + (supported ? recent.delta : 0);
    return { ticket: choice.ticket, course, courseRate, racerRate, supported,
      recentStarts: recent.starts, recentCount: recent.count, previousStarts: previous.starts, previousCount: previous.count };
  });
  if (scoring.some(row => !row)) return { ...outcome, status: 'choice-history-unavailable' };
  const top = key => scoring.reduce((first, option) => option[key] > first[key] ? option : first).ticket;
  return { ...outcome, status: 'ranked', courseOnly: { tickets: [top('courseRate')] },
    racer: { tickets: [top('racerRate')] }, strengths: scoring };
}

function prepare(record) {
  const key = input.raceKey(record);
  const beforeDeadline = input.preDeadlineReason(record);
  if (!key || beforeDeadline || !Number.isFinite(Date.parse(record.selectedAt)) || !Number.isFinite(Date.parse(record.deadlineAt))) {
    return { excluded: beforeDeadline || 'missing-identity-or-time' };
  }
  const prediction = record.prediction;
  const rows = prediction?.preRaceConditions?.boats;
  const courses = Array.isArray(rows) && rows.every(Boolean) ? courseMap(rows, true) : null;
  if (!courses || rows.some(boat => !/^\d{4}$/.test(String(boat.registerNo))) ||
      new Set(rows.map(boat => String(boat.registerNo))).size !== 6) return { excluded: 'official-course-or-racer-unavailable' };
  const tickets = Array.isArray(prediction?.practicalTickets) ? prediction.practicalTickets.map(row => row?.ticket) : [];
  const evidence = prediction?.practicalSelection?.candidateValidationEvidence;
  if (!tickets?.length || tickets.length > 10 || tickets.some(ticket => !validTicket(ticket)) ||
      new Set(tickets).size !== tickets.length || evidence?.status !== 'captured' || evidence.resultUsedForGeneration !== false ||
      !Array.isArray(evidence.branches) || !Array.isArray(evidence.observations) ||
      evidence.observations.some(row => !row || (row.purchaseEligible === true &&
        (!Array.isArray(row.validPurchaseBranchIds) || !Array.isArray(row.coverage) || row.coverage.some(claim => !claim)))) ||
      JSON.stringify(evidence.finalSelectedTickets) !== JSON.stringify(tickets)) return { excluded: 'selection-evidence-unavailable' };
  const options = verifiedOptions({ ...evidence, branches: evidence.branches.filter(branch => branch?.qualified === true) });
  const groups = Object.fromEntries([2, 3].map(position => [position, anchoredGroup(options, tickets, position)]));
  return { key, capturedAt: record.selectedAt, deadlineAt: record.deadlineAt, courses,
    boats: new Map(rows.map(row => [Number(row.boatNo), row])), groups };
}

function outcome(rows, race) {
  if (!rows?.length) return { excluded: 'official-result-missing' };
  const validate = row => {
    const invalid = { excluded: 'official-result-invalid' };
    const [date, venue, number] = race.key.split('-');
    if (row?.date !== date || String(row.jcd) !== venue || String(row.raceNo) !== number ||
        !input.isOfficialResultSource(row)) return invalid;
    const courseRows = row.starts;
    if (row.void || row.status === 'void' || row.refund || row.refunded || row.hasRefund || row.refunds?.length ||
        (Array.isArray(courseRows) && courseRows.some(start => start?.falseStart || start?.lateStart))) return { excluded: 'refund-or-void' };
    if (row.resultAvailable !== true) return { excluded: 'official-result-pending' };
    if (row.status !== 'finished' || !(Date.parse(row.checkedAt) >= Date.parse(race.deadlineAt)) ||
        row.resultUrl !== `https://www.boatrace.jp/owpc/pc/race/raceresult?hd=${date}&jcd=${venue}&rno=${number}`) return invalid;
    const courses = Array.isArray(courseRows) && courseRows.every(Boolean) ? courseMap(courseRows) : null;
    const finishers = row.finishers;
    if (!courses || !Array.isArray(finishers) || finishers.length !== 6 ||
        finishers.some(f => !race.boats.has(Number(f?.boat)) ||
          String(f.registerNo) !== String(race.boats.get(Number(f.boat)).registerNo) ||
          !/^[1-6]$/.test(String(f?.rank))) ||
        new Set(finishers.map(f => Number(f.boat))).size !== 6 || new Set(finishers.map(f => Number(f.rank))).size !== 6) return invalid;
    const finish = [...finishers].sort((a, b) => a.rank - b.rank).map(f => Number(f.boat));
    const actual = finish.slice(0, 3).join('-');
    if (input.normalizeTicket(row.trifecta?.combination) !== actual || input.actualTicket(row) !== actual) return invalid;
    if (Object.keys(courses).some(boat => courses[boat] !== race.courses[boat])) return { excluded: 'course-changed' };
    return { actual, finish };
  };
  const results = rows.map(validate);
  if (results.some(result => JSON.stringify(result) !== JSON.stringify(results[0]))) return { excluded: 'conflicting-official-results' };
  return results[0];
}

function summarize(rows) {
  const pairs = [['current', 'courseOnly'], ['current', 'racer'], ['courseOnly', 'racer']];
  const compare = data => Object.fromEntries(pairs.map(([baselineKey, candidateKey]) => {
    const summary = pointBudgetComparison(data, { baselineKey, candidateKey });
    const { evaluatedRaces, pointBudgetsEqual, changedTicketsReplayed, baseline, candidate, gainedHits, lostHits } = summary;
    if (!pointBudgetsEqual || summary.inputIssues.length) throw new Error('Candidate comparison violated the paired budget');
    const changedComparableRanks = data.filter(row => row.result.actual &&
      row[baselineKey].tickets[0] !== row[candidateKey].tickets[0]).length;
    return [`${baselineKey}Vs${candidateKey[0].toUpperCase()}${candidateKey.slice(1)}`,
      { evaluatedRaces, pointBudgetsEqual, changedRanks: changedTicketsReplayed, changedComparableRanks,
        baseline, candidate, gainedHits, lostHits }];
  }));
  const ranked = rows.filter(row => row.status === 'ranked');
  const fixedPair = row => row.result.actual?.split('-').filter((_, i) => i !== row.position - 1).join('-');
  const fixedPairMatched = rows.filter(row => fixedPair(row) === row.fixed);
  const matchingOtherPairs = rows.flatMap(row => {
    const actualPair = fixedPair(row);
    const pair = row.fixedPairRanks?.find(group => group.fixed === actualPair);
    return pair ? [{ ...row, ...pair }] : [];
  });
  return { tiedGroups: rows.reduce((sum, row) => sum + row.eligibleGroups, 0), racesWithGroup: rows.length,
    ranksWithHistory: ranked.length, ranksWithSupportedRacer: ranked.filter(row => row.strengths.some(s => s.supported)).length,
    comparableResults: rows.filter(row => row.result.actual).length, fixedPairMatched: fixedPairMatched.length,
    all: compare(rows), fixedPairMatchedOnly: compare(fixedPairMatched),
    allSavedPairsConditional: { matchedRaces: matchingOtherPairs.length,
      ranksWithHistory: matchingOtherPairs.filter(row => row.status === 'ranked').length,
      comparison: compare(matchingOtherPairs) },
    excludedResults: rows.reduce((counts, row) => {
      if (row.result.excluded) counts[row.result.excluded] = (counts[row.result.excluded] || 0) + 1;
      return counts;
    }, {}) };
}

function build(repo, from, through) {
  if (!validDate(from) || !validDate(through) || from > through) throw new Error('Usage: node scripts/compare-racer-role-ranks.cjs YYYYMMDD YYYYMMDD');
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
  const historyAt = gitHistory(repo, revision);
  const days = dates(repo, from).filter(date => date <= through);
  const sources = new Map(), excluded = {}, rows = [], races = new Map();
  let sourceRecords = 0;
  for (const day of days) {
    const { data, source } = readDay(repo, day);
    const records = input.mergePredictionSources(data.predictions, data.verificationPredictions)
      .sort((a, b) => Date.parse(a.selectedAt) - Date.parse(b.selectedAt));
    for (const record of records) {
      sourceRecords++;
      const race = prepare(record);
      const reason = race.excluded || (race.key.slice(0, 8) !== day ? 'wrong-source-day' : '');
      if (reason) {
        excluded[reason] = (excluded[reason] || 0) + 1;
        continue;
      }
      const chosen = [2, 3].filter(position => race.groups[position].group);
      if (!chosen.length) continue;
      const history = historyAt(day, race.capturedAt);
      if (history) sources.set(history.source.commit, history.source);
      races.set(race.key, race);
      const recordSha256 = sha256(JSON.stringify(record));
      for (const position of chosen) {
        const { eligibleGroups, groups } = race.groups[position];
        const fixedPairRanks = groups.map(group => rank(group, position, race.boats, history));
        rows.push({ key: race.key, position, sourceKind: source, capturedAt: race.capturedAt, recordSha256,
          historyCommit: history?.source.commit || null, eligibleGroups, ...fixedPairRanks[0], fixedPairRanks });
      }
    }
  }
  // Read race results only after all three rankings for every race are fixed.
  const results = new Map();
  for (const day of days) {
    const file = path.join(repo, 'data/results', `${day}.json`);
    if (!fs.existsSync(file)) continue;
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data.date !== day || !Array.isArray(data.races)) throw new Error(`Invalid result day ${day}`);
    for (const result of data.races) {
      const key = input.raceKey(result);
      if (key?.slice(0, 8) !== day || !races.has(key)) continue;
      if (!results.has(key)) results.set(key, []);
      results.get(key).push(result);
    }
  }
  for (const row of rows) row.result = outcome(results.get(row.key), races.get(row.key));
  return { version, revision, from, through, days, sourceRecords, excluded, statisticsSources: [...sources.values()],
    prospectiveEvidence: false, resultUsedForRanking: false, automaticApplication: false,
    summaries: Object.fromEntries([2, 3].map(position => [position, summarize(rows.filter(row => row.position === position))])),
    rows };
}

if (require.main === module) {
  try {
    console.log(JSON.stringify(build(root, process.argv[2], process.argv[3]), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { anchoredGroup, build, historyValid, outcome, prepare, rank, summarize };
