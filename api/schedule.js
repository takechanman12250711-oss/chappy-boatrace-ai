// api/schedule.js
// 公式「本日のレース」から開催場を取得し、各場の1R〜12R締切予定時刻を返す。

const { parseRaceHref } = require("./_schedule-parser");
const { createHash } = require("node:crypto");

const OFFICIAL_BASE = "https://www.boatrace.jp";

// Report only known native transport codes; never copy arbitrary cause text.
const FETCH_FAILURE_CAUSE_CODES = new Set([
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "UND_ERR_SOCKET",
  "ECONNRESET", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT",
  "ERR_TLS_CERT_ALTNAME_INVALID", "CERT_HAS_EXPIRED", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"
]);

function scheduleErrorMessage(error) {
  const message = error?.message || String(error);
  if (error?.name !== "TypeError" || message !== "fetch failed") return message;
  let code;
  try { code = error.cause?.code; } catch { return message; }
  return typeof code === "string" && FETCH_FAILURE_CAUSE_CODES.has(code)
    ? `${message} [${code}]`
    : message;
}

const PLACE_NAMES = {
  "01": "桐生", "02": "戸田", "03": "江戸川", "04": "平和島", "05": "多摩川", "06": "浜名湖",
  "07": "蒲郡", "08": "常滑", "09": "津", "10": "三国", "11": "びわこ", "12": "住之江",
  "13": "尼崎", "14": "鳴門", "15": "丸亀", "16": "児島", "17": "宮島", "18": "徳山",
  "19": "下関", "20": "若松", "21": "芦屋", "22": "福岡", "23": "唐津", "24": "大村"
};

