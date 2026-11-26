'use strict';

// Presentation only. The immutable original is audited before this adapter.
// No prediction engine, result, or odds-based selection is used here.
const NOTICE = '※舟券の購入は自己責任で、無理のない範囲でお楽しみください。';
const ticketOf = row => typeof row === 'string' ? row : row.ticket;
const unique = rows => [...new Set((rows || []).map(ticketOf))];
const valid = t => /^[1-6]-[1-6]-[1-6]$/.test(t) && new Set(t.split('-')).size === 3;
const mentions = text => [...String(text).normalize('NFKC').matchAll(/(?<![0-9])([1-6]+(?:・[1-6]+)*|全|ALL)\s*[-→－–―]\s*([1-6]+(?:・[1-6]+)*|全|ALL)\s*[-→－–―]\s*([1-6]+(?:・[1-6]+)*|全|ALL)(?![0-9])/gi)];
const expand = m => {
  const axes = m.slice(1, 4).map(a => [...new Set(a.replace(/全|ALL/gi, '123456').replaceAll('・', ''))]);
  return axes[0].flatMap(a => axes[1].flatMap(b => axes[2].map(c => `${a}-${b}-${c}`).filter(valid)));
};
const ticketsIn = text => mentions(text).flatMap(expand);
const sameSet = (a, b) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());

function formations(tickets) {
  // Display may regroup non-adjacent tickets within this section only.
  // Original priority, odds and the central/reference ledgers stay untouched.
  const groups = new Map();
  for (const ticket of tickets) {
    const [a,b,c] = ticket.split('-'), key = `${a}-${b}`;
    if (!groups.has(key)) groups.set(key, { axes: [[a], [b], []], tickets: [] });
    groups.get(key).axes[2].push(c);
    groups.get(key).tickets.push(ticket);
  }
  const blocks = [...groups.values()];
  const format = axes => axes.map(axis => [...new Set(axis)].sort().join('・')).join(' → ');
  // A merge is allowed only when expanding its axes yields exactly its source
  // tickets. Incomplete rectangles therefore cannot invent cross combinations.
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        const axes = blocks[i].axes.map((axis,k) => [...new Set([...axis, ...blocks[j].axes[k]])]);
        const source = [...blocks[i].tickets, ...blocks[j].tickets];
        if (!sameSet(ticketsIn(format(axes)), source)) continue;
        blocks[i] = { axes, tickets: source };
        blocks.splice(j, 1);
        merged = true;
        break outer;
      }
    }
  }
  return blocks.map(({ axes }) => format(axes)).join('\n');
}

