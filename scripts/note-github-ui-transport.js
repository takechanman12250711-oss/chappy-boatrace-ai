'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { raceDateFromKey } = require('./build-note-iphone-handoff');
const { requireSeries, publicationKey, seriesOfBundle } = require('./note-article-series');

const DEFAULT_HANDOFF = path.join(process.cwd(), 'data', 'note-publish', 'iphone.json');
const { NOTE_PRICE_YEN: EXPECTED_PRICE_YEN, isRecordedPrice, isFreePrice, priceForPresentation } = require('./note-pricing');
const NOTE_EDITOR_URL = 'https://editor.note.com/new';
const BROWSER_USE_API_URL = 'https://api.browser-use.com/api/v4/browsers';
const BROWSER_USE_PROXY_COUNTRY = 'jp';
const BROWSER_USE_TIMEOUT_MINUTES = 10;

function loadHandoff(handoffPath = DEFAULT_HANDOFF) {
  const absolute = path.resolve(handoffPath);
  if (!fs.existsSync(absolute)) throw new Error('note_handoff_missing');
  const payload = JSON.parse(fs.readFileSync(absolute, 'utf8'));
  return { absolute, payload };
}

function loadStorageState(env = process.env) {
  const encoded = String(env.NOTE_STATE_JSON_BASE64 || '').trim();
  if (!encoded) throw new Error('note_state_missing');

  let state;
  try {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    state = JSON.parse(decoded);
  } catch {
    throw new Error('note_state_invalid');
  }

  if (!state || typeof state !== 'object' || !Array.isArray(state.cookies) || !Array.isArray(state.origins)) {
    throw new Error('note_state_invalid');
  }
  if (state.cookies.length === 0) throw new Error('note_state_empty');
  return state;
}

function loadBrowserUseConfig(env = process.env) {
  const apiKey = String(env.BROWSER_USE_API_KEY || '').trim();
  const profileId = String(env.BROWSER_USE_PROFILE_ID || '').trim();
  if (!apiKey) throw new Error('browser_use_api_key_missing');
  if (!profileId) throw new Error('browser_use_profile_id_missing');
  return { apiKey, profileId };
}

async function createBrowserUseSession(config, request = fetch) {
  const response = await request(BROWSER_USE_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Browser-Use-API-Key': config.apiKey
    },
    body: JSON.stringify({
      profileId: config.profileId,
      proxyCountryCode: BROWSER_USE_PROXY_COUNTRY,
      timeout: BROWSER_USE_TIMEOUT_MINUTES
    })
  });
  if (!response.ok) {
    // Keep only the service's short reason code (e.g. balance vs key limit).
    // Amounts, messages and any other body text never reach the log.
    let code = '';
    try {
      const body = await response.json();
      const raw = body?.detail?.code ?? body?.code ?? body?.error?.code;
      if (typeof raw === 'string') code = raw.replace(/[^A-Za-z0-9_]/g, '').slice(0, 40);
    } catch { /* No readable body: the status alone is reported. */ }
    throw new Error(`browser_use_create_failed_${response.status}${code ? `_${code}` : ''}`);
  }
  const session = await response.json();
  if (!session || !session.id || !session.cdpUrl) throw new Error('browser_use_session_invalid');
  return { id: session.id, cdpUrl: session.cdpUrl };
}

