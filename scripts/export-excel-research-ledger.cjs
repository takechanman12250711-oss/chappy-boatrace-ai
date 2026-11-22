#!/usr/bin/env node
'use strict';

// Offline projection of two already saved reports. No research builder,
// prediction/result source, network, settlement or adoption operation is run.
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {TextDecoder} = require('node:util');
const {csv, sha256, gitBlob, SOURCE_REPOSITORY} = require('./export-excel-csv.cjs');
const VERSION = 'excel-research-ledger-v1-prototype';
const V2_VERSION = 'excel-research-ledger-v2-saved-same-stake';
const SAME_STAKE_VERSION = 'remain-pickup-same-stake-shadow-v1';
const SAME_STAKE_PATH = 'data/stats/remain-pickup-same-stake-shadow-report.json';
const SAME_STAKE_FILE = 'same-stake-ledger.csv';
const V2_README = 'Saved legacy retrospective same-stake evidence, projected offline alongside unchanged phase7/phase8 research rows.\nRequire external status/read/code pins and verify all checksums before receiving. This six-file v2 bundle is not a prediction or weekly batch.\nThe separate comparison CSV copies discovery/holdout/all A/B values, including signed profits and saved percentage points; no outcomes are recomputed. all overlaps the other cohorts and the delta is repeated per arm: never sum the six rows.\nThe legacy holdout is a retrospective split, not current unused-period evidence. Calendar range, original candidate/hypothesis IDs and generation commit/run are not recorded. Phase8 reference IDs belong to phase8 only.\nOriginal rejection, false safety flags, full source JSON and missing dedicated phase7/phase8 outcomes are preserved. No adoption, research, purchase or settlement is performed.\nOffline receipt/CSV/static workbook support only; Actions generation, automatic delivery and Windows Excel refresh are not connected or verified. Legacy v1 backup does not accept v2 received bundles.\n';
const SOURCE_PATHS = {
  phase7: 'data/stats/theory-validation-phase7-lifecycle.json',
  phase8: 'data/stats/theory-validation-phase8-cycle.json'
};
const CODE_PATHS = ['scripts/export-excel-research-ledger.cjs', 'scripts/export-excel-csv.cjs',
  'scripts/excel-csv-stream-source.cjs', 'scripts/daily-prediction-source-archive.js',
  'scripts/analysis-input-contract.js', 'scripts/build-continuous-performance-ledger.cjs',
  'scripts/report-input-projection.cjs', 'scripts/final-ticket-candidate-evaluator.cjs',
  'js/prediction-calibration.js'];
const HEADERS = ['read_ref','read_ref_committed_at_utc','exported_at_utc','core_version','theory_id','builder',
  'phase7_report_generated_at_utc','phase6_input_generated_at_utc','phase8_report_generated_at_utc','phase8_coverage_generated_at_utc',
  'report_generation_commit_status','phase7_validation_status','phase7_decision_status','phase8_decision_status','blocker_code',
  'production_adoption_status','candidate_adoption_status','phase7_next_allowed_action','phase8_next_action',
  'phase7_candidate_present','phase7_candidate_id','phase8_candidate_present','candidate_id','candidate_fingerprint',
  'fixed_definition','source_evidence_json','cohort_fingerprint','discovery_period_json','calendar_range_known',
  'formal_evidence_count','validation_count','eligible_count','evidence_race_count','evidence_use_count','evidence_evaluated_count','evidence_formal_available',
  'eligibility_state','eligibility_reason','handoff_production_adoption','handoff_automatic_production_change','handoff_json','phase7_approval_json',
  'missing_evidence_json','action_scope','phase7_row_json','phase8_row_json'];
const MANIFEST_HEADERS = ['contract_version','source_repo','read_ref','read_ref_committed_at_utc','exported_at_utc',
  'exporter_code_ref','exporter_code_status','exporter_sha256','row_kind','item_path','git_blob','sha256','bytes','row_count',
  'report_generated_at_utc','phase6_input_generated_at_utc','coverage_generated_at_utc','report_generation_commit_status','details_json'];
