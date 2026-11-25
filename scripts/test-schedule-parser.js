"use strict";

const assert = require("node:assert/strict");
const { parseRaceHref } = require("../api/_schedule-parser");
const schedule = require("../api/schedule");

const currentOrder = '<tbody><a href="/owpc/pc/race/racelist?hd=20260807&jcd=02&rno=6">出走表</a><span>13:14</span></tbody>';
const legacyOrder = '<tbody><a href="/owpc/pc/race/racelist?rno=6&amp;jcd=02&amp;hd=20260807">出走表</a><span>13:14</span></tbody>';

assert.deepEqual(parseRaceHref(currentOrder), {
  href: "/owpc/pc/race/racelist?hd=20260807&jcd=02&rno=6",
  jcd: "02",
  raceNo: 6,
  date: "20260807"
});
assert.equal(parseRaceHref(legacyOrder).jcd, "02");
assert.equal(parseRaceHref(legacyOrder).raceNo, 6);

const nowMs = Date.parse("2026-08-07T13:00:00+09:00");
const venues = schedule.parseVenues(currentOrder, "20260807", nowMs);
assert.equal(venues.length, 1);
assert.equal(venues[0].jcd, "02");
assert.equal(venues[0].place, "戸田");
assert.equal(venues[0].currentRaceNo, 6);
assert.equal(venues[0].nextDeadline, "13:14");
assert.equal(venues[0].selectable, true);

const preparingOrder = '<tbody><a href="/owpc/pc/race/racelist?hd=20260807&jcd=07&rno=1">出走表</a><span>発売準備中</span></tbody>';
const preparingVenues = schedule.parseVenues(preparingOrder, "20260807", nowMs);
assert.equal(preparingVenues[0].status, "schedule_pending");
assert.equal(preparingVenues[0].selectable, true, "開始前の開催場は場別時刻を確認できる");

const closedOrder = '<tbody><a href="/owpc/pc/race/racelist?hd=20260807&jcd=07&rno=12">出走表</a><span>最終Ｒ発売終了</span></tbody>';
const closedVenues = schedule.parseVenues(closedOrder, "20260807", nowMs);
assert.equal(closedVenues[0].status, "closed");
assert.equal(closedVenues[0].selectable, false);

const expiredVenues = schedule.parseVenues(preparingOrder, "20260807", Date.parse("2026-08-08T00:01:00+09:00"));
assert.equal(expiredVenues[0].status, "closed");
assert.equal(expiredVenues[0].selectable, false, "過去日の時刻未掲載を準備中へ戻さない");