async function stopBrowserUseSession(config, sessionId, request = fetch) {
  if (!sessionId) return { ok: true };
  const response = await request(`${BROWSER_USE_API_URL}/${encodeURIComponent(sessionId)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      'X-Browser-Use-API-Key': config.apiKey
    },
    body: JSON.stringify({ action: 'stop' })
  });
  return { ok: response.ok, status: response.status };
}

// Where the signed-in browser comes from. 'browser-use' is the rented remote
// browser with its saved profile. 'saved-state' is the runner's own browser
// with the owner's saved sign-in state (secret NOTE_STATE_JSON_BASE64); it
// was confirmed for the read-only editor check in run 43792690334.
const NOTE_UI_ROUTES = Object.freeze(['browser-use', 'saved-state']);
function noteUiRoute(env = process.env) {
  const route = String(env.NOTE_UI_ROUTE || '').trim() || 'browser-use';
  if (!NOTE_UI_ROUTES.includes(route)) throw new Error('unsupported_note_ui_route');
  return route;
}

// Missing or invalid credentials stop here, before any browser or claim.
// open() returns a browser whose first context is the signed-in one, exactly
// as a Browser Use profile session provides it. stop() releases anything
// started outside the browser itself and never throws for an unopened route.
function prepareNoteBrowser(env = process.env, { createSession = createBrowserUseSession, stopSession = stopBrowserUseSession } = {}) {
  if (noteUiRoute(env) === 'saved-state') {
    const storageState = loadStorageState(env);
    return {
      route: 'saved-state',
      async open(chromium) {
        let browser;
        try {
          // A normal window: the editor shows no fields in a headless browser.
          browser = await chromium.launch({ ...require('./note-saved-state-auth').LAUNCH_OPTIONS });
          await browser.newContext({ storageState, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
          return browser;
        } catch {
          // Browser errors may quote the state; keep only a fixed code.
          if (browser) await browser.close().catch(() => {});
          throw new Error('note_state_browser_start_failed');
        }
      },
      async stop() { return { ok: true }; }
    };
  }
  const config = loadBrowserUseConfig(env);
  let session;
  return {
    route: 'browser-use',
    async open(chromium) {
      session = await createSession(config);
      return chromium.connectOverCDP(session.cdpUrl);
    },
    async stop() { return session ? stopSession(config, session.id) : { ok: true }; }
  };
}

function firstPaidParagraph(paidText) {
  return String(paidText || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) || '';
}

function articleBody(payload) {
  const parts = [payload.freeText, payload.paidText];
  if (payload.presentationVersion === 'readable-v11') parts.push(payload.closingText);
  return parts.map(part => String(part || '').trim()).filter(Boolean).join('\n\n');
}

function validateDraftGate(payload, now = Date.now()) {
  if (!payload || typeof payload !== 'object') return { ok: false, reason: 'handoff_invalid' };
  if (payload.canPublish !== true) return { ok: false, reason: payload.blockReason || 'can_publish_false' };
  if (payload.blockReason) return { ok: false, reason: payload.blockReason };
  const nowMs = Number(now);
  if (!Number.isFinite(nowMs) || !Number.isFinite(new Date(nowMs + 9 * 3600000).getTime())) {
    return { ok: false, reason: 'clock_invalid' };
  }
  const today = new Date(nowMs + 9 * 3600000).toISOString().slice(0, 10);
  const raceDate = raceDateFromKey(payload.raceKey);
  if (!raceDate || raceDate !== today || (payload.raceDate && payload.raceDate !== raceDate)) {
    return { ok: false, reason: 'race_day_mismatch' };
  }
  const deadline = String(payload.deadlineAt || '');
  const deadlineMs = Date.parse(deadline);
  if (!/(?:Z|[+-]\d{2}:\d{2})$/i.test(deadline) || !Number.isFinite(deadlineMs)) {
    return { ok: false, reason: 'deadline_unavailable' };
  }
  if (deadlineMs <= nowMs) return { ok: false, reason: 'deadline_passed' };
  if (!String(payload.title || '').trim()) return { ok: false, reason: 'title_missing' };
  if (!String(payload.freeText || '').trim()) return { ok: false, reason: 'free_text_missing' };
  if (!String(payload.paidText || '').trim()) return { ok: false, reason: 'paid_text_missing' };
  // New publications are always rebuilt as the current (free) version by the
  // source gate; a historical recovery payload keeps its 200-yen claim price.
  if (Number(payload.price) !== priceForPresentation(payload.presentationVersion)) return { ok: false, reason: 'price_mismatch' };
  if (payload.practicalTicketCount != null &&
      (!Number.isInteger(payload.practicalTicketCount) || payload.practicalTicketCount < 1 ||
       payload.practicalTicketCount > require('./note-ticket-limit.cjs').MAX_PUBLICATION_TICKETS)) {
    return { ok: false, reason: 'ticket_count_exceeds_limit' };
  }
  return { ok: true };
}

function requireDraftGate(payload, now = Date.now()) {
  const gate = validateDraftGate(payload, now);
  if (!gate.ok) throw new Error(`note_publish_gate_blocked_${gate.reason}`);
}

function draftClaimRef(payload) {
  const parts = /^(\d{8})-(\d{1,2})-(\d{1,2})$/.exec(String(payload.raceKey || ''));
  if (!parts || Number(parts[2]) < 1 || Number(parts[2]) > 24 || Number(parts[3]) < 1 || Number(parts[3]) > 12) {
    throw new Error('note_claim_race_key_invalid');
  }
  // A revised title/body or zero-padding must not create another attempt.
  const race = `${parts[1]}-${Number(parts[2])}-${Number(parts[3])}`;
  const series = requireSeries(payload.articleSeries);
  // Existing normal reservations keep their exact hash. Monitoring is unique
  // per race and kind, never per title, content hash, or retry.
  const identity = series === 'normal' ? race : `${race}:independent-watch:${series}`;
  return `refs/tags/note-draft-claim/${createHash('sha256').update(identity).digest('hex')}`;
}

function loadClaimConfig(env = process.env) {
  const repository = String(env.GITHUB_REPOSITORY || '');
  const sha = String(env.NOTE_CLAIM_SHA || env.GITHUB_SHA || '');
  const token = String(env.NOTE_CLAIM_TOKEN || '');
  if (repository !== 'takechanman12250711-oss/chappy-boatrace-ai' || !/^[a-f0-9]{40}$/.test(sha) || !token) {
    throw new Error('note_claim_configuration_missing');
  }
  return { repository, sha, token };
}

async function legacyClaimBlocks(payload, env, request, rootDir) {
  const { repository, token } = loadClaimConfig(env);
  const ref = draftClaimRef({ raceKey: payload.raceKey });
  const options = { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) };
  const lookup = await request(`https://api.github.com/repos/${repository}/git/ref/${ref.slice(5)}`, options);
  if (lookup.status === 404) return false;
  if (lookup.status !== 200) throw new Error(`note_claim_lookup_failed_${lookup.status}`);
  if ((await lookup.json()).ref !== ref) throw new Error('note_claim_lookup_invalid');
  // An old unscoped attempt might itself be a monitoring article. A verified
  // receipt plus its immutable source must disambiguate it before proceeding.
  const tag = ref.slice(10).replace('note-draft-claim/', 'note-published/');
  const response = await request(`https://api.github.com/repos/${repository}/contents/receipt.json?ref=${encodeURIComponent(tag)}`, options);
  if (response.status === 404) return true;
  if (response.status !== 200) throw new Error(`note_legacy_receipt_lookup_failed_${response.status}`);
  try {
    const data = await response.json();
    if (data.encoding !== 'base64') return true;
    const receipt = JSON.parse(Buffer.from(data.content, 'base64').toString('utf8'));
    if (receipt.version !== 'note-publication-receipt-v1' || !isRecordedPrice(receipt.price) ||
        publicationKey(receipt.raceKey) !== publicationKey(payload.raceKey) ||
        !/^https:\/\/note\.com\/great_robin3243\/n\/n[a-f0-9]+$/.test(receipt.url || '') ||
        !Number.isFinite(Date.parse(receipt.publishedAt)) || !Number.isFinite(Date.parse(receipt.verifiedAt)) ||
        Date.parse(receipt.verifiedAt) < Date.parse(receipt.publishedAt) || Date.parse(receipt.verifiedAt) > Date.now() ||
        !/^[a-f0-9]{64}$/.test(receipt.sourceSha256 || '')) return true;
    const file = path.join(rootDir, 'data/note-drafts', receipt.raceKey.slice(0, 8), `${receipt.raceKey}-${receipt.sourceSha256}.json`);
    const bytes = fs.readFileSync(file, 'utf8');
    if (createHash('sha256').update(bytes).digest('hex') !== receipt.sourceSha256) return true;
    const source = JSON.parse(bytes);
    if (source.record?.raceKey !== receipt.raceKey || !Number.isFinite(Date.parse(source.record.deadlineAt)) ||
        Date.parse(receipt.publishedAt) >= Date.parse(source.record.deadlineAt)) return true;
    return seriesOfBundle(source) === requireSeries(payload.articleSeries);
  } catch { return true; }
}

async function preflightDraft(payload, env = process.env, request = fetch, rootDir = process.cwd()) {
  const gate = validateDraftGate(payload);
  if (!gate.ok) return gate;
  if (requireSeries(payload.articleSeries) !== 'normal') requirePublicationGate(payload, rootDir);
  const { repository, token } = loadClaimConfig(env);
  const ref = draftClaimRef(payload);
  const response = await request(`https://api.github.com/repos/${repository}/git/ref/${ref.slice(5)}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(30000)
  });
  if (response.status === 404) {
    if (requireSeries(payload.articleSeries) !== 'normal' && await legacyClaimBlocks(payload, env, request, rootDir)) {
      return { ok: false, reason: 'legacy_attempt_review_required' };
    }
    return validateDraftGate(payload);
  }
  if (response.status !== 200) throw new Error(`note_claim_lookup_failed_${response.status}`);
  const existing = await response.json();
  if (existing.ref !== ref) throw new Error('note_claim_lookup_invalid');
  return { ok: false, reason: 'prior_attempt_review_required' };
}

async function claimDraft(payload, env = process.env, request = fetch) {
  requireDraftGate(payload);
  if (requireSeries(payload.articleSeries) !== 'normal') {
    const gate = await preflightDraft(payload, env, request);
    if (!gate.ok) throw new Error(`note_claim_not_acquired_${gate.reason}`);
  }
  const { repository, sha, token } = loadClaimConfig(env);
  const ref = draftClaimRef(payload);
  // Atomic creation persists across runners/retries. Never delete on failure:
  // the note write may have succeeded even when its response was lost.
  const response = await request(`https://api.github.com/repos/${repository}/git/refs`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ref, sha }),
    signal: AbortSignal.timeout(30000)
  });
  if (response.status !== 201) throw new Error(`note_claim_not_acquired_${response.status}_review_required`);
  const created = await response.json();
  if (created.ref !== ref || created.object?.sha !== sha) throw new Error('note_claim_response_invalid_review_required');
  requireDraftGate(payload);
  console.log(`NOTE_UI_DRAFT_CLAIM=${ref}`);
  return ref;
}

function isEditorUrl(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' && url.hostname === 'editor.note.com';
  } catch {
    return false;
  }
}

// Only fixed categories and scalar observations may leave the readiness gate.
// Do not reuse collectEditorDiagnostics: its URLs/attributes can contain private data.
function logEditorReadinessFailure(page, finalUrl, title, body, editability) {
  try {
    let location = 'invalid';
    try {
      const url = new URL(finalUrl);
      location = url.protocol !== 'https:' ? 'non_https'
        : url.hostname === 'editor.note.com' ? 'editor_https'
          : url.hostname === 'note.com' ? 'note_https' : 'other_https';
    } catch {}
    let frameCountKnown = false;
    let frameCount = 0;
    try {
      const frames = page.frames();
      const count = Array.isArray(frames) ? frames.length : -1;
      if (Number.isSafeInteger(count) && count >= 0) {
        frameCountKnown = true;
        frameCount = count; // Includes the main frame; never read frame URLs.
      }
    } catch {} // A closed page must not replace the original readiness failure.
    console.error(`NOTE_UI_EDITOR_READINESS=${JSON.stringify({
      version: 'note-editor-readiness-v1',
      stage: 'fields',
      location,
      titleFound: Boolean(title),
      bodyFound: Boolean(body),
      titleEditable: editability.title,
      bodyEditable: editability.body,
      frameCountKnown,
      frameCount
    })}`);
  } catch {} // Logging is best-effort; never log diagnostic exception messages.
}

