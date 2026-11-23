'use strict';

const VERSION = 'racer-role-strengths-v1.1';
const RECENT = 'recent1Year';
const PREVIOUS = 'previous2Years';
const MINIMUM_STARTS = 12;
const HIGH_RELIABILITY_STARTS = 30;
const METHODS = ['逃げ', '差し', 'まくり', 'まくり差し', '抜き'];
const METRICS = ['seconds', 'thirds', ...METHODS];
const SLOT = { 2: 'seconds', 3: 'thirds' };
const VALID_ROLES = { 1: ['head', 'alternate-head', 'attack'], 2: ['hold', 'attack'], 3: ['hold', 'pickup'] };
const PROTECTED = new Set(['1-2-3', '1-2-4']);

function eventCount(row, metric) {
  if (!row || !Number.isSafeInteger(row.starts) || row.starts < 1) return null;
  const value = metric === 'seconds' || metric === 'thirds' ? row[metric] :
    Array.isArray(row.winningMethods) ? row.winningMethods.find(method => method.key === metric)?.count ?? 0 : null;
  return Number.isSafeInteger(value) && value >= 0 && value <= row.starts ? value : null;
}

function courseRow(racer, window, course) {
  const row = racer?.windows?.[window]?.byCourse?.[course];
  return row?.course === course && Number.isSafeInteger(row.starts) && row.starts > 0 ? row : null;
}

function usableStartTime(row) {
  return row?.starts >= HIGH_RELIABILITY_STARTS && Number.isFinite(row.averageSt) && row.averageSt >= 0;
}

function buildBaselines(racers) {
  const totals = {};
  for (const window of [RECENT, PREVIOUS]) {
    totals[window] = {};
    for (let course = 1; course <= 6; course++) {
      const totalsByMetric = Object.fromEntries(METRICS.map(metric => [metric, { starts: 0, count: 0 }]));
      const st = { racers: 0, total: 0 };
      for (const racer of Object.values(racers)) {
        const row = courseRow(racer, window, course);
        if (!row) continue;
        for (const metric of METRICS) {
          const count = eventCount(row, metric);
          if (count === null) continue;
          totalsByMetric[metric].starts += row.starts;
          totalsByMetric[metric].count += count;
        }
        if (usableStartTime(row)) {
          st.total += row.averageSt;
          st.racers++;
        }
      }
      totals[window][course] = { ...totalsByMetric, st };
    }
  }
  return totals;
}

function rateEvidence(racer, baselines, window, course, metric) {
  const row = courseRow(racer, window, course);
  if (!row || row.starts < MINIMUM_STARTS) return null;
  const count = eventCount(row, metric);
  const total = baselines[window]?.[course]?.[metric];
  if (count === null || !total || total.starts <= row.starts || total.count < count) return null;
  const baselineStarts = total.starts - row.starts;
  const rate = count / row.starts;
  const baselineRate = (total.count - count) / baselineStarts;
  if (baselineRate > 1) return null;

  // Wilson lower endpoint of the 95% interval guards against few lucky starts.
  const z = 1.96;
  const z2 = z * z;
  const lower = (rate + z2 / (2 * row.starts) - z * Math.sqrt((rate * (1 - rate) + z2 / (4 * row.starts)) / row.starts)) /
    (1 + z2 / row.starts);
  return { course, starts: row.starts, count, rate, baselineStarts, baselineRate, delta: rate - baselineRate,
    supported: count > 0 && rate > baselineRate && lower > baselineRate };
}