const SOURCE_BYTES = 1024 * 1024, MAX_ROWS = 1000, OUTPUT_BYTES = 8 * 1024 * 1024;
const SAME_STAKE_INTEGERS = ['ticket_count','stake_per_ticket_yen','discovery_count','holdout_gate','settled_race_count','affected_race_count','hit_count','investment_yen','return_yen','rescue_count','lost_hit_count'];
const SAME_STAKE_SIGNED = ['saved_profit_yen','delta_hit_count','delta_return_yen','delta_rescue_count','delta_lost_hit_count'];
const SAME_STAKE_NUMBERS = ['saved_hit_rate_pct','saved_roi_pct','delta_roi_pp'];
const SAME_STAKE_BOOLEANS = ['production_changed','production_a_unchanged','automatic_application','adoption_candidate','usable_for_prediction','actual_purchase','same_stake','same_ticket_count'];
const SAME_STAKE_HEADERS = ['read_ref','read_ref_committed_at_utc','exported_at_utc','source_path','source_git_blob','source_sha256','source_bytes','source_version','source_generated_at','source_activated_at','source_status','source_decision','cohort','arm',
  ...SAME_STAKE_INTEGERS,...SAME_STAKE_SIGNED,...SAME_STAKE_NUMBERS,...SAME_STAKE_BOOLEANS,
  'phase7_reference_json','phase8_reference_json','source_candidate_b_json','source_methodology_json','source_cohort_json','calendar_range_status','accounting_basis','evidence_scope'];
