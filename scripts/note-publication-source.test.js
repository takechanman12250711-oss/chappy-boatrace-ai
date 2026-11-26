'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { MAX_PUBLICATION_TICKETS, requirePublicationTicketCount, publicationPayload, parsePublishedDisplayProof, verifyPublicationSource } = require('./note-publication-source');
const { requirePublicationGate, preparePublication, publishConfiguredArticle, recoverClaimedPublication, savePublicationReceipt } = require('./note-github-ui-transport');
global.ChappyPracticalSelection = { createPracticalSelection: prediction => prediction.practicalTickets };
const generator = require('../js/note-generator');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'note-publish-source-'));
fs.mkdirSync(path.join(root, 'config'), { recursive: true });
fs.copyFileSync(path.join(__dirname, '../config/note-marketing.json'), path.join(root, 'config/note-marketing.json'));
const clock = Date.parse('2030-09-14T06:00:00Z');
const oldClock = Date.now;
const prediction = {
  date: '20300914', race: { date: '20300914', stadiumName: '唐津', raceNo: 10, raceInfo: { deadline: '16:00' } },
  confidence: 84, mainSheet: { honmei: { boatNo: 1, name: "テスト選手", score: 84 },
    evaluations: [1, 2, 3, 4, 5, 6].map(boatNo => ({ boatNo, name: "テスト選手", score: 84 })),
    tickets: [{ ticket: '1-2-3', odds: 20 }, { ticket: '1-2-4', odds: 25 }],
    coverTickets: [{ ticket: '1-3-2', odds: 30 }], flowTickets: [{ ticket: '2-1-3', odds: 50 }] },
  manshuSheet: { tickets: [{ ticket: '3-4-5', odds: 120 }] },
  // This internal-only candidate must never enter publication proof.
  candidate24Tickets: [{ ticket: '6-5-4', odds: 180 }],
  practicalTickets: [{ ticket: '1-2-3', odds: 20, category: '本命' }],
  raceFlow: { title: 'イン逃げ本線', summary: '1号艇の逃げを中心に考える。' }
};
const article = generator.generateArticle(prediction);
const bundle = { version: 'note-draft-bundle-v1', article,
  record: { date: '20300914', jcd: '23', place: '唐津', raceNo: 10, raceKey: '20300914-23-10',
    deadlineAt: '2030-09-14T16:00:00+09:00', prediction },
  baselinePracticalTickets: prediction.practicalTickets, minLeadSeconds: 120, maxPracticalTickets: 10 };
bundle.record.selectedAt = new Date(clock).toISOString();
bundle.record.exhibitionSnapshot = require('./note-exhibition').exhibitionSnapshot({
  entries: [1,2,3,4,5,6].map(boat => ({ boat, exhibition: { displayTime: 6.8 } })),
  startExhibition: [1,2,3,4,5,6].map(boat => ({ boat, course: boat, st: 0.12, mappingSource: 'official-start-image' }))
}, bundle.record.selectedAt);
const bytes = JSON.stringify(bundle);
const hash = createHash('sha256').update(bytes).digest('hex');
const sourcePath = `data/note-drafts/20300914/20300914-23-10-${hash}.json`;
fs.mkdirSync(path.dirname(path.join(root, sourcePath)), { recursive: true });
fs.writeFileSync(path.join(root, sourcePath), bytes);
const env = { GITHUB_REPOSITORY: 'takechanman12250711-oss/chappy-boatrace-ai', GITHUB_SHA: 'a'.repeat(40), NOTE_CLAIM_TOKEN: 'test-token' };

