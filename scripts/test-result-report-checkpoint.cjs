'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');
const { pack, apply, publish, validate, allowed, sha256 } = require('./result-report-checkpoint.cjs');
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'result-checkpoint-test-'));
const report = 'data/stats/example-report.json';
const priority = 'data/stats/practical-priority-shadow-report.json';
const referenceTag = 'data/analysis/reference-tag-effectiveness.json';
function write(cwd, file, value) {
  fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  fs.writeFileSync(path.join(cwd, file), JSON.stringify(value) + '\n');
}
function commit(cwd, message) { git(cwd, ['add', '.']); git(cwd, ['commit', '-m', message]); return git(cwd, ['rev-parse', 'HEAD']); }
function fixture(name) {
  const work = path.join(root, name), remote = path.join(root, name + '.git');
  fs.mkdirSync(work); git(work, ['init', '-b', 'main']);
  git(work, ['config', 'user.name', 'test']); git(work, ['config', 'user.email', 'test@example.invalid']);
  write(work, report, { old: true }); write(work, priority, { old: true }); write(work, referenceTag, { old: true });
  write(work, 'data/predictions/20261005.json', { original: true });
  write(work, 'scripts/builder.js', { code: 1 });
  const baseSha = commit(work, 'base');
  git(root, ['clone', '--bare', work, remote]); git(work, ['remote', 'add', 'origin', 'file://' + remote]);
  write(work, report, { built: true }); write(work, priority, { built: true }); write(work, referenceTag, { built: true });
  const output = path.join(root, name + '.json');
  pack({ root: work, stage: 'diagnostics', output });
  const bundle = JSON.parse(fs.readFileSync(output));
  git(work, ['reset', '--hard', baseSha]);
  return { work, remote, baseSha, bundle, stage: 'diagnostics' };
}
const auditStages = [
  'local-water-strong-condition-cohort',
  'local-water-outer-head-candidate-ranking-audit',
  'outer-head-drop-stage-audit',
  'local-water-outer-head-stage-audit',
  'local-water-main-head-selection-audit',
  'local-water-result-breakdown',
  'local-water-outer-head-bottleneck-audit',
  'local-water-outside-head-miss-structure',
];
function auditFixture(name, stage = auditStages[0], { unchanged = false, noReceipt = false } = {}) {
  const f = fixture(name);
  const auditReport = `data/stats/${stage}.json`;
  const receiptFile = `data/stats/audit-checkpoints/${stage}.json`;
  write(f.work, auditReport, { generation: 'old' });
  if (!noReceipt) write(f.work, receiptFile, { generation: 'previous' });
  const baseSha = commit(f.work, 'audit source');
  git(f.work, ['push', 'origin', 'main']);
  if (!unchanged) write(f.work, auditReport, { generation: 'built' });
  const output = path.join(root, name + '-audit.json');
  pack({ root: f.work, stage, output });
  const bundle = JSON.parse(fs.readFileSync(output));
  git(f.work, ['reset', '--hard', baseSha]);
  return { ...f, stage, baseSha, bundle, auditReport, receiptFile, output };
}
// This exception is valid only while the standalone PR CLI is not a builder
// dependency. Inspect tracked content even when a sparse checkout omits it.
function handoffReferences(directory) {
  const paths = execFileSync('git', ['ls-files', '-z', '--', 'scripts', 'js', 'api', 'config',
    '.github/workflows/collect-results.yml'], { cwd: directory, encoding: 'utf8' }).split('\0').filter(Boolean);
  for (const required of ['scripts/build-prediction-calibration.js', 'js/prediction.js',
    'api/result.js', 'config/chappy-charter.json', '.github/workflows/collect-results.yml'])
    assert.ok(paths.includes(required), `Cannot verify builder independence without tracked ${required}`);
  return paths.filter(file => {
    if (['scripts/ai-staff-handoff.cjs', 'scripts/test-result-report-checkpoint.cjs'].includes(file)) return false;
    const absolute = path.join(directory, file);
    let content = fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') :
      execFileSync('git', ['show', `:${file}`], { cwd: directory, encoding: 'utf8' });
    if (file === 'scripts/result-report-checkpoint.cjs')
      content = content.replace(/^const INDEPENDENT_HANDOFF = 'scripts\/ai-staff-handoff\.cjs';$/m, '');
    return content.includes('ai-staff-handoff');
  });
}
try {
  assert.deepEqual(handoffReferences(path.resolve(__dirname, '..')), [],
    'A builder now references the PR handoff CLI; remove its code-change exception before publishing');
  const independent = fixture('handoff-dependency-contract');
  for (const file of ['scripts/build-prediction-calibration.js', 'js/prediction.js',
    'api/result.js', 'config/chappy-charter.json', '.github/workflows/collect-results.yml'])
    write(independent.work, file, { independent: true });
  const declaration = "const INDEPENDENT_HANDOFF = 'scripts/ai-staff-handoff.cjs';\n";
  fs.writeFileSync(path.join(independent.work, 'scripts/result-report-checkpoint.cjs'), declaration);
  commit(independent.work, 'tracked independent builder inputs');
  fs.rmSync(path.join(independent.work, 'js/prediction.js'));
  assert.deepEqual(handoffReferences(independent.work), [], 'sparse omissions are read from the Git index');
  fs.writeFileSync(path.join(independent.work, 'scripts/builder.js'), "require('./ai-staff-handoff.cjs');\n");
  assert.deepEqual(handoffReferences(independent.work), ['scripts/builder.js'], 'a new builder dependency fails the contract');
  git(independent.work, ['restore', '--', 'scripts/builder.js']);
  fs.writeFileSync(path.join(independent.work, 'scripts/result-report-checkpoint.cjs'), declaration +
    "require('./ai-staff-handoff.cjs');\n");
  assert.deepEqual(handoffReferences(independent.work), ['scripts/result-report-checkpoint.cjs'],
    'only the exact exception declaration is exempt, not the checkpoint implementation');

  for (const stage of ['diagnostics', 'calibration']) {
    for (const operation of ['add', 'change']) {
      const handoff = fixture(`handoff-${stage}-${operation}`);
      const helper = path.join(handoff.work, 'scripts/ai-staff-handoff.cjs');
      if (operation === 'change') {
        fs.writeFileSync(helper, 'module.exports = { version: 1 };\n');
        handoff.baseSha = commit(handoff.work, 'existing standalone PR CLI');
      }
      write(handoff.work, report, { built: true });
      const output = path.join(root, `handoff-${stage}-${operation}.json`);
      pack({ root: handoff.work, stage, output });
      const bundle = JSON.parse(fs.readFileSync(output));
      git(handoff.work, ['reset', '--hard', handoff.baseSha]);
      fs.writeFileSync(helper, 'module.exports = { version: 2 };\n');
      commit(handoff.work, 'unrelated PR CLI change');
      const receipt = apply({ root: handoff.work, stage, baseSha: handoff.baseSha, bundle });
      assert.deepEqual(receipt.files.map(file => file.path), [report]);
      assert.equal(JSON.parse(fs.readFileSync(path.join(handoff.work, report))).built, true);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(handoff.work, 'data/predictions/20261005.json'))), { original: true });
      assert.equal(fs.readFileSync(helper, 'utf8'), 'module.exports = { version: 2 };\n');
    }
    for (const file of ['scripts/ai-staff-handoff-extra.cjs', 'scripts/unknown-builder.cjs',
      'scripts/builder.js', 'config/example.json']) {
      const conflict = fixture(`handoff-conflict-${stage}-${path.basename(file)}`);
      write(conflict.work, 'scripts/ai-staff-handoff.cjs', { unrelated: true });
      write(conflict.work, file, { changed: true });
      commit(conflict.work, 'relevant code change beside PR CLI');
      const bundle = { ...conflict.bundle, stage };
      assert.throws(() => apply({ root: conflict.work, stage, baseSha: conflict.baseSha, bundle }), /Builder code changed/);
      assert.equal(git(conflict.work, ['status', '--porcelain']), '', 'code conflict stops before any report or receipt write');
    }
    const descendant = fixture(`handoff-directory-conflict-${stage}`);
    write(descendant.work, 'scripts/ai-staff-handoff.cjs/unknown-builder.js', { changed: true });
    commit(descendant.work, 'a directory at the exception path is not the standalone CLI');
    assert.throws(() => apply({ root: descendant.work, stage, baseSha: descendant.baseSha,
      bundle: { ...descendant.bundle, stage } }), /Builder code changed/);
    assert.equal(git(descendant.work, ['status', '--porcelain']), '', 'directory descendants remain protected before writes');
  }
  // The narrow publication guard is valid while the stats builder uses built-ins
  // and reads the committed official results directory.
  const builderSource = fs.readFileSync('scripts/build-race-stats.js', 'utf8');
  assert.deepEqual(builderSource.match(/\brequire\s*\([^)]*\)/g), ['require("node:fs")', 'require("node:path")']);
  assert.doesNotMatch(builderSource, /\bimport\s*\(/);

  const stats = fixture('race-stats');
  const statsStage = 'race-stats';
  const statsReceipt = 'data/stats/result-race-stats-checkpoint.json';
  const resultSource = 'data/results/20261005.json';
  const statsBuilder = 'scripts/build-race-stats.js';
  const workbookFiles = ['race-patterns', 'racer-skill-patterns', 'racer-venue-starts'];
  const names = [...workbookFiles, 'course-structure-patterns', 'trifecta-by-venue-race', 'venue-race-patterns'];
  const sixFiles = names.map(name => 'data/stats/' + name + '.json');
  const nextResultSource = 'data/results/20261006.json';
  function closedRaceDay(date, collectedAt) {
    const boats = [1, 2, 3, 4, 5, 6];
    return {
      date, source: 'boatrace-official', collectedAt,
      venues: [{ jcd: '06' }], venueCount: 1, raceCount: 12, completedRaces: 12, pendingRaces: 0, failedRaces: 0,
      races: Array.from({ length: 12 }, (_, i) => ({
        date, jcd: '06', raceNo: i + 1, source: 'boatrace-official', resultAvailable: true,
        finishers: boats.map(boat => ({ boat, rank: boat, registerNo: String(4000 + boat) })),
        starts: boats.map(boat => ({ boat, course: boat, st: 0.1 })),
        winningMethod: '逃げ', trifecta: { combination: '1-2-3', payout: 1000 },
      })),
    };
  }
  const firstDay = closedRaceDay('20261005', '2026-10-05T13:00:00Z');
  const nextDay = closedRaceDay('20261006', '2026-10-06T13:00:00Z');
  write(stats.work, resultSource, firstDay);
  fs.copyFileSync(statsBuilder, path.join(stats.work, statsBuilder));
  const buildStats = () => execFileSync(process.execPath, [statsBuilder], { cwd: stats.work });
  buildStats();
  for (const file of sixFiles)
    assert.equal(JSON.parse(fs.readFileSync(path.join(stats.work, file))).lastDate, firstDay.date);
  commit(stats.work, 'existing race statistics');

  write(stats.work, nextResultSource, nextDay);
  stats.baseSha = commit(stats.work, 'saved newer official results');
  git(stats.work, ['push', 'origin', 'main']);
  git(stats.work, ['sparse-checkout', 'set', '--no-cone', '/scripts/build-race-stats.js', '/data/results/', '/data/stats/']);
  buildStats();
  const nextStats = JSON.parse(fs.readFileSync(path.join(stats.work, sixFiles[0])));
  assert.equal(nextStats.raceCount, 24);
  const statsOutput = path.join(root, 'race-stats-bundle.json');
  assert.equal(pack({ root: stats.work, stage: statsStage, output: statsOutput }).files, sixFiles.length);
  const statsBundle = JSON.parse(fs.readFileSync(statsOutput));
  const statsArgs = { root: stats.work, stage: statsStage, baseSha: stats.baseSha, bundle: statsBundle };
  assert.deepEqual(statsBundle.files.map(file => file.path).sort(), [...sixFiles].sort());
  for (const file of statsBundle.files) assert.equal(JSON.parse(file.content).lastDate, nextDay.date);
  for (const file of statsBundle.files.slice(0, workbookFiles.length)) assert.equal(JSON.parse(file.content).raceCount, 24);
  for (const stage of ['diagnostics', 'calibration']) {
    assert.ok([...sixFiles, statsReceipt].every(file => !allowed(file, stage)), stage + ' must not publish official race statistics');
    const output = path.join(root, stage + '-race-stats-exclusion.json');
    pack({ root: stats.work, stage, output });
    assert.deepEqual(JSON.parse(fs.readFileSync(output)).files, []);
  }
  const invalidBundle = structuredClone(statsBundle);
  invalidBundle.files.pop();
  assert.throws(() => validate(invalidBundle, statsArgs), /Invalid audit checkpoint identity/);
  for (const [key, invalidValue] of [['lastDate', '20261005'], ['raceCount', 25]]) {
    write(stats.work, sixFiles[0], { ...nextStats, [key]: invalidValue });
    assert.throws(() => pack({ root: stats.work, stage: statsStage, output: statsOutput }), /cutoff or workbook race count mismatch/);
    const tampered = structuredClone(statsBundle);
    tampered.files[0].content = JSON.stringify({ ...nextStats, [key]: invalidValue });
    tampered.files[0].sha256 = sha256(tampered.files[0].content);
    assert.throws(() => validate(tampered, statsArgs), /cutoff or workbook race count mismatch/);
  }

  git(stats.work, ['reset', '--hard', stats.baseSha]);
  git(stats.work, ['sparse-checkout', 'disable']);
  for (const [file, failure] of [[resultSource, /Official results changed/], [statsBuilder, /Builder code changed/],
    [sixFiles[0], /Report changed/], [statsReceipt, /Audit receipt changed/]]) {
    write(stats.work, file, { changed: true });
    commit(stats.work, 'changed ' + file);
    assert.throws(() => apply(statsArgs), failure);
    assert.equal(git(stats.work, ['status', '--porcelain']), '');
    git(stats.work, ['reset', '--hard', stats.baseSha]);
  }
  write(stats.work, 'scripts/unrelated-prediction.js', { independent: true });
  const statsDestination = commit(stats.work, 'independent prediction code on main');
  git(stats.work, ['push', 'origin', 'main']);
  git(stats.work, ['sparse-checkout', 'set', 'scripts', 'data/stats']);
  const statsPublished = publish(statsArgs);
  assert.equal(statsPublished.receipt.sourceSha, stats.baseSha);
  assert.equal(statsPublished.receipt.publishedFromSha, statsDestination);
  assert.deepEqual(statsPublished.receipt.files.map(file => file.path).sort(), [...sixFiles].sort());
  assert.deepEqual(git(stats.remote, ['diff-tree', '--no-commit-id', '--name-only', '-r', statsPublished.savedSha])
    .split('\n').sort(), [...sixFiles, statsReceipt].sort());
  assert.deepEqual(JSON.parse(git(stats.remote, ['show', 'main:' + resultSource])), firstDay);
  assert.deepEqual(JSON.parse(git(stats.remote, ['show', 'main:' + nextResultSource])), nextDay);
  for (const file of statsBundle.files)
    assert.equal(JSON.parse(git(stats.remote, ['show', 'main:' + file.path])).lastDate, nextDay.date);

  git(stats.work, ['fetch', 'origin', 'main']);
  git(stats.work, ['sparse-checkout', 'disable']);
  git(stats.work, ['checkout', '--detach', statsPublished.savedSha]);
  const diagnosticsOutput = path.join(root, 'diagnostics-after-race-stats.json');
  write(stats.work, report, { built: true });
  pack({ root: stats.work, stage: 'diagnostics', output: diagnosticsOutput });
  git(stats.work, ['reset', '--hard', statsPublished.savedSha]);
  const diagnosticsArgs = { root: stats.work, stage: 'diagnostics', baseSha: statsPublished.savedSha,
    bundle: JSON.parse(fs.readFileSync(diagnosticsOutput)) };
  for (const file of [nextResultSource, statsReceipt, sixFiles[0]]) {
    write(stats.work, file, { changed: true });
    commit(stats.work, 'move statistics source during diagnostics');
    assert.throws(() => apply(diagnosticsArgs), /Official race statistics source changed/);
    assert.equal(git(stats.work, ['status', '--porcelain']), '');
    git(stats.work, ['reset', '--hard', statsPublished.savedSha]);
  }

  const f = fixture('new-prediction');
  write(f.work, 'data/predictions/20261005.json', { original: true, fresh: true });
  const liveSha = commit(f.work, 'live prediction'); git(f.work, ['push', 'origin', 'main']);
  git(f.work, ['sparse-checkout', 'set', 'scripts', 'data/stats', 'data/analysis']);
  const result = publish({ ...f, root: f.work });
  assert.equal(git(f.remote, ['rev-parse', 'main']), result.savedSha);
  assert.deepEqual(JSON.parse(git(f.remote, ['show', 'main:data/predictions/20261005.json'])), { original: true, fresh: true });
  assert.equal(JSON.parse(git(f.remote, ['show', 'main:' + report])).built, true);
  assert.equal(result.receipt.sourceSha, f.baseSha);
  assert.equal(result.receipt.publishedFromSha, liveSha);
  assert.equal(git(f.work, ['rev-parse', 'HEAD']), liveSha, 'publisher does not reset caller branch');

  const conflict = fixture('conflict');
  write(conflict.work, report, { newer: true }); commit(conflict.work, 'newer report');
  assert.throws(() => apply({ ...conflict, root: conflict.work }), /Report changed/);
  assert.equal(git(conflict.work, ['status', '--porcelain']), '', 'batch validation changes nothing on conflict');

  const preserve = fixture('preserve');
  write(preserve.work, priority, { newer: true }); commit(preserve.work, 'newer standalone report');
  const preserved = apply({ ...preserve, root: preserve.work });
  assert.equal(preserved.preservedNewer[0].path, priority);
  assert.equal(JSON.parse(fs.readFileSync(path.join(preserve.work, priority))).newer, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(preserve.work, report))).built, true);

  const preserveReferenceTag = fixture('preserve-reference-tag');
  write(preserveReferenceTag.work, referenceTag, { newer: true }); commit(preserveReferenceTag.work, 'newer reference-tag report');
  const preservedReferenceTag = apply({ ...preserveReferenceTag, root: preserveReferenceTag.work });
  assert.deepEqual(preservedReferenceTag.preservedNewer.map(file => file.path), [referenceTag]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(preserveReferenceTag.work, referenceTag))).newer, true);
  assert.equal(JSON.parse(fs.readFileSync(path.join(preserveReferenceTag.work, report))).built, true);

  const code = fixture('code');
  write(code.work, 'scripts/builder.js', { code: 2 }); commit(code.work, 'new builder');
  assert.throws(() => apply({ ...code, root: code.work }), /Builder code changed/);
  const corrupt = structuredClone(code.bundle); corrupt.files[0].content = '{}';
  assert.throws(() => validate(corrupt, code), /Invalid checkpoint file/);
  const escape = structuredClone(code.bundle); escape.files[0].path = 'data/stats/../../scripts/hacked.js';
  assert.throws(() => validate(escape, code), /Invalid checkpoint file/);
  assert.throws(() => validate(code.bundle, { ...code, baseSha: 'a'.repeat(40) }), /identity/);
  const forged = structuredClone(code.bundle); forged.files[0].baseBlob = null;
  git(code.work, ['reset', '--hard', code.baseSha]);
  assert.throws(() => apply({ ...code, root: code.work, bundle: forged }), /Incorrect source blob/);

  write(code.work, 'data/predictions/index-shards/test.json', { snapshotDerived: true });
  const indexPack = path.join(root, 'index-only.json');
  pack({ root: code.work, stage: 'diagnostics', output: indexPack });
  assert.deepEqual(JSON.parse(fs.readFileSync(indexPack)).files, [], 'snapshot index is not published over live index');
  write(code.work, 'data/predictions/20261005.json', { changed: true });
  assert.throws(() => pack({ root: code.work, stage: 'diagnostics', output: path.join(root, 'invalid.json') }), /Unsaved source changes/);

  const race = fixture('push-race'); let attempts = 0;
  const pushed = publish({ ...race, root: race.work, beforePush({ attempt }) {
    attempts++;
    if (attempt === 1) {
      write(race.work, 'data/predictions/20261005.json', { arrivedDuringPush: true });
      commit(race.work, 'concurrent prediction'); git(race.work, ['push', 'origin', 'main']);
    }
  } });
  assert.equal(attempts, 2);
  assert.equal(git(race.remote, ['rev-parse', 'main']), pushed.savedSha);
  assert.equal(JSON.parse(git(race.remote, ['show', 'main:data/predictions/20261005.json'])).arrivedDuringPush, true);

  const raceConflict = fixture('push-conflict');
  assert.throws(() => publish({ ...raceConflict, root: raceConflict.work, beforePush({ attempt }) {
    if (attempt === 1) { write(raceConflict.work, report, { newest: true }); commit(raceConflict.work, 'conflicting report'); git(raceConflict.work, ['push', 'origin', 'main']); }
  } }), /Report changed/);
  assert.equal(JSON.parse(git(raceConflict.remote, ['show', 'main:' + report])).newest, true);
  assert.equal(git(raceConflict.work, ['worktree', 'list', '--porcelain']).match(/^worktree /gm).length, 1, 'temporary worktrees cleaned');

  const calibrationPaths = ['data/predictions/calibration.json', 'data/predictions/improvement-review.json'];
  for (const file of calibrationPaths) {
    assert.equal(allowed(file, 'calibration'), true);
    assert.equal(allowed(file, 'diagnostics'), false);
    assert.equal(allowed(file), false, 'an unspecified stage cannot publish calibration reports');
  }
  const calibrated = fixture('calibration-derived');
  for (const file of calibrationPaths) write(calibrated.work, file, { generation: 'before' });
  const calibrationBase = commit(calibrated.work, 'existing derived calibration reports');
  git(calibrated.work, ['push', 'origin', 'main']);
  for (const file of calibrationPaths) write(calibrated.work, file, { generation: 'after', automaticApplication: false });
  const calibrationOutput = path.join(root, 'calibration.json');
  assert.throws(() => pack({ root: calibrated.work, stage: 'diagnostics', output: calibrationOutput }), /Unsaved source changes/);
  pack({ root: calibrated.work, stage: 'calibration', output: calibrationOutput });
  const calibrationBundle = JSON.parse(fs.readFileSync(calibrationOutput));
  assert.deepEqual(calibrationBundle.files.map(file => file.path), calibrationPaths);
  const calibrationArgs = { stage: 'calibration', baseSha: calibrationBase };
  validate(calibrationBundle, calibrationArgs);
  const wrongStage = { ...calibrationBundle, stage: 'diagnostics' };
  assert.throws(() => validate(wrongStage, { ...calibrationArgs, stage: 'diagnostics' }), /Invalid checkpoint file/);
  for (const forbidden of [
    'data/predictions/20261005.json', 'data/results/20261005.json',
    'data/predictions/other.json', 'data/predictions/improvement-reviews/example.json',
    'data/predictions/source-archives/20261005.meta.json'
  ]) {
    assert.equal(allowed(forbidden, 'calibration'), false, forbidden);
    const forgedPath = structuredClone(calibrationBundle);
    forgedPath.files[0].path = forbidden;
    assert.throws(() => validate(forgedPath, calibrationArgs), /Invalid checkpoint file/);
    write(calibrated.work, forbidden, { mustNotPublish: true });
    assert.throws(() => pack({ root: calibrated.work, stage: 'calibration', output: calibrationOutput }), /Unsaved source changes/);
    fs.rmSync(path.join(calibrated.work, forbidden));
    if (forbidden === 'data/predictions/20261005.json') git(calibrated.work, ['restore', '--', forbidden]);
  }
  const tamperedCalibration = structuredClone(calibrationBundle);
  tamperedCalibration.files[0].content = '{}';
  assert.throws(() => validate(tamperedCalibration, calibrationArgs), /Invalid checkpoint file/);
  git(calibrated.work, ['reset', '--hard', calibrationBase]);
  write(calibrated.work, calibrationPaths[0], { newer: true });
  commit(calibrated.work, 'newer calibration report');
  assert.throws(() => apply({ root: calibrated.work, bundle: calibrationBundle, ...calibrationArgs }), /Report changed/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(calibrated.work, calibrationPaths[0]))).newer, true);
  git(calibrated.work, ['reset', '--hard', calibrationBase]);
  write(calibrated.work, 'data/predictions/20261005.json', { original: true, fresher: true });
  const newerOriginal = commit(calibrated.work, 'newer prediction remains untouched');
  git(calibrated.work, ['push', 'origin', 'main']);
  git(calibrated.work, ['sparse-checkout', 'set', 'scripts', 'data/stats', 'data/analysis']);
  assert.equal(fs.existsSync(path.join(calibrated.work, calibrationPaths[0])), false);
  const calibrationSaved = publish({ root: calibrated.work, bundle: calibrationBundle, ...calibrationArgs });
  assert.equal(calibrationSaved.receipt.publishedFromSha, newerOriginal);
  assert.deepEqual(calibrationSaved.receipt.files.map(file => file.path), calibrationPaths);
  for (const file of calibrationPaths)
    assert.deepEqual(JSON.parse(git(calibrated.remote, ['show', 'main:' + file])), { generation: 'after', automaticApplication: false });
  assert.equal(JSON.parse(git(calibrated.remote, ['show', 'main:data/predictions/20261005.json'])).fresher, true);
  assert.equal(git(calibrated.work, ['rev-parse', 'HEAD']), newerOriginal, 'sparse publisher preserves the caller');

  // Audit profiles are exact, single-report contracts. Existing diagnostics and
  // calibration fixtures above retain their original allowlists and behavior.
  for (const [index, stage] of auditStages.entries()) {
    const audit = auditFixture(`audit-profile-${index}`, stage, { noReceipt: index === 0 });
    assert.equal(audit.bundle.version, 'result-report-checkpoint-v1');
    assert.deepEqual(audit.bundle.files.map(file => file.path), [audit.auditReport]);
    assert.equal(audit.bundle.receiptBaseBlob, index === 0 ? null : git(audit.work, ['rev-parse', `HEAD:${audit.receiptFile}`]));
    const untouched = [
      'data/predictions/20261005.json', 'data/results/20261005.json',
      'data/predictions/source-archives/20261005.json.gz',
      'data/predictions/source-archives/20261005.meta.json',
      'data/predictions/index.json', 'data/predictions/index-shards/latest.json',
      'data/note-drafts/20261005.json', 'data/stats/unrelated-report.json',
      `data/stats/${auditStages[(index + 1) % auditStages.length]}.json`,
    ];
    for (const file of untouched) write(audit.work, file, { fresh: file });
    const freshSha = commit(audit.work, 'concurrent originals and unrelated reports');
    git(audit.work, ['push', 'origin', 'main']);
    const blobs = Object.fromEntries(untouched.map(file => [file, git(audit.work, ['rev-parse', `HEAD:${file}`])]));
    git(audit.work, ['sparse-checkout', 'set', 'scripts', 'data/stats']);
    const saved = publish({ ...audit, root: audit.work });
    assert.equal(saved.receipt.sourceSha, audit.baseSha);
    assert.equal(saved.receipt.publishedFromSha, freshSha);
    assert.deepEqual(saved.receipt.files.map(file => file.path), [audit.auditReport]);
    assert.deepEqual(git(audit.remote, ['diff-tree', '--no-commit-id', '--name-only', '-r', saved.savedSha]).split('\n').sort(),
      [audit.auditReport, audit.receiptFile].sort(), 'publication touches exactly its own report and generated receipt');
    for (const file of untouched) assert.equal(git(audit.remote, ['rev-parse', `main:${file}`]), blobs[file], file);
    assert.equal(git(audit.work, ['rev-parse', 'HEAD']), freshSha, 'sparse caller stays untouched');
    assert.equal(git(audit.work, ['status', '--porcelain']), '');
    const receipt = JSON.parse(git(audit.remote, ['show', `main:${audit.receiptFile}`]));
    assert.equal(receipt.sourceSha, audit.baseSha);
    assert.equal(receipt.files[0].sha256, audit.bundle.files[0].sha256);
  }

  const audit = auditFixture('audit-validation');
  assert.throws(() => validate(audit.bundle, { ...audit, stage: auditStages[1] }), /identity/);
  assert.throws(() => validate(audit.bundle, { ...audit, baseSha: 'b'.repeat(40) }), /identity/);
  for (const forbidden of [
    `data/stats/${auditStages[1]}.json`, audit.receiptFile,
    'data/stats/result-diagnostics-checkpoint.json', 'data/stats/result-calibration-checkpoint.json',
    'data/stats/result-source-checkpoint.json', 'data/stats/practical-priority-shadow-report.json',
    'data/predictions/calibration.json', 'data/analysis/reference-tag-effectiveness.json',
    'data/stats/../../scripts/hacked.js',
  ]) {
    assert.equal(allowed(forbidden, audit.stage), false, forbidden);
    const forged = structuredClone(audit.bundle); forged.files[0].path = forbidden;
    assert.throws(() => validate(forged, audit), /Invalid checkpoint file/);
  }
  const duplicate = structuredClone(audit.bundle); duplicate.files.push(duplicate.files[0]);
  assert.throws(() => validate(duplicate, audit), /Invalid/);
  const empty = structuredClone(audit.bundle); empty.files = [];
  assert.throws(() => validate(empty, audit), /Invalid/);
  for (const mutate of [
    b => { b.files[0].content = '{}'; },
    b => { b.files[0].sha256 = '0'.repeat(64); },
    b => { b.files[0].baseBlob = 'not-a-blob'; },
    b => { b.receiptBaseBlob = 'not-a-blob'; },
    b => { delete b.receiptBaseBlob; },
    b => { b.receipt = { forged: true }; },
  ]) {
    const forged = structuredClone(audit.bundle); mutate(forged);
    assert.throws(() => validate(forged, audit), /Invalid/);
  }
  const invalidJson = structuredClone(audit.bundle);
  invalidJson.files[0].content = 'not JSON'; invalidJson.files[0].sha256 = sha256('not JSON');
  assert.throws(() => validate(invalidJson, audit), SyntaxError);
  for (const target of ['report', 'receipt']) {
    const forged = structuredClone(audit.bundle);
    if (target === 'report') forged.files[0].baseBlob = null; else forged.receiptBaseBlob = null;
    assert.throws(() => apply({ ...audit, root: audit.work, bundle: forged }), /Incorrect source/);
    assert.equal(git(audit.work, ['status', '--porcelain']), '', 'base-blob tampering fails before writes');
  }
  for (const [name, file, error] of [
    ['report', audit.auditReport, /Report changed/],
    ['receipt', audit.receiptFile, /Audit receipt changed/],
    ['workflow', `.github/workflows/check-${audit.stage}.yml`, /Builder code changed/],
    ['builder', 'scripts/builder.js', /Builder code changed/],
    ['config', 'config/example.json', /Builder code changed/],
  ]) {
    const conflict = auditFixture(`audit-newer-${name}`);
    write(conflict.work, file, { newer: true }); commit(conflict.work, `new ${name}`);
    assert.throws(() => apply({ ...conflict, root: conflict.work }), error);
    assert.equal(git(conflict.work, ['status', '--porcelain']), '', 'conflict leaves no partial writes');
  }
  const equal = auditFixture('audit-equal-report', auditStages[0], { unchanged: true });
  const equalSaved = publish({ ...equal, root: equal.work });
  assert.equal(git(equal.remote, ['rev-parse', `main:${equal.auditReport}`]), equal.bundle.files[0].baseBlob);
  assert.throws(() => publish({ ...equal, root: equal.work }), /Audit receipt changed/,
    'even byte-identical reports cannot replay an older source receipt');
  assert.equal(git(equal.remote, ['rev-parse', 'main']), equalSaved.savedSha);

  // Exercise the existing restore/prepare normalization on tiny archives, then
  // prove pack rejects remaining staged, unstaged and index-only source changes.
  const { archivePredictionSource } = require('./daily-prediction-source-archive');
  const { restorePredictionSources } = require('./restore-daily-prediction-source');
  const { preparePredictionGitSave } = require('./prepare-daily-prediction-git-save');
  const normalized = auditFixture('audit-normalized');
  const source = 'data/predictions/20261004.json';
  write(normalized.work, source, { predictions: [], savedEvidence: 'x'.repeat(1024) });
  archivePredictionSource({ rootDirectory: normalized.work, date: '20261004', rawSaveLimitBytes: 64 });
  write(normalized.work, source, { displaySummary: true });
  commit(normalized.work, 'archived source with compact daily display');
  restorePredictionSources({ rootDirectory: normalized.work, all: true });
  preparePredictionGitSave({ rootDirectory: normalized.work, all: true, rawSaveLimitBytes: 64 });
  assert.equal(git(normalized.work, ['status', '--porcelain']), '', 'normalization restores exact saved source bytes');
  pack({ root: normalized.work, stage: normalized.stage, output: normalized.output });
  const forbiddenChanges = [
    source, 'data/results/20261004.json',
    'data/predictions/source-archives/20261004.json.gz', 'data/predictions/source-archives/20261004.meta.json',
    'data/predictions/index.json', 'data/predictions/index-manifest.json', 'data/predictions/index-shards/current.json',
    'data/predictions/summaries/20261004.json', 'data/outer-attack-sources/example.json',
    'data/note-drafts/example.json', 'data/stats/another-report.json',
  ];
  for (const file of forbiddenChanges) {
    const absolute = path.join(normalized.work, file);
    const existed = fs.existsSync(absolute), original = existed ? fs.readFileSync(absolute) : null;
    for (const staged of [false, true]) {
      write(normalized.work, file, { mustNotPublish: true });
      if (staged) git(normalized.work, ['add', '--', file]);
      assert.throws(() => pack({ root: normalized.work, stage: normalized.stage, output: normalized.output }), /Unsaved source/);
      if (staged && existed) {
        fs.writeFileSync(absolute, original);
        assert.equal(git(normalized.work, ['diff', 'HEAD', '--', file]), '', 'staged change can cancel the worktree diff');
        assert.throws(() => pack({ root: normalized.work, stage: normalized.stage, output: normalized.output }), /Unsaved source/);
      }
      git(normalized.work, ['reset', '--', file]);
      if (existed) fs.writeFileSync(absolute, original); else fs.rmSync(absolute);
    }
  }
  assert.equal(git(normalized.work, ['status', '--porcelain']), '');

  const auditRace = auditFixture('audit-push-race'); let auditAttempts = 0;
  const auditRaceSaved = publish({ ...auditRace, root: auditRace.work, beforePush({ attempt }) {
    auditAttempts++;
    if (attempt === 1) {
      write(auditRace.work, 'data/results/20261005.json', { arrivedDuringPush: true });
      commit(auditRace.work, 'concurrent result'); git(auditRace.work, ['push', 'origin', 'main']);
    }
  } });
  assert.equal(auditAttempts, 2);
  assert.equal(git(auditRace.remote, ['rev-parse', 'main']), auditRaceSaved.savedSha);
  assert.equal(JSON.parse(git(auditRace.remote, ['show', 'main:data/results/20261005.json'])).arrivedDuringPush, true);
  for (const [name, destination, error] of [
    ['report', `data/stats/${auditStages[0]}.json`, /Report changed/],
    ['receipt', `data/stats/audit-checkpoints/${auditStages[0]}.json`, /Audit receipt changed/],
    ['code', `.github/workflows/check-${auditStages[0]}.yml`, /Builder code changed/],
  ]) {
    const race = auditFixture(`audit-push-${name}-race`); let attempts = 0, newer;
    assert.throws(() => publish({ ...race, root: race.work, beforePush() {
      attempts++;
      write(race.work, destination, { newer: true }); newer = commit(race.work, `newer ${name}`);
      git(race.work, ['push', 'origin', 'main']);
    } }), error);
    assert.equal(attempts, 1, 'relevant race stops on revalidation before another write');
    assert.equal(git(race.remote, ['rev-parse', 'main']), newer);
    assert.equal(git(race.work, ['worktree', 'list', '--porcelain']).match(/^worktree /gm).length, 1);
  }

  const exhausted = auditFixture('audit-exhausted-race'); let exhaustedAttempts = 0;
  assert.throws(() => publish({ ...exhausted, root: exhausted.work, beforePush({ attempt }) {
    exhaustedAttempts++;
    write(exhausted.work, 'data/results/20261005.json', { concurrentAttempt: attempt });
    commit(exhausted.work, `concurrent result ${attempt}`); git(exhausted.work, ['push', 'origin', 'main']);
  } }));
  assert.equal(exhaustedAttempts, 3, 'unrelated racing writes never cause an unbounded push loop');
  assert.equal(JSON.parse(git(exhausted.remote, ['show', `main:${exhausted.auditReport}`])).generation, 'old');

  // Simulate a push accepted by the remote whose acknowledgement was lost.
  const lostAck = auditFixture('audit-lost-ack'); let lostAckAttempts = 0;
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  const bin = path.join(root, 'lost-ack-bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\n'${realGit}' "$@"\nstatus=$?\nif [ "$1" = push ] && [ "$status" = 0 ]; then exit 1; fi\nexit "$status"\n`, { mode: 0o755 });
  const previousPath = process.env.PATH;
  try {
    process.env.PATH = bin + path.delimiter + previousPath;
    const accepted = publish({ ...lostAck, root: lostAck.work, beforePush() { lostAckAttempts++; } });
    assert.equal(git(lostAck.remote, ['rev-parse', 'main']), accepted.savedSha);
    assert.equal(lostAckAttempts, 1, 'remote readback recognizes the accepted commit');
  } finally { process.env.PATH = previousPath; }

  // An independent data writer may advance main after an accepted push but
  // before its lost acknowledgement is read back. Keep all races in tiny bare
  // repositories; the publisher itself must not fetch additional history.
  function readbackRace(name, { accept = true, children = 1, preload = false, merge = false, bodyParent = false,
    oversized = false, invalidMetadata = false } = {}) {
    const f = auditFixture(`audit-readback-${name}`);
    const companion = path.join(root, `readback-${name}-writer`);
    git(root, ['clone', 'file://' + f.remote, companion]);
    git(companion, ['config', 'user.name', 'test']);
    git(companion, ['config', 'user.email', 'test@example.invalid']);
    const shim = path.join(root, `readback-${name}-bin`); fs.mkdirSync(shim);
    const recordFile = path.join(root, `readback-${name}-record.json`);
    const options = { realGit, companion, caller: f.work, recordFile, accept, children, preload, merge, bodyParent, oversized, invalidMetadata };
    fs.writeFileSync(path.join(shim, 'git'), `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const options = ${JSON.stringify(options)};
const args = process.argv.slice(2);
const record = fs.existsSync(options.recordFile) ? JSON.parse(fs.readFileSync(options.recordFile)) : { pushes: 0, fetches: 0 };
const git = (cwd, argv) => execFileSync(options.realGit, argv, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
if (options.invalidMetadata && args[0] === 'cat-file' && args[1] === 'commit' && args[2] === record.remoteSha) {
  process.stdout.write('tree invalid\\nparent invalid\\n\\ninvalid metadata\\n'); process.exit(0);
}
if (args[0] === 'fetch') { record.fetches++; fs.writeFileSync(options.recordFile, JSON.stringify(record)); }
if (args[0] === 'push') {
  record.pushes++;
  if (record.pushes === 1) {
    record.firstSavedSha = git(process.cwd(), ['rev-parse', 'HEAD']);
    record.latest = git(process.cwd(), ['rev-parse', 'HEAD^']);
    if (options.accept) git(process.cwd(), args);
    git(options.companion, ['fetch', '--depth=1', 'origin', 'main']);
    git(options.companion, ['reset', '--hard', 'FETCH_HEAD']);
    for (let index = 0; index < options.children; index++) {
      const file = path.join(options.companion, 'data/results/20261005.json');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ independentWriter: index + 1 }) + '\\n');
      git(options.companion, ['add', '--', 'data/results/20261005.json']);
      const message = options.oversized ? 'x'.repeat(16 * 1024) : options.bodyParent ? 'parent ' + record.firstSavedSha : 'independent data';
      git(options.companion, ['commit', '-m', 'independent data ' + index, '-m', message]);
    }
    if (options.merge) {
      const firstParent = options.merge.startsWith?.('missing-first') ? git(options.companion, ['rev-parse', 'HEAD']) : record.latest;
      let secondParent = record.firstSavedSha;
      if (options.merge === 'missing-first-known-child') {
        secondParent = execFileSync(options.realGit, ['commit-tree', 'HEAD^{tree}', '-p', record.firstSavedSha],
          { cwd: options.companion, encoding: 'utf8', input: 'known local data child\\n', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
        const metadata = git(options.companion, ['cat-file', 'commit', secondParent]) + '\\n';
        record.knownChildSha = execFileSync(options.realGit, ['hash-object', '-t', 'commit', '-w', '--stdin'],
          { cwd: options.caller, encoding: 'utf8', input: metadata, stdio: ['pipe', 'pipe', 'pipe'] }).trim();
        if (record.knownChildSha !== secondParent) throw new Error('synthetic commit metadata changed');
      }
      const sha = execFileSync(options.realGit, ['commit-tree', 'HEAD^{tree}', '-p', firstParent, '-p', secondParent],
        { cwd: options.companion, encoding: 'utf8', input: 'independent data merge\\n', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
      git(options.companion, ['reset', '--hard', sha]);
    }
    git(options.companion, ['push', 'origin', 'main']);
    record.remoteSha = git(options.companion, ['rev-parse', 'HEAD']);
    record.remoteParent = git(options.companion, ['rev-parse', 'HEAD^']);
    // Populate only this synthetic history to exercise the metadata walk cap.
    if (options.preload) git(options.caller, ['fetch', '--unshallow', 'origin', 'main']);
    fs.writeFileSync(options.recordFile, JSON.stringify(record));
    process.exit(1);
  }
  fs.writeFileSync(options.recordFile, JSON.stringify(record));
}
try { process.stdout.write(execFileSync(options.realGit, args, { cwd: process.cwd(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })); }
catch (error) { process.stderr.write(error.stderr || 'git failed'); process.exit(1); }
`, { mode: 0o755 });
    let result, error, attempts = 0;
    const originalPath = process.env.PATH;
    try {
      process.env.PATH = shim + path.delimiter + originalPath;
      result = publish({ ...f, root: f.work, beforePush() { attempts++; } });
    } catch (caught) { error = caught; }
    finally { process.env.PATH = originalPath; }
    const record = JSON.parse(fs.readFileSync(recordFile));
    assert.equal(git(f.remote, ['rev-parse', 'main']), result && !accept ? result.savedSha : record.remoteSha);
    assert.equal(JSON.parse(git(f.remote, ['show', `main:${f.auditReport}`])).generation, 'built');
    const receipt = JSON.parse(git(f.remote, ['show', `main:data/stats/audit-checkpoints/${f.stage}.json`]));
    assert.equal(receipt.sourceSha, f.baseSha);
    assert.equal(receipt.builtAt, f.bundle.createdAt);
    assert.deepEqual(JSON.parse(git(f.remote, ['show', 'main:data/predictions/20261005.json'])), { original: true });
    assert.equal(JSON.parse(git(f.remote, ['show', 'main:data/results/20261005.json'])).independentWriter, children);
    assert.equal(git(f.work, ['rev-parse', 'HEAD']), f.baseSha, 'caller branch stays at its input');
    assert.equal(git(f.work, ['status', '--porcelain']), '', 'caller remains clean');
    assert.equal(git(f.work, ['worktree', 'list', '--porcelain']).match(/^worktree /gm).length, 1);
    return { ...f, result, error, attempts, record };
  }
  const descendantAck = readbackRace('accepted-child');
  assert.ifError(descendantAck.error);
  assert.equal(descendantAck.result.savedSha, descendantAck.record.firstSavedSha, 'return our accepted SHA, not the later main');
  assert.equal(descendantAck.record.remoteParent, descendantAck.result.savedSha);
  assert.notEqual(descendantAck.record.remoteSha, descendantAck.result.savedSha);
  assert.equal(git(descendantAck.remote, ['rev-parse', 'main']), descendantAck.record.remoteSha);
  assert.equal(descendantAck.attempts, 1);
  assert.equal(descendantAck.record.pushes, 1);
  assert.equal(descendantAck.record.fetches, 3, 'readback adds no history or network fetch');
  assert.throws(() => git(descendantAck.work, ['merge-base', '--is-ancestor', descendantAck.result.savedSha, descendantAck.record.remoteSha]),
    'depth-one shallow boundary hides the known raw parent from merge-base');

  const mergeAck = readbackRace('accepted-merge', { merge: true });
  assert.ifError(mergeAck.error);
  assert.equal(mergeAck.result.savedSha, mergeAck.record.firstSavedSha, 'a negative first-parent frontier does not hide another accepted branch');
  assert.equal(mergeAck.record.remoteParent, mergeAck.baseSha);
  assert.equal(mergeAck.attempts, 1);
  assert.equal(mergeAck.record.pushes, 1);
  assert.equal(mergeAck.record.fetches, 3);

  const missingMergeAck = readbackRace('accepted-merge-missing-first', { merge: 'missing-first-parent' });
  assert.ifError(missingMergeAck.error);
  assert.equal(missingMergeAck.result.savedSha, missingMergeAck.record.firstSavedSha,
    'the known accepted parent proves success before an unavailable sibling branch');
  assert.throws(() => git(missingMergeAck.work, ['cat-file', 'commit', missingMergeAck.record.remoteParent]),
    'the independent first parent is absent from the depth-one local readback');
  assert.equal(missingMergeAck.attempts, 1);
  assert.equal(missingMergeAck.record.pushes, 1);
  assert.equal(missingMergeAck.record.fetches, 3);

  const knownChildAck = readbackRace('accepted-known-child-missing-sibling', { merge: 'missing-first-known-child' });
  assert.ifError(knownChildAck.error);
  assert.equal(knownChildAck.result.savedSha, knownChildAck.record.firstSavedSha,
    'an unavailable sibling cannot negate the known child path to our accepted SHA');
  assert.throws(() => git(knownChildAck.work, ['cat-file', 'commit', knownChildAck.record.remoteParent]));
  assert.match(git(knownChildAck.work, ['cat-file', 'commit', knownChildAck.record.knownChildSha]),
    new RegExp('^parent ' + knownChildAck.record.firstSavedSha + '$', 'm'));
  assert.equal(knownChildAck.attempts, 1);
  assert.equal(knownChildAck.record.pushes, 1);
  assert.equal(knownChildAck.record.fetches, 3);

  const rejectedAck = readbackRace('rejected-unrelated', { accept: false, bodyParent: true });
  assert.ifError(rejectedAck.error);
  assert.notEqual(rejectedAck.result.savedSha, rejectedAck.record.firstSavedSha, 'an unaccepted first push is not mistaken for success');
  assert.equal(rejectedAck.attempts, 2);
  assert.equal(rejectedAck.record.pushes, 2);
  assert.equal(rejectedAck.record.fetches, 4);

  for (const [name, options, message] of [
    ['missing-parent', { children: 2 }, /Push acceptance unknown: local commit metadata unavailable/],
    ['walk-limit', { children: 33, preload: true }, /Push acceptance unknown: local commit readback limit exceeded/],
    ['oversized-metadata', { oversized: true }, /Push acceptance unknown: local commit metadata unavailable/],
    ['invalid-metadata', { invalidMetadata: true }, /Push acceptance unknown: invalid local commit parents/],
  ]) {
    const uncertain = readbackRace(name, options);
    assert.match(uncertain.error.message, message);
    assert.equal(uncertain.result, undefined, 'unproved acceptance is never successful');
    assert.equal(uncertain.attempts, 1, 'unknown acceptance stops before any retry');
    assert.equal(uncertain.record.pushes, 1);
    assert.equal(uncertain.record.fetches, 3);
  }

  for (const stage of auditStages) {
    const workflow = fs.readFileSync(`.github/workflows/check-${stage}.yml`, 'utf8');
    const [top, jobs] = workflow.split('\njobs:\n');
    const [compute, publisher] = jobs.split('\n  publish_reports:\n');
    assert.match(top, /permissions:\n  contents: read/);
    assert.ok(top.includes(`group: chappy-${stage}-`));
    assert.match(top, /queue: max\n\s+cancel-in-progress: false/);
    assert.match(compute, /diagnostics:\n    if: github.event_name != 'workflow_run' \|\|/);
    assert.match(compute, /github.event.workflow_run.conclusion == 'success'/);
    assert.doesNotMatch(top + compute, /chappy-main-data-writers|contents: write|git (push|pull|commit)/);
    assert.match(compute, /permissions:\n\s+contents: read/);
    assert.match(compute, /fetch-depth: 1\n\s+persist-credentials: false/);
    assert.ok(compute.includes('run: echo "sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"'));
    assert.ok(compute.includes('source_sha: ${{ steps.source.outputs.sha }}'));
    assert.ok(compute.includes('artifact_id: ${{ steps.reports.outputs.artifact-id }}'));
    assert.ok(compute.includes(`name: ${stage}-` + '${{ github.run_id }}-${{ github.run_attempt }}'));
    assert.ok(compute.includes(`result-report-checkpoint.cjs pack ${stage} `));
    assert.match(compute, /if-no-files-found: error/);
    assert.doesNotMatch(compute, /github.sha/, 'workflow_run must use the actual checked-out source');
    const production = compute.split(/\n(?=      - )/).slice(1).filter(step =>
      step.includes(`node scripts/build-${stage}.js`) || step.includes('checkpoint.cjs pack') || step.includes('actions/upload-artifact@v4'));
    assert.equal(production.length, 3);
    for (const step of production) assert.match(step, /if: github.event_name != 'pull_request'/);
    assert.match(publisher, /needs: diagnostics\n\s+if: github.event_name != 'pull_request' && needs.diagnostics.result == 'success'/);
    assert.match(publisher, /contents: write/);
    assert.match(publisher, /group: chappy-main-data-writers\n\s+queue: max\n\s+cancel-in-progress: false/);
    assert.match(publisher, /fetch-depth: 1\n\s+sparse-checkout: \|\n\s+scripts\n\s+data\/stats/);
    assert.ok(publisher.includes('artifact-ids: ${{ needs.diagnostics.outputs.artifact_id }}'));
    assert.ok(publisher.includes('BASE_SHA: ${{ needs.diagnostics.outputs.source_sha }}'));
    assert.ok(publisher.includes(`result-report-checkpoint.cjs publish ${stage} "$RUNNER_TEMP/audit-report/checkpoint.json" "$BASE_SHA"`));
    assert.doesNotMatch(publisher, /node scripts\/build-|restore-daily|prepare-daily|git (push|pull|commit)/);
    assert.equal((workflow.match(/contents: write/g) || []).length, 1);
    assert.equal((workflow.match(/group: chappy-main-data-writers/g) || []).length, 1);
    assert.ok(compute.includes(`timeout-minutes: ${stage === 'local-water-result-breakdown' ? 12 : 360}`));
    assert.match(publisher, /timeout-minutes: 10/);
    if (stage === 'outer-head-drop-stage-audit') {
      assert.match(top, /workflow_run:\n\s+workflows: \["Collect official race results"\]\n\s+branches: \[main\]/);
      for (const gate of ["head_branch == 'main'", 'head_repository.full_name == github.repository',
        "event != 'pull_request'", "event != 'pull_request_target'"]) assert.ok(compute.includes(`github.event.workflow_run.${gate}`));
    }
  }

  // Workflow contract: all main writes use the existing lock, heavy computation
  // uses read-only jobs, and saved commits/artifact IDs connect the stages.
  const workflow = fs.readFileSync('.github/workflows/collect-results.yml', 'utf8');
  const jobs = Object.fromEntries([...workflow.matchAll(/^  ([a-z_]+):\n([\s\S]*?)(?=^  [a-z_]+:\n|$(?![\s\S]))/gm)]
    .filter(([, name]) => ['verify', 'collect', 'race_stats', 'publish_race_stats', 'diagnostics', 'publish_diagnostics', 'publish_reports', 'calibrate', 'publish_calibration'].includes(name))
    .map(([, name, content]) => [name, content]));
  assert.equal(Object.keys(jobs).length, 9);
  for (const name of ['collect', 'publish_race_stats', 'publish_diagnostics', 'publish_reports', 'publish_calibration']) {
    assert.match(jobs[name], /group: chappy-main-data-writers\n\s+queue: max\n\s+cancel-in-progress: false/);
    assert.match(jobs[name], /contents: write/);
  }
  for (const name of ['verify', 'race_stats', 'diagnostics', 'calibrate']) {
    assert.doesNotMatch(jobs[name], /chappy-main-data-writers|contents: write|git push/);
  }
  for (const name of ['publish_race_stats', 'publish_diagnostics', 'publish_calibration']) {
    assert.match(jobs[name], /artifact-ids: \$\{\{ needs\./);
    assert.match(jobs[name], /result-report-checkpoint.cjs publish/);
    assert.doesNotMatch(jobs[name], /node scripts\/build-/);
  }
  assert.match(jobs.collect, /repair-recent-results.js --sources-only/);
  for (const script of ['build-result-review.js', 'build-theory-evaluations.js', 'build-miss-cause-analysis.js', 'build-prediction-index-shards.js'])
    assert.ok(jobs.collect.indexOf(`node scripts/${script}`) < jobs.collect.indexOf('- name: Save official results'), script);
  assert.match(jobs.collect, /node scripts\/build-scenario-ai-v6-verification.js --recent/);
  assert.ok(jobs.collect.indexOf('build-scenario-ai-v6-verification.js --recent') < jobs.collect.indexOf('build-prediction-index-shards.js'));
  assert.doesNotMatch(jobs.diagnostics, /node scripts\/build-scenario-ai-v6-verification.js/, 'verification metadata must be saved before archive restoration');
  assert.match(jobs.race_stats, /needs: collect/);
  assert.match(jobs.race_stats, /ref: \$\{\{ needs.collect.outputs.saved_sha \}\}/);
  assert.match(jobs.race_stats, /contents: read/);
  assert.match(jobs.race_stats, /persist-credentials: false/);
  assert.match(jobs.race_stats, /node scripts\/build-race-stats\.js/);
  assert.match(jobs.race_stats, /result-report-checkpoint\.cjs pack race-stats/);
  assert.doesNotMatch(jobs.race_stats, /restore-daily-prediction|build result diagnostics/i);
  assert.match(jobs.publish_race_stats, /needs: \[race_stats, collect\]/);
  assert.match(jobs.publish_race_stats, /artifact-ids: \$\{\{ needs.race_stats.outputs.artifact_id \}\}/);
  assert.match(jobs.publish_race_stats, /ref: \$\{\{ needs.collect.outputs.saved_sha \}\}/);
  assert.match(jobs.publish_race_stats, /BASE_SHA: \$\{\{ needs.collect.outputs.saved_sha \}\}/);
  assert.match(jobs.publish_race_stats, /result-report-checkpoint\.cjs publish race-stats/);
  assert.match(jobs.diagnostics, /needs: publish_race_stats/);
  assert.match(jobs.diagnostics, /ref: \$\{\{ needs.publish_race_stats.outputs.saved_sha \}\}/);
  assert.match(jobs.publish_diagnostics, /ref: \$\{\{ needs.publish_race_stats.outputs.saved_sha \}\}/);
  assert.match(jobs.publish_diagnostics, /BASE_SHA: \$\{\{ needs.publish_race_stats.outputs.saved_sha \}\}/);
  assert.match(jobs.calibrate, /ref: \$\{\{ needs.publish_reports.outputs.saved_sha \}\}/);
  assert.doesNotMatch(jobs.diagnostics, /node scripts\/build-race-stats\.js/);
  const predictions = fs.readFileSync('.github/workflows/collect-predictions.yml', 'utf8');
  assert.doesNotMatch(predictions.slice(0, predictions.indexOf('jobs:')), /^concurrency:/m, 'read-only regression must not hold up the next prediction run');
  const regression = predictions.slice(predictions.indexOf('\n  regression:'));
  assert.match(regression, /needs: predict/);
  assert.match(regression, /contents: read/);
  assert.match(regression, /timeout-minutes: 30/);
  assert.match(regression, /Run noncritical regression checks/);
  assert.doesNotMatch(regression, /chappy-main-data-writers|git push/);
  console.log('result checkpoint: race statistics, diagnostics, calibration and audit profiles, source preservation, receipt replay guards, artifact validation, racing pushes and queue boundaries passed');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