function decodeHtml(value) {
  return String(value || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#([0-9]+);/g, (_, code) => String.fromCharCode(Number(code)));
}

function stripHtml(html) {
  return decodeHtml(
    String(html || "")
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  ).replace(/\s+/g, " ").trim();
}

function getJstDateText(date = new Date()) {
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const byType = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return byType.year + byType.month + byType.day;
}

function createDeadlineAt(date, time) {
  return `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${time}:00+09:00`;
}

function parseEventSession(block) {
  // The official index has a dedicated timeband cell immediately before the
  // event-title cell. Read that daily value, rather than the venue's usual hours.
  const cells = [...String(block || "").matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
  const eventIndex = cells.findIndex(cell => /href=["'][^"']*\/race\/raceindex\?/i.test(cell[2]));
  if (eventIndex < 1) return "";
  const cell = cells[eventIndex - 1];
  // Official columns: venue 1, progress/vote 2–4, grade 5, timeband 6,
  // event title 7. Closed rows merge columns 2–4 with colspan="3".
  const columnSpans = cells.map(value => Number(value[1].match(/\bcolspan\s*=\s*["'](\d+)["']/i)?.[1] || 1));
  const precedingColumns = columnSpans.slice(0, eventIndex - 1).reduce((sum, span) => sum + span, 0);
  if (precedingColumns !== 5 || columnSpans[eventIndex - 1] !== 1 ||
      !/\browspan\s*=\s*["']2["']/i.test(cell[1]) || cell[2].trim() !== "") return "";
  const classMatch = cell[1].match(/\bclass\s*=\s*["']([^"']*)["']/i);
  const classes = String(classMatch?.[1] || "").trim().split(/\s+/).filter(Boolean);
  const sessions = {
    "is-morning": "morning",
    "is-summer": "summer",
    "is-nighter": "night",
    "is-midnight": "midnight"
  };
  const matches = classes.filter(name => Object.hasOwn(sessions, name));
  if (classes.length === 1 && matches.length === 1) return sessions[matches[0]];
  // An empty official timeband cell denotes daytime. Missing/changed markup
  // and unknown classes remain unknown; do not infer daytime from venue name.
  return classes.length === 0 && cell[2].trim() === "" ? "day" : "";
}

function parseVenues(indexHtml, date, nowMs) {
  const venues = [];
  const seen = new Set();
  const blocks = String(indexHtml || "").match(/<tbody[\s\S]*?<\/tbody>/gi) || [];

  blocks.forEach(block => {
    const raceLink = parseRaceHref(block);
    if (!raceLink || raceLink.date !== date) return;

    const jcd = raceLink.jcd;
    if (seen.has(jcd)) return;
    seen.add(jcd);

    const text = stripHtml(block);
    const gradeMatch = block.match(/\bis-(SG|PG1|G1|G2|G3|ippan)b?\b/i);
    const gradeKey = gradeMatch ? String(gradeMatch[1]) : "";
    const eventGrade = gradeKey.toLowerCase() === "ippan" ? "一般" : gradeKey.toUpperCase();

    const eventMatch = block.match(/raceindex\?[^"']*hd=\d{8}[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
    const eventTitle = eventMatch ? stripHtml(eventMatch[1]) : "";
    const timeMatch = text.match(/\b(\d{1,2}:\d{2})\b/);
    const nextDeadline = timeMatch ? timeMatch[1] : "";
    const deadlineAt = nextDeadline ? createDeadlineAt(date, nextDeadline) : "";
    const deadlineMs = deadlineAt ? Date.parse(deadlineAt) : NaN;
    const finalClosed = text.includes("最終Ｒ発売終了") || text.includes("最終R発売終了");
    const isBeforeDeadline = !finalClosed && Number.isFinite(deadlineMs) && deadlineMs > nowMs;
    const raceDayEndMs = Date.parse(createDeadlineAt(date, "23:59"));
    const dateEnded = Number.isFinite(raceDayEndMs) && raceDayEndMs <= nowMs;
    const selectable = !finalClosed && !dateEnded;

    venues.push({
      jcd,
      place: PLACE_NAMES[jcd] || jcd,
      eventTitle,
      eventGrade,
      eventSession: parseEventSession(block),
      currentRaceNo: raceLink.raceNo,
      nextDeadline: Number.isFinite(deadlineMs) ? nextDeadline : "",
      deadlineAt: Number.isFinite(deadlineMs) ? deadlineAt : "",
      status: finalClosed || dateEnded ? "closed" : isBeforeDeadline ? "before_deadline" : "schedule_pending",
      selectable,
      finalClosed
    });
  });

  return venues;
}

function parseDeadlineTimes(raceHtml) {
  const text = stripHtml(raceHtml);
  const match = text.match(/締切予定時刻\s+((?:\d{1,2}:\d{2}\s*){1,12})/);
  if (!match) return [];
  return (match[1].match(/\d{1,2}:\d{2}/g) || []).slice(0, 12);
}

async function fetchOfficial(url) {
  const response = await fetch(url, {
    headers: { "user-agent": "Mozilla/5.0 ChappyBoatRaceAI/1.0" },
    signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error(`公式情報取得失敗: ${response.status}`);
  if (response.url !== url) throw new Error("公式情報の取得URLが要求と一致しません");
  return response.text();
}

async function loadVenueSchedule(venue, date, nowMs) {
  const sourceUrl = `${OFFICIAL_BASE}/owpc/pc/race/racelist?rno=1&jcd=${venue.jcd}&hd=${date}`;
  try {
    const html = await fetchOfficial(sourceUrl);
    const deadlineTimes = parseDeadlineTimes(html);
    const races = Array.from({ length: 12 }, (_, index) => {
      const raceNo = index + 1;
      const deadline = deadlineTimes[index] || "";
      if (!deadline) return { raceNo, deadline: "", deadlineAt: "", status: "unknown", selectable: false };
      const deadlineAt = createDeadlineAt(date, deadline);
      const deadlineMs = Date.parse(deadlineAt);
      if (!Number.isFinite(deadlineMs)) return { raceNo, deadline: "", deadlineAt: "", status: "unknown", selectable: false };
      const isBeforeDeadline = Number.isFinite(deadlineMs) && deadlineMs > nowMs;
      return {
        raceNo,
        deadline,
        deadlineAt,
        status: isBeforeDeadline ? "before_deadline" : "closed",
        selectable: isBeforeDeadline
      };
    });
    return {
      ...venue,
      sourceUrl,
      races,
      remainingRaces: races.filter(race => race.selectable).length,
      scheduleAvailable: deadlineTimes.length === 12 && races.every(race => race.status !== "unknown"),
      error: ""
    };
  } catch (error) {
    return {
      ...venue,
      sourceUrl,
      races: [],
      remainingRaces: 0,
      scheduleAvailable: false,
      error: error?.message || String(error)
    };
  }
}

async function resolveMissingDeadlines(venues, date, nowMs) {
  return Promise.all(venues.map(async venue => {
    if (!venue.selectable || venue.deadlineAt) return venue;
    const detailed = await loadVenueSchedule(venue, date, nowMs);
    const nextRace = detailed.races.find(race => race.selectable) || null;
    if (!nextRace) {
      return {
        ...venue,
        selectable: false,
        status: "schedule_pending"
      };
    }
    return {
      ...venue,
      currentRaceNo: nextRace.raceNo,
      nextDeadline: nextRace.deadline,
      deadlineAt: nextRace.deadlineAt,
      status: "before_deadline",
      selectable: true
    };
  }));
}

async function handler(req, res) {
  try {
    const requestedDate = String(req.query?.date || "");
    const requestedJcd = String(req.query?.jcd || "");
    const date = requestedDate || getJstDateText();

    if (!/^\d{8}$/.test(date)) {
      return res.status(400).json({ ok: false, error: "dateはYYYYMMDD形式で指定してください" });
    }
    if (requestedJcd && !/^(0[1-9]|1[0-9]|2[0-4])$/.test(requestedJcd)) {
      return res.status(400).json({ ok: false, error: "jcdは01〜24で指定してください" });
    }

    const now = new Date();
    const nowMs = now.getTime();
    const today = getJstDateText(now);

    if (requestedJcd) {
      const selectedVenue = await loadVenueSchedule({
        jcd: requestedJcd,
        place: PLACE_NAMES[requestedJcd] || requestedJcd
      }, date, nowMs);
      const nextRace = selectedVenue.races.find(race => race.selectable) || null;
      const warnings = selectedVenue.error ? [{
        jcd: selectedVenue.jcd,
        place: selectedVenue.place,
        error: selectedVenue.error
      }] : [];

      res.setHeader(
        "Cache-Control",
        selectedVenue.scheduleAvailable && !selectedVenue.error
          ? date === today
            ? "public, max-age=0, s-maxage=300, stale-while-revalidate=3600"
            : "s-maxage=3600, stale-while-revalidate=86400"
          : "private, no-store, max-age=0"
      );

      return res.status(200).json({
        ok: true,
        source: "boatrace-official",
        date,
        today,
        isToday: date === today,
        checkedAt: now.toISOString(),
        venueCount: 1,
        liveVenueCount: selectedVenue.remainingRaces > 0 ? 1 : 0,
        hasUpcomingRace: Boolean(nextRace),
        nextRace: nextRace ? { jcd: selectedVenue.jcd, place: selectedVenue.place, ...nextRace } : null,
        venues: [],
        liveVenues: [],
        selectedVenue,
        warnings
      });
    }

    const indexUrl = `${OFFICIAL_BASE}/owpc/pc/race/index?hd=${date}`;
    const indexHtml = await fetchOfficial(indexUrl);
    const indexFetchedAt = new Date().toISOString();
    const parsedVenues = parseVenues(indexHtml, date, nowMs);
    const parsedVenueCodes = parsedVenues.map(venue => venue.jcd);
    const venues = await resolveMissingDeadlines(parsedVenues, date, nowMs);
    const liveVenues = venues.filter(venue => venue.selectable && venue.deadlineAt);
    const nextRace = liveVenues
      .filter(venue => venue.status === "before_deadline")
      .map(venue => ({
        jcd: venue.jcd,
        place: venue.place,
        raceNo: venue.currentRaceNo,
        deadline: venue.nextDeadline,
        deadlineAt: venue.deadlineAt,
        status: venue.status,
        selectable: venue.selectable
      }))
      .sort((a, b) => Date.parse(a.deadlineAt) - Date.parse(b.deadlineAt))[0] || null;

    res.setHeader(
      "Cache-Control",
      date === today
        ? "public, max-age=0, s-maxage=60, stale-while-revalidate=300"
        : "s-maxage=3600, stale-while-revalidate=86400"
    );

    return res.status(200).json({
      ok: true,
      source: "boatrace-official",
      date,
      today,
      isToday: date === today,
      checkedAt: now.toISOString(),
      indexUrl,
      // Hash decoded response.text as UTF-8; this is not wire-byte or venue-universe authentication.
      indexEvidence: {
        version: "schedule-index-evidence-v1",
        status: !indexHtml.trim() ? "empty" : parsedVenueCodes.length ? "captured" : "no-venues-parsed",
        requestedUrl: indexUrl,
        requestedDate: date,
        fetchedAt: indexFetchedAt,
        responseTextSha256: createHash("sha256").update(indexHtml, "utf8").digest("hex"),
        responseTextUtf8Bytes: Buffer.byteLength(indexHtml, "utf8"),
        parsedVenueCodes,
        unknownVenueCodes: Object.keys(PLACE_NAMES).sort().filter(code => !parsedVenueCodes.includes(code)),
        venueUniverseStatus: "unverified"
      },
      venueCount: venues.length,
      liveVenueCount: liveVenues.length,
      hasUpcomingRace: Boolean(nextRace),
      nextRace,
      venues,
      liveVenues,
      selectedVenue: null,
      warnings: []
    });
  } catch (error) {
    return res.status(500).json({
      ok: false,
      error: scheduleErrorMessage(error),
      name: error?.name || "Error"
    });
  }
}

module.exports = handler;
module.exports.parseVenues = parseVenues;
module.exports.parseEventSession = parseEventSession;
module.exports.parseDeadlineTimes = parseDeadlineTimes;
module.exports.createDeadlineAt = createDeadlineAt;
module.exports.resolveMissingDeadlines = resolveMissingDeadlines;