async function ensureEditorReady(page, findVisible) {
  await page.goto(NOTE_EDITOR_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForTimeout(1000);
  if (!isEditorUrl(page.url())) {
    let host = 'unknown';
    try { host = new URL(page.url()).hostname || 'unknown'; } catch {}
    throw new Error(`note_editor_session_not_ready_${host}`);
  }
  const locate = findVisible || require('./note-browserbase-draft-save').waitForVisibleAcrossFrames;
  const title = await locate(page, ['textarea[placeholder*="タイトル"]', 'input[placeholder*="タイトル"]', '[aria-label*="タイトル"]']);
  const body = await locate(page, ['textarea[placeholder*="本文"]', '[data-placeholder*="本文"][contenteditable="true"]', '.ProseMirror[contenteditable="true"]', '[contenteditable="true"][role="textbox"]']);
  const finalUrl = page.url();
  const editability = { title: 'not_checked', body: 'not_checked' };
  const checkEditable = async (field, locator) => {
    let status = 'not_editable';
    const editable = await locator.isEditable().catch(() => { status = 'check_failed'; return false; });
    editability[field] = editable ? 'editable' : status;
    return editable;
  };
  // Preserve the original short-circuit order. Missing fields or a changed host
  // must not trigger extra locator calls, waits, retries, or any article writes.
  if (!isEditorUrl(finalUrl) || !title || !body ||
      !(await checkEditable('title', title)) || !(await checkEditable('body', body))) {
    logEditorReadinessFailure(page, finalUrl, title, body, editability);
    throw new Error('note_editor_fields_not_ready');
  }
  return page.url();
}

async function clickVisibleText(page, texts) {
  for (const text of texts) {
    const roleButton = page.getByRole('button', { name: text, exact: false });
    for (let i = 0; i < await roleButton.count(); i += 1) {
      const item = roleButton.nth(i);
      if (await item.isVisible().catch(() => false)) {
        await item.click();
        return true;
      }
    }

    const textLocator = page.getByText(text, { exact: false });
    for (let i = 0; i < await textLocator.count(); i += 1) {
      const item = textLocator.nth(i);
      if (await item.isVisible().catch(() => false)) {
        await item.click();
        return true;
      }
    }
  }
  return false;
}

async function setPaidPrice(page, price) {
  const { waitForVisibleAcrossFrames } = require('./note-browserbase-draft-save');
  const input = await waitForVisibleAcrossFrames(page, [
    'input#price',
    'input[placeholder*="価格"]',
    'input[aria-label*="価格"]',
    'input[name*="price"]',
    'input[inputmode="numeric"]',
    'input[type="number"]'
  ], 15000);
  if (!input) throw new Error('note_price_input_missing');
  await input.fill(String(price));
  const value = String(await input.inputValue().catch(() => '')).replace(/[^0-9]/g, '');
  if (value !== String(price)) throw new Error('note_price_verification_failed');
}

function paidBoundaryIndex(blocks, start, freeText, paidText) {
  const matches = blocks.map((block, index) => !block.widget && block.text === start ? index : -1).filter(index => index >= 0);
  // note may split a styled heading or add inline markup. Accept a boundary
  // only when both complete sides equal the original audited article.
  if (freeText !== undefined && paidText !== undefined) {
    const normalize = value => String(value).replace(/\s+/g, '');
    const candidates = blocks.flatMap((block, index) => {
      if (!block.widget || block.buttons !== 1) return [];
      const before = blocks.slice(0, index).filter(item => !item.widget).map(item => item.text).join('\n');
      const after = blocks.slice(index + 1).filter(item => !item.widget).map(item => item.text).join('\n');
      return normalize(before) === normalize(freeText) && normalize(after) === normalize(paidText) ? [index] : [];
    });
    // Adjacent empty paragraphs can yield several equivalent markers. The
    // last one is directly before the first nonempty paid content.
    if (candidates.length) return candidates[candidates.length - 1];
    throw new Error('note_paid_boundary_target_not_unique');
  }
  if (matches.length !== 1) throw new Error('note_paid_boundary_target_not_unique');
  const index = matches[0] - 1;
  if (index < 0 || !blocks[index].widget || blocks[index].buttons !== 1) {
    throw new Error('note_paid_boundary_marker_missing');
  }
  return index;
}

async function setPaidBoundary(page, paidText, freeText) {
  if (!(await clickVisibleText(page, ['有料エリア設定', '有料エリア']))) {
    throw new Error('note_paid_area_button_missing');
  }
  await page.waitForTimeout(1000);

  const start = firstPaidParagraph(paidText);
  if (!start) throw new Error('note_paid_start_missing');
  const editor = page.locator('.ProseMirror.paywall-setting[role="textbox"]');
  const readBlocks = () => editor.evaluate(el => Array.from(el.children, child => ({
    text: (child.textContent || '').trim(),
    widget: child.classList.contains('ProseMirror-widget'),
    buttons: child.querySelectorAll('button').length,
    pressed: child.querySelector('button')?.getAttribute('aria-pressed') === 'true'
  })));
  let blocks;
  let index;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    blocks = await readBlocks();
    try {
      index = paidBoundaryIndex(blocks, start, freeText, paidText);
      break;
    } catch (error) {
      if (error.message !== 'note_paid_boundary_target_not_unique' || attempt === 3) {
        console.error(`NOTE_UI_BOUNDARY_DIAGNOSTIC=${JSON.stringify({
          reason: error.message, attempt: attempt + 1, blocks: blocks.length,
          targetIndices: blocks.flatMap((block, i) => !block.widget && block.text === start ? [i] : []),
          markerIndices: blocks.flatMap((block, i) => block.widget && block.buttons === 1 ? [i] : []),
          fullBodyMatches: freeText === undefined ? null :
            blocks.filter(block => !block.widget).map(block => block.text).join('').replace(/\s+/g, '') ===
            `${freeText}${paidText}`.replace(/\s+/g, ''),
          freePrefixIndices: freeText === undefined ? [] : blocks.flatMap((block, i) =>
            block.widget && block.buttons === 1 &&
            blocks.slice(0, i).filter(item => !item.widget).map(item => item.text).join('').replace(/\s+/g, '') ===
            String(freeText).replace(/\s+/g, '') ? [i] : [])
        })}`);
        throw error;
      }
      await page.waitForTimeout(500);
    }
  }
  if (!blocks[index].pressed) {
    await editor.locator(':scope > *').nth(index).getByRole('button', { name: 'ラインをこの場所に変更', exact: true }).click();
  }
  const verified = await readBlocks();
  const selected = paidBoundaryIndex(verified, start, freeText, paidText);
  if (!verified[selected].pressed || verified.filter(block => block.pressed).length !== 1) {
    throw new Error('note_paid_boundary_verification_failed');
  }
}

async function configureFreePublication(page) {
  // A free article has no price or paid area. Require note's own "無料"
  // choice to be the selected one; never leave a paid setting in place.
  const free = page.getByRole('radio', { name: '無料', exact: true });
  // The settings page loads after the "公開に進む" click. count() does not
  // wait, so give the choice time to appear before judging it missing
  // (the paid path's click() already waited the same way).
  const first = typeof free.first === 'function' ? free.first() : free;
  if (typeof first.waitFor === 'function') {
    await first.waitFor({ state: 'attached', timeout: 20000 }).catch(() => {});
  }
  if (await free.count() !== 1) throw new Error('note_free_toggle_missing');
  if (!(await free.isChecked())) await page.getByText('無料', { exact: true }).click();
  if (!(await free.isChecked())) throw new Error('note_free_toggle_not_selected');
  const paid = page.getByRole('radio', { name: '有料', exact: true });
  if (await paid.count() > 0 && await paid.isChecked()) throw new Error('note_paid_toggle_still_selected');
  return { ok: true, price: 0, paidStart: null };
}