// Exercise the real handler with fake HTTP. A failed schedule remains a failure.
async function checkFetchDiagnostics() {
  const secret = "unit-only-untrusted-cause";
  const nativeFailure = code => new TypeError("fetch failed", { cause: { code, message: secret } });
  const getterCause = {};
  Object.defineProperty(getterCause, "code", { get() { throw new Error(secret); } });
  const cases = [
    { name: "connection cause", error: nativeFailure("UND_ERR_CONNECT_TIMEOUT"), expected: "fetch failed [UND_ERR_CONNECT_TIMEOUT]" },
    { name: "body cause", bodyError: nativeFailure("ECONNRESET"), expected: "fetch failed [ECONNRESET]" },
    { name: "HTTP503", httpStatus: 503, expected: "公式情報取得失敗: 503" },
    { name: "unknown cause", error: nativeFailure(secret), expected: "fetch failed" },
    { name: "code plus arbitrary text", error: nativeFailure("UND_ERR_CONNECT_TIMEOUT " + secret), expected: "fetch failed" },
    { name: "nonstring cause", error: nativeFailure({ toString() { throw new Error(secret); } }), expected: "fetch failed" },
    { name: "throwing cause property", error: new TypeError("fetch failed", { cause: getterCause }), expected: "fetch failed" },
    { name: "ordinary error", error: new Error("unchanged error", { cause: { code: "ECONNRESET" } }), expected: "unchanged error" },
    { name: "successful empty official page", success: true }
  ];
  for (const item of cases) {
    const originalFetch = global.fetch;
    let calls = 0, bodyCalls = 0, status = 200, data;
    global.fetch = async (url, options) => {
      calls += 1;
      assert.equal(url, "https://www.boatrace.jp/owpc/pc/race/index?hd=20260807");
      assert(options.signal, "the existing request timeout is retained");
      if (item.error) throw item.error;
      return { url, ok: !item.httpStatus, status: item.httpStatus || 200, async text() {
        bodyCalls += 1;
        if (item.httpStatus) throw new Error("a failed HTTP response body must not be read");
        if (item.bodyError) throw item.bodyError;
        return "";
      }};
    };
    try {
      const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { data = value; return value; } };
      await schedule({ query: { date: "20260807" } }, res);
      assert.equal(calls, 1, "diagnostics must not add retries: " + item.name);
      if (item.success) {
        assert.equal(status, 200); assert.equal(data.ok, true); assert.equal(data.venueCount, 0);
      } else {
        assert.equal(status, 500); assert.equal(data.ok, false); assert.equal(data.error, item.expected);
        assert.equal(JSON.stringify(data).includes(secret), false, "untrusted cause text must not be returned");
        if (item.httpStatus) assert.equal(bodyCalls, 0);
      }
    } finally { global.fetch = originalFetch; }
  }
  console.log("schedule fetch diagnostics tests passed (9 scenarios)");
}
// A captured index body is evidence of decoded text, never proof of all venues.
async function checkIndexEvidence() {
  const { createHash } = require("node:crypto");
  const RealDate = global.Date;
  const originalFetch = global.fetch;
  const date = "20990108";
  const start = "2099-01-08T03:00:00.000Z";
  const fetchedAt = "2099-01-08T03:00:02.000Z";
  const indexUrl = "https://www.boatrace.jp/owpc/pc/race/index?hd=" + date;
  const body = '<!doctype html>\r\n<!-- 未加工の開催情報 🌊 -->\r\n' +
    '<tbody><a href="/owpc/pc/race/racelist?hd=20990108&jcd=02&rno=6">出走表</a><span>13:14</span></tbody>\r\n' +
    '<tbody><a href="/owpc/pc/race/racelist?hd=20990108&jcd=24&rno=3">出走表</a><span>12:45</span></tbody>\r\n';
  const codes = Array.from({ length: 24 }, (_, index) => String(index + 1).padStart(2, "0"));
  const cache = "public, max-age=0, s-maxage=60, stale-while-revalidate=300";

  async function invoke(query, item) {
    let clock = RealDate.parse(start), calls = 0, bodyCalls = 0, status = 200, data;
    const headers = {}, urls = [];
    class FixtureDate extends RealDate {
      constructor(...args) { super(...(args.length ? args : [clock])); }
      static now() { return clock; }
    }
    global.Date = FixtureDate;
    global.fetch = async (url, options) => {
      calls += 1; urls.push(url);
      assert(options.signal, "the existing request timeout is retained");
      if (item.error) throw item.error;
      return { url, ok: !item.httpStatus, status: item.httpStatus || 200, async text() {
        bodyCalls += 1;
        assert(!item.httpStatus, "an unsuccessful HTTP body must not be read");
        clock += 2000;
        if (item.bodyError) throw item.bodyError;
        return item.body;
      }};
    };
    try {
      const req = Object.freeze({ query: Object.freeze({ ...query }) });
      const res = { setHeader(name, value) { headers[name] = value; },
        status(value) { status = value; return this; }, json(value) { data = value; return value; } };
      await schedule(req, res);
      assert.deepEqual(req.query, query, "the request is unchanged");
      return { status, data, headers, calls, bodyCalls, urls };
    } finally { global.Date = RealDate; global.fetch = originalFetch; }
  }

  const legacyVenues = [
    { jcd: "02", place: "戸田", eventTitle: "", eventGrade: "", eventSession: "",
      currentRaceNo: 6, nextDeadline: "13:14", deadlineAt: "2099-01-08T13:14:00+09:00",
      status: "before_deadline", selectable: true, finalClosed: false },
    { jcd: "24", place: "大村", eventTitle: "", eventGrade: "", eventSession: "",
      currentRaceNo: 3, nextDeadline: "12:45", deadlineAt: "2099-01-08T12:45:00+09:00",
      status: "before_deadline", selectable: true, finalClosed: false }
  ];
  const legacyPayload = { ok: true, source: "boatrace-official", date, today: date, isToday: true,
    checkedAt: start, indexUrl, venueCount: 2, liveVenueCount: 2, hasUpcomingRace: true,
    nextRace: { jcd: "24", place: "大村", raceNo: 3, deadline: "12:45",
      deadlineAt: "2099-01-08T12:45:00+09:00", status: "before_deadline", selectable: true },
    venues: legacyVenues, liveVenues: legacyVenues, selectedVenue: null, warnings: [] };

  const hashes = [];
  for (const text of [body, body + "\r\n "]) {
    const result = await invoke({ date }, { body: text });
    const { indexEvidence, ...legacy } = result.data;
    assert.equal(result.status, 200); assert.deepEqual(legacy, legacyPayload);
    assert.equal(result.headers["Cache-Control"], cache);
    assert.deepEqual(result.urls, [indexUrl]); assert.equal(result.calls, 1); assert.equal(result.bodyCalls, 1);
    assert.ok(indexEvidence, "indexEvidence must accompany the successfully read index text");
    const digest = createHash("sha256").update(text, "utf8").digest("hex");
    assert.deepEqual(indexEvidence, { version: "schedule-index-evidence-v1", status: "captured",
      requestedUrl: indexUrl, requestedDate: date, fetchedAt,
      responseTextSha256: digest, responseTextUtf8Bytes: Buffer.byteLength(text, "utf8"),
      parsedVenueCodes: ["02", "24"], unknownVenueCodes: codes.filter(code => code !== "02" && code !== "24"),
      venueUniverseStatus: "unverified" });
    assert(Buffer.byteLength(text, "utf8") > text.length, "non-ASCII byte counts are exercised");
    assert.equal(JSON.stringify(indexEvidence).includes(text), false, "raw HTML is not added to the response");
    hashes.push(indexEvidence.responseTextSha256);
  }
  assert.notEqual(hashes[0], hashes[1], "changing only unparsed text layout changes the decoded-text digest");

  for (const [text, expectedStatus] of [["", "empty"], [" \r\n\t", "empty"], ["<html>開催情報未掲載</html>", "no-venues-parsed"]]) {
    const result = await invoke({ date }, { body: text });
    const { indexEvidence, ...legacy } = result.data;
    assert.equal(result.status, 200);
    assert.deepEqual(legacy, { ...legacyPayload, venueCount: 0, liveVenueCount: 0,
      hasUpcomingRace: false, nextRace: null, venues: [], liveVenues: [] });
    assert.equal(result.headers["Cache-Control"], cache);
    assert.deepEqual(indexEvidence, { version: "schedule-index-evidence-v1", status: expectedStatus,
      requestedUrl: indexUrl, requestedDate: date, fetchedAt,
      responseTextSha256: createHash("sha256").update(text, "utf8").digest("hex"),
      responseTextUtf8Bytes: Buffer.byteLength(text, "utf8"), parsedVenueCodes: [],
      unknownVenueCodes: codes, venueUniverseStatus: "unverified" });
    assert.deepEqual(result.urls, [indexUrl]); assert.equal(result.calls, 1); assert.equal(result.bodyCalls, 1);
  }

  const single = await invoke({ date, jcd: "03" }, {
    body: "締切予定時刻 12:45 13:00 13:15 13:30 13:45 14:00 14:15 14:30 14:45 15:00 15:15 15:30"
  });
  assert.equal(single.status, 200); assert.equal(single.data.ok, true);
  assert.equal(single.data.selectedVenue.jcd, "03"); assert.equal(single.data.selectedVenue.scheduleAvailable, true);
  assert.equal(single.data.selectedVenue.races.length, 12);
  assert.equal(Object.hasOwn(single.data, "indexEvidence"), false, "a venue-only request did not acquire an index");
  assert.deepEqual(single.urls, ["https://www.boatrace.jp/owpc/pc/race/racelist?rno=1&jcd=03&hd=" + date]);
  assert.equal(single.calls, 1); assert.equal(single.bodyCalls, 1);

  for (const [query, error] of [[{ date: "bad" }, "dateはYYYYMMDD形式で指定してください"],
    [{ date, jcd: "25" }, "jcdは01〜24で指定してください"]]) {
    const result = await invoke(query, {});
    assert.equal(result.status, 400); assert.deepEqual(result.data, { ok: false, error });
    assert.equal(Object.hasOwn(result.data, "indexEvidence"), false); assert.equal(result.calls, 0);
  }
  for (const item of [
    { error: new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }), expected: "fetch failed [ECONNRESET]", bodyCalls: 0 },
    { httpStatus: 503, expected: "公式情報取得失敗: 503", bodyCalls: 0 },
    { bodyError: new TypeError("fetch failed", { cause: { code: "ECONNRESET" } }), expected: "fetch failed [ECONNRESET]", bodyCalls: 1 }
  ]) {
    const result = await invoke({ date }, item);
    assert.equal(result.status, 500); assert.equal(result.data.ok, false); assert.equal(result.data.error, item.expected);
    assert.equal(Object.hasOwn(result.data, "indexEvidence"), false, "failed acquisition cannot fabricate evidence");
    assert.deepEqual(result.urls, [indexUrl]); assert.equal(result.calls, 1); assert.equal(result.bodyCalls, item.bodyCalls);
  }
  console.log("schedule index evidence tests passed (one integrated mock scenario)");
}

