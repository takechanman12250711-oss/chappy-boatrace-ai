'use strict';
const isManshu=s=>/万舟|高配当/.test(s.label);
function sum(rows, pick){let stake=0,ret=0,hits=0,races=0;
  for(const r of rows.filter(r=>r.result&&!r.result.excluded)){const t=[...new Set(r.secs.filter(pick).flatMap(s=>s.tickets))];if(!t.length)continue;races++;stake+=t.length*100;if(t.includes(r.result.actual)){hits++;ret+=r.result.payout;}}
  return {races,tickets:stake/100,hits,hitRate:races?+(100*hits/races).toFixed(1):null,stake,returned:ret,roi:stake?+(100*ret/stake).toFixed(1):null};}

function summarize(rows) {
  // 穴候補（配当未確認）は旧記事の万舟狙いに読み替えない。
  const paired = rows.filter(row =>
    row.secs.some(s => isManshu(s) && s.tickets.length) &&
    row.secs.some(s => !isManshu(s) && s.tickets.length));
  return {
    A_asPublished: sum(rows, () => true),
    pairedAsPublished: sum(paired, () => true),
    B_withoutManshu: sum(paired, section => !isManshu(section)),
    manshuOnly: sum(paired, isManshu),
  };
}
module.exports = { summarize };