function editorNoteId(value, stage) {
  if (!isEditorUrl(value)) return null;
  return new URL(String(value)).pathname.match(new RegExp(`^/notes/(n[a-f0-9]+)/${stage}/?$`))?.[1] || null;
}

async function configurePaidPublication(page, payload) {
  requireDraftGate(payload);
  // The note whose title and body fillDraft just verified.
  const editNoteId = editorNoteId(page.url(), 'edit');
  if (!(await clickVisibleText(page, ['公開に進む', '公開設定']))) {
    throw new Error('note_publish_settings_button_missing');
  }
  await page.waitForTimeout(1000);

  if (isFreePrice(Number(payload.price))) {
    const free = await configureFreePublication(page);
    // A free article has no paid-area preview, so the settings page shows no
    // title heading. Bind it to the editor whose title and body fillDraft
    // verified in this same tab: when the editor URL carried a note id, the
    // settings page must belong to that very id. (If note had not yet moved
    // the editor off /new, the same-tab settings page is the saved draft.)
    // The anonymous public check after the single click still requires the
    // exact title and the whole body before any receipt is written.
    if (typeof page.waitForURL === 'function') {
      await page.waitForURL(url => Boolean(editorNoteId(String(url), 'publish')), { timeout: 20000 }).catch(() => {});
    }
    const publishNoteId = editorNoteId(page.url(), 'publish');
    if (!publishNoteId || (editNoteId && publishNoteId !== editNoteId)) throw new Error('note_free_publish_identity_mismatch');
    console.log(`NOTE_UI_FREE_IDENTITY=${editNoteId ? 'editor-id' : 'same-tab'}`);
    requireDraftGate(payload);
    return { ...free, editNoteId: publishNoteId };
  }
  if (Number(payload.price) !== priceForPresentation(payload.presentationVersion)) {
    throw new Error('publication_price_unverified');
  }
  const price = Number(payload.price);
  await page.getByText('有料', { exact: true }).click();
  if (!(await page.getByRole('radio', { name: '有料', exact: true }).isChecked())) throw new Error('note_paid_toggle_missing');
  requireDraftGate(payload);
  await setPaidPrice(page, price);
  requireDraftGate(payload);
  await setPaidBoundary(page, payload.paidText, payload.freeText);
  return { ok: true, price, paidStart: firstPaidParagraph(payload.paidText) };
}

async function createAuthenticatedPage(browser) {
  // A Browser Use profile is loaded into its existing context. A new incognito
  // context would intentionally omit the saved note cookies.
  const context = browser.contexts()[0];
  if (!context) throw new Error('browser_use_context_missing');
  const page = context.pages()[0] || await context.newPage();
  await ensureEditorReady(page);
  return { context, page };
}

function requirePublicationGate(payload, rootDir = process.cwd(), now = Date.now()) {
  requireDraftGate(payload, now);
  try {
    const verified = require('./note-publication-source').verifyPublicationSource(payload, rootDir, now);
    verifiedPublicationPayloads.set(payload, JSON.stringify(payload));
    return verified;
  } catch (error) {
    // Only our source auditor can mint this in-memory proof. Website text,
    // serialized errors and caller-provided issueCodes are never sufficient.
    if (verifiedPublicationPayloads.get(payload) === JSON.stringify(payload) &&
        error.message === 'publication_content_audit_blocked' &&
        Array.isArray(error.issueCodes) && error.issueCodes.length === 1 &&
        error.issueCodes[0] === 'DEADLINE_TOO_CLOSE') {
      deadlineGuardErrors.set(error, Object.freeze({ identity: expiryIdentity(payload),
        payloadJson: verifiedPublicationPayloads.get(payload), checkedAt: new Date(now).toISOString() }));
    }
    throw error;
  }
}

const deadlineGuardErrors = new WeakMap();
const verifiedPublicationPayloads = new WeakMap();
const preClickDeadlineErrors = new WeakSet();
const cleanedDeadlineErrors = new WeakSet();
function expiryIdentity(payload) {
  return JSON.stringify([payload.publicationKey, payload.sourcePath, payload.sourceSha256,
    payload.deadlineAt, payload.presentationVersion]);
}
function preClickPublicationGate(payload, guard) {
  try { return guard(payload); }
  catch (error) {
    if (deadlineGuardErrors.get(error)?.identity === expiryIdentity(payload)) {
      preClickDeadlineErrors.add(error);
    }
    throw error;
  }
}
async function confirmedExpiredPublication(error, payload, env = process.env, request = fetch) {
  const proof = deadlineGuardErrors.get(error);
  if (!proof || !preClickDeadlineErrors.has(error) || !cleanedDeadlineErrors.has(error) ||
      proof.identity !== expiryIdentity(payload) || proof.payloadJson !== JSON.stringify(payload)) return null;
  deadlineGuardErrors.delete(error); // Consume before any await; failed verification stays fail-closed.
  const { repository, sha, token } = loadClaimConfig(env);
  const ref = draftClaimRef(payload);
  const options = { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(30000) };
  const base = `https://api.github.com/repos/${repository}/git/ref/`;
  const claim = await request(base + ref.slice(5), options);
  if (claim.status !== 200) throw new Error('expired_publication_claim_unverified');
  const saved = await claim.json();
  if (saved.ref !== ref || saved.object?.sha !== sha) throw new Error('expired_publication_claim_mismatch');
  const receipt = await request(base + ref.slice(5).replace('note-draft-claim/', 'note-published/'), options);
  if (receipt.status !== 404) throw new Error('expired_publication_receipt_review_required');
  // Keep the permanent claim; never reopen or automatically delete the draft.
  return Object.freeze({ publicationKey: payload.publicationKey, sourceSha256: payload.sourceSha256,
    claimRef: ref, reason: 'DEADLINE_TOO_CLOSE', checkedAt: proof.checkedAt,
    publishClickAttempted: false, browserCleanupVerified: true, draftState: 'may_remain' });
}

async function preparePublication({ rootDir = process.cwd(), env = process.env, request = fetch, handoff } = {}) {
  const latest = handoff || JSON.parse(fs.readFileSync(path.join(rootDir, 'data/note-publish/latest.json'), 'utf8'));
  if (!Array.isArray(latest.candidates)) throw new Error('publication_candidates_invalid');
  const skipped = [];
  for (const candidate of latest.candidates) {
    let payload;
    try {
      payload = require('./note-publication-source').publicationPayload(candidate.sourcePath, rootDir);
      requirePublicationGate(payload, rootDir);
    } catch (error) {
      skipped.push({ raceKey: candidate.raceKey, articleSeries: candidate.articleSeries || 'normal', reason: error.message, issueCodes: error.issueCodes });
      continue;
    }
    const gate = await preflightDraft(payload, env, request, rootDir);
    if (gate.ok) return { ok: true, payload, skipped };
    skipped.push({ raceKey: payload.raceKey, articleSeries: payload.articleSeries, reason: gate.reason });
  }
  return { ok: false, reason: 'no_eligible_unclaimed_article', skipped };
}

function recoveryReference(payload) {
  return draftClaimRef(payload).replace('note-draft-claim/', 'note-published/');
}

function recoverySourceTime(sourcePath, rootDir = process.cwd()) {
  return require('./note-recovery-presentation.cjs').recoveryIdentity(sourcePath, rootDir).sourceTime;
}

