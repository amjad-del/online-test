/**
 * Craft Tech – Organizer Results & QR Access Controller
 */
(function () {
  "use strict";

  const U = window.CraftTechUtils;
  const QR = window.CraftTechQR;
  const CFG = window.CRAFT_TECH_CONFIG;

  const winnerSpotlightEl = document.getElementById("winnerSpotlight");
  const summaryTotalEl = document.getElementById("summaryTotalParticipants");
  const summaryTopScoreEl = document.getElementById("summaryTopScore");
  const summaryAvgScoreEl = document.getElementById("summaryAvgScore");

  const localhostWarningEl = document.getElementById("localhostWarning");
  const qrCodeContainerEl = document.getElementById("qrCodeContainer");
  const deployedUrlInput = document.getElementById("deployedUrlInput");
  const shareLinkOutput = document.getElementById("shareLinkOutput");
  const copyShareLinkBtn = document.getElementById("copyShareLinkBtn");
  const downloadQrBtn = document.getElementById("downloadQrBtn");

  const webhookUrlInput = document.getElementById("webhookUrlInput");
  const saveWebhookBtn = document.getElementById("saveWebhookBtn");
  const fetchLiveBtn = document.getElementById("fetchLiveBtn");
  const autoRefreshToggle = document.getElementById("autoRefreshToggle");
  const syncStatusText = document.getElementById("syncStatusText");

  const importCodeInput = document.getElementById("importCodeInput");
  const importCodesBtn = document.getElementById("importCodesBtn");
  const importJsonInput = document.getElementById("importJsonInput");
  const importStatusText = document.getElementById("importStatusText");

  const searchInput = document.getElementById("searchInput");
  const sortSelect = document.getElementById("sortSelect");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const clearOrganizerBtn = document.getElementById("clearOrganizerBtn");
  const resetOwnTestBtn = document.getElementById("resetOwnTestBtn");
  const resultsTableBody = document.getElementById("resultsTableBody");

  const scriptModal = document.getElementById("scriptModal");
  const openScriptModalBtn = document.getElementById("openScriptModalBtn");
  const closeScriptModalBtn = document.getElementById("closeScriptModalBtn");
  const copyAppsScriptBtn = document.getElementById("copyAppsScriptBtn");
  const appsScriptPreview = document.getElementById("appsScriptPreview");

  const APPS_SCRIPT_SOURCE = `function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName("Results") || ss.getSheets()[0];
  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      "Name", "Email", "Score", "TotalQuestions", "Correct",
      "Incorrect", "Unanswered", "CompletionTimeSec", "CompletionTimeFormatted", "SubmittedAt"
    ]);
  }
  return sheet;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var data = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    var email = String(data.email || "").trim().toLowerCase();
    if (!email) {
      return ContentService.createTextOutput(JSON.stringify({ ok: false }))
        .setMimeType(ContentService.MimeType.JSON);
    }
    var sheet = getSheet_();
    var lastRow = sheet.getLastRow();
    if (lastRow > 1) {
      var emails = sheet.getRange(2, 2, lastRow - 1, 1).getValues();
      for (var i = 0; i < emails.length; i++) {
        if (String(emails[i][0] || "").trim().toLowerCase() === email) {
          return ContentService.createTextOutput(JSON.stringify({ ok: true, duplicate: true }))
            .setMimeType(ContentService.MimeType.JSON);
        }
      }
    }
    sheet.appendRow([
      String(data.name || "").trim(),
      email,
      Number(data.score || 0),
      Number(data.totalQuestions || 50),
      Number(data.correct || 0),
      Number(data.incorrect || 0),
      Number(data.unanswered || 0),
      Number(data.completionTimeSec || 0),
      String(data.completionTimeFormatted || ""),
      String(data.submittedAt || new Date().toISOString())
    ]);
    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}

function doGet() {
  var sheet = getSheet_();
  var lastRow = sheet.getLastRow();
  var results = [];
  if (lastRow > 1) {
    var rows = sheet.getRange(2, 1, lastRow - 1, 10).getValues();
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r[1]) continue;
      results.push({
        name: String(r[0]),
        email: String(r[1]),
        score: Number(r[2]),
        totalQuestions: Number(r[3] || 50),
        correct: Number(r[4]),
        incorrect: Number(r[5]),
        unanswered: Number(r[6]),
        completionTimeSec: Number(r[7]),
        submittedAt: String(r[9])
      });
    }
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true, results: results }))
    .setMimeType(ContentService.MimeType.JSON);
}`;

  let records = U.readJsonStorage(U.STORAGE_KEYS.ORGANIZER_RECORDS, []);
  let autoRefreshTimer = null;

  function isLocalAddress(urlStr) {
    return /^file:|^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(urlStr || "");
  }

  function defaultStudentBaseUrl() {
    const saved = localStorage.getItem(U.STORAGE_KEYS.ORGANIZER_DEPLOY_URL) || "";
    if (saved && !isLocalAddress(saved)) return saved;

    const currentHref = window.location.href.split("?")[0].split("#")[0];
    const indexHref = currentHref.replace(/organizer(\.html)?$/i, "index.html");
    return indexHref;
  }

  function buildStudentShareUrl() {
    let base = (deployedUrlInput.value || "").trim() || defaultStudentBaseUrl();
    if (!/^https?:\/\//i.test(base) && !/^file:\/\//i.test(base)) {
      base = "https://" + base;
    }
    const webhook = (webhookUrlInput.value || "").trim();
    if (U.isValidWebhookUrl(webhook)) {
      try {
        const u = new URL(base);
        u.searchParams.set("collect", U.toBase64Url(webhook));
        return u.toString();
      } catch (_) {
        // Fallback if malformed
      }
    }
    return base;
  }

  function updateQrPanel() {
    const shareUrl = buildStudentShareUrl();
    shareLinkOutput.value = shareUrl;
    localhostWarningEl.classList.toggle("hidden", !isLocalAddress(shareUrl));

    try {
      qrCodeContainerEl.innerHTML = QR.renderQRToSvg(shareUrl, {
        sizePx: 220,
        darkColor: "#063B27",
        lightColor: "#FFFFFF"
      });
    } catch (err) {
      qrCodeContainerEl.textContent = "Unable to generate QR: " + err.message;
    }
  }

  function persistRecords(next) {
    records = next;
    U.writeJsonStorage(U.STORAGE_KEYS.ORGANIZER_RECORDS, records);
    renderAll();
  }

  function renderWinnerCard(ranked) {
    const evalRes = U.evaluateWinner(ranked);
    winnerSpotlightEl.innerHTML = "";

    if (evalRes.status === "none") {
      winnerSpotlightEl.innerHTML =
        '<div class="winner-card">' +
        '<span class="winner-badge">Awaiting Submissions</span>' +
        '<p class="winner-name" style="font-size:1.25rem;">No student results collected yet</p>' +
        '<p class="winner-email">Share the QR code on the right or import student results below.</p>' +
        "</div>";
      return;
    }

    if (evalRes.status === "tie") {
      const card = document.createElement("div");
      card.className = "winner-card is-tie";

      const badge = document.createElement("span");
      badge.className = "winner-badge";
      badge.textContent = "Tie-Breaker Needed";

      const heading = document.createElement("p");
      heading.className = "winner-name";
      heading.style.fontSize = "1.3rem";
      heading.textContent = evalRes.tiedCandidates.length + " Students Tied for 1st Place";

      const desc = document.createElement("p");
      desc.className = "winner-email";
      desc.textContent =
        "Both score (" + evalRes.topScore + "/50) and completion time (" +
        U.formatDuration(evalRes.topTimeSec) +
        ") are identical. A tie-breaker is required for: " +
        evalRes.tiedCandidates.map((c) => c.name + " (" + c.email + ")").join(", ");

      card.appendChild(badge);
      card.appendChild(heading);
      card.appendChild(desc);
      winnerSpotlightEl.appendChild(card);
      return;
    }

    const w = evalRes.winner;
    const card = document.createElement("div");
    card.className = "winner-card";

    const badge = document.createElement("span");
    badge.className = "winner-badge";
    badge.textContent = "Confirmed #1 Winner";

    const nameEl = document.createElement("p");
    nameEl.className = "winner-name";
    nameEl.textContent = w.name;

    const emailEl = document.createElement("p");
    emailEl.className = "winner-email";
    emailEl.textContent = w.email;

    const metrics = document.createElement("div");
    metrics.className = "winner-metrics";
    metrics.innerHTML =
      '<div class="winner-metric-item"><strong>' + w.score + " / " + w.totalQuestions + '</strong><span>Highest Score</span></div>' +
      '<div class="winner-metric-item"><strong>' + U.formatDuration(w.completionTimeSec) + '</strong><span>Completion Time</span></div>' +
      '<div class="winner-metric-item"><strong>' + Math.round((w.score / w.totalQuestions) * 100) + '%</strong><span>Accuracy</span></div>';

    card.appendChild(badge);
    card.appendChild(nameEl);
    card.appendChild(emailEl);
    card.appendChild(metrics);
    winnerSpotlightEl.appendChild(card);
  }

  function getDisplaySorted(ranked) {
    const mode = sortSelect.value;
    const copy = [...ranked];
    if (mode === "time") {
      copy.sort((a, b) => a.completionTimeSec - b.completionTimeSec || b.score - a.score);
    } else if (mode === "name") {
      copy.sort((a, b) => a.name.localeCompare(b.name));
    } else if (mode === "recent") {
      copy.sort((a, b) => new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());
    }
    return copy;
  }

  function renderAll() {
    const ranked = U.rankSubmissions(records);
    renderWinnerCard(ranked);

    summaryTotalEl.textContent = String(ranked.length);
    if (ranked.length > 0) {
      summaryTopScoreEl.textContent = ranked[0].score + " / " + ranked[0].totalQuestions;
      const avg = ranked.reduce((sum, r) => sum + r.score, 0) / ranked.length;
      summaryAvgScoreEl.textContent = avg.toFixed(1);
    } else {
      summaryTopScoreEl.textContent = "0 / 50";
      summaryAvgScoreEl.textContent = "0.0";
    }

    // Build canonical rank index map
    const rankByEmail = new Map();
    ranked.forEach((r, idx) => rankByEmail.set(r.email, idx + 1));

    const q = (searchInput.value || "").trim().toLowerCase();
    const filtered = getDisplaySorted(ranked).filter(
      (r) => !q || r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
    );

    resultsTableBody.innerHTML = "";
    if (filtered.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 8;
      td.style.textAlign = "center";
      td.style.padding = "2rem 1rem";
      td.style.color = "var(--text-muted)";
      td.textContent = ranked.length === 0 ? "No student submissions yet." : "No matching students found.";
      tr.appendChild(td);
      resultsTableBody.appendChild(tr);
      return;
    }

    filtered.forEach((r) => {
      const rank = rankByEmail.get(r.email) || "-";
      const tr = document.createElement("tr");
      if (rank === 1) tr.className = "is-top-row";

      const tdRank = document.createElement("td");
      const rankSpan = document.createElement("span");
      rankSpan.className = "rank-pill" + (rank === 1 ? " rank-pill--1" : "");
      rankSpan.textContent = "#" + rank;
      tdRank.appendChild(rankSpan);

      const tdName = document.createElement("td");
      tdName.style.fontWeight = "700";
      tdName.textContent = r.name;

      const tdEmail = document.createElement("td");
      tdEmail.textContent = r.email;

      const tdScore = document.createElement("td");
      tdScore.className = "score-pill";
      tdScore.textContent = r.score + " / " + r.totalQuestions;

      const tdBreakdown = document.createElement("td");
      tdBreakdown.className = "mono";
      tdBreakdown.textContent = r.correct + " / " + r.incorrect + " / " + r.unanswered;

      const tdTime = document.createElement("td");
      tdTime.className = "mono";
      tdTime.textContent = U.formatDuration(r.completionTimeSec);

      const tdSource = document.createElement("td");
      tdSource.textContent = r.source || "Recorded";

      const tdAt = document.createElement("td");
      tdAt.textContent = U.formatTimestamp(r.submittedAt);

      tr.append(tdRank, tdName, tdEmail, tdScore, tdBreakdown, tdTime, tdSource, tdAt);
      resultsTableBody.appendChild(tr);
    });
  }

  async function syncFromWebhook() {
    const url = (webhookUrlInput.value || "").trim();
    if (!U.isValidWebhookUrl(url)) {
      syncStatusText.textContent = "Enter a valid Google Apps Script Web App URL first.";
      return;
    }
    syncStatusText.textContent = "Fetching live results...";
    try {
      const remoteRows = await U.fetchResultsFromWebhook(url);
      persistRecords(U.mergeRecords(records, remoteRows));
      syncStatusText.textContent =
        "Synced " + remoteRows.length + " row(s) from live sheet at " + new Date().toLocaleTimeString() + ".";
    } catch (err) {
      syncStatusText.textContent = "Sync failed: " + (err.message || "Network error");
    }
  }

  // Event bindings
  deployedUrlInput.addEventListener("input", () => {
    const val = deployedUrlInput.value.trim();
    if (val && !isLocalAddress(val)) {
      localStorage.setItem(U.STORAGE_KEYS.ORGANIZER_DEPLOY_URL, val);
    }
    updateQrPanel();
  });

  copyShareLinkBtn.addEventListener("click", async () => {
    const text = shareLinkOutput.value;
    try {
      await navigator.clipboard.writeText(text);
      copyShareLinkBtn.textContent = "Copied!";
      setTimeout(() => {
        copyShareLinkBtn.textContent = "Copy Link";
      }, 1800);
    } catch (_) {
      shareLinkOutput.select();
      document.execCommand("copy");
    }
  });

  downloadQrBtn.addEventListener("click", () => {
    const shareUrl = buildStudentShareUrl();
    const canvas = document.createElement("canvas");
    QR.renderQRToCanvas(canvas, shareUrl, {
      pixelSize: 640,
      darkColor: "#063B27",
      lightColor: "#FFFFFF"
    });
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = "crafttech-quiz-qr.png";
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  saveWebhookBtn.addEventListener("click", () => {
    const url = webhookUrlInput.value.trim();
    if (url && !U.isValidWebhookUrl(url)) {
      syncStatusText.textContent = "Invalid URL. Must start with https:// or http://.";
      return;
    }
    localStorage.setItem(U.STORAGE_KEYS.ORGANIZER_WEBHOOK, url);
    updateQrPanel();
    if (url) syncFromWebhook();
    else syncStatusText.textContent = "Live collector URL cleared.";
  });

  fetchLiveBtn.addEventListener("click", syncFromWebhook);

  autoRefreshToggle.addEventListener("change", () => {
    if (autoRefreshTimer) {
      clearInterval(autoRefreshTimer);
      autoRefreshTimer = null;
    }
    if (autoRefreshToggle.checked) {
      syncFromWebhook();
      autoRefreshTimer = setInterval(syncFromWebhook, 15000);
    }
  });

  importCodesBtn.addEventListener("click", () => {
    const extracted = U.extractResultCodesFromText(importCodeInput.value);
    if (extracted.length === 0) {
      importStatusText.textContent = "No valid CTQ1:... result codes found in the text box.";
      return;
    }
    persistRecords(U.mergeRecords(records, extracted));
    importCodeInput.value = "";
    importStatusText.textContent = "Imported " + extracted.length + " verified student result(s).";
  });

  importJsonInput.addEventListener("change", async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const imported = [];
    for (const file of files) {
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        const list = Array.isArray(parsed) ? parsed : [parsed];
        list.forEach((item) => {
          const norm = U.normalizeRecord(Object.assign({}, item, { source: "Imported JSON" }));
          if (norm) imported.push(norm);
        });
      } catch (_) {
        // Skip invalid file
      }
    }
    if (imported.length > 0) {
      persistRecords(U.mergeRecords(records, imported));
      importStatusText.textContent = "Imported " + imported.length + " record(s) from JSON file(s).";
    } else {
      importStatusText.textContent = "No valid result records found in the selected file(s).";
    }
    importJsonInput.value = "";
  });

  searchInput.addEventListener("input", renderAll);
  sortSelect.addEventListener("change", renderAll);

  exportCsvBtn.addEventListener("click", () => {
    const ranked = U.rankSubmissions(records);
    if (ranked.length === 0) return;
    const csv = U.recordsToCsv(ranked);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "crafttech-quiz-results.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  clearOrganizerBtn.addEventListener("click", () => {
    if (!window.confirm("Clear all locally stored/imported results from this organizer view?")) return;
    persistRecords([]);
    importStatusText.textContent = "Local organizer list cleared.";
  });

  resetOwnTestBtn.addEventListener("click", () => {
    localStorage.removeItem(U.STORAGE_KEYS.ACTIVE_SESSION);
    localStorage.removeItem(U.STORAGE_KEYS.COMPLETED_MAP);
    localStorage.removeItem(U.STORAGE_KEYS.DEVICE_COMPLETED);
    window.alert("Your browser's student test attempt lock has been reset for testing.");
  });

  openScriptModalBtn.addEventListener("click", () => {
    appsScriptPreview.value = APPS_SCRIPT_SOURCE;
    scriptModal.classList.remove("hidden");
  });

  closeScriptModalBtn.addEventListener("click", () => {
    scriptModal.classList.add("hidden");
  });

  scriptModal.addEventListener("click", (e) => {
    if (e.target === scriptModal) scriptModal.classList.add("hidden");
  });

  copyAppsScriptBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(APPS_SCRIPT_SOURCE);
      copyAppsScriptBtn.textContent = "Copied!";
      setTimeout(() => {
        copyAppsScriptBtn.textContent = "Copy Apps Script Code";
      }, 1800);
    } catch (_) {
      appsScriptPreview.select();
      document.execCommand("copy");
    }
  });

  // Boot organizer page
  function boot() {
    const savedWebhook =
      localStorage.getItem(U.STORAGE_KEYS.ORGANIZER_WEBHOOK) ||
      (CFG && CFG.COLLECTOR_WEBHOOK_URL) ||
      "";
    webhookUrlInput.value = savedWebhook;
    deployedUrlInput.value = defaultStudentBaseUrl();
    updateQrPanel();
    renderAll();
    if (U.isValidWebhookUrl(savedWebhook)) {
      syncFromWebhook();
    }
  }

  boot();
})();
