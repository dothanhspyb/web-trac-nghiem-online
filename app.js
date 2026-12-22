/* ==========================================================================
   Web Trắc Nghiệm Online - Logic phía học sinh (app.js)
   Hỗ trợ: Google Sheets API + fallback questions.json, xáo trộn câu/đáp án,
           đếm ngược chính xác, tự lưu tiến độ localStorage, xem lại đáp án.
   ========================================================================== */

const CONFIG = {
  // Dán URL Web App của Google Apps Script vào đây sau khi xuất bản
  // Ví dụ: "https://script.google.com/macros/s/AKfycbxxxxxxxxxxxx/exec"
  GOOGLE_SCRIPT_URL: "https://script.google.com/macros/s/AKfycbyji06v89J2gobw5JpMbf9t-nG-ZX6DieqYChxFO4si9bwtvW1E5XGq6JaziJFlGcNi/exec",

  // Cấu hình mặc định (tự động ghi đè nếu sheet CAUHINH trên Google Sheets có thiết lập)
  EXAM_TITLE: "Kiểm Tra Trắc Nghiệm Trực Tuyến",
  EXAM_DESCRIPTION: "Nhập đầy đủ họ tên và lớp, sau đó chọn đáp án đúng nhất cho từng câu hỏi.",
  DURATION_MINUTES: 15,
  SHUFFLE_QUESTIONS: true,
  SHUFFLE_OPTIONS: true,
  ALLOW_REVIEW: true,
  CLASS_OPTIONS: ["6A", "6B", "6C", "7A", "7B", "8A", "9A", "10A1", "11A1", "12A1"],

  // File câu hỏi mẫu để kiểm thử offline/local khi chưa kết nối Google Sheets
  FALLBACK_QUESTIONS_URL: "questions.json",

  // Khóa lưu bài làm vào localStorage để chống mất bài khi lỡ F5
  STORAGE_KEY: "web_trac_nghiem_online_session_v1"
};

// Trạng thái toàn cục của phiên làm bài
const state = {
  rawQuestions: [],
  examQuestions: [],     // Danh sách câu hỏi đã chuẩn bị (có thể đã xáo trộn)
  answers: {},           // { [questionIndex]: "A" | "B" | "C" | "D" } (theo nhãn hiển thị)
  currentIndex: 0,
  studentName: "",
  studentClass: "",
  startTime: 0,
  endTime: 0,
  timerInterval: null,
  isSubmitted: false,
  isFallbackMode: false,
  lastPayload: null,     // Lưu bản ghi kết quả gần nhất để hỗ trợ nút "Thử gửi lại"
  lastResult: null
};

// Tham chiếu các phần tử DOM
const DOM = {
  headerExamName: document.getElementById("header-exam-name"),
  connectionBadge: document.getElementById("connection-badge"),

  screenStart: document.getElementById("screen-start"),
  screenQuiz: document.getElementById("screen-quiz"),
  screenResult: document.getElementById("screen-result"),

  examTitle: document.getElementById("exam-title"),
  examDescription: document.getElementById("exam-description"),
  metaTotalQuestions: document.getElementById("meta-total-questions"),
  metaDuration: document.getElementById("meta-duration"),
  startAlert: document.getElementById("start-alert"),
  resumeBox: document.getElementById("resume-box"),
  resumeText: document.getElementById("resume-text"),
  btnResumeExam: document.getElementById("btn-resume-exam"),
  btnDiscardSaved: document.getElementById("btn-discard-saved"),

  startForm: document.getElementById("start-form"),
  inputName: document.getElementById("student-name"),
  inputClass: document.getElementById("student-class"),
  classSuggestions: document.getElementById("class-suggestions"),
  formError: document.getElementById("form-error"),
  btnStartExam: document.getElementById("btn-start-exam"),

  quizStudentName: document.getElementById("quiz-student-name"),
  quizStudentClass: document.getElementById("quiz-student-class"),
  timerBox: document.getElementById("timer-box"),
  timerDisplay: document.getElementById("timer-display"),
  btnSubmitTop: document.getElementById("btn-submit-top"),
  btnSubmitSidebar: document.getElementById("btn-submit-sidebar"),

  questionCounter: document.getElementById("question-counter"),
  questionStatus: document.getElementById("question-status"),
  questionText: document.getElementById("question-text"),
  optionsContainer: document.getElementById("options-container"),
  btnPrev: document.getElementById("btn-prev"),
  btnNext: document.getElementById("btn-next"),

  progressText: document.getElementById("progress-text"),
  progressBarFill: document.getElementById("progress-bar-fill"),
  questionNav: document.getElementById("question-nav"),

  resultStudentInfo: document.getElementById("result-student-info"),
  resultScore: document.getElementById("result-score"),
  resultCorrect: document.getElementById("result-correct"),
  resultDuration: document.getElementById("result-duration"),
  resultPercent: document.getElementById("result-percent"),
  syncStatusBox: document.getElementById("sync-status-box"),
  syncStatusText: document.getElementById("sync-status-text"),
  btnRetrySync: document.getElementById("btn-retry-sync"),
  btnToggleReview: document.getElementById("btn-toggle-review"),
  btnRestart: document.getElementById("btn-restart"),
  reviewContainer: document.getElementById("review-container"),

  modalConfirm: document.getElementById("modal-confirm"),
  modalConfirmBody: document.getElementById("modal-confirm-body"),
  btnCancelSubmit: document.getElementById("btn-cancel-submit"),
  btnConfirmSubmit: document.getElementById("btn-confirm-submit")
};