// Links from another day cannot become a schedule for the requested day.
async function checkIndexLinkDates() {
  const { createHash } = require("node:crypto");
  const RealDate = global.Date;
  const originalFetch = global.fetch;
  const date = "20990108", checkedAt = "2099-01-08T03:00:00.000Z";
  const indexUrl = "https://www.boatrace.jp/owpc/pc/race/index?hd=" + date;
  const codes = Array.from({ length: 24 }, (_, index) => String(index + 1).padStart(2, "0"));
  const row = (query, text) => '<tbody><a href="/owpc/pc/race/racelist?' + query + '">出走表</a><span>' + text + '</span></tbody>';
  const stale = row("hd=20990107&jcd=07&rno=5", "13:00");
  const future = row("hd=20990109&jcd=02&rno=1", "発売準備中");
  const missing = row("jcd=24&rno=1", "発売準備中");
  const current = row("hd=20990108&jcd=02&rno=6", "13:14");
  const legacy = row("rno=3&amp;jcd=24&amp;hd=20990108", "12:45");
  const expectedVenues = [
    { jcd: "02", place: "戸田", eventTitle: "", eventGrade: "", eventSession: "",
      currentRaceNo: 6, nextDeadline: "13:14", deadlineAt: "2099-01-08T13:14:00+09:00",
      status: "before_deadline", selectable: true, finalClosed: false },
    { jcd: "24", place: "大村", eventTitle: "", eventGrade: "", eventSession: "",
      currentRaceNo: 3, nextDeadline: "12:45", deadlineAt: "2099-01-08T12:45:00+09:00",
      status: "before_deadline", selectable: true, finalClosed: false }
  ];

  class FixtureDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [checkedAt])); }
    static now() { return RealDate.parse(checkedAt); }
  }
  for (const [body, accepted] of [[stale, []], [future, []], [missing, []],
    [future + current + missing + legacy + stale, expectedVenues]]) {
    let calls = 0, bodyCalls = 0, status = 200, data;
    const headers = {};
    global.Date = FixtureDate;
    global.fetch = async (url, options) => {
      calls += 1;
      assert.equal(url, indexUrl, "rejected rows must not cause venue schedule requests");
      assert(options.signal, "the existing timeout remains enabled");
      return { url, ok: true, status: 200, async text() { bodyCalls += 1; return body; } };
    };
    try {
      const req = Object.freeze({ query: Object.freeze({ date }) });
      await schedule(req, { setHeader(name, value) { headers[name] = value; },
        status(value) { status = value; return this; }, json(value) { data = value; return value; } });
      assert.equal(status, 200); assert.equal(data.ok, true);
      assert.deepEqual(data.venues, accepted, "only requested-day links may supply venues and deadlines");
      assert.equal(calls, 1); assert.equal(bodyCalls, 1);
      assert.deepEqual(req.query, { date });
      const parsedVenueCodes = accepted.map(venue => venue.jcd);
      const { indexEvidence, ...payload } = data;
      assert.deepEqual(payload, { ok: true, source: "boatrace-official", date, today: date, isToday: true,
        checkedAt, indexUrl, venueCount: accepted.length, liveVenueCount: accepted.length,
        hasUpcomingRace: Boolean(accepted.length), nextRace: accepted.length ? {
          jcd: "24", place: "大村", raceNo: 3, deadline: "12:45", deadlineAt: "2099-01-08T12:45:00+09:00",
          status: "before_deadline", selectable: true
        } : null, venues: accepted, liveVenues: accepted, selectedVenue: null, warnings: [] });
      assert.deepEqual(indexEvidence, { version: "schedule-index-evidence-v1",
        status: accepted.length ? "captured" : "no-venues-parsed", requestedUrl: indexUrl,
        requestedDate: date, fetchedAt: checkedAt,
        responseTextSha256: createHash("sha256").update(body, "utf8").digest("hex"),
        responseTextUtf8Bytes: Buffer.byteLength(body, "utf8"), parsedVenueCodes,
        unknownVenueCodes: codes.filter(code => !parsedVenueCodes.includes(code)), venueUniverseStatus: "unverified" });
      assert.equal(headers["Cache-Control"], "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
    } finally { global.Date = RealDate; global.fetch = originalFetch; }
  }
  console.log("schedule index link date tests passed (one integrated mock scenario)");
}

