/**
 * Craft Tech – Student Examination Controller
 * Handles registration, duplicate-attempt guard, 30s per-question timer with refresh
 * persistence, forward-only navigation, scoring, and result submission.
 */
(function () {
  "use strict";

  const U = window.CraftTechUtils;
  const CFG = window.CRAFT_TECH_CONFIG;
  const QUESTIONS = window.CRAFT_TECH_QUESTIONS;

  const OPTION_LETTERS = ["A", "B", "C", "D"];
  const TIME_PER_Q = CFG.TIME_PER_QUESTION_SEC || 30;
  const TOTAL_Q = QUESTIONS.length;

  // DOM References
  const viewRegister = document.getElementById("viewRegister");
  const viewInstructions = document.getElementById("viewInstructions");
  const viewQuiz = document.getElementById("viewQuiz");
  const viewResult = document.getElementById("viewResult");
  const pageFooter = document.getElementById("pageFooter");

  const headerStudentBadge = document.getElementById("headerStudentBadge");
  const headerModeBadge = document.getElementById("headerModeBadge");

  const registerForm = document.getElementById("registerForm");
  const registerSubmitBtn = document.getElementById("registerSubmitBtn");
  const studentNameInput = document.getElementById("studentName");
  const studentEmailInput = document.getElementById("studentEmail");
  const nameErrorEl = document.getElementById("nameError");
  const emailErrorEl = document.getElementById("emailError");
  const registerAlertEl = document.getElementById("registerAlert");

  const instrStudentName = document.getElementById("instrStudentName");
  const instrStudentEmail = document.getElementById("instrStudentEmail");
  const startExamBtn = document.getElementById("startExamBtn");

  const questionNumberEl = document.getElementById("questionNumber");
  const timerPillEl = document.getElementById("timerPill");
  const timerTextEl = document.getElementById("timerText");
  const progressFillEl = document.getElementById("progressFill");
  const timerBarFillEl = document.getElementById("timerBarFill");
  const questionTextEl = document.getElementById("questionText");
  const quizTabWarningBanner = document.getElementById("quizTabWarningBanner");
  const optionsContainerEl = document.getElementById("optionsContainer");
  const quizProgressHintEl = document.getElementById("quizProgressHint");
  const nextBtn = document.getElementById("nextBtn");
  const nextBtnLabel = document.getElementById("nextBtnLabel");

  const resultScoreBig = document.getElementById("resultScoreBig");
  const resultScorePct = document.getElementById("resultScorePct");
  const resultStudentName = document.getElementById("resultStudentName");
  const resultStudentEmail = document.getElementById("resultStudentEmail");
  const resultCompletionTime = document.getElementById("resultCompletionTime");
  const statTotal = document.getElementById("statTotal");
  const statCorrect = document.getElementById("statCorrect");
  const statIncorrect = document.getElementById("statIncorrect");
  const statUnanswered = document.getElementById("statUnanswered");
  const resultAutoSubmitNotice = document.getElementById("resultAutoSubmitNotice");
  const tabWarningModal = document.getElementById("tabWarningModal");
  const tabWarningBadge = document.getElementById("tabWarningBadge");
  const tabWarningTitle = document.getElementById("tabWarningTitle");
  const tabWarningMessage = document.getElementById("tabWarningMessage");
  const ackTabWarningBtn = document.getElementById("ackTabWarningBtn");

  let session = null;
  let timerHandle = null;
  let isSubmitting = false;
  let isPageReloading = false;
  let pendingWarningCount = 0;
  let lastViolationAt = 0;

  function showOnlyView(viewEl) {
    [viewRegister, viewInstructions, viewQuiz, viewResult].forEach((el) => {
      el.classList.toggle("hidden", el !== viewEl);
    });
    const inExam = viewEl === viewQuiz;
    pageFooter.classList.toggle("hidden", inExam);
    headerModeBadge.classList.toggle("hidden", inExam);
  }

  function updateHeaderStudent(name) {
    if (name) {
      headerStudentBadge.textContent = name;
      headerStudentBadge.classList.remove("hidden");
    } else {
      headerStudentBadge.classList.add("hidden");
    }
  }

  function saveSession() {
    if (session) {
      U.writeJsonStorage(U.STORAGE_KEYS.ACTIVE_SESSION, session);
    }
  }

  function getCompletedMap() {
    return U.readJsonStorage(U.STORAGE_KEYS.COMPLETED_MAP, {});
  }

  function recordCompletedAttempt(result) {
    const map = getCompletedMap();
    map[result.email] = result;
    U.writeJsonStorage(U.STORAGE_KEYS.COMPLETED_MAP, map);
    U.writeJsonStorage(U.STORAGE_KEYS.DEVICE_COMPLETED, result);

    // Also append to local organizer cache in case same browser opens organizer.html
    const existingOrg = U.readJsonStorage(U.STORAGE_KEYS.ORGANIZER_RECORDS, []);
    const merged = U.mergeRecords(existingOrg, [Object.assign({}, result, { source: "This Browser" })]);
    U.writeJsonStorage(U.STORAGE_KEYS.ORGANIZER_RECORDS, merged);
  }

  function showFieldError(el, msg) {
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function clearErrors() {
    nameErrorEl.classList.add("hidden");
    emailErrorEl.classList.add("hidden");
    registerAlertEl.classList.add("hidden");
  }

  function showRegisterAlert(htmlText, isWarning) {
    registerAlertEl.className = "alert " + (isWarning ? "alert--warning" : "alert--error");
    registerAlertEl.textContent = htmlText;
    registerAlertEl.classList.remove("hidden");
  }

  function renderInstructions() {
    updateHeaderStudent(session.name);
    instrStudentName.textContent = session.name;
    instrStudentEmail.textContent = session.email;
    showOnlyView(viewInstructions);
  }

  function reconcileElapsedWhileAway() {
    if (!session || session.status !== "in_progress") return;
    const now = Date.now();
    const stepMs = TIME_PER_Q * 1000;
    while (session.currentIndex < TOTAL_Q) {
      const elapsed = now - session.questionStartedAt;
      if (elapsed < stepMs) break;
      // Current question's 30s expired while page was closed/refreshing
      session.currentIndex += 1;
      session.questionStartedAt += stepMs;
    }
    saveSession();
  }

  function startQuizLoop() {
    reconcileElapsedWhileAway();
    if (session.currentIndex >= TOTAL_Q) {
      finalizeAndSubmitExam(true);
      return;
    }
    updateHeaderStudent(session.name);
    showOnlyView(viewQuiz);
    renderTabWarningBanner();
    renderCurrentQuestion();
    startTimerInterval();

    // Prevent browser back button from leaving active exam
    try {
      window.history.pushState({ craftTechQuiz: true }, "", window.location.href);
    } catch (_) {
      // Ignore if restricted
    }
  }

  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = copy[i];
      copy[i] = copy[j];
      copy[j] = tmp;
    }
    return copy;
  }

  function buildTieredQuestionOrder() {
    const low = [];
    const medium = [];
    const high = [];
    QUESTIONS.forEach((q, idx) => {
      const lvl = q.level || (idx < 17 ? "low" : idx < 34 ? "medium" : "high");
      if (lvl === "low") low.push(idx);
      else if (lvl === "medium") medium.push(idx);
      else high.push(idx);
    });
    return [...shuffleArray(low), ...shuffleArray(medium), ...shuffleArray(high)];
  }

  function getQuestionAtSessionPos(pos) {
    const order = session && Array.isArray(session.questionOrder) && session.questionOrder.length === TOTAL_Q
      ? session.questionOrder
      : null;
    const qIdx = order ? order[pos] : pos;
    return QUESTIONS[qIdx];
  }

  function renderCurrentQuestion() {
    const idx = session.currentIndex;
    const q = getQuestionAtSessionPos(idx);
    const selectedIdx = session.answers[idx];

    questionNumberEl.textContent = (idx + 1) + " / " + TOTAL_Q;
    progressFillEl.style.width = (((idx + 1) / TOTAL_Q) * 100).toFixed(2) + "%";
    questionTextEl.textContent = "Q" + (idx + 1) + ". " + q.question;
    nextBtnLabel.textContent = idx === TOTAL_Q - 1 ? "Submit Examination" : "Next Question";
    quizProgressHintEl.textContent =
      selectedIdx === null || selectedIdx === undefined
        ? "Select an option or wait for timer"
        : "Option " + OPTION_LETTERS[selectedIdx] + " selected";

    optionsContainerEl.innerHTML = "";
    q.options.forEach((optText, optIndex) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option-btn" + (selectedIdx === optIndex ? " is-selected" : "");
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", selectedIdx === optIndex ? "true" : "false");

      const letterSpan = document.createElement("span");
      letterSpan.className = "option-letter";
      letterSpan.textContent = OPTION_LETTERS[optIndex];

      const labelSpan = document.createElement("span");
      labelSpan.className = "option-label";
      labelSpan.textContent = optText;

      btn.appendChild(letterSpan);
      btn.appendChild(labelSpan);
      btn.addEventListener("click", () => selectOption(optIndex));
      optionsContainerEl.appendChild(btn);
    });

    updateTimerDisplay();
  }

  function selectOption(optIndex) {
    if (!session || session.status !== "in_progress") return;
    session.answers[session.currentIndex] = optIndex;
    saveSession();

    const buttons = optionsContainerEl.querySelectorAll(".option-btn");
    buttons.forEach((btn, i) => {
      const active = i === optIndex;
      btn.classList.toggle("is-selected", active);
      btn.setAttribute("aria-checked", active ? "true" : "false");
    });
    quizProgressHintEl.textContent = "Option " + OPTION_LETTERS[optIndex] + " selected";
  }

  function advanceQuestion() {
    if (!session || session.status !== "in_progress" || isSubmitting) return;
    if (session.currentIndex >= TOTAL_Q - 1) {
      finalizeAndSubmitExam(false);
      return;
    }
    session.currentIndex += 1;
    session.questionStartedAt = Date.now();
    saveSession();
    renderCurrentQuestion();
  }

  function updateTimerDisplay() {
    if (!session || session.status !== "in_progress") return;
    const elapsedMs = Date.now() - session.questionStartedAt;
    const remainingMs = Math.max(0, TIME_PER_Q * 1000 - elapsedMs);
    const remainingSec = Math.ceil(remainingMs / 1000);

    timerTextEl.textContent = U.formatClock(remainingSec);
    const pct = Math.max(0, Math.min(100, (remainingMs / (TIME_PER_Q * 1000)) * 100));
    timerBarFillEl.style.width = pct.toFixed(1) + "%";

    timerPillEl.classList.remove("is-warning", "is-critical");
    timerBarFillEl.classList.remove("is-critical");
    if (remainingSec <= 5) {
      timerPillEl.classList.add("is-critical");
      timerBarFillEl.classList.add("is-critical");
    } else if (remainingSec <= 10) {
      timerPillEl.classList.add("is-warning");
    }

    if (remainingMs <= 0) {
      advanceQuestion();
    }
  }

  function startTimerInterval() {
    if (timerHandle) clearInterval(timerHandle);
    timerHandle = setInterval(updateTimerDisplay, 200);
  }

  function stopTimerInterval() {
    if (timerHandle) {
      clearInterval(timerHandle);
      timerHandle = null;
    }
  }

  function computeResult(wasAutoExpiredOnReload, autoSubmitReason) {
    let correct = 0;
    let incorrect = 0;
    let unanswered = 0;

    for (let i = 0; i < TOTAL_Q; i++) {
      const chosen = session.answers[i];
      const q = getQuestionAtSessionPos(i);
      if (chosen === null || chosen === undefined) {
        unanswered += 1;
      } else if (chosen === q.correctIndex) {
        correct += 1;
      } else {
        incorrect += 1;
      }
    }

    const maxExamMs = TOTAL_Q * TIME_PER_Q * 1000;
    const endTimeMs = wasAutoExpiredOnReload
      ? Math.min(Date.now(), session.examStartedAt + maxExamMs)
      : Date.now();
    const completionTimeSec = Math.max(
      1,
      Math.min(TOTAL_Q * TIME_PER_Q, Math.round((endTimeMs - session.examStartedAt) / 1000))
    );

    return {
      name: session.name,
      email: session.email,
      score: correct * (CFG.MARKS_PER_QUESTION || 1),
      totalQuestions: TOTAL_Q,
      correct,
      incorrect,
      unanswered,
      completionTimeSec,
      tabSwitches: Number(session.tabSwitches || 0),
      autoSubmittedReason: autoSubmitReason || null,
      submittedAt: new Date(endTimeMs).toISOString(),
      collectorUrl: session.collectorUrl || U.resolveCollectorUrl(),
      syncStatus: "pending"
    };
  }

  async function finalizeAndSubmitExam(wasAutoExpiredOnReload, autoSubmitReason) {
    if (isSubmitting) return;
    isSubmitting = true;
    stopTimerInterval();
    if (tabWarningModal) tabWarningModal.classList.add("hidden");

    if (session.status === "submitted" && session.result) {
      renderResultScreen(session.result);
      isSubmitting = false;
      return;
    }

    const result = computeResult(wasAutoExpiredOnReload, autoSubmitReason);
    session.status = "submitted";
    session.result = result;
    saveSession();
    recordCompletedAttempt(result);
    renderResultScreen(result);

    // Attempt temporary central submission if a collector webhook URL is active
    const collectorUrl = result.collectorUrl || U.resolveCollectorUrl();
    if (U.isValidWebhookUrl(collectorUrl)) {
      const resp = await U.submitResultToWebhook(collectorUrl, result);
      result.syncStatus = resp.ok ? "synced" : "failed";
      session.result = result;
      saveSession();
      recordCompletedAttempt(result);
    } else {
      result.syncStatus = "local_only";
      session.result = result;
      saveSession();
      recordCompletedAttempt(result);
    }

    isSubmitting = false;
  }

  function renderResultScreen(result) {
    stopTimerInterval();
    updateHeaderStudent(result.name);
    showOnlyView(viewResult);

    const pct = Math.round((result.score / result.totalQuestions) * 100);
    resultScoreBig.textContent = result.score + " / " + result.totalQuestions;
    resultScorePct.textContent = pct + "% Accuracy";
    resultStudentName.textContent = result.name;
    resultStudentEmail.textContent = result.email;
    resultCompletionTime.textContent = U.formatDuration(result.completionTimeSec);

    statTotal.textContent = result.score + " / " + result.totalQuestions;
    statCorrect.textContent = String(result.correct);
    statIncorrect.textContent = String(result.incorrect);
    statUnanswered.textContent = String(result.unanswered);

    if (resultAutoSubmitNotice) {
      if (result.autoSubmittedReason === "tab_switch") {
        resultAutoSubmitNotice.textContent =
          "Examination was automatically submitted because you switched tabs/apps more than 2 times.";
        resultAutoSubmitNotice.classList.remove("hidden");
      } else {
        resultAutoSubmitNotice.classList.add("hidden");
      }
    }
  }

  function renderTabWarningBanner() {
    if (!quizTabWarningBanner || !session) return;
    const count = Number(session.tabSwitches || 0);
    if (count === 1) {
      quizTabWarningBanner.textContent =
        "Warning 1 of 2: You switched tabs once. Switching more than 2 times will automatically submit your test.";
      quizTabWarningBanner.classList.remove("hidden");
    } else if (count >= 2) {
      quizTabWarningBanner.textContent =
        "Final Warning (2 of 2): You switched tabs a second time. One more tab switch will automatically submit your test.";
      quizTabWarningBanner.classList.remove("hidden");
    } else {
      quizTabWarningBanner.classList.add("hidden");
    }
  }

  function showTabWarningModal(count) {
    if (!tabWarningModal) return;
    if (count === 1) {
      tabWarningBadge.textContent = "1st Tab Switch Alert";
      tabWarningTitle.textContent = "You Switched Tabs (1st Time)";
      tabWarningMessage.textContent =
        "Please stay on the examination screen. You switched tabs 1 time. Switching more than 2 times will automatically submit your test.";
    } else {
      tabWarningBadge.textContent = "2nd Tab Switch – Final Warning";
      tabWarningTitle.textContent = "You Switched Tabs (2nd Time)";
      tabWarningMessage.textContent =
        "Final warning! You switched tabs a 2nd time. If you switch tabs one more time (more than 2 times), your examination will be automatically submitted.";
    }
    tabWarningModal.classList.remove("hidden");
  }

  function handleTabViolation() {
    if (!session || session.status !== "in_progress" || isSubmitting || isPageReloading) return;
    const now = Date.now();
    if (now - lastViolationAt < 800) return;
    lastViolationAt = now;

    session.tabSwitches = Number(session.tabSwitches || 0) + 1;
    saveSession();
    renderTabWarningBanner();

    if (session.tabSwitches > 2) {
      pendingWarningCount = 0;
      finalizeAndSubmitExam(false, "tab_switch");
      return;
    }

    pendingWarningCount = session.tabSwitches;
  }

  // Event Handlers
  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    clearErrors();

    const name = U.sanitizeName(studentNameInput.value);
    const email = U.sanitizeEmail(studentEmailInput.value);

    let hasError = false;
    if (!name) {
      showFieldError(nameErrorEl, "Student full name is required.");
      hasError = true;
    } else if (!U.isValidName(name)) {
      showFieldError(nameErrorEl, "Please enter a valid full name (at least 2 letters).");
      hasError = true;
    }
    if (!email) {
      showFieldError(emailErrorEl, "Email address is required.");
      hasError = true;
    } else if (!U.isValidEmail(email)) {
      showFieldError(emailErrorEl, "Please enter a valid email address.");
      hasError = true;
    }
    if (hasError) return;

    const completedMap = getCompletedMap();
    if (completedMap[email]) {
      showRegisterAlert(
        "Only one attempt is allowed. This email address has already attended the examination.",
        false
      );
      return;
    }

    const deviceCompleted = U.readJsonStorage(U.STORAGE_KEYS.DEVICE_COMPLETED, null);
    if (deviceCompleted && deviceCompleted.email && deviceCompleted.email !== email) {
      showRegisterAlert(
        "Only one attempt is allowed. An examination has already been completed on this device (" +
          deviceCompleted.email +
          ").",
        false
      );
      return;
    }

    const collectorUrl = U.resolveCollectorUrl();
    if (U.isValidWebhookUrl(collectorUrl)) {
      if (registerSubmitBtn) registerSubmitBtn.disabled = true;
      const alreadyUsed = await U.checkEmailAlreadyAttended(collectorUrl, email);
      if (registerSubmitBtn) registerSubmitBtn.disabled = false;
      if (alreadyUsed) {
        showRegisterAlert(
          "Only one attempt is allowed. This email address has already attended the examination.",
          false
        );
        return;
      }
    }

    session = {
      name,
      email,
      status: "registered",
      currentIndex: 0,
      questionOrder: buildTieredQuestionOrder(),
      answers: new Array(TOTAL_Q).fill(null),
      tabSwitches: 0,
      examStartedAt: null,
      questionStartedAt: null,
      collectorUrl,
      result: null
    };
    saveSession();
    renderInstructions();
  });

  startExamBtn.addEventListener("click", () => {
    if (!session) return;
    if (session.status === "submitted" && session.result) {
      renderResultScreen(session.result);
      return;
    }
    const now = Date.now();
    session.status = "in_progress";
    session.currentIndex = 0;
    if (!Array.isArray(session.questionOrder) || session.questionOrder.length !== TOTAL_Q) {
      session.questionOrder = buildTieredQuestionOrder();
    }
    session.answers = new Array(TOTAL_Q).fill(null);
    session.tabSwitches = 0;
    session.examStartedAt = now;
    session.questionStartedAt = now;
    saveSession();
    startQuizLoop();
  });

  nextBtn.addEventListener("click", () => {
    advanceQuestion();
  });

  if (ackTabWarningBtn) {
    ackTabWarningBtn.addEventListener("click", () => {
      tabWarningModal.classList.add("hidden");
    });
  }

  window.addEventListener("beforeunload", () => {
    isPageReloading = true;
  });

  document.addEventListener("visibilitychange", () => {
    if (!session || session.status !== "in_progress") return;
    if (document.hidden) {
      handleTabViolation();
    } else if (pendingWarningCount > 0 && pendingWarningCount <= 2) {
      const count = pendingWarningCount;
      pendingWarningCount = 0;
      showTabWarningModal(count);
    }
  });

  window.addEventListener("popstate", () => {
    if (session && session.status === "in_progress") {
      try {
        window.history.pushState({ craftTechQuiz: true }, "", window.location.href);
      } catch (_) {
        // Ignore
      }
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!session || session.status !== "in_progress") return;
    const key = e.key.toLowerCase();
    if (key === "1" || key === "a") selectOption(0);
    else if (key === "2" || key === "b") selectOption(1);
    else if (key === "3" || key === "c") selectOption(2);
    else if (key === "4" || key === "d") selectOption(3);
    else if (key === "enter") {
      e.preventDefault();
      advanceQuestion();
    }
  });

  // Boot: restore active or completed session on page load/refresh
  function boot() {
    const active = U.readJsonStorage(U.STORAGE_KEYS.ACTIVE_SESSION, null);
    if (active && active.email) {
      session = active;
      if (session.status === "submitted" && session.result) {
        renderResultScreen(session.result);
        return;
      }
      if (session.status === "in_progress") {
        startQuizLoop();
        return;
      }
      if (session.status === "registered") {
        renderInstructions();
        return;
      }
    }

    const deviceCompleted = U.readJsonStorage(U.STORAGE_KEYS.DEVICE_COMPLETED, null);
    if (deviceCompleted && deviceCompleted.email) {
      renderResultScreen(deviceCompleted);
      return;
    }

    showOnlyView(viewRegister);
  }

  boot();
})();
