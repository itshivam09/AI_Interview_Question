/**
 * InterviewIQ Pro - Client Application Logic
 * RAG AI Interview, JD Matching, Adaptive Follow-ups & Scorecard System
 */

document.addEventListener('DOMContentLoaded', () => {
  if (window.lucide) {
    window.lucide.createIcons();
  }

  const STORAGE_KEY_API = 'interviewiq_gemini_key';
  const STORAGE_KEY_THEME = 'interviewiq_theme';
  const STORAGE_KEY_TOKEN = 'interviewiq_auth_token';
  const STORAGE_KEY_USER = 'interviewiq_auth_user';
  const STORAGE_KEY_GUEST = 'interviewiq_guest_id';

  function getOrCreateGuestId() {
    let gid = localStorage.getItem(STORAGE_KEY_GUEST);
    if (!gid) {
      gid = 'guest_' + (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now());
      localStorage.setItem(STORAGE_KEY_GUEST, gid);
    }
    return gid;
  }

  let savedUser = null;
  try {
    savedUser = JSON.parse(localStorage.getItem(STORAGE_KEY_USER) || 'null');
  } catch (e) {
    savedUser = null;
  }

  // State
  const state = {
    resumeId: null,
    sessionId: null,
    currentQuestionIndex: 1,
    totalQuestions: 5,
    activeQuestion: null,
    lastScorecardData: null,
    timerInterval: null,
    secondsElapsed: 0,
    questionSecondsElapsed: 0,
    isRecording: false,
    recognition: null,
    ttsEnabled: false,
    codeMode: false,
    hasServerKey: false,
    apiKey: localStorage.getItem(STORAGE_KEY_API) || '',
    activeFollowupQuestion: '',
    guestId: getOrCreateGuestId(),
    guestRemaining: 2,
    guestLimit: 2,
    authToken: localStorage.getItem(STORAGE_KEY_TOKEN) || '',
    user: savedUser,
    googleClientId: '',
    postLoginAction: null
  };

  // Elements: Stages & Header
  const stageSetup = document.getElementById('stage-setup');
  const stageInterview = document.getElementById('stage-interview');
  const stageScorecard = document.getElementById('stage-scorecard');
  const btnResetApp = document.getElementById('btn-reset-app');
  const btnApiKey = document.getElementById('btn-api-key');
  const apiKeyStatusDot = document.getElementById('api-key-status-dot');
  const apiKeyBtnLabel = document.getElementById('api-key-btn-label');
  const btnHistory = document.getElementById('btn-history');
  const btnThemeToggle = document.getElementById('btn-theme-toggle');
  const guestQuotaPill = document.getElementById('guest-quota-pill');
  const btnOpenAuth = document.getElementById('btn-open-auth');
  const userProfileChip = document.getElementById('user-profile-chip');
  const userAvatarLetter = document.getElementById('user-avatar-letter');
  const userChipName = document.getElementById('user-chip-name');
  const btnLogout = document.getElementById('btn-logout');

  // Stage 1 Elements
  const tabUploadFile = document.getElementById('tab-upload-file');
  const tabPasteText = document.getElementById('tab-paste-text');
  const panelUploadFile = document.getElementById('panel-upload-file');
  const panelPasteText = document.getElementById('panel-paste-text');
  const btnLoadSample = document.getElementById('btn-load-sample');
  const pasteResumeTextarea = document.getElementById('paste-resume-textarea');
  const btnSubmitPastedResume = document.getElementById('btn-submit-pasted-resume');

  const dropzone = document.getElementById('dropzone');
  const resumeFileInput = document.getElementById('resume-file-input');
  const dropzoneContent = document.getElementById('dropzone-content');
  const uploadSpinner = document.getElementById('upload-spinner');
  const uploadSuccess = document.getElementById('upload-success');
  const uploadedFilename = document.getElementById('uploaded-filename');
  const uploadedMeta = document.getElementById('uploaded-meta');
  const btnReupload = document.getElementById('btn-reupload');
  const sectionsPreview = document.getElementById('sections-preview');
  const detectedTags = document.getElementById('detected-tags');
  const ragEmbeddingBadge = document.getElementById('rag-embedding-badge');

  // JD Analyzer Elements
  const jobDescriptionInput = document.getElementById('job-description-input');
  const btnAnalyzeJd = document.getElementById('btn-analyze-jd');
  const jdAnalysisResult = document.getElementById('jd-analysis-result');
  const jdMatchScore = document.getElementById('jd-match-score');
  const jdGapSummary = document.getElementById('jd-gap-summary');
  const jdMatchingSkills = document.getElementById('jd-matching-skills');
  const jdMissingSkills = document.getElementById('jd-missing-skills');

  const interviewConfigForm = document.getElementById('interview-config-form');
  const btnStartInterview = document.getElementById('btn-start-interview');
  const ctaHint = document.getElementById('cta-hint');
  const targetRoleInput = document.getElementById('target-role');
  const rolePills = document.querySelectorAll('.role-pill');

  // Stage 2 Elements
  const currentQNum = document.getElementById('current-q-num');
  const totalQNum = document.getElementById('total-q-num');
  const questionCategory = document.getElementById('question-category');
  const interviewProgressFill = document.getElementById('interview-progress-fill');
  const interviewTimer = document.getElementById('interview-timer');
  const questionTimer = document.getElementById('question-timer');
  const btnTtsToggle = document.getElementById('btn-tts-toggle');
  const ttsLabel = document.getElementById('tts-label');
  const btnSpeakQuestion = document.getElementById('btn-speak-question');
  const activeQuestionText = document.getElementById('active-question-text');
  const activeResumeContext = document.getElementById('active-resume-context');

  const answerInput = document.getElementById('answer-input');
  const wordCount = document.getElementById('word-count');
  const btnToggleCodeMode = document.getElementById('btn-toggle-code-mode');
  const codeModeLabel = document.getElementById('code-mode-label');
  const btnGetHint = document.getElementById('btn-get-hint');
  const hintBanner = document.getElementById('hint-banner');
  const hintText = document.getElementById('hint-text');
  const btnVoiceInput = document.getElementById('btn-voice-input');
  const micStatusText = document.getElementById('mic-status-text');
  const btnSubmitAnswer = document.getElementById('btn-submit-answer');
  const submitBtnText = document.getElementById('submit-btn-text');
  const btnSkipQuestion = document.getElementById('btn-skip-question');

  // Evaluation Drawer Elements
  const evaluationDrawer = document.getElementById('evaluation-drawer');
  const evalStatusBadge = document.getElementById('eval-status-badge');
  const evalScoreNum = document.getElementById('eval-score-num');
  const evalSourceBadge = document.getElementById('eval-source-badge');
  const evalFeedback = document.getElementById('eval-feedback');
  const evalRagEvidenceBox = document.getElementById('eval-rag-evidence-box');
  const evalRagEvidenceList = document.getElementById('eval-rag-evidence-list');
  const evalStrengthsList = document.getElementById('eval-strengths-list');
  const evalImprovementsList = document.getElementById('eval-improvements-list');
  const evalIdealAnswer = document.getElementById('eval-ideal-answer');
  const btnRequestFollowup = document.getElementById('btn-request-followup');
  const followupContainer = document.getElementById('followup-container');
  const followupFocusText = document.getElementById('followup-focus-text');
  const followupQuestionText = document.getElementById('followup-question-text');
  const followupAnswerInput = document.getElementById('followup-answer-input');
  const btnSubmitFollowup = document.getElementById('btn-submit-followup');
  const followupResultBox = document.getElementById('followup-result-box');
  const btnNextQuestion = document.getElementById('btn-next-question');
  const nextQText = document.getElementById('next-q-text');
  const btnCloseEval = document.getElementById('btn-close-eval');

  // Stage 3 Elements (Scorecard)
  const scorecardRole = document.getElementById('scorecard-role');
  const scorecardDifficulty = document.getElementById('scorecard-difficulty');
  const scorecardMode = document.getElementById('scorecard-mode');
  const scorecardSessionId = document.getElementById('scorecard-session-id');
  const scorePercentageVal = document.getElementById('score-percentage-val');
  const scoreCircleFill = document.getElementById('score-circle-fill');
  const hiringRecommendationBadge = document.getElementById('hiring-recommendation-badge');
  const statTotalQ = document.getElementById('stat-total-q');
  const statCorrectCount = document.getElementById('stat-correct-count');
  const statPartialCount = document.getElementById('stat-partial-count');
  const statIncorrectCount = document.getElementById('stat-incorrect-count');
  const scorecardExecutiveSummary = document.getElementById('scorecard-executive-summary');
  const scorecardTopStrengths = document.getElementById('scorecard-top-strengths');
  const scorecardAreasGrowth = document.getElementById('scorecard-areas-growth');
  const skillBreakdownContainer = document.getElementById('skill-breakdown-container');
  const questionsReviewAccordion = document.getElementById('questions-review-accordion');
  const btnPrintScorecard = document.getElementById('btn-print-scorecard');
  const btnExportMd = document.getElementById('btn-export-md');
  const btnExportJson = document.getElementById('btn-export-json');
  const btnRestartInterview = document.getElementById('btn-restart-interview');

  // Modals
  const modalApiKey = document.getElementById('modal-api-key');
  const btnCloseApiModal = document.getElementById('btn-close-api-modal');
  const inputGeminiKey = document.getElementById('input-gemini-key');
  const btnSaveApiKey = document.getElementById('btn-save-api-key');
  const btnClearApiKey = document.getElementById('btn-clear-api-key');
  const apiKeyServerInfo = document.getElementById('api-key-server-info');
  const apiKeyMissingInfo = document.getElementById('api-key-missing-info');

  const modalHistory = document.getElementById('modal-history');
  const btnCloseHistoryModal = document.getElementById('btn-close-history-modal');
  const historyListContainer = document.getElementById('history-list-container');

  // Auth Modal Elements
  const modalAuth = document.getElementById('modal-auth');
  const btnCloseAuthModal = document.getElementById('btn-close-auth-modal');
  const authAlertBox = document.getElementById('auth-alert-box');
  const authTabs = document.querySelectorAll('[data-auth-tab]');
  const formLogin = document.getElementById('form-login');
  const loginIdentifier = document.getElementById('login-identifier');
  const loginPassword = document.getElementById('login-password');
  const formRegister = document.getElementById('form-register');
  const regName = document.getElementById('reg-name');
  const regEmail = document.getElementById('reg-email');
  const regPhone = document.getElementById('reg-phone');
  const regPassword = document.getElementById('reg-password');
  const btnSubmitRegister = document.getElementById('btn-submit-register');
  const regOtpStep = document.getElementById('reg-otp-step');
  const regOtpNotice = document.getElementById('reg-otp-notice');
  const regOtpCode = document.getElementById('reg-otp-code');
  const btnVerifyRegOtp = document.getElementById('btn-verify-reg-otp');
  const btnResendRegOtp = document.getElementById('btn-resend-reg-otp');
  const btnBackReg = document.getElementById('btn-back-reg');
  const formOtp = document.getElementById('form-otp');
  const otpName = document.getElementById('otp-name');
  const otpPhone = document.getElementById('otp-phone');
  const btnSendOtp = document.getElementById('btn-send-otp');
  const otpVerifySection = document.getElementById('otp-verify-section');
  const otpDevNotice = document.getElementById('otp-dev-notice');
  const otpCode = document.getElementById('otp-code');
  const btnVerifyOtp = document.getElementById('btn-verify-otp');
  const googleBtnRender = document.getElementById('google-btn-render');
  const googleNotConfigured = document.getElementById('google-not-configured');

  // ================= UTILITIES =================
  function escapeHtml(value) {
    const str = String(value ?? '');
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildHeaders(includeJson = true) {
    const headers = {};
    if (includeJson) headers['Content-Type'] = 'application/json';
    if (state.apiKey) headers['x-api-key'] = state.apiKey;
    if (state.guestId) headers['x-guest-id'] = state.guestId;
    if (state.authToken) headers['Authorization'] = `Bearer ${state.authToken}`;
    return headers;
  }

  async function safeFetchJson(url, options = {}) {
    const res = await fetch(url, options);
    const rawText = await res.text();
    let data = null;

    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch (e) {
        if (!res.ok) {
          throw new Error(`Server error (HTTP ${res.status}): ${rawText.slice(0, 160)}`);
        }
        throw new Error(`Invalid JSON from server (HTTP ${res.status}).`);
      }
    }

    if (!res.ok) {
      const detail = (data && (data.detail || data.message)) || `HTTP ${res.status} — empty server response (check server logs / restart uvicorn).`;
      const err = new Error(detail);
      err.status = res.status;
      throw err;
    }

    if (!data) {
      throw new Error(`Empty response from server (HTTP ${res.status}). If using Dev Tunnels, the request may have timed out — try restarting the server.`);
    }

    return data;
  }

  function formatTime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const secs = (totalSeconds % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  }

  function showStage(stageId) {
    [stageSetup, stageInterview, stageScorecard].forEach(el => el.classList.remove('active'));
    document.getElementById(stageId).classList.add('active');

    if (stageId === 'stage-interview') {
      btnResetApp.style.display = 'inline-flex';
    } else if (stageId === 'stage-setup') {
      btnResetApp.style.display = 'none';
      stopTimer();
      stopSpeaking();
    } else {
      btnResetApp.style.display = 'inline-flex';
      stopSpeaking();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (window.lucide) window.lucide.createIcons();
  }

  // Timers (Total + Per Question)
  function startTimer(resetTotal = true) {
    if (resetTotal) state.secondsElapsed = 0;
    state.questionSecondsElapsed = 0;
    interviewTimer.textContent = formatTime(state.secondsElapsed);
    questionTimer.textContent = formatTime(state.questionSecondsElapsed);
    clearInterval(state.timerInterval);
    state.timerInterval = setInterval(() => {
      state.secondsElapsed++;
      state.questionSecondsElapsed++;
      interviewTimer.textContent = formatTime(state.secondsElapsed);
      questionTimer.textContent = formatTime(state.questionSecondsElapsed);
    }, 1000);
  }

  function stopTimer() {
    clearInterval(state.timerInterval);
  }

  // Text-to-Speech (TTS)
  function speakText(text) {
    if (!('speechSynthesis' in window) || !text) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.0;
    utter.pitch = 1.0;
    window.speechSynthesis.speak(utter);
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  // ================= API KEY MANAGEMENT =================
  function updateApiKeyIndicator() {
    const hasKey = Boolean(state.apiKey || state.hasServerKey);
    apiKeyStatusDot.className = `status-dot ${hasKey ? 'online' : 'warn'}`;
    if (state.apiKey) {
      btnApiKey.classList.add('key-active');
      apiKeyBtnLabel.textContent = 'Custom Key';
    } else if (state.hasServerKey) {
      btnApiKey.classList.remove('key-active');
      apiKeyBtnLabel.textContent = 'Server Key';
    } else {
      btnApiKey.classList.remove('key-active');
      apiKeyBtnLabel.textContent = 'Add API Key';
    }

    apiKeyServerInfo.style.display = state.hasServerKey ? 'block' : 'none';
    apiKeyMissingInfo.style.display = !hasKey ? 'block' : 'none';
  }

  async function checkServerHealth() {
    try {
      const data = await safeFetchJson('/api/health', { headers: buildHeaders(false) });
      state.hasServerKey = Boolean(data.has_server_gemini_key);
    } catch (e) {
      console.warn('Server check failed', e);
    }
    updateApiKeyIndicator();
  }
  checkServerHealth();

  // ================= AUTHENTICATION & GUEST QUOTA =================
  function updateAuthUI() {
    if (state.user && state.authToken) {
      btnOpenAuth.style.display = 'none';
      guestQuotaPill.style.display = 'none';
      userProfileChip.style.display = 'inline-flex';
      const displayName = state.user.name || state.user.email || state.user.phone || 'User';
      userChipName.textContent = displayName;
      userAvatarLetter.textContent = displayName.charAt(0).toUpperCase();
    } else {
      btnOpenAuth.style.display = 'inline-flex';
      userProfileChip.style.display = 'none';
      guestQuotaPill.style.display = 'inline-flex';
      const rem = Math.max(0, state.guestRemaining);
      guestQuotaPill.textContent = `Guest: ${rem}/${state.guestLimit} left`;
      guestQuotaPill.classList.toggle('exhausted', rem <= 0);
    }
  }

  function showAuthAlert(message, type = 'error') {
    if (!message) {
      authAlertBox.style.display = 'none';
      return;
    }
    authAlertBox.className = `alert-box ${type}`;
    authAlertBox.textContent = message;
    authAlertBox.style.display = 'block';
  }

  function openAuthModal(message = '', defaultTab = 'login', postAction = null) {
    state.postLoginAction = postAction;
    showAuthAlert(message, message ? 'error' : '');
    switchAuthTab(defaultTab);
    modalAuth.style.display = 'flex';
    initGoogleSignInButton();
  }

  function switchAuthTab(tabName) {
    authTabs.forEach(t => t.classList.toggle('active', t.dataset.authTab === tabName));
    formLogin.style.display = tabName === 'login' ? 'flex' : 'none';
    formRegister.style.display = tabName === 'register' ? 'flex' : 'none';
    regOtpStep.style.display = 'none';
    formOtp.style.display = tabName === 'otp' ? 'flex' : 'none';
  }

  let pendingRegEmail = '';
  function showRegistrationOtpStep(email, message, devOtp = null) {
    pendingRegEmail = email;
    authTabs.forEach(t => t.classList.toggle('active', t.dataset.authTab === 'register'));
    formLogin.style.display = 'none';
    formRegister.style.display = 'none';
    formOtp.style.display = 'none';
    regOtpNotice.textContent = devOtp
      ? `${message} Dev OTP: ${devOtp}`
      : (message || 'OTP sent. Check your email.');
    regOtpCode.value = '';
    regOtpStep.style.display = 'flex';
  }

  authTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      showAuthAlert('');
      switchAuthTab(tab.dataset.authTab);
    });
  });

  function saveAuthSession(data) {
    state.authToken = data.access_token;
    state.user = data.user;
    localStorage.setItem(STORAGE_KEY_TOKEN, data.access_token);
    localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(data.user));
    updateAuthUI();
    modalAuth.style.display = 'none';
    if (typeof state.postLoginAction === 'function') {
      const action = state.postLoginAction;
      state.postLoginAction = null;
      action();
    }
  }

  function logoutUser() {
    state.authToken = '';
    state.user = null;
    localStorage.removeItem(STORAGE_KEY_TOKEN);
    localStorage.removeItem(STORAGE_KEY_USER);
    updateAuthUI();
    refreshAuthConfig();
  }

  async function refreshAuthConfig() {
    try {
      const cfg = await safeFetchJson('/api/auth/config', { headers: buildHeaders(false) });
      state.guestLimit = cfg.guest_limit ?? 2;
      state.guestRemaining = cfg.guest_remaining ?? 2;
      state.googleClientId = cfg.google_client_id || '';
      if (state.authToken) {
        try {
          const me = await safeFetchJson('/api/auth/me', { headers: buildHeaders(false) });
          state.user = me.user;
          localStorage.setItem(STORAGE_KEY_USER, JSON.stringify(me.user));
        } catch (err) {
          if (err.status === 401) {
            state.authToken = '';
            state.user = null;
            localStorage.removeItem(STORAGE_KEY_TOKEN);
            localStorage.removeItem(STORAGE_KEY_USER);
          }
        }
      }
    } catch (e) {
      // Backend auth routes may not be added yet; keep default UI state gracefully
    }
    updateAuthUI();
  }

  function initGoogleSignInButton() {
    if (!state.googleClientId) {
      googleBtnRender.innerHTML = '';
      googleNotConfigured.style.display = 'block';
      return;
    }
    googleNotConfigured.style.display = 'none';
    if (window.google && window.google.accounts && window.google.accounts.id) {
      window.google.accounts.id.initialize({
        client_id: state.googleClientId,
        callback: async (response) => {
          try {
            const data = await safeFetchJson('/api/auth/google', {
              method: 'POST',
              headers: buildHeaders(true),
              body: JSON.stringify({ credential: response.credential, guest_id: state.guestId })
            });
            saveAuthSession(data);
          } catch (err) {
            showAuthAlert('Google Sign-In failed: ' + err.message);
          }
        }
      });
      googleBtnRender.innerHTML = '';
      window.google.accounts.id.renderButton(googleBtnRender, {
        theme: 'outline',
        size: 'large',
        width: 320,
        text: 'continue_with'
      });
    }
  }

  btnOpenAuth.addEventListener('click', () => openAuthModal('', 'login'));
  btnCloseAuthModal.addEventListener('click', () => { modalAuth.style.display = 'none'; });
  modalAuth.addEventListener('click', (e) => {
    if (e.target === modalAuth) modalAuth.style.display = 'none';
  });
  btnLogout.addEventListener('click', logoutUser);

  formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthAlert('');
    try {
      const data = await safeFetchJson('/api/auth/login', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          identifier: loginIdentifier.value.trim(),
          password: loginPassword.value,
          guest_id: state.guestId
        })
      });
      if (data.requires_verification && data.email) {
        showRegistrationOtpStep(data.email, data.message, data.dev_otp);
        return;
      }
      saveAuthSession(data);
    } catch (err) {
      showAuthAlert(err.message);
    }
  });

  formRegister.addEventListener('submit', async (e) => {
    e.preventDefault();
    showAuthAlert('');
    if (!regEmail.value.trim()) {
      showAuthAlert('Please enter your email address for OTP verification.');
      return;
    }
    btnSubmitRegister.disabled = true;
    btnSubmitRegister.textContent = 'Sending OTP...';
    try {
      const data = await safeFetchJson('/api/auth/register', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          name: regName.value.trim(),
          email: regEmail.value.trim(),
          phone: regPhone.value.trim() || null,
          password: regPassword.value,
          guest_id: state.guestId
        })
      });
      if (data.requires_verification) {
        showRegistrationOtpStep(data.email, data.message, data.dev_otp);
      } else {
        saveAuthSession(data);
      }
    } catch (err) {
      showAuthAlert(err.message);
    } finally {
      btnSubmitRegister.disabled = false;
      btnSubmitRegister.textContent = 'Send Verification OTP';
    }
  });

  btnVerifyRegOtp.addEventListener('click', async () => {
    showAuthAlert('');
    if (!regOtpCode.value.trim()) {
      showAuthAlert('Please enter the 6-digit OTP sent to your email.');
      return;
    }
    btnVerifyRegOtp.disabled = true;
    try {
      const data = await safeFetchJson('/api/auth/verify-registration', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          email: pendingRegEmail,
          otp: regOtpCode.value.trim(),
          guest_id: state.guestId
        })
      });
      saveAuthSession(data);
    } catch (err) {
      showAuthAlert(err.message);
    } finally {
      btnVerifyRegOtp.disabled = false;
    }
  });

  btnResendRegOtp.addEventListener('click', async () => {
    if (!pendingRegEmail) return;
    showAuthAlert('');
    try {
      const data = await safeFetchJson('/api/auth/send-otp', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({ identifier: pendingRegEmail })
      });
      showRegistrationOtpStep(pendingRegEmail, data.message, data.dev_otp);
    } catch (err) {
      showAuthAlert(err.message);
    }
  });

  btnBackReg.addEventListener('click', () => {
    switchAuthTab('register');
  });

  btnSendOtp.addEventListener('click', async () => {
    showAuthAlert('');
    const identifier = otpPhone.value.trim();
    if (identifier.length < 5) {
      showAuthAlert('Please enter a valid email address or mobile number.');
      return;
    }
    btnSendOtp.disabled = true;
    try {
      const data = await safeFetchJson('/api/auth/send-otp', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({ identifier })
      });
      otpVerifySection.style.display = 'block';
      if (data.dev_otp) {
        otpDevNotice.textContent = `${data.message || 'Dev Mode:'} Your OTP is ${data.dev_otp}`;
        otpDevNotice.style.display = 'block';
      } else {
        otpDevNotice.textContent = data.message || 'OTP sent. Check your email.';
        otpDevNotice.style.display = 'block';
      }
    } catch (err) {
      showAuthAlert(err.message);
    } finally {
      btnSendOtp.disabled = false;
    }
  });

  btnVerifyOtp.addEventListener('click', async () => {
    showAuthAlert('');
    try {
      const data = await safeFetchJson('/api/auth/verify-otp', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          identifier: otpPhone.value.trim(),
          otp: otpCode.value.trim(),
          name: otpName.value.trim() || null,
          guest_id: state.guestId
        })
      });
      saveAuthSession(data);
    } catch (err) {
      showAuthAlert(err.message);
    }
  });

  updateAuthUI();
  refreshAuthConfig();

  btnApiKey.addEventListener('click', () => {
    inputGeminiKey.value = state.apiKey;
    updateApiKeyIndicator();
    modalApiKey.style.display = 'flex';
  });

  btnCloseApiModal.addEventListener('click', () => {
    modalApiKey.style.display = 'none';
  });

  modalApiKey.addEventListener('click', (e) => {
    if (e.target === modalApiKey) modalApiKey.style.display = 'none';
  });

  btnSaveApiKey.addEventListener('click', () => {
    const key = inputGeminiKey.value.trim();
    if (!key) {
      alert('Please enter a valid Gemini API key, or click Clear Saved Key.');
      return;
    }
    state.apiKey = key;
    localStorage.setItem(STORAGE_KEY_API, key);
    updateApiKeyIndicator();
    modalApiKey.style.display = 'none';
  });

  btnClearApiKey.addEventListener('click', () => {
    state.apiKey = '';
    inputGeminiKey.value = '';
    localStorage.removeItem(STORAGE_KEY_API);
    updateApiKeyIndicator();
  });

  // ================= STAGE 1: RESUME UPLOAD, PASTE & SAMPLE =================
  function switchUploadTab(mode) {
    if (mode === 'file') {
      tabUploadFile.classList.add('active');
      tabPasteText.classList.remove('active');
      panelUploadFile.style.display = 'block';
      panelPasteText.style.display = 'none';
    } else {
      tabPasteText.classList.add('active');
      tabUploadFile.classList.remove('active');
      panelPasteText.style.display = 'block';
      panelUploadFile.style.display = 'none';
    }
  }

  tabUploadFile.addEventListener('click', () => switchUploadTab('file'));
  tabPasteText.addEventListener('click', () => switchUploadTab('paste'));

  dropzone.addEventListener('click', () => resumeFileInput.click());

  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('drag-over');
  });

  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));

  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('drag-over');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileUpload(e.dataTransfer.files[0]);
    }
  });

  resumeFileInput.addEventListener('change', (e) => {
    if (e.target.files && e.target.files[0]) {
      handleFileUpload(e.target.files[0]);
    }
  });

  btnReupload.addEventListener('click', (e) => {
    e.stopPropagation();
    resumeFileInput.value = '';
    state.resumeId = null;
    dropzoneContent.style.display = 'block';
    uploadSuccess.style.display = 'none';
    sectionsPreview.style.display = 'none';
    jdAnalysisResult.style.display = 'none';
    btnStartInterview.disabled = true;
    btnAnalyzeJd.disabled = true;
    ctaHint.textContent = 'Please upload a resume first to unlock the interview.';
    ctaHint.style.color = 'var(--text-muted)';
  });

  function applyResumeUploadSuccess(data) {
    state.resumeId = data.resume_id;
    switchUploadTab('file');
    dropzoneContent.style.display = 'none';
    uploadSpinner.style.display = 'none';
    uploadedFilename.textContent = data.filename;
    uploadedMeta.textContent = `✓ ${data.chunks_indexed} chunks indexed & ready for interview`;
    uploadSuccess.style.display = 'block';

    detectedTags.innerHTML = '';
    (data.detected_sections || []).forEach(sec => {
      const span = document.createElement('span');
      span.className = 'section-tag';
      span.textContent = sec;
      detectedTags.appendChild(span);
    });
    ragEmbeddingBadge.textContent = data.embedding_mode === 'gemini' ? 'Gemini Embeddings' : 'TF-IDF';
    sectionsPreview.style.display = 'block';

    btnStartInterview.disabled = false;
    btnAnalyzeJd.disabled = false;
    ctaHint.textContent = '✓ Resume processed & indexed. Ready to start your interview!';
    ctaHint.style.color = 'var(--color-success)';
    if (window.lucide) window.lucide.createIcons();
  }

  async function handleFileUpload(file) {
    const validExts = ['.pdf', '.txt', '.docx'];
    const hasValidExt = validExts.some(ext => file.name.toLowerCase().endsWith(ext));
    if (!hasValidExt) {
      alert('Please upload a PDF (.pdf), Word (.docx), or Text (.txt) resume file.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      alert('File exceeds the 10MB limit.');
      return;
    }

    dropzoneContent.style.display = 'none';
    uploadSpinner.style.display = 'block';
    uploadSuccess.style.display = 'none';

    const formData = new FormData();
    formData.append('file', file);

    try {
      const data = await safeFetchJson('/api/upload-resume', {
        method: 'POST',
        headers: buildHeaders(false),
        body: formData
      });
      if (!data.success) {
        throw new Error(data.detail || 'Resume parsing failed');
      }
      applyResumeUploadSuccess(data);
    } catch (err) {
      uploadSpinner.style.display = 'none';
      dropzoneContent.style.display = 'block';
      alert('Error uploading resume: ' + err.message);
    }
  }

  btnSubmitPastedResume.addEventListener('click', async () => {
    const text = pasteResumeTextarea.value.trim();
    if (text.length < 50) {
      alert('Please paste at least 50 characters of resume text.');
      return;
    }
    btnSubmitPastedResume.disabled = true;
    try {
      const data = await safeFetchJson('/api/upload-resume-text', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          resume_text: text,
          filename: 'Pasted_Resume.txt',
          api_key: state.apiKey || null
        })
      });
      if (!data.success) throw new Error(data.detail || 'Could not process pasted resume');
      applyResumeUploadSuccess(data);
    } catch (err) {
      alert('Error processing resume text: ' + err.message);
    } finally {
      btnSubmitPastedResume.disabled = false;
    }
  });

  btnLoadSample.addEventListener('click', async () => {
    switchUploadTab('file');
    dropzoneContent.style.display = 'none';
    uploadSpinner.style.display = 'block';
    uploadSuccess.style.display = 'none';
    try {
      const data = await safeFetchJson('/api/sample-resume', {
        method: 'POST',
        headers: buildHeaders(true)
      });
      if (!data.success) throw new Error(data.detail || 'Sample resume endpoint failed');
      applyResumeUploadSuccess(data);
    } catch (err) {
      uploadSpinner.style.display = 'none';
      dropzoneContent.style.display = 'block';
      alert('Could not load sample resume: ' + err.message);
    }
  });

  // Job Description Match & Skill Gap Analyzer
  btnAnalyzeJd.addEventListener('click', async () => {
    if (!state.resumeId) {
      alert('Please upload a resume first.');
      return;
    }
    const jdText = jobDescriptionInput.value.trim();
    if (jdText.length < 30) {
      alert('Please paste a job description (at least 30 characters) to analyze.');
      return;
    }

    btnAnalyzeJd.disabled = true;
    const prevHtml = btnAnalyzeJd.innerHTML;
    btnAnalyzeJd.textContent = 'Analyzing...';

    try {
      const data = await safeFetchJson('/api/analyze-jd', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          resume_id: state.resumeId,
          job_description: jdText,
          target_role: targetRoleInput.value.trim(),
          api_key: state.apiKey || null
        })
      });

      jdMatchScore.textContent = `${data.match_score ?? 0}%`;
      jdGapSummary.textContent = data.gap_summary || '';

      jdMatchingSkills.innerHTML = '';
      (data.matching_skills || []).forEach(skill => {
        const chip = document.createElement('span');
        chip.className = 'skill-chip matched';
        chip.textContent = skill;
        jdMatchingSkills.appendChild(chip);
      });

      jdMissingSkills.innerHTML = '';
      (data.missing_skills || []).forEach(skill => {
        const chip = document.createElement('span');
        chip.className = 'skill-chip missing';
        chip.textContent = skill;
        jdMissingSkills.appendChild(chip);
      });

      jdAnalysisResult.style.display = 'flex';
    } catch (err) {
      alert('Error analyzing JD: ' + err.message);
    } finally {
      btnAnalyzeJd.disabled = false;
      btnAnalyzeJd.innerHTML = prevHtml;
      if (window.lucide) window.lucide.createIcons();
    }
  });

  // Quick Role Pills
  rolePills.forEach(pill => {
    pill.addEventListener('click', () => {
      targetRoleInput.value = pill.dataset.role;
    });
  });

  // Start Interview Submission
  interviewConfigForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.resumeId) {
      alert('Please upload a resume first.');
      return;
    }

    if (!state.user && state.guestRemaining <= 0) {
      openAuthModal('Guest limit reached (2/2 free interviews used). Please sign in or create an account to continue.', 'register');
      return;
    }

    const targetRole = targetRoleInput.value.trim();
    const difficulty = document.querySelector('input[name="difficulty"]:checked').value;
    const interviewMode = document.querySelector('input[name="interview-mode"]:checked').value;
    const totalQuestions = parseInt(document.querySelector('input[name="num-questions"]:checked').value, 10);
    const jobDescription = jobDescriptionInput.value.trim();

    btnStartInterview.disabled = true;
    btnStartInterview.querySelector('.btn-text').textContent = 'Analyzing Resume & Crafting Questions...';

    try {
      const payload = {
        resume_id: state.resumeId,
        target_role: targetRole,
        difficulty: difficulty,
        interview_mode: interviewMode,
        total_questions: totalQuestions,
        job_description: jobDescription || null,
        api_key: state.apiKey || null
      };

      const data = await safeFetchJson('/api/start-interview', {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify(payload)
      });

      state.sessionId = data.session_id;
      state.totalQuestions = data.total_questions;
      state.currentQuestionIndex = 1;
      if (typeof data.guest_remaining === 'number') {
        state.guestRemaining = data.guest_remaining;
        updateAuthUI();
      }

      await loadQuestion(1);
      showStage('stage-interview');
      startTimer(true);
    } catch (err) {
      if (err.status === 403 || err.message.toLowerCase().includes('guest limit')) {
        state.guestRemaining = 0;
        updateAuthUI();
        openAuthModal(err.message, 'register');
      } else {
        alert('Error initializing interview: ' + err.message);
      }
    } finally {
      btnStartInterview.disabled = false;
      btnStartInterview.querySelector('.btn-text').textContent = 'Generate AI Interview Session';
    }
  });


  // ================= STAGE 2: LIVE INTERVIEW ARENA =================
  async function loadQuestion(qIndex) {
    state.currentQuestionIndex = qIndex;
    state.questionSecondsElapsed = 0;
    questionTimer.textContent = '00:00';
    currentQNum.textContent = qIndex;
    totalQNum.textContent = state.totalQuestions;

    const progressPercent = Math.round((qIndex / state.totalQuestions) * 100);
    interviewProgressFill.style.width = `${progressPercent}%`;

    answerInput.value = '';
    updateWordCount();
    evaluationDrawer.style.display = 'none';
    hintBanner.style.display = 'none';
    followupContainer.style.display = 'none';
    followupResultBox.style.display = 'none';
    followupAnswerInput.value = '';
    btnSubmitAnswer.disabled = false;
    btnSkipQuestion.disabled = false;
    btnGetHint.disabled = false;
    submitBtnText.textContent = 'Submit & Evaluate Answer';

    try {
      const data = await safeFetchJson(`/api/session/${state.sessionId}/question/${qIndex}`, {
        headers: buildHeaders(false)
      });

      state.activeQuestion = data;
      questionCategory.textContent = data.category || 'Technical';
      activeQuestionText.textContent = data.question_text;
      activeResumeContext.textContent = data.resume_context || 'Relevant to your overall profile and target role.';

      if (state.ttsEnabled) {
        speakText(data.question_text);
      }

      if (data.is_answered && data.answer_data) {
        answerInput.value = data.answer_data.candidate_answer;
        updateWordCount();
        displayEvaluationDrawer(data.answer_data, qIndex < state.totalQuestions);
      }

      answerInput.focus();
    } catch (err) {
      alert('Failed to load question: ' + err.message);
    }
  }

  function updateWordCount() {
    const text = answerInput.value.trim();
    const count = text ? text.split(/\s+/).length : 0;
    wordCount.textContent = `${count} word${count === 1 ? '' : 's'}`;
  }

  answerInput.addEventListener('input', updateWordCount);

  // Support Tab indentation when Code Mode is active
  answerInput.addEventListener('keydown', (e) => {
    if (state.codeMode && e.key === 'Tab') {
      e.preventDefault();
      const start = answerInput.selectionStart;
      const end = answerInput.selectionEnd;
      answerInput.value = answerInput.value.substring(0, start) + '  ' + answerInput.value.substring(end);
      answerInput.selectionStart = answerInput.selectionEnd = start + 2;
    }
  });

  btnToggleCodeMode.addEventListener('click', () => {
    state.codeMode = !state.codeMode;
    answerInput.classList.toggle('code-mode', state.codeMode);
    btnToggleCodeMode.classList.toggle('active-mode', state.codeMode);
    codeModeLabel.textContent = state.codeMode ? 'Code Mode: On' : 'Code Mode';
  });

  btnTtsToggle.addEventListener('click', () => {
    state.ttsEnabled = !state.ttsEnabled;
    btnTtsToggle.classList.toggle('key-active', state.ttsEnabled);
    ttsLabel.textContent = state.ttsEnabled ? 'Read Aloud: On' : 'Read Aloud: Off';
    if (state.ttsEnabled && state.activeQuestion) {
      speakText(state.activeQuestion.question_text);
    } else {
      stopSpeaking();
    }
  });

  btnSpeakQuestion.addEventListener('click', () => {
    if (state.activeQuestion) {
      speakText(state.activeQuestion.question_text);
    }
  });

  // Need a Hint
  btnGetHint.addEventListener('click', async () => {
    if (!state.sessionId || !state.activeQuestion) return;
    btnGetHint.disabled = true;
    try {
      const data = await safeFetchJson(`/api/session/${state.sessionId}/hint`, {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          question_id: state.activeQuestion.question_id,
          api_key: state.apiKey || null
        })
      });
      hintText.textContent = data.hint || 'Focus on concrete architecture, trade-offs, and metrics.';
      hintBanner.style.display = 'flex';
    } catch (err) {
      alert('Could not fetch hint: ' + err.message);
      btnGetHint.disabled = false;
    }
  });

  // Voice Input (Web Speech API)
  if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    state.recognition = new SpeechRecognition();
    state.recognition.continuous = true;
    state.recognition.interimResults = true;

    state.recognition.onstart = () => {
      state.isRecording = true;
      btnVoiceInput.classList.add('recording');
      micStatusText.textContent = 'Listening...';
    };

    state.recognition.onresult = (event) => {
      let finalTranscript = '';
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript + ' ';
        }
      }
      if (finalTranscript) {
        answerInput.value = (answerInput.value + ' ' + finalTranscript).trim();
        updateWordCount();
      }
    };

    state.recognition.onerror = (e) => {
      console.warn('Speech recognition error:', e.error);
      stopRecording();
    };

    state.recognition.onend = () => stopRecording();

    function stopRecording() {
      state.isRecording = false;
      btnVoiceInput.classList.remove('recording');
      micStatusText.textContent = 'Voice Input';
    }

    btnVoiceInput.addEventListener('click', () => {
      if (state.isRecording) {
        state.recognition.stop();
      } else {
        state.recognition.start();
      }
    });
  } else {
    btnVoiceInput.style.display = 'none';
  }

  // Answer Submission
  btnSubmitAnswer.addEventListener('click', async () => {
    const answer = answerInput.value.trim();
    if (!answer) {
      alert('Please type or speak your answer before submitting.');
      return;
    }
    await processAnswerSubmission(answer);
  });

  btnSkipQuestion.addEventListener('click', async () => {
    if (confirm('Are you sure you want to skip this question? It will be marked as unanswered.')) {
      await processAnswerSubmission('I am choosing to skip this question.');
    }
  });

  async function processAnswerSubmission(candidateAnswer) {
    btnSubmitAnswer.disabled = true;
    btnSkipQuestion.disabled = true;
    submitBtnText.textContent = 'Verifying with RAG & Grading...';

    try {
      const qId = (state.activeQuestion && state.activeQuestion.question_id)
        ? state.activeQuestion.question_id
        : state.currentQuestionIndex;

      const payload = {
        question_id: qId,
        candidate_answer: candidateAnswer,
        api_key: state.apiKey || null
      };

      const data = await safeFetchJson(`/api/session/${state.sessionId}/submit-answer`, {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify(payload)
      });

      displayEvaluationDrawer(data.evaluation, data.has_next);
    } catch (err) {
      alert(err.message);
      if (err.message.includes('Session expired') || err.message.includes('not found')) {
        if (confirm('Your session has expired. Would you like to start a fresh interview?')) {
          showStage('stage-setup');
        }
      }
      btnSubmitAnswer.disabled = false;
      btnSkipQuestion.disabled = false;
      submitBtnText.textContent = 'Submit & Evaluate Answer';
    }
  }

  function displayEvaluationDrawer(evaluation, hasNext) {
    const status = evaluation.correctness_status || (evaluation.score >= 8.0 ? 'Correct' : evaluation.score >= 5.0 ? 'Partially Correct' : 'Incorrect');

    evalStatusBadge.textContent = status;
    evalStatusBadge.className = 'correctness-pill';
    if (status === 'Correct') {
      evalStatusBadge.classList.add('correct');
    } else if (status === 'Partially Correct') {
      evalStatusBadge.classList.add('partial');
    } else {
      evalStatusBadge.classList.add('incorrect');
    }

    evalScoreNum.textContent = `${evaluation.score} / 10`;

    // Evaluation source indicator (AI vs Offline Fallback)
    const isFallback = evaluation.evaluated_by === 'fallback';
    evalSourceBadge.textContent = isFallback ? 'Offline Heuristic Fallback' : 'AI Graded (Gemini)';
    evalSourceBadge.className = `eval-source-pill${isFallback ? ' fallback' : ''}`;

    evalFeedback.textContent = evaluation.feedback || 'Evaluated successfully.';

    // RAG Evidence chunks
    const evidence = evaluation.rag_evidence || [];
    evalRagEvidenceList.innerHTML = '';
    if (evidence.length > 0) {
      evidence.forEach(chunk => {
        const div = document.createElement('div');
        div.className = 'rag-evidence-item';
        const simPct = chunk.similarity != null ? `${Math.round(chunk.similarity * 100)}% match` : 'Matched';
        div.innerHTML = `
          <div class="rag-evidence-meta">
            <span>${escapeHtml(chunk.section || 'RESUME')}</span>
            <span>${escapeHtml(simPct)}</span>
          </div>
          <div>${escapeHtml(chunk.text || '')}</div>
        `;
        evalRagEvidenceList.appendChild(div);
      });
      evalRagEvidenceBox.style.display = 'block';
    } else {
      evalRagEvidenceBox.style.display = 'none';
    }

    // Strengths
    evalStrengthsList.innerHTML = '';
    (evaluation.strengths || []).forEach(s => {
      const li = document.createElement('li');
      li.textContent = s;
      evalStrengthsList.appendChild(li);
    });

    // Improvements
    evalImprovementsList.innerHTML = '';
    (evaluation.improvements || []).forEach(i => {
      const li = document.createElement('li');
      li.textContent = i;
      evalImprovementsList.appendChild(li);
    });

    evalIdealAnswer.textContent = evaluation.ideal_answer_summary || 'A comprehensive response covers core architecture and concrete trade-offs.';

    // Show Follow-up Probe button if score is partial/improvable
    const canFollowup = evaluation.score >= 3.5 && evaluation.score < 8.5;
    btnRequestFollowup.style.display = canFollowup ? 'inline-flex' : 'none';
    followupContainer.style.display = 'none';
    followupResultBox.style.display = 'none';

    nextQText.textContent = hasNext
      ? `Proceed to Question ${state.currentQuestionIndex + 1}`
      : 'View Final Scorecard';

    evaluationDrawer.style.display = 'block';
    evaluationDrawer.scrollIntoView({ behavior: 'smooth' });
    if (window.lucide) window.lucide.createIcons();
  }

  // Adaptive Follow-Up Probe
  btnRequestFollowup.addEventListener('click', async () => {
    if (!state.sessionId || !state.activeQuestion) return;
    btnRequestFollowup.disabled = true;
    try {
      const data = await safeFetchJson(`/api/session/${state.sessionId}/followup`, {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          question_id: state.activeQuestion.question_id,
          api_key: state.apiKey || null
        })
      });

      state.activeFollowupQuestion = data.followup_question;
      followupFocusText.textContent = data.focus_area ? `Focus: ${data.focus_area}` : '';
      followupQuestionText.textContent = data.followup_question;
      followupContainer.style.display = 'flex';
      btnRequestFollowup.style.display = 'none';
      if (state.ttsEnabled) speakText(data.followup_question);
    } catch (err) {
      alert('Error generating follow-up: ' + err.message);
      btnRequestFollowup.disabled = false;
    }
  });

  btnSubmitFollowup.addEventListener('click', async () => {
    const ans = followupAnswerInput.value.trim();
    if (!ans) {
      alert('Please enter your follow-up answer.');
      return;
    }
    btnSubmitFollowup.disabled = true;
    try {
      const data = await safeFetchJson(`/api/session/${state.sessionId}/submit-followup`, {
        method: 'POST',
        headers: buildHeaders(true),
        body: JSON.stringify({
          question_id: state.activeQuestion.question_id,
          followup_question: state.activeFollowupQuestion,
          followup_answer: ans,
          api_key: state.apiKey || null
        })
      });

      evalScoreNum.textContent = `${data.updated_score} / 10`;
      followupResultBox.innerHTML = `
        <strong>Follow-Up Evaluated (+${escapeHtml(data.bonus_awarded ?? 0)} pts):</strong>
        ${escapeHtml(data.followup_feedback || 'Updated your question score.')}
      `;
      followupResultBox.style.display = 'block';
    } catch (err) {
      alert('Error submitting follow-up: ' + err.message);
      btnSubmitFollowup.disabled = false;
    }
  });

  btnCloseEval.addEventListener('click', () => {
    evaluationDrawer.style.display = 'none';
  });

  btnNextQuestion.addEventListener('click', async () => {
    if (state.currentQuestionIndex < state.totalQuestions) {
      await loadQuestion(state.currentQuestionIndex + 1);
    } else {
      await loadScorecard();
    }
  });


  // ================= STAGE 3: FINAL SCORECARD & EXPORTS =================
  async function loadScorecard(sessionIdOverride = null) {
    stopTimer();
    const targetSessionId = sessionIdOverride || state.sessionId;
    showStage('stage-scorecard');

    scorePercentageVal.textContent = '...';
    hiringRecommendationBadge.textContent = 'Calculating Final Scorecard...';

    try {
      const data = await safeFetchJson(`/api/session/${targetSessionId}/scorecard`, {
        headers: buildHeaders(false)
      });

      state.lastScorecardData = data;
      renderScorecard(data);
    } catch (err) {
      alert('Error generating scorecard: ' + err.message);
    }
  }

  function renderScorecard(data) {
    scorecardRole.textContent = data.target_role;
    scorecardDifficulty.textContent = data.difficulty;
    scorecardMode.textContent = data.interview_mode || 'Mixed';
    scorecardSessionId.textContent = data.session_id.substring(0, 8);

    const percentage = data.overall_score;
    scorePercentageVal.textContent = `${percentage}%`;

    const circumference = 314.16;
    const offset = circumference - (percentage / 100) * circumference;
    scoreCircleFill.style.strokeDashoffset = offset;

    hiringRecommendationBadge.textContent = data.hiring_recommendation;

    statTotalQ.textContent = data.total_questions;
    statCorrectCount.textContent = data.correct_count;
    statPartialCount.textContent = data.partially_correct_count;
    statIncorrectCount.textContent = data.incorrect_count;

    scorecardExecutiveSummary.textContent = data.summary_feedback;

    scorecardTopStrengths.innerHTML = '';
    (data.top_strengths || []).forEach(item => {
      const li = document.createElement('li');
      li.textContent = item;
      scorecardTopStrengths.appendChild(li);
    });

    scorecardAreasGrowth.innerHTML = '';
    (data.areas_for_growth || []).forEach(item => {
      const li = document.createElement('li');
      li.textContent = item;
      scorecardAreasGrowth.appendChild(li);
    });

    skillBreakdownContainer.innerHTML = '';
    const breakdown = data.skill_breakdown || {};
    Object.entries(breakdown).forEach(([category, score]) => {
      const safeScore = Math.max(0, Math.min(100, Number(score) || 0));
      const div = document.createElement('div');
      div.className = 'skill-meter-item';
      div.innerHTML = `
        <div class="meter-labels">
          <span>${escapeHtml(category)}</span>
          <strong>${escapeHtml(safeScore)}%</strong>
        </div>
        <div class="meter-track">
          <div class="meter-bar" style="width: ${safeScore}%;"></div>
        </div>
      `;
      skillBreakdownContainer.appendChild(div);
    });

    questionsReviewAccordion.innerHTML = '';
    (data.questions_review || []).forEach((q, idx) => {
      const isCorrect = q.correctness_status === 'Correct';
      const isPartial = q.correctness_status === 'Partially Correct';
      const statusClass = isCorrect ? 'correct' : isPartial ? 'partial' : 'incorrect';

      const itemDiv = document.createElement('div');
      itemDiv.className = `accordion-item ${idx === 0 ? 'open' : ''}`;
      itemDiv.innerHTML = `
        <div class="accordion-header">
          <div class="accordion-header-left">
            <span class="q-index-pill">Q${escapeHtml(q.q_index)}</span>
            <span class="q-title-text">${escapeHtml(q.question)}</span>
          </div>
          <div class="accordion-header-right">
            <span class="correctness-pill ${statusClass}">${escapeHtml(q.correctness_status)}</span>
            <span class="q-score-tag">${escapeHtml(q.score)}/10</span>
            <i data-lucide="chevron-down" class="chevron-icon"></i>
          </div>
        </div>
        <div class="accordion-body">
          <div class="review-detail-box">
            <span class="detail-label">Tested Resume Claim / Concept:</span>
            <p class="detail-content">${escapeHtml(q.resume_context || 'General Role Competency')}</p>
          </div>
          <div class="review-detail-box">
            <span class="detail-label">Your Submitted Answer:</span>
            <p class="detail-content">${escapeHtml(q.candidate_answer)}</p>
          </div>
          <div class="review-detail-box">
            <span class="detail-label">Interviewer Assessment:</span>
            <p class="detail-content">${escapeHtml(q.feedback)}</p>
          </div>
          ${q.ideal_answer_summary ? `
          <div class="review-detail-box">
            <span class="detail-label">Ideal Technical Answer:</span>
            <p class="detail-content">${escapeHtml(q.ideal_answer_summary)}</p>
          </div>` : ''}
        </div>
      `;

      itemDiv.querySelector('.accordion-header').addEventListener('click', () => {
        itemDiv.classList.toggle('open');
      });

      questionsReviewAccordion.appendChild(itemDiv);
    });

    if (window.lucide) window.lucide.createIcons();
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  btnPrintScorecard.addEventListener('click', () => window.print());

  btnExportJson.addEventListener('click', () => {
    if (!state.lastScorecardData) return;
    const idShort = (state.lastScorecardData.session_id || 'report').substring(0, 8);
    downloadFile(`interview-scorecard-${idShort}.json`, JSON.stringify(state.lastScorecardData, null, 2), 'application/json');
  });

  btnExportMd.addEventListener('click', () => {
    const d = state.lastScorecardData;
    if (!d) return;
    const lines = [
      `# AI Interview Scorecard — ${d.target_role} (${d.difficulty})`,
      `- **Session ID**: ${d.session_id}`,
      `- **Overall Score**: ${d.overall_score}%`,
      `- **Recommendation**: ${d.hiring_recommendation}`,
      `- **Breakdown**: ${d.correct_count} Correct | ${d.partially_correct_count} Partial | ${d.incorrect_count} Incorrect`,
      `\n## Executive Assessment\n${d.summary_feedback}`,
      `\n## Top Strengths\n${(d.top_strengths || []).map(s => `- ${s}`).join('\n')}`,
      `\n## Areas for Growth\n${(d.areas_for_growth || []).map(g => `- ${g}`).join('\n')}`,
      `\n## Question-by-Question Review`
    ];
    (d.questions_review || []).forEach(q => {
      lines.push(`\n### Q${q.q_index} [${q.category}] — ${q.score}/10 (${q.correctness_status})`);
      lines.push(`**Question**: ${q.question}`);
      lines.push(`**Your Answer**: ${q.candidate_answer}`);
      lines.push(`**Feedback**: ${q.feedback}`);
      if (q.ideal_answer_summary) lines.push(`**Ideal Summary**: ${q.ideal_answer_summary}`);
    });
    const idShort = (d.session_id || 'report').substring(0, 8);
    downloadFile(`interview-scorecard-${idShort}.md`, lines.join('\n'), 'text/markdown');
  });

  btnRestartInterview.addEventListener('click', resetAll);
  btnResetApp.addEventListener('click', resetAll);

  function resetAll() {
    if (confirm('Do you want to start a new interview session?')) {
      state.sessionId = null;
      state.currentQuestionIndex = 1;
      stopTimer();
      stopSpeaking();
      showStage('stage-setup');
    }
  }


  // ================= SESSION HISTORY MODAL (AUTHENTICATED ONLY) =================
  async function openHistoryModal() {
    if (!state.authToken || !state.user) {
      openAuthModal('Sign in with Mobile OTP, Email/Password, or Google to view your private past interview reports.', 'login', openHistoryModal);
      return;
    }
    modalHistory.style.display = 'flex';
    historyListContainer.innerHTML = '<p class="modal-info">Loading past sessions...</p>';
    try {
      const data = await safeFetchJson('/api/sessions', { headers: buildHeaders(false) });

      const sessions = data.sessions || [];
      if (sessions.length === 0) {
        historyListContainer.innerHTML = '<p class="modal-info">No interview sessions recorded for your account yet. Start an interview to see your history here!</p>';
        return;
      }

      historyListContainer.innerHTML = '';
      sessions.forEach(s => {
        const div = document.createElement('div');
        div.className = 'history-item';
        const dateStr = s.created_at ? new Date(s.created_at).toLocaleString() : '';
        const isDone = s.status === 'completed';
        div.innerHTML = `
          <div class="history-item-main">
            <div class="history-role">${escapeHtml(s.target_role)} · ${escapeHtml(s.difficulty)}</div>
            <div class="history-meta">${escapeHtml(s.interview_mode || 'Mixed')} · ${escapeHtml(s.total_questions)} Qs · ${escapeHtml(dateStr)}</div>
          </div>
          <div class="history-item-actions">
            <span class="history-score-pill">${isDone ? `${escapeHtml(s.overall_score)}% · ${escapeHtml(s.hiring_recommendation || 'Done')}` : 'In Progress'}</span>
            <button type="button" class="btn-ghost btn-xs btn-open-session">${isDone ? 'View Scorecard' : 'Resume'}</button>
            <button type="button" class="btn-icon-only btn-delete-session" title="Delete Session"><i data-lucide="trash-2"></i></button>
          </div>
        `;

        div.querySelector('.btn-open-session').addEventListener('click', async () => {
          modalHistory.style.display = 'none';
          state.sessionId = s.session_id;
          state.totalQuestions = s.total_questions;
          if (isDone) {
            await loadScorecard(s.session_id);
          } else {
            await loadQuestion(s.current_question_index || 1);
            showStage('stage-interview');
            startTimer(true);
          }
        });

        div.querySelector('.btn-delete-session').addEventListener('click', async () => {
          if (!confirm('Delete this session permanently?')) return;
          try {
            const delRes = await fetch(`/api/session/${s.session_id}`, {
              method: 'DELETE',
              headers: buildHeaders(false)
            });
            if (!delRes.ok) throw new Error('Delete failed');
            div.remove();
          } catch (err) {
            alert('Could not delete session: ' + err.message);
          }
        });

        historyListContainer.appendChild(div);
      });
      if (window.lucide) window.lucide.createIcons();
    } catch (err) {
      if (err.status === 401) {
        modalHistory.style.display = 'none';
        logoutUser();
        openAuthModal('Please sign in to access your past interview reports.', 'login', openHistoryModal);
      } else {
        historyListContainer.innerHTML = `<p class="modal-info">History unavailable (${escapeHtml(err.message)}).</p>`;
      }
    }
  }

  btnHistory.addEventListener('click', openHistoryModal);

  btnCloseHistoryModal.addEventListener('click', () => {
    modalHistory.style.display = 'none';
  });

  modalHistory.addEventListener('click', (e) => {
    if (e.target === modalHistory) modalHistory.style.display = 'none';
  });


  // ================= CLASSIC THEME TOGGLE (LIGHT DEFAULT) =================
  function applyTheme(theme) {
    if (theme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    if (btnThemeToggle) {
      btnThemeToggle.innerHTML = `<i data-lucide="${theme === 'dark' ? 'sun' : 'moon'}"></i>`;
      btnThemeToggle.title = theme === 'dark' ? 'Switch to Classic Light Theme' : 'Switch to Slate Dark Theme';
    }
    if (window.lucide) window.lucide.createIcons();
  }

  const savedTheme = localStorage.getItem(STORAGE_KEY_THEME) || 'light';
  applyTheme(savedTheme);

  if (btnThemeToggle) {
    btnThemeToggle.addEventListener('click', (e) => {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const next = isDark ? 'light' : 'dark';
      localStorage.setItem(STORAGE_KEY_THEME, next);

      const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      btnThemeToggle.classList.add('theme-spin');
      setTimeout(() => btnThemeToggle.classList.remove('theme-spin'), 780);

      if (!prefersReduced && typeof document.startViewTransition === 'function') {
        const rect = btnThemeToggle.getBoundingClientRect();
        const x = e.clientX || rect.left + rect.width / 2;
        const y = e.clientY || rect.top + rect.height / 2;
        const endRadius = Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y)
        );

        const transition = document.startViewTransition(() => {
          applyTheme(next);
        });

        transition.ready.then(() => {
          document.documentElement.animate(
            {
              clipPath: [
                `circle(0px at ${x}px ${y}px)`,
                `circle(${endRadius}px at ${x}px ${y}px)`
              ]
            },
            {
              duration: 900,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
              pseudoElement: '::view-transition-new(root)'
            }
          );
        }).catch(() => {});
      } else {
        document.documentElement.classList.add('theme-transitioning');
        applyTheme(next);
        setTimeout(() => document.documentElement.classList.remove('theme-transitioning'), 900);
      }
    });
  }
});
