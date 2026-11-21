#!/usr/bin/env node
'use strict';

// Project an externally pinned, already saved GitHub weekly comment. Offline:
// never runs weekly-stats, follows report links, collects results, or adopts an idea.
const fs = require('node:fs');
const path = require('node:path');
const saved = require('./export-excel-research-ledger.cjs');
const {csv, sha256, gitBlob, SOURCE_REPOSITORY} = require('./export-excel-csv.cjs');
const {inside,own,object,check,exists,noLinks,hasGitAncestor,regularBytes,git,sourceEntry,timestamp,jsonValue,parsedJson} = saved.OFFLINE_IO;
const VERSION = 'excel-weekly-ledger-v1-prototype';
const SOURCE_ISSUE = 1442;
const SOURCE_BYTES = 1024 * 1024, OUTPUT_BYTES = 8 * 1024 * 1024;
const CODE_PATHS = ['scripts/export-excel-weekly-ledger.cjs', ...saved.CODE_PATHS];
const HEADERS = ['contract_version','source_repo','source_issue','source_comment_id','source_comment_url','source_body_sha256',
  'source_comment_created_at','source_comment_updated_at','source_retrieved_at_utc','read_ref','read_ref_committed_at_utc','exported_at_utc',
  'report_generated_at','chappy_ledger_generated_at','forward_generated_at','freshness_status','row_id','series','period_kind',
  'period_from','period_to','period_scope','saved_forward_status','comparison_group','comparison_arm','same_stake_basis',
  'races','hits','tickets','model_stake_yen','model_return_yen','saved_model_profit_yen','saved_hit_rate_pct','saved_roi_pct',
  'comparison_roi_diff_pp','comparison_roi_diff_ci95_low_pp','comparison_roi_diff_ci95_high_pp',
  'pending_races','refund_yen','candidate_id','generation_commit','generation_run','adoption_status','accounting_basis','missing_evidence_json','saved_row_json'];
const MANIFEST_HEADERS = ['contract_version','source_repo','read_ref','read_ref_committed_at_utc','exported_at_utc',
  'row_kind','item_path','git_blob','sha256','bytes','row_count','details_json'];
