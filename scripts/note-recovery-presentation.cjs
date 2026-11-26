'use strict';

// Recovery chooses reviewed local code from immutable claim-time bytes. Remote
// JavaScript is read and hashed only; it is never evaluated, imported or run.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { seriesOfBundle, publicationKey } = require('./note-article-series');
const { LEGACY_READABLE } = require('./note-published-ticket-sections');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (value, reason) => { if (!value) throw Error(reason); };
const codeRoot = path.join(__dirname, '..');
const PATHS = Object.freeze({
  rendererSha256: 'scripts/note-readable-article.js',
  publicationSourceSha256: 'scripts/note-publication-source.js',
  generatorSha256: 'js/note-generator.js',
  categorySha256: 'scripts/note-category-article.js',
  modelSha256: 'scripts/note-korogashi-presentation.cjs',
  publishedSectionsSha256: 'scripts/note-published-ticket-sections.js',
  seriesSha256: 'scripts/note-article-series.js',
  pricingSha256: 'scripts/note-pricing.js',
  navigationSha256: 'scripts/note-marketing-content.js',
  navigationConfigSha256: 'config/note-marketing.json',
  freeExplanationSha256: 'scripts/note-free-explanation.cjs',
  plainSha256: 'scripts/note-plain-presentation.cjs',
  centerSha256: 'scripts/note-center-presentation.cjs',
  ticketLimitSha256: 'scripts/note-ticket-limit.cjs',
  scenarioSha256: 'scripts/note-scenario-presentation.cjs',
  readerPresentationSha256: 'scripts/note-reader-presentation.cjs',
  readerContractSha256: 'js/forecast-reader-contract.js',
  legacyV9RendererSha256: 'scripts/note-recovery-readable-v9.cjs',
  purchasePolicySha256: 'js/practical-selection.js',
  compactPresentationSha256: 'scripts/note-compact-presentation.cjs'
});
const COMMON = Object.freeze({
  generatorSha256: LEGACY_READABLE.generatorSha256,
  seriesSha256: '71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443',
  pricingSha256: '547d27c05376da818606369ea745cb5446e863ae11aac680ef1f1d1eea5d9f83',
  navigationConfigSha256: '4464274af39b8bb406b7e978d7175f0675399f7e76f8f7005c659fa0e7b740be'
});
// Frozen copies of files that changed when new articles became free
// (2026-10-28). Historical claims are rebuilt and checked against these exact
// bytes instead of today's files, which now describe free publication.
const FROZEN = Object.freeze({
  pricingSha256: 'scripts/note-recovery-pricing-v1.cjs',
  navigationSha256: 'scripts/note-recovery-marketing-content-v1.cjs',
  navigationConfigSha256: 'config/note-marketing.recovery-v1.json'
});
const CURRENT_VERSION = 'readable-v11';
const HISTORICAL = Object.freeze({
  // Preserve the exact dependency set of issued v10 claims.
  'readable-v10': Object.freeze({
    rendererSha256: '7ac39b3e00d7a4f070ee758e32c44bf488fd351df334b920fcb93d64c398f845',
    publicationSourceSha256: 'c02041e48bbe97404ac666aa71faa78085d0054a5c6ec15eb05df16ca85122b0',
    generatorSha256: '2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3',
    categorySha256: 'ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87',
    modelSha256: '992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6',
    publishedSectionsSha256: 'dde104b89b17d15ea227bca46032d241ba4bd9a194e3fb9ef8743bbda389869f',
    seriesSha256: '71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443',
    pricingSha256: 'c14d961cefbaf01638abf79e89cf4516bdf7d20e90ae71039f1c8ac76be64518',
    navigationSha256: 'eacfca9690f6aa999a25fba6f3adb7fdc29c49f1799bffc5377f230ae1106e2c',
    navigationConfigSha256: '71b0960e64ea111fe97e174c4dd090b69d23278aa1995eb0aaa25951e71101fe',
    freeExplanationSha256: '32d9ae3a503d277e68200c94b2dcbefd0fceac143aec8bd6606e39e91a2ef1bc',
    plainSha256: '1a7e9ec3e294b4ae9e53994889be1fddff7da4e46ab4e30ef5087e03c74d144f',
    centerSha256: 'eb96f388034b33718c7b6b2124fb151e5f62df083279a50fb3d8bbc26d2ed04a',
    ticketLimitSha256: '95adbbaacc8ef2be7b86eb8eb24d1f53ecea4b7119e8ae36d9025d00bef7ea3d',
    scenarioSha256: '932c313e9cdda154449c211a6b0afd5a204c175d8663780ea37b018683410f66',
    readerPresentationSha256: 'a194065785bfc10182eebaa7d7a082807916f2a58d8fc161fe4fd016479e433e',
    readerContractSha256: '6a8f15985c040be070677606aa369177dce7dd64703f9e1a506853dfe3d45b72',
    legacyV9RendererSha256: 'fc25ab24264f9ca0a72c7a0faacd7014d2b7d9991ef7e69639980b7f61c7a2a6',
    purchasePolicySha256: 'cae45247f4afe19e3b3a83cfec80dc6bf9f46151bf71600631713aeddd7f5be3'
  }),
  // Preserve immutable v9 claims after the owner-approved v10 default change.
  'readable-v9': Object.freeze({"rendererSha256":"fc25ab24264f9ca0a72c7a0faacd7014d2b7d9991ef7e69639980b7f61c7a2a6","publicationSourceSha256":"be6bd68379b0b60e9ae451cd2f858c957a37607aa144159858c8c2d1504dfc85","generatorSha256":"2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3","categorySha256":"ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87","modelSha256":"992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6","publishedSectionsSha256":"378c33934950c1da5a14b4d45b2b1074a81275b8d707ac6cb886e81cf5a31099","seriesSha256":"71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443","pricingSha256":"4c042df30092584afba4f2e98f3e01704c1c521e050c3c7d1936ff2f5bba79de","navigationSha256":"eacfca9690f6aa999a25fba6f3adb7fdc29c49f1799bffc5377f230ae1106e2c","navigationConfigSha256":"71b0960e64ea111fe97e174c4dd090b69d23278aa1995eb0aaa25951e71101fe","freeExplanationSha256":"32d9ae3a503d277e68200c94b2dcbefd0fceac143aec8bd6606e39e91a2ef1bc","plainSha256":"1a7e9ec3e294b4ae9e53994889be1fddff7da4e46ab4e30ef5087e03c74d144f","centerSha256":"eb96f388034b33718c7b6b2124fb151e5f62df083279a50fb3d8bbc26d2ed04a","ticketLimitSha256":"95adbbaacc8ef2be7b86eb8eb24d1f53ecea4b7119e8ae36d9025d00bef7ea3d","scenarioSha256":"932c313e9cdda154449c211a6b0afd5a204c175d8663780ea37b018683410f66"}),
  // Frozen 2026-11-16 when readable-v9 added the two independent-scenario sections. Renderer copy: note-recovery-readable-v8.cjs.
  'readable-v8': Object.freeze({"rendererSha256":"bd765b2e3339e61853218d7bc41e9ec2b43bd5deaec2abfa67e40bbbf1a74447","publicationSourceSha256":"82d2e7f3d92e23aaf0edd3c6788e1d2a4300f5f7c5bc6737b08fd5248aaabd57","generatorSha256":"2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3","categorySha256":"ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87","modelSha256":"992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6","publishedSectionsSha256":"75f7d0c7b0549a3e626a298df2aa642eaa0cee266a92822ffafbe3a7a0d5c1b4","seriesSha256":"71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443","pricingSha256":"f83e1c0eefe47ddf5f5540ea84e13d14c3977b527a9ec98415ca8f93a5957936","navigationSha256":"eacfca9690f6aa999a25fba6f3adb7fdc29c49f1799bffc5377f230ae1106e2c","navigationConfigSha256":"71b0960e64ea111fe97e174c4dd090b69d23278aa1995eb0aaa25951e71101fe","freeExplanationSha256":"32d9ae3a503d277e68200c94b2dcbefd0fceac143aec8bd6606e39e91a2ef1bc","plainSha256":"1a7e9ec3e294b4ae9e53994889be1fddff7da4e46ab4e30ef5087e03c74d144f","centerSha256":"eb96f388034b33718c7b6b2124fb151e5f62df083279a50fb3d8bbc26d2ed04a","ticketLimitSha256":"95adbbaacc8ef2be7b86eb8eb24d1f53ecea4b7119e8ae36d9025d00bef7ea3d"}),
  // Frozen 2026-11-16 when readable-v8 widened the publication gate to 1-10 tickets. Renderer copy: note-recovery-readable-v7.cjs.
  'readable-v7': Object.freeze({"rendererSha256":"63fd455cc349ec32fd2b47ffe6b6208209dc869fcce6a0f9c2465f83c31dbc5f","publicationSourceSha256":"8ca6d8c0a314e69d8893958b4e14ee7e4536859219d896a2cc439b0d713276af","generatorSha256":"2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3","categorySha256":"ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87","modelSha256":"992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6","publishedSectionsSha256":"466a113fa82dfbbc2fd31227e65c6111cb78936592a6240db37c4ef949cc3213","seriesSha256":"71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443","pricingSha256":"4bc9caf2bfbae904f7f3765abbf98c2212a9e1bf9e2b6e3cde109806ddb53243","navigationSha256":"ff8bfe63255042919160491dafd3ed591e23d717568efe21408830cd81423c4f","navigationConfigSha256":"71b0960e64ea111fe97e174c4dd090b69d23278aa1995eb0aaa25951e71101fe","freeExplanationSha256":"32d9ae3a503d277e68200c94b2dcbefd0fceac143aec8bd6606e39e91a2ef1bc","plainSha256":"1a7e9ec3e294b4ae9e53994889be1fddff7da4e46ab4e30ef5087e03c74d144f"}),
  // Frozen 2026-11-01 when readable-v7 reworded two free lines. Renderer copy: note-recovery-readable-v6.cjs.
  'readable-v6': Object.freeze({"rendererSha256":"444ee57feb9410336a235ac03edf55865512f359076871f5ba0b2ff473084c11","publicationSourceSha256":"9a445164da6fcefbcbb2b80256290ab02983d4cfa20cb6d727173e3b3eaa5f4a","generatorSha256":"2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3","categorySha256":"ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87","modelSha256":"992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6","publishedSectionsSha256":"a78b48e95b4394b3f7fdc5f7a6a2ea01464aaf48609ae6ac703b6a3d783b0ce6","seriesSha256":"71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443","pricingSha256":"fff91db520c33f17e6886f2cbfb04a1905640200deef02886f25ec71ff9e53d6","navigationSha256":"ff8bfe63255042919160491dafd3ed591e23d717568efe21408830cd81423c4f","navigationConfigSha256":"71b0960e64ea111fe97e174c4dd090b69d23278aa1995eb0aaa25951e71101fe","freeExplanationSha256":"32d9ae3a503d277e68200c94b2dcbefd0fceac143aec8bd6606e39e91a2ef1bc"}),
  // Frozen 2026-10-28 when readable-v6 made new articles free. Renderer copy: note-recovery-readable-v5.cjs.
  'readable-v5': Object.freeze({"rendererSha256":"286cf7bafa10d6f923ff1d860a8bf3b9a3f0612a84b52afb0c7e7256a7b93781","publicationSourceSha256":"4cad42fd7857ab2ed16cdd3e76cfabb1bfccf4edda018007d54eeec44881dcde","generatorSha256":"2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3","categorySha256":"ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87","modelSha256":"992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6","publishedSectionsSha256":"0ac9a4853866878b3150a16a5569f0a572d7a3228f973c6aec7f563c5469a7b8","seriesSha256":"71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443","pricingSha256":"547d27c05376da818606369ea745cb5446e863ae11aac680ef1f1d1eea5d9f83","navigationSha256":"014e4cd1778d44c3d5a7aaf8a2a907f6db1a457618ed9354c2ceb7cf37b359d1","navigationConfigSha256":"4464274af39b8bb406b7e978d7175f0675399f7e76f8f7005c659fa0e7b740be","freeExplanationSha256":"32d9ae3a503d277e68200c94b2dcbefd0fceac143aec8bd6606e39e91a2ef1bc"}),
  // Frozen 2026-10-25 when readable-v5 added the free notice. Renderer copy: note-recovery-readable-v4.cjs.
  'readable-v4': Object.freeze({"rendererSha256":"55772c7ec6ff67493b0d4e1c0df1869bae362a01e49e5bef7420984b9637743a","publicationSourceSha256":"640835e751306a3dacd552be9f322cb9d134901cffad0f11f3a8fdd5cd09104a","generatorSha256":"2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3","categorySha256":"ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87","modelSha256":"992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6","publishedSectionsSha256":"a82599b2f62c81117993e058b70c447265c6cca2c0530b2213bedbf1997ea907","seriesSha256":"71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443","pricingSha256":"547d27c05376da818606369ea745cb5446e863ae11aac680ef1f1d1eea5d9f83","navigationSha256":"014e4cd1778d44c3d5a7aaf8a2a907f6db1a457618ed9354c2ceb7cf37b359d1","navigationConfigSha256":"4464274af39b8bb406b7e978d7175f0675399f7e76f8f7005c659fa0e7b740be","freeExplanationSha256":"32d9ae3a503d277e68200c94b2dcbefd0fceac143aec8bd6606e39e91a2ef1bc"}),
  'readable-v3': Object.freeze({"rendererSha256":"6252711c7f94c57829c86628cb22b5e4aab68a5ee35dad2eba619eb6f9eb1b4c","publicationSourceSha256":"6a2d118df6e393314f3c4f98dca738ff75bc137d94437b42b1b749e35314e929","generatorSha256":"2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3","categorySha256":"ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87","modelSha256":"992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6","publishedSectionsSha256":"7290edb1c23394e76649c913738a24c1c37e439cf95be7ec99150c7aeace88dd","seriesSha256":"71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443","pricingSha256":"547d27c05376da818606369ea745cb5446e863ae11aac680ef1f1d1eea5d9f83","navigationSha256":"014e4cd1778d44c3d5a7aaf8a2a907f6db1a457618ed9354c2ceb7cf37b359d1","navigationConfigSha256":"4464274af39b8bb406b7e978d7175f0675399f7e76f8f7005c659fa0e7b740be"}),
  'readable-v1': Object.freeze({ ...COMMON,
    rendererSha256: LEGACY_READABLE.rendererSha256,
    publicationSourceSha256: LEGACY_READABLE.publicationSourceSha256,
    navigationSha256: '4458cecbb55422ff117d414a5e6abf92804e83fb5b14c62b73ded6a97b5582fa'
  }),
  'readable-v2': Object.freeze({ ...COMMON,
    rendererSha256: 'eac89651b731c090b962c2ca3b56c9ec3e6d77fd17ab83b631f56fa40e2d4a15',
    publicationSourceSha256: '3e866410106dfc19e782c88074a4debb153b0ca1f7ebb63926c8cba761b9cccb',
    categorySha256: 'ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87',
    publishedSectionsSha256: 'd3b157508c88184627e6b06bb74cdabe8f8d8e3b46f87132f094f4b61974ac53',
    navigationSha256: '014e4cd1778d44c3d5a7aaf8a2a907f6db1a457618ed9354c2ceb7cf37b359d1'
  })
});
// Reviewed pre-v10 compatible v9 code set; never accept a hybrid dependency set.
const COMPATIBLE_V9 = Object.freeze({"rendererSha256":"fc25ab24264f9ca0a72c7a0faacd7014d2b7d9991ef7e69639980b7f61c7a2a6","publicationSourceSha256":"be6bd68379b0b60e9ae451cd2f858c957a37607aa144159858c8c2d1504dfc85","generatorSha256":"2f4b9769f34e29287e8b23bae208a694c39eca66700850397a64879619d48be3","categorySha256":"ee5b85c309ba1cb896c5b9efea46dc8a4a3bbdeaf781995faa6ec596a16c5f87","modelSha256":"992a8f844f90c3a22cb20cbcc6de4bb87d0d990d35e888495775973a146666d6","publishedSectionsSha256":"dde104b89b17d15ea227bca46032d241ba4bd9a194e3fb9ef8743bbda389869f","seriesSha256":"71c1b74fdb3008c69e1ece95620d5063fab824aab0f5522edce1b2a602b7a443","pricingSha256":"c14d961cefbaf01638abf79e89cf4516bdf7d20e90ae71039f1c8ac76be64518","navigationSha256":"eacfca9690f6aa999a25fba6f3adb7fdc29c49f1799bffc5377f230ae1106e2c","navigationConfigSha256":"71b0960e64ea111fe97e174c4dd090b69d23278aa1995eb0aaa25951e71101fe","freeExplanationSha256":"32d9ae3a503d277e68200c94b2dcbefd0fceac143aec8bd6606e39e91a2ef1bc","plainSha256":"1a7e9ec3e294b4ae9e53994889be1fddff7da4e46ab4e30ef5087e03c74d144f","centerSha256":"eb96f388034b33718c7b6b2124fb151e5f62df083279a50fb3d8bbc26d2ed04a","ticketLimitSha256":"95adbbaacc8ef2be7b86eb8eb24d1f53ecea4b7119e8ae36d9025d00bef7ea3d","scenarioSha256":"932c313e9cdda154449c211a6b0afd5a204c175d8663780ea37b018683410f66"});
function frozenFingerprints() {
  // Frozen copies are immutable code-side files, never the working data root.
  return Object.fromEntries(Object.entries(FROZEN).map(([key, file]) => [key, hash(fs.readFileSync(path.join(codeRoot, file)))]));
}
const verifiedEvidence = new WeakMap();
function localFingerprints(rootDir = codeRoot) {
  return Object.fromEntries(Object.entries(PATHS).map(([key, file]) => [key,
    hash(fs.readFileSync(path.join(key === 'navigationConfigSha256' ? rootDir : codeRoot, file)))]));
}
function recoveryIdentity(sourcePath, rootDir = process.cwd()) {
  const match = /^data\/note-drafts\/(\d{8})\/\1-(\d{2})-(\d{1,2})-([a-f0-9]{64})\.json$/.exec(String(sourcePath));
  check(match, 'publication_source_path_invalid');
  const bytes = fs.readFileSync(path.join(rootDir, sourcePath));
  check(hash(bytes) === match[4], 'publication_source_hash_mismatch');
  let bundle;
  try { bundle = JSON.parse(bytes); } catch { throw Error('publication_source_json_invalid'); }
  const raceKey = `${match[1]}-${match[2]}-${match[3]}`, articleSeries = seriesOfBundle(bundle);
  check(bundle.record?.raceKey === raceKey, 'publication_source_identity_mismatch');
  const sourceTime = Date.parse(bundle.record.selectedAt || bundle.monitor?.confirmedAt || bundle.capturedAt);
  check(Number.isFinite(sourceTime) && sourceTime < Date.parse(bundle.record.deadlineAt), 'publication_recovery_source_time_invalid');
  return { sourcePath, sourceSha256: match[4], raceKey, articleSeries,
    publicationKey: publicationKey(raceKey, articleSeries), sourceTime };
}
async function githubBytes(file, revision, base, options, request) {
  const response = await request(`${base}/contents/${file}?ref=${revision}`, options);
  check(response.status === 200, `publication_recovery_file_unavailable_${response.status}`);
  let data = await response.json();
  check(data.type === 'file' && data.path === file && /^[a-f0-9]{40}$/.test(data.sha || ''), 'publication_recovery_file_identity_invalid');
  const blobSha = data.sha;
  // Contents returns encoding:none for large immutable originals. The observed
  // Git blob SHA is the only allowed fallback; never download a guessed URL.
  if (data.encoding === 'none') {
    const blob = await request(`${base}/git/blobs/${blobSha}`, options);
    check(blob.status === 200, `publication_recovery_blob_unavailable_${blob.status}`);
    data = await blob.json();
    check(data.sha === blobSha, 'publication_recovery_blob_identity_invalid');
  }
  check(data.encoding === 'base64' && typeof data.content === 'string' &&
    /^[A-Za-z0-9+/\r\n]*={0,2}[\r\n]*$/.test(data.content), 'publication_recovery_file_encoding_invalid');
  const bytes = Buffer.from(data.content, 'base64');
  const gitSha = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
  check(gitSha === blobSha, 'publication_recovery_blob_hash_mismatch');
  return bytes;
}
async function verifyRecoveryPresentation(identity, claimSha, { base, options, request, rootDir = process.cwd() }) {
  check(/^[a-f0-9]{40}$/.test(claimSha || ''), 'publication_recovery_claim_commit_invalid');
  const commitResponse = await request(`${base}/git/commits/${claimSha}`, options);
  check(commitResponse.status === 200, `publication_recovery_commit_unavailable_${commitResponse.status}`);
  const commit = await commitResponse.json();
  check(commit.sha === claimSha && /^[a-f0-9]{40}$/.test(commit.tree?.sha || ''), 'publication_recovery_claim_commit_invalid');
  const original = await githubBytes(identity.sourcePath, claimSha, base, options, request);
  check(hash(original) === identity.sourceSha256, 'publication_recovery_claim_source_mismatch');
  // Read the renderer first to bound dependency lookup and reject unknown code.
  const rendererSha256 = hash(await githubBytes(PATHS.rendererSha256, claimSha, base, options, request));
  const current = localFingerprints(rootDir);
  // A compatible result-reader update may change a dependency while leaving
  // the default renderer bytes/version unchanged. Match the entire reviewed
  // dependency set; a renderer hash or a version name alone is insufficient.
  const candidates = [...Object.entries(HISTORICAL), ['readable-v9', COMPATIBLE_V9]].filter(([, f])=>f.rendererSha256===rendererSha256)
    .map(([version, expected])=>({version, expected, historical:true}));
  if(rendererSha256===current.rendererSha256)candidates.push({version:CURRENT_VERSION,expected:current,historical:false});
  check(candidates.length, 'publication_recovery_renderer_unreviewed');
  const remote={rendererSha256};let chosen=null;
  for(const candidate of candidates){
    let matches=true;
    for(const [key,value] of Object.entries(candidate.expected)){
      if(!(key in remote))remote[key]=hash(await githubBytes(PATHS[key],claimSha,base,options,request));
      if(remote[key]!==value){matches=false;break;}
    }
    if(matches){chosen=candidate;break;}
  }
  check(chosen, 'publication_recovery_dependency_unreviewed');
  const {version:presentationVersion,expected,historical}=chosen;
  const fingerprints=Object.fromEntries(Object.keys(expected).map(key=>[key,remote[key]]));
  // Recovery uses the same navigation, pricing, series and generator semantics.
  // Historical v1/v2 modules are frozen locally; current foundational files must
  // still match their reviewed snapshots before historical code is selected.
  if (historical) {
    // Pricing, navigation and its config are read from the frozen copies that
    // historical rebuilding actually uses; the rest must still be unchanged.
    const frozen = frozenFingerprints();
    for (const key of Object.keys(COMMON)) check((frozen[key] || current[key]) === COMMON[key], 'publication_recovery_local_dependency_changed');
    check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v1.cjs'))) === LEGACY_READABLE.rendererSha256,
      'publication_recovery_local_renderer_changed');
    check(frozen.navigationSha256 === HISTORICAL['readable-v2'].navigationSha256, 'publication_recovery_local_dependency_changed');
    if (presentationVersion === 'readable-v10') {
      // The explicit v10 route uses these unchanged render and source dependencies.
      const versioned = ['rendererSha256', 'publicationSourceSha256', 'publishedSectionsSha256', 'pricingSha256'];
      for (const key of Object.keys(expected).filter(key => !versioned.includes(key))) {
        check(current[key] === expected[key], 'publication_recovery_local_dependency_changed');
      }
    }
    if (presentationVersion === 'readable-v9') {
      for (const key of ['categorySha256', 'modelSha256', 'freeExplanationSha256', 'plainSha256', 'centerSha256', 'ticketLimitSha256', 'scenarioSha256']) check(current[key] === expected[key], 'publication_recovery_local_dependency_changed');
      check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v9.cjs'))) === expected.rendererSha256, 'publication_recovery_local_renderer_changed');
    }
    if (presentationVersion === 'readable-v8') {
      for (const key of ['categorySha256', 'modelSha256', 'freeExplanationSha256', 'plainSha256', 'centerSha256', 'ticketLimitSha256']) check(current[key] === expected[key], 'publication_recovery_local_dependency_changed');
      check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v8.cjs'))) === expected.rendererSha256, 'publication_recovery_local_renderer_changed');
    }
    if (presentationVersion === 'readable-v7') {
      for (const key of ['categorySha256', 'modelSha256', 'freeExplanationSha256', 'plainSha256']) check(current[key] === expected[key], 'publication_recovery_local_dependency_changed');
      check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v7.cjs'))) === expected.rendererSha256, 'publication_recovery_local_renderer_changed');
    }
    if (presentationVersion === 'readable-v6') {
      for (const key of ['categorySha256', 'modelSha256', 'freeExplanationSha256']) check(current[key] === expected[key], 'publication_recovery_local_dependency_changed');
      check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v6.cjs'))) === expected.rendererSha256, 'publication_recovery_local_renderer_changed');
    }
    if (presentationVersion === 'readable-v5') {
      for (const key of ['categorySha256', 'modelSha256', 'freeExplanationSha256']) check(current[key] === expected[key], 'publication_recovery_local_dependency_changed');
      check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v5.cjs'))) === expected.rendererSha256, 'publication_recovery_local_renderer_changed');
    }
    if (presentationVersion === 'readable-v4') {
      for (const key of ['categorySha256', 'modelSha256', 'freeExplanationSha256']) check(current[key] === expected[key], 'publication_recovery_local_dependency_changed');
      check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v4.cjs'))) === expected.rendererSha256, 'publication_recovery_local_renderer_changed');
    }
    if (presentationVersion === 'readable-v3') {
      for (const key of ['categorySha256', 'modelSha256']) check(current[key] === expected[key], 'publication_recovery_local_dependency_changed');
      check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v3.cjs'))) === expected.rendererSha256, 'publication_recovery_local_renderer_changed');
    }
    if (presentationVersion === 'readable-v2') {
      check(current.categorySha256 === expected.categorySha256, 'publication_recovery_local_dependency_changed');
      check(hash(fs.readFileSync(path.join(__dirname, 'note-recovery-readable-v2.cjs'))) === expected.rendererSha256,
        'publication_recovery_local_renderer_changed');
    }
  }
  const evidence = Object.freeze({ version: 'note-recovery-presentation-v1', ...identity,
    claimCommitSha: claimSha, presentationVersion, codeSha256: hash(JSON.stringify(fingerprints)) });
  verifiedEvidence.set(evidence, JSON.stringify(evidence));
  return evidence;
}
function requireRecoveryEvidence(evidence, identity) {
  check(evidence && typeof evidence === 'object' && verifiedEvidence.has(evidence) &&
    verifiedEvidence.get(evidence) === JSON.stringify(evidence) && Object.isFrozen(evidence), 'publication_recovery_evidence_unverified');
  for (const key of ['sourcePath', 'sourceSha256', 'raceKey', 'articleSeries', 'publicationKey', 'sourceTime']) {
    check(evidence[key] === identity[key], 'publication_recovery_evidence_mismatch');
  }
  return evidence.presentationVersion;
}
module.exports = { PATHS, FROZEN, CURRENT_VERSION, HISTORICAL, COMPATIBLE_V9, recoveryIdentity, verifyRecoveryPresentation, requireRecoveryEvidence };