function describeStrengths(racer, baselines) {
  const strengths = [];
  for (let course = 1; course <= 6; course++) {
    for (const metric of METRICS) {
      const recent = rateEvidence(racer, baselines, RECENT, course, metric);
      if (!recent?.supported) continue;
      const previous = rateEvidence(racer, baselines, PREVIOUS, course, metric);
      const kind = metric === 'seconds' ? '2着' : metric === 'thirds' ? '3着' : '勝ち方';
      const label = kind === '勝ち方' ? `実${course}コースの${metric}` : `実${course}コースの${kind}率`;
      strengths.push({ kind, label, window: '直近1年', confirmed: previous?.supported === true, ...recent });
    }
    const row = courseRow(racer, RECENT, course);
    const peers = baselines[RECENT][course].st;
    if (!usableStartTime(row) || peers.racers < 2) continue;
    const baselineSt = (peers.total - row.averageSt) / (peers.racers - 1);
    // ST sample counts are unavailable, so present a descriptive comparison only.
    if (row.averageSt < baselineSt) strengths.push({ kind: 'ST（参考）', label: `実${course}コースの平均ST`,
      window: '直近1年', course, starts: row.starts, avgSt: row.averageSt, baselineSt, deltaSt: row.averageSt - baselineSt });
  }
  return strengths.sort((a, b) => Number(b.confirmed === true) - Number(a.confirmed === true) || (b.delta ?? 0) - (a.delta ?? 0));
}

function summarizeStrengths(strengths) {
  const top = strengths.filter(row => row.kind !== 'ST（参考）').slice(0, 2);
  if (!top.length) return strengths.length ? '平均STの参考比較あり' : '得意と判定できる根拠なし';
  return top.map(row => `${row.label} ${row.count}/${row.starts}走`).join(' ／ ');
}

function verifiedOptions(evidence) {
  const branches = new Map((evidence.branches || []).map(branch => [branch.id, branch]));
  const options = [];
  for (const row of evidence.observations || []) {
    if (row.purchaseEligible !== true || !Number.isFinite(row.priorityScore) || !/^[1-6]-[1-6]-[1-6]$/.test(row.ticket)) continue;
    const tickets = row.ticket.split('-').map(Number);
    const groups = new Map();
    for (const id of row.validPurchaseBranchIds || []) {
      const branch = branches.get(id);
      if (branch?.kind !== 'canonical-formation' || branch.ticket !== row.ticket || !branch.scenarioId || !branch.source) continue;
      const key = `${branch.scenarioId}|${branch.source}`;
      const group = groups.get(key) || { scenarioId: branch.scenarioId, source: branch.source, roles: new Set() };
      for (const claim of row.coverage || []) {
        const position = Number(claim.position);
        if (claim.branchId === id && Number(claim.boatNo) === tickets[position - 1] && VALID_ROLES[position]?.includes(claim.role)) group.roles.add(position);
      }
      groups.set(key, group);
    }
    for (const [scenario, group] of groups) {
      if (group.roles.size === 3) options.push({ ticket: row.ticket, priority: row.priorityScore, scenario, tickets,
        scenarioId: group.scenarioId, source: group.source });
    }
  }
  return options;
}