function readableArticleV1(article, bundle) {
  const independent = bundle.version === 'independent-monitor-note-v1';
  const prediction = bundle.record.prediction;
  const central = unique(bundle.baselinePracticalTickets);
  const seen = new Set(central);
  const groups = [{ heading: '中心の買い目', tickets: central,
    description: 'この買い目を中心に検討します。' }];
  const reasons = [];
  let reference = '';
  let freeBase = article.freeText;
  if (independent) {
    const match = article.paidText.match(/^買い目\n([\s\S]*?)\n計\s+(\d+)点$/m);
    if (!match || !sameSet(ticketsIn(match[1]), central)) throw new Error('readable_monitor_tickets_mismatch');
    reasons.push(article.paidText.slice(0, match.index).trim());
    reference = article.paidText.slice(match.index + match[0].length).trim();
  } else {
    reasons.push(String(prediction.raceFlow?.summary || article.rangeSummary || '').trim());
    const pools = [
      ['相手を広げるなら', prediction.mainSheet?.tickets, prediction.mainSheet?.reason],
      ['相手を広げるなら', prediction.mainSheet?.coverTickets, ''],
      ['別の展開を考えるなら', prediction.mainSheet?.flowTickets, ''],
      ['高配当を狙うなら', prediction.manshuSheet?.tickets, prediction.manshuSheet?.reason]
    ];
    for (const [index, [heading, rows, reason]] of pools.entries()) {
      const savedReason = String(article.allRangeGroups?.[index]?.reason || reason || rows?.[0]?.scenarioSummary || rows?.[0]?.comment || '').trim();
      if (savedReason) reasons.push(`${heading}\n${savedReason}`);
      const tickets = unique(rows).filter(t => !seen.has(t));
      tickets.forEach(t => seen.add(t));
      if (!tickets.length) continue;
      const existing = groups.find(g => g.heading === heading);
      if (existing) existing.tickets.push(...tickets);
      else groups.push({ heading, tickets, description: {
        '相手を広げるなら': '相手を広げたい場合の追加候補です。',
        '別の展開を考えるなら': '別の展開に備える追加候補です。',
        '高配当を狙うなら': '高配当を狙う場合の追加候補です。'
      }[heading] });
    }
    const practical = article.paidText.match(/^🔥 実戦厳選\n([\s\S]*?)\n計\s+(\d+)点$/m);
    if (!practical) throw new Error('readable_practical_section_missing');
    reference = article.paidText.slice(practical.index + practical[0].length).trim();
    freeBase = freeBase.split('\n\n').filter(p =>
      !/^展開の焦点：/.test(p) && !/^本命・押さえ・万舟を、/.test(p) && !/^実戦厳選は\d+点です。/.test(p)
    ).join('\n\n');
  }
  // Reference forecasts retain their separate accounting, including overlaps.
  // They are not recommendations to add the same ticket twice.
  const referenceTickets = [...new Set(ticketsIn(reference))];
  const remainingReference = referenceTickets.filter(t => !seen.has(t));
  if (remainingReference.length) groups.push({ heading: '別会計の参考予想', tickets: remainingReference,
    description: '中心の買い目の成績とは別集計の参考予想です。' });
  const referenceProse = reference.split('\n').filter(line => !mentions(line).length && !/^(計 |内訳|参考.*点|本命とは別会計)/.test(line)).join('\n').trim();
  if (referenceProse) reasons.push(referenceProse);
  // A saved rationale can include the full ticket. Its ticket remains in the
  // paid list; omit that sentence from the preview instead of exposing it.
  const explanation = [...new Set(reasons.filter(Boolean).map(reason => reason
    .split(/(?<=[。！？])|\n/).filter(sentence => !mentions(sentence).length).join('\n').trim()).filter(Boolean))].join('\n\n');
  const total = groups.reduce((n,g) => n + g.tickets.length, 0);
  // Keep paid section labels and bytes stable: publication proofs use their
  // frozen readable-v1 grammar. Preview headings are presentation-only.
  const freeText = [freeBase, '🧭 展開の考え方', explanation,
    `🎟️ 有料部分の内容\n中心の買い目 ${central.length}点${total > central.length ? `\n追加・参考 ${total - central.length}点` : ''}\n重複を除いた全体は${total}点です。`,
    '中心の買い目から順に掲載します。\n追加候補はすべて買う前提ではありません。',
    '📊 的中報告について\n・中心・追加の買い目全体で判定し、的中した欄を明記します。\n・別会計の参考予想は含めません。\n・中心のみの従来成績も分けて表示します。'
  ].filter(Boolean).join('\n\n');
  let cumulative = 0;
  const paidText = groups.map(group => {
    cumulative += group.tickets.length;
    const count = `${group.tickets.length}点${group === groups[0] ? '' : `｜ここまで合計${cumulative}点`}`;
    return [group.heading, formations(group.tickets) + '\n' + count, group.description].join('\n\n');
  }).join('\n\n') + `\n\n金額の目安（1点100円）\n中心のみ${central.length * 100}円${total > central.length ? `／追加・参考をすべて含めると${total * 100}円` : ''}`;
  const rendered = ticketsIn(paidText);
  const expected = [...central, ...(!independent ? unique([
    ...(prediction.mainSheet?.tickets || []), ...(prediction.mainSheet?.coverTickets || []),
    ...(prediction.mainSheet?.flowTickets || []), ...(prediction.manshuSheet?.tickets || [])]) : []), ...referenceTickets];
  if (rendered.some(t => !valid(t)) || new Set(rendered).size !== rendered.length || !sameSet(rendered, expected)) {
    throw new Error('readable_rendered_tickets_mismatch');
  }
  if (mentions(freeText).length) throw new Error('readable_free_ticket_leak');
  if (freeText.includes(article.paywallMarker) || paidText.includes(article.paywallMarker)) throw new Error('readable_paywall_invalid');
  const fullText = [freeText, article.paywallMarker, paidText, NOTICE, article.tags.join(' ')].filter(Boolean).join('\n\n');
  return { ...article, presentationVersion: 'readable-v1', freeText, paidText, fullText };
}
function readableArticleV2(article, bundle, { presentationVersion = 'readable-v2', category = require('./note-category-article') } = {}) {
  // Explicit legacy use exists only for historical regression/reconstruction.
  if (presentationVersion === 'readable-v1') return readableArticleV1(article, bundle);
  if (presentationVersion !== 'readable-v2') throw new Error('published_presentation_version_unsupported');
  const series = require('./note-article-series').seriesOfBundle(bundle);
  const sections = category.sourceSections(bundle, series, article);
  const paidText = category.paidTextFromSections(sections);
  const record = bundle.record, prediction = record.prediction;
  const independent = series !== 'normal';
  const parts = category.originalParts(article, independent);
  const reasons = independent ? [parts.rationale] : [
    prediction.raceFlow?.summary || article.rangeSummary,
    prediction.mainSheet?.reason,
    ...(article.allRangeGroups || []).map(group => group.reason),
    prediction.manshuSheet?.reason
  ];
  const savedLines = [...new Set(reasons.filter(Boolean).flatMap(reason => String(reason)
    .split(/(?<=[。！？])|\n/).map(line => line.trim())
    .filter(line => line && !mentions(line).length)))];
  // Use only saved prose. Missing explanations are disclosed, never invented.
  const explanation = (independent ? savedLines : savedLines.slice(0, 3)).join('\n') || '保存済みの展開説明はありません。';
  const date = String(record.date), deadline = Date.parse(record.deadlineAt);
  if (!/^\d{8}$/.test(date) || !Number.isFinite(deadline)) throw new Error('readable_race_identity_invalid');
  const deadlineLabel = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(deadline);
  const counts = category.totals(sections);
  // Preserve saved disclosures, purchase warnings and the existing verified
  // navigation. Remove only the previous presentation introduction/date line.
  const retained = String(article.freeText || '').split('\n\n').filter(paragraph =>
    /^(?:【購入見送り】|作成時点の取得済み情報|今日の予想一覧\n|はじめての方へ\n|https:\/\/note\.com\/)/.test(paragraph));
  const freeText = [
    `🚤 ${Number(date.slice(4, 6))}月${Number(date.slice(6, 8))}日 ${record.place}${record.raceNo}R\n🕒 締切 ${deadlineLabel}`,
    ...(independent ? ['🔎 通常AIとは別の独立した監視予想です。'] : []),
    ...retained.filter(paragraph => !/今日の予想一覧|はじめての方へ|https:\/\//.test(paragraph)),
    `🧭 展開の考え方\n${explanation}`,
    `🎟️ 有料部分の内容\n${sections.filter(section => section.label !== category.REFERENCE).map(section => `${section.label}：${section.tickets.length}点`).join('\n')}\n📌 公開予想は重複なし${counts.primary}点です。`,
    ...(counts.reference ? ['🧾 参考予想は別枠に掲載し、公開予想の成績から除きます。'] : []),
    '💡 すべての買い目を購入する前提ではありません。',
    '📊 的中した区分を明記します。\n保存済みの実戦厳選の成績は、従来どおり別に集計します。',
    ...retained.filter(paragraph => /今日の予想一覧|はじめての方へ|https:\/\//.test(paragraph))
  ].join('\n\n');
  if (mentions(freeText).length) throw new Error('readable_free_ticket_leak');
  if (!article.paywallMarker || freeText.includes(article.paywallMarker) || paidText.includes(article.paywallMarker)) throw new Error('readable_paywall_invalid');
  // Reparse the exact public bytes and verify membership, including overlaps.
  const parsed = category.parsePaidSections(paidText);
  if (parsed.length !== sections.length || parsed.some((section, index) =>
    section.label !== sections[index].label || !sameSet(section.tickets, sections[index].tickets))) throw new Error('readable_rendered_tickets_mismatch');
  const fullText = [freeText, article.paywallMarker, paidText, NOTICE, article.tags.join(' ')].join('\n\n');
  return { ...article, presentationVersion, freeText, paidText, fullText };
}
function readableArticleV3(article, bundle, { presentationVersion = 'readable-v3', model = require('./note-korogashi-presentation.cjs'), category } = {}) {
  // Historical v1/v2 reconstruction keeps its exact existing bytes and grammar.
  if (presentationVersion === 'readable-v1' || presentationVersion === 'readable-v2') {
    return readableArticleV2(article, bundle, { presentationVersion });
  }
  if (presentationVersion !== 'readable-v3') throw new Error('published_presentation_version_unsupported');
  const series = require('./note-article-series').seriesOfBundle(bundle);
  const paidText = model.paidTextFromSource(bundle, series, article);
  const base = readableArticleV2(article, bundle, { category });
  const parsed = model.parsePaidText(paidText);
  if (parsed.basePaidText !== base.paidText) throw new Error('readable_rendered_tickets_mismatch');
  const freeText = base.freeText + '\n\n🔄 コロがし検証対象は、有料部分の末尾に掲載します。\n保存済みの実戦厳選を示す欄で、上の公開予想と重複します。追加購入を勧めるものではありません。';
  if (mentions(freeText).length) throw new Error('readable_free_ticket_leak');
  // Existing free disclosures (including article price) remain unchanged.
  // The fixed model preview adds no new amount or funding recommendation.
  const fullText = [freeText, article.paywallMarker, paidText, NOTICE, article.tags.join(' ')].join('\n\n');
  return { ...base, presentationVersion, freeText, paidText, fullText };
}
function readableArticleV4(article, bundle, { model, category } = {}) {
  return require('./note-free-explanation.cjs').withVerifiedExplanation(readableArticleV3(article, bundle, { model, category }), article, bundle);
}
// 2026-10-25 owner request: readers who have not bought the article also see
// the notice. v5 adds one paragraph at the end of the free part only; the paid
// bytes, tickets, price and paywall stay exactly as in v4. v4 is frozen in
// note-recovery-readable-v4.cjs for proof-gated recovery of earlier claims.
const FREE_NOTICE = '※予想は参考情報です。舟券の購入は20歳以上の方が、ご自身の判断と責任でお願いします。';
function readableArticleV5(article, bundle, options) {
  const base = readableArticleV4(article, bundle, options);
  if (base.presentationVersion !== 'readable-v4' || !base.fullText.startsWith(base.freeText)) throw Error('readable_free_prefix_invalid');
  const freeText = `${base.freeText}\n\n${FREE_NOTICE}`;
  if (mentions(freeText).length) throw new Error('readable_free_ticket_leak');
  const fullText = freeText + base.fullText.slice(base.freeText.length);
  return { ...base, presentationVersion: 'readable-v5', freeText, fullText };
}
// 2026-10-28 owner decision: new articles are free. v6 is v5 with the whole
// article public: no paywall line, and the introduction no longer calls the
// ticket list a paid part. The ticket section bytes (paidText), tickets,
// notices and publication proofs stay exactly as in v5. paidText keeps its
// field name only because proofs and result readers parse that section.
// v5 is frozen in note-recovery-readable-v5.cjs for recovery of earlier claims.
const FREE_WORDING = Object.freeze([
  ['🎟️ 有料部分の内容', '🎟️ この記事の買い目'],
  ['🔄 コロがし検証対象は、有料部分の末尾に掲載します。', '🔄 コロがし検証対象は、この記事の末尾に掲載します。']
]);
function readableArticleV6(article, bundle, options) {
  const base = readableArticleV5(article, bundle, options);
  const marker = base.paywallMarker;
  const rest = base.fullText.slice(base.freeText.length);
  if (!marker || !base.fullText.startsWith(base.freeText) || !rest.startsWith(`\n\n${marker}\n\n`)) throw Error('readable_free_prefix_invalid');
  let freeText = base.freeText;
  for (const [paid, free] of FREE_WORDING) freeText = freeText.split(paid).join(free);
  if (/有料/.test(freeText)) throw Error('readable_free_paid_wording_left');
  if (mentions(freeText).length) throw new Error('readable_free_ticket_leak');
  const fullText = freeText + rest.slice(`\n\n${marker}`.length);
  if (fullText.includes(marker)) throw Error('readable_free_paywall_left');
  return { ...base, presentationVersion: 'readable-v6', freeText, fullText };
}
// 2026-11-01 owner decision: plain wording for two lines of the free
// introduction. v7 is v6 with only these two paragraphs reworded; tickets,
// sections, ticket bytes (paidText), notices and proofs stay exactly as in v6.
// v6 is frozen in note-recovery-readable-v6.cjs for recovery of earlier claims.
const PLAIN_WORDING = Object.freeze([
  ['📊 的中した区分を明記します。\n保存済みの実戦厳選の成績は、従来どおり別に集計します。',
    '📊 結果は当たりも外れも全部公開し、当たった区分を書きます。'],
  ['🔄 コロがし検証対象は、この記事の末尾に掲載します。\n保存済みの実戦厳選を示す欄で、上の公開予想と重複します。追加購入を勧めるものではありません。',
    '⭐ AIがいちばん自信のある「中心の買い目」は、記事の最後に載せています。上の買い目と同じものです。']
]);
function readableArticleV7(article, bundle, options) {
  const base = readableArticleV6(article, bundle, options);
  if (!base.fullText.startsWith(base.freeText)) throw Error('readable_free_prefix_invalid');
  let freeText = base.freeText;
  for (const [before, after] of PLAIN_WORDING) {
    if (freeText.split(before).length !== 2) throw Error('readable_plain_wording_missing');
    freeText = freeText.replace(before, after);
  }
  if (/保存済みの実戦厳選/.test(freeText)) throw Error('readable_plain_wording_left');
  if (mentions(freeText).length) throw new Error('readable_free_ticket_leak');
  // The end-of-article subset uses the same name ("⭐ 中心の買い目"). Only its
  // heading and notice change; tickets and section bytes stay v6.
  const plain = require('./note-plain-presentation.cjs');
  const paidText = plain.fromModelText(base.paidText);
  const rest = base.fullText.slice(base.freeText.length);
  if (rest.split(base.paidText).length !== 2) throw Error('readable_free_prefix_invalid');
  const fullText = freeText + rest.replace(base.paidText, paidText);
  // Owner: the internal term 実戦厳選 must not appear in a published article.
  if (/コロがし|実戦厳選|延べ/.test(fullText)) throw Error('readable_plain_wording_left');
  return { ...base, presentationVersion: 'readable-v7', freeText, paidText, fullText };
}
// 2026-11-16 owner decision: the saved practical selection ("中心の買い目") may
// hold 1-10 tickets (was 1-7). v8 is v7 built on the wider model of
// note-center-presentation.cjs; with 1-7 tickets every byte equals v7.
// v7 is frozen in note-recovery-readable-v7.cjs for recovery of earlier claims.
function readableArticleV8(article, bundle) {
  const center = require('./note-center-presentation.cjs');
  const base = readableArticleV7(article, bundle, { model: center.model });
  const series = require('./note-article-series').seriesOfBundle(bundle);
  // Reparse the exact public bytes against the immutable original.
  if (center.paidTextFromSource(bundle, series, article) !== base.paidText ||
      !sameSet(center.parsePaidText(base.paidText).modelTickets, center.sourceSubset(bundle))) throw Error('readable_rendered_tickets_mismatch');
  return { ...base, presentationVersion: 'readable-v8' };
}
// 2026-11-16 owner decision: saved practical tickets of the independent-scenario
// family that are in none of the four saved pools get their own sections
// ("🌀 波乱のシナリオ" / "😼 チャッピーの「もしかして」") instead of blocking the
// article. v9 is v8 built on note-scenario-presentation.cjs; without such
// tickets every byte equals v8. v8 is frozen in note-recovery-readable-v8.cjs.
function readableArticleV9(article, bundle) {
  const scenario = require('./note-scenario-presentation.cjs');
  const base = readableArticleV7(article, bundle, { model: scenario.model, category: scenario.category });
  const series = require('./note-article-series').seriesOfBundle(bundle);
  // Reparse the exact public bytes against the immutable original.
  const parsed = scenario.parsePaidText(base.paidText), sections = scenario.sourceSections(bundle, series, article);
  if (scenario.paidTextFromSource(bundle, series, article) !== base.paidText ||
      !sameSet(parsed.modelTickets, scenario.sourceSubset(bundle)) || parsed.sections.length !== sections.length ||
      parsed.sections.some((section, index) => section.label !== sections[index].label || !sameSet(section.tickets, sections[index].tickets))) throw Error('readable_rendered_tickets_mismatch');
  return { ...base, presentationVersion: 'readable-v9' };
}
// 2026-11-16 owner approval: the saved central selection is the new main,
// shown once with the same groups as the app. Historical v9 uses its frozen copy.
function readableArticleV10(article, bundle) {
  return require('./note-reader-presentation.cjs').article(article, bundle, {
    legacyReader: require('./note-recovery-readable-v9.cjs').readableArticle
  });
}
function readableArticle(article, bundle, { presentationVersion = 'readable-v11' } = {}) {
  if (presentationVersion === 'readable-v11') return require('./note-compact-presentation.cjs').article(article, bundle, { legacyReader: readableArticleV10 });
  if (presentationVersion === 'readable-v10') return readableArticleV10(article, bundle);
  if (presentationVersion === 'readable-v9') return require('./note-recovery-readable-v9.cjs').readableArticle(article, bundle);
  if (presentationVersion === 'readable-v4') return readableArticleV4(article, bundle);
  if (presentationVersion === 'readable-v5') return readableArticleV5(article, bundle);
  if (presentationVersion === 'readable-v6') return readableArticleV6(article, bundle);
  if (presentationVersion === 'readable-v7') return readableArticleV7(article, bundle);
  if (presentationVersion === 'readable-v8') return readableArticleV8(article, bundle);
  return readableArticleV3(article, bundle, { presentationVersion });
}
module.exports = { readableArticle, ticketsIn, FREE_NOTICE, FREE_WORDING, PLAIN_WORDING };