// A response from another URL cannot provide this request's official schedule.
async function checkResponseUrls() {
  const { createHash } = require("node:crypto");
  const originalFetch = global.fetch, RealDate = global.Date;
  const date = "20990108", checkedAt = "2099-01-08T03:00:00.000Z";
  const indexUrl = "https://www.boatrace.jp/owpc/pc/race/index?hd=" + date;
  const venueUrl = "https://www.boatrace.jp/owpc/pc/race/racelist?rno=1&jcd=03&hd=" + date;
  const indexBody = '<tbody><a href="/owpc/pc/race/racelist?hd=20990108&jcd=03&rno=1">出走表</a><span>12:45</span></tbody>';
  const preparingBody = indexBody.replace("12:45", "発売準備中");
  const venueBody = "締切予定時刻 12:45 13:00 13:15 13:30 13:45 14:00 14:15 14:30 14:45 15:00 15:15 15:30";
  const mismatch = "公式情報の取得URLが要求と一致しません";
  class FixtureDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [checkedAt])); }
    static now() { return RealDate.parse(checkedAt); }
  }

  async function invoke(query, replies) {
    const calls = [], bodyReads = [], headers = {};
    let status = 200, data;
    global.Date = FixtureDate;
    global.fetch = async (url, options) => {
      const item = replies[calls.length];
      calls.push(url);
      assert.ok(item, "URL validation must not add HTTP calls");
      assert.equal(url, item.requestUrl);
      assert.ok(options.signal, "the existing timeout remains enabled");
      const response = { ok: !item.httpStatus, status: item.httpStatus || 200,
        redirected: Boolean(item.redirected),
        async text() { bodyReads.push(url); return item.body; } };
      if (!item.omitUrl) response.url = Object.hasOwn(item, "finalUrl") ? item.finalUrl : url;
      return response;
    };
    try {
      const req = Object.freeze({ query: Object.freeze({ ...query }) });
      await schedule(req, { setHeader(name, value) { headers[name] = value; },
        status(value) { status = value; return this; }, json(value) { data = value; return value; } });
      assert.deepEqual(req.query, query);
      return { status, data, headers, calls, bodyReads };
    } finally { global.fetch = originalFetch; global.Date = RealDate; }
  }

  const matching = await invoke({ date }, [{ requestUrl: indexUrl, body: indexBody, redirected: true }]);
  assert.equal(matching.status, 200); assert.equal(matching.data.ok, true);
  assert.equal(matching.data.nextRace.jcd, "03"); assert.equal(matching.data.nextRace.deadline, "12:45");
  assert.equal(matching.data.indexEvidence.responseTextSha256, createHash("sha256").update(indexBody, "utf8").digest("hex"));
  assert.equal(matching.data.indexEvidence.venueUniverseStatus, "unverified");
  assert.equal(matching.headers["Cache-Control"], "public, max-age=0, s-maxage=60, stale-while-revalidate=300");
  assert.deepEqual(matching.calls, [indexUrl]); assert.deepEqual(matching.bodyReads, [indexUrl]);

  for (const reply of [
    { finalUrl: indexUrl.replace("www.boatrace.jp", "untrusted.invalid"), redirected: true },
    { finalUrl: indexUrl.replace("/index?", "/raceindex?") },
    { finalUrl: indexUrl.replace(date, "20990107"), redirected: true },
    { omitUrl: true }
  ]) {
    const result = await invoke({ date }, [{ requestUrl: indexUrl, body: indexBody, ...reply }]);
    assert.equal(result.status, 500, "a foreign final URL must not supply the requested index");
    assert.deepEqual(result.data, { ok: false, error: mismatch, name: "Error" });
    assert.deepEqual(result.headers, {});
    assert.deepEqual(result.calls, [indexUrl]); assert.deepEqual(result.bodyReads, []);
  }

  const failedVenue = { jcd: "03", place: "江戸川", sourceUrl: venueUrl, races: [],
    remainingRaces: 0, scheduleAvailable: false, error: mismatch };
  for (const finalUrl of [venueUrl.replace(date, "20990107"), venueUrl.replace("jcd=03", "jcd=04"), venueUrl.replace("rno=1", "rno=2")]) {
    const result = await invoke({ date, jcd: "03" }, [{ requestUrl: venueUrl, finalUrl, body: venueBody }]);
    assert.equal(result.status, 200);
    assert.deepEqual(result.data, { ok: true, source: "boatrace-official", date, today: date, isToday: true,
      checkedAt, venueCount: 1, liveVenueCount: 0, hasUpcomingRace: false, nextRace: null,
      venues: [], liveVenues: [], selectedVenue: failedVenue,
      warnings: [{ jcd: "03", place: "江戸川", error: mismatch }] });
    assert.equal(result.headers["Cache-Control"], "private, no-store, max-age=0");
    assert.deepEqual(result.calls, [venueUrl]); assert.deepEqual(result.bodyReads, []);
  }

  const fallback = await invoke({ date }, [
    { requestUrl: indexUrl, body: preparingBody },
    { requestUrl: venueUrl, finalUrl: venueUrl.replace(date, "20990107"), body: venueBody, redirected: true }
  ]);
  assert.equal(fallback.status, 200); assert.equal(fallback.data.ok, true);
  assert.equal(fallback.data.hasUpcomingRace, false); assert.equal(fallback.data.nextRace, null);
  assert.equal(fallback.data.liveVenueCount, 0); assert.deepEqual(fallback.data.liveVenues, []);
  assert.equal(fallback.data.venues.length, 1);
  assert.equal(fallback.data.venues[0].status, "schedule_pending");
  assert.equal(fallback.data.venues[0].selectable, false);
  assert.equal(fallback.data.venues[0].deadlineAt, "");
  assert.deepEqual(fallback.data.warnings, []);
  assert.equal(fallback.data.indexEvidence.responseTextSha256, createHash("sha256").update(preparingBody, "utf8").digest("hex"));
  assert.deepEqual(fallback.data.indexEvidence.parsedVenueCodes, ["03"]);
  assert.equal(fallback.data.indexEvidence.unknownVenueCodes.length, 23);
  assert.equal(fallback.data.indexEvidence.venueUniverseStatus, "unverified");
  assert.deepEqual(fallback.calls, [indexUrl, venueUrl]); assert.deepEqual(fallback.bodyReads, [indexUrl]);

  const httpFailure = await invoke({ date }, [{ requestUrl: indexUrl, finalUrl: "https://untrusted.invalid/", httpStatus: 503, body: indexBody }]);
  assert.equal(httpFailure.status, 500);
  assert.deepEqual(httpFailure.data, { ok: false, error: "公式情報取得失敗: 503", name: "Error" });
  assert.deepEqual(httpFailure.calls, [indexUrl]); assert.deepEqual(httpFailure.bodyReads, []);
  console.log("schedule response URL tests passed (one integrated mock scenario)");
}

