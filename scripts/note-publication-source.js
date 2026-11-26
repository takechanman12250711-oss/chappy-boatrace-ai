'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { compactArticle } = require('../js/note-generator');
const { auditNotePublication } = require('./note-publication-audit');
const { VERSION: MONITOR_VERSION, independentArticle } = require('./note-independent-monitor-source');
const { seriesOfBundle, publicationKey, seriesTitle } = require('./note-article-series');
const { priceForPresentation } = require('./note-pricing');
const { sectionProof } = require('./note-published-ticket-sections');
const { MAX_PUBLICATION_TICKETS } = require('./note-ticket-limit.cjs');

function requirePublicationTicketCount(article) {
  const tickets = article?.practicalTickets;
  if (!Array.isArray(tickets) || tickets.length < 1) throw new Error('publication_ticket_count_invalid');
  if (tickets.length > MAX_PUBLICATION_TICKETS) throw new Error('publication_ticket_count_exceeds_limit');
  return tickets.length;
}

const PRESENTATION_VERSIONS = Object.freeze(['readable-v1', 'readable-v2', 'readable-v3', 'readable-v4', 'readable-v5', 'readable-v6', 'readable-v7', 'readable-v8', 'readable-v9', 'readable-v10', 'readable-v11']);
// Claims made before the 2026-10-28 free change are rebuilt with the navigation
// module and config frozen at that time, so their bytes match what was claimed.
function navigationFor(presentationVersion, rootDir) {
  if (['readable-v6', 'readable-v7', 'readable-v8', 'readable-v9', 'readable-v10', 'readable-v11'].includes(presentationVersion)) {
    const { navigation, loadConfig } = require('./note-marketing-content');
    return article => navigation(article, loadConfig(rootDir));
  }
  const frozen = require('./note-recovery-marketing-content-v1.cjs');
  // Immutable frozen copy: read beside the code, never from the working data root.
  const file = path.join(__dirname, '..', 'config/note-marketing.recovery-v1.json');
  const config = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  if (config && (config.version !== 'note-marketing-config-v1' || config.account !== frozen.ACCOUNT)) throw Error('marketing_config_invalid');
  return article => frozen.navigation(article, config);
}

function sourceArticle(sourcePath, rootDir = process.cwd(), now = Date.now(), { presentationVersion = 'readable-v11' } = {}) {
  if (!PRESENTATION_VERSIONS.includes(presentationVersion)) throw Error('published_presentation_version_unsupported');
  const match = /^data\/note-drafts\/(\d{8})\/\1-(\d{2})-(\d{1,2})-([a-f0-9]{64})\.json$/.exec(String(sourcePath));
  if (!match) throw new Error('publication_source_path_invalid');
  const bytes = fs.readFileSync(path.join(rootDir, sourcePath), 'utf8');
  if (createHash('sha256').update(bytes).digest('hex') !== match[4]) throw new Error('publication_source_hash_mismatch');
  const bundle = JSON.parse(bytes);
  const raceKey = `${match[1]}-${match[2]}-${match[3]}`;
  const independent = bundle.version === MONITOR_VERSION;
  if ((!independent && bundle.version !== 'note-draft-bundle-v1') || bundle.record?.raceKey !== raceKey) {
    throw new Error('publication_source_identity_mismatch');
  }
  require('./note-exhibition').requireExhibition(bundle.record);
  // A monitoring original is already the final article. It must never pass
  // through the normal AI article generator or its presentation compactor.
  const baseArticle = independent ? independentArticle(bundle) : compactArticle(bundle.article, bundle.record.prediction);
  const navigation = navigationFor(presentationVersion, rootDir);
  const articleSeries = seriesOfBundle(bundle);
  if (independent && (Date.parse(bundle.capturedAt) > now || Date.parse(bundle.record.selectedAt) > now)) {
    throw new Error('independent_monitor_future_confirmation');
  }
  const article = seriesTitle(independent ? baseArticle : navigation(baseArticle), articleSeries);
  const audit = auditNotePublication({ ...bundle, article, now: new Date(now).toISOString() });
  if (!audit.contentReady) {
    const error = new Error('publication_content_audit_blocked');
    error.issueCodes = [...new Set(audit.issues.map(issue => issue.code))];
    throw error;
  }
  // Keep the publication gate (1-10 since 2026-11-16, 1-7 before) and its
  // diagnostic before a model-subset renderer can reject an oversized source.
  requirePublicationTicketCount(article);
  // Audit the immutable original first, then verify the approved public copy.
  // Explicit versions are used only by the proof-gated historical recovery
  // path. New publication gates always reconstruct the current default. Historical
  // v1 needs its original free introduction as well as the frozen paid body.
  const renderer = presentationVersion === 'readable-v1' ? require('./note-recovery-readable-v1.cjs')
    : presentationVersion === 'readable-v2' ? require('./note-recovery-readable-v2.cjs')
    : presentationVersion === 'readable-v3' ? require('./note-recovery-readable-v3.cjs')
    : presentationVersion === 'readable-v4' ? require('./note-recovery-readable-v4.cjs')
    : presentationVersion === 'readable-v5' ? require('./note-recovery-readable-v5.cjs')
    : presentationVersion === 'readable-v6' ? require('./note-recovery-readable-v6.cjs')
    : presentationVersion === 'readable-v7' ? require('./note-recovery-readable-v7.cjs')
    : presentationVersion === 'readable-v8' ? require('./note-recovery-readable-v8.cjs')
    : presentationVersion === 'readable-v9' ? require('./note-recovery-readable-v9.cjs') : require('./note-readable-article');
  const readable = renderer.readableArticle(article, bundle, { presentationVersion });
  if (readable.presentationVersion === 'readable-v2') {
    // A new receipt must be reproducible from the immutable original itself,
    // rather than only from today's compactArticle preprocessing. Unknown old
    // source formats cannot receive a v2 proof that result readers cannot verify.
    const categories = require('./note-category-article');
    const sourcePaidText = categories.paidTextFromSections(categories.sourceSections(bundle, articleSeries));
    if (readable.paidText !== sourcePaidText) throw new Error('publication_category_source_mismatch');
  }
  if (['readable-v3', 'readable-v4', 'readable-v5', 'readable-v6', 'readable-v7', 'readable-v8', 'readable-v9', 'readable-v10', 'readable-v11'].includes(readable.presentationVersion)) {
    // Bind the compact-derived publication to the exact immutable original,
    // including the unchanged practical subset. v10 counts it once in main;
    // historical versions retain their separately proven appendix.
    const sourcePaidText = readable.presentationVersion === 'readable-v11'
      ? require('./note-compact-presentation.cjs').paidTextFromSource(bundle, articleSeries)
      : readable.presentationVersion === 'readable-v10'
      ? require('./note-reader-presentation.cjs').paidTextFromSource(bundle, articleSeries)
      : readable.presentationVersion === 'readable-v9'
      ? require('./note-scenario-presentation.cjs').paidTextFromSource(bundle, articleSeries)
      : readable.presentationVersion === 'readable-v8'
      ? require('./note-center-presentation.cjs').paidTextFromSource(bundle, articleSeries)
      : readable.presentationVersion === 'readable-v7'
      ? require('./note-plain-presentation.cjs').paidTextFromSource(bundle, articleSeries)
      : require('./note-korogashi-presentation.cjs').paidTextFromSource(bundle, articleSeries);
    if (readable.paidText !== sourcePaidText) throw new Error('publication_model_source_mismatch');
  }
  return { bundle, article: readable, articleSeries, sha256: match[4] };
}

