(function (root) {
  "use strict";

  const DATA_ROOT = "data/predictions";
  const SUMMARY_ROOT = `${DATA_ROOT}/summaries`;
  const dateDataPromises = new Map();

  function jstDate(now = new Date()) {
    return new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(now).replaceAll("-", "");
  }

  function number(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function text(value, fallback = "-") {
    return value === null || value === undefined || value === ""
      ? fallback
      : String(value);
  }

  function latest(items, key) {
    return [...(Array.isArray(items) ? items : [])].sort((a, b) =>
      Date.parse(b?.[key] || 0) - Date.parse(a?.[key] || 0)
    )[0] || null;
  }

  async function fetchJson(url, cache) {
    const response = await fetch(url, { cache });
    if (!response.ok) {
      const error = new Error(`HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }

  function loadDateData(date, options = {}) {
    const key = String(date || "");
    const force = options.force === true;

    if (!force && dateDataPromises.has(key)) {
      return dateDataPromises.get(key);
    }

    const request = fetchJson(
      `${SUMMARY_ROOT}/${key}.json?v=1`,
      force ? "reload" : "default"
    ).catch(error => {
      if (error?.status !== 404) throw error;
      return fetchJson(
        `${DATA_ROOT}/${key}.json`,
        force ? "reload" : "default"
      );
    });

    dateDataPromises.set(key, request);
    request.catch(() => {
      if (dateDataPromises.get(key) === request) {
        dateDataPromises.delete(key);
      }
    });
    return request;
  }

  function ticketLabel(item) {
    return text(
      item?.ticket || item?.bet || item?.mark || item?.combination,
      "買い目未取得"
    );
  }

  function parseNoteDraft(markdown, fallbackTitle = "") {
    const source = text(markdown, "").replace(/^\uFEFF/, "").trim();
    const match = source.match(/^#\s+(.+?)(?:\r?\n|$)/);
    const title = match ? match[1].trim() : text(fallbackTitle, "");
    const body = match ? source.slice(match[0].length).trim() : source;
    return { title, body };
  }

  function buildNotePackage(draft) {
    const title = text(draft?.title, "");
    const body = text(draft?.body, "");
    return [
      title ? `# ${title}` : "",
      body
    ].filter(Boolean).join("\n\n");
  }

  function buildViewModel(data) {
    const run = latest(data?.runs, "checkedAt");
    const saved = latest(data?.predictions, "selectedAt");
    const best = run?.best || null;
    const threshold = number(run?.threshold, 70);
    const score = number(best?.score, 0);
    const scoreType = text(best?.type, "評価");
    const scoreDetails = best?.evaluation?.[
      scoreType === "波乱" ? "manshu" : "honmei"
    ] || null;
    const compared = Array.isArray(run?.compared) ? run.compared : [];
    const venues = new Set(compared.map(item => item?.jcd).filter(Boolean)).size;
    const tickets = Array.isArray(saved?.prediction?.practicalTickets)
      ? saved.prediction.practicalTickets.slice(0, 10)
      : [];

    return {
      run,
      saved,
      best,
      threshold,
      score,
      scoreType,
      scoreDetails,
      venues,
      races: compared.length,
      tickets,
      gap: Math.max(0, threshold - score)
    };
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      buildViewModel,
      jstDate,
      ticketLabel,
      parseNoteDraft,
      buildNotePackage,
      loadDateData
    };
  }
  root.ChappyAutoSelection = Object.freeze({ loadDateData });
})(typeof window !== "undefined" ? window : globalThis);