// Unusable deadline slots remain unknown without shifting the known race slots.
async function checkUnknownDeadlines() {
  const { createHash } = require("node:crypto");
  const originalFetch = global.fetch, RealDate = global.Date;
  const date = "20990108", checkedAt = "2099-01-08T03:00:00.000Z";
  const indexUrl = "https://www.boatrace.jp/owpc/pc/race/index?hd=" + date;
  const venueUrl = "https://www.boatrace.jp/owpc/pc/race/racelist?rno=1&jcd=03&hd=" + date;
  const times = ["11:45", "12:00", "12:15", "12:30", "12:45", "13:00", "13:15", "13:30", "13:45", "14:00", "14:15", "14:30"];
  const partialTimes = times.map((time, index) => index === 5 ? "25:00" : time);
  const badTimes = Array.from({ length: 12 }, (_, index) => ["25:00", "12:60", "99:99"][index % 3]);
  const bodyFor = entries => "締切予定時刻 " + entries.join(" ");
  const preparingBody = '<tbody><a href="/owpc/pc/race/racelist?hd=20990108&jcd=03&rno=1">出走表</a><span>発売準備中</span></tbody>';
  const unknown = raceNo => ({ raceNo, deadline: "", deadlineAt: "", status: "unknown", selectable: false });
  const normalRaces = times.map((deadline, index) => ({ raceNo: index + 1, deadline,
    deadlineAt: "2099-01-08T" + deadline + ":00+09:00",
    status: index < 2 ? "closed" : "before_deadline", selectable: index >= 2 }));
  const partialRaces = normalRaces.map((race, index) => index === 5 ? unknown(6) : race);
  const unknownRaces = Array.from({ length: 12 }, (_, index) => unknown(index + 1));
  for (const time of ["25:00", "12:60", "99:99"]) {
    assert.equal(Number.isNaN(RealDate.parse("2099-01-08T" + time + ":00+09:00")), true, "fixture timestamp must be unusable");
  }
  class FixtureDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [checkedAt])); }
    static now() { return RealDate.parse(checkedAt); }
  }

  async function invoke(query, replies) {
    const calls = [], bodyReads = [], headers = {};
    let status = 200, data;
    global.Date = FixtureDate;
    global.fetch = async (url, options) => {
      const item = replies[calls.length]; calls.push(url);
      assert.ok(item, "deadline interpretation must not add HTTP calls");
      assert.equal(url, item.url); assert.ok(options.signal);
      return { url, ok: true, status: 200, async text() { bodyReads.push(url); return item.body; } };
    };
    try {
      const req = Object.freeze({ query: Object.freeze({ ...query }) });
      await schedule(req, { setHeader(name, value) { headers[name] = value; },
        status(value) { status = value; return this; }, json(value) { data = value; return value; } });
      assert.deepEqual(req.query, query);
      assert.equal(status, 200); assert.equal(data.ok, true);
      assert.deepEqual(calls, replies.map(item => item.url)); assert.deepEqual(bodyReads, calls);
      return { data, headers };
    } finally { global.fetch = originalFetch; global.Date = RealDate; }
  }

  function checkDirect(result, races, complete, remainingRaces, next) {
    assert.deepEqual(result.data, { ok: true, source: "boatrace-official", date, today: date, isToday: true,
      checkedAt, venueCount: 1, liveVenueCount: remainingRaces ? 1 : 0,
      hasUpcomingRace: Boolean(next), nextRace: next ? { jcd: "03", place: "江戸川", ...next } : null,
      venues: [], liveVenues: [], selectedVenue: { jcd: "03", place: "江戸川", sourceUrl: venueUrl,
        races, remainingRaces, scheduleAvailable: complete, error: "" }, warnings: [] });
    assert.deepEqual(result.headers, { "Cache-Control": complete
      ? "public, max-age=0, s-maxage=300, stale-while-revalidate=3600" : "private, no-store, max-age=0" });
  }

  const normal = await invoke({ date, jcd: "03" }, [{ url: venueUrl, body: bodyFor(times) }]);
  checkDirect(normal, normalRaces, true, 10, normalRaces[2]);
  const partial = await invoke({ date, jcd: "03" }, [{ url: venueUrl, body: bodyFor(partialTimes) }]);
  assert.deepEqual(partial.data.selectedVenue.races[5], unknown(6), "an unusable deadline is unknown, never proved closed");
  checkDirect(partial, partialRaces, false, 9, normalRaces[2]);
  assert.deepEqual(partial.data.selectedVenue.races.slice(6), normalRaces.slice(6), "later race numbers and known deadlines must not shift");
  const allUnknown = await invoke({ date, jcd: "03" }, [{ url: venueUrl, body: bodyFor(badTimes) }]);
  checkDirect(allUnknown, unknownRaces, false, 0, null);
  assert.equal(allUnknown.data.selectedVenue.races.filter(race => race.status === "closed").length, 0);

  for (const [entries, next] of [[partialTimes, normalRaces[2]], [badTimes, null]]) {
    const result = await invoke({ date }, [{ url: indexUrl, body: preparingBody }, { url: venueUrl, body: bodyFor(entries) }]);
    const expectedVenue = { jcd: "03", place: "江戸川", eventTitle: "", eventGrade: "", eventSession: "",
      currentRaceNo: next ? 3 : 1, nextDeadline: next ? "12:15" : "", deadlineAt: next ? "2099-01-08T12:15:00+09:00" : "",
      status: next ? "before_deadline" : "schedule_pending", selectable: Boolean(next), finalClosed: false };
    const { indexEvidence, ...payload } = result.data;
    assert.deepEqual(payload, { ok: true, source: "boatrace-official", date, today: date, isToday: true, checkedAt,
      indexUrl, venueCount: 1, liveVenueCount: next ? 1 : 0, hasUpcomingRace: Boolean(next),
      nextRace: next ? { jcd: "03", place: "江戸川", raceNo: 3, deadline: "12:15", deadlineAt: "2099-01-08T12:15:00+09:00",
        status: "before_deadline", selectable: true } : null,
      venues: [expectedVenue], liveVenues: next ? [expectedVenue] : [], selectedVenue: null, warnings: [] });
    assert.deepEqual(indexEvidence, { version: "schedule-index-evidence-v1", status: "captured", requestedUrl: indexUrl,
      requestedDate: date, fetchedAt: checkedAt, responseTextSha256: createHash("sha256").update(preparingBody, "utf8").digest("hex"),
      responseTextUtf8Bytes: Buffer.byteLength(preparingBody, "utf8"), parsedVenueCodes: ["03"],
      unknownVenueCodes: Array.from({ length: 24 }, (_, index) => String(index + 1).padStart(2, "0")).filter(code => code !== "03"),
      venueUniverseStatus: "unverified" });
    assert.deepEqual(result.headers, { "Cache-Control": "public, max-age=0, s-maxage=60, stale-while-revalidate=300" });
  }
  console.log("schedule unknown deadline tests passed (one integrated mock scenario)");
}