async function recoveryClaimStatus(payload, env = process.env, request = fetch, rootDir = process.cwd()) {
  const { repository, token } = loadClaimConfig(env);
  const claim = draftClaimRef(payload);
  const receipt = recoveryReference(payload);
  const options = { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(30000) };
  const base = `https://api.github.com/repos/${repository}`;
  const [claimResponse, receiptResponse] = await Promise.all([
    request(`${base}/git/ref/${claim.slice(5)}`, options),
    request(`${base}/git/ref/${receipt.slice(5)}`, options)
  ]);
  if (receiptResponse.status === 200) return { ok: false, reason: 'publication_receipt_exists' };
  if (receiptResponse.status !== 404) throw new Error(`publication_receipt_lookup_failed_${receiptResponse.status}`);
  if (claimResponse.status === 404) return { ok: false, reason: 'publication_claim_missing' };
  if (claimResponse.status !== 200) throw new Error(`note_claim_lookup_failed_${claimResponse.status}`);
  const data = await claimResponse.json();
  if (data.ref !== claim || data.object?.type !== 'commit' || !/^[a-f0-9]{40}$/.test(data.object.sha || '')) {
    throw new Error('note_claim_lookup_invalid');
  }
  const { recoveryIdentity, verifyRecoveryPresentation } = require('./note-recovery-presentation.cjs');
  const identity = recoveryIdentity(payload.sourcePath, rootDir);
  for (const key of ['raceKey', 'sourceSha256', 'articleSeries', 'publicationKey']) {
    if (payload[key] !== identity[key]) throw new Error('publication_recovery_claim_identity_mismatch');
  }
  const recoveryEvidence = await verifyRecoveryPresentation(identity, data.object.sha, { base, options, request, rootDir });
  return { ok: true, recoveryEvidence };
}

function requireRecoveryPublicationGate(payload, recoveryEvidence, rootDir = process.cwd()) {
  const { recoveryIdentity, requireRecoveryEvidence } = require('./note-recovery-presentation.cjs');
  const identity = recoveryIdentity(payload.sourcePath, rootDir);
  const presentationVersion = requireRecoveryEvidence(recoveryEvidence, identity);
  requireDraftGate(payload, identity.sourceTime);
  return require('./note-publication-source').verifyPublicationSource(payload, rootDir, identity.sourceTime, { presentationVersion });
}

function loadRecoveryTarget(env = process.env) {
  const sourcePath = String(env.NOTE_RECOVERY_SOURCE_PATH || '').trim();
  const url = String(env.NOTE_RECOVERY_URL || '').trim();
  if (!sourcePath || !url) throw new Error('publication_recovery_target_required');
  if (!/^data\/note-drafts\/(\d{8})\/\1-\d{2}-\d{1,2}-[a-f0-9]{64}\.json$/.test(sourcePath)) {
    throw new Error('publication_recovery_source_invalid');
  }
  const match = /^https:\/\/note\.com\/great_robin3243\/n\/(n[a-f0-9]+)$/.exec(url);
  if (!match) throw new Error('publication_recovery_url_invalid');
  return Object.freeze({ sourcePath, url, noteId: match[1] });
}

async function preparePublicationRecovery({ rootDir = process.cwd(), env = process.env, request = fetch } = {}) {
  // An explicit original and existing URL are required. Never scan the current
  // day's candidates or fall through to an unrelated permanent claim.
  const target = loadRecoveryTarget(env);
  const identity = require('./note-recovery-presentation.cjs').recoveryIdentity(target.sourcePath, rootDir);
  const gate = await recoveryClaimStatus(identity, env, request, rootDir);
  if (!gate.ok) return gate;
  const payload = require('./note-publication-source').publicationPayload(identity.sourcePath, rootDir, identity.sourceTime,
    { presentationVersion: gate.recoveryEvidence.presentationVersion });
  requireRecoveryPublicationGate(payload, gate.recoveryEvidence, rootDir);
  return { ok: true, payload, recoveryOnly: true };
}

async function prepareTransport(mode, options = {}, handlers = {}) {
  if (!['auth', 'draft', 'publish', 'recover'].includes(mode)) throw new Error('unsupported_note_ui_mode');
  if (mode === 'auth') return { ok: true };
  if (mode === 'publish') return (handlers.publish || preparePublication)(options);
  if (mode === 'recover') return (handlers.recover || preparePublicationRecovery)(options);
  return (handlers.draft || preflightDraft)(
    loadHandoff(options.env?.NOTE_IPHONE_HANDOFF || DEFAULT_HANDOFF).payload);
}

function publicArticleUrl(value, noteId) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname === 'note.com' &&
      new RegExp(`^/[^/]+/n/${noteId}/?$`).test(u.pathname) && !u.search ? u.href : null;
  } catch { return null; }
}

async function publishConfiguredArticle(page, payload, paid, guard = requirePublicationGate) {
  preClickPublicationGate(payload, guard);
  const price = priceForPresentation(payload.presentationVersion);
  if (paid?.price !== price || Number(payload.price) !== price) throw new Error('publication_price_unverified');
  const free = isFreePrice(price);
  const publishedDisplayProof = require('./note-publication-source').parsePublishedDisplayProof(payload);
  const noteId = new URL(page.url()).pathname.match(/^\/notes\/(n[a-f0-9]+)\/publish\/?$/)?.[1];
  if (!noteId || !isEditorUrl(page.url())) throw new Error('publication_editor_identity_missing');
  const title = page.getByRole('heading', { name: payload.title, exact: true });
  const titleShown = await title.count() === 1 && await title.isVisible();
  // Paid: the paywall preview shows the title. Free: no preview exists, so the
  // settings page must be the same note whose title and body fillDraft verified.
  if (!titleShown && !(free && paid?.editNoteId === noteId)) throw new Error('publication_title_mismatch');
  if (!free) await verifyPaidBoundaryBeforeClick(page, payload);
  return clickAndVerifyPublication(page, payload, { noteId, price, free, publishedDisplayProof, guard });
}

async function verifyPaidBoundaryBeforeClick(page, payload) {
  const editor = page.locator('.ProseMirror.paywall-setting[role="textbox"]');
  const blocks = await editor.evaluate(el => Array.from(el.children, child => ({
    text: (child.textContent || '').trim(), widget: child.classList.contains('ProseMirror-widget'),
    buttons: child.querySelectorAll('button').length,
    pressed: child.querySelector('button')?.getAttribute('aria-pressed') === 'true'
  })));
  const index = paidBoundaryIndex(blocks, firstPaidParagraph(payload.paidText), payload.freeText, payload.paidText);
  const normalize = value => String(value).replace(/\s+/g, '');
  if (!blocks[index].pressed || blocks.filter(b => b.pressed).length !== 1 ||
      normalize(blocks.filter(b => !b.widget).map(b => b.text).join('\n')) !== normalize(articleBody(payload))) {
    throw new Error('publication_body_or_boundary_mismatch');
  }
}