function publicationPayload(sourcePath, rootDir = process.cwd(), now = Date.now(), options) {
  const { bundle, article, articleSeries, sha256 } = sourceArticle(sourcePath, rootDir, now, options);
  const practicalTicketCount = requirePublicationTicketCount(article);
  const paidText = article.paidText.trim();
  const presentationVersion = article.presentationVersion;
  if (typeof presentationVersion !== 'string' || !presentationVersion) {
    throw new Error('publication_presentation_version_missing');
  }
  // Bind the actual audited public copy, not an internal candidate pool. Keep
  // this handoff field primitive so source revalidation checks exact bytes.
  const publishedDisplayProofJson = JSON.stringify(sectionProof(paidText, presentationVersion, { sourceSha256: sha256 }));
  return {
    version: 'note-publication-handoff-v1', sourcePath, sourceSha256: sha256,
    raceKey: bundle.record.raceKey,
    articleSeries, publicationKey: publicationKey(bundle.record.raceKey, articleSeries),
    raceDate: `${bundle.record.date.slice(0, 4)}-${bundle.record.date.slice(4, 6)}-${bundle.record.date.slice(6, 8)}`,
    title: article.title, freeText: article.freeText.trim(), paidText,
    ...(presentationVersion === 'readable-v11' ? { closingText: article.closingText } : {}),
    presentationVersion, publishedDisplayProofJson,
    body: article.fullText, price: priceForPresentation(presentationVersion), deadlineAt: bundle.record.deadlineAt,
    practicalTicketCount,
    canPublish: true, blockReason: null
  };
}

function parsePublishedDisplayProof(payload) {
  // New receipts must carry their own verified display proof. An absent proof
  // is never filled in from today's renderer for an older publication.
  if (typeof payload?.publishedDisplayProofJson !== 'string' || !payload.publishedDisplayProofJson ||
      typeof payload.presentationVersion !== 'string' || !payload.presentationVersion) {
    throw new Error('publication_display_proof_missing');
  }
  let proof;
  try { proof = JSON.parse(payload.publishedDisplayProofJson); }
  catch { throw new Error('publication_display_proof_invalid'); }
  const expected = sectionProof(payload.paidText, payload.presentationVersion, { sourceSha256: payload.sourceSha256 });
  // Comparing the canonical serialization also rejects extra data, including
  // accidentally attached paid bodies or ticket arrays in public receipts.
  if (payload.publishedDisplayProofJson !== JSON.stringify(expected)) {
    throw new Error('publication_display_proof_mismatch');
  }
  return proof;
}

function verifyPublicationSource(payload, rootDir = process.cwd(), now = Date.now(), options) {
  const expected = publicationPayload(payload?.sourcePath, rootDir, now, options);
  for (const key of Object.keys(expected)) {
    if (payload[key] !== expected[key]) throw new Error(`publication_handoff_mismatch_${key}`);
  }
  return expected;
}

module.exports = { PRESENTATION_VERSIONS, MAX_PUBLICATION_TICKETS, requirePublicationTicketCount, sourceArticle, publicationPayload, parsePublishedDisplayProof, verifyPublicationSource };
