(() => {
  'use strict';

  const STORAGE_KEYS = {
    SETTINGS: 'tetra_space_settings_v3',
    TASKS: 'tetra_space_tasks_v3',
    ACCUM: 'tetra_space_accum_v4',
  };

  const UNIFIED_PALETTE = {
    topShade: '#3d6159',
    skyTop: '#7eb99f',
    skyMid: '#a3d3ba',
    horizonMist: '#d7e9d4',
    earthTop: '#f6eedb',
    earthBottom: '#ead9b6',
    horizonLine: 'rgba(255, 255, 255, 0.72)',
    skyMote: 'rgba(255, 255, 255, 0.52)',
  };

  const FACES = {
    zhen: {
      id: 'zhen',
      shortTitle: '观真',
      name: '观真得智',
      stand: '观',
      boundary: '真',
      defaultStart: '12:00',
      defaultEnd: '16:00',
      palette: UNIFIED_PALETTE,
    },
    mei: {
      id: 'mei',
      shortTitle: '信美',
      name: '信美得勇',
      stand: '信',
      boundary: '美',
      defaultStart: '06:00',
      defaultEnd: '10:00',
      palette: UNIFIED_PALETTE,
    },
    shan: {
      id: 'shan',
      shortTitle: '化善',
      name: '化善得仁',
      stand: '化',
      boundary: '善',
      defaultStart: '16:00',
      defaultEnd: '20:00',
      palette: UNIFIED_PALETTE,
    },
    han: {
      id: 'han',
      shortTitle: '恒酣',
      name: '恒酣得净',
      stand: '恒',
      boundary: '酣',
      defaultStart: '20:00',
      defaultEnd: '06:00',
      palette: UNIFIED_PALETTE,
    },
    tetra: {
      id: 'tetra',
      shortTitle: '四面体',
      name: '四面体 · 元规划',
      stand: '体',
      boundary: '四',
      defaultStart: '20:00',
      defaultEnd: '20:00',
      palette: UNIFIED_PALETTE,
    },
  };

  const SCHEDULE_FACES = ['zhen', 'mei', 'shan', 'han'];
  const ALL_FACES = ['zhen', 'mei', 'shan', 'han', 'tetra'];

  // ================= SETTINGS & 24H CYCLE (Starts at 恒酣 start) =================
  const defaultSettings = () => ({
    targetHours: 4,
    slots: {
      zhen: { start: FACES.zhen.defaultStart, end: FACES.zhen.defaultEnd },
      mei: { start: FACES.mei.defaultStart, end: FACES.mei.defaultEnd },
      shan: { start: FACES.shan.defaultStart, end: FACES.shan.defaultEnd },
      han: { start: FACES.han.defaultStart, end: FACES.han.defaultEnd },
    },
  });

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore storage quota errors
    }
  }

  let settings = loadJSON(STORAGE_KEYS.SETTINGS, defaultSettings());
  if (!settings.slots) settings = defaultSettings();

  function parseMinutes(hhmm) {
    const [h, m] = (hhmm || '00:00').split(':').map(Number);
    return (h * 60 + m) % 1440;
  }

  // Daily 24h cycle begins at 恒酣 start time (default 20:00)
  function getCycleDayKey(now = new Date()) {
    const hanStart = parseMinutes(settings.slots.han.start);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const d = new Date(now);
    if (nowMin < hanStart) {
      d.setDate(d.getDate() - 1);
    }
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}@${settings.slots.han.start}`;
  }

  function freshAccumStore() {
    return {
      cycleKey: getCycleDayKey(),
      minutes: { zhen: 0, mei: 0, shan: 0, han: 0, tetra: 0 },
      manualOverride: { zhen: false, mei: false, shan: false, han: false, tetra: false },
    };
  }

  let accumStore = loadJSON(STORAGE_KEYS.ACCUM, freshAccumStore());
  if (accumStore.cycleKey !== getCycleDayKey() || !accumStore.manualOverride || accumStore.minutes.tetra === undefined) {
    accumStore = freshAccumStore();
    saveJSON(STORAGE_KEYS.ACCUM, accumStore);
  }

  let tasksByFace = loadJSON(STORAGE_KEYS.TASKS, {
    zhen: [],
    mei: [],
    shan: [],
    han: [],
    tetra: [],
  });

  let currentView = 'face'; // 'face' | 'menu'
  let currentFaceId = 'zhen';
  let snappedFaceId = 'zhen';
  let selectedLevel = '3';
  let isPaused = false;
  let timeUndoStack = [];
  let lastTickTime = Date.now();

  const faceCam = {
    yaw: 0,
    pitch: 0.04,
    vx: 0,
    vy: 0,
  };

  // ================= QUATERNION & 3D HELPERS =================
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function quatNormalize(q) {
    const len = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    return { x: q.x / len, y: q.y / len, z: q.z / len, w: q.w / len };
  }

  function quatMultiply(a, b) {
    return {
      w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
      x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    };
  }

  function quatFromAxisAngle(ax, ay, az, angle) {
    const half = angle * 0.5;
    const s = Math.sin(half);
    return quatNormalize({ x: ax * s, y: ay * s, z: az * s, w: Math.cos(half) });
  }

  function quatSlerp(a, b, t) {
    let dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
    let target = b;
    if (dot < 0) {
      dot = -dot;
      target = { x: -b.x, y: -b.y, z: -b.z, w: -b.w };
    }
    if (dot > 0.9995) {
      return quatNormalize({
        x: a.x + (target.x - a.x) * t,
        y: a.y + (target.y - a.y) * t,
        z: a.z + (target.z - a.z) * t,
        w: a.w + (target.w - a.w) * t,
      });
    }
    const theta0 = Math.acos(dot);
    const theta = theta0 * t;
    const sinTheta = Math.sin(theta);
    const sinTheta0 = Math.sin(theta0);
    const s0 = Math.cos(theta) - (dot * sinTheta) / sinTheta0;
    const s1 = sinTheta / sinTheta0;
    return {
      x: s0 * a.x + s1 * target.x,
      y: s0 * a.y + s1 * target.y,
      z: s0 * a.z + s1 * target.z,
      w: s0 * a.w + s1 * target.w,
    };
  }

  function quatToMat3(q) {
    const { x, y, z, w } = q;
    const xx = x * x, yy = y * y, zz = z * z;
    const xy = x * y, xz = x * z, yz = y * z;
    const wx = w * x, wy = w * y, wz = w * z;
    return [
      1 - 2 * (yy + zz), 2 * (xy - wz), 2 * (xz + wy),
      2 * (xy + wz), 1 - 2 * (xx + zz), 2 * (yz - wx),
      2 * (xz - wy), 2 * (yz + wx), 1 - 2 * (xx + yy),
    ];
  }

  function mat3ToQuat(m) {
    const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = m;
    const trace = m00 + m11 + m22;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1);
      return quatNormalize({
        w: 0.25 / s,
        x: (m21 - m12) * s,
        y: (m02 - m20) * s,
        z: (m10 - m01) * s,
      });
    } else if (m00 > m11 && m00 > m22) {
      const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
      return quatNormalize({
        w: (m21 - m12) / s,
        x: 0.25 * s,
        y: (m01 + m10) / s,
        z: (m02 + m20) / s,
      });
    } else if (m11 > m22) {
      const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
      return quatNormalize({
        w: (m02 - m20) / s,
        x: (m01 + m10) / s,
        y: 0.25 * s,
        z: (m12 + m21) / s,
      });
    } else {
      const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
      return quatNormalize({
        w: (m10 - m01) / s,
        x: (m02 + m20) / s,
        y: (m12 + m21) / s,
        z: 0.25 * s,
      });
    }
  }

  function vecNormalize(v) {
    const l = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / l, y: v.y / l, z: v.z / l };
  }

  function vecCross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x,
    };
  }

  function vecDot(a, b) {
    return a.x * b.x + a.y * b.y + a.z * b.z;
  }

  function applyMat3(m, v) {
    return {
      x: m[0] * v.x + m[1] * v.y + m[2] * v.z,
      y: m[3] * v.x + m[4] * v.y + m[5] * v.z,
      z: m[6] * v.x + m[7] * v.y + m[8] * v.z,
    };
  }

  const TETRA_VERTS = [
    { x: 0, y: -1, z: 0 },
    { x: 0, y: 1 / 3, z: (Math.SQRT2 * 2) / 3 },
    { x: Math.sqrt(6) / 3, y: 1 / 3, z: -Math.SQRT2 / 3 },
    { x: -Math.sqrt(6) / 3, y: 1 / 3, z: -Math.SQRT2 / 3 },
  ];

  const TETRA_FACES = [
    { id: 'zhen', indices: [0, 1, 2], opposite: 3, upRef: TETRA_VERTS[0] },
    { id: 'mei', indices: [0, 2, 3], opposite: 1, upRef: TETRA_VERTS[0] },
    { id: 'shan', indices: [0, 3, 1], opposite: 2, upRef: TETRA_VERTS[0] },
    { id: 'han', indices: [1, 3, 2], opposite: 0, upRef: TETRA_VERTS[1] },
  ];

  const TARGET_QUATS = {};
  for (const tf of TETRA_FACES) {
    const opp = TETRA_VERTS[tf.opposite];
    const zm = vecNormalize({ x: -opp.x, y: -opp.y, z: -opp.z });
    const d = vecDot(tf.upRef, zm);
    const upProj = vecNormalize({
      x: tf.upRef.x - d * zm.x,
      y: tf.upRef.y - d * zm.y,
      z: tf.upRef.z - d * zm.z,
    });
    const ym = { x: -upProj.x, y: -upProj.y, z: -upProj.z };
    const xm = vecNormalize(vecCross(ym, zm));
    TARGET_QUATS[tf.id] = mat3ToQuat([
      xm.x, xm.y, xm.z,
      ym.x, ym.y, ym.z,
      zm.x, zm.y, zm.z,
    ]);
  }

  let tetraQuat = { ...TARGET_QUATS.zhen };
  let tetraSpinVel = { x: 0, y: 0 };
  let manualTargetFace = null;
  let tetraProjectedFaces = [];

  const clouds = [
    { x: 70, yRatio: 0.22, scale: 0.88, speed: 5.2, alpha: 0.3, layer: 'back' },
    { x: 280, yRatio: 0.45, scale: 1.0, speed: 4.0, alpha: 0.24, layer: 'back' },
    { x: 170, yRatio: 0.55, scale: 0.78, speed: 5.8, alpha: 0.18, layer: 'front' },
  ];

  const skyMotes = Array.from({ length: 64 }, () => ({
    angle: Math.random() * Math.PI * 2,
    heightRatio: 0.08 + Math.random() * 0.82,
    size: 0.9 + Math.random() * 1.9,
    phase: Math.random() * Math.PI * 2,
  }));

  // ================= DOM ELEMENTS =================
  const phoneShell = document.getElementById('phone-shell');
  const faceScrollView = document.getElementById('face-scroll-view');
  const faceHeroSection = document.getElementById('face-hero-section');
  const faceTasksSection = document.getElementById('face-tasks-section');
  const menuView = document.getElementById('menu-view');

  const faceCanvas = document.getElementById('face-canvas');
  const faceCtx = faceCanvas.getContext('2d');
  const menuCanvas = document.getElementById('menu-canvas');
  const menuCtx = menuCanvas.getContext('2d');

  const farChar = document.getElementById('far-char');
  const standingChar = document.getElementById('standing-char');

  const faceProgressShell = document.getElementById('face-progress-shell');
  const faceProgressFrame = document.getElementById('face-progress-frame');
  const faceInnerTrack = document.getElementById('face-inner-track');
  const face4hMarker = document.getElementById('face-4h-marker');
  const faceProgressFill = document.getElementById('face-progress-fill');
  const faceSplitGap = document.getElementById('face-split-gap');
  const faceProgressExtra = document.getElementById('face-progress-extra');
  const faceTimeLabelDark = document.getElementById('face-time-label-dark');
  const faceTimeLabelLight = document.getElementById('face-time-label-light');

  const btnTogglePause = document.getElementById('btn-toggle-pause');
  const iconPause = document.getElementById('icon-pause');
  const iconPlay = document.getElementById('icon-play');
  const btnUndoTime = document.getElementById('btn-undo-time');

  const tasksSectionTitle = document.getElementById('tasks-section-title');
  const levelSelector = document.getElementById('level-selector');
  const selectedLevelHint = document.getElementById('selected-level-hint');
  const taskComposeForm = document.getElementById('task-compose-form');
  const taskInput = document.getElementById('task-input');
  const publishedCount = document.getElementById('published-count');
  const publishedList = document.getElementById('published-list');

  const menuFaceTitle = document.getElementById('menu-face-title');
  const menuFaceSubtitle = document.getElementById('menu-face-subtitle');
  const menuInnerTrack = document.getElementById('menu-inner-track');
  const menu4hMarker = document.getElementById('menu-4h-marker');
  const menuProgressFill = document.getElementById('menu-progress-fill');
  const menuSplitGap = document.getElementById('menu-split-gap');
  const menuProgressExtra = document.getElementById('menu-progress-extra');
  const menuTimeLabelDark = document.getElementById('menu-time-label-dark');
  const menuTimeLabelLight = document.getElementById('menu-time-label-light');
  const menuFaceDots = document.getElementById('menu-face-dots');

  const btnMenuRelease = document.getElementById('btn-menu-release');
  const poBtnLabel = document.getElementById('po-btn-label');

  const settingsModal = document.getElementById('settings-modal');
  const settingsRows = document.getElementById('settings-rows');
  const targetHoursInput = document.getElementById('target-hours-input');
  const settingsForm = document.getElementById('settings-form');

  const releaseModal = document.getElementById('release-modal');
  const lotusSetup = document.getElementById('lotus-setup');
  const lotusRunning = document.getElementById('lotus-running');
  const lotusAlarm = document.getElementById('lotus-alarm');
  const lotusMinsInput = document.getElementById('lotus-mins-input');
  const lotusGoalInput = document.getElementById('lotus-goal-input');
  const lotusStepsInput = document.getElementById('lotus-steps-input');
  const lotusTimerDisplay = document.getElementById('lotus-timer-display');
  const lotusActiveGoal = document.getElementById('lotus-active-goal');
  const lotusStepsChecklist = document.getElementById('lotus-steps-checklist');
  const alarmGoalDesc = document.getElementById('alarm-goal-desc');
  const toastEl = document.getElementById('toast');

  // ================= TIME & 24H CYCLE LOGIC =================
  function ensureCycleFresh() {
    const key = getCycleDayKey();
    if (accumStore.cycleKey !== key) {
      accumStore = freshAccumStore();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
    }
  }

  function isTimeInSlot(nowMin, startMin, endMin) {
    if (startMin === endMin) return true;
    if (startMin < endMin) return nowMin >= startMin && nowMin < endMin;
    return nowMin >= startMin || nowMin < endMin;
  }

  function getElapsedMinutesInSlot(nowMin, startMin) {
    return (nowMin - startMin + 1440) % 1440;
  }

  function detectDefaultFace(now = new Date()) {
    const nowMin = now.getHours() * 60 + now.getMinutes();
    for (const id of SCHEDULE_FACES) {
      const slot = settings.slots[id];
      if (isTimeInSlot(nowMin, parseMinutes(slot.start), parseMinutes(slot.end))) {
        return { faceId: id, inScheduledSlot: true };
      }
    }
    return { faceId: 'zhen', inScheduledSlot: false };
  }

  function formatDurationWithSeconds(totalMinutes) {
    const totalSec = Math.max(0, Math.floor(totalMinutes * 60));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  }

  function getEffectiveMinutes(faceId) {
    ensureCycleFresh();
    if (faceId === 'tetra' || accumStore.manualOverride[faceId]) {
      return Math.max(0, accumStore.minutes[faceId] || 0);
    }
    const slot = settings.slots[faceId];
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const startMin = parseMinutes(slot.start);
    const endMin = parseMinutes(slot.end);

    const sessionMin = accumStore.minutes[faceId] || 0;
    if (isTimeInSlot(nowMin, startMin, endMin)) {
      const slotElapsed = getElapsedMinutesInSlot(nowMin, startMin) + now.getSeconds() / 60;
      return Math.max(slotElapsed, sessionMin);
    }
    return sessionMin;
  }

  // Fixed-width white-interior bar:
  // Normal (<=4h): brown pill inside clean white capsule
  // Overflow (>4h): exact same total length, split proportionally into [4h pill | extra pill]
  function applyFixedWidthBar(trackEl, fillMainEl, splitGapEl, fillExtraEl, markerEl, darkLabelEl, lightLabelEl, minutes, targetHours, paused = false) {
    const goalMin = Math.max(30, targetHours * 60);

    if (minutes <= goalMin) {
      trackEl.classList.remove('is-overflow');
      splitGapEl.classList.add('hidden');
      fillExtraEl.classList.add('hidden');
      markerEl.classList.add('hidden');

      const pct = clamp((minutes / goalMin) * 100, 0, 100);
      fillMainEl.style.width = `${pct.toFixed(2)}%`;
      fillMainEl.style.opacity = pct > 0.15 ? '1' : '0';
      trackEl.style.setProperty('--fill-pct', `${pct.toFixed(2)}%`);
    } else {
      trackEl.classList.add('is-overflow');
      splitGapEl.classList.remove('hidden');
      fillExtraEl.classList.remove('hidden');
      markerEl.classList.remove('hidden');
      markerEl.textContent = `${targetHours}h`;

      // Exact total length split: 4h portion = (goalMin / minutes), extra portion = remainder
      const mainPct = clamp((goalMin / minutes) * 100, 28, 86);
      const extraPct = 100 - mainPct;
      fillMainEl.style.opacity = '1';
      fillMainEl.style.width = `calc(${mainPct.toFixed(2)}% - 2px)`;
      fillExtraEl.style.width = `calc(${extraPct.toFixed(2)}% - 2px)`;
      markerEl.style.left = `${mainPct.toFixed(2)}%`;
      trackEl.style.setProperty('--fill-pct', '100%');
    }

    const timeText = formatDurationWithSeconds(minutes);
    const display = paused ? `已暂停 · ${timeText}` : timeText;
    darkLabelEl.textContent = display;
    lightLabelEl.textContent = display;
  }

  function updateBars() {
    const targetHours = Number(settings.targetHours) || 4;
    const faceMins = getEffectiveMinutes(currentFaceId);

    applyFixedWidthBar(
      faceInnerTrack,
      faceProgressFill,
      faceSplitGap,
      faceProgressExtra,
      face4hMarker,
      faceTimeLabelDark,
      faceTimeLabelLight,
      faceMins,
      targetHours,
      isPaused
    );

    const snapFace = FACES[snappedFaceId];
    const snapMins = getEffectiveMinutes(snappedFaceId);
    menuFaceTitle.textContent = snapFace.shortTitle;
    if (snappedFaceId === 'tetra') {
      menuFaceSubtitle.textContent = `四面体 · 元规划（以 ${settings.slots.han.start} 起 24h）`;
    } else {
      const snapSlot = settings.slots[snappedFaceId];
      menuFaceSubtitle.textContent = `${snapFace.name} · ${snapSlot.start} – ${snapSlot.end}`;
    }

    applyFixedWidthBar(
      menuInnerTrack,
      menuProgressFill,
      menuSplitGap,
      menuProgressExtra,
      menu4hMarker,
      menuTimeLabelDark,
      menuTimeLabelLight,
      snapMins,
      targetHours,
      isPaused && snappedFaceId === currentFaceId
    );

    const hasUndo = timeUndoStack.some((item) => item.faceId === currentFaceId);
    btnUndoTime.classList.toggle('hidden', !hasUndo);
  }

  // ================= PAUSE / SCRUB / UNDO =================
  function syncPauseUI() {
    iconPause.classList.toggle('hidden', isPaused);
    iconPlay.classList.toggle('hidden', !isPaused);
    btnTogglePause.classList.toggle('is-paused', isPaused);
  }

  btnTogglePause.addEventListener('click', () => {
    if (!isPaused) {
      accumStore.minutes[currentFaceId] = getEffectiveMinutes(currentFaceId);
      accumStore.manualOverride[currentFaceId] = true;
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
      isPaused = true;
      showToast('已暂停时间累积');
    } else {
      isPaused = false;
      lastTickTime = Date.now();
      showToast('继续累积时间');
    }
    syncPauseUI();
    updateBars();
  });

  const scrub = {
    active: false,
    startMins: 0,
    prevOverride: false,
    maxScaleMins: 240,
  };

  function scrubToClientX(clientX) {
    const rect = faceProgressFrame.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    accumStore.minutes[currentFaceId] = ratio * scrub.maxScaleMins;
    accumStore.manualOverride[currentFaceId] = true;
    updateBars();
  }

  faceProgressShell.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    const targetHours = Number(settings.targetHours) || 4;
    const goalMin = targetHours * 60;
    const curMins = getEffectiveMinutes(currentFaceId);

    scrub.active = true;
    scrub.startMins = curMins;
    scrub.prevOverride = !!accumStore.manualOverride[currentFaceId];
    scrub.maxScaleMins = curMins > goalMin ? curMins * 1.15 : goalMin;

    faceProgressFrame.classList.add('is-scrubbing');
    if (navigator.vibrate) navigator.vibrate(12);
    faceProgressShell.setPointerCapture(e.pointerId);
    scrubToClientX(e.clientX);
  });

  faceProgressShell.addEventListener('pointermove', (e) => {
    if (!scrub.active) return;
    e.stopPropagation();
    scrubToClientX(e.clientX);
  });

  function finishScrub() {
    if (!scrub.active) return;
    scrub.active = false;
    faceProgressFrame.classList.remove('is-scrubbing');

    const newMins = accumStore.minutes[currentFaceId];
    if (Math.abs(newMins - scrub.startMins) > 0.02) {
      timeUndoStack.push({
        faceId: currentFaceId,
        prevMinutes: scrub.startMins,
        prevOverride: scrub.prevOverride,
      });
      if (timeUndoStack.length > 20) timeUndoStack.shift();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
      showToast('已重编累积时间（可点右侧撤回）');
    }
    updateBars();
  }

  faceProgressShell.addEventListener('pointerup', (e) => {
    e.stopPropagation();
    finishScrub();
  });
  faceProgressShell.addEventListener('pointercancel', finishScrub);

  btnUndoTime.addEventListener('click', () => {
    for (let i = timeUndoStack.length - 1; i >= 0; i--) {
      if (timeUndoStack[i].faceId === currentFaceId) {
        const entry = timeUndoStack.splice(i, 1)[0];
        accumStore.minutes[currentFaceId] = entry.prevMinutes;
        accumStore.manualOverride[currentFaceId] = entry.prevOverride;
        saveJSON(STORAGE_KEYS.ACCUM, accumStore);
        if (navigator.vibrate) navigator.vibrate(8);
        updateBars();
        showToast('已撤回上一次时间调整');
        return;
      }
    }
  });

  // ================= LONG-PAGE LEVEL TASKS (3 4 5 7 8) =================
  levelSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.level-btn');
    if (!btn) return;
    selectedLevel = btn.dataset.level;
    levelSelector.querySelectorAll('.level-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    selectedLevelHint.textContent = `当前层次：Level ${selectedLevel}`;
  });

  function renderPublishedTasks() {
    const face = FACES[currentFaceId];
    const list = tasksByFace[currentFaceId] || [];
    tasksSectionTitle.textContent = `${face.name} · 层次任务`;
    publishedCount.textContent = `${list.length} 条`;

    publishedList.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'published-card';
      empty.innerHTML = `<div class="published-body" style="opacity:0.58">还没有已发布的细分任务。选择上方 3 / 4 / 5 / 7 / 8 层次并发布第一条吧。</div>`;
      publishedList.appendChild(empty);
      return;
    }

    for (const item of list) {
      const li = document.createElement('li');
      li.className = `published-card ${item.done ? 'done' : ''}`;
      li.innerHTML = `
        <div class="published-card-top">
          <span class="published-level-pill">Level ${escapeHTML(String(item.level))}</span>
          <span class="published-time">${escapeHTML(item.time)}</span>
        </div>
        <div class="published-body">${escapeHTML(item.text)}</div>
        <div class="published-foot">
          <button type="button" class="card-action-btn delete-btn">删除</button>
          <button type="button" class="card-action-btn toggle-done">${item.done ? '已完成' : '标记完成'}</button>
        </div>
      `;
      li.querySelector('.toggle-done').addEventListener('click', () => {
        item.done = !item.done;
        saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
        renderPublishedTasks();
      });
      li.querySelector('.delete-btn').addEventListener('click', () => {
        tasksByFace[currentFaceId] = (tasksByFace[currentFaceId] || []).filter((t) => t.id !== item.id);
        saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
        renderPublishedTasks();
      });
      publishedList.appendChild(li);
    }
  }

  taskComposeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = taskInput.value.trim();
    if (!text) return;
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    tasksByFace[currentFaceId] = tasksByFace[currentFaceId] || [];
    tasksByFace[currentFaceId].unshift({
      id: Date.now(),
      level: selectedLevel,
      text,
      time: timeStr,
      done: false,
    });
    saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
    taskInput.value = '';
    renderPublishedTasks();
    showToast(`已发布 Level ${selectedLevel} 任务`);
  });

  document.getElementById('btn-scroll-down').addEventListener('click', () => {
    faceTasksSection.scrollIntoView({ behavior: 'smooth' });
  });

  // ================= VIEW SWITCHING =================
  function enterFace(faceId, { resetCam = true, announce = false } = {}) {
    currentFaceId = faceId;
    currentView = 'face';
    document.body.dataset.face = faceId;
    document.body.dataset.view = 'face';

    const face = FACES[faceId];
    farChar.textContent = face.boundary;
    standingChar.textContent = face.stand;

    if (resetCam) {
      faceCam.yaw = 0;
      faceCam.pitch = 0.04;
      faceCam.vx = 0;
      faceCam.vy = 0;
      farFloat.x = 0;
      farFloat.y = 0;
      farFloat.vx = 0;
      farFloat.vy = 0;
      farFloat.lagX = 0;
      farFloat.lagY = 0;
    }

    faceScrollView.scrollTop = 0;
    faceScrollView.classList.add('active');
    menuView.classList.remove('active');
    renderPublishedTasks();
    syncPauseUI();
    updateBars();

    if (announce) {
      showToast(faceId === 'tetra' ? '已进入「四面体」规划空间' : `已站在「${face.boundary}」之面 · ${face.name}`);
    }
  }

  function enterMenu() {
    currentView = 'menu';
    document.body.dataset.view = 'menu';
    snappedFaceId = currentFaceId === 'tetra' ? 'zhen' : currentFaceId;
    tetraQuat = { ...TARGET_QUATS[snappedFaceId] };
    tetraSpinVel = { x: 0, y: 0 };
    manualTargetFace = null;

    faceScrollView.classList.remove('active');
    menuView.classList.add('active');
    renderMenuDots();
    updateBars();
  }

  function renderMenuDots() {
    menuFaceDots.innerHTML = '';
    for (const id of SCHEDULE_FACES) {
      const face = FACES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `menu-dot-btn ${id === snappedFaceId ? 'active' : ''}`;
      btn.textContent = face.boundary;
      btn.title = face.name;
      btn.addEventListener('click', () => {
        snappedFaceId = id;
        manualTargetFace = id;
        tetraSpinVel = { x: 0, y: 0 };
        renderMenuDots();
        updateBars();
      });
      menuFaceDots.appendChild(btn);
    }

    // Dedicated 「四面体」 planning button
    const tetraBtn = document.createElement('button');
    tetraBtn.type = 'button';
    tetraBtn.className = 'menu-dot-btn tetra-special-btn';
    tetraBtn.textContent = '四面体';
    tetraBtn.title = '进入四面体规划与计时空间';
    tetraBtn.addEventListener('click', () => {
      enterFace('tetra', { resetCam: true, announce: true });
    });
    menuFaceDots.appendChild(tetraBtn);
  }

  // ================= LOTUS COUNTDOWN & ALARM (破 · 莲花倒计时) =================
  const lotus = {
    state: 'setup', // 'setup' | 'running' | 'alarm'
    endTimeMs: 0,
    remainingSec: 300,
    goal: '',
    steps: [],
    audioCtx: null,
    alarmInterval: null,
  };

  function playAlarmChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!lotus.audioCtx) lotus.audioCtx = new AudioCtx();
      if (lotus.audioCtx.state === 'suspended') lotus.audioCtx.resume();

      const now = lotus.audioCtx.currentTime;
      // Urgent crisp double temple-bell / alarm tone
      [880, 1174.66].forEach((freq, idx) => {
        const osc = lotus.audioCtx.createOscillator();
        const gain = lotus.audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + idx * 0.22);
        gain.gain.setValueAtTime(0.001, now + idx * 0.22);
        gain.gain.exponentialRampToValueAtTime(0.32, now + idx * 0.22 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.22 + 0.45);
        osc.connect(gain);
        gain.connect(lotus.audioCtx.destination);
        osc.start(now + idx * 0.22);
        osc.stop(now + idx * 0.22 + 0.48);
      });
    } catch {
      // Ignore audio restrictions
    }
    if (navigator.vibrate) navigator.vibrate([260, 120, 260, 120, 320]);
  }

  function startAlarmSound() {
    stopAlarmSound();
    playAlarmChime();
    lotus.alarmInterval = setInterval(playAlarmChime, 1300);
  }

  function stopAlarmSound() {
    if (lotus.alarmInterval) {
      clearInterval(lotus.alarmInterval);
      lotus.alarmInterval = null;
    }
  }

  function formatMMSS(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function syncLotusUI() {
    lotusSetup.classList.toggle('hidden', lotus.state !== 'setup');
    lotusRunning.classList.toggle('hidden', lotus.state !== 'running');
    lotusAlarm.classList.toggle('hidden', lotus.state !== 'alarm');

    btnMenuRelease.classList.toggle('lotus-active', lotus.state === 'running');
    btnMenuRelease.classList.toggle('lotus-ringing', lotus.state === 'alarm');

    if (lotus.state === 'setup') {
      poBtnLabel.textContent = '破';
    } else if (lotus.state === 'running') {
      const mmss = formatMMSS(lotus.remainingSec);
      lotusTimerDisplay.textContent = mmss;
      poBtnLabel.textContent = `破 ${mmss}`;
    } else {
      poBtnLabel.textContent = '破 · 响铃';
    }
  }

  function renderLotusChecklist() {
    lotusActiveGoal.textContent = `目标：${lotus.goal || '速战速决，不沉迷'}`;
    lotusStepsChecklist.innerHTML = '';
    lotus.steps.forEach((step) => {
      const li = document.createElement('li');
      li.className = `lotus-step-item ${step.done ? 'checked' : ''}`;
      li.innerHTML = `<input type="checkbox" ${step.done ? 'checked' : ''} style="width:16px;height:16px;flex-shrink:0;" /><span>${escapeHTML(step.text)}</span>`;
      li.addEventListener('click', () => {
        step.done = !step.done;
        renderLotusChecklist();
      });
      lotusStepsChecklist.appendChild(li);
    });
  }

  document.querySelectorAll('[data-mins]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-mins]').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      lotusMinsInput.value = btn.dataset.mins;
    });
  });

  document.getElementById('lotus-app-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    document.querySelectorAll('#lotus-app-chips .chip-btn').forEach((b) => b.classList.remove('selected'));
    btn.classList.add('selected');
    const appName = btn.dataset.app;
    if (!lotusGoalInput.value.trim()) {
      lotusGoalInput.value = `用${appName}办完即退并卸载`;
    } else if (!lotusGoalInput.value.includes(appName)) {
      lotusGoalInput.value = `${appName}：${lotusGoalInput.value}`;
    }
  });

  document.getElementById('btn-start-lotus').addEventListener('click', () => {
    // Unlock AudioContext on user gesture so alarm plays reliably on iOS Safari
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx && !lotus.audioCtx) lotus.audioCtx = new AudioCtx();
      if (lotus.audioCtx && lotus.audioCtx.state === 'suspended') lotus.audioCtx.resume();
    } catch {}

    const mins = clamp(Number(lotusMinsInput.value) || 5, 1, 120);
    lotus.remainingSec = mins * 60;
    lotus.endTimeMs = Date.now() + lotus.remainingSec * 1000;
    lotus.goal = lotusGoalInput.value.trim() || '快速办完琐事，不沉迷信息流';
    const rawSteps = lotusStepsInput.value.split('\n').map((s) => s.trim()).filter(Boolean);
    lotus.steps = (rawSteps.length ? rawSteps : ['1. 直接直奔目标完成操作', '2. 立刻关闭并卸载该垃圾 App']).map((text) => ({ text, done: false }));
    lotus.state = 'running';

    renderLotusChecklist();
    syncLotusUI();
    showToast(`莲花倒计时已开启（${mins} 分钟）`);
  });

  function resetLotusToSetup(msg) {
    stopAlarmSound();
    lotus.state = 'setup';
    lotus.remainingSec = (Number(lotusMinsInput.value) || 5) * 60;
    syncLotusUI();
    closeSheet(releaseModal);
    if (msg) showToast(msg);
  }

  document.getElementById('btn-finish-lotus').addEventListener('click', () => {
    resetLotusToSetup('任务完成！记得立刻卸载垃圾 App，回归神庙');
  });

  document.getElementById('btn-stop-alarm').addEventListener('click', () => {
    resetLotusToSetup('已终止闹钟，欢迎回到四面体神庙');
  });

  function tickLotusCountdown() {
    if (lotus.state !== 'running') return;
    lotus.remainingSec = Math.max(0, (lotus.endTimeMs - Date.now()) / 1000);
    if (lotus.remainingSec <= 0) {
      lotus.state = 'alarm';
      alarmGoalDesc.textContent = `原定目标「${lotus.goal}」已达阈值！请立刻关闭并卸载该垃圾 App，马上回到四面体神庙。`;
      openSheet(releaseModal);
      startAlarmSound();
    }
    syncLotusUI();
  }

  // ================= SETTINGS MODAL =================
  function openSettings() {
    settingsRows.innerHTML = '';
    for (const id of SCHEDULE_FACES) {
      const face = FACES[id];
      const slot = settings.slots[id];
      const row = document.createElement('div');
      row.className = 'settings-row';
      row.innerHTML = `
        <span class="settings-row-name">${face.name}</span>
        <input type="time" data-face="${id}" data-bound="start" value="${slot.start}" required />
        <span style="color: rgba(78, 51, 38, 0.45); text-align:center;">–</span>
        <input type="time" data-face="${id}" data-bound="end" value="${slot.end}" required />
      `;
      settingsRows.appendChild(row);
    }
    targetHoursInput.value = String(settings.targetHours || 4);
    openSheet(settingsModal);
  }

  settingsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    settingsRows.querySelectorAll('input[type="time"]').forEach((inp) => {
      settings.slots[inp.dataset.face][inp.dataset.bound] = inp.value;
    });
    settings.targetHours = Math.max(0.5, Math.min(24, Number(targetHoursInput.value) || 4));
    saveJSON(STORAGE_KEYS.SETTINGS, settings);
    closeSheet(settingsModal);
    updateBars();
    showToast('默认时段与 24h 起点已更新');
  });

  document.getElementById('btn-reset-settings').addEventListener('click', () => {
    settings = defaultSettings();
    saveJSON(STORAGE_KEYS.SETTINGS, settings);
    openSettings();
    showToast('已恢复默认设置（恒酣 20:00 起 24h）');
  });

  // ================= SHEET & BUTTON WIRING =================
  function openSheet(el) {
    el.classList.remove('hidden');
    el.setAttribute('aria-hidden', 'false');
  }

  function closeSheet(el) {
    el.classList.add('hidden');
    el.setAttribute('aria-hidden', 'true');
  }

  document.getElementById('btn-to-menu').addEventListener('click', enterMenu);
  btnMenuRelease.addEventListener('click', () => {
    syncLotusUI();
    openSheet(releaseModal);
  });
  document.getElementById('btn-open-settings').addEventListener('click', openSettings);
  document.getElementById('btn-enter-snapped').addEventListener('click', () => {
    enterFace(snappedFaceId, { resetCam: true, announce: true });
  });

  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = document.getElementById(el.dataset.close);
      if (target) closeSheet(target);
    });
  });

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2500);
  }

  function escapeHTML(str) {
    return str.replace(/[&<>"']/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[ch]));
  }

  // ================= CANVAS SIZING =================
  let width = 402;
  let height = 874;
  let dpr = 1;

  function resizeCanvases() {
    const rect = phoneShell.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;

    [faceCanvas, menuCanvas].forEach((c) => {
      c.width = Math.floor(width * dpr);
      c.height = Math.floor(height * dpr);
    });
    faceCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    menuCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const ro = new ResizeObserver(resizeCanvases);
  ro.observe(phoneShell);
  window.addEventListener('resize', resizeCanvases);
  resizeCanvases();

  // ================= POINTER INTERACTIONS =================
  // 1. Face Canvas: drag green sky-ground plane in 3D (yaw + vertical pitch);
  //    vertical drag starting on the lower beige earth scrolls the long page smoothly!
  const facePtr = { down: false, lastX: 0, lastY: 0, scrollMode: false };
  const farFloat = { x: 0, y: 0, vx: 0, vy: 0, lagX: 0, lagY: 0 };

  faceCanvas.addEventListener('pointerdown', (e) => {
    const rect = faceCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    facePtr.down = true;
    facePtr.lastX = x;
    facePtr.lastY = y;
    facePtr.scrollMode = y > height * 0.71;
    faceCanvas.setPointerCapture(e.pointerId);
  });

  faceCanvas.addEventListener('pointermove', (e) => {
    if (!facePtr.down) return;
    const rect = faceCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const dx = x - facePtr.lastX;
    const dy = y - facePtr.lastY;
    facePtr.lastX = x;
    facePtr.lastY = y;

    if (facePtr.scrollMode) {
      faceScrollView.scrollTop -= dy;
      return;
    }

    if (currentFaceId === 'tetra') {
      // Same natural hand-velocity rotation as the main tetrahedron temple
      const rx = -dy * 0.0115;
      const ry = dx * 0.0115;
      const qy = quatFromAxisAngle(0, 1, 0, ry);
      const qx = quatFromAxisAngle(1, 0, 0, rx);
      tetraQuat = quatNormalize(quatMultiply(qy, quatMultiply(qx, tetraQuat)));
      tetraSpinVel = { x: rx, y: ry };
      manualTargetFace = null;
      return;
    }

    faceCam.vx = -dx * 0.0055;
    faceCam.vy = dy * 0.0032;
    faceCam.yaw += faceCam.vx;
    faceCam.pitch = clamp(faceCam.pitch + faceCam.vy, -0.34, 0.44);

    // Distant floating character drifts slightly with view rotation, then lags back to center
    farFloat.lagX = clamp(farFloat.lagX + dx * 0.68, -76, 76);
    farFloat.lagY = clamp(farFloat.lagY + dy * 0.36, -38, 38);
  });

  faceCanvas.addEventListener('pointerup', () => { facePtr.down = false; });
  faceCanvas.addEventListener('pointercancel', () => { facePtr.down = false; });

  // 2. Menu Canvas: drag rotates mutton-fat jade tetrahedron (down = down);
  //    tap ON a face enters that face; tap OUTSIDE tetrahedron enters 「四面体」 planning space!
  const menuPtr = { down: false, lastX: 0, lastY: 0, movedDist: 0 };

  menuCanvas.addEventListener('pointerdown', (e) => {
    const rect = menuCanvas.getBoundingClientRect();
    menuPtr.down = true;
    menuPtr.lastX = e.clientX - rect.left;
    menuPtr.lastY = e.clientY - rect.top;
    menuPtr.movedDist = 0;
    manualTargetFace = null;
    menuCanvas.setPointerCapture(e.pointerId);
  });

  menuCanvas.addEventListener('pointermove', (e) => {
    if (!menuPtr.down) return;
    const rect = menuCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const dx = x - menuPtr.lastX;
    const dy = y - menuPtr.lastY;
    menuPtr.lastX = x;
    menuPtr.lastY = y;
    menuPtr.movedDist += Math.hypot(dx, dy);

    const rx = -dy * 0.0115;
    const ry = dx * 0.0115;
    const qy = quatFromAxisAngle(0, 1, 0, ry);
    const qx = quatFromAxisAngle(1, 0, 0, rx);
    tetraQuat = quatNormalize(quatMultiply(qy, quatMultiply(qx, tetraQuat)));
    tetraSpinVel = { x: rx, y: ry };
    updateNearestSnappedFace();
  });

  menuCanvas.addEventListener('pointerup', (e) => {
    if (!menuPtr.down) return;
    menuPtr.down = false;

    if (menuPtr.movedDist < 8) {
      const rect = menuCanvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hitId = hitTestTetraFace(x, y);
      if (hitId) {
        enterFace(hitId, { resetCam: true, announce: true });
      } else {
        // Clicking outside the tetrahedron enters the dedicated 「四面体」 planning timer space!
        enterFace('tetra', { resetCam: true, announce: true });
      }
    }
  });

  menuCanvas.addEventListener('pointercancel', () => { menuPtr.down = false; });

  function updateNearestSnappedFace() {
    const mat = quatToMat3(tetraQuat);
    let bestId = snappedFaceId;
    let bestZ = -Infinity;
    for (const tf of TETRA_FACES) {
      const opp = TETRA_VERTS[tf.opposite];
      const n = vecNormalize({ x: -opp.x, y: -opp.y, z: -opp.z });
      const rn = applyMat3(mat, n);
      if (rn.z > bestZ) {
        bestZ = rn.z;
        bestId = tf.id;
      }
    }
    if (bestId !== snappedFaceId) {
      snappedFaceId = bestId;
      renderMenuDots();
      updateBars();
    }
  }

  function pointInTriangle(px, py, a, b, c) {
    const sign = (p1, p2, p3) => (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
    const d1 = sign({ x: px, y: py }, a, b);
    const d2 = sign({ x: px, y: py }, b, c);
    const d3 = sign({ x: px, y: py }, c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  }

  function hitTestTetraFace(px, py) {
    for (let i = tetraProjectedFaces.length - 1; i >= 0; i--) {
      const f = tetraProjectedFaces[i];
      if (pointInTriangle(px, py, f.pts[0], f.pts[1], f.pts[2])) {
        return f.id;
      }
    }
    return null;
  }

  // ================= SCENE 1: VAST HORIZONTAL GREEN PLAIN WITH VERTICAL PITCH =================
  function clipAndProjectPlaneSeg(x1, z1, x2, z2, yaw, farY, depthScale) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);

    const rx1 = x1 * cy - z1 * sy;
    const rz1 = x1 * sy + z1 * cy;
    const rx2 = x2 * cy - z2 * sy;
    const rz2 = x2 * sy + z2 * cy;

    const nearZ = 80;
    if (rz1 < nearZ && rz2 < nearZ) return null;

    let ax = rx1, az = rz1, bx = rx2, bz = rz2;
    if (az < nearZ) {
      const t = (nearZ - az) / (bz - az);
      ax = ax + (bx - ax) * t;
      az = nearZ;
    } else if (bz < nearZ) {
      const t = (nearZ - bz) / (az - bz);
      bx = bx + (ax - bx) * t;
      bz = nearZ;
    }

    const fovX = width * 0.88;
    return [
      { x: width * 0.5 + (ax / az) * fovX, y: farY + depthScale / az },
      { x: width * 0.5 + (bx / bz) * fovX, y: farY + depthScale / bz },
    ];
  }

  function renderFaceScene(nowSec) {
    const ctx = faceCtx;
    const pal = FACES[currentFaceId].palette;

    if (!facePtr.down) {
      faceCam.yaw += faceCam.vx;
      faceCam.pitch = clamp(faceCam.pitch + faceCam.vy, -0.34, 0.44);
      faceCam.vx *= 0.92;
      faceCam.vy *= 0.9;
    }

    // Update distant floating character (真/美/善/酣/四) with dreamy spring lag back to center
    const floatDecay = facePtr.down ? 0.972 : 0.952;
    farFloat.lagX *= floatDecay;
    farFloat.lagY *= floatDecay;
    const targetFloatX = farFloat.lagX;
    const targetFloatY = farFloat.lagY + (faceCam.pitch - 0.04) * 38;
    farFloat.vx = (farFloat.vx + (targetFloatX - farFloat.x) * 0.036) * 0.86;
    farFloat.vy = (farFloat.vy + (targetFloatY - farFloat.y) * 0.036) * 0.86;
    farFloat.x += farFloat.vx;
    farFloat.y += farFloat.vy;

    const hoverX = Math.sin(nowSec * 0.75) * 2.2;
    const hoverY = Math.sin(nowSec * 1.18) * 5.0;
    const tiltDeg = clamp(farFloat.vx * 0.52, -4.2, 4.2);
    farChar.style.transform = `translate3d(${(farFloat.x + hoverX).toFixed(2)}px, ${(farFloat.y + hoverY).toFixed(2)}px, 0) rotate(${tiltDeg.toFixed(2)}deg)`;

    const horizonY = height * 0.715;
    const edgeY = horizonY + 14;
    const ctrlY = horizonY - 28;
    const farY = clamp(height * (0.04 + faceCam.pitch * 0.36), -height * 0.14, horizonY - 140);
    const depthScale = (horizonY - farY) * (112 - faceCam.pitch * 44);

    // Green ground expanse
    const skyGrad = ctx.createLinearGradient(0, 0, 0, edgeY);
    skyGrad.addColorStop(0, pal.topShade);
    skyGrad.addColorStop(clamp(0.24 + faceCam.pitch * 0.18, 0.1, 0.42), pal.skyTop);
    skyGrad.addColorStop(0.74, pal.skyMid);
    skyGrad.addColorStop(1, pal.horizonMist);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, edgeY + 2);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(width, 0);
    ctx.lineTo(width, edgeY);
    ctx.quadraticCurveTo(width * 0.5, ctrlY, 0, edgeY);
    ctx.closePath();
    ctx.clip();

    const step = 190;
    const extent = 3800;
    ctx.lineWidth = 0.95;

    for (let v = -extent; v <= extent; v += step) {
      const isMajor = Math.round(v / step) % 2 === 0;
      ctx.strokeStyle = isMajor ? 'rgba(255, 255, 255, 0.21)' : 'rgba(255, 255, 255, 0.11)';

      const segX = clipAndProjectPlaneSeg(-extent, v, extent, v, faceCam.yaw, farY, depthScale);
      if (segX) {
        ctx.beginPath();
        ctx.moveTo(segX[0].x, segX[0].y);
        ctx.lineTo(segX[1].x, segX[1].y);
        ctx.stroke();
      }

      const segZ = clipAndProjectPlaneSeg(v, -extent, v, extent, faceCam.yaw, farY, depthScale);
      if (segZ) {
        ctx.beginPath();
        ctx.moveTo(segZ[0].x, segZ[0].y);
        ctx.lineTo(segZ[1].x, segZ[1].y);
        ctx.stroke();
      }
    }

    const veilBottom = Math.max(height * 0.22, farY + height * 0.22);
    const depthVeil = ctx.createLinearGradient(0, 0, 0, veilBottom);
    depthVeil.addColorStop(0, 'rgba(28, 48, 43, 0.52)');
    depthVeil.addColorStop(0.55, 'rgba(46, 78, 69, 0.22)');
    depthVeil.addColorStop(1, 'rgba(46, 78, 69, 0)');
    ctx.fillStyle = depthVeil;
    ctx.fillRect(0, 0, width, veilBottom);

    for (const m of skyMotes) {
      const relAngle = Math.atan2(Math.sin(m.angle - faceCam.yaw), Math.cos(m.angle - faceCam.yaw));
      if (Math.abs(relAngle) > 0.95) continue;
      const sx = width * 0.5 + (relAngle / 0.95) * (width * 0.55);
      const sy = farY + (horizonY - farY) * (0.18 + m.heightRatio * 0.72) + Math.sin(nowSec * 0.7 + m.phase) * 3;
      const fade = (1 - Math.abs(relAngle) / 0.95) * (0.4 + 0.35 * Math.sin(nowSec + m.phase));
      ctx.fillStyle = pal.skyMote;
      ctx.globalAlpha = Math.max(0, fade * 0.45);
      ctx.beginPath();
      ctx.arc(sx, sy, m.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // Curved beige foreground (no grid lines) flowing seamlessly into Page 2 (#ead9b6)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, edgeY);
    ctx.quadraticCurveTo(width * 0.5, ctrlY, width, edgeY);
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();

    const earthGrad = ctx.createLinearGradient(0, ctrlY, 0, height);
    earthGrad.addColorStop(0, pal.earthTop);
    earthGrad.addColorStop(1, pal.earthBottom);
    ctx.fillStyle = earthGrad;
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = pal.horizonLine;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, edgeY);
    ctx.quadraticCurveTo(width * 0.5, ctrlY, width, edgeY);
    ctx.stroke();
  }

  // ================= SCENE 2: MUTTON-FAT WHITE JADE TETRAHEDRON TEMPLE (羊脂白玉神庙) =================
  function drawCloud(ctx, c, alphaMul = 1) {
    const cx = c.x;
    const cy = height * c.yRatio;
    const s = c.scale;
    ctx.save();
    ctx.globalAlpha = c.alpha * alphaMul;
    const puffs = [
      { ox: 0, oy: 0, rx: 78 * s, ry: 26 * s },
      { ox: -42 * s, oy: 6 * s, rx: 52 * s, ry: 20 * s },
      { ox: 46 * s, oy: 5 * s, rx: 58 * s, ry: 22 * s },
      { ox: -12 * s, oy: -12 * s, rx: 46 * s, ry: 20 * s },
    ];
    for (const p of puffs) {
      const g = ctx.createRadialGradient(cx + p.ox, cy + p.oy, 2, cx + p.ox, cy + p.oy, p.rx);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      g.addColorStop(0.58, 'rgba(255, 252, 245, 0.55)');
      g.addColorStop(1, 'rgba(255, 252, 245, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx + p.ox, cy + p.oy, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function lerpPt(a, b, t) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  // Smooth rounded-corner triangle path (gives carved jade corners)
  function traceRoundedTri(ctx, pts, radiusFactor = 0.14) {
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const prev = pts[(i + 2) % 3];
      const curr = pts[i];
      const next = pts[(i + 1) % 3];
      const p1 = lerpPt(curr, prev, radiusFactor);
      const p2 = lerpPt(curr, next, radiusFactor);
      if (i === 0) ctx.moveTo(p1.x, p1.y);
      else ctx.lineTo(p1.x, p1.y);
      ctx.quadraticCurveTo(curr.x, curr.y, p2.x, p2.y);
    }
    ctx.closePath();
  }

  const LIGHT_DIR = vecNormalize({ x: -0.36, y: -0.52, z: 0.77 });
  const VIEW_DIR = { x: 0, y: 0, z: 1 };
  const HALF_VEC = vecNormalize({
    x: LIGHT_DIR.x + VIEW_DIR.x,
    y: LIGHT_DIR.y + VIEW_DIR.y,
    z: LIGHT_DIR.z + VIEW_DIR.z,
  });

  function renderTetraTemple(ctx, dtSec, nowSec, { centerYRatio = 0.365, interactiveDown = false, updateSnapped = true } = {}) {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#f8f1df');
    bgGrad.addColorStop(0.55, '#f2e6ca');
    bgGrad.addColorStop(1, '#ead9b6');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const floatOffset = Math.sin(nowSec * 1.35) * 5.5;
    const centerY = height * centerYRatio + floatOffset;

    // Warm pearlescent jade sanctuary aura
    const auraPulse = 0.93 + Math.sin(nowSec * 1.65) * 0.07;
    const aura = ctx.createRadialGradient(width * 0.5, centerY, 8, width * 0.5, centerY, 210 * auraPulse);
    aura.addColorStop(0, 'rgba(255, 255, 252, 0.92)');
    aura.addColorStop(0.38, 'rgba(252, 249, 240, 0.52)');
    aura.addColorStop(0.72, 'rgba(244, 245, 238, 0.18)');
    aura.addColorStop(1, 'rgba(248, 245, 232, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, width, height);

    // Soft hovering shadow below
    const shadowY = centerY - floatOffset + height * 0.2;
    const shadowScale = 1 - Math.sin(nowSec * 1.35) * 0.05;
    ctx.save();
    const shGrad = ctx.createRadialGradient(width * 0.5, shadowY, 2, width * 0.5, shadowY, 76 * shadowScale);
    shGrad.addColorStop(0, 'rgba(78, 51, 38, 0.13)');
    shGrad.addColorStop(0.65, 'rgba(78, 51, 38, 0.04)');
    shGrad.addColorStop(1, 'rgba(78, 51, 38, 0)');
    ctx.fillStyle = shGrad;
    ctx.beginPath();
    ctx.ellipse(width * 0.5, shadowY, 76 * shadowScale, 14 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    for (const c of clouds) {
      c.x += c.speed * dtSec;
      if (c.x > width + 140) c.x = -140;
      if (c.layer === 'back') drawCloud(ctx, c, 1.05);
    }

    // Continuous silent rotation by default; follows hand velocity on drag
    if (!interactiveDown) {
      const speed = Math.hypot(tetraSpinVel.x, tetraSpinVel.y);
      if (updateSnapped && manualTargetFace) {
        tetraQuat = quatSlerp(tetraQuat, TARGET_QUATS[manualTargetFace], Math.min(1, dtSec * 6.5));
        const dot = Math.abs(
          tetraQuat.x * TARGET_QUATS[manualTargetFace].x +
          tetraQuat.y * TARGET_QUATS[manualTargetFace].y +
          tetraQuat.z * TARGET_QUATS[manualTargetFace].z +
          tetraQuat.w * TARGET_QUATS[manualTargetFace].w
        );
        if (dot > 0.999) manualTargetFace = null;
      } else if (speed > 0.0025) {
        const qy = quatFromAxisAngle(0, 1, 0, tetraSpinVel.y);
        const qx = quatFromAxisAngle(1, 0, 0, tetraSpinVel.x);
        tetraQuat = quatNormalize(quatMultiply(qy, quatMultiply(qx, tetraQuat)));
        tetraSpinVel.x *= 0.93;
        tetraSpinVel.y *= 0.93;
        if (updateSnapped) updateNearestSnappedFace();
      } else {
        tetraSpinVel.x = 0;
        tetraSpinVel.y = 0;
        const qDrift = quatFromAxisAngle(0, 1, 0, dtSec * 0.28);
        const qTilt = quatFromAxisAngle(1, 0, 0, Math.sin(nowSec * 0.55) * dtSec * 0.05);
        tetraQuat = quatNormalize(quatMultiply(qDrift, quatMultiply(qTilt, tetraQuat)));
        if (updateSnapped) updateNearestSnappedFace();
      }
    }

    const mat = quatToMat3(tetraQuat);
    const scale = width * 0.305;
    const camDist = 4.2;

    const transformed = TETRA_VERTS.map((v) => applyMat3(mat, v));
    const projected = transformed.map((v) => {
      const persp = camDist / (camDist - v.z);
      return {
        x: width * 0.5 + v.x * scale * persp,
        y: centerY + v.y * scale * persp,
        z: v.z,
      };
    });

    const sorted = TETRA_FACES.map((tf) => {
      const pts3 = tf.indices.map((i) => transformed[i]);
      const pts2 = tf.indices.map((i) => projected[i]);
      const avgZ = (pts3[0].z + pts3[1].z + pts3[2].z) / 3;
      const opp = TETRA_VERTS[tf.opposite];
      const normal = applyMat3(mat, vecNormalize({ x: -opp.x, y: -opp.y, z: -opp.z }));
      return { id: tf.id, pts: pts2, avgZ, frontZ: normal.z, normal };
    }).sort((a, b) => a.avgZ - b.avgZ);

    if (updateSnapped) tetraProjectedFaces = sorted;

    // Inner luminous jade-pearl heart behind front faces (subsurface scattering feel)
    const heartGrad = ctx.createRadialGradient(width * 0.5 - 6, centerY - 4, 4, width * 0.5, centerY + 6, scale * 0.78);
    heartGrad.addColorStop(0, 'rgba(255, 255, 251, 0.85)');
    heartGrad.addColorStop(0.5, 'rgba(242, 246, 240, 0.36)');
    heartGrad.addColorStop(1, 'rgba(236, 241, 231, 0)');
    ctx.fillStyle = heartGrad;
    ctx.beginPath();
    ctx.arc(width * 0.5, centerY + 6, scale * 0.78, 0, Math.PI * 2);
    ctx.fill();

    for (const f of sorted) {
      const face = FACES[f.id];
      const isFront = f.frontZ > 0.02;
      const diffuse = clamp(0.5 + vecDot(f.normal, LIGHT_DIR) * 0.5, 0.25, 1.0);
      const spec = Math.pow(Math.max(0, vecDot(f.normal, HALF_VEC)), 4.5);
      const fresnel = Math.pow(clamp(1 - Math.max(0, f.frontZ), 0, 1), 2.0);
      const cx = (f.pts[0].x + f.pts[1].x + f.pts[2].x) / 3;
      const cy = (f.pts[0].y + f.pts[1].y + f.pts[2].y) / 3;
      const center = { x: cx, y: cy };

      ctx.save();
      // Rounded carved mutton-fat jade silhouette
      traceRoundedTri(ctx, f.pts, 0.15);

      if (isFront) {
        // 1. Lustrous jade-pearl radial body (warm creamy milk-white core + translucent celadon-ivory edges)
        const hlX = cx - f.normal.x * 28 - 14;
        const hlY = cy - f.normal.y * 28 - 18;
        const bodyRadius = scale * 0.92;
        const jadeBody = ctx.createRadialGradient(hlX, hlY, 4, cx, cy, bodyRadius);
        const coreA = (0.93 + 0.05 * diffuse).toFixed(2);
        const midA = (0.86 + 0.07 * diffuse).toFixed(2);
        const edgeA = (0.78 + 0.09 * diffuse).toFixed(2);
        jadeBody.addColorStop(0, `rgba(255, 255, 253, ${coreA})`);
        jadeBody.addColorStop(0.38, `rgba(253, 250, 243, ${midA})`);
        jadeBody.addColorStop(0.76, `rgba(241, 244, 237, ${edgeA})`);
        jadeBody.addColorStop(1, `rgba(229, 235, 227, ${edgeA})`);

        ctx.shadowColor = 'rgba(255, 254, 248, 0.95)';
        ctx.shadowBlur = 24;
        ctx.fillStyle = jadeBody;
        ctx.fill();
        ctx.shadowBlur = 0;

        // Clip inside rounded jade face for pearlescent nacre & specular gloss layers
        ctx.save();
        traceRoundedTri(ctx, f.pts, 0.15);
        ctx.clip();

        // 2. Subtle nacreous pearl iridescence (delicate rose-champagne & pale jade-ice sheen shifting with angle)
        const nacreShift = f.normal.x * 36;
        const nacreGrad = ctx.createLinearGradient(cx - 80 + nacreShift, cy - 75, cx + 80 + nacreShift, cy + 75);
        nacreGrad.addColorStop(0, `rgba(255, 244, 246, ${(0.22 * diffuse).toFixed(3)})`);
        nacreGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
        nacreGrad.addColorStop(0.75, `rgba(224, 244, 238, ${(0.24 * diffuse).toFixed(3)})`);
        nacreGrad.addColorStop(1, `rgba(255, 248, 232, ${(0.22 * diffuse).toFixed(3)})`);
        ctx.fillStyle = nacreGrad;
        ctx.fillRect(cx - scale, cy - scale, scale * 2, scale * 2);

        // 3. Silky moving pearl specular highlight (glides smoothly as the jade rotates)
        const specX = cx + (LIGHT_DIR.x - f.normal.x * 0.45) * 44;
        const specY = cy + (LIGHT_DIR.y - f.normal.y * 0.45) * 44;
        const specAlpha = clamp(0.32 + spec * 0.58, 0.25, 0.88);
        const specGrad = ctx.createRadialGradient(specX, specY, 2, specX, specY, scale * 0.56);
        specGrad.addColorStop(0, `rgba(255, 255, 255, ${specAlpha.toFixed(3)})`);
        specGrad.addColorStop(0.42, `rgba(255, 254, 250, ${(specAlpha * 0.45).toFixed(3)})`);
        specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = specGrad;
        ctx.fillRect(cx - scale, cy - scale, scale * 2, scale * 2);

        // 4. Soft inner translucent rim light (Fresnel jade glow)
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.55 + fresnel * 0.4).toFixed(3)})`;
        ctx.lineWidth = 4.5;
        traceRoundedTri(ctx, f.pts, 0.15);
        ctx.stroke();

        // 5. Delicate intaglio-carved sanctuary temple pediment inside the jade
        const frame1 = f.pts.map((p) => lerpPt(p, center, 0.16));
        const frame2 = f.pts.map((p) => lerpPt(p, center, 0.3));

        ctx.strokeStyle = `rgba(186, 174, 152, ${(0.22 * f.frontZ).toFixed(3)})`;
        ctx.lineWidth = 0.9;
        traceRoundedTri(ctx, frame1, 0.17);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.62 * f.frontZ).toFixed(3)})`;
        ctx.lineWidth = 0.85;
        traceRoundedTri(ctx, frame2, 0.19);
        ctx.stroke();

        ctx.restore();

        // 6. Polished outer pearlescent jade edge
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.96)';
        ctx.lineWidth = 1.9;
        traceRoundedTri(ctx, f.pts, 0.15);
        ctx.stroke();

        // Sanctuary face character (真 / 美 / 善 / 酣)
        ctx.globalAlpha = clamp(f.frontZ * 1.18, 0.2, 0.94);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const isHighlighted = updateSnapped && f.id === snappedFaceId;
        ctx.font = `600 ${isHighlighted ? 34 : 28}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
        ctx.fillStyle = '#4e3326';
        ctx.shadowColor = 'rgba(255, 255, 255, 0.95)';
        ctx.shadowBlur = 12;
        ctx.fillText(face.boundary, cx, cy);
      } else {
        // Translucent back face softly visible through mutton-fat jade
        ctx.fillStyle = 'rgba(246, 245, 238, 0.3)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
        ctx.lineWidth = 1.1;
        ctx.stroke();
      }
      ctx.restore();
    }

    for (const c of clouds) {
      if (c.layer === 'front') drawCloud(ctx, c, 0.86);
    }
  }

  function renderMenuScene(dtSec, nowSec) {
    renderTetraTemple(menuCtx, dtSec, nowSec, {
      centerYRatio: 0.365,
      interactiveDown: menuPtr.down,
      updateSnapped: true,
    });
  }

  // ================= MAIN LOOP =================
  function tick(ts) {
    const nowMs = Date.now();
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastTickTime) / 1000));
    lastTickTime = nowMs;

    if (currentView === 'face') {
      if (!isPaused && !scrub.active) {
        ensureCycleFresh();
        if (currentFaceId === 'tetra' || accumStore.manualOverride[currentFaceId]) {
          accumStore.minutes[currentFaceId] = (accumStore.minutes[currentFaceId] || 0) + dtSec / 60;
        } else {
          accumStore.minutes[currentFaceId] = Math.max(
            getEffectiveMinutes(currentFaceId),
            (accumStore.minutes[currentFaceId] || 0) + dtSec / 60
          );
        }
      }
      if (currentFaceId === 'tetra') {
        renderTetraTemple(faceCtx, dtSec, ts * 0.001, {
          centerYRatio: 0.43,
          interactiveDown: facePtr.down && !facePtr.scrollMode,
          updateSnapped: false,
        });
      } else {
        renderFaceScene(ts * 0.001);
      }
    } else {
      renderMenuScene(dtSec, ts * 0.001);
    }

    requestAnimationFrame(tick);
  }

  setInterval(() => {
    tickLotusCountdown();
    if (!scrub.active) updateBars();
  }, 1000);

  setInterval(() => {
    saveJSON(STORAGE_KEYS.ACCUM, accumStore);
  }, 5000);

  // ================= INIT =================
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const { faceId: initialFace } = detectDefaultFace();
  enterFace(initialFace, { resetCam: true, announce: false });
  requestAnimationFrame(tick);
})();
