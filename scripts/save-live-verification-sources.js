'use strict';
const { execFileSync } = require('node:child_process');
const { pushSourceWithRebase } = require('./dispatch-ready-note');
const ESCAPE_THIRD_RECEIPT_PATH = /^data\/escape-third-rank-forward\/(\d{8})\/\1-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])-[a-f0-9]{64}\.json$/;
const RACER_ROLE_RECEIPT_PATH = /^data\/racer-role-rank-forward\/(\d{8})\/\1-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])-[a-f0-9]{64}\.json$/;
const FOUR_KADO_HEAD_RECEIPT_PATH = /^data\/experiments\/four-kado-head-forward\/(\d{8})\/\1-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])-[a-f0-9]{64}\.json$/;
const ALTERNATE_HEAD_ORDER_RECEIPT_PATH = /^data\/experiments\/alternate-head-order-forward\/receipts\/(\d{8})\/\1-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])-[a-f0-9]{64}\.json$/;
const ESCAPE_PARTNER_ORDER_RECEIPT_PATH = /^data\/experiments\/escape-partner-order-forward\/receipts\/(\d{8})\/\1-(0[1-9]|1\d|2[0-4])-([1-9]|1[0-2])-[a-f0-9]{64}\.json$/;
const SOURCE_PATHS = [
  /^data\/(note-drafts|outer-attack-sources|omura-reference|partner-forward|promotion-head-priority-forward|independent-rule-forward|independent-autonomous-forward|independent-head-forward-v2)\/\d{8}\/\d{8}-\d{2}-\d{1,2}-[a-f0-9]{64}\.json$/,
  /^data\/promotion-head-priority-forward\/registrations\/[a-f0-9]{64}-[a-f0-9]{64}\.json$/,
  /^data\/verification-coverage\/\d{8}\/[a-f0-9]{64}\.json$/,
  ESCAPE_THIRD_RECEIPT_PATH,
  RACER_ROLE_RECEIPT_PATH,
  FOUR_KADO_HEAD_RECEIPT_PATH,
  ALTERNATE_HEAD_ORDER_RECEIPT_PATH,
  ESCAPE_PARTNER_ORDER_RECEIPT_PATH,
];
function save({ env = process.env, git = args => execFileSync('git', args, { encoding: 'utf8' }).trim() } = {}) {
  if (env.GITHUB_REPOSITORY !== 'takechanman12250711-oss/chappy-boatrace-ai' || env.GITHUB_REF !== 'refs/heads/main') throw new Error('live_source_context_invalid');
  const guard = () => {
    const files = [git(['diff', '--name-only', 'HEAD']), git(['ls-files', '--others', '--exclude-standard'])].join('\n').split('\n').filter(Boolean);
    if (files.some(file => !SOURCE_PATHS.some(pattern => pattern.test(file)))) throw new Error('live_source_unrelated_changes');
    if (files.some(p => ESCAPE_THIRD_RECEIPT_PATH.test(p) || RACER_ROLE_RECEIPT_PATH.test(p) ||
        FOUR_KADO_HEAD_RECEIPT_PATH.test(p) || ALTERNATE_HEAD_ORDER_RECEIPT_PATH.test(p) || ESCAPE_PARTNER_ORDER_RECEIPT_PATH.test(p))) {
      const changed = git(['diff', '--name-only', '--diff-filter=DMRTUXB', 'HEAD']).split('\n');
      if (changed.some(p => ESCAPE_THIRD_RECEIPT_PATH.test(p))) throw new Error('live_source_escape_third_receipt_changed');
      if (changed.some(p => RACER_ROLE_RECEIPT_PATH.test(p))) throw new Error('live_source_racer_role_receipt_changed');
      if (changed.some(p => FOUR_KADO_HEAD_RECEIPT_PATH.test(p))) throw new Error('live_source_four_kado_head_receipt_changed');
      if (changed.some(p => ALTERNATE_HEAD_ORDER_RECEIPT_PATH.test(p))) throw new Error('live_source_alternate_head_order_receipt_changed');
      if (changed.some(p => ESCAPE_PARTNER_ORDER_RECEIPT_PATH.test(p))) throw new Error('live_source_escape_partner_order_receipt_changed');
    }
    return [...new Set(files)];
  };
  const files = guard();
  if (!files.length) return { saved: 0 };
  git(['add', '--', ...files]);
  git(['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
    'commit', '--only', '-m', 'Save immutable live verification sources', '--', ...files]);
  pushSourceWithRebase(git, guard);
  console.log(`LIVE_VERIFICATION_SAVED=${files.length}`);
  return { saved: files.length };
}
if (require.main === module) save();
module.exports = { save };