const inside = (root, file) => file === root || file.startsWith(root + path.sep);
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function fail(reason) { const error = new Error(reason); error.ledgerReason = reason; throw error; }
function check(value, reason) { if (!value) fail(reason); }
function exists(file) { try { fs.lstatSync(file); return true; } catch (error) { if (error.code === 'ENOENT') return false; throw error; } }
function noLinks(file) {
  let current = path.resolve(file);
  for (;;) {
    if (exists(current)) check(!fs.lstatSync(current).isSymbolicLink(), 'symlink_or_junction_not_allowed');
    const parent = path.dirname(current); if (current === parent) break; current = parent;
  }
}
function hasGitAncestor(file) {
  let current = path.resolve(file);
  for (;;) { if (exists(path.join(current, '.git'))) return true; const parent = path.dirname(current); if (current === parent) return false; current = parent; }
}
function regularBytes(file, cap) {
  noLinks(file); const descriptor = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    const stat = fs.fstatSync(descriptor);
    check(stat.isFile() && stat.nlink === 1, 'regular_single_link_file_required'); check(stat.size <= cap, 'source_bytes_limit');
    const bytes = Buffer.alloc(stat.size + 1); let length = 0;
    while (length < bytes.length) { const count = fs.readSync(descriptor, bytes, length, bytes.length - length, null); if (!count) break; length += count; }
    check(length === stat.size && length <= cap, 'source_changed_or_bytes_limit'); return bytes.subarray(0, length);
  } finally { fs.closeSync(descriptor); }
}
function git(root, args) {
  try { return execFileSync('git', ['-C',root,...args], {encoding:'utf8', maxBuffer:1024*1024,
    stdio:['ignore','pipe','pipe'], env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}}).trim(); }
  catch { fail('local_git_metadata_required'); }
}
function sourceEntry(root, ref, file) {
  const line = git(root, ['ls-tree',ref,'--',file]);
  const match = line.match(/^100644 blob ([a-f0-9]{40})\t(.+)$/);
  check(match && match[2] === file, 'fixed_ref_source_entry_required'); return match[1];
}
function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return false;
  const parsed = new Date(value); if (!Number.isFinite(parsed.getTime())) return false;
  const date = value.slice(0,10), calendar = new Date(date + 'T00:00:00Z');
  return calendar.toISOString().slice(0,10) === date && Number(value.slice(11,13)) < 24 && Number(value.slice(14,16)) < 60 && Number(value.slice(17,19)) < 60;
}
function jsonValue(value, depth = 0) {
  check(depth <= 64, 'json_depth_limit');
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
  if (typeof value === 'number') { check(Number.isFinite(value) && !Object.is(value,-0) && (!Number.isInteger(value) || Number.isSafeInteger(value)), 'unsupported_json_number'); return; }
  check(Array.isArray(value) || object(value) && Object.getPrototypeOf(value) === Object.prototype, 'unsupported_json_value');
  for (const child of Object.values(value)) jsonValue(child, depth + 1);
}
function parsedJson(bytes) {
  let data; try { data = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)); } catch { fail('invalid_utf8_or_json'); }
  jsonValue(data); return data;
}
function nonempty(value) { return typeof value === 'string' && value.length > 0; }
function nullableText(value) { check(value == null || typeof value === 'string', 'saved_nullable_text_invalid'); }
function nullableCount(value) { check(value == null || Number.isSafeInteger(value) && value >= 0, 'saved_nullable_count_invalid'); }
function nullableBoolean(value) { check(value == null || typeof value === 'boolean', 'saved_nullable_boolean_invalid'); }
function nullableObject(value) { check(value == null || object(value), 'saved_nullable_object_invalid'); }
function optionalJson(value) { return value === undefined ? null : JSON.stringify(value); }
function optional(value) { return value === undefined ? null : value; }
function reportIndex(report, phase) {
  check(object(report) && report.schemaVersion === 1 && report.analysisId === `theory-validation-${phase}-${phase === 'phase7' ? 'lifecycle' : 'cycle'}-v1`, 'unsupported_saved_report_contract');
  check(nonempty(report.coreVersion) && typeof report.productionChanged === 'boolean' && typeof report.phaseComplete === 'boolean', 'saved_report_metadata_invalid');
  check(Array.isArray(report.rows) && report.rows.length > 0 && report.rows.length <= MAX_ROWS && object(report.summary) && report.summary.theories === report.rows.length, 'saved_report_rows_invalid');
  const rows = new Map();
  for (const row of report.rows) {
    check(object(row) && nonempty(row.theoryId) && nonempty(row.builder) && nonempty(row.decisionStatus) && nonempty(row.productionAdoptionStatus) && typeof row.productionChanged === 'boolean', 'saved_report_row_invalid');
    check(!rows.has(row.theoryId), 'duplicate_theory_id'); rows.set(row.theoryId, row);
  }
  return rows;
}
function projectLedger({phase7, phase8, readRef, readCommittedAt, exportedAt}) {
  check(/^[a-f0-9]{40}$/.test(readRef || '') && timestamp(readCommittedAt) && timestamp(exportedAt), 'projection_identity_invalid');
  readCommittedAt = new Date(readCommittedAt).toISOString();
  jsonValue(phase7); jsonValue(phase8);
  const a = reportIndex(phase7,'phase7'), b = reportIndex(phase8,'phase8');
  check(phase7.coreVersion === phase8.coreVersion && phase7.productionChanged === phase8.productionChanged, 'saved_report_metadata_mismatch');
  check(a.size === b.size && [...a.keys()].every(id=>b.has(id)), 'theory_id_sets_mismatch');
  check(timestamp(phase7.sourceGeneratedAt) && timestamp(phase8.generatedAt) && timestamp(phase8.sourceCoverageGeneratedAt), 'saved_report_timestamp_invalid');
  check(!own(phase7,'generatedAt') || timestamp(phase7.generatedAt), 'saved_report_timestamp_invalid');
  const rows = [];
  for (const [id, p7] of a) {
    const p8 = b.get(id);
    for (const row of [p7,p8]) nullableText(row.blockerCode);
    for (const value of [p7.validationStatus,p7.candidateAdoptionStatus,p7.nextAllowedAction,p8.nextAction]) nullableText(value);
    nullableObject(p7.approval);
    for (const key of ['builder','decisionStatus','blockerCode','productionAdoptionStatus','productionChanged']) check(own(p7,key) && own(p8,key) && JSON.stringify(p7[key]) === JSON.stringify(p8[key]), 'shared_lifecycle_state_mismatch');
    check(object(p7.candidate) && typeof p7.candidate.present === 'boolean' && object(p8.candidateDiscovery) && typeof p8.candidateDiscovery.candidatePresent === 'boolean' && p7.candidate.present === p8.candidateDiscovery.candidatePresent, 'candidate_presence_mismatch');
    nullableText(p7.candidate.id);
    const candidate = p8.candidateDiscovery.candidate;
    check(p8.candidateDiscovery.candidatePresent ? object(candidate) && candidate.theoryId === id && nonempty(candidate.candidateId) : candidate === null, 'saved_candidate_invalid');
    if (candidate && p7.candidate.id != null) check(p7.candidate.id === candidate.candidateId, 'candidate_id_mismatch');
    check(object(p8.eligibility) && nonempty(p8.eligibility.state) && object(p8.evidenceAccumulation), 'saved_evidence_metadata_invalid');
    nullableText(p8.eligibility.reason);
    check(p8.validationHandoff === null || object(p8.validationHandoff), 'saved_handoff_invalid');
    const evidence = p8.evidenceAccumulation, counts = candidate?.dataCount, handoff = p8.validationHandoff;
    for (const key of ['raceCount','useCount','evaluatedCount']) nullableCount(evidence[key]);
    nullableBoolean(evidence.formalEvidenceAvailable);
    if (candidate) {
      for (const key of ['candidateFingerprint','fixedDefinition','cohortFingerprint','runnerAdapter']) nullableText(candidate[key]);
      check(candidate.sourceEvidence == null || Array.isArray(candidate.sourceEvidence) && candidate.sourceEvidence.every(value=>typeof value === 'string'), 'saved_source_evidence_invalid');
      nullableObject(candidate.discoveryPeriod); nullableBoolean(candidate.discoveryPeriod?.calendarRangeKnown);
      nullableObject(counts); for (const key of ['formalEvidence','validation','eligible']) nullableCount(counts?.[key]);
      nullableBoolean(candidate.standaloneCounterfactual); nullableObject(candidate.antiPosthoc);
      for (const key of ['definitionFrozen','newThresholdInvented','mayRetestRejectedFingerprint','requiresChangedEvidenceBasisToReopen']) nullableBoolean(candidate.antiPosthoc?.[key]);
    }
    if (handoff) {
      nullableText(handoff.productionAdoption); nullableBoolean(handoff.automaticProductionChange); nullableObject(handoff.gate);
      for (const key of ['current','required','remaining']) nullableCount(handoff.gate?.[key]); nullableBoolean(handoff.gate?.automaticAtGate);
      for (const key of ['theoryId','candidateId','candidateFingerprint']) nullableText(handoff[key]);
      if (handoff.theoryId != null) check(handoff.theoryId === id, 'saved_handoff_identity_mismatch');
      if (handoff.candidateId != null) check(handoff.candidateId === candidate?.candidateId, 'saved_handoff_identity_mismatch');
      if (handoff.candidateFingerprint != null) check(handoff.candidateFingerprint === candidate?.candidateFingerprint, 'saved_handoff_identity_mismatch');
    }
    const missing = ['unused-period comparison and same-stake outcomes are not dedicated fields in these two reports; no inference or recomputation performed'];
    if (!candidate) missing.push('no saved phase8 candidate');
    if (candidate?.discoveryPeriod?.calendarRangeKnown !== true) missing.push('calendar range not confirmed in saved discovery period');
    rows.push({read_ref:readRef,read_ref_committed_at_utc:readCommittedAt,exported_at_utc:exportedAt,core_version:phase7.coreVersion,theory_id:id,builder:p7.builder,
      phase7_report_generated_at_utc:optional(phase7.generatedAt),phase6_input_generated_at_utc:phase7.sourceGeneratedAt,phase8_report_generated_at_utc:phase8.generatedAt,phase8_coverage_generated_at_utc:phase8.sourceCoverageGeneratedAt,
      report_generation_commit_status:'not-recorded-in-selected-saved-report-contracts',phase7_validation_status:optional(p7.validationStatus),phase7_decision_status:p7.decisionStatus,phase8_decision_status:p8.decisionStatus,blocker_code:p7.blockerCode,
      production_adoption_status:p7.productionAdoptionStatus,candidate_adoption_status:optional(p7.candidateAdoptionStatus),phase7_next_allowed_action:optional(p7.nextAllowedAction),phase8_next_action:optional(p8.nextAction),
      phase7_candidate_present:p7.candidate.present,phase7_candidate_id:optional(p7.candidate.id),phase8_candidate_present:p8.candidateDiscovery.candidatePresent,candidate_id:optional(candidate?.candidateId),candidate_fingerprint:optional(candidate?.candidateFingerprint),
      fixed_definition:optional(candidate?.fixedDefinition),source_evidence_json:optionalJson(candidate?.sourceEvidence),cohort_fingerprint:optional(candidate?.cohortFingerprint),discovery_period_json:optionalJson(candidate?.discoveryPeriod),calendar_range_known:optional(candidate?.discoveryPeriod?.calendarRangeKnown),
      formal_evidence_count:optional(counts?.formalEvidence),validation_count:optional(counts?.validation),eligible_count:optional(counts?.eligible),evidence_race_count:optional(evidence.raceCount),evidence_use_count:optional(evidence.useCount),evidence_evaluated_count:optional(evidence.evaluatedCount),evidence_formal_available:optional(evidence.formalEvidenceAvailable),
      eligibility_state:p8.eligibility.state,eligibility_reason:optional(p8.eligibility.reason),handoff_production_adoption:optional(handoff?.productionAdoption),handoff_automatic_production_change:optional(handoff?.automaticProductionChange),handoff_json:optionalJson(handoff),phase7_approval_json:optionalJson(p7.approval),
      missing_evidence_json:JSON.stringify(missing),action_scope:'read-only-saved-research-status; no production operation or actual-purchase settlement',phase7_row_json:JSON.stringify(p7),phase8_row_json:JSON.stringify(p8)});
  }
  return rows;
}
// This finite legacy source is never discovered by traversing report strings.
// Phase8 owns the reference identity; it is not an ID of the original report.
function projectSameStake({phase7, phase8, sameStake, descriptor, readRef, readCommittedAt, exportedAt}) {
  projectLedger({phase7,phase8,readRef,readCommittedAt,exportedAt});
  jsonValue(sameStake);
  check(object(descriptor) && descriptor.kind === 'sameStake' && descriptor.path === SAME_STAKE_PATH &&
    /^[a-f0-9]{40}$/.test(descriptor.gitBlob || '') && /^[a-f0-9]{64}$/.test(descriptor.sha256 || '') &&
    Number.isSafeInteger(descriptor.bytes) && descriptor.bytes > 0 && descriptor.bytes <= SOURCE_BYTES, 'same_stake_source_descriptor_invalid');
  check(object(sameStake) && sameStake.schemaVersion === 1 && sameStake.version === SAME_STAKE_VERSION &&
    timestamp(sameStake.generatedAt) && timestamp(sameStake.activatedAt) &&
    sameStake.status === 'candidate-fails-retrospective-holdout-100' && sameStake.decision === 'reject-and-advance' &&
    sameStake.ticketCount === 7 && sameStake.stakePerTicketYen === 100 && sameStake.discoveryCount === 100 && sameStake.holdoutGate === 100, 'unsupported_saved_same_stake_contract');
  for (const key of ['productionChanged','automaticApplication','adoptionCandidate','usableForPrediction','actualPurchase']) check(sameStake[key] === false, 'same_stake_safety_boundary_invalid');
  check(sameStake.productionAUnchanged === true && object(sameStake.candidateB) && nonempty(sameStake.candidateB.description) && nonempty(sameStake.candidateB.removalGuard) && sameStake.candidateB.oddsUsed === false, 'same_stake_safety_boundary_invalid');
  const methodology = sameStake.methodology;
  check(object(methodology) && methodology.sourceTiming === 'pre_deadline only' && methodology.officialResultUse === 'evaluation only' &&
    methodology.sameStake === true && methodology.sameTicketCount === true && methodology.noOutcomeBasedPerRaceSelection === true && nonempty(methodology.warning), 'same_stake_methodology_invalid');
  const p7 = reportIndex(phase7,'phase7').get('holdPickup'), p8 = reportIndex(phase8,'phase8').get('holdPickup');
  const candidate = p8?.candidateDiscovery?.candidate;
  const reference = value => Array.isArray(value) && value.every(x => typeof x === 'string') && value.includes(SAME_STAKE_PATH) && value.includes('PR #863');
  check(p7 && p8 && reference(p7.source) && p7.lastEvaluation?.cohort === SAME_STAKE_PATH &&
    candidate?.candidateId === 'existing-remain-pickup-same-stake-v1' && reference(candidate.sourceEvidence), 'same_stake_explicit_reference_required');
  check(p7.decisionStatus === 'REJECTED' && p8.decisionStatus === 'REJECTED' && p7.candidateAdoptionStatus === 'NOT_ADOPTED' &&
    p8.eligibility.state === 'DUPLICATE_REJECTED' && p7.productionChanged === false && p8.productionChanged === false &&
    candidate.antiPosthoc?.mayRetestRejectedFingerprint === false && candidate.antiPosthoc?.requiresChangedEvidenceBasisToReopen === true,
    'same_stake_rejection_boundary_invalid');
  const link7 = {referencingReport:SOURCE_PATHS.phase7,theoryId:p7.theoryId,source:p7.source,lastEvaluation:p7.lastEvaluation};
  const link8 = {referencingReport:SOURCE_PATHS.phase8,theoryId:p8.theoryId,candidateId:candidate.candidateId,candidateFingerprint:candidate.candidateFingerprint ?? null,sourceEvidence:candidate.sourceEvidence};
  const count = value => check(Number.isSafeInteger(value) && value >= 0 && !Object.is(value,-0), 'same_stake_saved_count_invalid');
  const integer = value => check(Number.isSafeInteger(value) && !Object.is(value,-0), 'same_stake_saved_integer_invalid');
  const number = value => check(typeof value === 'number' && Number.isFinite(value) && !Object.is(value,-0), 'same_stake_saved_number_invalid');
  const rows = [];
  for (const cohort of ['discovery','holdout','all']) {
    const group = sameStake[cohort];
    check(object(group) && object(group.A) && object(group.B) && object(group.delta), 'same_stake_saved_cohort_invalid');
    for (const key of ['hitCount','returnYen','rescueCount','lostHitCount']) integer(group.delta[key]);
    number(group.delta.recoveryRatePoints);
    check(group.A.settledRaceCount === group.B.settledRaceCount && group.A.investmentYen === group.B.investmentYen, 'same_stake_paired_basis_mismatch');
    for (const arm of ['A','B']) {
      const m = group[arm];
      for (const key of ['settledRaceCount','affectedRaceCount','hitCount','investmentYen','returnYen','rescueCount','lostHitCount']) count(m[key]);
      integer(m.profitYen); number(m.hitRate); number(m.recoveryRate);
      check(m.hitCount <= m.settledRaceCount && m.affectedRaceCount <= m.settledRaceCount && m.hitRate >= 0 && m.hitRate <= 100 && m.recoveryRate >= 0,
        'same_stake_saved_metric_invalid');
      rows.push({read_ref:readRef,read_ref_committed_at_utc:new Date(readCommittedAt).toISOString(),exported_at_utc:exportedAt,
        source_path:descriptor.path,source_git_blob:descriptor.gitBlob,source_sha256:descriptor.sha256,source_bytes:descriptor.bytes,
        source_version:sameStake.version,source_generated_at:sameStake.generatedAt,source_activated_at:sameStake.activatedAt,source_status:sameStake.status,source_decision:sameStake.decision,cohort,arm,
        ticket_count:sameStake.ticketCount,stake_per_ticket_yen:sameStake.stakePerTicketYen,discovery_count:sameStake.discoveryCount,holdout_gate:sameStake.holdoutGate,
        settled_race_count:m.settledRaceCount,affected_race_count:m.affectedRaceCount,hit_count:m.hitCount,investment_yen:m.investmentYen,return_yen:m.returnYen,rescue_count:m.rescueCount,lost_hit_count:m.lostHitCount,
        saved_profit_yen:m.profitYen,saved_hit_rate_pct:m.hitRate,saved_roi_pct:m.recoveryRate,
        delta_hit_count:group.delta.hitCount,delta_return_yen:group.delta.returnYen,delta_roi_pp:group.delta.recoveryRatePoints,delta_rescue_count:group.delta.rescueCount,delta_lost_hit_count:group.delta.lostHitCount,
        production_changed:sameStake.productionChanged,production_a_unchanged:sameStake.productionAUnchanged,automatic_application:sameStake.automaticApplication,adoption_candidate:sameStake.adoptionCandidate,usable_for_prediction:sameStake.usableForPrediction,actual_purchase:sameStake.actualPurchase,same_stake:methodology.sameStake,same_ticket_count:methodology.sameTicketCount,
        phase7_reference_json:JSON.stringify(link7),phase8_reference_json:JSON.stringify(link8),source_candidate_b_json:JSON.stringify(sameStake.candidateB),source_methodology_json:JSON.stringify(methodology),source_cohort_json:JSON.stringify(group),
        calendar_range_status:'not-recorded-in-original-report',accounting_basis:'saved-model-simulation-not-actual-purchase',evidence_scope:'legacy-retrospective-split; not-current-unused-period; overlapping-all-and-repeated-delta-not-additive'});
    }
  }
  return rows;
}
function researchManifest({version, readRef, readCommittedAt, exportedAt, code, inputs, loaded, buffers, rows}) {
  const common = {contract_version:version,source_repo:SOURCE_REPOSITORY,read_ref:readRef,read_ref_committed_at_utc:readCommittedAt,exported_at_utc:exportedAt,exporter_code_ref:code.ref,exporter_code_status:code.status,exporter_sha256:code.sha256};
  const names = version === V2_VERSION ? ['research-ledger.csv',SAME_STAKE_FILE] : ['research-ledger.csv'];
  const manifest = names.map(name => ({...common,row_kind:'output',item_path:name,sha256:sha256(buffers[name]),bytes:buffers[name].length,row_count:name === SAME_STAKE_FILE ? 6 : rows}));
  for (const entry of inputs) {
    const report = loaded[entry.kind], extra = entry.kind === 'sameStake';
    const metadata = extra ? report : Object.fromEntries(Object.entries(report).filter(([key])=>key !== 'rows'));
    manifest.push({...common,row_kind:'input',item_path:entry.path,git_blob:entry.gitBlob,sha256:entry.sha256,bytes:entry.bytes,row_count:extra ? null : report.rows.length,
      report_generated_at_utc:optional(report.generatedAt),phase6_input_generated_at_utc:entry.kind === 'phase7' ? report.sourceGeneratedAt : null,coverage_generated_at_utc:entry.kind === 'phase8' ? report.sourceCoverageGeneratedAt : null,
      report_generation_commit_status:'not-recorded-in-selected-saved-report-contracts',details_json:JSON.stringify(metadata)});
  }
  for (const file of code.files) manifest.push({...common,row_kind:'code',item_path:file.path,git_blob:file.gitBlob,sha256:file.sha256,bytes:file.bytes});
  return manifest;
}
function codeProvenance(repository) {
  const ref = git(repository,['rev-parse','HEAD']); check(/^[a-f0-9]{40}$/.test(ref), 'code_commit_required');
  const files = CODE_PATHS.map(relative=>{
    const bytes = regularBytes(path.join(__dirname,'..',relative), SOURCE_BYTES), blob = sourceEntry(repository,ref,relative);
    check(gitBlob(bytes) === blob, 'committed_exporter_and_formatter_dependencies_required');
    return {path:relative,gitBlob:blob,sha256:sha256(bytes),bytes:bytes.length};
  });
  return {ref,status:'committed-exporter-and-formatter-dependencies',sha256:files[0].sha256,files};
}
function exportLedger(options) {
  check(options.savedSameStake === undefined || options.savedSameStake === SAME_STAKE_VERSION, 'unsupported_saved_same_stake_mode');
  const v2 = options.savedSameStake === SAME_STAKE_VERSION, version = v2 ? V2_VERSION : VERSION;
  check(/^[a-f0-9]{40}$/.test(options.sourceRef || ''), 'immutable_read_ref_required');
  noLinks(options.repositoryRoot); noLinks(options.inputRoot); noLinks(options.output);
  const repository = fs.realpathSync(options.repositoryRoot), input = fs.realpathSync(options.inputRoot);
  check(fs.lstatSync(repository).isDirectory() && fs.lstatSync(input).isDirectory(), 'source_directories_required');
  const origin = git(repository,['remote','get-url','origin']).replace(/\.git$/,'');
  check(['https://github.com/'+SOURCE_REPOSITORY,'git@github.com:'+SOURCE_REPOSITORY].includes(origin), 'configured_public_origin_required');
  check(git(repository,['cat-file','-t',options.sourceRef]) === 'commit', 'local_read_commit_required');
  const requested = path.resolve(options.output), parent = fs.realpathSync(path.dirname(requested)), output = path.join(parent,path.basename(requested));
  check(!exists(output), 'new_output_directory_required');
  check(!hasGitAncestor(output) && !inside(output,repository) && !inside(input,output) && !inside(output,input) && !inside(output,fs.realpathSync(__filename)), 'output_overlap_or_git_directory');
  const exportedAt = options.exportedAt || new Date().toISOString(), readCommittedAtRaw = git(repository,['show','-s','--format=%cI',options.sourceRef]);
  check(timestamp(exportedAt) && timestamp(readCommittedAtRaw), 'export_or_read_timestamp_invalid');
  // Git preserves its commit timezone; the explicitly UTC export field uses Z.
  const readCommittedAt = new Date(readCommittedAtRaw).toISOString();
  const loaded = {}, inputs = [];
  for (const [kind,relative] of Object.entries(v2 ? {...SOURCE_PATHS,sameStake:SAME_STAKE_PATH} : SOURCE_PATHS)) {
    const blob = sourceEntry(repository,options.sourceRef,relative), bytes = regularBytes(path.join(input,relative), SOURCE_BYTES);
    check(gitBlob(bytes) === blob, 'fixed_read_ref_blob_mismatch');
    loaded[kind] = parsedJson(bytes); inputs.push({kind,path:relative,gitBlob:blob,sha256:sha256(bytes),bytes:bytes.length});
  }
  const code = codeProvenance(repository), rows = projectLedger({...loaded,readRef:options.sourceRef,readCommittedAt,exportedAt});
  const buffers = {'research-ledger.csv':Buffer.from(csv(HEADERS,rows,OUTPUT_BYTES))};
  if (v2) buffers[SAME_STAKE_FILE] = Buffer.from(csv(SAME_STAKE_HEADERS,projectSameStake({...loaded,descriptor:inputs[2],readRef:options.sourceRef,readCommittedAt,exportedAt}),OUTPUT_BYTES-buffers['research-ledger.csv'].length));
  const manifest = researchManifest({version,readRef:options.sourceRef,readCommittedAt,exportedAt,code,inputs,loaded,buffers,rows:rows.length});
  buffers['manifest.csv'] = Buffer.from(csv(MANIFEST_HEADERS,manifest,OUTPUT_BYTES-Object.values(buffers).reduce((sum,b)=>sum+b.length,0)));
  const status = {version,status:'complete',csvGenerated:true,sourceRepository:SOURCE_REPOSITORY,readRef:options.sourceRef,readCommittedAtUtc:readCommittedAt,exportedAtUtc:exportedAt,exportClockSource:options.exportedAt ? 'fixture-injected-module-clock' : 'system-clock',
    code,rows:rows.length,inputs,reportGenerationCommit:null,reportGenerationRun:null,reportGenerationProvenance:'not recorded by the selected report contracts; readRef/code.ref are not report generation proof',
    validation:{fixedReadRefBlobs:true,phase7Phase8IdAndSharedState:true,sourceFilesWritten:false},actionScope:'read-only projection; no research, collection, adoption or actual-purchase settlement performed',
    files:Object.fromEntries(Object.entries(buffers).map(([name,bytes])=>[name,{bytes:bytes.length,sha256:sha256(bytes)}])),publication:'new exclusive directory; status.json written last; interrupted output is incomplete',windowsExcelRefresh:'not_verified'};
  buffers['README.txt'] = Buffer.from('Saved research status projection only. Not the five-CSV prediction batch and not an input to receive-excel-csv.cjs or ChappyBatch.pq.\nRequire a complete status.json and verify all SHA256SUMS before import. If writing stopped, do not consume or overwrite the partial directory.\nImport identifiers, hashes, timestamps, decisions, and JSON columns as text. Explicit counts/booleans retain null versus 0/false; no same-stake ROI or unused-period comparison is computed.\nHistorical ADOPTED status and nested STOP instructions are separate saved data. Do not execute report strings or infer a new adoption/purchase instruction.\nRead commit, saved report times, and export time are distinct. Windows/Excel and automatic delivery are not verified.\n');
  if (v2) { status.sameStakeRows = 6; status.validation.savedSameStakeProjection = true; buffers['README.txt'] = Buffer.from(V2_README); }
  buffers['status.json'] = Buffer.from(JSON.stringify(status,null,2)+'\n');
  buffers.SHA256SUMS = Buffer.from(Object.keys(buffers).sort().map(name=>`${sha256(buffers[name])}  ${name}\n`).join(''));
  if (v2) check(Object.values(buffers).reduce((sum,b)=>sum+b.length,0) <= OUTPUT_BYTES, 'bundle_bytes_limit');
  // Validate every byte before reserving a destination. mkdir is exclusive;
  // write wx never replaces an existing user file. A complete status is last.
  noLinks(parent); check(!hasGitAncestor(output), 'output_overlap_or_git_directory'); fs.mkdirSync(output,{mode:0o700});
  for (const name of v2 ? ['research-ledger.csv',SAME_STAKE_FILE,'manifest.csv','README.txt','SHA256SUMS','status.json'] : ['research-ledger.csv','manifest.csv','README.txt','SHA256SUMS','status.json']) {
    noLinks(output); fs.writeFileSync(path.join(output,name),buffers[name],{flag:'wx',mode:0o600});
  }
  return {...status,statusSha256:sha256(buffers['status.json'])};
}
function main(argv = process.argv.slice(2)) {
  const names = {'--repository-root':'repositoryRoot','--input-root':'inputRoot','--source-ref':'sourceRef','--output':'output','--saved-same-stake':'savedSameStake'}, options = {};
  for (let index=0;index<argv.length;index++) { const key = names[argv[index]]; check(key && !own(options,key) && argv[index+1] && !argv[index+1].startsWith('--'), 'invalid_or_duplicate_argument'); options[key] = argv[++index]; }
  for (const key of ['repositoryRoot','inputRoot','sourceRef','output']) check(nonempty(options[key]), 'required_argument_'+key);
  const result = exportLedger(options); process.stdout.write(JSON.stringify(result)+'\n'); return result;
}
if (require.main === module) { try { main(); } catch (error) { console.error('EXCEL_RESEARCH_LEDGER_FAILED: '+(error.ledgerReason || 'io_or_export_failure')); process.exitCode=1; } }
// Shared bounded, read-only I/O for the separate saved weekly-comment export.
// Exporting these helpers does not change this report projection's contract.
const OFFLINE_IO = Object.freeze({inside, own, object, check, exists, noLinks, hasGitAncestor,
  regularBytes, git, sourceEntry, timestamp, jsonValue, parsedJson});
module.exports = {V2_VERSION,SAME_STAKE_VERSION,SAME_STAKE_PATH,SAME_STAKE_FILE,V2_README,SAME_STAKE_HEADERS,SAME_STAKE_INTEGERS,SAME_STAKE_SIGNED,SAME_STAKE_NUMBERS,SAME_STAKE_BOOLEANS,projectSameStake,researchManifest,VERSION,SOURCE_REPOSITORY,SOURCE_PATHS,CODE_PATHS,HEADERS,MANIFEST_HEADERS,SOURCE_BYTES,MAX_ROWS,OUTPUT_BYTES,projectLedger,exportLedger,main,OFFLINE_IO};
