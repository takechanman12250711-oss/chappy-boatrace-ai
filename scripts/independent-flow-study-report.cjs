'use strict';
const input = require('./analysis-input-contract');
const { courseMap } = require('./research-escape-partners.cjs');

// Outcomes never reconstruct race tactics or change a sealed reference.
const count=(object,key)=>{object[key]=(object[key]||0)+1;};
const bucket = () => ({
  sealed: 0,
  statuses: { missing: 0, pending: 0, voidOrRefund: 0, invalidEvidence: 0, conflicting: 0, courseChanged: 0, comparable: 0 },
  outcomes: { c4Makuri: 0, c4MakuriSashi: 0, c4OtherWin: 0, c1Escape: 0, c1Second: 0, c1Third: 0 },
  insideByC4Method: {
    c4Makuri: { races: 0, c1Second: 0, c1Third: 0 },
    c4MakuriSashi: { races: 0, c1Second: 0, c1Third: 0 },
    c4OtherWin: { races: 0, c1Second: 0, c1Third: 0 },
  },
});

function officialResultMatches(row, frozen) {
  if (input.raceKey(row) !== frozen.raceKey || row.status !== 'finished' ||
      !(Date.parse(row.checkedAt) >= Date.parse(frozen.deadlineAt))) return false;
  let url;
  try { url = new URL(row.resultUrl); } catch { return false; }
  if (url.origin !== 'https://www.boatrace.jp' || url.username || url.password ||
      url.pathname !== '/owpc/pc/race/raceresult' ||
      ['hd', 'jcd', 'rno'].some(key => url.searchParams.getAll(key).length !== 1)) return false;
  const [date, jcd, raceNo] = frozen.raceKey.split('-');
  return url.searchParams.get('hd') === date && url.searchParams.get('jcd') === jcd &&
    url.searchParams.get('rno') === raceNo;
}

function officialOutcome(row, frozen) {
  if (!input.isOfficialResultSource(row)) return { status: 'invalidEvidence' };
  const starts = Array.isArray(row.starts) ? row.starts : [];
  if (row.void || row.status === 'void' || row.refund || row.refunded || row.hasRefund || row.refunds?.length ||
      starts.some(start => start?.falseStart || start?.lateStart)) return { status: 'voidOrRefund' };
  if (row.resultAvailable !== true) return { status: 'pending' };
  if (!officialResultMatches(row, frozen)) return { status: 'invalidEvidence' };

  const courses = starts.every(Boolean) ? courseMap(starts) : null;
  const finishers = row.finishers;
  const winningMethod = input.winningMethod(row);
  if (!courses || !winningMethod || !Array.isArray(finishers) || finishers.length !== 6 ||
      finishers.some(f => !courses[Number(f?.boat)] || !Number.isInteger(Number(f?.rank)) ||
        Number(f.rank) < 1 || Number(f.rank) > 6) ||
      new Set(finishers.map(f => Number(f.boat))).size !== 6 ||
      new Set(finishers.map(f => Number(f.rank))).size !== 6) return { status: 'invalidEvidence' };
  const finish = [...finishers].sort((a, b) => Number(a.rank) - Number(b.rank)).map(f => Number(f.boat));
  const trio = finish.slice(0, 3).join('-');
  if (input.normalizeTicket(row.trifecta?.combination) !== trio || input.actualTicket(row) !== trio) {
    return { status: 'invalidEvidence' };
  }
  return { status: 'comparable', courses, finish, winningMethod };
}

function compareCourses(frozen, rows) {
  if (!rows?.length) return { status: 'missing' };
  const [first, ...others] = rows.map(row => officialOutcome(row, frozen));
  const signature = JSON.stringify(first);
  if (others.some(row => JSON.stringify(row) !== signature)) return { status: 'conflicting' };
  if (first.status !== 'comparable') return first;
  const frozenCourses = courseMap(frozen.rows);
  if (!frozenCourses) return { status: 'invalidEvidence' };
  if (Object.keys(frozenCourses).some(boat => frozenCourses[boat] !== first.courses[boat])) {
    return { status: 'courseChanged' };
  }
  return first;
}

function observe(summary, result) {
  summary.sealed++;
  summary.statuses[result.status]++;
  if (result.status !== 'comparable') return;
  const [winner, second, third] = result.finish.map(boat => result.courses[boat]);
  if (winner === 4) {
    const key = result.winningMethod === 'まくり' ? 'c4Makuri' :
      result.winningMethod === 'まくり差し' ? 'c4MakuriSashi' : 'c4OtherWin';
    summary.outcomes[key]++;
    const inside = summary.insideByC4Method[key];
    inside.races++;
    inside.c1Second += Number(second === 1);
    inside.c1Third += Number(third === 1);
  }
  if (winner === 1 && result.winningMethod === '逃げ') summary.outcomes.c1Escape++;
  summary.outcomes.c1Second += Number(second === 1);
  summary.outcomes.c1Third += Number(third === 1);
}