function selectPartner({ record, source, baselines }) {
  const prediction = record?.prediction;
  const savedRows = prediction?.practicalTickets;
  const tickets = Array.isArray(savedRows) ? savedRows.map(row => row?.ticket) : [];
  const unchanged = reason => ({ tickets, changed: false, reason });
  if (!tickets.length || tickets.length > 10 || tickets.some(ticket => !/^[1-6]-[1-6]-[1-6]$/.test(ticket) ||
    new Set(ticket.split('-')).size !== 3) || new Set(tickets).size !== tickets.length) return unchanged('invalid-saved-tickets');
  const date = record.date || record.raceKey?.slice(0, 8);
  const chosen = Date.parse(record.selectedAt), deadline = Date.parse(record.deadlineAt);
  const observed = Date.parse(prediction.preRaceConditions?.sourceFetchedAt);
  if (!Number.isFinite(observed) || !(observed <= chosen && chosen < deadline) || prediction.preRaceConditions?.sourceTiming !== 'pre_deadline' ||
      prediction.preRaceConditions?.officialResultUsed !== false || record.officialResultUsedForEvaluation === true) return unchanged('not-pre-deadline');
  const data = source?.data;
  if (!baselines || data?.source !== 'boatrace-official' || !/^[a-f0-9]{64}$/.test(source?.sha256 || '') || !/^\d{8}$/.test(date || '') ||
      !/^\d{8}$/.test(data?.lastDate || '') || data.lastDate >= date || !(Date.parse(data.generatedAt) <= chosen) ||
      !(Date.parse(source.availableAt) <= chosen)) return unchanged('history-unavailable-at-cutoff');

  const boats = prediction.preRaceConditions.boats || [];
  if (boats.length !== 6 || boats.some(boat => boat.courseOfficial !== true || !/^[1-6]$/.test(String(boat.boatNo)) ||
      !/^[1-6]$/.test(String(boat.course)) || !/^\d{4}$/.test(String(boat.registerNo))) ||
      ['boatNo', 'course', 'registerNo'].some(key => new Set(boats.map(boat => String(boat[key]))).size !== 6)) return unchanged('official-course-unavailable');
  const evidence = prediction.practicalSelection?.candidateValidationEvidence;
  if (evidence?.status !== 'captured' || evidence.resultUsedForGeneration !== false ||
      JSON.stringify(evidence.finalSelectedTickets) !== JSON.stringify(tickets)) return unchanged('selection-evidence-unavailable');
  const options = verifiedOptions(evidence);
  const positionHistory = (boatNo, position) => {
    const boat = boats.find(row => Number(row.boatNo) === boatNo);
    const racer = data.racers?.[boat.registerNo];
    const course = Number(boat.course);
    if (racer?.registerNo !== String(boat.registerNo)) return null;
    const recent = rateEvidence(racer, baselines, RECENT, course, SLOT[position]);
    const previous = rateEvidence(racer, baselines, PREVIOUS, course, SLOT[position]);
    return recent && previous ? { registerNo: String(boat.registerNo), course, recent, previous } : null;
  };

  const comparison = [];
  for (const [index, saved] of savedRows.entries()) {
    if (saved.category !== '押さえ' || saved.preservationRequired === true || PROTECTED.has(saved.ticket)) continue;
    const donors = options.filter(row => row.ticket === saved.ticket);
    for (const donor of donors) {
      for (const candidate of options) {
        if (tickets.includes(candidate.ticket) || donor.scenario !== candidate.scenario || donor.tickets[0] !== candidate.tickets[0] ||
            donor.priority !== candidate.priority) continue;
        const position = donor.tickets[1] === candidate.tickets[1] ? 3 : donor.tickets[2] === candidate.tickets[2] ? 2 : null;
        if (!position) continue;
        const gained = positionHistory(candidate.tickets[position - 1], position);
        const removed = positionHistory(donor.tickets[position - 1], position);
        if (!gained?.recent.supported || !gained.previous.supported || !removed ||
            gained.recent.starts < HIGH_RELIABILITY_STARTS || gained.recent.delta <= removed.recent.delta ||
            gained.previous.delta <= removed.previous.delta) continue;
        comparison.push({ index, added: candidate.ticket, removed: donor.ticket, position,
          scenario: candidate.scenario, gainedHistory: gained, removedHistory: removed });
      }
    }
  }
  comparison.sort((a, b) => b.gainedHistory.recent.delta - a.gainedHistory.recent.delta ||
    b.gainedHistory.previous.delta - a.gainedHistory.previous.delta || b.index - a.index || a.added.localeCompare(b.added));
  const swap = comparison[0];
  if (!swap) return unchanged('no-supported-equal-priority-alternative');
  tickets[swap.index] = swap.added;
  return { tickets, changed: true, reason: 'racer-strength-tiebreak', ...swap };
}

module.exports = { VERSION, buildBaselines, describeStrengths, summarizeStrengths, rateEvidence, selectPartner, verifiedOptions };