async function main() {
  Date.now = () => clock;
  const freePayload = publicationPayload(sourcePath, root, clock);
  assert.equal(freePayload.canPublish, true);
  assert.equal(freePayload.presentationVersion, 'readable-v11');
  const reader = require('../js/forecast-reader-contract');
  const currentProof = parsePublishedDisplayProof(freePayload);
  assert.deepEqual(currentProof.sections.map(section => [section.label, section.ticketCount]), [
    [reader.MAIN, 1], [reader.ADDITIONAL, 3], [reader.HOLE, 1]
  ]);
  assert.equal(currentProof.publishedTicketCount, 5);
  assert.deepEqual(currentProof.modelSubset, { version: 'note-korogashi-display-v1', label: reader.MAIN,
    sourceSha256: hash, ticketCount: 1,
    ticketsSha256: createHash('sha256').update(JSON.stringify(['1-2-3'])).digest('hex'),
    includedInPublishedResult: true });
  const currentShown = require('./note-readable-article').ticketsIn(freePayload.paidText);
  assert.equal(currentShown.length, 5);
  assert.equal(new Set(currentShown).size, 5, 'v11 displays every public ticket once');
  assert.doesNotMatch(freePayload.paidText, /⭐ 中心の買い目|🛡️ 押さえ|🌊 流し/);
  assert.equal(fs.readFileSync(path.join(root, sourcePath), 'utf8'), bytes, 'rendering keeps the immutable original');
  assert.throws(() => parsePublishedDisplayProof({ ...freePayload, publishedDisplayProofJson: JSON.stringify({
    ...currentProof, modelSubset: { ...currentProof.modelSubset, includedInPublishedResult: false } }) }), /proof_mismatch/);
  // Historical v7/v8/v9 retain their frozen bytes/proofs by explicit version.
  const v9Payload = publicationPayload(sourcePath, root, clock, { presentationVersion: 'readable-v9' });
  assert.deepEqual(verifyPublicationSource(v9Payload, root, clock, { presentationVersion: 'readable-v9' }), v9Payload);
  assert.throws(() => requirePublicationGate(v9Payload, root, clock), /handoff_mismatch/);
  // v8 only widens the ticket count: with 1-7 tickets every published byte is v7.
  const v8Payload = publicationPayload(sourcePath, root, clock, { presentationVersion: 'readable-v8' });
  for (const field of ['title', 'freeText', 'paidText', 'body', 'price', 'practicalTicketCount']) assert.equal(v9Payload[field], v8Payload[field], `v9 keeps the v8 ${field}`);
  const v7Payload = publicationPayload(sourcePath, root, clock, { presentationVersion: 'readable-v7' });
  for (const field of ['title', 'freeText', 'paidText', 'body', 'price', 'practicalTicketCount']) assert.equal(v8Payload[field], v7Payload[field], `v8 keeps the v7 ${field}`);
  assert.deepEqual({ ...JSON.parse(v9Payload.publishedDisplayProofJson), presentationVersion: 'readable-v7' }, JSON.parse(v7Payload.publishedDisplayProofJson));
  assert.doesNotMatch(freePayload.freeText, /保存済みの実戦厳選/);
  assert.equal(require('./note-plain-presentation.cjs').fromModelText(publicationPayload(sourcePath, root, clock, { presentationVersion: 'readable-v6' }).paidText), v7Payload.paidText, 'v7 keeps the v6 tickets; only the end heading and notice change');
  assert.equal(freePayload.price, 0);
  assert.doesNotMatch(freePayload.freeText, /有料/);
  assert.ok(freePayload.closingText.includes(require('./note-readable-article').FREE_NOTICE));
  // The paid publication flow below stays covered with the claimed v5 era.
  const payload = publicationPayload(sourcePath, root, clock, { presentationVersion: 'readable-v5' });
  assert.equal(payload.paidText, require('./note-plain-presentation.cjs').toModelText(v7Payload.paidText), 'free v7 keeps the v5 tickets; only the end heading and notice change');
  assert.equal(payload.price, 200);
  assert.equal(payload.canPublish, true);
  assert.equal(payload.practicalTicketCount, 1);
  assert.equal(payload.presentationVersion, 'readable-v5');
  assert.ok(payload.freeText.endsWith(require('./note-readable-article').FREE_NOTICE), 'free part ends with the notice');
  assert.ok(!payload.paidText.includes(require('./note-readable-article').FREE_NOTICE), 'paid bytes stay unchanged');
  assert.equal(typeof payload.publishedDisplayProofJson, 'string');
  const displayProof = parsePublishedDisplayProof(payload);
  const sha = value => createHash('sha256').update(value).digest('hex');
  assert.equal(displayProof.version, 'published-ticket-sections-v1');
  assert.equal(displayProof.presentationVersion, payload.presentationVersion);
  assert.equal(displayProof.paidTextSha256, sha(payload.paidText));
  assert.equal(displayProof.publishedTicketsSha256, sha(JSON.stringify(['1-2-3', '1-2-4', '1-3-2', '2-1-3', '3-4-5'])));
  assert.equal(displayProof.publishedTicketCount, 5);
  assert.deepEqual(displayProof.sections.map(section => section.label), [
    '🎯 本命', '🛡️ 押さえ', '🌊 流し', '💥 万舟狙い'
  ]);
  assert.equal(displayProof.sections[0].ticketCount, 2);
  assert.deepEqual(displayProof.modelSubset, { version: 'note-korogashi-display-v1', label: '🔄 コロがし検証対象',
    sourceSha256: hash, ticketCount: 1, ticketsSha256: sha(JSON.stringify(['1-2-3'])), includedInPublishedResult: false });
  assert.ok(payload.paidText.includes('🔄 コロがし検証対象'));
  assert.throws(() => parsePublishedDisplayProof({ ...payload, sourceSha256: 'd'.repeat(64) }), /proof_mismatch/);
  assert.throws(() => parsePublishedDisplayProof({ ...payload, sourceSha256: undefined }), /source_hash_invalid/);
  assert.throws(() => parsePublishedDisplayProof({ ...payload, publishedDisplayProofJson: JSON.stringify({
    ...displayProof, modelSubset: { ...displayProof.modelSubset, tickets: ['1-2-3'] } }) }), /proof_mismatch/);
  assert.ok(displayProof.sections.every(section => section.includedInPublishedResult === true));
  assert.equal(displayProof.sections[0].ticketsSha256, sha(JSON.stringify(['1-2-3', '1-2-4'])));
  assert.equal(JSON.stringify(displayProof).includes('1-2-3'), false);
  assert.equal(JSON.stringify(displayProof).includes('6-5-4'), false);
  assert.equal(JSON.stringify(displayProof).includes(payload.paidText), false);
  assert.ok(payload.freeText.startsWith('🚤 9月14日 唐津10R\n🕒 締切 16:00'));
  assert.deepEqual(require('./note-readable-article').ticketsIn(payload.freeText), []);
  assert.ok(payload.paidText.includes('📌 合計（重複なし）\n公開予想：5点'));
  assert.ok(!/金額|予算|[0-9０-９]+円|[¥￥]/.test(payload.paidText));
  assert.ok(payload.freeText.includes('💡 すべての買い目を購入する前提ではありません。'));
  for (const [heading, changed] of [['🎯 本命', '本命'], ['🛡️ 押さえ', '🎯 独立本命'], ['💥 万舟狙い', '💥 当選確実']]) {
    assert.throws(() => parsePublishedDisplayProof({ ...payload, paidText: payload.paidText.replace(heading, changed) }));
  }
  // A valid legacy proof still round-trips by its explicit presentation version.
  const legacyArticle = require('./note-readable-article').readableArticle(article, bundle, { presentationVersion: 'readable-v1' });
  const legacyProof = require('./note-published-ticket-sections').sectionProof(legacyArticle.paidText, 'readable-v1');
  assert.deepEqual(parsePublishedDisplayProof({ paidText: legacyArticle.paidText, presentationVersion: 'readable-v1',
    publishedDisplayProofJson: JSON.stringify(legacyProof) }), legacyProof);
  const v2Article = require('./note-readable-article').readableArticle(article, bundle, { presentationVersion: 'readable-v2' });
  const v2Proof = require('./note-published-ticket-sections').sectionProof(v2Article.paidText, 'readable-v2');
  assert.deepEqual(parsePublishedDisplayProof({ paidText: v2Article.paidText, presentationVersion: 'readable-v2',
    publishedDisplayProofJson: JSON.stringify(v2Proof) }), v2Proof);
  assert.equal(Object.hasOwn(v2Proof, 'modelSubset'), false);
  assert.throws(() => parsePublishedDisplayProof({ ...payload, publishedDisplayProofJson: undefined }), /proof_missing/);
  assert.throws(() => parsePublishedDisplayProof({ ...payload, presentationVersion: undefined }), /proof_missing/);
  assert.throws(() => parsePublishedDisplayProof({ ...payload, publishedDisplayProofJson: '{' }), /proof_invalid/);
  for (const tampered of [null, [], { ...displayProof, paidTextSha256: 'a'.repeat(64) },
    { ...displayProof, publishedTicketsSha256: 'b'.repeat(64) }, { ...displayProof, tickets: ['1-2-3'] },
    { ...displayProof, paidText: payload.paidText }]) {
    assert.throws(() => parsePublishedDisplayProof({ ...payload, publishedDisplayProofJson: JSON.stringify(tampered) }), /proof_mismatch/);
  }
  assert.equal(MAX_PUBLICATION_TICKETS, 10);
  assert.equal(requirePublicationTicketCount({ practicalTickets: Array(10).fill({ ticket: '1-2-3' }) }), 10);
  assert.throws(() => requirePublicationTicketCount({ practicalTickets: Array(11).fill({ ticket: '1-2-3' }) }), /exceeds_limit/);
  // 2026-11-16 owner decision: 8-10 saved practical tickets are published as v8.
  const allTickets = ['1-2-3', '1-2-4', '1-2-5', '1-2-6', '1-3-2', '1-3-4', '1-3-5', '1-3-6', '1-4-2', '1-4-3', '1-4-5'];
  const sized = count => {
    const copy = structuredClone(bundle);
    const tickets = allTickets.slice(0, count).map(ticket => ({ ticket, odds: 20, category: '本命' }));
    copy.baselinePracticalTickets = structuredClone(tickets);
    copy.record.prediction.practicalTickets = structuredClone(tickets);
    copy.record.prediction.mainSheet.tickets = structuredClone(tickets);
    copy.article = generator.generateArticle(copy.record.prediction);
    copy.capturedAt = new Date(clock).toISOString();
    const sizedBytes = JSON.stringify(copy), file = `data/note-drafts/20300914/20300914-23-10-${sha(sizedBytes)}.json`;
    fs.writeFileSync(path.join(root, file), sizedBytes);
    return { file, sizedBytes, sourceSha256: sha(sizedBytes), tickets: allTickets.slice(0, count) };
  };
  for (const count of [8, 10]) {
    const wide = sized(count), widePayload = publicationPayload(wide.file, root, clock, { presentationVersion: 'readable-v9' });
    assert.equal(widePayload.presentationVersion, 'readable-v9');
    assert.equal(widePayload.practicalTicketCount, count);
    assert.equal(widePayload.price, 0);
    assert.deepEqual(verifyPublicationSource(widePayload, root, clock, { presentationVersion: 'readable-v9' }), widePayload);
    assert.throws(() => requirePublicationGate(widePayload, root, clock), /handoff_mismatch/);
    const wideProof = parsePublishedDisplayProof(widePayload);
    assert.deepEqual(wideProof.modelSubset, { version: 'note-korogashi-display-v1', label: '⭐ 中心の買い目',
      sourceSha256: wide.sourceSha256, ticketCount: count, ticketsSha256: sha(JSON.stringify([...wide.tickets].sort())), includedInPublishedResult: false });
    assert.ok(widePayload.paidText.includes(`\n${count}点\n\nAIがいちばん自信のある買い目です。`));
    assert.doesNotMatch(widePayload.body, /コロがし|実戦厳選|延べ|有料/);
    assert.deepEqual(require('./note-readable-article').ticketsIn(widePayload.freeText), []);
    assert.deepEqual([...require('./note-center-presentation.cjs').parsePaidText(widePayload.paidText).modelTickets].sort(), [...wide.tickets].sort());
    const historicalV8 = publicationPayload(wide.file, root, clock, { presentationVersion: 'readable-v8' });
    for (const field of ['freeText', 'paidText', 'body']) assert.equal(historicalV8[field], widePayload[field]);
    assert.deepEqual({ ...wideProof, presentationVersion: 'readable-v8' }, parsePublishedDisplayProof(historicalV8));
    const currentWide = publicationPayload(wide.file, root, clock);
    assert.equal(currentWide.presentationVersion, 'readable-v11');
    assert.deepEqual(requirePublicationGate(currentWide, root, clock), currentWide);
    const currentWideProof = parsePublishedDisplayProof(currentWide);
    assert.equal(currentWideProof.sections[0].label, reader.MAIN);
    assert.equal(currentWideProof.sections[0].ticketCount, count);
    assert.equal(currentWideProof.modelSubset.ticketCount, count);
    assert.equal(currentWideProof.modelSubset.includedInPublishedResult, true);
    assert.deepEqual([...require('./note-compact-presentation.cjs').parsePaidText(currentWide.paidText).modelTickets].sort(), [...wide.tickets].sort());
    // The frozen v7 code never widens: an 8-10 ticket original cannot become a v7 article.
    assert.throws(() => publicationPayload(wide.file, root, clock, { presentationVersion: 'readable-v7' }), /korogashi_model_ticket_count_invalid/);
    // After the deadline the published row verifies from the immutable original and its receipt proof.
    const row = { raceKey: widePayload.raceKey, deadlineAt: bundle.record.deadlineAt, place: bundle.record.place, raceNo: bundle.record.raceNo,
      articleSeries: 'normal', publicationKey: widePayload.publicationKey, publishedAt: new Date(clock + 1000).toISOString(),
      sourceSha256: wide.sourceSha256, ticketCount: count,
      publicationEvidence: { version: 'note-publication-evidence-v1', sourceSha256: wide.sourceSha256, receiptCommitSha: 'c'.repeat(40),
        publisherCommitSha: 'd'.repeat(40), presentationVersion: 'readable-v9', publishedDisplayProof: wideProof } };
    const sections = require('./note-published-ticket-sections');
    const after = Date.parse(bundle.record.deadlineAt) + 1000;
    assert.equal(sections.publishedTicketSections(row, wide.sizedBytes, clock + 2000).status, 'pending');
    const verified = sections.publishedTicketSections(row, wide.sizedBytes, after);
    assert.equal(verified.status, 'verified');
    assert.equal(verified.presentationVersion, 'readable-v9');
    assert.ok(wide.tickets.every(ticket => verified.unionTickets.includes(ticket)));
    assert.equal(sections.publishedTicketSections({ ...row, ticketCount: count - 1 }, wide.sizedBytes, after).status, 'review');
    assert.equal(sections.classifyPublishedTickets(row, wide.sizedBytes, wide.tickets[count - 1], after).status, 'hit');
  }
  // 2026-11-16 owner decision (readable-v9): saved independent-scenario tickets that are in
  // none of the four pools are published in their own two sections.
  {
    const scenario = require('./note-scenario-presentation.cjs'), sections = require('./note-published-ticket-sections');
    const independent = (ticket, reason, more = {}) => ({ ticket, odds: 80, category: '独立展開', displayCategory: '独立展開',
      candidateKind: 'independent-scenario', scenarioClassificationReason: reason, ...more });
    const build = extra => {
      const copy = structuredClone(bundle);
      const tickets = [{ ticket: '1-2-3', odds: 20, category: '本命' }, { ticket: '1-2-4', odds: 25, category: '本命' }, ...extra];
      copy.baselinePracticalTickets = structuredClone(tickets);
      copy.record.prediction.practicalTickets = structuredClone(tickets);
      copy.article = generator.generateArticle(copy.record.prediction);
      copy.capturedAt = new Date(clock).toISOString();
      const text = JSON.stringify(copy), file = `data/note-drafts/20300914/20300914-23-10-${sha(text)}.json`;
      fs.writeFileSync(path.join(root, file), text);
      return { file, text, sourceSha256: sha(text), count: tickets.length };
    };
    const both = build([independent('5-1-3', '別頭の独立展開'), independent('5-1-4', '別頭の独立展開'), independent('1-6-2', '残し艇を使う押さえ展開')]);
    const p9 = publicationPayload(both.file, root, clock, { presentationVersion: 'readable-v9' });
    assert.equal(p9.presentationVersion, 'readable-v9');
    assert.equal(p9.practicalTicketCount, 5);
    assert.deepEqual(verifyPublicationSource(p9, root, clock, { presentationVersion: 'readable-v9' }), p9);
    assert.throws(() => requirePublicationGate(p9, root, clock), /handoff_mismatch/);
    assert.ok(p9.paidText.includes('\n\n🌀 波乱のシナリオ\n\n5 → 1 → 3・4\n2点\n\n😼 チャッピーの「もしかして」\n\n1 → 6 → 2\n1点\n\n'));
    assert.ok(p9.paidText.indexOf('💥 万舟狙い') < p9.paidText.indexOf('🌀 波乱のシナリオ') && p9.paidText.indexOf('😼') < p9.paidText.indexOf('📌 合計（重複なし）'));
    assert.ok(p9.freeText.includes('🌀 波乱のシナリオ：2点\n😼 チャッピーの「もしかして」：1点'));
    assert.deepEqual(require('./note-readable-article').ticketsIn(p9.freeText), []);
    assert.doesNotMatch(p9.body, /コロがし|実戦厳選|延べ|有料|独立展開|必勝|絶対|確実|儲か|保証/);
    const proof9 = parsePublishedDisplayProof(p9);
    assert.deepEqual(proof9.sections.map(section => [section.label, section.ticketCount, section.includedInPublishedResult]), [
      ['🎯 本命', 2, true], ['🛡️ 押さえ', 1, true], ['🌊 流し', 1, true], ['💥 万舟狙い', 1, true],
      ['🌀 波乱のシナリオ', 2, true], ['😼 チャッピーの「もしかして」', 1, true]]);
    assert.equal(proof9.publishedTicketCount, 8);
    assert.equal(proof9.modelSubset.ticketCount, 5);
    assert.equal(JSON.stringify(proof9).includes('5-1-3'), false);
    // The same independent-scenario original now enters v11 main once.
    const p11 = publicationPayload(both.file, root, clock);
    assert.equal(p11.presentationVersion, 'readable-v11');
    assert.deepEqual(requirePublicationGate(p11, root, clock), p11);
    const proof11 = parsePublishedDisplayProof(p11);
    assert.equal(proof11.sections[0].label, reader.MAIN);
    assert.equal(proof11.sections[0].ticketCount, both.count);
    assert.equal(proof11.modelSubset.includedInPublishedResult, true);
    assert.equal(proof11.publishedTicketCount, proof9.publishedTicketCount);
    assert.doesNotMatch(p11.paidText, /⭐ 中心の買い目|🌀 波乱のシナリオ|😼 チャッピーの「もしかして」/);
    const allShown = require('./note-readable-article').ticketsIn(p11.paidText);
    assert.equal(allShown.length, new Set(allShown).size);
    // The frozen v8 and v7 code still refuse the same original.
    for (const presentationVersion of ['readable-v8', 'readable-v7']) {
      assert.throws(() => publicationPayload(both.file, root, clock, { presentationVersion }), /readable_category_membership_missing/);
    }
    const row = { raceKey: p9.raceKey, deadlineAt: bundle.record.deadlineAt, place: bundle.record.place, raceNo: bundle.record.raceNo,
      articleSeries: 'normal', publicationKey: p9.publicationKey, publishedAt: new Date(clock + 1000).toISOString(),
      sourceSha256: both.sourceSha256, ticketCount: both.count,
      publicationEvidence: { version: 'note-publication-evidence-v1', sourceSha256: both.sourceSha256, receiptCommitSha: 'c'.repeat(40),
        publisherCommitSha: 'd'.repeat(40), presentationVersion: 'readable-v9', publishedDisplayProof: proof9 } };
    const after = Date.parse(bundle.record.deadlineAt) + 1000;
    assert.equal(sections.publishedTicketSections(row, both.text, clock + 2000).status, 'pending');
    const verified = sections.publishedTicketSections(row, both.text, after);
    assert.equal(verified.status, 'verified');
    assert.deepEqual(verified.sections.slice(4), [{ label: '🌀 波乱のシナリオ', tickets: ['5-1-3', '5-1-4'] }, { label: '😼 チャッピーの「もしかして」', tickets: ['1-6-2'] }]);
    assert.deepEqual(sections.classifyPublishedTickets(row, both.text, '5-1-4', after).matchedSections, ['🌀 波乱のシナリオ']);
    assert.deepEqual(sections.classifyPublishedTickets(row, both.text, '1-6-2', after).matchedSections, ['😼 チャッピーの「もしかして」']);
    assert.equal(sections.classifyPublishedTickets(row, both.text, '6-5-4', after).status, 'miss');
    // A tampered proof (a ticket moved between the two sections) is rejected.
    const moved = structuredClone(row); moved.publicationEvidence.publishedDisplayProof.sections[4].ticketCount = 1;
    assert.equal(sections.publishedTicketSections(moved, both.text, after).status, 'review');
    const { isPublishedSectionLabel } = require('./note-result-presentation');
    for (const label of scenario.SCENARIO_LABELS) {
      assert.equal(isPublishedSectionLabel('normal', label), true);
      assert.equal(isPublishedSectionLabel('escape', label), false);
    }
    // Only one of the two sections appears when only that family was saved.
    const one = publicationPayload(build([independent('1-6-2', '残し艇を使う押さえ展開')]).file, root, clock, { presentationVersion: 'readable-v9' });
    assert.ok(one.paidText.includes('😼 チャッピーの「もしかして」') && !one.paidText.includes('🌀'));
    // A ticket already in a saved pool stays in that pool even when its family is 独立展開.
    const pooled = publicationPayload(build([independent('2-1-3', '別頭の独立展開')]).file, root, clock, { presentationVersion: 'readable-v9' });
    assert.ok(!pooled.paidText.includes('🌀') && !pooled.paidText.includes('😼'));
    // Any other family, an unknown reason, or copies that disagree still stop the whole article.
    for (const extra of [
      [{ ticket: '4-1-2', odds: 30, category: '検証済み救済' }],
      [independent('5-1-3', '未知の展開')],
      [independent('5-1-3', '別頭の独立展開', { candidateKind: 'other' })],
      [independent('5-1-3', '別頭の独立展開', { displayCategory: '本線' })]
    ]) assert.throws(() => publicationPayload(build(extra).file, root, clock, { presentationVersion: 'readable-v9' }), /readable_category_membership_missing/);
    const disagree = structuredClone(JSON.parse(both.text));
    disagree.record.prediction.practicalTickets[2].scenarioClassificationReason = '残し艇を使う押さえ展開';
    const disagreeText = JSON.stringify(disagree), disagreeFile = `data/note-drafts/20300914/20300914-23-10-${sha(disagreeText)}.json`;
    fs.writeFileSync(path.join(root, disagreeFile), disagreeText);
    assert.throws(() => publicationPayload(disagreeFile, root, clock, { presentationVersion: 'readable-v9' }), /readable_category_membership_missing/);
    // Parser rejects reordered, duplicated or pool-overlapping scenario sections.
    const base = scenario.parsePaidText(p9.paidText).basePaidText;
    assert.throws(() => scenario.category.parsePaidSections(base.replace('5 → 1 → 3・4\n2点', '5 → 1 → 3\n2点')), /count_mismatch/);
    assert.throws(() => scenario.category.parsePaidSections(base.replace('1 → 6 → 2\n1点', '1 → 2 → 3\n1点')), /family_invalid/);
    const swapped = base.replace('🌀 波乱のシナリオ', 'X').replace('😼 チャッピーの「もしかして」', '🌀 波乱のシナリオ').replace('X', '😼 チャッピーの「もしかして」');
    assert.throws(() => scenario.category.parsePaidSections(swapped), /family_invalid/);
  }
  // Eleven tickets stay blocked with the publication-gate reason.
  const oversized = structuredClone(bundle);
  const oversizedTickets = allTickets
    .map(ticket => ({ ticket, odds: 20, category: '本命' }));
  oversized.baselinePracticalTickets = structuredClone(oversizedTickets);
  oversized.record.prediction.practicalTickets = structuredClone(oversizedTickets);
  oversized.record.prediction.mainSheet.tickets = structuredClone(oversizedTickets);
  oversized.article = generator.generateArticle(oversized.record.prediction);
  const oversizedBytes = JSON.stringify(oversized);
  const oversizedPath = `data/note-drafts/20300914/20300914-23-10-${sha(oversizedBytes)}.json`;
  fs.writeFileSync(path.join(root, oversizedPath), oversizedBytes);
  // The original's own audit (at most 10 practical tickets) refuses it before the gate is reached.
  assert.throws(() => publicationPayload(oversizedPath, root, clock), error => error.message === 'publication_content_audit_blocked' &&
    JSON.stringify(error.issueCodes) === '["STORED_TICKETS_INVALID"]');
  assert.deepEqual(verifyPublicationSource(freePayload, root, clock), freePayload);
  assert.deepEqual(requirePublicationGate(freePayload, root, clock), freePayload);
  // A v5 (200-yen) payload is no longer the current publication.
  assert.throws(() => requirePublicationGate(payload, root, clock), /handoff_mismatch/);
  // An old source that today's compactor can display still cannot acquire a v3
  // receipt unless the immutable original supports frozen result reconstruction.
  const oldSource = structuredClone(bundle);
  oldSource.article.format = 'formation-v3';
  oldSource.article.paidText = '買い目\n\n・1-2-3\n\n計 1点';
  oldSource.article.fullText = [oldSource.article.freeText, oldSource.article.paywallMarker,
    oldSource.article.paidText, '※舟券の購入は自己責任で、無理のない範囲でお楽しみください。', oldSource.article.tags.join(' ')].join('\n\n');
  const oldBytes = JSON.stringify(oldSource), oldPath = `data/note-drafts/20300914/20300914-23-10-${sha(oldBytes)}.json`;
  fs.writeFileSync(path.join(root, oldPath), oldBytes);
  assert.throws(() => publicationPayload(oldPath, root, clock), /published_original_format_unsupported/);
  const { loadCoverTemplate } = require('./note-cover');
  assert.ok(loadCoverTemplate(freePayload, root, clock).html.includes('ChappyRound'));
  assert.throws(() => loadCoverTemplate({ ...freePayload, paidText: '別原稿' }, root, clock), /mismatch/);
  for (const field of ['paidText', 'freeText', 'closingText', 'title', 'body', 'sourceSha256', 'price', 'deadlineAt', 'practicalTicketCount', 'articleSeries', 'publicationKey', 'presentationVersion', 'publishedDisplayProofJson']) {
    assert.throws(() => verifyPublicationSource({ ...freePayload, [field]: 'tampered' }, root, clock), /mismatch/);
  }
  assert.throws(() => requirePublicationGate(freePayload, root, Date.parse(bundle.record.deadlineAt) - 60000), /audit_blocked/);
  assert.throws(() => requirePublicationGate(freePayload, root, Date.parse(bundle.record.deadlineAt)), /deadline_passed/);
  assert.throws(() => publicationPayload('../../etc/passwd', root, clock), /path_invalid/);
  fs.writeFileSync(path.join(root, sourcePath), bytes + ' ');
  assert.throws(() => publicationPayload(sourcePath, root, clock), /hash_mismatch/);
  fs.writeFileSync(path.join(root, sourcePath), bytes);
  fs.mkdirSync(path.join(root, 'data/note-publish'), { recursive: true });
  fs.writeFileSync(path.join(root, 'data/note-publish/latest.json'), JSON.stringify({ candidates: [
    { raceKey: 'old', sourcePath: 'invalid' }, { raceKey: payload.raceKey, sourcePath }
  ] }));
  const ready = await preparePublication({ rootDir: root, env, request: async () => ({ status: 404 }) });
  assert.equal(ready.ok, true);
  assert.equal(ready.skipped.length, 1);
  const ref = require('./note-github-ui-transport').draftClaimRef(payload);
  const used = await preparePublication({ rootDir: root, env, request: async () => ({ status: 200, json: async () => ({ ref }) }) });
  assert.equal(used.ok, false);
  assert.equal(used.skipped[1].reason, 'prior_attempt_review_required');
  await assert.rejects(preparePublication({ rootDir: root, env, request: async () => ({ status: 403 }) }), /lookup_failed/);
  let posts = [];
  await savePublicationReceipt(payload, { raceKey: payload.raceKey, url: 'https://note.com/test/n123' }, env, async (url, options) => {
    const data = JSON.parse(options.body); posts.push({ url, data });
    return { status: 201, json: async () => url.endsWith('/refs') ? { ref: data.ref, object: { sha: data.sha } } : { sha: 'b'.repeat(40) } };
  });
  assert.equal(posts.length, 3);
  assert.match(posts[2].data.ref, /^refs\/tags\/note-published\//);
  assert.equal(JSON.stringify(posts).includes('test-token'), false);
  let clicks = 0;
  const blocks = [{ text: payload.freeText, widget: false }, { widget: true, buttons: 1, pressed: true },
    { text: payload.paidText, widget: false }];
  // Preserve the exact rendered body and its proof in the final-click fixture.
  const uiPayload = { ...payload };
  const submit = { count: async () => 1, isVisible: async () => true, isEnabled: async () => true,
    click: async () => { clicks++; throw new Error('response_lost'); } };
  const page = { url: () => 'https://editor.note.com/notes/n123abc/publish/',
    getByRole: role => role === 'heading' ? { count: async () => 1, isVisible: async () => true } : submit,
    locator: () => ({ evaluate: async () => blocks }) };
  await assert.rejects(publishConfiguredArticle(page, uiPayload, { price: 500 }, () => {}), /price_unverified/);
  assert.equal(clicks, 0);
  await assert.rejects(publishConfiguredArticle(page, uiPayload, { price: 200 }, () => { throw new Error('stale'); }), /stale/);
  assert.equal(clicks, 0);
  await assert.rejects(publishConfiguredArticle(page, { ...uiPayload, publishedDisplayProofJson: undefined }, { price: 200 }, () => {}), /proof_missing/);
  await assert.rejects(publishConfiguredArticle(page, { ...uiPayload,
    publishedDisplayProofJson: JSON.stringify({ ...displayProof, publishedTicketCount: 24 }) }, { price: 200 }, () => {}), /proof_mismatch/);
  assert.equal(clicks, 0, 'missing or altered display proof fails before the one publish click');
  blocks[1].pressed = false;
  await assert.rejects(publishConfiguredArticle(page, uiPayload, { price: 200 }, () => {}), /boundary_mismatch/);
  assert.equal(clicks, 0);
  blocks[1].pressed = true;
  await assert.rejects(publishConfiguredArticle(page, uiPayload, { price: 200 }, () => {}), /response_lost/);
  assert.equal(clicks, 1, 'never retry an ambiguous publication click');
  let closed = 0;
  const publicUrl = 'https://note.com/test/n/n123abc';
  const publicPage = { goto: async () => ({ ok: () => true }), url: () => publicUrl,
    getByRole: (role, options) => ({ waitFor: async () => { if (role === 'button') assert.equal(options.name, '¥200'); } }),
    locator: () => ({ evaluateAll: async () => [new Date(clock).toISOString()] }) };
  page.context = () => ({ browser: () => ({ newContext: async () => ({ newPage: async () => publicPage, close: async () => { closed++; } }) }) });
  page.locator = selector => selector === 'a[href]' ? { evaluateAll: async () => [
    'https://note.com/test/n/n999', 'https://evil.example/test/n/n123abc', publicUrl
  ] } : { evaluate: async () => blocks };
  submit.click = async () => { clicks++; };
  const receipt = await publishConfiguredArticle(page, uiPayload, { price: 200 }, () => {});
  assert.equal(receipt.url, publicUrl);
  assert.equal(receipt.price, 200);
  assert.equal(receipt.publishedAt, new Date(clock).toISOString());
  assert.equal(receipt.sourceSha256, hash);
  assert.deepEqual(receipt.publishedDisplayProof, displayProof);
  assert.equal(JSON.stringify(receipt).includes('1-2-3'), false);
  assert.equal(Object.hasOwn(receipt, 'paidText'), false);
  assert.equal(closed, 1);
  assert.equal(clicks, 2);
  publicPage.locator = () => ({ evaluateAll: async () => ['2020-01-01T00:00:00Z'] });
  await assert.rejects(publishConfiguredArticle(page, uiPayload, { price: 200 }, () => {}), /timestamp_unverified/);
  assert.equal(closed, 2);
  assert.equal(clicks, 3);
  // A real 2026-09-23 publication was visible in /notes although the completion
  // screen exposed no public link. Recovery must still pass anonymous checks.
  let listingClosed = 0;
  const listing = {
    goto: async () => ({ ok: () => true }), url: () => 'https://note.com/notes',
    locator: () => ({ first: () => ({ waitFor: async () => {} }), evaluateAll: async () => [publicUrl] }),
    close: async () => { listingClosed++; }
  };
  const verification = { newPage: async () => publicPage, close: async () => { closed++; } };
  page.context = () => ({ newPage: async () => listing, browser: () => ({ newContext: async () => verification }) });
  page.waitForTimeout = async () => {};
  page.locator = selector => selector === 'a[href]' ? { evaluateAll: async () => [] } : { evaluate: async () => blocks };
  publicPage.locator = () => ({ evaluateAll: async () => [new Date(clock).toISOString()] });
  const recovered = await publishConfiguredArticle(page, uiPayload, { price: 200 }, () => {});
  assert.equal(recovered.url, publicUrl);
  assert.equal(clicks, 4, 'list recovery never clicks publish a second time');
  assert.equal(listingClosed, 1);
  assert.equal(closed, 3);
  publicPage.getByRole = () => ({ waitFor: async () => { throw new Error('public_paywall_missing'); } });
  await assert.rejects(publishConfiguredArticle(page, uiPayload, { price: 200 }, () => {}), /public_paywall_missing/);
  assert.equal(clicks, 5);
  assert.equal(closed, 4, 'anonymous verification failure closes its context');
  let recoveryUrl;
  let recoveryBody = `${payload.freeText}\n\n${payload.paidText}\n¥200`;
  const recoveredLink = { first: () => ({ waitFor: async () => {} }), filter: () => recoveredLink,
    count: async () => 1, getAttribute: async () => publicUrl };
  const recoveryPage = {
    goto: async url => { recoveryUrl = url; return { ok: () => true }; }, url: () => recoveryUrl,
    getByRole: role => role === 'link' ? recoveredLink : { waitFor: async () => {} },
    locator: selector => selector === 'article' ? { innerText: async () => recoveryBody } :
      selector === '.note-common-styles__textnote-body' ? { count: async () => 1, innerText: async () => recoveryBody.replace(/\n¥200$/, '') } :
      { evaluateAll: async () => [new Date(clock).toISOString()] }
  };
  const recoveryMock = require('./note-recovery-test-fixture.cjs').requestFixture(payload, { rootDir: root, version: 'readable-v5' });
  const recoveryGate = await require('./note-github-ui-transport').recoveryClaimStatus(payload, env, recoveryMock.request, root);
  const target = { sourcePath, url: 'https://note.com/great_robin3243/n/n123abc' };
  const anonymousRecovery = {
    goto: async url => { assert.equal(url, target.url); return { ok: () => true }; }, url: () => target.url,
    getByRole: () => ({ waitFor: async () => {} }),
    locator: selector => selector === '.note-common-styles__textnote-body'
      ? { count: async () => 1, innerText: async () => payload.freeText }
      : { evaluateAll: async () => [new Date(clock).toISOString()] }
  };
  recoveryPage.context = () => ({ browser: () => ({ newContext: async () => ({
    newPage: async () => anonymousRecovery, close: async () => { closed++; }
  }) }) });
  const claimedReceipt = await recoverClaimedPublication(recoveryPage, payload, root, recoveryGate.recoveryEvidence, target);
  assert.equal(claimedReceipt.url, target.url);
  assert.equal(claimedReceipt.sourceSha256, hash);
  assert.deepEqual(claimedReceipt.publishedDisplayProof, displayProof);
  assert.equal(JSON.stringify(claimedReceipt).includes('1-2-3'), false);
  recoveryBody = recoveryBody.replace('3 → 4 → 5', '3 → 4 → 6');
  await assert.rejects(recoverClaimedPublication(recoveryPage, payload, root, recoveryGate.recoveryEvidence, target), /recovery_body_mismatch/);
  // Free v6: no paid boundary step; the anonymous page must show the whole body, with no paywall or price.
  {
    let freeClicks = 0, freeClosed = 0;
    const freeUrl = 'https://note.com/test/n/n456def';
    let freeBody = [freePayload.freeText, freePayload.paidText, freePayload.closingText].join('\n\n'), paywallCount = 0, priceCount = 0;
    const freePublic = { goto: async () => ({ ok: () => true }), url: () => freeUrl,
      getByRole: (role, options) => ({ waitFor: async () => {},
        count: async () => role === 'heading' && options.name === 'ここから先は' ? paywallCount : role === 'button' ? priceCount : 1 }),
      locator: selector => selector === '.note-common-styles__textnote-body'
        ? { first: () => ({ waitFor: async () => {} }), count: async () => 1, innerText: async () => freeBody }
        : { evaluateAll: async () => [new Date(clock).toISOString()] } };
    const freeSubmit = { count: async () => 1, isVisible: async () => true, isEnabled: async () => true, click: async () => { freeClicks++; } };
    const freePage = { url: () => 'https://editor.note.com/notes/n456def/publish/',
      getByRole: role => role === 'heading' ? { count: async () => 1, isVisible: async () => true } : freeSubmit,
      locator: selector => selector === 'a[href]' ? { evaluateAll: async () => [freeUrl] } : { evaluate: async () => { throw new Error('no paid editor read'); } },
      context: () => ({ browser: () => ({ newContext: async () => ({ newPage: async () => freePublic, close: async () => { freeClosed++; } }) }) }) };
    await assert.rejects(publishConfiguredArticle(freePage, freePayload, { price: 200 }, () => {}), /price_unverified/);
    await assert.rejects(publishConfiguredArticle(freePage, { ...freePayload, price: 200 }, { price: 0 }, () => {}), /price_unverified/);
    assert.equal(freeClicks, 0);
    const freeReceipt = await publishConfiguredArticle(freePage, freePayload, { price: 0 }, () => {});
    assert.equal(freeReceipt.price, 0);
    assert.equal(freeReceipt.url, freeUrl);
    assert.equal(JSON.stringify(freeReceipt).includes('1-2-3'), false);
    paywallCount = 1;
    await assert.rejects(publishConfiguredArticle(freePage, freePayload, { price: 0 }, () => {}), /free_paywall_present/);
    paywallCount = 0; priceCount = 1;
    await assert.rejects(publishConfiguredArticle(freePage, freePayload, { price: 0 }, () => {}), /free_price_present/);
    priceCount = 0; freeBody = freeBody.replace('3 → 4 → 5', '3 → 4 → 6');
    await assert.rejects(publishConfiguredArticle(freePage, freePayload, { price: 0 }, () => {}), /free_body_mismatch/);
    assert.equal(freeClicks, 4);
    assert.equal(freeClosed, 4, 'every anonymous check closes its context');
  }
  assert.equal(fs.readFileSync(path.join(root, sourcePath), 'utf8'), bytes, 'source remains immutable');
  console.log('note publication source, claim and final-click tests passed');
}
main().finally(() => { Date.now = oldClock; fs.rmSync(root, { recursive: true, force: true }); })
  .catch(error => { console.error(error); process.exitCode = 1; });