function fourKadoOutcomes(receipts, officialDailyRows) {
  const total = bucket();
  const byBranch = {
    c4MakuriReference: bucket(), c1EscapeReference: bucket(), otherReference: bucket(), unresolved: bucket(),
  };
  const c4MakuriSashiEvidence = { conditional: 0, unknown: 0 };
  const c4MakuriReferenceCases = [];
  for (const { snapshot } of receipts) {
    const { input: frozen, flowStudy: { judgment } } = snapshot;
    const c4 = frozen.rows?.find(row => row.course === 4)?.boat;
    const c1 = frozen.rows?.find(row => row.course === 1)?.boat;
    const { decision, scenarios } = judgment;
    const reference = scenarios.find(s => s.id === decision.scenarioId && s.actor === decision.actor);
    const c4MakuriSashi = scenarios.find(s => s.type === 'makuri-sashi' && s.actor === c4);
    c4MakuriSashiEvidence[c4MakuriSashi?.status === 'conditional' ? 'conditional' : 'unknown']++;
    let branch = 'unresolved';
    if (decision.status === 'reference' && reference?.status === 'supported') {
      if (reference.type === 'makuri' && reference.actor === c4) branch = 'c4MakuriReference';
      else if (reference.type === 'escape' && reference.actor === c1) branch = 'c1EscapeReference';
      else branch = 'otherReference';
    }
    const result = compareCourses(frozen, officialDailyRows.get(frozen.raceKey));
    observe(total, result);
    observe(byBranch[branch], result);
    if (branch === 'c4MakuriReference') {
      const entry = { raceKey: frozen.raceKey, status: result.status };
      if (result.status === 'comparable') {
        entry.winnerCourse = result.courses[result.finish[0]];
        entry.winningMethod = result.winningMethod;
        entry.c1Finish = result.finish.indexOf(c1) + 1;
      }
      c4MakuriReferenceCases.push(entry);
    }
  }
  return { version: 'independent-four-kado-outcomes-v1', ...total, byBranch, c4MakuriSashiEvidence, c4MakuriReferenceCases };
}

function build(cohort,protocol,results,conflicts,resultOf,officialDailyRows = new Map()){
  const unresolved={},pending=[],excluded=[],settled=[],roleObservations={second:{},third:{}},types={};
  let references=0,headMatches=0,paired=0,gained=0,lost=0;
  for(const receipt of cohort.rows){
    const s=receipt.snapshot,j=s.flowStudy.judgment,key=s.input.raceKey,decision=j.decision;
    if(decision.status!=='reference'){count(unresolved,decision.reason);continue;}
    references++;
    const r=resultOf(results.get(key));
    if(conflicts.has(key)){excluded.push({raceKey:key,reason:'conflicting_official_results'});continue;}
    if(!r){pending.push(key);continue;}
    if(r.excluded){excluded.push({raceKey:key,reason:r.excluded});continue;}
    const finish=r.actual.split('-').map(Number),match=decision.actor===finish[0];
    const scenario=j.scenarios.find(x=>x.id===decision.scenarioId);
    count(types,scenario.type);if(match)headMatches++;
    // Compare only two pre-sealed single-head references on the exact same input.
    const baseline=s.candidate.status==='selected'?s.candidate.head:null;
    if(baseline!==null){paired++;if(match&&baseline!==finish[0])gained++;if(!match&&baseline===finish[0])lost++;}
    // These are descriptive role labels of finishers, not a trivial all-boat coverage metric.
    if(match){count(roleObservations.second,scenario.roles.find(x=>x.boat===finish[1]).role);
      count(roleObservations.third,scenario.roles.find(x=>x.boat===finish[2]).role);}
    settled.push({raceKey:key,selectedAt:s.selectedAt,scenarioId:scenario.id,actor:decision.actor,actual:r.actual,
      headMatched:match,baselineHead:baseline,baselineHeadMatched:baseline===null?null:baseline===finish[0],
      snapshotHash:receipt.snapshotHash,confirmedAt:receipt.artifact.confirmedAt});
  }
  return {version:'independent-flow-study-report-v1',protocol:protocol.value,protocolHash:protocol.hash,
    sealed:cohort.rows.length,rejected:cohort.rejected,references,unresolved,pending,excluded,settled,
    headReference:{settled:settled.length,matches:headMatches,matchRate:settled.length?headMatches/settled.length*100:null,scenarioTypes:types},
    sameInputHeadComparison:{paired,gained,lost,net:gained-lost},roleObservations,
    fourKadoOutcomes:fourKadoOutcomes(cohort.rows,officialDailyRows),
    actualTacticsInferred:false,ticketPerformanceAvailable:false,fullJudgmentImplemented:false,
    usableForPrediction:false,automaticApplication:false,decisionGate:{status:'INSUFFICIENT_EVIDENCE',reason:'No registered adoption gate'}};
}
module.exports={build};
