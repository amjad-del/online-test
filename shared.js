/**
 * Craft Tech Online Quiz – Shared Utilities, Storage, Ranking & Result Transport
 */
(function (global) {
  "use strict";

  const STORAGE_KEYS = {
    ACTIVE_SESSION: "crafttech_quiz_active_session_v1",
    COMPLETED_MAP: "crafttech_quiz_completed_emails_v1",
    DEVICE_COMPLETED: "crafttech_quiz_device_completed_v1",
    ORGANIZER_RECORDS: "crafttech_organizer_records_v1",
    ORGANIZER_WEBHOOK: "crafttech_organizer_webhook_v1",
    ORGANIZER_DEPLOY_URL: "crafttech_organizer_deploy_url_v1"
  };

  function sanitizeEmail(email) {
    return String(email || "").trim().toLowerCase();
  }

  function sanitizeName(name) {
    return String(name || "").trim().replace(/\s+/g, " ");
  }

  function isValidName(name) {
    const clean = sanitizeName(name);
    return clean.length >= 2 && clean.length <= 80 && /[a-zA-Z]/.test(clean);
  }

  function isValidEmail(email) {
    const clean = sanitizeEmail(email);
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && clean.length <= 120;
  }

  function formatDuration(totalSeconds) {
    const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return mins + "m " + String(rem).padStart(2, "0") + "s";
  }

  function formatClock(totalSeconds) {
    const sec = Math.max(0, Math.ceil(Number(totalSeconds) || 0));
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return String(mins).padStart(2, "0") + ":" + String(rem).padStart(2, "0");
  }

  function formatTimestamp(isoOrMs) {
    if (!isoOrMs) return "—";
    const d = new Date(isoOrMs);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }

  function fnv1aHex(str) {
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
  }

  function toBase64Url(text) {
    const bytes = new TextEncoder().encode(text);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function fromBase64Url(b64) {
    const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }

  /**
   * Compact tamper-evident result token: CTQ1:<base64url>.<fnv1a>
   */
  function encodeResultCode(record) {
    const compact = {
      v: 1,
      n: record.name,
      e: record.email,
      s: record.score,
      t: record.totalQuestions,
      c: record.correct,
      w: record.incorrect,
      u: record.unanswered,
      d: record.completionTimeSec,
      at: record.submittedAt
    };
    const json = JSON.stringify(compact);
    const payload = toBase64Url(json);
    const sig = fnv1aHex(payload + "|crafttech2026");
    return "CTQ1:" + payload + "." + sig;
  }

  function decodeResultCode(token) {
    const match = String(token || "").trim().match(/^CTQ1:([A-Za-z0-9_-]+)\.([0-9a-f]{8})$/);
    if (!match) return null;
    const payload = match[1];
    const sig = match[2];
    if (fnv1aHex(payload + "|crafttech2026") !== sig) return null;
    try {
      const parsed = JSON.parse(fromBase64Url(payload));
      if (!parsed || typeof parsed.e !== "string" || typeof parsed.s !== "number") return null;
      return normalizeRecord({
        name: parsed.n,
        email: parsed.e,
        score: parsed.s,
        totalQuestions: parsed.t || 50,
        correct: parsed.c,
        incorrect: parsed.w,
        unanswered: parsed.u,
        completionTimeSec: parsed.d,
        submittedAt: parsed.at,
        source: "Imported Code"
      });
    } catch (_) {
      return null;
    }
  }

  function extractResultCodesFromText(text) {
    const matches = String(text || "").match(/CTQ1:[A-Za-z0-9_-]+\.[0-9a-f]{8}/g) || [];
    const records = [];
    for (const m of matches) {
      const decoded = decodeResultCode(m);
      if (decoded) records.push(decoded);
    }
    return records;
  }

  function normalizeRecord(raw) {
    if (!raw || !raw.email) return null;
    const totalQuestions = Number(raw.totalQuestions) || 50;
    const correct = Number(raw.correct ?? raw.score) || 0;
    const incorrect = Number(raw.incorrect) || 0;
    const unanswered = Number(raw.unanswered ?? Math.max(0, totalQuestions - correct - incorrect)) || 0;
    const score = Number(raw.score ?? correct) || 0;
    const completionTimeSec = Math.max(0, Math.round(Number(raw.completionTimeSec) || 0));
    return {
      name: sanitizeName(raw.name || "Unknown Student"),
      email: sanitizeEmail(raw.email),
      score,
      totalQuestions,
      correct,
      incorrect,
      unanswered,
      completionTimeSec,
      submittedAt: raw.submittedAt || new Date().toISOString(),
      source: raw.source || "Recorded"
    };
  }

  function mergeRecords(existingList, incomingList) {
    const map = new Map();
    for (const item of existingList || []) {
      const norm = normalizeRecord(item);
      if (norm) map.set(norm.email, norm);
    }
    for (const item of incomingList || []) {
      const norm = normalizeRecord(item);
      if (!norm) continue;
      const prev = map.get(norm.email);
      if (!prev) {
        map.set(norm.email, norm);
      } else {
        // Keep earliest valid submission to avoid overwrites; upgrade source label if Live Sheet
        if (norm.source === "Live Sheet" && prev.source !== "Live Sheet") {
          map.set(norm.email, Object.assign({}, prev, { source: "Live Sheet" }));
        }
      }
    }
    return Array.from(map.values());
  }

  /**
   * Sort rules:
   * 1. Highest score wins
   * 2. Shortest completion time wins
   * 3. Earliest submission timestamp for stable ordering
   */
  function rankSubmissions(records) {
    return [...(records || [])].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (a.completionTimeSec !== b.completionTimeSec) return a.completionTimeSec - b.completionTimeSec;
      return new Date(a.submittedAt).getTime() - new Date(b.submittedAt).getTime();
    });
  }

  function evaluateWinner(rankedRecords) {
    if (!rankedRecords || rankedRecords.length === 0) {
      return { status: "none", winner: null, tiedCandidates: [] };
    }
    const top = rankedRecords[0];
    const tied = rankedRecords.filter(
      (r) => r.score === top.score && r.completionTimeSec === top.completionTimeSec
    );
    if (tied.length > 1) {
      return {
        status: "tie",
        winner: null,
        tiedCandidates: tied,
        topScore: top.score,
        topTimeSec: top.completionTimeSec
      };
    }
    return {
      status: "winner",
      winner: top,
      tiedCandidates: []
    };
  }

  function isValidWebhookUrl(url) {
    if (!url) return false;
    try {
      const u = new URL(url.trim());
      return u.protocol === "https:" || u.protocol === "http:";
    } catch (_) {
      return false;
    }
  }

  function resolveCollectorUrl() {
    try {
      const params = new URLSearchParams(window.location.search);
      const collectParam = params.get("collect");
      if (collectParam) {
        const decoded = collectParam.startsWith("http") ? collectParam : fromBase64Url(collectParam);
        if (isValidWebhookUrl(decoded)) return decoded.trim();
      }
    } catch (_) {
      // Ignore malformed param
    }
    const stored = localStorage.getItem(STORAGE_KEYS.ORGANIZER_WEBHOOK) || "";
    if (isValidWebhookUrl(stored)) return stored.trim();
    const cfg = (global.CRAFT_TECH_CONFIG && global.CRAFT_TECH_CONFIG.COLLECTOR_WEBHOOK_URL) || "";
    return isValidWebhookUrl(cfg) ? cfg.trim() : "";
  }

  async function submitResultToWebhook(webhookUrl, record) {
    if (!isValidWebhookUrl(webhookUrl)) {
      return { ok: false, reason: "no_webhook" };
    }
    const payload = JSON.stringify({
      action: "submit",
      name: record.name,
      email: record.email,
      score: record.score,
      totalQuestions: record.totalQuestions,
      correct: record.correct,
      incorrect: record.incorrect,
      unanswered: record.unanswered,
      completionTimeSec: record.completionTimeSec,
      completionTimeFormatted: formatDuration(record.completionTimeSec),
      submittedAt: record.submittedAt
    });

    try {
      // text/plain avoids CORS preflight on Google Apps Script web apps
      const res = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: payload,
        redirect: "follow"
      });
      if (res.ok) {
        return { ok: true, mode: "cors" };
      }
    } catch (_) {
      // Fallback for endpoints that redirect without CORS headers on POST response
    }

    try {
      await fetch(webhookUrl, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: payload
      });
      return { ok: true, mode: "no-cors" };
    } catch (err) {
      return { ok: false, reason: err && err.message ? err.message : "network_error" };
    }
  }

  async function fetchResultsFromWebhook(webhookUrl) {
    if (!isValidWebhookUrl(webhookUrl)) {
      throw new Error("Please enter a valid Google Apps Script Web App URL.");
    }
    const url = new URL(webhookUrl);
    url.searchParams.set("action", "list");
    url.searchParams.set("_ts", String(Date.now()));
    const res = await fetch(url.toString(), { method: "GET", redirect: "follow" });
    if (!res.ok) {
      throw new Error("Server responded with HTTP " + res.status);
    }
    const data = await res.json();
    const rows = Array.isArray(data) ? data : Array.isArray(data.results) ? data.results : [];
    return rows
      .map((row) =>
        normalizeRecord(
          Object.assign({}, row, {
            source: "Live Sheet"
          })
        )
      )
      .filter(Boolean);
  }

  function escapeCsvCell(val) {
    const str = String(val ?? "");
    if (/[",\r\n]/.test(str)) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  async function checkEmailAlreadyAttended(webhookUrl, email) {
    if (!isValidWebhookUrl(webhookUrl) || !email) return false;
    try {
      const url = new URL(webhookUrl);
      url.searchParams.set("action", "check");
      url.searchParams.set("email", sanitizeEmail(email));
      url.searchParams.set("_ts", String(Date.now()));
      const res = await fetch(url.toString(), { method: "GET", redirect: "follow" });
      if (!res.ok) return false;
      const data = await res.json();
      if (data && typeof data.exists === "boolean") return data.exists;
      if (Array.isArray(data && data.results)) {
        const clean = sanitizeEmail(email);
        return data.results.some((r) => sanitizeEmail(r.email) === clean);
      }
      return false;
    } catch (_) {
      return false;
    }
  }

  function recordsToCsv(rankedRecords) {
    const headers = [
      "Rank",
      "Student Name",
      "Email Address",
      "Marks",
      "Total Marks",
      "Completion Time",
      "Completion Time (Seconds)",
      "Attended Date"
    ];
    const lines = [headers.map(escapeCsvCell).join(",")];
    rankedRecords.forEach((r, idx) => {
      const d = r.submittedAt ? new Date(r.submittedAt) : null;
      const dateStr = d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString() : "";
      lines.push(
        [
          idx + 1,
          r.name,
          r.email,
          r.score,
          r.totalQuestions,
          formatDuration(r.completionTimeSec),
          r.completionTimeSec,
          dateStr
        ]
          .map(escapeCsvCell)
          .join(",")
      );
    });
    return lines.join("\r\n");
  }

  function readJsonStorage(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeJsonStorage(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  global.CraftTechUtils = {
    STORAGE_KEYS,
    sanitizeEmail,
    sanitizeName,
    isValidName,
    isValidEmail,
    formatDuration,
    formatClock,
    formatTimestamp,
    toBase64Url,
    fromBase64Url,
    encodeResultCode,
    decodeResultCode,
    extractResultCodesFromText,
    normalizeRecord,
    mergeRecords,
    rankSubmissions,
    evaluateWinner,
    isValidWebhookUrl,
    resolveCollectorUrl,
    submitResultToWebhook,
    fetchResultsFromWebhook,
    checkEmailAlreadyAttended,
    recordsToCsv,
    readJsonStorage,
    writeJsonStorage
  };
})(window);
