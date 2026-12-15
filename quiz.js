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
  const submissionStatusAlert = document.getElementById("submissionStatusAlert");
  const copyResultCodeBtn = document.getElementById("copyResultCodeBtn");
  const downloadResultJsonBtn = document.getElementById("downloadResultJsonBtn");
  const whatsappShareBtn = document.getElementById("whatsappShareBtn");
  const resultCodePreview = document.getElementById("resultCodePreview");

  let session = null;
  let timerHandle = null;
  let isSubmitting = false;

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
    renderCurrentQuestion();
    startTimerInterval();

    // Prevent browser back button from leaving active exam
    try {
      window.history.pushState({ craftTechQuiz: true }, "", window.location.href);
    } catch (_) {
      // Ignore if restricted
    }
  }

  function renderCurrentQuestion() {
    const idx = session.currentIndex;
    const q = QUESTIONS[idx];
    const selectedIdx = session.answers[idx];

    questionNumberEl.textContent = (idx + 1) + " / " + TOTAL_Q;
    progressFillEl.style.width = (((idx + 1) / TOTAL_Q) * 100).toFixed(2) + "%";
    questionTextEl.textContent = "Q" + q.id + ". " + q.question;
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

  function computeResult(wasAutoExpiredOnReload) {
    let correct = 0;
    let incorrect = 0;
    let unanswered = 0;

    for (let i = 0; i < TOTAL_Q; i++) {
      const chosen = session.answers[i];
      if (chosen === null || chosen === undefined) {
        unanswered += 1;
      } else if (chosen === QUESTIONS[i].correctIndex) {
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
      submittedAt: new Date(endTimeMs).toISOString(),
      collectorUrl: session.collectorUrl || U.resolveCollectorUrl(),
      syncStatus: "pending"
    };
  }

  async function finalizeAndSubmitExam(wasAutoExpiredOnReload) {
    if (isSubmitting) return;
    isSubmitting = true;
    stopTimerInterval();

    if (session.status === "submitted" && session.result) {
      renderResultScreen(session.result);
      isSubmitting = false;
      return;
    }

    const result = computeResult(wasAutoExpiredOnReload);
    session.status = "submitted";
    session.result = result;
    saveSession();
    recordCompletedAttempt(result);
    renderResultScreen(result);

    // Attempt temporary central submission if a collector webhook URL is active
    const collectorUrl = result.collectorUrl || U.resolveCollectorUrl();
    if (U.isValidWebhookUrl(collectorUrl)) {
      setSubmissionAlert("Submitting your score to the organizer...", "warning");
      const resp = await U.submitResultToWebhook(collectorUrl, result);
      result.syncStatus = resp.ok ? "synced" : "failed";
      session.result = result;
      saveSession();
      recordCompletedAttempt(result);
      updateSubmissionAlert(result);
    } else {
      result.syncStatus = "local_only";
      session.result = result;
      saveSession();
      recordCompletedAttempt(result);
      updateSubmissionAlert(result);
    }

    isSubmitting = false;
  }

  function setSubmissionAlert(message, kind) {
    submissionStatusAlert.className = "alert alert--" + kind;
    submissionStatusAlert.textContent = message;
  }

  function updateSubmissionAlert(result) {
    if (result.syncStatus === "synced") {
      setSubmissionAlert(
        "Result automatically submitted to the Organizer's live sheet. You may also keep your Result Code below as confirmation.",
        "success"
      );
    } else if (result.syncStatus === "failed") {
      setSubmissionAlert(
        "Could not reach the live sheet automatically (offline or network blocked). Your result is safely saved on this device — please copy your Result Code or download the .json file below and send it to the organizer.",
        "warning"
      );
    } else {
      setSubmissionAlert(
        "Result saved on this device. Because no live collector sheet URL is connected, please use Copy Result Code, Share via WhatsApp, or Download Result (.json) below to send your score to the organizer.",
        "warning"
      );
    }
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

    updateSubmissionAlert(result);

    const code = U.encodeResultCode(result);
    resultCodePreview.value = code;

    const waText =
      "Craft Tech Quiz Result%0A" +
      "Name: " + encodeURIComponent(result.name) + "%0A" +
      "Email: " + encodeURIComponent(result.email) + "%0A" +
      "Score: " + result.score + "/" + result.totalQuestions + "%0A" +
      "Time: " + encodeURIComponent(U.formatDuration(result.completionTimeSec)) + "%0A" +
      "Code: " + encodeURIComponent(code);
    whatsappShareBtn.href = "https://wa.me/?text=" + waText;

    copyResultCodeBtn.onclick = async () => {
      try {
        await navigator.clipboard.writeText(code);
        copyResultCodeBtn.textContent = "Copied!";
        setTimeout(() => {
          copyResultCodeBtn.textContent = "Copy Result Code";
        }, 2000);
      } catch (_) {
        resultCodePreview.select();
        document.execCommand("copy");
      }
    };

    downloadResultJsonBtn.onclick = () => {
      const payload = Object.assign({}, result, { resultCode: code });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "crafttech-result-" + result.email.replace(/[^a-z0-9]/gi, "_") + ".json";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    };
  }

  // Event Handlers
  registerForm.addEventListener("submit", (e) => {
    e.preventDefault();
    clearErrors();

    const name = U.sanitizeName(studentNameInput.value);
    const email = U.sanitizeEmail(studentEmailInput.value);

    let hasError = false;
    if (!U.isValidName(name)) {
      showFieldError(nameErrorEl, "Please enter your full name (at least 2 characters).");
      hasError = true;
    }
    if (!U.isValidEmail(email)) {
      showFieldError(emailErrorEl, "Please enter a valid email address.");
      hasError = true;
    }
    if (hasError) return;

    const completedMap = getCompletedMap();
    if (completedMap[email]) {
      showRegisterAlert(
        "This email address has already completed the examination on this device. Only one attempt is allowed.",
        false
      );
      return;
    }

    const deviceCompleted = U.readJsonStorage(U.STORAGE_KEYS.DEVICE_COMPLETED, null);
    if (deviceCompleted && deviceCompleted.email && deviceCompleted.email !== email) {
      showRegisterAlert(
        "An examination attempt has already been submitted on this device (" +
          deviceCompleted.email +
          "). Only one attempt per device/student is permitted.",
        false
      );
      return;
    }

    session = {
      name,
      email,
      status: "registered",
      currentIndex: 0,
      answers: new Array(TOTAL_Q).fill(null),
      examStartedAt: null,
      questionStartedAt: null,
      collectorUrl: U.resolveCollectorUrl(),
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
    session.answers = new Array(TOTAL_Q).fill(null);
    session.examStartedAt = now;
    session.questionStartedAt = now;
    saveSession();
    startQuizLoop();
  });

  nextBtn.addEventListener("click", () => {
    advanceQuestion();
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
