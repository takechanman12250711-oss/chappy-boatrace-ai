'use strict';

const legacy = require('./note-reader-presentation.cjs');
const category = require('./note-category-article');
const reader = require('../js/forecast-reader-contract');
const { SERIES, seriesOfBundle } = require('./note-article-series');
const { FREE_NOTICE } = require('./note-recovery-readable-v9.cjs');

const VERSION = 'readable-v11';
const LABELS = [reader.MAIN, reader.ADDITIONAL, reader.HOLE, reader.REFERENCE];
const GROUP_HEADER = /^(.+)（([1-9]\d*)点）$/;
const TOTAL = /^📌 公開予想([1-9]\d*)点（本命込み）｜参考追加(\d+)点（元(\d+)・重複(\d+)）｜全([1-9]\d*)点$/;

function paidTextFromModel(model) {
  const groups = model.groups.map(({ label, tickets }) =>
    `${label}（${tickets.length}点）\n${category.formations(tickets)}`);
  const { primaryCount, referenceOriginalCount, referenceOverlapCount, allCount } = model;
  const extra = referenceOriginalCount - referenceOverlapCount;
  return [...groups, `📌 公開予想${primaryCount}点（本命込み）｜参考追加${extra}点（元${referenceOriginalCount}・重複${referenceOverlapCount}）｜全${allCount}点`].join('\n\n');
}

// Reuse the reviewed ticket parser and its accounting checks with the same
// exact formations. Independent forecasts retain their own center appendix.
function expandedPaidText(text) {
  if (typeof text !== 'string') throw Error('compact_body_missing');
  if (Object.values(category.INDEPENDENT_LABELS).some(label => text.startsWith(label + '\n'))) return text;
  const blocks = text.split('\n\n');
  const totals = TOTAL.exec(blocks.pop());
  if (!totals || !blocks.length) throw Error('compact_footer_invalid');
  const groups = blocks.map(block => {
    const [first, ...lines] = block.split('\n');
    const heading = GROUP_HEADER.exec(first);
    if (!heading || !LABELS.includes(heading[1]) || !lines.length) throw Error('compact_section_invalid');
    return [heading[1], lines.join('\n'), heading[2] + '点'].join('\n\n');
  });
  const [, primary, extra, original, overlap, all] = totals;
  const main = GROUP_HEADER.exec(blocks[0].split('\n', 1)[0])[2];
  const footer = ['📌 合計（重複なし）', `本命：${main}点`, `公開予想：${primary}点`,
    `参考予想：元台帳${original}点／重複${overlap}点／追加表示${extra}点`, `参考を含む全体：${all}点`].join('\n');
  return [...groups, footer].join('\n\n');
}

function parsePaidText(text) {
  const parsed = legacy.parsePaidText(expandedPaidText(text));
  if (parsed.model && paidTextFromModel(parsed.model) !== text) throw Error('compact_body_noncanonical');
  return parsed;
}

function paidTextFromSource(bundle, series = seriesOfBundle(bundle), article = bundle.article) {
  if (series !== seriesOfBundle(bundle)) throw Error('reader_series_mismatch');
  return series === 'normal' ? paidTextFromModel(legacy.sourceModel(bundle, article))
    : legacy.paidTextFromSource(bundle, series, article);
}

function raceHeading(record) {
  const date = String(record.date), deadline = Date.parse(record.deadlineAt);
  if (!/^\d{8}$/.test(date) || !Number.isFinite(deadline)) throw Error('reader_race_identity_invalid');
  const time = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(deadline);
  return `🚤 ${Number(date.slice(4, 6))}月${Number(date.slice(6, 8))}日 ${record.place}${record.raceNo}R｜締切 ${time}`;
}

