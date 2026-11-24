'use strict';

const TICKET = /^([1-6]-){2}[1-6]$/;
const RANK_SOURCE = ['version', 'status', 'source', 'registerNo', 'sourceUrl', 'sourceSha256', 'fetchedAt', 'referenceOnly', 'population'];
const reverse = ticket => ticket[0] + '-' + ticket[4] + '-' + ticket[2];
const positions = row => [row.starts, row.wins, row.seconds, row.thirds];
const fail = decision => ({ decision });

function sameInputs(note, prepared, independent) {
  const { input, judgmentContext } = independent;
  if (input.raceKey !== prepared.key || input.deadlineAt !== prepared.deadlineAt || input.observedAt !== prepared.sourceObservedAt) return false;
  const exhibition = note.record.exhibitionSnapshot;
  return input.rows.every(official => {
    const { boat, course, displayTime, st, marker } = official;
    const normal = prepared.boats.get(boat);
    const reference = judgmentContext.officialEntries.find(row => row.boat === boat);
    const rank = normal?.officialStartRank, independentRank = reference?.officialStartRank;
    return Number(normal?.course) === course && Number(normal.exhibitionTime) === displayTime && Number(normal.exhibitionST) === st &&
      Number(exhibition.entries.find(row => Number(row.boat) === boat)?.exhibition?.displayTime) === displayTime &&
      Number(exhibition.startExhibition.find(row => Number(row.boat) === boat)?.st) === st &&
      String(normal.exhibitionStartMarker || '') === marker && String(normal.registerNo) === reference?.registerNo &&
      ((!rank && !independentRank) || (rank && independentRank && RANK_SOURCE.every(field => rank[field] === independentRank[field]) &&
        [1, 2, 3, 4, 5, 6].every(c => rank?.byCourse?.[c] === independentRank?.byCourse?.[c])));
  });
}

function histories(profile, support, input) {
  const { history, rows } = support;
  if (history.status !== 'available' || history.minimumSamples !== 12 || profile?.schemaVersion !== 1 ||
      profile.source !== 'boatrace-official' || profile.generatedAt !== history.generatedAt || profile.lastDate !== history.lastDate ||
      !(Date.parse(profile.generatedAt) <= Date.parse(input.observedAt)) || !/^20\d{6}$/.test(profile.lastDate) || profile.lastDate >= input.date) return null;
  function historyFor(row, period, sealed) {
    if (!sealed || sealed.starts < 12 || sealed.starts > 1000000 || sealed.starts <= sealed.wins) return null;
    const racer = profile.racers?.[row.registerNo];
    const data = racer?.windows?.[period]?.byCourse?.[row.course];
    if (!data || racer.registerNo !== row.registerNo || data.course !== row.course || data.starts !== sealed.starts ||
        data.wins !== sealed.wins || data.top3 !== sealed.top3 || !positions(data).every(n => Number.isSafeInteger(n) && n >= 0) ||
        data.wins + data.seconds + data.thirds !== data.top3 || data.top3 > data.starts) return null;
    const { starts, wins, seconds, thirds } = data;
    return { starts, wins, seconds, thirds };
  }
  return new Map(rows.map(row => [row.boat, { course: row.course, registerNo: row.registerNo,
    recent: historyFor(row, 'recent1Year', row.recent), previous: historyFor(row, 'previous2Years', row.previous) }]));
}

function compareOrder(second, third) {
  const rateComparisons = (a, b) => {
    const aNonWins = a.starts - a.wins, bNonWins = b.starts - b.wins;
    return [a.seconds * bNonWins - b.seconds * aNonWins, b.thirds * aNonWins - a.thirds * bNonWins];
  };
  if (!second?.recent || !second.previous || !third?.recent || !third.previous) return 'history-unavailable';
  const deltas = [rateComparisons(second.recent, third.recent), rateComparisons(second.previous, third.previous)];
  const directional = sign => deltas.every(pair => pair.every(delta => sign * delta >= 0) && pair.some(delta => sign * delta > 0));
  if (directional(1)) return 'saved-order-supported';
  if (directional(-1)) return 'supported-order-differs';
  return 'unresolved-order';
}

function qualifiedTickets(evidence) {
  const branches = new Map(evidence.branches.filter(row => row?.qualified === true).map(row => [row.id, row]));
  const result = new Map();
  for (const observation of evidence.observations) {
    if (observation.stage !== 'selection' || observation.valid !== true || observation.purchaseEligible !== true || !TICKET.test(observation.ticket)) continue;
    const ids = observation.validPurchaseBranchIds.filter(id => branches.get(id)?.ticket === observation.ticket);
    if (ids.length) result.set(observation.ticket, [...new Set([...(result.get(observation.ticket) || []), ...ids])]);
  }
  return result;
}

function select({ note, prepared, independent, profile }) {
  const ordinaryHead = prepared.groups?.[2]?.group?.choices?.[0]?.tickets?.[0];
  if (!ordinaryHead) return fail('normal-group-unavailable');
  const flow = independent.flowStudy.judgment.decision;
  if (flow.status !== 'reference' || flow.actor === ordinaryHead) return fail('alternate-head-unavailable');
  if (!sameInputs(note, prepared, independent)) return fail('official-inputs-differ');
  const selection = independent.routeWaterStudy.judgment;
  if (selection.status !== 'selected') return fail(`independent-${selection.reason}`);
  const evidence = note.record.practicalSelectionEvidence.candidateValidationEvidence;
  const approved = qualifiedTickets(evidence), final = new Set(evidence.finalSelectedTickets), front = new Set(selection.tickets);
  const eligible = evidence.finalSelectedTickets.filter(ticket => ticket[0] === String(flow.actor) &&
    front.has(ticket) && front.has(reverse(ticket)) && approved.has(ticket) && approved.has(reverse(ticket)) && !final.has(reverse(ticket)));
  if (!eligible.length) return fail('eligible-order-pair-unavailable');
  const history = histories(profile, independent.partnerStudy.context, independent.input);
  if (!history) return fail('position-history-unavailable');
  let unresolved = false;
  for (const current of eligible) {
    const swapped = reverse(current), currentSecond = history.get(Number(current[2])), currentThird = history.get(Number(current[4]));
    const decision = compareOrder(currentSecond, currentThird);
    if (decision === 'history-unavailable') continue;
    if (decision === 'unresolved-order') { unresolved = true; continue; }
    return { decision, current, candidate: decision === 'supported-order-differs' ? swapped : current,
      evidence: { scenarioId: flow.scenarioId, alternateHead: flow.actor, normalHead: ordinaryHead,
        secondInSaved: currentSecond, thirdInSaved: currentThird, reverseOfSaved: swapped,
        savedPurchaseBranches: approved.get(current), reversedPurchaseBranches: approved.get(swapped) } };
  }
  return fail(unresolved ? 'unresolved-order' : 'position-history-unavailable');
}

module.exports = { select, compareOrder };
