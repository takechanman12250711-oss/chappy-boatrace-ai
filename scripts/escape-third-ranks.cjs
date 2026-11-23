'use strict';

const MINIMUM_PAIR_SAMPLE = 30;

function rankThirds(options, courses, tickets, profiles) {
  const groups = new Map();
  for (const option of options) {
    const pair = option.ticket.slice(0, 3);
    const key = `${pair}|${option.source}`;
    if (!groups.has(key)) groups.set(key, { pair, source: option.source, choices: new Map() });
    const choices = groups.get(key).choices;
    const old = choices.get(option.ticket);
    if (!old || option.priority > old.priority) choices.set(option.ticket, option);
  }
  const savedOrder = option => tickets.includes(option.ticket) ? tickets.indexOf(option.ticket) : tickets.length;
  const stable = (a, b) => savedOrder(a) - savedOrder(b) || a.ticket.localeCompare(b.ticket);
  const output = {};
  for (const { pair, source, choices } of groups.values()) {
    const ranked = [...choices.values()].sort((a, b) => b.priority - a.priority || stable(a, b));
    const tied = ranked.filter(row => row.priority === ranked[0].priority);
    const second = courses[ranked[0].tickets[1]];
    const byHistory = history => {
      if ((history.second[second] || 0) < MINIMUM_PAIR_SAMPLE) return ranked[0].ticket;
      const count = option => history.pair[`${second}-${courses[option.tickets[2]]}`] || 0;
      return [...tied].sort((a, b) => count(b) - count(a) || stable(a, b))[0].ticket;
    };
    const previous = output[pair];
    const priority = ranked[0].priority;
    if (previous && (previous.priority > priority || (previous.priority === priority && previous.source <= source))) continue;
    output[pair] = { source, priority, qualifiedThirds: ranked.length, tiedThirds: tied.length,
      options: ranked.map(row => row.ticket), current: ranked[0].ticket, allMethods: byHistory(profiles.all), escapeOnly: byHistory(profiles.escape) };
  }
  return output;
}

module.exports = { MINIMUM_PAIR_SAMPLE, rankThirds };
