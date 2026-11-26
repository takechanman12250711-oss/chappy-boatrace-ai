'use strict';

const { verifiedOptions } = require('../js/racer-role-strengths.cjs');
const ARMS = ['restricted', 'expanded', 'ordered'];
const reverse = ticket => `${ticket[0]}-${ticket[4]}-${ticket[2]}`;
const pair = ticket => [ticket[2], ticket[4]].sort().join('-');
const one = ticket => ({ tickets: [ticket] });

function candidateGroups(evidence, head) {
  const options = verifiedOptions({ ...evidence, branches: evidence.branches.filter(branch => branch.qualified === true),
    observations: evidence.observations.filter(row => row.stage === 'selection' && row.valid === true) });
  const distinct = new Map();
  for (const option of options) {
    if (option.scenarioId !== `canonical:${head}` || option.tickets[0] !== head || new Set(option.tickets).size !== 3) continue;
    const key = `${option.scenario}|${option.ticket}`;
    if (!distinct.has(key) || distinct.get(key).priority < option.priority) distinct.set(key, option);
  }
  const bySource = new Map(), tiers = new Map();
  for (const { scenario, ticket, priority } of distinct.values()) {
    const source = bySource.get(scenario) || new Map();
    source.set(ticket, priority);
    bySource.set(scenario, source);
    const key = `${scenario}|${priority}`;
    const tier = tiers.get(key) || { scenario, priority, tickets: new Set() };
    tier.tickets.add(ticket);
    tiers.set(key, tier);
  }
  const saved = evidence.finalSelectedTickets;
  const savedOrder = new Map(saved.map((ticket, index) => [ticket, index]));
  const stable = (a, b) => (savedOrder.get(a) ?? saved.length) - (savedOrder.get(b) ?? saved.length) || a.localeCompare(b);
  const seeded = [...tiers.values()].flatMap(tier => {
    const anchor = saved.find(ticket => tier.tickets.has(ticket));
    return anchor && new Set([...tier.tickets].map(pair)).size >= 2 ? [{ ...tier, anchor }] : [];
  }).sort((a, b) => b.priority - a.priority || savedOrder.get(a.anchor) - savedOrder.get(b.anchor) || a.scenario.localeCompare(b.scenario));
  if (!seeded.length) return null;
  const { scenario, priority, tickets } = seeded[0];
  const group = new Map();
  for (const ticket of [...tickets].sort(stable)) if (!group.has(pair(ticket))) group.set(pair(ticket), ticket);
  const restricted = [...group.values()];
  const source = bySource.get(scenario);
  for (const ticket of [...source.keys()].sort((a, b) => source.get(b) - source.get(a) || stable(a, b))) {
    if (!group.has(pair(ticket))) group.set(pair(ticket), ticket);
  }
  return { scenario, priority, restricted, expanded: [...group.values()], ticketPriority: source };
}

function roleHistory(boat, history) {
  const { registerNo, course } = boat;
  const courseTotals = history.recentCourses[course];
  const own = history.racers[`${registerNo}:${course}`] || { starts: 0, seconds: 0, thirds: 0 };
  const peerStarts = courseTotals.starts - own.starts;
  const peers = { seconds: courseTotals.seconds - own.seconds, thirds: courseTotals.thirds - own.thirds };
  const prior = history.model.racerPrior;
  const smoothed = field => (own[field] + prior * peers[field] / peerStarts) / (own.starts + prior);
  const peerRate = (peers.seconds + peers.thirds) / peerStarts;
  const ratio = own.starts ? (own.seconds + own.thirds + prior * peerRate) / (own.starts + prior) / peerRate : 1;
  return { registerNo: String(registerNo), course: Number(course), ...own, ratio, secondRate: smoothed('seconds'), thirdRate: smoothed('thirds') };
}

function select(note, prepared, history) {
  const scenario = note.record.prediction.verificationEvidence?.mainScenario;
  const head = Number(scenario?.headBoatNo ?? scenario?.attackerBoatNo);
  if (scenario?.type !== 'escape' || prepared.courses[head] !== 1) return { rejected: 'not-primary-escape' };
  const evidence = note.record.practicalSelectionEvidence.candidateValidationEvidence;
  const groups = candidateGroups(evidence, head);
  if (!groups) return { rejected: 'no-eligible-priority-group' };
  const venue = history.venues[prepared.key.slice(9, 11)] || { samples: 0, pairs: {} };
  const { venuePrior, eligibleEscapes } = history.model;
  const members = new Map();
  function role(boatNumber) {
    if (!members.has(boatNumber)) members.set(boatNumber, roleHistory(prepared.boats.get(Number(boatNumber)), history));
    return members.get(boatNumber);
  }
  const scored = groups.expanded.map(ticket => {
    const second = role(ticket[2]), third = role(ticket[4]);
    const key = [second.course, third.course].sort((a, b) => a - b).join('-');
    const baseline = ((venue.pairs[key] || 0) + venuePrior * (history.pairs[key] || 0) / eligibleEscapes) / (venue.samples + venuePrior);
    return { ticket, score: baseline * second.ratio * third.ratio };
  });
  const best = list => list.reduce((winner, row) => row.score > winner.score ? row : winner);
  const restricted = best(scored.slice(0, groups.restricted.length)), expanded = best(scored);
  if (pair(restricted.ticket) === pair(expanded.ticket)) return { rejected: 'same-partner-pair' };
  const reversed = reverse(expanded.ticket);
  if (!groups.ticketPriority.has(reversed)) return { rejected: 'reverse-qualification-missing' };
  const second = role(expanded.ticket[2]), third = role(expanded.ticket[4]);
  const representativeScore = second.secondRate * third.thirdRate;
  const reverseScore = third.secondRate * second.thirdRate;
  const ordered = reverseScore > representativeScore ? reversed : expanded.ticket;
  return { arms: { restricted: one(restricted.ticket), expanded: one(expanded.ticket), ordered: one(ordered) }, evidence: {
    head, scenario: groups.scenario, restrictedPriority: groups.priority, restricted, expanded,
    expandedPriority: groups.ticketPriority.get(expanded.ticket), reversed, reversePriority: groups.ticketPriority.get(reversed),
    representativeScore, reverseScore, members: [second, third], restrictedCandidates: groups.restricted.length, expandedCandidates: groups.expanded.length,
  } };
}

module.exports = { ARMS, reverse, pair, candidateGroups, roleHistory, select };