async function clickAndVerifyPublication(page, payload, { noteId, price, free, publishedDisplayProof, guard }) {
  const submit = page.getByRole('button', { name: '投稿する', exact: true });
  if (await submit.count() !== 1 || !await submit.isVisible() || !await submit.isEnabled()) {
    throw new Error('publication_submit_unavailable');
  }
  preClickPublicationGate(payload, guard);
  console.log('NOTE_UI_PUBLICATION_ATTEMPT=true');
  // Exactly one attempt. A lost response must never cause another click.
  await submit.click();
  let url;
  for (let attempt = 0; attempt < 30 && !url; attempt += 1) {
    url = publicArticleUrl(page.url(), noteId);
    if (!url) {
      const links = await page.locator('a[href]').evaluateAll(elements => elements
        .filter(el => el.getClientRects().length).map(el => el.href));
      url = links.map(value => publicArticleUrl(value, noteId)).find(Boolean);
    }
    if (!url) await page.waitForTimeout(1000);
  }
  if (!url) url = await findPublishedArticleInList(page, noteId);
  if (!url) throw new Error('publication_result_unknown_review_required');
  // Independently confirm the public page without the owner's login context.
  const verification = await page.context().browser().newContext();
  try {
    const publicPage = await verification.newPage();
    const response = await publicPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    if (!response?.ok() || !publicArticleUrl(publicPage.url(), noteId)) throw new Error('publication_public_page_unavailable');
    await publicPage.getByRole('heading', { name: payload.title, exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    if (free) await verifyFreePublicBody(publicPage, payload);
    else {
      await publicPage.getByRole('heading', { name: 'ここから先は', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
      await publicPage.getByRole('button', { name: `¥${price}`, exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    }
    const dates = await publicPage.locator('time[datetime]').evaluateAll(elements => elements.map(el => el.getAttribute('datetime')));
    const publishedAt = dates.find(value => Number.isFinite(Date.parse(value)) &&
      Math.abs(Date.now() - Date.parse(value)) < 10 * 60 * 1000);
    if (!publishedAt) throw new Error('publication_timestamp_unverified_review_required');
    return { version: 'note-publication-receipt-v1', raceKey: payload.raceKey, url,
      articleSeries: payload.articleSeries, publicationKey: payload.publicationKey,
      publishedAt, verifiedAt: new Date().toISOString(), price,
      sourceSha256: payload.sourceSha256, publishedDisplayProof };
  } finally { await verification.close(); }
}

// A free article must show its whole body, word for word, to a reader who is
// not logged in, with no paid area or price button anywhere on the page.
async function verifyFreePublicBody(publicPage, payload) {
  const body = publicPage.locator('.note-common-styles__textnote-body');
  await body.first().waitFor({ state: 'visible', timeout: 15000 });
  if (await body.count() !== 1) throw new Error('publication_free_body_layout_unverified');
  if (await publicPage.getByRole('heading', { name: 'ここから先は', exact: true }).count() !== 0) {
    throw new Error('publication_free_paywall_present');
  }
  if (await publicPage.getByRole('button', { name: /^¥\d/ }).count() !== 0) throw new Error('publication_free_price_present');
  if (!require('./note-editor-content').compareEditorContent(await body.innerText(), articleBody(payload)).equal) {
    throw new Error('publication_free_body_mismatch');
  }
}

async function findPublishedArticleInList(page, noteId) {
  // The completion screen can omit a visible public link even after publication.
  // Read the owner's existing list in a separate tab; never submit again or
  // infer success from a draft preview. The caller still verifies the public
  // page without authentication, including title, paywall, price and timestamp.
  const listing = await page.context().newPage();
  try {
    const response = await listing.goto('https://note.com/notes', { waitUntil: 'domcontentloaded', timeout: 30000 });
    if (!response?.ok() || listing.url() !== 'https://note.com/notes') return null;
    const link = listing.locator(`a[href*="/n/${noteId}"]`).first();
    await link.waitFor({ state: 'visible', timeout: 15000 });
    const links = await listing.locator('a[href]').evaluateAll(elements => elements
      .filter(el => el.getClientRects().length).map(el => el.href));
    const url = links.map(value => publicArticleUrl(value, noteId)).find(Boolean) || null;
    if (url) console.log(`NOTE_UI_PUBLICATION_URL_RECOVERED=${url}`);
    return url;
  } catch {
    return null;
  } finally {
    await listing.close();
  }
}

function recoveryBodyMatches(articleText, payload) {
  // Inspect only the uniquely identified note body, never a page-wide prefix.
  // Preserve every non-empty line, including non-ticket prose and spaces;
  // note's empty paragraphs, CRLF and NBSP are the only normalizations.
  return require('./note-editor-content').compareEditorContent(articleText, articleBody(payload)).equal;
}

function recoveryBodyDiagnostic(actualBody, payload) {
  const { contentLines, compareEditorContent } = require('./note-editor-content');
  const actual = String(actualBody || ''), expected = articleBody(payload);
  const actualLines = contentLines(actual), expectedLines = contentLines(expected);
  const hashLines = lines => createHash('sha256').update(JSON.stringify(lines)).digest('hex');
  let firstMismatch = 0;
  while (firstMismatch < Math.max(actualLines.length, expectedLines.length) &&
    actualLines[firstMismatch] === expectedLines[firstMismatch]) firstMismatch++;
  return { version: 'note-recovery-body-diagnostic-v1',
    presentationVersion: ['readable-v1', 'readable-v2', 'readable-v3', 'readable-v4', 'readable-v5', 'readable-v6', 'readable-v7', 'readable-v8', 'readable-v9', 'readable-v10', 'readable-v11'].includes(payload.presentationVersion)
      ? payload.presentationVersion : 'unknown',
    actualLength: actual.length, expectedLength: expected.length,
    actualLines: actualLines.length, expectedLines: expectedLines.length,
    actualSha256: hashLines(actualLines), expectedSha256: hashLines(expectedLines),
    firstMismatchLine: firstMismatch < Math.max(actualLines.length, expectedLines.length) ? firstMismatch + 1 : null,
    equalsFreeText: compareEditorContent(actual, payload.freeText).equal };
}

async function recoveryAccessDiagnostic(page, payload, target, initialBody, findVisible) {
  const diagnostic = { version: 'note-recovery-access-diagnostic-v1',
    editor: { status: 'target_invalid', httpOk: null, exactUrl: null, titleMatches: null,
      titleEditable: null, bodyEditable: null, body: null },
    tabClose: 'not_opened', publicAfter: { status: 'not_checked', body: null, changedSinceInitial: null } };
  let selected;
  try {
    selected = loadRecoveryTarget({ NOTE_RECOVERY_SOURCE_PATH: target?.sourcePath, NOTE_RECOVERY_URL: target?.url });
    if (selected.sourcePath !== payload.sourcePath || target?.noteId !== selected.noteId) return diagnostic;
  } catch { return diagnostic; }
  let editor;
  const observed = diagnostic.editor;
  try {
    observed.status = 'tab_open_failed';
    editor = await page.context().newPage(); // Reuse the saved profile, never create an anonymous context.
    const editUrl = `https://editor.note.com/notes/${selected.noteId}/edit/`;
    observed.status = 'navigation_failed';
    const response = await editor.goto(editUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    observed.httpOk = Boolean(response?.ok());
    observed.exactUrl = editor.url() === editUrl;
    if (!observed.exactUrl) {
      observed.status = 'unexpected_url';
      try {
        const url = new URL(editor.url());
        if (url.protocol === 'https:' && url.hostname === 'note.com' && url.pathname === '/login') observed.status = 'login_redirect';
      } catch {}
    } else if (!observed.httpOk) observed.status = 'http_error';
    else {
      observed.status = 'field_read_failed';
      const locate = findVisible || require('./note-browserbase-draft-save').waitForVisibleAcrossFrames;
      const title = await locate(editor, ['textarea[placeholder*="タイトル"]']);
      const body = await locate(editor, ['.ProseMirror[contenteditable="true"]']);
      observed.exactUrl = editor.url() === editUrl;
      if (!observed.exactUrl) observed.status = 'unexpected_url';
      else if (!title || !body) observed.status = 'fields_missing';
      else {
        observed.titleMatches = (await title.inputValue()).trim() === payload.title;
        observed.exactUrl = editor.url() === editUrl;
        if (!observed.exactUrl) observed.status = 'unexpected_url';
        else if (!observed.titleMatches) observed.status = 'title_mismatch';
        else {
          observed.titleEditable = await title.isEditable();
          observed.bodyEditable = await body.isEditable();
          observed.exactUrl = editor.url() === editUrl;
          if (!observed.exactUrl) observed.status = 'unexpected_url';
          else if (!observed.titleEditable || !observed.bodyEditable) observed.status = 'fields_not_editable';
          else {
            observed.status = 'body_read_failed';
            const text = await require('./note-editor-content').readEditorContent(body);
            observed.exactUrl = editor.url() === editUrl;
            if (!observed.exactUrl) observed.status = 'unexpected_url';
            else {
              observed.body = recoveryBodyDiagnostic(text, payload);
              observed.status = 'body_observed';
            }
          }
        }
      }
    }
  } catch { /* Only fixed stage/status values leave this diagnostic, never exception text. */ }
  finally {
    if (editor) {
      diagnostic.tabClose = 'failed';
      try { await editor.close(); diagnostic.tabClose = 'closed'; } catch {}
    }
  }
  // Observe the same public tab once more without waits, reloads or interaction.
  // A changed snapshot is evidence of change, not proof of its cause or a receipt.
  const after = diagnostic.publicAfter;
  try {
    after.status = 'unexpected_url';
    if (page.url() !== selected.url) return diagnostic;
    after.status = 'body_read_failed';
    const body = page.locator('.note-common-styles__textnote-body');
    if (await body.count() !== 1) { after.status = 'body_layout_unverified'; return diagnostic; }
    const text = await body.innerText();
    if (page.url() !== selected.url) { after.status = 'unexpected_url'; return diagnostic; }
    after.body = recoveryBodyDiagnostic(text, payload);
    after.changedSinceInitial = !require('./note-editor-content').compareEditorContent(text, initialBody).equal;
    after.status = 'body_observed';
  } catch { /* Keep the original mismatch even when the public tab closed or moved. */ }
  return diagnostic;
}

async function verifyRecoveredPublicPage(page, payload, target, publishedAt) {
  const response = await page.goto(target.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (!response?.ok() || page.url() !== target.url) throw new Error('publication_public_page_unavailable');
  await page.getByRole('heading', { name: payload.title, exact: true }).waitFor({ state: 'visible', timeout: 15000 });
  const price = priceForPresentation(payload.presentationVersion);
  if (isFreePrice(price)) await verifyFreePublicBody(page, payload);
  else {
    await page.getByRole('heading', { name: 'ここから先は', exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    await page.getByRole('button', { name: `¥${price}`, exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    const body = page.locator('.note-common-styles__textnote-body');
    if (await body.count() !== 1) throw new Error('publication_recovery_free_body_layout_unverified');
    if (!require('./note-editor-content').compareEditorContent(await body.innerText(), payload.freeText).equal) {
      throw new Error('publication_recovery_free_body_mismatch');
    }
  }
  const dates = await page.locator('time[datetime]').evaluateAll(elements => elements.map(el => el.getAttribute('datetime')));
  if (dates.length !== 1 || Date.parse(dates[0]) !== Date.parse(publishedAt)) {
    throw new Error('publication_recovery_public_timestamp_mismatch');
  }
}

async function recoverClaimedPublication(page, payload, rootDir = process.cwd(), recoveryEvidence, target) {
  const sourceTime = recoverySourceTime(payload.sourcePath, rootDir);
  requireRecoveryPublicationGate(payload, recoveryEvidence, rootDir);
  const selected = loadRecoveryTarget({ NOTE_RECOVERY_SOURCE_PATH: target?.sourcePath, NOTE_RECOVERY_URL: target?.url });
  if (selected.sourcePath !== payload.sourcePath) throw new Error('publication_recovery_target_mismatch');
  const publishedDisplayProof = require('./note-publication-source').parsePublishedDisplayProof(payload);
  const url = selected.url;
  const readerObserver = require('./note-recovery-reader-observer.cjs').startRecoveryReaderObserver(page, selected);
  try {
    const articleResponse = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    if (!articleResponse?.ok() || page.url() !== url) throw new Error('publication_public_page_unavailable');
    await page.getByRole('heading', { name: payload.title, exact: true }).waitFor({ state: 'visible', timeout: 15000 });
    const body = page.locator('.note-common-styles__textnote-body');
    if (await body.count() !== 1) throw Error('publication_recovery_body_layout_unverified');
    const actualBody = await body.innerText();
    if (!recoveryBodyMatches(actualBody, payload)) {
      // Use only the already-read snapshot. Never emit article text, per-line
      // hashes, DOM or authentication state, or change the original rejection.
      try {
        console.error(`NOTE_UI_RECOVERY_BODY_DIAGNOSTIC=${JSON.stringify(recoveryBodyDiagnostic(actualBody, payload))}`);
      } catch { /* Diagnostics must not hide the original body mismatch. */ }
      try {
        if (require('./note-editor-content').compareEditorContent(actualBody, payload.freeText).equal) {
          console.error(`NOTE_UI_RECOVERY_ACCESS_DIAGNOSTIC=${JSON.stringify(await recoveryAccessDiagnostic(page, payload, selected, actualBody))}`);
        }
      } catch { /* Neither editor access nor a later matching public snapshot can authorize recovery. */ }
      try {
        console.error(`NOTE_UI_RECOVERY_READER_DIAGNOSTIC=${JSON.stringify(readerObserver.stop())}`);
      } catch { /* Reader observation never changes the strict full-body guard. */ }
      throw new Error('publication_recovery_body_mismatch');
    }
    const claimPrice = priceForPresentation(payload.presentationVersion);
    if (Number(payload.price) !== claimPrice) throw new Error('publication_price_unverified');
    if (!isFreePrice(claimPrice)) {
      const articleText = await page.locator('article').innerText();
      if (!String(articleText).replace(/\s+/g, '').includes(`¥${claimPrice}`)) {
        throw new Error('publication_price_unverified');
      }
    }
    const dates = await page.locator('time[datetime]').evaluateAll(elements => elements.map(el => el.getAttribute('datetime')));
    const deadline = Date.parse(payload.deadlineAt);
    const publishedAt = dates.length === 1 && dates.find(value => Number.isFinite(Date.parse(value)) &&
      Date.parse(value) >= sourceTime && Date.parse(value) < deadline && Date.parse(value) <= Date.now());
    if (!publishedAt) throw new Error('publication_timestamp_unverified_review_required');
    // Reading the owner's full body proves the saved paid text; a separate fresh
    // context must also prove the anonymous free boundary, price and same date.
    const verification = await page.context().browser().newContext();
    try {
      await verifyRecoveredPublicPage(await verification.newPage(), payload, selected, publishedAt);
    } finally { await verification.close(); }
    const receipt = { version: 'note-publication-receipt-v1', raceKey: payload.raceKey, url,
      articleSeries: payload.articleSeries, publicationKey: payload.publicationKey,
      publishedAt, verifiedAt: new Date().toISOString(), price: claimPrice,
      sourceSha256: payload.sourceSha256, publishedDisplayProof };
    console.log(`NOTE_UI_PUBLICATION_URL_RECOVERED=${url}`);
    return receipt;
  } finally {
    try { readerObserver.stop(); } catch { /* Cleanup cannot replace the recovery outcome. */ }
  }
}

async function savePublicationReceipt(payload, receipt, env = process.env, request = fetch) {
  const { repository, sha, token } = loadClaimConfig(env);
  const base = `https://api.github.com/repos/${repository}/git`;
  async function post(endpoint, data) {
    const response = await request(`${base}/${endpoint}`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: JSON.stringify(data), signal: AbortSignal.timeout(30000)
    });
    if (response.status !== 201) throw new Error(`publication_receipt_save_failed_${response.status}`);
    return response.json();
  }
  const tree = await post('trees', { tree: [{ path: 'receipt.json', mode: '100644', type: 'blob', content: JSON.stringify(receipt, null, 2) }] });
  if (!/^[a-f0-9]{40}$/.test(tree.sha || '')) throw new Error('publication_receipt_tree_invalid');
  const commit = await post('commits', { message: `Verified note publication ${payload.raceKey}`, tree: tree.sha, parents: [sha] });
  if (!/^[a-f0-9]{40}$/.test(commit.sha || '')) throw new Error('publication_receipt_commit_invalid');
  const ref = draftClaimRef(payload).replace('note-draft-claim/', 'note-published/');
  const result = await post('refs', { ref, sha: commit.sha });
  if (result.ref !== ref || result.object?.sha !== commit.sha) throw new Error('publication_receipt_ref_invalid');
  return ref;
}

async function run({ env = process.env } = {}) {
  const mode = String(env.NOTE_UI_MODE || 'auth').trim().toLowerCase();
  if (!['auth', 'draft', 'publish', 'recover'].includes(mode)) throw new Error('unsupported_note_ui_mode');
  const recoveryOnly = mode === 'recover';
  if (mode !== 'recover' && String(env.NOTE_UI_RECOVERY_ONLY || '').trim() === 'true') {
    throw new Error('explicit_recovery_mode_required');
  }
  const recoveryTarget = recoveryOnly ? loadRecoveryTarget(env) : null;
  // Login check with the runner's own browser. Only the read-only auth mode
  // may use it; every writing mode still goes through the existing route.
  if (String(env.NOTE_UI_BROWSER || '').trim() === 'github') {
    if (mode !== 'auth') throw new Error('direct_login_auth_mode_only');
    return require('./note-direct-login').runDirectAuth({ env, ensureEditorReady });
  }
  // Login check that reuses a saved signed-in state in the runner's own
  // browser. Read-only auth mode only, like the direct login check above.
  if (String(env.NOTE_UI_BROWSER || '').trim() === 'github-state') {
    if (mode !== 'auth') throw new Error('saved_state_auth_mode_only');
    return require('./note-saved-state-auth').runSavedStateAuth({ env, loadStorageState, ensureEditorReady });
  }

  // Invalid/missing credentials and stale handoffs must stop before browser setup.
  const noteBrowser = prepareNoteBrowser(env);
  const draft = mode !== 'auth' ? loadHandoff(env.NOTE_IPHONE_HANDOFF || DEFAULT_HANDOFF) : null;
  if (draft && !recoveryOnly) requireDraftGate(draft.payload);
  if (mode === 'publish' && !recoveryOnly) requirePublicationGate(draft.payload);
  let recoveryEvidence;
  if (recoveryOnly) {
    // A serialized handoff cannot carry trust across processes. Re-read the
    // original claim and immutable code/source before opening any browser.
    if (draft.payload.sourcePath !== recoveryTarget.sourcePath) throw new Error('publication_recovery_target_mismatch');
    const gate = await recoveryClaimStatus(draft.payload, env);
    if (!gate.ok) throw Error(gate.reason);
    recoveryEvidence = gate.recoveryEvidence;
    requireRecoveryPublicationGate(draft.payload, recoveryEvidence);
  }
  const { loadCoverTemplate, attachCoverOrSkip } = require('./note-cover');
  const { renderCover } = require('./note-cover-template');
  const coverTemplate = draft && !recoveryOnly ? loadCoverTemplate(draft.payload) : null;
  const { chromium } = require('playwright');
  // Cover rendering does not need note authentication. Keep the large embedded
  // image/font document off the remote CDP session, then hand only the verified
  // JPEG to the existing authenticated note transport.
  let cover = null;
  if (coverTemplate) {
    const coverBrowser = await chromium.launch({ headless: true });
    try {
      cover = await renderCover(coverBrowser, coverTemplate);
    } finally {
      await coverBrowser.close();
    }
  }
  // Do not reserve a race when local cover generation itself fails, or when
  // the remote browser cannot be started or reached (e.g. Browser Use 402).
  // Neither step touches note, so no article can exist yet; the permanent
  // claim is still taken before the editor is opened or anything is written.
  let browser;
  let failure;
  try {
    browser = await noteBrowser.open(chromium);
    if (draft && !recoveryOnly) await claimDraft(draft.payload, env);
    if (recoveryOnly) {
      const context = browser.contexts()[0];
      if (!context) throw new Error('browser_use_context_missing');
      const page = context.pages()[0] || await context.newPage();
      const receipt = await recoverClaimedPublication(page, draft.payload, process.cwd(), recoveryEvidence, recoveryTarget);
      await savePublicationReceipt(draft.payload, receipt, env);
      console.log(`NOTE_UI_PUBLICATION=${JSON.stringify(receipt)}`);
      console.log('NOTE_UI_PUBLISH_CLICKED=false');
      return receipt;
    }
    const { page } = await createAuthenticatedPage(browser);
    console.log('NOTE_UI_PROFILE_LOADED=true');
    console.log('NOTE_UI_EDITOR_READY=true');

    if (mode === 'auth') {
      console.log('NOTE_UI_DRAFT_FILLED=false');
      console.log('NOTE_UI_PAID_CONFIGURED=false');
      console.log('NOTE_UI_PUBLISH_CLICKED=false');
      return;
    }

    const { absolute, payload } = draft;
    requireDraftGate(payload);

    const { fillDraft } = require('./note-browserbase-draft-save');
    const result = await fillDraft(page, {
      title: String(payload.title).trim(),
      body: articleBody(payload)
    });
    const coverResult = await attachCoverOrSkip(page, cover);
    requireDraftGate(payload);
    console.log(`NOTE_UI_COVER_ATTACHED=${coverResult.attached}`);
    const paid = await configurePaidPublication(page, payload);
    // Read-only and bounded to 3 seconds; it cannot stop or change the article.
    await require('./note-hashtag-observation').observeHashtagField(page);
    if (mode === 'publish') {
      const receipt = await publishConfiguredArticle(page, payload, paid);
      await savePublicationReceipt(payload, receipt, env);
      console.log(`NOTE_UI_PUBLICATION=${JSON.stringify(receipt)}`);
      return receipt;
    }

    console.log('NOTE_UI_DRAFT_FILLED=true');
    console.log(`NOTE_UI_DRAFT_URL=${result.url}`);
    console.log(`NOTE_UI_HANDOFF=${absolute}`);
    console.log(`NOTE_UI_PAID_CONFIGURED=${!isFreePrice(paid.price)}`);
    console.log(`NOTE_UI_PRICE_YEN=${paid.price}`);
    console.log(`NOTE_UI_PAID_START=${paid.paidStart ?? ''}`);
    console.log('NOTE_UI_PUBLISH_CLICKED=false');
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    let closed = true;
    if (browser) await browser.close().catch(() => { closed = false; });
    const stopped = await noteBrowser.stop().catch(() => ({ ok: false }));
    if (!stopped.ok) console.error('NOTE_UI_BROWSER_STOP_FAILED=true');
    if (failure && preClickDeadlineErrors.has(failure)) {
      if (!closed || !stopped.ok) throw new Error('expired_publication_cleanup_unverified');
      cleanedDeadlineErrors.add(failure);
    }
  }
}

if (require.main === module) {
  run().catch((error) => {
    console.error(`NOTE_UI_TRANSPORT_FAILED=${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  confirmedExpiredPublication,
  editorNoteId,
  DEFAULT_HANDOFF,
  EXPECTED_PRICE_YEN,
  NOTE_EDITOR_URL,
  BROWSER_USE_API_URL,
  BROWSER_USE_PROXY_COUNTRY,
  BROWSER_USE_TIMEOUT_MINUTES,
  loadHandoff,
  loadStorageState,
  loadBrowserUseConfig,
  NOTE_UI_ROUTES,
  noteUiRoute,
  prepareNoteBrowser,
  createBrowserUseSession,
  stopBrowserUseSession,
  firstPaidParagraph,
  paidBoundaryIndex,
  setPaidBoundary,
  articleBody,
  validateDraftGate,
  requireDraftGate,
  draftClaimRef,
  claimDraft,
  preflightDraft,
  isEditorUrl,
  ensureEditorReady,
  configurePaidPublication,
  configureFreePublication,
  verifyFreePublicBody,
  createAuthenticatedPage,
  requirePublicationGate,
  preparePublication,
  recoveryReference,
  recoverySourceTime,
  recoveryClaimStatus,
  requireRecoveryPublicationGate,
  loadRecoveryTarget,
  verifyRecoveredPublicPage,
  preparePublicationRecovery,
  prepareTransport,
  findPublishedArticleInList,
  recoverClaimedPublication,
  recoveryBodyMatches,
  recoveryBodyDiagnostic,
  recoveryAccessDiagnostic,
  publishConfiguredArticle,
  savePublicationReceipt,
  run
};