/* ==========================================================================
   1. TIỆN ÍCH CHUNG
   ========================================================================== */

// Xáo trộn mảng theo thuật toán Fisher-Yates (không thay đổi mảng gốc)
function shuffleArray(items) {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

// Chuyển đổi chuỗi cấu hình đúng/sai từ Google Sheets thành boolean
function parseBoolean(val, fallback) {
  if (typeof val === "boolean") return val;
  if (typeof val === "string") {
    const clean = val.trim().toLowerCase();
    if (["true", "1", "co", "có", "yes", "bat", "bật"].includes(clean)) return true;
    if (["false", "0", "khong", "không", "no", "tat", "tắt"].includes(clean)) return false;
  }
  return fallback;
}

// Định dạng số giây sang mm:ss
function formatSeconds(totalSeconds) {
  const safeSec = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return String(mins).padStart(2, "0") + ":" + String(secs).padStart(2, "0");
}

// Chuyển đổi một đối tượng câu hỏi từ API/JSON về định dạng chuẩn thống nhất
function normalizeQuestion(item, index) {
  const stt = item.stt ?? item.STT ?? (index + 1);
  const questionText = String(item.question ?? item.CauHoi ?? item.cauHoi ?? "").trim();
  const options = {
    A: String(item.A ?? item.a ?? item.options?.A ?? "").trim(),
    B: String(item.B ?? item.b ?? item.options?.B ?? "").trim(),
    C: String(item.C ?? item.c ?? item.options?.C ?? "").trim(),
    D: String(item.D ?? item.d ?? item.options?.D ?? "").trim()
  };
  const correct = String(item.correct ?? item.DapAnDung ?? item.dapAnDung ?? "A")
    .trim()
    .toUpperCase()
    .charAt(0);
  const explanation = String(item.explanation ?? item.GiaiThich ?? item.giaiThich ?? "").trim();

  return {
    stt: stt,
    question: questionText,
    options: options,
    correct: ["A", "B", "C", "D"].includes(correct) ? correct : "A",
    explanation: explanation
  };
}

// Cập nhật thông tin bài thi lên giao diện mở đầu
function renderExamMetadata() {
  document.title = CONFIG.EXAM_TITLE;
  DOM.headerExamName.textContent = CONFIG.EXAM_TITLE;
  DOM.examTitle.textContent = CONFIG.EXAM_TITLE;
  DOM.examDescription.textContent = CONFIG.EXAM_DESCRIPTION;
  DOM.metaTotalQuestions.textContent = state.rawQuestions.length + " câu";
  DOM.metaDuration.textContent = CONFIG.DURATION_MINUTES + " phút";

  // Điền danh sách gợi ý lớp cho datalist
  DOM.classSuggestions.innerHTML = "";
  CONFIG.CLASS_OPTIONS.forEach(function (cls) {
    const opt = document.createElement("option");
    opt.value = cls;
    DOM.classSuggestions.appendChild(opt);
  });
}

// Chuyển đổi giữa 3 màn hình: start | quiz | result
function showScreen(screenName) {
  DOM.screenStart.classList.toggle("hidden", screenName !== "start");
  DOM.screenQuiz.classList.toggle("hidden", screenName !== "quiz");
  DOM.screenResult.classList.toggle("hidden", screenName !== "result");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ==========================================================================
   2. ĐỌC THAM SỐ URL & TẢI BỘ CÂU HỎI (GOOGLE SHEETS HOẶC QUESTIONS.JSON)
   ========================================================================== */

// Đọc ?lop=... và ?ten=... từ URL (khi quét mã QR)
function prefillFromUrlParams() {
  const params = new URLSearchParams(window.location.search);
  const lop = params.get("lop") || params.get("class");
  const ten = params.get("ten") || params.get("hoTen") || params.get("name");

  if (lop && lop.trim()) {
    DOM.inputClass.value = lop.trim();
  }
  if (ten && ten.trim()) {
    DOM.inputName.value = ten.trim();
  }
}

// Gọi API với giới hạn thời gian chờ (timeout)
async function fetchJsonWithTimeout(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(function () {
    controller.abort();
  }, timeoutMs);

  try {
    const res = await fetch(url, { method: "GET", signal: controller.signal });
    if (!res.ok) {
      throw new Error("HTTP " + res.status);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// Áp dụng cấu hình từ sheet CAUHINH (nếu Google Sheets trả về)
function applyRemoteConfig(remoteCfg) {
  if (!remoteCfg || typeof remoteCfg !== "object") return;

  if (remoteCfg.TenBaiThi) CONFIG.EXAM_TITLE = String(remoteCfg.TenBaiThi).trim();
  if (remoteCfg.MoTa) CONFIG.EXAM_DESCRIPTION = String(remoteCfg.MoTa).trim();

  const duration = Number(remoteCfg.ThoiGianPhut);
  if (Number.isFinite(duration) && duration > 0) {
    CONFIG.DURATION_MINUTES = duration;
  }

  CONFIG.SHUFFLE_QUESTIONS = parseBoolean(remoteCfg.XaoTronCauHoi, CONFIG.SHUFFLE_QUESTIONS);
  CONFIG.SHUFFLE_OPTIONS = parseBoolean(remoteCfg.XaoTronDapAn, CONFIG.SHUFFLE_OPTIONS);
  CONFIG.ALLOW_REVIEW = parseBoolean(remoteCfg.ChoXemDapAn, CONFIG.ALLOW_REVIEW);

  if (typeof remoteCfg.DanhSachLop === "string" && remoteCfg.DanhSachLop.trim()) {
    CONFIG.CLASS_OPTIONS = remoteCfg.DanhSachLop.split(",")
      .map(function (s) { return s.trim(); })
      .filter(Boolean);
  }
}

// Tải câu hỏi từ Google Sheets; nếu chưa cấu hình hoặc lỗi mạng thì fallback sang questions.json
async function loadQuestions() {
  const apiUrl = (CONFIG.GOOGLE_SCRIPT_URL || "").trim();
  let loadedFromRemote = false;

  if (apiUrl && /^https?:\/\//i.test(apiUrl)) {
    try {
      const data = await fetchJsonWithTimeout(apiUrl, 12000);
      const rawList = Array.isArray(data) ? data : (Array.isArray(data.questions) ? data.questions : []);

      if (rawList.length > 0) {
        if (data && data.config) {
          applyRemoteConfig(data.config);
        }
        state.rawQuestions = rawList
          .map(normalizeQuestion)
          .filter(function (q) { return q.question.length > 0; });
        loadedFromRemote = state.rawQuestions.length > 0;
      }
    } catch (err) {
      console.warn("Không thể tải dữ liệu từ Google Sheets, chuyển sang questions.json:", err);
    }
  }

  if (loadedFromRemote) {
    state.isFallbackMode = false;
    DOM.connectionBadge.textContent = "Đã kết nối Google Sheets";
    DOM.connectionBadge.classList.add("badge-live");
    DOM.connectionBadge.classList.remove("hidden");
  } else {
    // Fallback sang file questions.json nội bộ
    try {
      const fallbackData = await fetchJsonWithTimeout(CONFIG.FALLBACK_QUESTIONS_URL, 8000);
      const list = Array.isArray(fallbackData)
        ? fallbackData
        : (Array.isArray(fallbackData.questions) ? fallbackData.questions : []);
      state.rawQuestions = list
        .map(normalizeQuestion)
        .filter(function (q) { return q.question.length > 0; });
      state.isFallbackMode = true;

      DOM.connectionBadge.textContent = "Chế độ chạy thử (Offline)";
      DOM.connectionBadge.classList.remove("badge-live");
      DOM.connectionBadge.classList.remove("hidden");

      if (apiUrl) {
        DOM.startAlert.className = "alert alert-warning";
        DOM.startAlert.textContent = "Không kết nối được Google Sheets. Đang tạm dùng bộ câu hỏi mẫu để kiểm tra giao diện.";
        DOM.startAlert.classList.remove("hidden");
      } else {
        DOM.startAlert.className = "alert alert-info";
        DOM.startAlert.textContent = "Đang dùng bộ câu hỏi mẫu (questions.json). Kết nối Google Sheets trong app.js để thu bài trực tuyến.";
        DOM.startAlert.classList.remove("hidden");
      }
    } catch (fallbackErr) {
      DOM.startAlert.className = "alert alert-danger";
      DOM.startAlert.textContent = "Không thể tải bộ câu hỏi. Nếu mở file trực tiếp (file://), hãy chạy qua Live Server hoặc GitHub Pages.";
      DOM.startAlert.classList.remove("hidden");
      DOM.btnStartExam.textContent = "Không có dữ liệu câu hỏi";
      return;
    }
  }

  renderExamMetadata();
  DOM.btnStartExam.disabled = false;
  DOM.btnStartExam.textContent = "Bắt đầu làm bài";

  // Kiểm tra xem có bài làm đang dở lưu trong localStorage không
  checkSavedProgress();
}

/* ==========================================================================
   3. LƯU & KHÔI PHỤC TIẾN ĐỘ (LOCALSTORAGE)
   ========================================================================== */

function saveProgressToStorage() {
  if (state.isSubmitted || state.examQuestions.length === 0) return;

  const snapshot = {
    examTitle: CONFIG.EXAM_TITLE,
    studentName: state.studentName,
    studentClass: state.studentClass,
    examQuestions: state.examQuestions,
    answers: state.answers,
    currentIndex: state.currentIndex,
    startTime: state.startTime,
    endTime: state.endTime
  };

  try {
    localStorage.setItem(CONFIG.STORAGE_KEY, JSON.stringify(snapshot));
  } catch (err) {
    console.warn("Không thể lưu tiến độ vào localStorage:", err);
  }
}

function clearSavedProgress() {
  try {
    localStorage.removeItem(CONFIG.STORAGE_KEY);
  } catch (err) {
    // Bỏ qua lỗi quyền truy cập storage
  }
}

function getSavedProgress() {
  try {
    const raw = localStorage.getItem(CONFIG.STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.examQuestions) || parsed.examQuestions.length === 0) {
      return null;
    }
    // Bỏ qua nếu bài lưu đã hết giờ quá 2 giờ
    if (parsed.endTime && Date.now() - parsed.endTime > 2 * 60 * 60 * 1000) {
      clearSavedProgress();
      return null;
    }
    return parsed;
  } catch (err) {
    return null;
  }
}

function checkSavedProgress() {
  const saved = getSavedProgress();
  if (!saved) {
    DOM.resumeBox.classList.add("hidden");
    return;
  }

  const answeredCount = Object.keys(saved.answers || {}).length;
  const remainSec = Math.max(0, Math.ceil((saved.endTime - Date.now()) / 1000));

  DOM.resumeText.textContent =
    "Phát hiện bài làm chưa nộp của " +
    saved.studentName +
    " (Lớp " +
    saved.studentClass +
    ") — đã chọn " +
    answeredCount +
    "/" +
    saved.examQuestions.length +
    " câu, còn lại " +
    formatSeconds(remainSec) +
    ".";
  DOM.resumeBox.classList.remove("hidden");
}

function resumeSavedExam() {
  const saved = getSavedProgress();
  if (!saved) {
    DOM.resumeBox.classList.add("hidden");
    return;
  }

  state.studentName = saved.studentName;
  state.studentClass = saved.studentClass;
  state.examQuestions = saved.examQuestions;
  state.answers = saved.answers || {};
  state.currentIndex = Math.min(saved.currentIndex || 0, saved.examQuestions.length - 1);
  state.startTime = saved.startTime;
  state.endTime = saved.endTime;
  state.isSubmitted = false;

  enterQuizScreen();

  // Nếu trong lúc tắt trình duyệt đã hết giờ thì tự động thu bài ngay
  if (Date.now() >= state.endTime) {
    finishExam(true);
  }
}

/* ==========================================================================
   4. BẮT ĐẦU & ĐIỀU KHIỂN BÀI THI
   ========================================================================== */

// Chuẩn bị bộ đề cho lượt thi mới (xáo trộn câu hỏi và xáo trộn 4 đáp án A/B/C/D)
function buildExamQuestions() {
  const orderedQuestions = CONFIG.SHUFFLE_QUESTIONS
    ? shuffleArray(state.rawQuestions)
    : state.rawQuestions.slice();

  const displayKeys = ["A", "B", "C", "D"];

  return orderedQuestions.map(function (q) {
    const origKeys = CONFIG.SHUFFLE_OPTIONS ? shuffleArray(displayKeys) : displayKeys.slice();
    let correctDisplayKey = "A";

    const displayOptions = origKeys.map(function (origKey, idx) {
      const displayKey = displayKeys[idx];
      if (origKey === q.correct) {
        correctDisplayKey = displayKey;
      }
      return {
        displayKey: displayKey,
        origKey: origKey,
        text: q.options[origKey] || ""
      };
    });

    return {
      stt: q.stt,
      question: q.question,
      displayOptions: displayOptions,
      correctDisplayKey: correctDisplayKey,
      correctOrigKey: q.correct,
      explanation: q.explanation
    };
  });
}

function startNewExam(studentName, studentClass) {
  clearSavedProgress();

  state.studentName = studentName;
  state.studentClass = studentClass;
  state.examQuestions = buildExamQuestions();
  state.answers = {};
  state.currentIndex = 0;
  state.isSubmitted = false;
  state.lastPayload = null;
  state.lastResult = null;

  const now = Date.now();
  state.startTime = now;
  state.endTime = now + CONFIG.DURATION_MINUTES * 60 * 1000;

  saveProgressToStorage();
  enterQuizScreen();
}

function enterQuizScreen() {
  DOM.quizStudentName.textContent = state.studentName;
  DOM.quizStudentClass.textContent = "Lớp: " + state.studentClass;

  showScreen("quiz");
  renderQuestionNav();
  renderCurrentQuestion();
  updateProgressUI();
  startCountdownTimer();
}

// Đồng hồ đếm ngược theo mốc thời gian thực (tránh trôi giờ trên điện thoại)
function startCountdownTimer() {
  stopCountdownTimer();

  const tick = function () {
    const remainMs = state.endTime - Date.now();
    const remainSec = Math.max(0, Math.ceil(remainMs / 1000));
    DOM.timerDisplay.textContent = formatSeconds(remainSec);

    DOM.timerBox.classList.remove("timer-warning", "timer-danger");
    if (remainSec <= 60) {
      DOM.timerBox.classList.add("timer-danger");
    } else if (remainSec <= Math.max(120, CONFIG.DURATION_MINUTES * 60 * 0.2)) {
      DOM.timerBox.classList.add("timer-warning");
    }

    if (remainMs <= 0) {
      stopCountdownTimer();
      finishExam(true);
    }
  };

  tick();
  state.timerInterval = setInterval(tick, 500);
}

function stopCountdownTimer() {
  if (state.timerInterval) {
    clearInterval(state.timerInterval);
    state.timerInterval = null;
  }
}

// Hiển thị câu hỏi hiện tại và 4 nút đáp án
function renderCurrentQuestion() {
  const total = state.examQuestions.length;
  const idx = state.currentIndex;
  const currentQ = state.examQuestions[idx];
  const selectedKey = state.answers[idx] || null;

  DOM.questionCounter.textContent = "Câu " + (idx + 1) + " / " + total;
  DOM.questionText.textContent = currentQ.question;

  if (selectedKey) {
    DOM.questionStatus.textContent = "Đã chọn đáp án " + selectedKey;
    DOM.questionStatus.classList.add("answered");
  } else {
    DOM.questionStatus.textContent = "Chưa trả lời";
    DOM.questionStatus.classList.remove("answered");
  }

  DOM.optionsContainer.innerHTML = "";
  currentQ.displayOptions.forEach(function (opt) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "option-btn" + (selectedKey === opt.displayKey ? " selected" : "");
    btn.setAttribute("role", "radio");
    btn.setAttribute("aria-checked", selectedKey === opt.displayKey ? "true" : "false");

    const keySpan = document.createElement("span");
    keySpan.className = "option-key";
    keySpan.textContent = opt.displayKey;

    const textSpan = document.createElement("span");
    textSpan.className = "option-text";
    textSpan.textContent = opt.text;

    btn.appendChild(keySpan);
    btn.appendChild(textSpan);

    btn.addEventListener("click", function () {
      selectAnswer(idx, opt.displayKey);
    });

    DOM.optionsContainer.appendChild(btn);
  });

  DOM.btnPrev.disabled = idx === 0;
  DOM.btnNext.textContent = idx === total - 1 ? "Hoàn tất & Nộp bài" : "Câu tiếp theo";

  updateQuestionNavStates();
}

function selectAnswer(questionIndex, displayKey) {
  if (state.isSubmitted) return;
  state.answers[questionIndex] = displayKey;
  saveProgressToStorage();
  renderCurrentQuestion();
  updateProgressUI();
}

// Vẽ bảng điều hướng số câu hỏi
function renderQuestionNav() {
  DOM.questionNav.innerHTML = "";
  state.examQuestions.forEach(function (_q, idx) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "nav-btn";
    btn.textContent = String(idx + 1);
    btn.setAttribute("aria-label", "Chuyển đến câu " + (idx + 1));
    btn.addEventListener("click", function () {
      goToQuestion(idx);
    });
    DOM.questionNav.appendChild(btn);
  });
  updateQuestionNavStates();
}

function updateQuestionNavStates() {
  const buttons = DOM.questionNav.querySelectorAll(".nav-btn");
  buttons.forEach(function (btn, idx) {
    btn.classList.toggle("answered", Boolean(state.answers[idx]));
    btn.classList.toggle("current", idx === state.currentIndex);
  });
}

function updateProgressUI() {
  const total = state.examQuestions.length;
  const answered = Object.keys(state.answers).length;
  const percent = total > 0 ? Math.round((answered / total) * 100) : 0;

  DOM.progressText.textContent = answered + " / " + total + " câu";
  DOM.progressBarFill.style.width = percent + "%";
}

function goToQuestion(index) {
  if (index < 0 || index >= state.examQuestions.length) return;
  state.currentIndex = index;
  saveProgressToStorage();
  renderCurrentQuestion();
}

/* ==========================================================================
   5. HỘP THOẠI XÁC NHẬN & CHẤM ĐIỂM + GỬI GOOGLE SHEETS
   ========================================================================== */

function openSubmitConfirmModal() {
  const total = state.examQuestions.length;
  const answered = Object.keys(state.answers).length;
  const unanswered = total - answered;

  DOM.modalConfirmBody.innerHTML = "";

  const p1 = document.createElement("p");
  p1.style.margin = "0 0 8px";
  p1.textContent = "Bạn đã hoàn thành " + answered + " / " + total + " câu hỏi.";
  DOM.modalConfirmBody.appendChild(p1);

  if (unanswered > 0) {
    const warn = document.createElement("div");
    warn.className = "alert alert-warning";
    warn.style.margin = "10px 0 0";
    warn.textContent = "Lưu ý: Vẫn còn " + unanswered + " câu chưa chọn đáp án. Bạn có chắc chắn muốn nộp bài không?";
    DOM.modalConfirmBody.appendChild(warn);
  } else {
    const ok = document.createElement("p");
    ok.style.margin = "0";
    ok.textContent = "Bạn đã trả lời tất cả các câu hỏi. Nhấn xác nhận để nộp bài và xem điểm.";
    DOM.modalConfirmBody.appendChild(ok);
  }

  DOM.modalConfirm.classList.remove("hidden");
}

function closeSubmitConfirmModal() {
  DOM.modalConfirm.classList.add("hidden");
}

// Chấm điểm, hiển thị kết quả và gửi dữ liệu lên Google Sheets
function finishExam(isAutoSubmit) {
  if (state.isSubmitted) return;
  state.isSubmitted = true;

  stopCountdownTimer();
  closeSubmitConfirmModal();
  clearSavedProgress();

  const total = state.examQuestions.length;
  let correctCount = 0;
  const detailParts = [];

  state.examQuestions.forEach(function (q, idx) {
    const chosenDisplay = state.answers[idx] || "";
    const chosenOption = q.displayOptions.find(function (opt) {
      return opt.displayKey === chosenDisplay;
    });
    const chosenOrig = chosenOption ? chosenOption.origKey : "-";
    const isCorrect = chosenDisplay === q.correctDisplayKey;

    if (isCorrect) {
      correctCount += 1;
      detailParts.push("C" + q.stt + ":" + chosenOrig + "(Dung)");
    } else if (!chosenDisplay) {
      detailParts.push("C" + q.stt + ":-(BoTrong)");
    } else {
      detailParts.push("C" + q.stt + ":" + chosenOrig + "(Sai-" + q.correctOrigKey + ")");
    }
  });

  // Điểm thang 10, làm tròn 2 chữ số thập phân
  const rawScore = total > 0 ? (correctCount / total) * 10 : 0;
  const score = Math.round(rawScore * 100) / 100;
  const percent = total > 0 ? Math.round((correctCount / total) * 100) : 0;

  const maxDurationSec = CONFIG.DURATION_MINUTES * 60;
  const elapsedSec = Math.min(maxDurationSec, Math.max(1, Math.round((Date.now() - state.startTime) / 1000)));
  const durationFormatted = formatSeconds(elapsedSec);

  state.lastResult = {
    correctCount: correctCount,
    total: total,
    score: score,
    percent: percent,
    durationFormatted: durationFormatted,
    isAutoSubmit: Boolean(isAutoSubmit)
  };

  state.lastPayload = {
    hoTen: state.studentName,
    lop: state.studentClass,
    soCauDung: correctCount,
    tongCau: total,
    diem: score,
    thoiGianLamBai: durationFormatted,
    chiTietBaiLam: detailParts.join(" | "),
    tenBaiThi: CONFIG.EXAM_TITLE
  };

  renderResultScreen();
  showScreen("result");
  submitResultToGoogleSheets();
}

function renderResultScreen() {
  const r = state.lastResult;
  const autoNote = r.isAutoSubmit ? " • Đã hết giờ (tự động thu bài)" : "";
  DOM.resultStudentInfo.textContent = state.studentName + " — Lớp " + state.studentClass + autoNote;
  DOM.resultScore.textContent = r.score.toFixed(1).replace(/\.0$/, "");
  DOM.resultCorrect.textContent = r.correctCount + " / " + r.total;
  DOM.resultDuration.textContent = r.durationFormatted;
  DOM.resultPercent.textContent = r.percent + "%";

  // Ẩn danh sách xem lại ban đầu; chỉ hiện nút nếu cho phép xem đáp án
  DOM.reviewContainer.classList.add("hidden");
  DOM.reviewContainer.innerHTML = "";
  DOM.btnToggleReview.classList.toggle("hidden", !CONFIG.ALLOW_REVIEW);
  DOM.btnToggleReview.textContent = "Xem lại đáp án và giải thích";
}

function setSyncStatus(type, message, showRetry) {
  DOM.syncStatusBox.className = "alert alert-" + type;
  DOM.syncStatusText.textContent = message;
  DOM.btnRetrySync.classList.toggle("hidden", !showRetry);
}

// Gửi kết quả lên Google Sheets dùng text/plain để tránh lỗi CORS preflight trên GitHub Pages
async function submitResultToGoogleSheets() {
  const apiUrl = (CONFIG.GOOGLE_SCRIPT_URL || "").trim();

  if (!apiUrl || !/^https?:\/\//i.test(apiUrl)) {
    setSyncStatus(
      "info",
      "Đang ở chế độ chạy thử (chưa gắn link Google Sheets). Kết quả chỉ hiển thị trên máy này.",
      false
    );
    return;
  }

  if (!state.lastPayload) return;

  setSyncStatus("info", "Đang gửi điểm bài làm lên Google Sheets...", false);
  DOM.btnRetrySync.disabled = true;

  const controller = new AbortController();
  const timer = setTimeout(function () {
    controller.abort();
  }, 15000);

  try {
    const response = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify(state.lastPayload),
      redirect: "follow",
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error("HTTP " + response.status);
    }

    const resData = await response.json();
    if (resData && resData.status === "success") {
      setSyncStatus("success", "Đã gửi và lưu kết quả thành công lên hệ thống Google Sheets.", false);
    } else {
      throw new Error((resData && resData.message) || "Phản hồi không hợp lệ");
    }
  } catch (err) {
    console.error("Lỗi gửi điểm lên Google Sheets:", err);
    setSyncStatus(
      "danger",
      "Chưa gửi được kết quả lên hệ thống (mạng yếu hoặc mất kết nối). Vui lòng nhấn 'Thử gửi lại'.",
      true
    );
  } finally {
    clearTimeout(timer);
    DOM.btnRetrySync.disabled = false;
  }
}

/* ==========================================================================
   6. XEM LẠI ĐÁP ÁN ĐÚNG / SAI VÀ GIẢI THÍCH
   ========================================================================== */

function renderReviewSection() {
  DOM.reviewContainer.innerHTML = "";

  state.examQuestions.forEach(function (q, idx) {
    const chosenKey = state.answers[idx] || "";
    const isCorrect = chosenKey === q.correctDisplayKey;

    const card = document.createElement("article");
    card.className = "review-card";

    // Tiêu đề câu & nhãn Đúng / Sai / Bỏ trống
    const head = document.createElement("div");
    head.className = "review-card-head";

    const qNum = document.createElement("strong");
    qNum.textContent = "Câu " + (idx + 1);

    const tag = document.createElement("span");
    if (isCorrect) {
      tag.className = "review-tag tag-correct";
      tag.textContent = "Chính xác";
    } else if (!chosenKey) {
      tag.className = "review-tag tag-blank";
      tag.textContent = "Chưa trả lời";
    } else {
      tag.className = "review-tag tag-wrong";
      tag.textContent = "Chưa đúng";
    }

    head.appendChild(qNum);
    head.appendChild(tag);
    card.appendChild(head);

    // Nội dung câu hỏi
    const qText = document.createElement("p");
    qText.className = "review-question";
    qText.textContent = q.question;
    card.appendChild(qText);

    // 4 đáp án
    const optList = document.createElement("div");
    optList.className = "review-options";

    q.displayOptions.forEach(function (opt) {
      const optRow = document.createElement("div");
      optRow.className = "review-option";

      const isThisCorrect = opt.displayKey === q.correctDisplayKey;
      const isThisChosen = opt.displayKey === chosenKey;

      if (isThisCorrect) {
        optRow.classList.add("opt-correct");
      } else if (isThisChosen && !isThisCorrect) {
        optRow.classList.add("opt-wrong");
      }

      const optContent = document.createElement("span");
      optContent.textContent = opt.displayKey + ". " + opt.text;
      optRow.appendChild(optContent);

      if (isThisCorrect || isThisChosen) {
        const label = document.createElement("span");
        label.className = "review-opt-label";
        if (isThisCorrect && isThisChosen) {
          label.textContent = "Bạn chọn (Đúng)";
        } else if (isThisCorrect) {
          label.textContent = "Đáp án đúng";
        } else {
          label.textContent = "Bạn chọn";
        }
        optRow.appendChild(label);
      }

      optList.appendChild(optRow);
    });

    card.appendChild(optList);

    // Giải thích (nếu có)
    if (q.explanation) {
      const exp = document.createElement("div");
      exp.className = "review-explanation";
      const strong = document.createElement("strong");
      strong.textContent = "Giải thích: ";
      exp.appendChild(strong);
      exp.appendChild(document.createTextNode(q.explanation));
      card.appendChild(exp);
    }

    DOM.reviewContainer.appendChild(card);
  });
}

function toggleReview() {
  const isHidden = DOM.reviewContainer.classList.contains("hidden");
  if (isHidden) {
    if (DOM.reviewContainer.childElementCount === 0) {
      renderReviewSection();
    }
    DOM.reviewContainer.classList.remove("hidden");
    DOM.btnToggleReview.textContent = "Ẩn chi tiết đáp án";
  } else {
    DOM.reviewContainer.classList.add("hidden");
    DOM.btnToggleReview.textContent = "Xem lại đáp án và giải thích";
  }
}

/* ==========================================================================
   7. GẮN SỰ KIỆN & KHỞI CHẠY
   ========================================================================== */

function bindEvents() {
  // Gửi form bắt đầu làm bài
  DOM.startForm.addEventListener("submit", function (e) {
    e.preventDefault();
    DOM.formError.classList.add("hidden");

    const name = DOM.inputName.value.trim();
    const cls = DOM.inputClass.value.trim();

    if (!name) {
      DOM.formError.textContent = "Vui lòng nhập Họ và tên học sinh.";
      DOM.formError.classList.remove("hidden");
      DOM.inputName.focus();
      return;
    }

    if (!cls) {
      DOM.formError.textContent = "Vui lòng chọn hoặc nhập tên Lớp.";
      DOM.formError.classList.remove("hidden");
      DOM.inputClass.focus();
      return;
    }

    if (state.rawQuestions.length === 0) {
      DOM.formError.textContent = "Chưa có câu hỏi để bắt đầu làm bài.";
      DOM.formError.classList.remove("hidden");
      return;
    }

    startNewExam(name, cls);
  });

  // Khôi phục hoặc hủy bài thi đang lưu
  DOM.btnResumeExam.addEventListener("click", resumeSavedExam);
  DOM.btnDiscardSaved.addEventListener("click", function () {
    clearSavedProgress();
    DOM.resumeBox.classList.add("hidden");
  });

  // Điều hướng câu hỏi
  DOM.btnPrev.addEventListener("click", function () {
    goToQuestion(state.currentIndex - 1);
  });

  DOM.btnNext.addEventListener("click", function () {
    if (state.currentIndex === state.examQuestions.length - 1) {
      openSubmitConfirmModal();
    } else {
      goToQuestion(state.currentIndex + 1);
    }
  });

  // Nút nộp bài & hộp thoại xác nhận
  DOM.btnSubmitTop.addEventListener("click", openSubmitConfirmModal);
  DOM.btnSubmitSidebar.addEventListener("click", openSubmitConfirmModal);
  DOM.btnCancelSubmit.addEventListener("click", closeSubmitConfirmModal);
  DOM.btnConfirmSubmit.addEventListener("click", function () {
    finishExam(false);
  });

  // Đóng hộp thoại khi bấm ra ngoài nền mờ
  DOM.modalConfirm.addEventListener("click", function (e) {
    if (e.target === DOM.modalConfirm) {
      closeSubmitConfirmModal();
    }
  });

  // Thử gửi lại điểm nếu mạng lỗi
  DOM.btnRetrySync.addEventListener("click", submitResultToGoogleSheets);

  // Xem lại đáp án & Làm lại bài thi
  DOM.btnToggleReview.addEventListener("click", toggleReview);
  DOM.btnRestart.addEventListener("click", function () {
    clearSavedProgress();
    DOM.resumeBox.classList.add("hidden");
    showScreen("start");
  });

  // Hỗ trợ phím mũi tên trái/phải khi đang làm bài
  document.addEventListener("keydown", function (e) {
    if (DOM.screenQuiz.classList.contains("hidden") || !DOM.modalConfirm.classList.contains("hidden")) {
      return;
    }
    if (e.key === "ArrowLeft") {
      goToQuestion(state.currentIndex - 1);
    } else if (e.key === "ArrowRight" && state.currentIndex < state.examQuestions.length - 1) {
      goToQuestion(state.currentIndex + 1);
    }
  });
}

// Khởi chạy ứng dụng khi tải xong trang
document.addEventListener("DOMContentLoaded", function () {
  prefillFromUrlParams();
  bindEvents();
  loadQuestions();
});