const measured = (value, min, max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

function exhibitionRank(boats, main) {
  if (boats.length !== 6 || new Set(boats.map(boat => Number(boat.boatNo))).size !== 6 ||
      boats.some(boat => !/^([1-6])$/.test(String(boat.boatNo)) || !measured(boat.exhibitionTime, 5, 9))) return '';
  const time = Number(main.exhibitionTime.toFixed(2));
  const times = boats.map(boat => Number(boat.exhibitionTime.toFixed(2)));
  const rank = times.filter(value => value < time).length + 1;
  return `（6艇中${rank}位${times.filter(value => value === time).length > 1 ? 'タイ' : ''}）`;
}

function startDifference(main, neighbor) {
  if (![main, neighbor].every(value => /^\d\.\d{2}$/.test(value || ''))) return '';
  const hundredths = Math.round((Number(neighbor) - Number(main)) * 100);
  if (!hundredths) return '（中心艇と同タイム）';
  return `（中心艇より${(Math.abs(hundredths) / 100).toFixed(2)}秒${hundredths < 0 ? '早い' : '遅い'}）`;
}

function normalExplanation(prediction, model) {
  if (!model.explanation.verified) return { lead: model.explanation.text, detail: '' };
  const scenario = prediction.verificationEvidence.mainScenario;
  const boats = prediction.preRaceConditions.boats;
  const main = boats.find(boat => Number(boat.boatNo) === Number(scenario.attackerBoatNo));
  const average = measured(main.avgST, 0, 1) ? `平均ST ${main.avgST.toFixed(2)}` : '';
  const start = reader.exhibitionStText(main);
  const time = measured(main.exhibitionTime, 5, 9)
    ? `展示タイム ${main.exhibitionTime.toFixed(2)}秒${exhibitionRank(boats, main)}` : '';
  const facts = [average, start && '展示ST ' + start, time].filter(Boolean);
  const detail = facts.length ? [`${main.boatNo}号艇　${facts.join('／')}`] : [];
  if (start) {
    for (const [offset, side] of [[-1, '内隣'], [1, '外隣']]) {
      const neighbors = boats.filter(boat => Number(boat.course) === Number(main.course) + offset);
      const neighbor = neighbors.length === 1 ? neighbors[0] : null;
      if (neighbor?.courseOfficial !== true || !/^[1-6]$/.test(String(neighbor.boatNo)) ||
          Number(neighbor.boatNo) === Number(main.boatNo)) continue;
      const neighborStart = reader.exhibitionStText(neighbor);
      if (neighborStart) detail.push(`${side}の${neighbor.boatNo}号艇　展示ST ${neighborStart}${startDifference(start, neighborStart)}`);
    }
  }
  return { lead: '展開の見立て｜' + scenario.label,
    detail: detail.length ? ['🧭 展開を読む根拠', ...detail].join('\n') : '' };
}

function article(source, bundle, { legacyReader }) {
  const series = seriesOfBundle(bundle);
  const heading = raceHeading(bundle.record);
  let lead, detail, paidText;
  if (series === 'normal') {
    const model = legacy.sourceModel(bundle, source);
    ({ lead, detail } = normalExplanation(bundle.record.prediction, model));
    paidText = paidTextFromModel(model);
  } else {
    const previous = legacyReader(source, bundle);
    lead = `🔎 ${SERIES[series].label}の独立予想`;
    const start = previous.freeText.indexOf('\n\n🧭 展開の考え方\n');
    const end = previous.freeText.lastIndexOf('\n\n🎟️ この記事の買い目\n');
    if (start < 0 || end <= start) throw Error('compact_independent_explanation_invalid');
    detail = previous.freeText.slice(start + 2, end);
    paidText = previous.paidText;
  }
  const retained = String(source.freeText || '').split('\n\n').filter(block =>
    /^(?:作成時点の取得済み情報|今日の予想一覧\n|はじめての方へ\n|https:\/\/note\.com\/)/.test(block));
  const freeText = [heading, lead].join('\n');
  const closingText = [...new Set([detail, ...retained, FREE_NOTICE].filter(Boolean))].join('\n\n');
  if (category.ticketsIn(freeText + '\n' + closingText).length) throw Error('reader_intro_ticket_leak');
  parsePaidText(paidText);
  const tags = Array.isArray(source.tags) ? source.tags.join(' ') : '';
  return { ...source, presentationVersion: VERSION, freeText, paidText, closingText,
    fullText: [freeText, paidText, closingText, tags].filter(Boolean).join('\n\n') };
}

module.exports = { PRESENTATION_VERSION: VERSION, LABEL: legacy.LABEL, labelForSeries: legacy.labelForSeries,
  sourceSections: legacy.sourceSections, paidTextFromSource, parsePaidText,
  modelProof: (text, hash) => legacy.modelProof(expandedPaidText(text), hash), article };
