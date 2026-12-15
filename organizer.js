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

  const participantsSubnoteEl = document.getElementById("participantsSubnote");
  const dateFilterInput = document.getElementById("dateFilterInput");
  const clearDateBtn = document.getElementById("clearDateBtn");
  const searchInput = document.getElementById("searchInput");
  const exportCsvBtn = document.getElementById("exportCsvBtn");
  const resultsTableBody = document.getElementById("resultsTableBody");

  let records = U.readJsonStorage(U.STORAGE_KEYS.ORGANIZER_RECORDS, []);

  function isLocalAddress(urlStr) {
    return /^file:|^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:|\/|$)/i.test(urlStr || "");
  }

  function defaultStudentBaseUrl() {
    const saved = localStorage.getItem(U.STORAGE_KEYS.ORGANIZER_DEPLOY_URL) || "";
    if (saved && !isLocalAddress(saved)) return saved;

    const currentHref = window.location.href.split("?")[0].split("#")[0];
    return currentHref.replace(/organizer(\.html)?$/i, "index.html");
  }

  function buildStudentShareUrl() {
    let base = (deployedUrlInput.value || "").trim() || defaultStudentBaseUrl();
    if (!/^https?:\/\//i.test(base) && !/^file:\/\//i.test(base)) {
      base = "https://" + base;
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
        '<p class="winner-name" style="font-size:1.25rem;">No participants yet</p>' +
        '<p class="winner-email">Share the QR code to begin the examination.</p>' +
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
        "Identical marks (" + evalRes.topScore + "/50) and time (" +
        U.formatDuration(evalRes.topTimeSec) +
        "). Tie-breaker needed between: " +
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
      '<div class="winner-metric-item"><strong>' + w.score + " / " + w.totalQuestions + '</strong><span>Highest Marks</span></div>' +
      '<div class="winner-metric-item"><strong>' + U.formatDuration(w.completionTimeSec) + '</strong><span>Completion Time</span></div>';

    card.appendChild(badge);
    card.appendChild(nameEl);
    card.appendChild(emailEl);
    card.appendChild(metrics);
    winnerSpotlightEl.appendChild(card);
  }

  function toLocalDateKey(isoOrStr) {
    if (!isoOrStr) return "";
    const d = new Date(isoOrStr);
    if (Number.isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function getDateFilteredRecords() {
    const selectedDate = (dateFilterInput.value || "").trim();
    clearDateBtn.classList.toggle("hidden", !selectedDate);
    if (!selectedDate) return records;
    return records.filter((r) => toLocalDateKey(r.submittedAt) === selectedDate);
  }

  function renderAll() {
    const dateScoped = getDateFilteredRecords();
    const ranked = U.rankSubmissions(dateScoped);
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

    const rankByEmail = new Map();
    ranked.forEach((r, idx) => rankByEmail.set(r.email, idx + 1));

    const q = (searchInput.value || "").trim().toLowerCase();
    const filtered = ranked.filter(
      (r) => !q || r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q)
    );

    resultsTableBody.innerHTML = "";
    if (filtered.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 6;
      td.style.textAlign = "center";
      td.style.padding = "2rem 1rem";
      td.style.color = "var(--text-muted)";
      td.textContent = ranked.length === 0 ? "No completed participants yet." : "No matching participants found.";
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

      const tdMarks = document.createElement("td");
      tdMarks.className = "score-pill";
      tdMarks.textContent = r.score + " / " + r.totalQuestions;

      const tdTime = document.createElement("td");
      tdTime.className = "mono";
      tdTime.textContent = U.formatDuration(r.completionTimeSec);

      const tdAction = document.createElement("td");
      tdAction.style.textAlign = "right";
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-outline btn-sm";
      delBtn.style.color = "var(--danger-600)";
      delBtn.style.borderColor = "#e7b8b8";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => deleteParticipant(r));
      tdAction.appendChild(delBtn);

      tr.append(tdRank, tdName, tdEmail, tdMarks, tdTime, tdAction);
      resultsTableBody.appendChild(tr);
    });
  }

  function deleteParticipant(participant) {
    if (!window.confirm("Remove " + participant.name + " (" + participant.email + ") from participants?")) {
      return;
    }
    const targetEmail = U.sanitizeEmail(participant.email);
    const next = records.filter((r) => U.sanitizeEmail(r.email) !== targetEmail);

    // Also clear matching sample attempt lock in this browser if present
    const completedMap = U.readJsonStorage(U.STORAGE_KEYS.COMPLETED_MAP, {});
    if (completedMap[targetEmail]) {
      delete completedMap[targetEmail];
      U.writeJsonStorage(U.STORAGE_KEYS.COMPLETED_MAP, completedMap);
    }
    const deviceCompleted = U.readJsonStorage(U.STORAGE_KEYS.DEVICE_COMPLETED, null);
    if (deviceCompleted && U.sanitizeEmail(deviceCompleted.email) === targetEmail) {
      localStorage.removeItem(U.STORAGE_KEYS.DEVICE_COMPLETED);
    }
    const activeSession = U.readJsonStorage(U.STORAGE_KEYS.ACTIVE_SESSION, null);
    if (activeSession && U.sanitizeEmail(activeSession.email) === targetEmail) {
      localStorage.removeItem(U.STORAGE_KEYS.ACTIVE_SESSION);
    }

    persistRecords(next);
  }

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

  dateFilterInput.addEventListener("change", renderAll);

  clearDateBtn.addEventListener("click", () => {
    dateFilterInput.value = "";
    renderAll();
  });

  searchInput.addEventListener("input", renderAll);

  exportCsvBtn.addEventListener("click", () => {
    const ranked = U.rankSubmissions(getDateFilteredRecords());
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

  async function refreshFromCollector() {
    const configuredWebhook = (CFG && CFG.COLLECTOR_WEBHOOK_URL) || "";
    if (!U.isValidWebhookUrl(configuredWebhook)) return;
    try {
      const remoteRows = await U.fetchResultsFromWebhook(configuredWebhook.trim());
      persistRecords(remoteRows);
    } catch (_) {
      // Keep local records if offline
    }
  }

  async function boot() {
    deployedUrlInput.value = defaultStudentBaseUrl();
    updateQrPanel();
    renderAll();

    const configuredWebhook = (CFG && CFG.COLLECTOR_WEBHOOK_URL) || "";
    if (U.isValidWebhookUrl(configuredWebhook)) {
      await refreshFromCollector();
      setInterval(refreshFromCollector, 15000);
    } else if (participantsSubnoteEl) {
      participantsSubnoteEl.textContent =
        "Sorted by highest marks and shortest completion time (showing submissions stored in this browser)";
    }
  }

  boot();
})();