async function checkIndexUnknownDeadlineFallback() {
  const { createHash } = require("node:crypto");
  const originalFetch = global.fetch, RealDate = global.Date;
  const date = "20990109", checkedAt = "2099-01-09T03:00:00.000Z";
  const indexUrl = hd => "https://www.boatrace.jp/owpc/pc/race/index?hd=" + hd;
  const venueUrl = jcd => "https://www.boatrace.jp/owpc/pc/race/racelist?rno=1&jcd=" + jcd + "&hd=" + date;
  const at = time => "2099-01-09T" + time + ":00+09:00";
  const row = (jcd, rno, time, closed = false, hd = date) => '<tbody><tr><td><a href="/owpc/pc/race/racelist?hd=' + hd + '&jcd=' + jcd + '&rno=' + rno + '">出走表</a></td><td colspan="3">' + time + (closed ? " 最終Ｒ発売終了" : "") + '</td><td class="is-G1">G1</td><td class="is-morning" rowspan="2"></td><td><a href="/owpc/pc/race/raceindex?jcd=' + jcd + '&hd=' + hd + '">検証開催' + jcd + '</a></td></tr></tbody>';
  const venue = (jcd, place, currentRaceNo, nextDeadline, deadlineAt, status, selectable, finalClosed = false) => ({
    jcd, place, eventTitle: "検証開催" + jcd, eventGrade: "G1", eventSession: "morning",
    currentRaceNo, nextDeadline, deadlineAt, status, selectable, finalClosed
  });
  const knownTimes = ["11:45", "12:00", "12:15", "12:30", "12:45", "25:00", "13:15", "13:30", "13:45", "14:00", "14:15", "14:30"];
  const unknownTimes = Array.from({ length: 12 }, (_, index) => ["25:00", "12:60", "99:99"][index % 3]);
  for (const time of ["25:00", "12:60", "99:99"]) {
    assert.equal(Number.isNaN(RealDate.parse(at(time))), true, "index fixture timestamp must be unusable");
  }
  class FixtureDate extends RealDate {
    constructor(...args) { super(...(args.length ? args : [checkedAt])); }
    static now() { return RealDate.parse(checkedAt); }
  }
  let invocations = 0, httpCalls = 0, textReads = 0;

  async function invoke(hd, replies) {
    const calls = [], bodyReads = [], headers = {};
    let status = 200, data;
    invocations += 1; global.Date = FixtureDate;
    global.fetch = async (url, options) => {
      const item = replies[calls.length]; calls.push(url); httpCalls += 1;
      assert.ok(item, "only an eligible missing deadline may add a detail request");
      assert.equal(url, item.url); assert.ok(options.signal);
      return { url, ok: !item.status, status: item.status || 200, async text() {
        assert.equal(item.status, undefined, "failed detail HTTP body must not be read");
        bodyReads.push(url); textReads += 1; return item.body;
      }};
    };
    try {
      const query = Object.freeze({ date: hd }), req = Object.freeze({ query });
      await schedule(req, { setHeader(name, value) { headers[name] = value; },
        status(value) { status = value; return this; }, json(value) { data = value; return value; } });
      assert.deepEqual(req.query, { date: hd }); assert.equal(status, 200); assert.equal(data.ok, true);
      return { data, headers, calls, bodyReads };
    } finally { global.fetch = originalFetch; global.Date = RealDate; }
  }

  function check(result, hd, body, expectedVenues, expectedLiveVenues, expectedNext, replies) {
    const codes = expectedVenues.map(item => item.jcd);
    assert.deepEqual(result.data, { ok: true, source: "boatrace-official", date: hd, today: date, isToday: hd === date,
      checkedAt, indexUrl: indexUrl(hd), indexEvidence: { version: "schedule-index-evidence-v1", status: "captured",
        requestedUrl: indexUrl(hd), requestedDate: hd, fetchedAt: checkedAt,
        responseTextSha256: createHash("sha256").update(body, "utf8").digest("hex"),
        responseTextUtf8Bytes: Buffer.byteLength(body, "utf8"), parsedVenueCodes: codes,
        unknownVenueCodes: Array.from({ length: 24 }, (_, index) => String(index + 1).padStart(2, "0")).filter(code => !codes.includes(code)),
        venueUniverseStatus: "unverified" },
      venueCount: expectedVenues.length, liveVenueCount: expectedLiveVenues.length,
      hasUpcomingRace: Boolean(expectedNext), nextRace: expectedNext,
      venues: expectedVenues, liveVenues: expectedLiveVenues, selectedVenue: null, warnings: [] });
    assert.deepEqual(result.calls, replies.map(item => item.url), "fallback adds no retry or unrelated venue fetch");
    assert.deepEqual(result.bodyReads, replies.filter(item => !item.status).map(item => item.url));
    assert.deepEqual(result.headers, { "Cache-Control": hd === date
      ? "public, max-age=0, s-maxage=60, stale-while-revalidate=300" : "s-maxage=3600, stale-while-revalidate=86400" });
  }

  const mixedBody = row("01", 8, "12:30") + row("02", 5, "11:45") + row("03", 6, "25:00") + row("04", 12, "99:99", true);
  const mixedReplies = [{ url: indexUrl(date), body: mixedBody }, { url: venueUrl("03"), body: "締切予定時刻 " + knownTimes.join(" ") }];
  const mixed = await invoke(date, mixedReplies);
  assert.equal(mixed.data.venues[2].nextDeadline, "12:15", "a nonfinite index deadline must use the existing detail fallback");
  const mixedVenues = [venue("01", "桐生", 8, "12:30", at("12:30"), "before_deadline", true),
    venue("02", "戸田", 5, "11:45", at("11:45"), "schedule_pending", true),
    venue("03", "江戸川", 3, "12:15", at("12:15"), "before_deadline", true),
    venue("04", "平和島", 12, "", "", "closed", false, true)];
  check(mixed, date, mixedBody, mixedVenues, mixedVenues.slice(0, 3), { jcd: "03", place: "江戸川", raceNo: 3,
    deadline: "12:15", deadlineAt: at("12:15"), status: "before_deadline", selectable: true }, mixedReplies);

  const unknownBody = row("05", 7, "12:60");
  const unknownReplies = [{ url: indexUrl(date), body: unknownBody }, { url: venueUrl("05"), body: "締切予定時刻 " + unknownTimes.join(" ") }];
  const unknown = await invoke(date, unknownReplies);
  check(unknown, date, unknownBody, [venue("05", "多摩川", 7, "", "", "schedule_pending", false)], [], null, unknownReplies);

  const failedBody = row("06", 9, "99:99");
  const failedReplies = [{ url: indexUrl(date), body: failedBody }, { url: venueUrl("06"), status: 503 }];
  const failed = await invoke(date, failedReplies);
  check(failed, date, failedBody, [venue("06", "浜名湖", 9, "", "", "schedule_pending", false)], [], null, failedReplies);

  const previousDate = "20990108", expiredBody = row("07", 11, "25:00", false, previousDate);
  const expiredReplies = [{ url: indexUrl(previousDate), body: expiredBody }];
  const expired = await invoke(previousDate, expiredReplies);
  check(expired, previousDate, expiredBody, [venue("07", "蒲郡", 11, "", "", "closed", false)], [], null, expiredReplies);
  assert.equal(invocations, 4); assert.equal(httpCalls, 7); assert.equal(textReads, 6);
  console.log("schedule index unknown deadline fallback tests passed (4 invocations, 7 mock HTTP calls)");
}

checkFetchDiagnostics().then(checkIndexEvidence).then(checkIndexLinkDates).then(checkResponseUrls).then(checkUnknownDeadlines).then(checkIndexUnknownDeadlineFallback).then(() => console.log("schedule parser tests passed")).catch(error => {
  console.error(error); process.exitCode = 1;
});