const optional = value => value === undefined ? null : value;
const num = value => typeof value === 'number' && Number.isFinite(value) && !Object.is(value,-0);
function count(value) { check(Number.isSafeInteger(value) && value >= 0, 'saved_count_invalid'); }
function nullableNumber(value, min, max = Infinity) { check(value === null || num(value) && value >= min && value <= max, 'saved_number_invalid'); }
function nullableInteger(value) { check(value === null || Number.isSafeInteger(value) && !Object.is(value,-0), 'saved_integer_invalid'); }
function dateKey(value) {
  if (typeof value !== 'string' || !/^\d{8}$/.test(value)) return false;
  const iso = value.slice(0,4)+'-'+value.slice(4,6)+'-'+value.slice(6);
  const d = new Date(iso+'T00:00:00Z'); return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === iso;
}
function period(value) { check(object(value) && dateKey(value.from) && dateKey(value.to) && value.from <= value.to, 'saved_period_invalid'); }
function metrics(value, forward) {
  check(object(value), 'saved_metrics_required');
  count(value.races); count(value.hits); check(value.hits <= value.races, 'saved_hits_exceed_races');
  nullableNumber(value.hitRate,0,100); nullableNumber(value.roi,0);
  nullableInteger(optional(value.profitYen));
  if (forward) { count(value.tickets); count(value.cost); count(value.returned); }
  else { count(value.stakeYen); count(value.returnYen); }
}
function extractReport(body) {
  const marker = '<details><summary>集計データ（JSON）</summary>';
  check(body.split(marker).length === 2 && [...body.matchAll(/^```json[ \t]*$/gm)].length === 1, 'single_saved_json_block_required');
  const matches = [...body.matchAll(/<details><summary>集計データ（JSON）<\/summary>\n\n```json\n([^\n]+)\n```\n<\/details>/g)];
  check(matches.length === 1, 'saved_json_wrapper_invalid');
  const report = parsedJson(Buffer.from(matches[0][1]));
  // weekly-stats emits JSON.stringify(report) on one line. Also rejects duplicate
  // keys, unsafe number normalization, and other ambiguous JSON representations.
  check(JSON.stringify(report) === matches[0][1], 'canonical_saved_json_required');
  return report;
}
function sourceIdentity(comment, options) {
  jsonValue(comment);
  const id = String(options.commentId || ''), root = 'https://api.github.com/repos/'+SOURCE_REPOSITORY;
  check(/^[1-9]\d*$/.test(id) && Number.isSafeInteger(Number(id)), 'comment_id_required');
  check(object(comment) && comment.id === Number(id) && comment.url === root+'/issues/comments/'+id &&
    comment.issue_url === root+'/issues/'+SOURCE_ISSUE &&
    comment.html_url === 'https://github.com/'+SOURCE_REPOSITORY+'/issues/'+SOURCE_ISSUE+'#issuecomment-'+id,
    'saved_comment_identity_mismatch');
  check(object(comment.user) && comment.user.login === 'github-actions[bot]' && comment.user.type === 'Bot', 'saved_comment_author_mismatch');
  check(timestamp(comment.created_at) && timestamp(comment.updated_at) && comment.updated_at === options.commentUpdatedAt &&
    timestamp(options.retrievedAt) && Date.parse(comment.created_at) <= Date.parse(comment.updated_at) &&
    Date.parse(comment.updated_at) <= Date.parse(options.retrievedAt), 'saved_comment_time_mismatch');
  check(typeof comment.body === 'string' && Buffer.byteLength(comment.body) <= SOURCE_BYTES &&
    /^[a-f0-9]{64}$/.test(options.expectedBodySha256 || '') && sha256(Buffer.from(comment.body)) === options.expectedBodySha256,
    'saved_comment_body_pin_mismatch');
  return {id,bodySha256:options.expectedBodySha256};
}
function projectWeekly({comment,commentId,commentUpdatedAt,expectedBodySha256,retrievedAt,readRef,readCommittedAt,exportedAt}) {
  const identity = sourceIdentity(comment,{commentId,commentUpdatedAt,expectedBodySha256,retrievedAt});
  check(/^[a-f0-9]{40}$/.test(readRef || '') && timestamp(readCommittedAt) && timestamp(exportedAt) &&
    Date.parse(retrievedAt) <= Date.parse(exportedAt), 'projection_identity_invalid');
  const report = extractReport(comment.body);
  check(object(report) && timestamp(report.generatedAt) && Date.parse(report.generatedAt) <= Date.parse(comment.created_at), 'saved_report_time_invalid');
  period(report.week);
  const chappy = report.chappy, forward = report.holdPickupForward;
  check(object(chappy) && !own(chappy,'error') && timestamp(chappy.ledgerGeneratedAt) &&
    Date.parse(chappy.ledgerGeneratedAt) <= Date.parse(report.generatedAt), 'saved_chappy_report_unavailable');
  check(object(forward) && !own(forward,'error') && typeof forward.status === 'string' && forward.status.length > 0 &&
    timestamp(forward.generatedAt) && Date.parse(forward.generatedAt) <= Date.parse(report.generatedAt), 'saved_forward_report_unavailable');
  // A stopped or incomplete saved report is data to inspect, not a successful
  // six-row ledger. Preserve the input and stop before creating output.
  // These are the two successful states emitted by the existing fixed builder.
  // New/unknown states require contract review instead of becoming successes.
  check(['collecting','checkpoint-reached'].includes(forward.status), 'saved_forward_status_unsupported_or_stopped');
  period(forward.period); count(forward.period.days); count(forward.period.races); count(forward.period.remainingToCheckpoint);
  check(object(forward.summary), 'saved_forward_summary_required');
  const common = {contract_version:VERSION,source_repo:SOURCE_REPOSITORY,source_issue:SOURCE_ISSUE,source_comment_id:identity.id,
    source_comment_url:comment.html_url,source_body_sha256:identity.bodySha256,source_comment_created_at:comment.created_at,
    source_comment_updated_at:comment.updated_at,source_retrieved_at_utc:new Date(retrievedAt).toISOString(),read_ref:readRef,
    read_ref_committed_at_utc:new Date(readCommittedAt).toISOString(),exported_at_utc:new Date(exportedAt).toISOString(),
    report_generated_at:report.generatedAt,chappy_ledger_generated_at:chappy.ledgerGeneratedAt,forward_generated_at:forward.generatedAt,
    freshness_status:'saved-snapshot-not-live',saved_forward_status:forward.status,pending_races:null,refund_yen:null,candidate_id:null,
    generation_commit:null,generation_run:null,adoption_status:'not-established-by-weekly-snapshot',
    accounting_basis:'model-simulation-not-actual-purchase'};
  const missing = ['actual purchases/settlement, pending/refund counts, candidate fingerprint and generation commit/run are not recorded by this weekly contract',
    'read_ref/code.ref do not prove report generation; no link to the current 13-theory ledger or production adoption is inferred'];
  const rows = [];
  for (const kind of ['week','cumulative']) {
    const m = chappy[kind]; metrics(m,false);
    rows.push({...common,row_id:`${identity.id}:chappy:${kind}`,series:'chappy-saved-prediction-model',period_kind:kind,
      period_from:kind === 'week' ? report.week.from : null,period_to:report.week.to,
      period_scope:kind === 'week' ? 'requested-week; source-ledger-completeness-not-established' : 'all-saved-ledger-rows-through-week-to; start-not-recorded',
      comparison_group:null,comparison_arm:null,same_stake_basis:null,races:m.races,hits:m.hits,tickets:null,
      model_stake_yen:m.stakeYen,model_return_yen:m.returnYen,saved_model_profit_yen:optional(m.profitYen),saved_hit_rate_pct:m.hitRate,saved_roi_pct:m.roi,
      comparison_roi_diff_pp:null,comparison_roi_diff_ci95_low_pp:null,comparison_roi_diff_ci95_high_pp:null,
      missing_evidence_json:JSON.stringify([...missing,'ticket count and cumulative start are not dedicated saved fields; no reverse calculation']),saved_row_json:JSON.stringify(m)});
  }
  for (const kind of ['main','formation']) {
    const group = forward.summary[kind]; check(object(group), 'saved_comparison_required');
    metrics(group.baseline,true); metrics(group.data,true);
    for (const key of ['races','tickets','cost']) check(group.baseline[key] === group.data[key], 'saved_same_stake_basis_mismatch');
    check(group.baseline.races === forward.period.races, 'saved_forward_race_count_mismatch');
    nullableNumber(group.roiDiff,-Infinity);
    check(group.roiDiffCi95 === null || object(group.roiDiffCi95), 'saved_difference_interval_invalid');
    const ci = group.roiDiffCi95;
    if (ci) { nullableNumber(ci.low,-Infinity); nullableNumber(ci.high,-Infinity); check(ci.low !== null && ci.high !== null && ci.low <= ci.high, 'saved_difference_interval_invalid'); }
    for (const arm of ['baseline','data']) {
      const m = group[arm];
      rows.push({...common,row_id:`${identity.id}:hold-pickup-forward:${kind}:${arm}`,series:'hold-pickup-saved-forward-model',period_kind:'saved-forward-period',
        period_from:forward.period.from,period_to:forward.period.to,period_scope:'saved-forward-period; historical snapshot only',
        comparison_group:kind,comparison_arm:arm,same_stake_basis:'saved-equal-races-tickets-cost',races:m.races,hits:m.hits,tickets:m.tickets,
        model_stake_yen:m.cost,model_return_yen:m.returned,saved_model_profit_yen:optional(m.profitYen),saved_hit_rate_pct:m.hitRate,saved_roi_pct:m.roi,
        comparison_roi_diff_pp:group.roiDiff,comparison_roi_diff_ci95_low_pp:ci ? ci.low : null,comparison_roi_diff_ci95_high_pp:ci ? ci.high : null,
        missing_evidence_json:JSON.stringify([...missing,'saved model profit is absent unless explicitly recorded; no subtraction or ROI/CI recomputation']),saved_row_json:JSON.stringify(m)});
    }
  }
  return {report,rows};
}
function codeProvenance(repository) {
  const ref = git(repository,['rev-parse','HEAD']); check(/^[a-f0-9]{40}$/.test(ref), 'code_commit_required');
  const files = CODE_PATHS.map(relative=>{
    const bytes = regularBytes(path.join(__dirname,'..',relative),SOURCE_BYTES), blob = sourceEntry(repository,ref,relative);
    check(gitBlob(bytes) === blob, 'committed_exporter_and_formatter_dependencies_required');
    return {path:relative,gitBlob:blob,sha256:sha256(bytes),bytes:bytes.length};
  });
  return {ref,status:'committed-exporter-and-formatter-dependencies',sha256:files[0].sha256,files};
}
function exportWeekly(options) {
  check(/^[a-f0-9]{40}$/.test(options.readRef || ''), 'immutable_read_ref_required');
  noLinks(options.repositoryRoot); noLinks(options.sourceComment); noLinks(options.output);
  const repository = fs.realpathSync(options.repositoryRoot), source = fs.realpathSync(options.sourceComment);
  check(fs.lstatSync(repository).isDirectory(), 'repository_directory_required');
  const origin = git(repository,['remote','get-url','origin']).replace(/\.git$/,'');
  check(['https://github.com/'+SOURCE_REPOSITORY,'git@github.com:'+SOURCE_REPOSITORY].includes(origin), 'configured_public_origin_required');
  check(git(repository,['cat-file','-t',options.readRef]) === 'commit', 'local_read_commit_required');
  const requested = path.resolve(options.output), parent = fs.realpathSync(path.dirname(requested)), output = path.join(parent,path.basename(requested));
  check(!exists(output), 'new_output_directory_required');
  check(!hasGitAncestor(output) && !inside(output,repository) && !inside(output,source) && !inside(output,fs.realpathSync(__filename)), 'output_overlap_or_git_directory');
  const exportedAt = options.exportedAt || new Date().toISOString(), readCommittedAtRaw = git(repository,['show','-s','--format=%cI',options.readRef]);
  check(timestamp(exportedAt) && timestamp(readCommittedAtRaw), 'export_or_read_timestamp_invalid');
  const readCommittedAt = new Date(readCommittedAtRaw).toISOString(), sourceBytes = regularBytes(source,SOURCE_BYTES);
  const comment = parsedJson(sourceBytes), projected = projectWeekly({...options,comment,readCommittedAt,exportedAt}), code = codeProvenance(repository);
  const {report,rows} = projected, sourceBody = Buffer.from(comment.body), reportBytes = Buffer.from(JSON.stringify(report,null,2)+'\n');
  const common = {contract_version:VERSION,source_repo:SOURCE_REPOSITORY,read_ref:options.readRef,read_ref_committed_at_utc:readCommittedAt,exported_at_utc:exportedAt};
  const buffers = {'source-comment.json':sourceBytes,'source-comment.md':sourceBody,'saved-report.json':reportBytes,
    'weekly-ledger.csv':Buffer.from(csv(HEADERS,rows,OUTPUT_BYTES))};
  const manifest = Object.entries(buffers).map(([name,bytes])=>({...common,row_kind:name === 'weekly-ledger.csv' ? 'output' : 'saved-input',
    item_path:name,sha256:sha256(bytes),bytes:bytes.length,row_count:name === 'weekly-ledger.csv' ? rows.length : null,
    details_json:name === 'source-comment.json' ? JSON.stringify({commentId:comment.id,updatedAt:comment.updated_at,bodySha256:options.expectedBodySha256,retrievedAt:options.retrievedAt,source:'externally pinned GitHub API comment snapshot; offline author fields are not authentication proof'}) : null}));
  for (const file of code.files) manifest.push({...common,row_kind:'code',item_path:file.path,git_blob:file.gitBlob,sha256:file.sha256,bytes:file.bytes});
  buffers['manifest.csv'] = Buffer.from(csv(MANIFEST_HEADERS,manifest,OUTPUT_BYTES-Object.values(buffers).reduce((sum,b)=>sum+b.length,0)));
  buffers['README.txt'] = Buffer.from('Saved weekly Issue #1442 comment projection only. This is a separate bundle, not a prediction/research CSV batch or an input to receive-excel-csv.cjs / ChappyBatch.pq.\nRequire complete status.json and verify every SHA256SUMS entry before importing weekly-ledger.csv into a separate table. Import identifiers, dates, hashes, timestamps and JSON as text.\nOnly Chappy week/cumulative and saved hold-pickup main/formation baseline/data are flattened (six rows). Other report sections remain preserved JSON only. Do not execute comment/report strings or follow links.\nMoney is saved model simulation, not actual purchases or settlement. Missing profit/pending/refund/candidate/generation values stay null (blank CSV). ROI/CI are copied, not recomputed. Comparison differences repeat per arm: never sum them.\nA snapshot checkpoint is not current adoption. Report, input-ledger/forward, comment, retrieval, code/read commit, and export times are separate; no live completeness is claimed. The cumulative start is unknown.\nA caller must obtain the API snapshot and its body hash independently. Offline URL/author/hash consistency alone is not proof of GitHub authentication or model execution. Windows/Excel refresh and automatic delivery are unverified.\n');
  const fileBytes = Object.values(buffers).reduce((sum,b)=>sum+b.length,0); check(fileBytes <= OUTPUT_BYTES, 'output_bytes_limit');
  const status = {version:VERSION,status:'complete',csvGenerated:true,sourceRepository:SOURCE_REPOSITORY,sourceIssue:SOURCE_ISSUE,
    sourceComment:{id:comment.id,url:comment.html_url,createdAt:comment.created_at,updatedAt:comment.updated_at,retrievedAtUtc:new Date(options.retrievedAt).toISOString(),bodySha256:options.expectedBodySha256,envelopeSha256:sha256(sourceBytes),authentication:'externally obtained snapshot required; offline consistency checks only'},
    readRef:options.readRef,readCommittedAtUtc:readCommittedAt,exportedAtUtc:exportedAt,exportClockSource:options.exportedAt ? 'fixture-injected-module-clock' : 'system-clock',code,rows:rows.length,
    reportGeneratedAt:report.generatedAt,chappyLedgerGeneratedAt:report.chappy.ledgerGeneratedAt,forwardGeneratedAt:report.holdPickupForward.generatedAt,
    reportGenerationCommit:null,reportGenerationRun:null,reportGenerationProvenance:'not recorded in the weekly JSON; readRef and code.ref are not generation proof',
    validation:{externallyPinnedBody:true,commentIdentityAndSavedSchema:true,sameStakeSavedCounts:true,sourceFilesWritten:false},
    actionScope:'read-only saved weekly projection; no collection, research, adoption, publishing or actual-purchase settlement',
    files:Object.fromEntries(Object.entries(buffers).map(([name,bytes])=>[name,{bytes:bytes.length,sha256:sha256(bytes)}])),
    publication:'new exclusive directory; status.json written last; interrupted output is incomplete',windowsExcelRefresh:'not_verified'};
  buffers['status.json'] = Buffer.from(JSON.stringify(status,null,2)+'\n');
  buffers.SHA256SUMS = Buffer.from(Object.keys(buffers).sort().map(name=>`${sha256(buffers[name])}  ${name}\n`).join(''));
  check(Object.values(buffers).reduce((sum,b)=>sum+b.length,0) <= OUTPUT_BYTES, 'output_bytes_limit');
  noLinks(parent); check(!hasGitAncestor(output), 'output_overlap_or_git_directory'); fs.mkdirSync(output,{mode:0o700});
  for (const name of ['source-comment.json','source-comment.md','saved-report.json','weekly-ledger.csv','manifest.csv','README.txt','SHA256SUMS','status.json']) {
    noLinks(output); fs.writeFileSync(path.join(output,name),buffers[name],{flag:'wx',mode:0o600});
  }
  return {...status,statusSha256:sha256(buffers['status.json'])};
}
function main(argv = process.argv.slice(2)) {
  const names = {'--repository-root':'repositoryRoot','--read-ref':'readRef','--source-comment':'sourceComment','--comment-id':'commentId',
    '--comment-updated-at':'commentUpdatedAt','--expected-body-sha256':'expectedBodySha256','--retrieved-at':'retrievedAt','--output':'output'}, options = {};
  for (let index=0;index<argv.length;index++) { const key = names[argv[index]]; check(key && !own(options,key) && argv[index+1] && !argv[index+1].startsWith('--'), 'invalid_or_duplicate_argument'); options[key] = argv[++index]; }
  for (const key of Object.values(names)) check(typeof options[key] === 'string' && options[key].length > 0, 'required_argument_'+key);
  const result = exportWeekly(options); process.stdout.write(JSON.stringify(result)+'\n'); return result;
}
if (require.main === module) { try { main(); } catch (error) { console.error('EXCEL_WEEKLY_LEDGER_FAILED: '+(error.ledgerReason || 'io_or_export_failure')); process.exitCode=1; } }
module.exports = {VERSION,SOURCE_REPOSITORY,SOURCE_ISSUE,SOURCE_BYTES,OUTPUT_BYTES,CODE_PATHS,HEADERS,MANIFEST_HEADERS,extractReport,projectWeekly,exportWeekly,main};
