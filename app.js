(() => {
  'use strict';

  const STORAGE_KEYS = {
    SETTINGS: 'tetra_space_settings_v3',
    TASKS: 'tetra_space_tasks_v3',
    ACCUM: 'tetra_space_accum_v4',
    OVERVIEWS: 'tetra_space_overviews_v1',
    INSIGHTS: 'tetra_space_insights_v1',
    BOUNDARY_NOTES: 'tetra_space_boundary_notes_v1',
    STAND_NOTES: 'tetra_space_stand_notes_v1',
    GAP_NOTES: 'tetra_space_gap_notes_v1',
    DELETED_IDS: 'tetra_space_deleted_ids_v1',
    TRASH: 'tetra_space_trash_v1',
    PURGED_TRASH: 'tetra_space_purged_trash_v1',
    BACKUP_RING: 'tetra_space_backup_ring_v1',
    SYNC_META: 'tetra_space_sync_meta_v1',
  };

  const TRASH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7-day trash retention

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
      result: '智',
      resultWord: '智慧',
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
      result: '勇',
      resultWord: '勇气',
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
      result: '仁',
      resultWord: '仁爱',
      defaultStart: '16:00',
      defaultEnd: '20:00',
      palette: UNIFIED_PALETTE,
    },
    han: {
      id: 'han',
      shortTitle: '恒酣',
      name: '恒酣得圣',
      stand: '恒',
      boundary: '酣',
      result: '圣',
      resultWord: '圣洁',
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
      result: '',
      defaultStart: '20:00',
      defaultEnd: '20:00',
      palette: UNIFIED_PALETTE,
    },
  };

  const SCHEDULE_FACES = ['zhen', 'mei', 'shan', 'han'];
  const ALL_FACES = ['zhen', 'mei', 'shan', 'han', 'tetra'];
  const GAP_SLOTS = ['gap_0', 'gap_1', 'gap_2', 'gap_3'];

  // ================= SETTINGS & 24H CYCLE (Starts at 恒酣 start) =================
  const defaultSettings = () => ({
    targetHours: 4,
    order: [...SCHEDULE_FACES],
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

  function getOrderedScheduleFaces() {
    const saved = Array.isArray(settings.order) ? settings.order : [];
    const valid = saved.filter((id) => SCHEDULE_FACES.includes(id));
    for (const id of SCHEDULE_FACES) {
      if (!valid.includes(id)) valid.push(id);
    }
    settings.order = valid;
    return valid;
  }
  getOrderedScheduleFaces();

  function parseMinutes(hhmm) {
    const [h, m] = (hhmm || '00:00').split(':').map(Number);
    return (h * 60 + m) % 1440;
  }

  function formatMinutesToHHMM(totalMins) {
    const m = ((Math.round(totalMins) % 1440) + 1440) % 1440;
    const hh = Math.floor(m / 60);
    const mm = m % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  function addHoursToHHMM(hhmm, hours) {
    return formatMinutesToHHMM(parseMinutes(hhmm) + Math.round(hours * 60));
  }

  function normalizeCycleDay(rawKey) {
    const s = String(rawKey || '').trim();
    const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : s;
  }

  // Daily 24h cycle begins at 恒酣 start time (default 20:00); key is pure YYYY-MM-DD so changing
  // 恒酣 start time mid-day (e.g. 22:00 -> 21:00) NEVER wipes or conflicts with today's progress!
  function getCycleDayKey(now = new Date()) {
    const hanStart = parseMinutes(settings.slots.han.start);
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const d = new Date(now);
    if (nowMin < hanStart) {
      d.setDate(d.getDate() - 1);
    }
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function freshAccumStore() {
    return {
      cycleKey: getCycleDayKey(),
      overrideSchema: 2,
      minutes: { zhen: 0, mei: 0, shan: 0, han: 0, tetra: 0 },
      manualOverride: { zhen: false, mei: false, shan: false, han: false, tetra: false },
      overtimeAllowed: { zhen: false, mei: false, shan: false, han: false, tetra: false },
    };
  }

  let accumStore = loadJSON(STORAGE_KEYS.ACCUM, freshAccumStore());
  if (
    normalizeCycleDay(accumStore.cycleKey) !== getCycleDayKey() ||
    !accumStore.manualOverride ||
    accumStore.minutes.tetra === undefined
  ) {
    accumStore = freshAccumStore();
    saveJSON(STORAGE_KEYS.ACCUM, accumStore);
  } else {
    let accumMigrated = false;
    if (accumStore.cycleKey !== getCycleDayKey()) {
      accumStore.cycleKey = getCycleDayKey();
      accumMigrated = true;
    }
    // One-time migration from pre-v82 polluted manualOverride flags (which locked faces to 0m instead of preset slot start)
    if (Number(accumStore.overrideSchema) < 2) {
      accumStore.manualOverride = { zhen: false, mei: false, shan: false, han: false, tetra: false };
      accumStore.overrideSchema = 2;
      accumMigrated = true;
    }
    if (accumMigrated) {
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
    }
  }
  if (!accumStore.overtimeAllowed) {
    accumStore.overtimeAllowed = { zhen: false, mei: false, shan: false, han: false, tetra: false };
  }

  let tasksByFace = loadJSON(STORAGE_KEYS.TASKS, {
    zhen: [],
    mei: [],
    shan: [],
    han: [],
    tetra: [],
  });

  let overviewsByFace = loadJSON(STORAGE_KEYS.OVERVIEWS, {
    zhen: '',
    mei: '',
    shan: '',
    han: '',
    tetra: '',
  });

  let insightsByFace = loadJSON(STORAGE_KEYS.INSIGHTS, {
    zhen: [],
    mei: [],
    shan: [],
    han: [],
    tetra: [],
  });

  let boundaryNotesByFace = loadJSON(STORAGE_KEYS.BOUNDARY_NOTES, {
    zhen: [],
    mei: [],
    shan: [],
    han: [],
    tetra: [],
  });

  let standNotesByFace = loadJSON(STORAGE_KEYS.STAND_NOTES, {
    zhen: [],
    mei: [],
    shan: [],
    han: [],
    tetra: [],
  });

  let gapNotesBySlot = loadJSON(STORAGE_KEYS.GAP_NOTES, {
    gap_0: [],
    gap_1: [],
    gap_2: [],
    gap_3: [],
  });
  if (!gapNotesBySlot || typeof gapNotesBySlot !== 'object' || Array.isArray(gapNotesBySlot)) {
    gapNotesBySlot = { gap_0: [], gap_1: [], gap_2: [], gap_3: [] };
  }
  for (const gs of GAP_SLOTS) {
    if (!Array.isArray(gapNotesBySlot[gs])) gapNotesBySlot[gs] = [];
  }

  let deletedIds = loadJSON(STORAGE_KEYS.DELETED_IDS, {});
  if (!deletedIds || typeof deletedIds !== 'object' || Array.isArray(deletedIds)) {
    deletedIds = {};
  }

  let trashItems = loadJSON(STORAGE_KEYS.TRASH, []);
  if (!Array.isArray(trashItems)) trashItems = [];

  let purgedTrashIds = loadJSON(STORAGE_KEYS.PURGED_TRASH, {});
  if (!purgedTrashIds || typeof purgedTrashIds !== 'object' || Array.isArray(purgedTrashIds)) {
    purgedTrashIds = {};
  }

  function purgeExpiredTrash() {
    const nowMs = Date.now();
    const before = trashItems.length;
    trashItems = trashItems.filter((entry) => {
      if (!entry || !entry.item) return false;
      const trashedAt = Number(entry.trashedAt) || 0;
      if (trashedAt > 0 && nowMs - trashedAt >= TRASH_TTL_MS) return false;
      return true;
    });
    if (trashItems.length !== before) {
      saveJSON(STORAGE_KEYS.TRASH, trashItems);
    }
  }
  purgeExpiredTrash();

  const IS_LOCAL_PREVIEW_HOST =
    window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';

  const legacySyncMeta = loadJSON(STORAGE_KEYS.SYNC_META, null);
  const syncMeta =
    legacySyncMeta && legacySyncMeta.v === 3
      ? {
          ...legacySyncMeta,
          room: 'default',
          accumVersion: Number(legacySyncMeta.accumVersion) || 0,
          settingsVersion: Number(legacySyncMeta.settingsVersion) || 0,
        }
      : {
          v: 3,
          room: 'default',
          updatedAt: 0,
          settingsVersion: (legacySyncMeta && Number(legacySyncMeta.settingsVersion)) || 0,
          settingsUpdatedAt: (legacySyncMeta && Number(legacySyncMeta.settingsUpdatedAt)) || 0,
          accumVersion: (legacySyncMeta && Number(legacySyncMeta.accumVersion)) || 0,
          accumUpdatedAt: (legacySyncMeta && Number(legacySyncMeta.accumUpdatedAt)) || 0,
          dirty: false,
        };
  if (!legacySyncMeta || legacySyncMeta.v !== 3 || legacySyncMeta.room !== 'default') {
    saveJSON(STORAGE_KEYS.SYNC_META, syncMeta);
  }
  let localWriteSeq = 0;
  let pendingAccumEditVer = 0;

  function markLocalAccumEdit() {
    syncMeta.accumVersion = (Number(syncMeta.accumVersion) || 0) + 1;
    syncMeta.accumUpdatedAt = Math.max(Date.now(), (Number(syncMeta.accumUpdatedAt) || 0) + 1);
    pendingAccumEditVer = syncMeta.accumVersion;
    saveJSON(STORAGE_KEYS.SYNC_META, syncMeta);
  }

  function markLocalSettingsEdit() {
    syncMeta.settingsVersion = (Number(syncMeta.settingsVersion) || 0) + 1;
    syncMeta.settingsUpdatedAt = Math.max(Date.now(), (Number(syncMeta.settingsUpdatedAt) || 0) + 1);
    saveJSON(STORAGE_KEYS.SYNC_META, syncMeta);
  }

  function recordLocalBackupSnapshot() {
    try {
      const ring = loadJSON(STORAGE_KEYS.BACKUP_RING, []);
      const safeRing = Array.isArray(ring) ? ring : [];
      safeRing.unshift({
        savedAt: Date.now(),
        tasksByFace,
        insightsByFace,
        boundaryNotesByFace,
        standNotesByFace,
        gapNotesBySlot,
        deletedIds,
      });
      if (safeRing.length > 20) safeRing.length = 20;
      saveJSON(STORAGE_KEYS.BACKUP_RING, safeRing);
    } catch {
      // Ignore storage quota errors
    }
  }

  let currentView = 'face'; // 'face' | 'menu'
  let currentFaceId = 'zhen';
  let snappedFaceId = 'zhen';
  let selectedLevel = '3';
  let isPaused = false;
  let timeUndoStack = [];
  let lastTickTime = Date.now();
  let isAppInitialized = false;
  let lastFarShadowStr = '';
  let lastHorizonTopStr = '';
  let rafId = null;
  let idleTimerId = null;
  let lastFrameAnimMs = performance.now();
  let lastSavedAccumSig = '';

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

  const btnHorizonDawn = document.getElementById('btn-horizon-dawn');
  const dawnResultView = document.getElementById('dawn-result-view');
  const btnCloseDawn = document.getElementById('btn-close-dawn');
  const dawnResultChar = document.getElementById('dawn-result-char');
  const dawnResultMeta = document.getElementById('dawn-result-meta');
  const dawnFormLabel = document.getElementById('dawn-form-label');
  const dawnInsightForm = document.getElementById('dawn-insight-form');
  const dawnInsightInput = document.getElementById('dawn-insight-input');
  const dawnHistoryTitle = document.getElementById('dawn-history-title');
  const dawnHistoryCount = document.getElementById('dawn-history-count');
  const dawnHistoryList = document.getElementById('dawn-history-list');
  const farChar = document.getElementById('far-char');
  const standingChar = document.getElementById('standing-char');
  const farCharWrap = document.querySelector('.far-char-wrap');
  const standingWrap = document.querySelector('.standing-wrap');
  const faceFooter = document.querySelector('.face-footer');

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
  const labelContinueStart = document.getElementById('label-continue-start');
  const menuProgressShell = document.getElementById('menu-progress-shell');
  const btnUndoTime = document.getElementById('btn-undo-time');
  const tempUndoLabel = document.getElementById('temp-undo-label');
  const btnTaskUndo = document.getElementById('btn-task-undo');
  const taskUndoLabel = document.getElementById('task-undo-label');

  const tasksSectionTitle = document.getElementById('tasks-section-title');
  const levelSelector = document.getElementById('level-selector');
  const selectedLevelHint = document.getElementById('selected-level-hint');
  const taskComposeForm = document.getElementById('task-compose-form');
  const taskInputLimit = document.getElementById('task-input-limit');
  const taskInputExpand = document.getElementById('task-input-expand');
  const taskInputChoose = document.getElementById('task-input-choose');
  const publishedCount = document.getElementById('published-count');
  const publishedList = document.getElementById('published-list');
  const faceTrinitySection = document.getElementById('face-trinity-section');
  const trinityTitle = document.getElementById('trinity-title');
  const trinityCharResult = document.getElementById('trinity-char-result');
  const trinityCharStand = document.getElementById('trinity-char-stand');
  const trinityCharBoundary = document.getElementById('trinity-char-boundary');
  const trinityCountResult = document.getElementById('trinity-count-result');
  const trinityCountStand = document.getElementById('trinity-count-stand');
  const trinityCountBoundary = document.getElementById('trinity-count-boundary');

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
  const syncRoomInput = document.getElementById('sync-room-input');
  const syncStatusBadge = document.getElementById('sync-status-badge');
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

  function isPage1Visible() {
    if (currentView !== 'face') return false;
    if (currentFaceId === 'tetra') return true;
    return faceScrollView.scrollTop < height * 0.98;
  }

  function isPage3Visible() {
    if (currentView !== 'face' || currentFaceId === 'tetra' || !faceTrinitySection) return false;
    const p3Top = faceTrinitySection.offsetTop;
    return p3Top > 0 && faceScrollView.scrollTop + height > p3Top - 40;
  }

  function updateScrollZones() {
    const inBeigeZone = currentView === 'face' && currentFaceId !== 'tetra' && faceScrollView.scrollTop > height * 0.62;
    document.documentElement.classList.toggle('is-scrolled-beige', inBeigeZone);
    document.body.classList.toggle('is-scrolled-beige', inBeigeZone);
    if (faceTrinitySection) {
      faceTrinitySection.classList.toggle('is-in-view', isPage3Visible());
    }
  }

  faceScrollView.addEventListener('scroll', () => {
    updateScrollZones();
    wakeRenderLoop(true);
  }, { passive: true });

  // ================= TIME & 24H CYCLE LOGIC =================
  function ensureCycleFresh() {
    const key = getCycleDayKey();
    if (normalizeCycleDay(accumStore.cycleKey) !== key) {
      accumStore = freshAccumStore();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
    } else if (accumStore.cycleKey !== key) {
      accumStore.cycleKey = key;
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
    const ordered = getOrderedScheduleFaces();
    for (const id of ordered) {
      const slot = settings.slots[id];
      if (isTimeInSlot(nowMin, parseMinutes(slot.start), parseMinutes(slot.end))) {
        return { faceId: id, inScheduledSlot: true };
      }
    }
    return { faceId: ordered[0] || 'zhen', inScheduledSlot: false };
  }

  function formatDurationWithSeconds(totalMinutes) {
    const totalSec = Math.max(0, Math.floor(totalMinutes * 60));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  }

  function getFaceGoalMinutes(faceId) {
    if (faceId === 'tetra') {
      return Math.max(30, (Number(settings.targetHours) || 4) * 60);
    }
    const slot = settings.slots && settings.slots[faceId];
    if (slot && slot.start && slot.end) {
      const startMin = parseMinutes(slot.start);
      const endMin = parseMinutes(slot.end);
      const dur = (endMin - startMin + 1440) % 1440;
      if (dur >= 30) return dur;
    }
    return Math.max(30, (Number(settings.targetHours) || 4) * 60);
  }

  function formatGoalHoursLabel(goalMin) {
    const h = goalMin / 60;
    return Number.isInteger(h) ? `${h}h` : `${Number(h.toFixed(1))}h`;
  }

  function isExtendedTimelineFace(faceId) {
    const baseMin = Math.max(30, (Number(settings.targetHours) || 4) * 60);
    return faceId === 'han' || getFaceGoalMinutes(faceId) > baseMin + 1;
  }

  function isFaceCompletedAtGoal(faceId, mins) {
    const goalMin = getFaceGoalMinutes(faceId);
    const overtimeOk = !!(accumStore.overtimeAllowed && accumStore.overtimeAllowed[faceId]);
    return !overtimeOk && mins >= goalMin - 0.001;
  }

  function getEffectiveMinutes(faceId) {
    ensureCycleFresh();
    if (!accumStore.overtimeAllowed) {
      accumStore.overtimeAllowed = { zhen: false, mei: false, shan: false, han: false, tetra: false };
    }
    const goalMin = getFaceGoalMinutes(faceId);
    const overtimeOk = !!accumStore.overtimeAllowed[faceId];
    const capIfNeeded = (m) => (!overtimeOk && m >= goalMin ? goalMin : Math.max(0, m));

    // Strictly freeze ONLY when user explicitly paused the active face, manually overridden, or in tetra space
    if (
      faceId === 'tetra' ||
      accumStore.manualOverride[faceId] ||
      (isPaused && faceId === currentFaceId)
    ) {
      return capIfNeeded(accumStore.minutes[faceId] || 0);
    }
    const slot = settings.slots[faceId];
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    const startMin = parseMinutes(slot.start);
    const endMin = parseMinutes(slot.end);

    const sessionMin = accumStore.minutes[faceId] || 0;
    if (isTimeInSlot(nowMin, startMin, endMin)) {
      const slotElapsed = getElapsedMinutesInSlot(nowMin, startMin) + now.getSeconds() / 60;
      return capIfNeeded(Math.max(slotElapsed, sessionMin));
    }
    return capIfNeeded(sessionMin);
  }

  // Fixed-width white-interior bar (smoothly extended for longer preset slots like 恒酣):
  // Normal (< goalMin): brown pill inside clean white capsule
  // Completed (== goalMin && !overtimeAllowed): 100% filled showing「已完成 · Xh 00m 00s」until user taps「继续」
  // Overflow (> goalMin && overtimeAllowed): exact same total length, split proportionally into [goal | extra]
  function applyFixedWidthBar(shellEl, trackEl, fillMainEl, splitGapEl, fillExtraEl, markerEl, darkLabelEl, lightLabelEl, minutes, goalMin, paused = false, completed = false, extended = false) {
    const safeGoalMin = Math.max(30, goalMin);
    if (shellEl) {
      shellEl.classList.toggle('is-extended-bar', !!extended);
      const frame = shellEl.querySelector('.progress-outer-frame');
      if (frame) frame.classList.toggle('is-completed', !!completed);
    }

    if (minutes <= safeGoalMin + 0.001) {
      trackEl.classList.remove('is-overflow');
      splitGapEl.classList.add('hidden');
      fillExtraEl.classList.add('hidden');
      markerEl.classList.add('hidden');

      const pct = clamp((minutes / safeGoalMin) * 100, 0, 100);
      fillMainEl.style.width = `${pct.toFixed(2)}%`;
      fillMainEl.style.opacity = pct > 0.15 ? '1' : '0';
      trackEl.style.setProperty('--fill-pct', `${pct.toFixed(2)}%`);
    } else {
      trackEl.classList.add('is-overflow');
      splitGapEl.classList.remove('hidden');
      fillExtraEl.classList.remove('hidden');
      markerEl.classList.remove('hidden');
      markerEl.textContent = formatGoalHoursLabel(safeGoalMin);

      // Exact total length split: preset goal portion = (goalMin / minutes), extra portion = remainder
      const mainPct = clamp((safeGoalMin / minutes) * 100, 28, 86);
      const extraPct = 100 - mainPct;
      fillMainEl.style.opacity = '1';
      fillMainEl.style.width = `calc(${mainPct.toFixed(2)}% - 2px)`;
      fillExtraEl.style.width = `calc(${extraPct.toFixed(2)}% - 2px)`;
      markerEl.style.left = `${mainPct.toFixed(2)}%`;
      trackEl.style.setProperty('--fill-pct', '100%');
    }

    const timeText = formatDurationWithSeconds(minutes);
    const display = completed
      ? `已完成 · ${timeText}`
      : (paused ? `已暂停 · ${timeText}` : timeText);
    darkLabelEl.textContent = display;
    lightLabelEl.textContent = display;
  }

  function updateBars() {
    const faceGoalMin = getFaceGoalMinutes(currentFaceId);
    const faceMins = getEffectiveMinutes(currentFaceId);
    const faceCompleted = isFaceCompletedAtGoal(currentFaceId, faceMins);

    applyFixedWidthBar(
      faceProgressShell,
      faceInnerTrack,
      faceProgressFill,
      faceSplitGap,
      faceProgressExtra,
      face4hMarker,
      faceTimeLabelDark,
      faceTimeLabelLight,
      faceMins,
      faceGoalMin,
      isPaused,
      faceCompleted,
      isExtendedTimelineFace(currentFaceId)
    );

    const snapFace = FACES[snappedFaceId];
    const snapGoalMin = getFaceGoalMinutes(snappedFaceId);
    const snapMins = getEffectiveMinutes(snappedFaceId);
    const snapCompleted = isFaceCompletedAtGoal(snappedFaceId, snapMins);
    menuFaceTitle.textContent = snapFace.shortTitle;
    if (snappedFaceId === 'tetra') {
      menuFaceSubtitle.textContent = `四面体 · 元规划（以 ${settings.slots.han.start} 起 24h）`;
    } else {
      const snapSlot = settings.slots[snappedFaceId];
      menuFaceSubtitle.textContent = `${snapFace.name} · ${snapSlot.start} – ${snapSlot.end}（${formatGoalHoursLabel(snapGoalMin)}）`;
    }

    applyFixedWidthBar(
      menuProgressShell,
      menuInnerTrack,
      menuProgressFill,
      menuSplitGap,
      menuProgressExtra,
      menu4hMarker,
      menuTimeLabelDark,
      menuTimeLabelLight,
      snapMins,
      snapGoalMin,
      isPaused && snappedFaceId === currentFaceId,
      snapCompleted,
      isExtendedTimelineFace(snappedFaceId)
    );

    syncPauseUI();
    updateLiveTaskTimelines();
  }

  // ================= PAUSE / SCRUB / UNDO =================
  function syncPauseUI() {
    const faceMins = getEffectiveMinutes(currentFaceId);
    const completedWaitingStart = isFaceCompletedAtGoal(currentFaceId, faceMins);
    const showPlay = isPaused || completedWaitingStart;
    iconPause.classList.toggle('hidden', showPlay);
    iconPlay.classList.toggle('hidden', !showPlay);
    btnTogglePause.classList.toggle('is-paused', showPlay && !completedWaitingStart);
    btnTogglePause.classList.toggle('is-completed-start', completedWaitingStart);
    if (labelContinueStart) {
      labelContinueStart.classList.toggle('hidden', !completedWaitingStart);
    }
    btnTogglePause.title = completedWaitingStart ? '已填满预设时长，点击继续超额计时' : '暂停 / 继续计时';
  }

  btnTogglePause.addEventListener('click', () => {
    const faceMins = getEffectiveMinutes(currentFaceId);
    const goalMin = getFaceGoalMinutes(currentFaceId);
    const completedWaitingStart = isFaceCompletedAtGoal(currentFaceId, faceMins);

    if (completedWaitingStart) {
      if (!accumStore.overtimeAllowed) {
        accumStore.overtimeAllowed = { zhen: false, mei: false, shan: false, han: false, tetra: false };
      }
      accumStore.overtimeAllowed[currentFaceId] = true;
      accumStore.minutes[currentFaceId] = Math.max(faceMins, goalMin);
      accumStore.manualOverride[currentFaceId] = true;
      isPaused = false;
      lastTickTime = Date.now();
      markLocalAccumEdit();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
      showToast(`已开启继续计时（超出预设 ${formatGoalHoursLabel(goalMin)}）`);
    } else if (!isPaused) {
      accumStore.minutes[currentFaceId] = faceMins;
      accumStore.manualOverride[currentFaceId] = true;
      isPaused = true;
      markLocalAccumEdit();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
      showToast('已暂停时间累积');
    } else {
      accumStore.minutes[currentFaceId] = faceMins;
      accumStore.manualOverride[currentFaceId] = true;
      isPaused = false;
      lastTickTime = Date.now();
      markLocalAccumEdit();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
      showToast('继续累积时间');
    }
    syncPauseUI();
    updateBars();
    scheduleCloudSync(true);
  });

  const scrub = {
    pointerDown: false,
    active: false,
    startX: 0,
    startMins: 0,
    prevOverride: false,
    maxScaleMins: 240,
  };

  let tempUndoTimer = null;

  function showTempUndoButton(prevMins) {
    if (!btnUndoTime) return;
    if (tempUndoLabel) {
      tempUndoLabel.textContent = `撤回至 ${formatCompactDuration(prevMins)}`;
    }
    btnUndoTime.classList.remove('hidden');
    requestAnimationFrame(() => btnUndoTime.classList.add('show'));
    clearTimeout(tempUndoTimer);
    tempUndoTimer = setTimeout(hideTempUndoButton, 3000);
  }

  function hideTempUndoButton() {
    if (!btnUndoTime) return;
    clearTimeout(tempUndoTimer);
    btnUndoTime.classList.remove('show');
    setTimeout(() => {
      if (!btnUndoTime.classList.contains('show')) {
        btnUndoTime.classList.add('hidden');
      }
    }, 240);
  }

  function scrubToClientX(clientX) {
    const rect = faceProgressFrame.getBoundingClientRect();
    const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
    const goalMin = getFaceGoalMinutes(currentFaceId);
    const nextMins = ratio * scrub.maxScaleMins;
    accumStore.minutes[currentFaceId] = nextMins;
    accumStore.manualOverride[currentFaceId] = true;
    if (accumStore.overtimeAllowed && nextMins < goalMin - 0.05) {
      accumStore.overtimeAllowed[currentFaceId] = false;
    }
    updateBars();
  }

  faceProgressShell.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const goalMin = getFaceGoalMinutes(currentFaceId);
    const curMins = getEffectiveMinutes(currentFaceId);

    scrub.pointerDown = true;
    scrub.active = false;
    scrub.startX = e.clientX;
    scrub.startMins = curMins;
    scrub.prevOverride = !!accumStore.manualOverride[currentFaceId];
    scrub.maxScaleMins = curMins > goalMin ? curMins * 1.15 : goalMin;

    try {
      faceProgressShell.setPointerCapture(e.pointerId);
    } catch {}
  });

  faceProgressShell.addEventListener('pointermove', (e) => {
    if (!scrub.pointerDown) return;
    e.preventDefault();
    e.stopPropagation();
    // Require a 5px intentional drag before scrubbing so accidental taps never jump the timeline
    if (!scrub.active) {
      if (Math.abs(e.clientX - scrub.startX) < 5) return;
      scrub.active = true;
      faceProgressFrame.classList.add('is-scrubbing');
      if (navigator.vibrate) navigator.vibrate(12);
    }
    scrubToClientX(e.clientX);
  });

  function finishScrub() {
    if (!scrub.pointerDown) return;
    scrub.pointerDown = false;
    if (!scrub.active) return;
    scrub.active = false;
    faceProgressFrame.classList.remove('is-scrubbing');

    const newMins = accumStore.minutes[currentFaceId];
    const goalMin = getFaceGoalMinutes(currentFaceId);
    if (Math.abs(newMins - scrub.startMins) > 0.005) {
      if (newMins >= goalMin - 0.001 && !(accumStore.overtimeAllowed && accumStore.overtimeAllowed[currentFaceId])) {
        accumStore.minutes[currentFaceId] = goalMin;
      }
      timeUndoStack.push({
        faceId: currentFaceId,
        prevMinutes: scrub.startMins,
        prevOverride: scrub.prevOverride,
      });
      if (timeUndoStack.length > 20) timeUndoStack.shift();
      markLocalAccumEdit();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
      scheduleCloudSync(true);
      showTempUndoButton(scrub.startMins);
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
        accumStore.manualOverride[currentFaceId] = isPaused ? true : entry.prevOverride;
        markLocalAccumEdit();
        saveJSON(STORAGE_KEYS.ACCUM, accumStore);
        if (navigator.vibrate) navigator.vibrate(8);
        hideTempUndoButton();
        updateBars();
        scheduleCloudSync(true);
        showToast('已撤回刚才的时间调整');
        return;
      }
    }
    hideTempUndoButton();
  });

  const isEditingOverview = false;
  function renderOverview() {}

  // ================= LONG-PAGE NEXT-SPACE COMPOSER (3 4 5 7 8) =================
  levelSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.level-btn');
    if (!btn) return;
    selectedLevel = btn.dataset.level;
    levelSelector.querySelectorAll('.level-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    selectedLevelHint.textContent = `目标空间层次：${selectedLevel}`;
  });

  function formatCompactDuration(mins) {
    const totalSec = Math.max(0, Math.round(mins * 60));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
    if (m > 0) return `${m}m`;
    return `${s}s`;
  }

  function getCompletedEndMinForCurrentCycle(list) {
    ensureCycleFresh();
    const cycleKey = getCycleDayKey();
    return list
      .filter((t) => t.done && normalizeCycleDay(t.cycleKey) === cycleKey && t.segment)
      .reduce((max, t) => Math.max(max, Number(t.segment.endMin) || 0), 0);
  }

  function computeTaskTimelineMetrics(startMin, endMin, isLive) {
    const goalMin = getFaceGoalMinutes(currentFaceId);
    const goalLabel = formatGoalHoursLabel(goalMin);
    const sMin = Math.max(0, Number(startMin) || 0);
    const eMin = Math.max(sMin, Number(endMin) || sMin);
    const durMin = Math.max(0, eMin - sMin);
    const scaleMin = Math.max(goalMin, eMin);

    const prevPct = clamp((sMin / scaleMin) * 100, 0, 100);
    const currPct = clamp((durMin / scaleMin) * 100, 0, 100 - prevPct);
    const sharePct = ((durMin / goalMin) * 100).toFixed(1);
    const hasPrev = sMin > 0.01;
    const isOverflow = eMin > goalMin;
    const tick4hPct = isOverflow ? clamp((goalMin / scaleMin) * 100, 10, 92) : 0;

    const prefix = isLive ? (isPaused ? '已暂停 · ' : '进行中 · ') : '';
    const leftText = hasPrev
      ? `${prefix}前序 ${formatCompactDuration(sMin)} · 本段 ${formatCompactDuration(durMin)}`
      : `${prefix}本段 ${formatCompactDuration(durMin)}`;
    const rightText = `占 ${goalLabel} 的 ${sharePct}%`;

    return { prevPct, currPct, hasPrev, isOverflow, tick4hPct, leftText, rightText };
  }

  function buildTaskTimelineHTML(item, liveStartMin = 0) {
    const isLive = !item.done;
    const startMin = isLive ? liveStartMin : Number(item.segment && item.segment.startMin) || 0;
    const endMin = isLive
      ? Math.max(getEffectiveMinutes(currentFaceId), liveStartMin)
      : Number(item.segment && item.segment.endMin) || startMin;
    const m = computeTaskTimelineMetrics(startMin, endMin, isLive);

    return `
      <div class="task-timeline-wrap" ${isLive ? `data-live="true" data-start-min="${startMin.toFixed(4)}"` : ''}>
        <div class="task-timeline-meta">
          <span class="task-meta-left">${m.leftText}</span>
          <span class="task-meta-right">${m.rightText}</span>
        </div>
        <div class="task-timeline-frame">
          <div class="task-timeline-track">
            <div class="task-seg-prev ${m.hasPrev ? '' : 'hidden'}" style="width:${m.prevPct.toFixed(2)}%"></div>
            <div class="task-seg-curr ${m.hasPrev ? 'has-prev' : ''} ${isLive ? 'is-live' : ''}" style="left:${m.prevPct.toFixed(2)}%;width:${m.currPct.toFixed(2)}%"></div>
            <div class="task-timeline-4h-tick ${m.isOverflow ? '' : 'hidden'}" style="left:${m.tick4hPct.toFixed(2)}%"></div>
          </div>
        </div>
      </div>
    `;
  }

  function updateLiveTaskTimelines() {
    if (!publishedList) return;
    const liveWraps = publishedList.querySelectorAll('.task-timeline-wrap[data-live="true"]');
    if (!liveWraps.length) return;
    const nowAccum = getEffectiveMinutes(currentFaceId);
    liveWraps.forEach((wrap) => {
      const startMin = Number(wrap.dataset.startMin) || 0;
      const m = computeTaskTimelineMetrics(startMin, Math.max(nowAccum, startMin), true);
      const leftEl = wrap.querySelector('.task-meta-left');
      const rightEl = wrap.querySelector('.task-meta-right');
      const prevEl = wrap.querySelector('.task-seg-prev');
      const currEl = wrap.querySelector('.task-seg-curr');
      const tickEl = wrap.querySelector('.task-timeline-4h-tick');
      if (leftEl) leftEl.textContent = m.leftText;
      if (rightEl) rightEl.textContent = m.rightText;
      if (prevEl) {
        prevEl.classList.toggle('hidden', !m.hasPrev);
        prevEl.style.width = `${m.prevPct.toFixed(2)}%`;
      }
      if (currEl) {
        currEl.classList.toggle('has-prev', m.hasPrev);
        currEl.style.left = `${m.prevPct.toFixed(2)}%`;
        currEl.style.width = `${m.currPct.toFixed(2)}%`;
      }
      if (tickEl) {
        tickEl.classList.toggle('hidden', !m.isOverflow);
        tickEl.style.left = `${m.tick4hPct.toFixed(2)}%`;
      }
    });
  }

  // 3-month training cycle calendar anchored at 12.1 = Day 1:
  // 3 months × 4 weeks × 7 days = 84 days -> "(month,week,day) HH:MM" e.g. "(1,2,3) 14:20"
  function formatCycleCoordDate(d) {
    if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const moIdx = d.getMonth(); // 0..11
    const da = d.getDate();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');

    let anchor = null;
    if (moIdx === 11) {
      anchor = new Date(y, 11, 1);
    } else if (moIdx <= 2) {
      anchor = new Date(y - 1, 11, 1);
    }
    if (anchor) {
      const dayMidnight = new Date(y, moIdx, da);
      const diffDays = Math.round((dayMidnight.getTime() - anchor.getTime()) / 86400000);
      if (diffDays >= 0 && diffDays < 84) {
        const mNum = Math.floor(diffDays / 28) + 1;
        const wNum = Math.floor((diffDays % 28) / 7) + 1;
        const dNum = (diffDays % 7) + 1;
        return `(${mNum},${wNum},${dNum}) ${hh}:${mm}`;
      }
    }
    return `${y}/${String(moIdx + 1).padStart(2, '0')}/${String(da).padStart(2, '0')} ${hh}:${mm}`;
  }

  function parseRecordDateObj(item) {
    if (!item || typeof item !== 'object') return null;
    const idNum = Number(item.id);
    if (Number.isFinite(idNum) && idNum > 1000000000000) {
      const d = new Date(idNum);
      if (!Number.isNaN(d.getTime())) return d;
    }
    if (item.dateStr) {
      const m = String(item.dateStr).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/);
      if (m) {
        const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0));
        if (!Number.isNaN(d.getTime())) return d;
      }
    }
    return null;
  }

  function formatFullDateTime(ms, fallbackStr = '') {
    const num = Number(ms);
    if (Number.isFinite(num) && num > 1000000000000) {
      const d = new Date(num);
      if (!Number.isNaN(d.getTime())) {
        const y = d.getFullYear();
        const mo = String(d.getMonth() + 1).padStart(2, '0');
        const da = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        return `${y}/${mo}/${da} ${hh}:${mm}`;
      }
    }
    return fallbackStr || '';
  }

  function getItemDisplayDate(item) {
    if (!item || typeof item !== 'object') return '';
    const d = parseRecordDateObj(item);
    if (d) return formatCycleCoordDate(d);
    if (item.dateStr && /^\d{4}\//.test(String(item.dateStr))) return String(item.dateStr);
    const derived = formatFullDateTime(item.id);
    if (derived) return derived;
    return String(item.dateStr || item.time || '');
  }

  const TASK_STEP_LABELS = {
    limit: '1. 哪个选择是限制我的小空间',
    expand: '2. 走进更广袤的空间的选项是什么',
    choose: '3. 大胆的选择那个更广袤空间的选项',
  };

  const TASK_STEP_PLACEHOLDERS = {
    limit: '觉察眼前限制自己的狭小容器……',
    expand: '看见背后更广袤空间的选项……',
    choose: '笃定写下并迈向那个更广袤的选择……',
  };

  const TETRA_STEP_LABELS = {
    limit: '收集证据的方向 · Buddha',
    expand: '预测模型的方向 · Yeshua',
    choose: '预期结果的方向 · 道',
  };

  const TETRA_STEP_PLACEHOLDERS = {
    limit: '醒来、彻底看清',
    expand: '变得宽广、开阔、不再受挤压',
    choose: '把内外通路一点点打通，让气顺畅流通',
  };

  const tasksSectionSub = document.getElementById('tasks-section-sub');
  const taskSingleBox = document.getElementById('task-single-box');
  const taskInputSingle = document.getElementById('task-input-single');
  const taskPromptRegular = document.getElementById('task-prompt-regular');
  const taskPromptTetra = document.getElementById('task-prompt-tetra');

  function getTaskStepConfig(faceId) {
    if (faceId === 'tetra') {
      return {
        isSingleMode: true,
        isTetraPrompt: true,
        isCheckStep3: false,
        labels: TETRA_STEP_LABELS,
        placeholders: TETRA_STEP_PLACEHOLDERS,
        singlePlaceholder: '写下此刻的想法……',
        sub: '',
      };
    }
    return {
      isSingleMode: true,
      isTetraPrompt: false,
      isCheckStep3: true,
      labels: TASK_STEP_LABELS,
      placeholders: TASK_STEP_PLACEHOLDERS,
      singlePlaceholder: '写下下一个要进入的空间……',
      sub: '',
    };
  }

  function formatStructuredTaskText(fields, faceId = currentFaceId) {
    if (!fields || typeof fields !== 'object') return '';
    const { labels, isCheckStep3 } = getTaskStepConfig(faceId);
    const parts = [];
    if (fields.limit && fields.limit.trim()) parts.push(`${labels.limit}\n${fields.limit.trim()}`);
    if (fields.expand && fields.expand.trim()) parts.push(`${labels.expand}\n${fields.expand.trim()}`);
    if (isCheckStep3) {
      if (fields.chooseChecked) {
        parts.push(`☑ ${labels.choose}`);
      } else if (fields.choose && fields.choose.trim()) {
        parts.push(`${labels.choose}\n${fields.choose.trim()}`);
      }
    } else if (fields.choose && fields.choose.trim()) {
      parts.push(`${labels.choose}\n${fields.choose.trim()}`);
    }
    return parts.join('\n\n');
  }

  function buildTaskBodyHTML(item, faceId = currentFaceId) {
    const f = item && item.fields;
    if (f && (f.limit || f.expand || f.choose || f.chooseChecked !== undefined)) {
      const { labels, isCheckStep3 } = getTaskStepConfig(faceId);
      const blocks = [];
      if (f.limit && f.limit.trim()) {
        blocks.push(`
          <div class="published-step-block">
            <div class="published-step-title">${labels.limit}</div>
            <div class="published-step-text">${escapeHTML(f.limit.trim())}</div>
          </div>
        `);
      }
      if (f.expand && f.expand.trim()) {
        blocks.push(`
          <div class="published-step-block">
            <div class="published-step-title">${labels.expand}</div>
            <div class="published-step-text">${escapeHTML(f.expand.trim())}</div>
          </div>
        `);
      }
      if (isCheckStep3) {
        const isChecked = !!f.chooseChecked || !!(f.choose && f.choose.trim());
        blocks.push(`
          <div class="published-step-block is-choice">
            <button type="button" class="published-choice-toggle ${isChecked ? 'is-checked' : ''}" aria-pressed="${isChecked ? 'true' : 'false'}">
              <span class="published-choice-check" aria-hidden="true">${isChecked ? '✓' : ''}</span>
              <span>${labels.choose}</span>
            </button>
            ${f.choose && f.choose.trim() ? `<div class="published-step-text" style="margin-top:4px">${escapeHTML(f.choose.trim())}</div>` : ''}
          </div>
        `);
      } else if (f.choose && f.choose.trim()) {
        blocks.push(`
          <div class="published-step-block is-choice">
            <div class="published-step-title">${labels.choose}</div>
            <div class="published-step-text">${escapeHTML(f.choose.trim())}</div>
          </div>
        `);
      }
      return `<div class="published-structured">${blocks.join('')}</div>`;
    }
    return escapeHTML(String((item && item.text) || ''));
  }

  function renderPublishedTasks() {
    const face = FACES[currentFaceId];
    const list = tasksByFace[currentFaceId] || [];
    const stepCfg = getTaskStepConfig(currentFaceId);
    tasksSectionTitle.textContent =
      currentFaceId === 'tetra' ? '四面体 · 元规划' : `${face.name} · 下一个要进入的空间`;
    if (tasksSectionSub) tasksSectionSub.textContent = '';
    if (taskInputSingle) taskInputSingle.placeholder = stepCfg.singlePlaceholder;
    publishedCount.textContent = `${list.length} 条`;

    publishedList.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'published-card';
      empty.innerHTML = `<div class="published-body" style="opacity:0.58">暂时还没有记录。</div>`;
      publishedList.appendChild(empty);
      return;
    }

    const livePrevEndMin = getCompletedEndMinForCurrentCycle(list);

    for (const item of list) {
      const li = document.createElement('li');
      li.className = `published-card ${item.done ? 'done' : ''}`;
      li.innerHTML = `
        <div class="published-card-top">
          <span class="published-level-pill">Level ${escapeHTML(String(item.level))}</span>
          <span class="published-time">${escapeHTML(getItemDisplayDate(item))}</span>
        </div>
        <div class="published-body">${buildTaskBodyHTML(item)}</div>
        <div class="published-foot">
          <button type="button" class="card-action-btn delete-btn">删除</button>
          <button type="button" class="card-action-btn edit-btn">编辑</button>
          <button type="button" class="card-action-btn toggle-done">${item.done ? '已完成' : '标记完成'}</button>
        </div>
        ${buildTaskTimelineHTML(item, livePrevEndMin)}
      `;
      const choiceToggleBtn = li.querySelector('.published-choice-toggle');
      if (choiceToggleBtn) {
        choiceToggleBtn.addEventListener('click', () => {
          item.fields = item.fields || { limit: '', expand: '', choose: '' };
          const curChecked = !!item.fields.chooseChecked || !!(item.fields.choose && item.fields.choose.trim());
          item.fields.chooseChecked = !curChecked;
          if (!item.fields.chooseChecked) item.fields.choose = '';
          item.text = formatStructuredTaskText(item.fields, currentFaceId);
          item.updatedAt = Date.now();
          saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
          recordLocalBackupSnapshot();
          renderPublishedTasks();
          scheduleCloudSync(true);
        });
      }
      li.querySelector('.edit-btn').addEventListener('click', () => {
        const bodyEl = li.querySelector('.published-body');
        const footEl = li.querySelector('.published-foot');
        if (!bodyEl || li.querySelector('.inline-edit-box')) return;
        let editLevel = String(item.level || '3');
        const hasStructured = !!(item.fields && (item.fields.limit || item.fields.expand || item.fields.choose || item.fields.chooseChecked !== undefined));
        const box = document.createElement('div');
        box.className = 'inline-edit-box';
        box.innerHTML = `
          <div class="inline-edit-levels">
            ${['3', '4', '5', '7', '8'].map((lv) => `<button type="button" class="inline-level-chip ${lv === editLevel ? 'active' : ''}" data-lv="${lv}">${lv}</button>`).join('')}
          </div>
          ${hasStructured ? `
            <div class="task-step-field">
              <label class="task-step-label">${stepCfg.labels.limit}</label>
              <textarea data-field="limit" rows="2" autocomplete="on" autocorrect="on" spellcheck="true" placeholder="${stepCfg.placeholders.limit}"></textarea>
            </div>
            <div class="task-step-field">
              <label class="task-step-label">${stepCfg.labels.expand}</label>
              <textarea data-field="expand" rows="2" autocomplete="on" autocorrect="on" spellcheck="true" placeholder="${stepCfg.placeholders.expand}"></textarea>
            </div>
            ${stepCfg.isCheckStep3 ? `
              <div class="task-step-field is-choice">
                <label class="task-choose-check-row">
                  <input type="checkbox" data-field="chooseChecked" />
                  <span class="task-choose-check-box" aria-hidden="true"></span>
                  <span class="task-choose-check-text">${stepCfg.labels.choose}</span>
                </label>
              </div>
            ` : `
              <div class="task-step-field is-choice">
                <label class="task-step-label">${stepCfg.labels.choose}</label>
                <textarea data-field="choose" rows="2" autocomplete="on" autocorrect="on" spellcheck="true" placeholder="${stepCfg.placeholders.choose}"></textarea>
              </div>
            `}
          ` : `
            <textarea rows="3" autocomplete="on" autocorrect="on" spellcheck="true"></textarea>
          `}
          <div class="inline-edit-actions">
            <button type="button" class="card-action-btn cancel-edit-btn">取消</button>
            <button type="button" class="card-action-btn save-edit-btn">保存修改</button>
          </div>
        `;
        const firstTa = box.querySelector('textarea');
        if (hasStructured) {
          box.querySelector('textarea[data-field="limit"]').value = item.fields.limit || '';
          box.querySelector('textarea[data-field="expand"]').value = item.fields.expand || '';
          if (stepCfg.isCheckStep3) {
            const cb = box.querySelector('input[data-field="chooseChecked"]');
            if (cb) cb.checked = !!item.fields.chooseChecked || !!(item.fields.choose && item.fields.choose.trim());
          } else {
            box.querySelector('textarea[data-field="choose"]').value = item.fields.choose || '';
          }
        } else {
          firstTa.value = item.text || '';
        }
        box.querySelectorAll('.inline-level-chip').forEach((chip) => {
          chip.addEventListener('click', () => {
            editLevel = chip.dataset.lv;
            box.querySelectorAll('.inline-level-chip').forEach((c) => c.classList.toggle('active', c === chip));
          });
        });
        box.querySelector('.cancel-edit-btn').addEventListener('click', () => renderPublishedTasks());
        box.querySelector('.save-edit-btn').addEventListener('click', () => {
          if (hasStructured) {
            const fields = stepCfg.isCheckStep3
              ? {
                  limit: box.querySelector('textarea[data-field="limit"]').value.trim(),
                  expand: box.querySelector('textarea[data-field="expand"]').value.trim(),
                  choose: '',
                  chooseChecked: !!(box.querySelector('input[data-field="chooseChecked"]') && box.querySelector('input[data-field="chooseChecked"]').checked),
                }
              : {
                  limit: box.querySelector('textarea[data-field="limit"]').value.trim(),
                  expand: box.querySelector('textarea[data-field="expand"]').value.trim(),
                  choose: box.querySelector('textarea[data-field="choose"]').value.trim(),
                };
            const combined = formatStructuredTaskText(fields, currentFaceId);
            if (!combined) return;
            item.fields = fields;
            item.text = combined;
          } else {
            const updated = firstTa.value.trim();
            if (!updated) return;
            item.text = updated;
          }
          item.level = editLevel;
          item.updatedAt = Date.now();
          saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
          recordLocalBackupSnapshot();
          renderPublishedTasks();
          scheduleCloudSync(true);
          showToast('已更新该条记录并自动同步');
        });
        bodyEl.replaceWith(box);
        if (footEl) footEl.classList.add('hidden');
        firstTa.focus();
        firstTa.setSelectionRange(firstTa.value.length, firstTa.value.length);
        bringEditableToTop(firstTa);
      });
      li.querySelector('.toggle-done').addEventListener('click', () => {
        const snapshot = {
          faceId: currentFaceId,
          taskId: item.id,
          prevDone: !!item.done,
          prevSegment: item.segment ? { ...item.segment } : null,
          prevCycleKey: item.cycleKey || null,
          prevCompletedAt: item.completedAt || null,
        };
        if (!item.done) {
          ensureCycleFresh();
          const cycleKey = getCycleDayKey();
          const prevCompleted = list.filter((t) => t !== item && t.done && normalizeCycleDay(t.cycleKey) === cycleKey && t.segment);
          const prevEndMin = prevCompleted.reduce((max, t) => Math.max(max, Number(t.segment.endMin) || 0), 0);
          const nowAccumMin = getEffectiveMinutes(currentFaceId);
          item.done = true;
          item.cycleKey = cycleKey;
          item.completedAt = Date.now();
          item.segment = {
            startMin: prevEndMin,
            endMin: Math.max(nowAccumMin, prevEndMin + 0.05),
          };
        } else {
          item.done = false;
          item.segment = null;
          item.completedAt = null;
        }
        item.updatedAt = Date.now();
        saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
        recordLocalBackupSnapshot();
        renderPublishedTasks();
        scheduleCloudSync(true);
        showTaskUndoPill(snapshot, item.done ? '已标记完成 · 撤回' : '已取消完成 · 撤回');
      });
      li.querySelector('.delete-btn').addEventListener('click', () => {
        moveEntriesToTrash([{ faceId: currentFaceId, category: 'tasks', item }]);
        showToast('已移入垃圾站（保留 7 天，随时可恢复）');
      });
      publishedList.appendChild(li);
    }
  }

  // Floating 3s Undo Pill for accidental 「标记完成 / 已完成」 toggles
  let pendingTaskUndo = null;
  let taskUndoTimer = null;

  function showTaskUndoPill(snapshot, labelText) {
    if (!btnTaskUndo) return;
    pendingTaskUndo = snapshot;
    if (taskUndoLabel) taskUndoLabel.textContent = labelText || '撤回刚才的状态修改';
    btnTaskUndo.classList.remove('hidden');
    requestAnimationFrame(() => btnTaskUndo.classList.add('show'));
    clearTimeout(taskUndoTimer);
    taskUndoTimer = setTimeout(hideTaskUndoPill, 3000);
  }

  function hideTaskUndoPill() {
    if (!btnTaskUndo) return;
    clearTimeout(taskUndoTimer);
    pendingTaskUndo = null;
    btnTaskUndo.classList.remove('show');
    setTimeout(() => {
      if (!btnTaskUndo.classList.contains('show')) {
        btnTaskUndo.classList.add('hidden');
      }
    }, 220);
  }

  if (btnTaskUndo) {
    btnTaskUndo.addEventListener('click', () => {
      if (!pendingTaskUndo) {
        hideTaskUndoPill();
        return;
      }
      const { faceId, taskId, prevDone, prevSegment, prevCycleKey, prevCompletedAt } = pendingTaskUndo;
      const list = tasksByFace[faceId] || [];
      const target = list.find((t) => t.id === taskId);
      if (target) {
        target.done = prevDone;
        target.segment = prevSegment;
        target.cycleKey = prevCycleKey;
        target.completedAt = prevCompletedAt;
        target.updatedAt = Date.now();
        saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
        recordLocalBackupSnapshot();
        renderPublishedTasks();
        scheduleCloudSync(true);
        if (navigator.vibrate) navigator.vibrate(8);
        showToast('已撤回任务状态与时间轴');
      }
      hideTaskUndoPill();
    });
  }

  taskComposeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const stepCfg = getTaskStepConfig(currentFaceId);
    let fields = null;
    let text = '';
    if (stepCfg.isSingleMode) {
      text = taskInputSingle ? taskInputSingle.value.trim() : '';
      if (!text) {
        showToast('请先写下下一个要进入的空间');
        if (taskInputSingle) taskInputSingle.focus();
        return;
      }
    } else {
      fields = {
        limit: taskInputLimit ? taskInputLimit.value.trim() : '',
        expand: taskInputExpand ? taskInputExpand.value.trim() : '',
        choose: taskInputChoose ? taskInputChoose.value.trim() : '',
      };
      text = formatStructuredTaskText(fields, currentFaceId);
      if (!text) {
        showToast('请至少填写其中一项内容');
        if (taskInputLimit) taskInputLimit.focus();
        return;
      }
    }
    const nowMs = Date.now();
    const now = new Date(nowMs);
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const dateStr = formatFullDateTime(nowMs);
    tasksByFace[currentFaceId] = tasksByFace[currentFaceId] || [];
    const entry = {
      id: nowMs,
      updatedAt: nowMs,
      level: selectedLevel,
      text,
      dateStr,
      time: timeStr,
      done: false,
    };
    if (fields) entry.fields = fields;
    tasksByFace[currentFaceId].unshift(entry);
    saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
    recordLocalBackupSnapshot();
    if (taskInputSingle) taskInputSingle.value = '';
    if (taskInputLimit) taskInputLimit.value = '';
    if (taskInputExpand) taskInputExpand.value = '';
    if (taskInputChoose) taskInputChoose.value = '';
    renderPublishedTasks();
    scheduleCloudSync(true);
    showToast(`已发布层次 ${selectedLevel} · 自动同步云端`);
  });

  document.getElementById('btn-scroll-down').addEventListener('click', () => {
    faceTasksSection.scrollIntoView({ behavior: 'smooth' });
  });

  const btnScrollTrinity = document.getElementById('btn-scroll-trinity');
  if (btnScrollTrinity && faceTrinitySection) {
    btnScrollTrinity.addEventListener('click', () => {
      faceTrinitySection.scrollIntoView({ behavior: 'smooth' });
    });
  }

  const btnToTrinity = document.getElementById('btn-to-trinity');
  if (btnToTrinity && faceTrinitySection) {
    btnToTrinity.addEventListener('click', () => {
      if (currentFaceId === 'tetra') return;
      faceTrinitySection.scrollIntoView({ behavior: 'smooth' });
    });
  }

  const btnTrinityToHome = document.getElementById('btn-trinity-to-home');
  if (btnTrinityToHome) {
    btnTrinityToHome.addEventListener('click', () => {
      faceScrollView.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  function renderTrinitySection() {
    if (!faceTrinitySection || currentFaceId === 'tetra') return;
    const face = FACES[currentFaceId];
    const rCount = (insightsByFace[currentFaceId] || []).length;
    const sCount = (standNotesByFace[currentFaceId] || []).length;
    const bCount = (boundaryNotesByFace[currentFaceId] || []).length;

    if (trinityTitle) trinityTitle.textContent = `${face.stand} · ${face.boundary} · ${face.result}`;
    if (trinityCharResult) trinityCharResult.textContent = face.result;
    if (trinityCharStand) trinityCharStand.textContent = face.stand;
    if (trinityCharBoundary) trinityCharBoundary.textContent = face.boundary;
    if (trinityCountStand) trinityCountStand.textContent = `${face.stand} · ${sCount} 条`;
    if (trinityCountBoundary) trinityCountBoundary.textContent = `${face.boundary} · ${bCount} 条`;
    if (trinityCountResult) trinityCountResult.textContent = `${face.result} · ${rCount} 条`;
  }

  ['trinity-node-result', 'trinity-node-stand', 'trinity-node-boundary'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('click', () => {
      if (currentFaceId === 'tetra') return;
      openDawnResultView(el.dataset.mode || 'result');
    });
  });

  document.querySelectorAll('.trinity-hare-hit').forEach((hareEl) => {
    hareEl.addEventListener('click', () => {
      if (currentFaceId === 'tetra') return;
      openDawnResultView(hareEl.dataset.mode || 'result');
    });
  });

  const trinityQiCanvas = document.getElementById('trinity-qi-canvas');
  const trinityQiCtx = trinityQiCanvas ? trinityQiCanvas.getContext('2d') : null;
  let trinityQiDpr = 0;

  // Real-time 3D spiraling white-jade qi ribbons: 2 broad, sheer, center-axis-to-edge fading swathes
  // Center axis pixel-matched to the exact brightest rim RGB of the two wing halos: rgb(254, 252, 240) (#fefcf0)
  const QI_HELIX_STRANDS = [
    { phase: 0.0,     r0: 8, r1: 48, turns: 1.32, speed: 1.04, w0: 14, w1: 38, peakAlpha: 0.82, yStart: 15 },
    { phase: Math.PI, r0: 8, r1: 48, turns: 1.32, speed: 1.04, w0: 14, w1: 38, peakAlpha: 0.82, yStart: 15 },
  ];

  function smoothstep01(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function renderTrinityQiHelix(nowSec) {
    if (!trinityQiCanvas || !trinityQiCtx || !isPage3Visible()) return;

    const W = 260;
    const H = 340;
    const targetDpr = Math.min(window.devicePixelRatio || 1, 2);
    if (trinityQiDpr !== targetDpr || trinityQiCanvas.width !== W * targetDpr) {
      trinityQiDpr = targetDpr;
      trinityQiCanvas.width = W * targetDpr;
      trinityQiCanvas.height = H * targetDpr;
    }

    const ctx = trinityQiCtx;
    ctx.setTransform(targetDpr, 0, 0, targetDpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const cx = W * 0.5;
    const steps = 28;

    // Precompute smooth points, normals & half-widths for each ribbon
    const ribbons = QI_HELIX_STRANDS.map((st) => {
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const y = st.yStart + t * (H - st.yStart - 10);
        const radius = st.r0 + (st.r1 - st.r0) * Math.pow(t, 1.32);
        const angle = t * st.turns * Math.PI * 2 - nowSec * st.speed + st.phase;
        const x = cx + Math.sin(angle) * radius;
        const z = Math.cos(angle);
        const hw = 0.5 * (st.w0 + (st.w1 - st.w0) * Math.pow(t, 0.88));
        pts.push({ t, x, y, z, hw, nx: 1, ny: 0 });
      }
      for (let i = 0; i <= steps; i++) {
        const pPrev = pts[Math.max(0, i - 1)];
        const pNext = pts[Math.min(steps, i + 1)];
        const tx = pNext.x - pPrev.x;
        const ty = pNext.y - pPrev.y;
        const len = Math.hypot(tx, ty) || 1;
        pts[i].nx = -ty / len;
        pts[i].ny = tx / len;
      }
      return { st, pts };
    });

    // Back pass first, front pass second — each quad uses a true perpendicular linear gradient
    // fading smoothly from the ribbon's center axis (soft ivory-white) out to transparent on both sides!
    for (let pass = 0; pass < 2; pass++) {
      const isFrontPass = pass === 1;
      for (const { st, pts } of ribbons) {
        for (let i = 1; i <= steps; i++) {
          const p0 = pts[i - 1];
          const p1 = pts[i];
          const midZ = (p0.z + p1.z) * 0.5;
          const isFront = midZ >= 0;
          if (isFront !== isFrontPass) continue;

          const midT = (p0.t + p1.t) * 0.5;
          const depth01 = (midZ + 1) * 0.5;
          const envIn = smoothstep01(0.0, 0.08, midT);
          const envOut = 1.0 - smoothstep01(0.48, 1.0, midT);
          // Delicate, understated luminance matching the soft wing halos (never starkly white)
          const centerAlpha = st.peakAlpha * envIn * envOut * (0.34 + 0.66 * depth01);
          if (centerAlpha < 0.008) continue;

          const mx = (p0.x + p1.x) * 0.5;
          const my = (p0.y + p1.y) * 0.5;
          const mnx = (p0.nx + p1.nx) * 0.5;
          const mny = (p0.ny + p1.ny) * 0.5;
          const mLen = Math.hypot(mnx, mny) || 1;
          const ux = mnx / mLen;
          const uy = mny / mLen;
          const mhw = (p0.hw + p1.hw) * 0.5;

          const grad = ctx.createLinearGradient(
            mx - ux * mhw,
            my - uy * mhw,
            mx + ux * mhw,
            my + uy * mhw
          );
          grad.addColorStop(0.0, 'rgba(254, 252, 240, 0)');
          grad.addColorStop(0.24, `rgba(254, 252, 240, ${(centerAlpha * 0.28).toFixed(3)})`);
          grad.addColorStop(0.5, `rgba(254, 252, 240, ${centerAlpha.toFixed(3)})`);
          grad.addColorStop(0.76, `rgba(254, 252, 240, ${(centerAlpha * 0.28).toFixed(3)})`);
          grad.addColorStop(1.0, 'rgba(254, 252, 240, 0)');

          // Extend 0.6px along tangent to eliminate hairline seams between adjacent quads without cap buildup
          const tx = p1.x - p0.x;
          const ty = p1.y - p0.y;
          const tLen = Math.hypot(tx, ty) || 1;
          const ex = (tx / tLen) * 0.6;
          const ey = (ty / tLen) * 0.6;

          ctx.beginPath();
          ctx.moveTo(p0.x - p0.nx * p0.hw - ex, p0.y - p0.ny * p0.hw - ey);
          ctx.lineTo(p0.x + p0.nx * p0.hw - ex, p0.y + p0.ny * p0.hw - ey);
          ctx.lineTo(p1.x + p1.nx * p1.hw + ex, p1.y + p1.ny * p1.hw + ey);
          ctx.lineTo(p1.x - p1.nx * p1.hw + ex, p1.y - p1.ny * p1.hw + ey);
          ctx.closePath();
          ctx.fillStyle = grad;
          ctx.fill();
        }
      }
    }
  }

  // ================= VIEW SWITCHING & UNFOLD TRANSITION =================
  const enterTransition = {
    active: false,
    faceId: null,
    startMs: 0,
    durationMs: 1120,
    startQuat: null,
    switchedToFace: false,
  };

  // Click empty space around floating tetrahedron -> whitish light point + blur-to-clear into 「四面体」 sub-view
  const tetraSpaceTransition = {
    active: false,
    x: 0,
    y: 0,
    startMs: 0,
    durationMs: 920,
    switched: false,
  };

  // Arrow-rush zoom to the farthest horizon dawn glow -> reveals 智/勇/仁/圣 from blur
  const dawnRushTransition = {
    active: false,
    startMs: 0,
    durationMs: 880,
    opened: false,
  };

  let tetraZoom = 1.0;
  let tetraZoomTarget = 1.0;

  function easeInCubic(t) {
    return t * t * t;
  }

  function easeOutCubic(t) {
    return 1 - Math.pow(1 - t, 3);
  }

  function clearUnfoldOverlayStyles() {
    farCharWrap.style.opacity = '';
    farCharWrap.style.transform = '';
    standingWrap.style.opacity = '';
    standingWrap.style.transform = '';
    faceFooter.style.opacity = '';
    menuView.style.filter = '';
    faceScrollView.style.filter = '';
  }

  // ================= SANCTUARY MODAL (智勇仁圣 / 真美善酣 / 观信化恒) =================
  let sanctuaryMode = 'result'; // 'result' | 'boundary' | 'stand'

  function getSanctuaryConfig(mode, face) {
    const mins = getEffectiveMinutes(currentFaceId);
    if (mode === 'boundary') {
      const w = face.boundary;
      return {
        char: w,
        meta: `${face.name} · 边界与预测模型`,
        label: `最「${w}」的是什么样的？`,
        placeholder: `写下你心中「最${w}」的模样、标准与边界……`,
        historyTitle: `关于「最${w}」的记录`,
        emptyText: `尚未写下关于「最${w}」的思考，试着描绘它最本真的模样。`,
        toast: `已记录关于「最${w}」的思考`,
        storeObj: boundaryNotesByFace,
        storageKey: STORAGE_KEYS.BOUNDARY_NOTES,
        showDur: false,
      };
    }
    if (mode === 'stand') {
      const w = face.stand;
      return {
        char: w,
        meta: `${face.name} · 站位与心法`,
        label: `怎么样叫做「${w}」？`,
        placeholder: `写下你关于「${w}」的想法、路径与体悟……`,
        historyTitle: `关于「${w}」的记录`,
        emptyText: `尚未写下关于「${w}」的思考，写下你如何站在这里。`,
        toast: `已记录关于「${w}」的想法`,
        storeObj: standNotesByFace,
        storageKey: STORAGE_KEYS.STAND_NOTES,
        showDur: false,
      };
    }
    const w = face.result || '明';
    const rw = face.resultWord || w;
    return {
      char: w,
      meta: `${face.name} · 当前周期已累积 ${formatCompactDuration(mins)}`,
      label: `通过这几个小时的「${face.shortTitle}」训练，你得到了怎样的「${rw}」？`,
      placeholder: `写下此刻你拿到的「${rw}」，对这场训练有一个交代……`,
      historyTitle: '历次所得交代',
      emptyText: `尚未记录本次「${rw}」的所得交代，写下你抵达边界后看见的答案。`,
      toast: `已铭记本次所得之「${rw}」`,
      storeObj: insightsByFace,
      storageKey: STORAGE_KEYS.INSIGHTS,
      showDur: true,
    };
  }

  function renderDawnInsights() {
    const face = FACES[currentFaceId];
    const cfg = getSanctuaryConfig(sanctuaryMode, face);
    const list = cfg.storeObj[currentFaceId] || [];

    dawnResultChar.textContent = cfg.char;
    dawnResultMeta.textContent = cfg.meta;
    dawnFormLabel.textContent = cfg.label;
    dawnInsightInput.placeholder = cfg.placeholder;
    if (dawnHistoryTitle) dawnHistoryTitle.textContent = cfg.historyTitle;
    dawnHistoryCount.textContent = `${list.length} 条`;

    dawnHistoryList.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'dawn-history-card';
      empty.innerHTML = `<div class="dawn-history-body" style="opacity:0.55">${escapeHTML(cfg.emptyText)}</div>`;
      dawnHistoryList.appendChild(empty);
      return;
    }

    for (const item of list) {
      const li = document.createElement('li');
      li.className = 'dawn-history-card';
      li.innerHTML = `
        <div class="dawn-history-top">
          <span>${escapeHTML(getItemDisplayDate(item))}</span>
          ${cfg.showDur ? `<span class="dawn-history-dur">训练 ${escapeHTML(item.duration || '0m')}</span>` : ''}
        </div>
        <div class="dawn-history-body">${escapeHTML(item.text)}</div>
        <div class="dawn-history-foot">
          <button type="button" class="card-action-btn delete-btn">删除</button>
          <button type="button" class="card-action-btn edit-btn">编辑</button>
        </div>
      `;
      li.querySelector('.edit-btn').addEventListener('click', () => {
        const bodyEl = li.querySelector('.dawn-history-body');
        const footEl = li.querySelector('.dawn-history-foot');
        if (!bodyEl || li.querySelector('.inline-edit-box')) return;
        const box = document.createElement('div');
        box.className = 'inline-edit-box';
        box.innerHTML = `
          <textarea rows="4" autocomplete="on" autocorrect="on" spellcheck="true"></textarea>
          <div class="inline-edit-actions">
            <button type="button" class="card-action-btn cancel-edit-btn">取消</button>
            <button type="button" class="card-action-btn save-edit-btn">保存修改</button>
          </div>
        `;
        const ta = box.querySelector('textarea');
        ta.value = item.text;
        box.querySelector('.cancel-edit-btn').addEventListener('click', () => renderDawnInsights());
        box.querySelector('.save-edit-btn').addEventListener('click', () => {
          const updated = ta.value.trim();
          if (!updated) return;
          item.text = updated;
          item.updatedAt = Date.now();
          saveJSON(cfg.storageKey, cfg.storeObj);
          recordLocalBackupSnapshot();
          renderDawnInsights();
          scheduleCloudSync(true);
          showToast('已更新该条记录并自动同步');
        });
        bodyEl.replaceWith(box);
        if (footEl) footEl.classList.add('hidden');
        ta.focus();
        ta.setSelectionRange(ta.value.length, ta.value.length);
        bringEditableToTop(ta);
      });
      li.querySelector('.delete-btn').addEventListener('click', () => {
        const cat = sanctuaryMode === 'stand' ? 'stand' : sanctuaryMode === 'boundary' ? 'boundary' : 'insights';
        moveEntriesToTrash([{ faceId: currentFaceId, category: cat, item }]);
        showToast('已移入垃圾站（保留 7 天，随时可恢复）');
      });
      dawnHistoryList.appendChild(li);
    }
  }

  function openDawnResultView(mode = 'result') {
    sanctuaryMode = mode;
    dawnInsightInput.value = '';
    renderDawnInsights();
    dawnResultView.classList.remove('hidden', 'is-open', 'is-revealed');
    dawnResultView.setAttribute('aria-hidden', 'false');
    requestAnimationFrame(() => {
      dawnResultView.classList.add('is-open');
      setTimeout(() => {
        dawnResultView.classList.add('is-revealed');
      }, 120);
    });
  }

  function closeDawnResultView() {
    dawnRushTransition.active = false;
    dawnResultView.classList.remove('is-revealed', 'is-open');
    dawnResultView.setAttribute('aria-hidden', 'true');
    clearUnfoldOverlayStyles();
    setTimeout(() => {
      if (!dawnResultView.classList.contains('is-open')) {
        dawnResultView.classList.add('hidden');
        wakeRenderLoop(true);
      }
    }, 360);
    wakeRenderLoop(true);
  }

  btnHorizonDawn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentFaceId === 'tetra' || dawnRushTransition.active || enterTransition.active) return;
    dawnRushTransition.active = true;
    dawnRushTransition.startMs = performance.now();
    dawnRushTransition.opened = false;
    wakeRenderLoop(true);
  });

  farChar.addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentFaceId === 'tetra' || dawnRushTransition.active || enterTransition.active) return;
    openDawnResultView('boundary');
  });

  standingChar.addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentFaceId === 'tetra' || dawnRushTransition.active || enterTransition.active) return;
    openDawnResultView('stand');
  });

  btnCloseDawn.addEventListener('click', closeDawnResultView);

  dawnInsightForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = dawnInsightInput.value.trim();
    if (!text) return;
    const face = FACES[currentFaceId];
    const cfg = getSanctuaryConfig(sanctuaryMode, face);
    const nowMs = Date.now();
    const dateStr = formatFullDateTime(nowMs);
    const duration = formatCompactDuration(getEffectiveMinutes(currentFaceId));
    cfg.storeObj[currentFaceId] = cfg.storeObj[currentFaceId] || [];
    cfg.storeObj[currentFaceId].unshift({
      id: nowMs,
      updatedAt: nowMs,
      text,
      dateStr,
      duration,
    });
    saveJSON(cfg.storageKey, cfg.storeObj);
    recordLocalBackupSnapshot();
    dawnInsightInput.value = '';
    renderDawnInsights();
    renderTrinitySection();
    scheduleCloudSync(true);
    showToast(`${cfg.toast}（已自动同步）`);
  });

  function beginTetraSpaceTransition(x, y) {
    if (enterTransition.active || tetraSpaceTransition.active) return;
    tetraSpaceTransition.active = true;
    tetraSpaceTransition.x = x;
    tetraSpaceTransition.y = y;
    tetraSpaceTransition.startMs = performance.now();
    tetraSpaceTransition.switched = false;
    menuView.classList.add('is-diving');
    wakeRenderLoop(true);
  }

  function beginUnfoldToFace(faceId) {
    if (faceId === 'tetra') {
      enterFace('tetra', { resetCam: true, announce: true });
      return;
    }
    if (enterTransition.active) return;
    enterTransition.active = true;
    enterTransition.faceId = faceId;
    enterTransition.startMs = performance.now();
    enterTransition.startQuat = { ...tetraQuat };
    enterTransition.switchedToFace = false;
    manualTargetFace = null;
    tetraSpinVel = { x: 0, y: 0 };
    menuView.classList.add('is-diving');
    wakeRenderLoop(true);
  }

  function enterFace(faceId, { resetCam = true, announce = false, fromSync = false } = {}) {
    currentFaceId = faceId;
    currentView = 'face';
    document.documentElement.dataset.face = faceId;
    document.documentElement.dataset.view = 'face';
    document.body.dataset.face = faceId;
    document.body.dataset.view = 'face';

    const face = FACES[faceId];
    farChar.textContent = face.boundary;
    standingChar.textContent = face.stand;
    if (!dawnResultView.classList.contains('hidden')) {
      closeDawnResultView();
    }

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
      tetraZoom = 1.0;
      tetraZoomTarget = 1.0;
    }

    faceScrollView.scrollTop = 0;
    faceScrollView.classList.add('active');
    menuView.classList.remove('active');
    menuView.classList.remove('is-diving');
    updateScrollZones();
    renderOverview();
    renderPublishedTasks();
    renderTrinitySection();
    syncPauseUI();
    updateBars();
    wakeRenderLoop(true);

    if (!fromSync) {
      scheduleCloudSync(true);
    }

    if (announce) {
      showToast(faceId === 'tetra' ? '已进入「四面体」规划空间' : `已展开「${face.boundary}」之面 · ${face.name}`);
    }
  }

  function enterMenu() {
    enterTransition.active = false;
    tetraSpaceTransition.active = false;
    clearUnfoldOverlayStyles();

    // Never auto-pause when returning to the Main Menu — only explicit user pause freezes the clock
    if (currentView === 'face') {
      ensureCycleFresh();
      accumStore.minutes[currentFaceId] = getEffectiveMinutes(currentFaceId);
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
    }

    currentView = 'menu';
    document.documentElement.dataset.view = 'menu';
    document.body.dataset.view = 'menu';
    snappedFaceId = currentFaceId === 'tetra' ? 'zhen' : currentFaceId;
    tetraQuat = { ...TARGET_QUATS[snappedFaceId] };
    tetraSpinVel = { x: 0, y: 0 };
    manualTargetFace = null;

    faceScrollView.classList.remove('active');
    menuView.classList.remove('is-diving');
    menuView.classList.add('active');
    updateScrollZones();
    renderMenuDots();
    updateBars();
    wakeRenderLoop(true);
  }

  function getGapSlotMeta(slotKey) {
    const ordered = getOrderedScheduleFaces();
    const idx = Math.max(0, Math.min(3, Number(String(slotKey || 'gap_0').replace('gap_', '')) || 0));
    const nextFace = FACES[ordered[idx]] || FACES.zhen;
    const gapGuidingSub = '在步骤之间，你要把这种弥散的力量转化成通向解脱的创造性的方向。创造性的方向有三个——';
    if (idx === 0) {
      return {
        slotKey: 'gap_0',
        title: `间隙 · 启程 → ${nextFace.boundary}`,
        shortLabel: `启程 → ${nextFace.boundary}`,
        sub: gapGuidingSub,
      };
    }
    const prevFace = FACES[ordered[idx - 1]] || FACES.zhen;
    return {
      slotKey: `gap_${idx}`,
      title: `间隙 · ${prevFace.boundary} → ${nextFace.boundary}`,
      shortLabel: `${prevFace.boundary} → ${nextFace.boundary}`,
      sub: gapGuidingSub,
    };
  }

  function renderMenuDots() {
    menuFaceDots.innerHTML = '';
    for (const id of getOrderedScheduleFaces()) {
      const face = FACES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `menu-dot-btn ${id === snappedFaceId ? 'active' : ''}`;
      btn.textContent = `最${face.boundary}`;
      btn.title = face.name;
      btn.addEventListener('click', () => {
        snappedFaceId = id;
        manualTargetFace = id;
        tetraSpinVel = { x: 0, y: 0 };
        renderMenuDots();
        updateBars();
        wakeRenderLoop(true);
      });
      menuFaceDots.appendChild(btn);
    }
  }

  // ================= GAP REFLECTION MODAL (间隙 · 创造性的三个方向) =================
  const gapModal = document.getElementById('gap-modal');
  const gapModalTitle = document.getElementById('gap-modal-title');
  const gapModalSub = document.getElementById('gap-modal-sub');
  const gapComposeForm = document.getElementById('gap-compose-form');
  const gapInputSingle = document.getElementById('gap-input-single');
  const gapSlotHint = document.getElementById('gap-slot-hint');
  const gapHistoryCount = document.getElementById('gap-history-count');
  const gapHistoryList = document.getElementById('gap-history-list');

  let activeGapSlot = 'gap_0';

  function formatGapText(fields) {
    const parts = [];
    if (fields.think) parts.push(`【收集证据的方向 · Buddha】${fields.think}`);
    if (fields.decide) parts.push(`【预测模型的方向 · Yeshua】${fields.decide}`);
    if (fields.action) parts.push(`【预期结果的方向 · 道】${fields.action}`);
    return parts.join('\n');
  }

  function hasStructuredGapFields(item) {
    return !!(item && item.fields && typeof item.fields === 'object' && (item.fields.think || item.fields.decide || item.fields.action));
  }

  function extractGapFields(item) {
    if (hasStructuredGapFields(item)) {
      return {
        think: String(item.fields.think || '').trim(),
        decide: String(item.fields.decide || '').trim(),
        action: String(item.fields.action || '').trim(),
      };
    }
    return {
      think: '',
      decide: '',
      action: '',
    };
  }

  function buildGapBodyHTML(item) {
    if (!hasStructuredGapFields(item)) {
      return `<div class="published-text">${escapeHTML(String((item && item.text) || ''))}</div>`;
    }
    const f = extractGapFields(item);
    const blocks = [];
    if (f.think) {
      blocks.push(`
        <div class="task-step-section">
          <div class="task-step-section-label">收集证据的方向 · Buddha</div>
          <div class="task-step-section-text">${escapeHTML(f.think)}</div>
        </div>
      `);
    }
    if (f.decide) {
      blocks.push(`
        <div class="task-step-section">
          <div class="task-step-section-label">预测模型的方向 · Yeshua</div>
          <div class="task-step-section-text">${escapeHTML(f.decide)}</div>
        </div>
      `);
    }
    if (f.action) {
      blocks.push(`
        <div class="task-step-section is-choice">
          <div class="task-step-section-label">预期结果的方向 · 道</div>
          <div class="task-step-section-text">${escapeHTML(f.action)}</div>
        </div>
      `);
    }
    if (!blocks.length) {
      return `<div class="published-text">${escapeHTML(String((item && item.text) || ''))}</div>`;
    }
    return `<div class="task-structured-body">${blocks.join('')}</div>`;
  }

  function openGapModal(slotKey) {
    activeGapSlot = GAP_SLOTS.includes(slotKey) ? slotKey : 'gap_0';
    const meta = getGapSlotMeta(activeGapSlot);
    if (gapModalTitle) gapModalTitle.textContent = meta.title;
    if (gapModalSub) gapModalSub.textContent = meta.sub;
    if (gapSlotHint) gapSlotHint.textContent = `当前位置：${meta.shortLabel}`;
    renderGapHistory();
    if (gapModal) openSheet(gapModal);
  }

  function renderGapHistory() {
    if (!gapHistoryList) return;
    const list = Array.isArray(gapNotesBySlot[activeGapSlot]) ? gapNotesBySlot[activeGapSlot] : [];
    if (gapHistoryCount) gapHistoryCount.textContent = `${list.length} 条`;
    gapHistoryList.innerHTML = '';

    if (list.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'gap-card';
      empty.innerHTML = `<div class="published-text" style="opacity:0.55; text-align:center; padding:8px 0;">这个间隙还没有记录。</div>`;
      gapHistoryList.appendChild(empty);
      return;
    }

    const slotMeta = getGapSlotMeta(activeGapSlot);
    for (const item of list) {
      const li = document.createElement('li');
      li.className = 'gap-card';
      const displayDate = getItemDisplayDate(item);
      const tagLabel = item.gapLabel || slotMeta.shortLabel;
      li.innerHTML = `
        <div class="gap-card-top">
          <span class="gap-card-tag">${escapeHTML(tagLabel)}</span>
          <div class="published-top-right">
            <button type="button" class="card-action-btn gap-edit-btn">编辑</button>
            <button type="button" class="card-action-btn is-danger gap-delete-btn">删除</button>
            <span class="published-time">${escapeHTML(displayDate)}</span>
          </div>
        </div>
        <div class="gap-card-body-wrap">${buildGapBodyHTML(item)}</div>
      `;

      li.querySelector('.gap-edit-btn').addEventListener('click', () => {
        if (li.querySelector('.inline-edit-box')) return;
        const bodyWrap = li.querySelector('.gap-card-body-wrap');
        const isStructured = hasStructuredGapFields(item);
        const editBox = document.createElement('div');
        editBox.className = 'inline-edit-box';
        if (isStructured) {
          const cur = extractGapFields(item);
          editBox.innerHTML = `
            <div class="task-edit-fields">
              <div class="task-step-field">
                <label class="task-step-label">收集证据的方向 · Buddha</label>
                <textarea class="inline-edit-textarea gap-edit-think" rows="2" autocomplete="on" autocorrect="on" spellcheck="true" placeholder="醒来、彻底看清"></textarea>
              </div>
              <div class="task-step-field">
                <label class="task-step-label">预测模型的方向 · Yeshua</label>
                <textarea class="inline-edit-textarea gap-edit-decide" rows="2" autocomplete="on" autocorrect="on" spellcheck="true" placeholder="变得宽广、开阔、不再受挤压"></textarea>
              </div>
              <div class="task-step-field is-choice">
                <label class="task-step-label">预期结果的方向 · 道</label>
                <textarea class="inline-edit-textarea gap-edit-action" rows="2" autocomplete="on" autocorrect="on" spellcheck="true" placeholder="把内外通路一点点打通，让气顺畅流通"></textarea>
              </div>
            </div>
            <div class="inline-edit-actions">
              <button type="button" class="inline-edit-cancel">取消</button>
              <button type="button" class="inline-edit-save">保存修改</button>
            </div>
          `;
          const taThink = editBox.querySelector('.gap-edit-think');
          const taDecide = editBox.querySelector('.gap-edit-decide');
          const taAction = editBox.querySelector('.gap-edit-action');
          taThink.value = cur.think;
          taDecide.value = cur.decide;
          taAction.value = cur.action;
          bodyWrap.style.display = 'none';
          bodyWrap.insertAdjacentElement('afterend', editBox);
          taThink.focus();
          taThink.setSelectionRange(taThink.value.length, taThink.value.length);
          bringEditableToTop(taThink);

          editBox.querySelector('.inline-edit-save').addEventListener('click', () => {
            const nextFields = {
              think: taThink.value.trim(),
              decide: taDecide.value.trim(),
              action: taAction.value.trim(),
            };
            if (!nextFields.think && !nextFields.decide && !nextFields.action) {
              showToast('至少填写 Buddha、Yeshua 或 道 中的一项');
              return;
            }
            item.fields = nextFields;
            item.text = formatGapText(nextFields);
            item.updatedAt = Date.now();
            saveJSON(STORAGE_KEYS.GAP_NOTES, gapNotesBySlot);
            recordLocalBackupSnapshot();
            clearKeyboardEditingClasses();
            renderGapHistory();
            scheduleCloudSync(true);
            showToast('间隙记录已更新并同步');
          });
        } else {
          editBox.innerHTML = `
            <textarea class="inline-edit-textarea gap-edit-single" rows="4" autocomplete="on" autocorrect="on" spellcheck="true"></textarea>
            <div class="inline-edit-actions">
              <button type="button" class="inline-edit-cancel">取消</button>
              <button type="button" class="inline-edit-save">保存修改</button>
            </div>
          `;
          const taSingle = editBox.querySelector('.gap-edit-single');
          taSingle.value = String(item.text || '');
          bodyWrap.style.display = 'none';
          bodyWrap.insertAdjacentElement('afterend', editBox);
          taSingle.focus();
          taSingle.setSelectionRange(taSingle.value.length, taSingle.value.length);
          bringEditableToTop(taSingle);

          editBox.querySelector('.inline-edit-save').addEventListener('click', () => {
            const nextText = taSingle.value.trim();
            if (!nextText) {
              showToast('请填写间隙内容');
              return;
            }
            item.text = nextText;
            delete item.fields;
            item.updatedAt = Date.now();
            saveJSON(STORAGE_KEYS.GAP_NOTES, gapNotesBySlot);
            recordLocalBackupSnapshot();
            clearKeyboardEditingClasses();
            renderGapHistory();
            scheduleCloudSync(true);
            showToast('间隙记录已更新并同步');
          });
        }

        editBox.querySelector('.inline-edit-cancel').addEventListener('click', () => {
          editBox.remove();
          bodyWrap.style.display = '';
          clearKeyboardEditingClasses();
        });
      });

      li.querySelector('.gap-delete-btn').addEventListener('click', () => {
        moveEntriesToTrash([{ faceId: activeGapSlot, category: 'gaps', item }]);
        showToast('已移入垃圾站（保留 7 天，可随时恢复）');
      });

      gapHistoryList.appendChild(li);
    }
  }

  if (gapComposeForm) {
    gapComposeForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = gapInputSingle ? gapInputSingle.value.trim() : '';
      if (!text) {
        showToast('请先写下此刻的间隙记录');
        if (gapInputSingle) gapInputSingle.focus();
        return;
      }
      const nowMs = Date.now();
      const meta = getGapSlotMeta(activeGapSlot);
      if (!Array.isArray(gapNotesBySlot[activeGapSlot])) {
        gapNotesBySlot[activeGapSlot] = [];
      }
      gapNotesBySlot[activeGapSlot].unshift({
        id: nowMs,
        updatedAt: nowMs,
        gapSlot: activeGapSlot,
        gapLabel: meta.shortLabel,
        text,
        dateStr: formatFullDateTime(nowMs),
      });
      saveJSON(STORAGE_KEYS.GAP_NOTES, gapNotesBySlot);
      recordLocalBackupSnapshot();
      if (gapInputSingle) gapInputSingle.value = '';
      renderGapHistory();
      renderMenuDots();
      updateExportMatchSummary();
      scheduleCloudSync(true);
      showToast(`已记录间隙「${meta.shortLabel}」`);
    });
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
    if (appName === '其他') {
      lotusGoalInput.placeholder = '例如：去看病、吃饭、使用其他 App 等……';
      if (/^用.+办完即退并卸载$/.test(lotusGoalInput.value.trim())) {
        lotusGoalInput.value = '';
      }
      lotusGoalInput.focus();
      return;
    }
    if (!lotusGoalInput.value.trim() || /^用.+办完即退并卸载$/.test(lotusGoalInput.value.trim())) {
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

    const mins = clamp(Number(lotusMinsInput.value) || 5, 1, 240);
    lotus.remainingSec = mins * 60;
    lotus.endTimeMs = Date.now() + lotus.remainingSec * 1000;
    lotus.goal = lotusGoalInput.value.trim() || '快速办完琐事，不沉迷';
    const rawSteps = lotusStepsInput.value.split('\n').map((s) => s.trim()).filter(Boolean);
    lotus.steps = (rawSteps.length ? rawSteps : ['1. 直奔目标完成操作', '2. 完成后立刻抽离，回到神庙']).map((text) => ({ text, done: false }));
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
    resetLotusToSetup('任务完成！回归四面体神庙');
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

  // ================= SETTINGS MODAL (Draggable Order + Auto-Persist) =================
  function persistSettingsFromModal() {
    const prevSlots = {};
    for (const id of SCHEDULE_FACES) {
      prevSlots[id] = { ...(settings.slots[id] || {}) };
    }
    const rows = Array.from(settingsRows.querySelectorAll('.settings-row'));
    if (rows.length === SCHEDULE_FACES.length) {
      settings.order = rows.map((r) => r.dataset.face);
    }
    settingsRows.querySelectorAll('input[type="time"]').forEach((inp) => {
      if (inp.value) settings.slots[inp.dataset.face][inp.dataset.bound] = inp.value;
    });
    const parsedHours = Number(targetHoursInput.value);
    if (Number.isFinite(parsedHours) && parsedHours >= 0.5 && parsedHours <= 24) {
      settings.targetHours = parsedHours;
    }
    let scheduleChanged = false;
    for (const id of SCHEDULE_FACES) {
      const prev = prevSlots[id] || {};
      const next = settings.slots[id] || {};
      if (prev.start !== next.start || prev.end !== next.end) {
        scheduleChanged = true;
        accumStore.manualOverride[id] = false;
        if (accumStore.overtimeAllowed) accumStore.overtimeAllowed[id] = false;
        accumStore.minutes[id] = 0;
      }
    }
    markLocalSettingsEdit();
    accumStore.cycleKey = getCycleDayKey();
    accumStore.overrideSchema = 2;
    if (scheduleChanged) {
      markLocalAccumEdit();
    }
    saveJSON(STORAGE_KEYS.ACCUM, accumStore);
    saveJSON(STORAGE_KEYS.SETTINGS, settings);
    checkScheduledStageRollover();
    renderMenuDots();
    updateBars();
    scheduleCloudSync(true);
  }

  function attachRowDrag(row) {
    const startDrag = (e) => {
      e.preventDefault();
      e.stopPropagation();

      const pointerId = e.pointerId;
      let anchorY = e.clientY;
      row.classList.add('is-dragging');
      if (e.currentTarget.setPointerCapture) {
        try { e.currentTarget.setPointerCapture(pointerId); } catch {}
      }

      const onMove = (ev) => {
        if (ev.pointerId !== pointerId) return;
        const dy = ev.clientY - anchorY;
        row.style.transform = `translateY(${dy}px) scale(1.02)`;

        const rowRect = row.getBoundingClientRect();
        const rowMidY = rowRect.top + rowRect.height * 0.5;

        const prev = row.previousElementSibling;
        if (prev && prev.classList.contains('settings-row')) {
          const prevRect = prev.getBoundingClientRect();
          if (rowMidY < prevRect.top + prevRect.height * 0.5) {
            const beforeTop = row.offsetTop;
            settingsRows.insertBefore(row, prev);
            const afterTop = row.offsetTop;
            anchorY += afterTop - beforeTop;
            row.style.transform = `translateY(${ev.clientY - anchorY}px) scale(1.02)`;
            if (navigator.vibrate) navigator.vibrate(8);
            return;
          }
        }

        const next = row.nextElementSibling;
        if (next && next.classList.contains('settings-row')) {
          const nextRect = next.getBoundingClientRect();
          if (rowMidY > nextRect.top + nextRect.height * 0.5) {
            const beforeTop = row.offsetTop;
            settingsRows.insertBefore(next, row);
            const afterTop = row.offsetTop;
            anchorY += afterTop - beforeTop;
            row.style.transform = `translateY(${ev.clientY - anchorY}px) scale(1.02)`;
            if (navigator.vibrate) navigator.vibrate(8);
          }
        }
      };

      const onEnd = (ev) => {
        if (ev.pointerId !== pointerId) return;
        row.classList.remove('is-dragging');
        row.style.transform = '';
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onEnd);
        window.removeEventListener('pointercancel', onEnd);
        persistSettingsFromModal();
      };

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onEnd);
      window.addEventListener('pointercancel', onEnd);
    };

    const handle = row.querySelector('.settings-drag-handle');
    const nameEl = row.querySelector('.settings-row-name');
    handle.addEventListener('pointerdown', startDrag);
    nameEl.addEventListener('pointerdown', startDrag);
  }

  function openSettings() {
    settingsRows.innerHTML = '';
    for (const id of getOrderedScheduleFaces()) {
      const face = FACES[id];
      const slot = settings.slots[id];
      const row = document.createElement('div');
      row.className = 'settings-row';
      row.dataset.face = id;
      row.innerHTML = `
        <span class="settings-drag-handle" title="上下拖动调整顺序" aria-label="拖动排序">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
            <line x1="3" y1="4.5" x2="13" y2="4.5" />
            <line x1="3" y1="8" x2="13" y2="8" />
            <line x1="3" y1="11.5" x2="13" y2="11.5" />
          </svg>
        </span>
        <span class="settings-row-name" title="上下拖动调整顺序">${face.name}</span>
        <input type="time" data-face="${id}" data-bound="start" value="${slot.start}" required />
        <span style="color: rgba(78, 51, 38, 0.45); text-align:center;">–</span>
        <input type="time" data-face="${id}" data-bound="end" value="${slot.end}" required />
      `;
      const startInp = row.querySelector('input[data-bound="start"]');
      const endInp = row.querySelector('input[data-bound="end"]');

      startInp.addEventListener('change', () => {
        if (startInp.value) {
          // Automatically calculate end time based on 单次基准目标（小时）
          const hours = Math.max(0.5, Math.min(24, Number(targetHoursInput.value) || settings.targetHours || 4));
          endInp.value = addHoursToHHMM(startInp.value, hours);
        }
        persistSettingsFromModal();
      });

      endInp.addEventListener('change', persistSettingsFromModal);
      attachRowDrag(row);
      settingsRows.appendChild(row);
    }
    targetHoursInput.value = String(settings.targetHours || 4);
    updateSyncBadge();
    updateTrashBadges();
    openSheet(settingsModal);
  }

  // ================= EDITORIAL PDF REPORT EXPORT & 7-DAY TRASH BIN =================
  const archiveModal = document.getElementById('archive-modal');
  const btnOpenExport = document.getElementById('btn-open-export');
  const btnOpenTrash = document.getElementById('btn-open-trash');
  const trashCountPill = document.getElementById('trash-count-pill');
  const trashTabCount = document.getElementById('trash-tab-count');
  const tabBtnExport = document.getElementById('tab-btn-export');
  const tabBtnTrash = document.getElementById('tab-btn-trash');
  const archiveTabExport = document.getElementById('archive-tab-export');
  const archiveTabTrash = document.getElementById('archive-tab-trash');

  const exportFaceChecks = document.getElementById('export-face-checks');
  const exportCatChecks = document.getElementById('export-cat-checks');
  const btnToggleAllFaces = document.getElementById('btn-toggle-all-faces');
  const exportRangePresets = document.getElementById('export-range-presets');
  const exportDateStart = document.getElementById('export-date-start');
  const exportDateEnd = document.getElementById('export-date-end');
  const exportTrashAfter = document.getElementById('export-trash-after');
  const exportMatchSummary = document.getElementById('export-match-summary');
  const btnGenerateReport = document.getElementById('btn-generate-report');

  const trashListEl = document.getElementById('trash-list');
  const btnTrashRestoreAll = document.getElementById('btn-trash-restore-all');
  const btnTrashEmptyAll = document.getElementById('btn-trash-empty-all');

  const reportPreviewOverlay = document.getElementById('report-preview-overlay');
  const reportPreviewDoc = document.getElementById('report-preview-doc');
  const printReportRoot = document.getElementById('print-report-root');
  const btnCloseReport = document.getElementById('btn-close-report');
  const btnCopyReportText = document.getElementById('btn-copy-report-text');
  const btnExportReportImg = document.getElementById('btn-export-report-img');
  const btnPrintReportPdf = document.getElementById('btn-print-report-pdf');
  const reportPostTrashBanner = document.getElementById('report-post-trash-banner');
  const reportPostTrashText = document.getElementById('report-post-trash-text');
  const btnConfirmBatchTrash = document.getElementById('btn-confirm-batch-trash');

  let lastPreparedExport = null;
  let emptyTrashConfirmArmed = false;
  let emptyTrashConfirmTimer = null;

  const CATEGORY_META = {
    tasks: { label: '下一个要进入的空间', short: '空间任务', getStore: () => tasksByFace, storageKey: STORAGE_KEYS.TASKS },
    stand: { label: '站位与心法', short: '站位心法', getStore: () => standNotesByFace, storageKey: STORAGE_KEYS.STAND_NOTES },
    boundary: { label: '边界与预测模型', short: '边界模型', getStore: () => boundaryNotesByFace, storageKey: STORAGE_KEYS.BOUNDARY_NOTES },
    insights: { label: '历次所得交代', short: '所得交代', getStore: () => insightsByFace, storageKey: STORAGE_KEYS.INSIGHTS },
    gaps: { label: '间隙（Buddha · Yeshua · 道）', short: '间隙反思', getStore: () => gapNotesBySlot, storageKey: STORAGE_KEYS.GAP_NOTES },
  };

  function getCategoryDisplayName(faceId, category) {
    if (category === 'gaps') return '间隙 · Buddha / Yeshua / 道';
    const face = FACES[faceId] || FACES.zhen;
    if (category === 'tasks') return '下一个要进入的空间';
    if (category === 'stand') return `「${face.stand}」· 站位心法`;
    if (category === 'boundary') return `「最${face.boundary}」· 边界模型`;
    return `「${face.result || '所得'}」· 所得交代`;
  }

  function updateTrashBadges() {
    purgeExpiredTrash();
    const n = trashItems.length;
    if (trashCountPill) trashCountPill.textContent = String(n);
    if (trashTabCount) trashTabCount.textContent = String(n);
  }

  function moveEntriesToTrash(entries) {
    if (!Array.isArray(entries) || entries.length === 0) return 0;
    recordLocalBackupSnapshot();
    const nowMs = Date.now();
    const touchedStorageKeys = new Set();
    let movedCount = 0;

    for (const entry of entries) {
      const { faceId, category, item } = entry;
      const meta = CATEGORY_META[category];
      if (!meta || !item || item.id === undefined || item.id === null) continue;
      const store = meta.getStore();
      const arr = Array.isArray(store[faceId]) ? store[faceId] : [];
      const exists = arr.some((x) => x && x.id === item.id);
      if (!exists) continue;

      store[faceId] = arr.filter((x) => x && x.id !== item.id);
      touchedStorageKeys.add(meta.storageKey);
      deletedIds[String(item.id)] = nowMs;

      const trashKey = `${category}:${faceId}:${item.id}:${nowMs}`;
      trashItems.unshift({
        trashKey,
        id: item.id,
        faceId,
        category,
        item: { ...item },
        trashedAt: nowMs,
      });
      movedCount += 1;
    }

    if (movedCount === 0) return 0;
    purgeExpiredTrash();
    saveJSON(STORAGE_KEYS.DELETED_IDS, deletedIds);
    saveJSON(STORAGE_KEYS.TRASH, trashItems);
    for (const sk of touchedStorageKeys) {
      if (sk === STORAGE_KEYS.TASKS) saveJSON(sk, tasksByFace);
      else if (sk === STORAGE_KEYS.INSIGHTS) saveJSON(sk, insightsByFace);
      else if (sk === STORAGE_KEYS.BOUNDARY_NOTES) saveJSON(sk, boundaryNotesByFace);
      else if (sk === STORAGE_KEYS.STAND_NOTES) saveJSON(sk, standNotesByFace);
      else if (sk === STORAGE_KEYS.GAP_NOTES) saveJSON(sk, gapNotesBySlot);
    }

    renderPublishedTasks();
    if (!dawnResultView.classList.contains('hidden')) renderDawnInsights();
    if (gapModal && !gapModal.classList.contains('hidden')) renderGapHistory();
    renderMenuDots();
    renderTrinitySection();
    updateTrashBadges();
    renderTrashList();
    updateExportMatchSummary();
    scheduleCloudSync(true);
    return movedCount;
  }

  function restoreTrashEntries(trashKeys) {
    if (!Array.isArray(trashKeys) || trashKeys.length === 0) return 0;
    const keySet = new Set(trashKeys);
    const nowMs = Date.now();
    const touchedStorageKeys = new Set();
    let restored = 0;

    const remaining = [];
    for (const entry of trashItems) {
      if (!entry || !keySet.has(entry.trashKey)) {
        remaining.push(entry);
        continue;
      }
      const meta = CATEGORY_META[entry.category];
      if (meta && entry.item) {
        const store = meta.getStore();
        store[entry.faceId] = Array.isArray(store[entry.faceId]) ? store[entry.faceId] : [];
        const revived = { ...entry.item, updatedAt: nowMs };
        // Remove any duplicate before reinserting
        store[entry.faceId] = store[entry.faceId].filter((x) => x && x.id !== revived.id);
        store[entry.faceId].push(revived);
        store[entry.faceId].sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
        touchedStorageKeys.add(meta.storageKey);
        // Clear or supersede deletedIds timestamp so CRDT merge resurrects across all devices!
        delete deletedIds[String(revived.id)];
        purgedTrashIds[entry.trashKey] = nowMs;
        restored += 1;
      }
    }

    if (restored === 0) return 0;
    trashItems = remaining;
    saveJSON(STORAGE_KEYS.TRASH, trashItems);
    saveJSON(STORAGE_KEYS.PURGED_TRASH, purgedTrashIds);
    saveJSON(STORAGE_KEYS.DELETED_IDS, deletedIds);
    for (const sk of touchedStorageKeys) {
      if (sk === STORAGE_KEYS.TASKS) saveJSON(sk, tasksByFace);
      else if (sk === STORAGE_KEYS.INSIGHTS) saveJSON(sk, insightsByFace);
      else if (sk === STORAGE_KEYS.BOUNDARY_NOTES) saveJSON(sk, boundaryNotesByFace);
      else if (sk === STORAGE_KEYS.STAND_NOTES) saveJSON(sk, standNotesByFace);
      else if (sk === STORAGE_KEYS.GAP_NOTES) saveJSON(sk, gapNotesBySlot);
    }

    recordLocalBackupSnapshot();
    renderPublishedTasks();
    if (!dawnResultView.classList.contains('hidden')) renderDawnInsights();
    if (gapModal && !gapModal.classList.contains('hidden')) renderGapHistory();
    renderMenuDots();
    renderTrinitySection();
    updateTrashBadges();
    renderTrashList();
    updateExportMatchSummary();
    scheduleCloudSync(true);
    return restored;
  }

  function purgeTrashEntriesPermanently(trashKeys) {
    if (!Array.isArray(trashKeys) || trashKeys.length === 0) return 0;
    const keySet = new Set(trashKeys);
    const nowMs = Date.now();
    let purged = 0;
    trashItems = trashItems.filter((entry) => {
      if (entry && keySet.has(entry.trashKey)) {
        purgedTrashIds[entry.trashKey] = nowMs;
        purged += 1;
        return false;
      }
      return true;
    });
    if (purged === 0) return 0;
    saveJSON(STORAGE_KEYS.TRASH, trashItems);
    saveJSON(STORAGE_KEYS.PURGED_TRASH, purgedTrashIds);
    updateTrashBadges();
    renderTrashList();
    scheduleCloudSync(true);
    return purged;
  }

  function formatTrashRemaining(trashedAt) {
    const leftMs = Math.max(0, TRASH_TTL_MS - (Date.now() - (Number(trashedAt) || Date.now())));
    const dayMs = 24 * 60 * 60 * 1000;
    if (leftMs > dayMs) return `剩余 ${Math.ceil(leftMs / dayMs)} 天`;
    const hours = Math.max(1, Math.ceil(leftMs / (60 * 60 * 1000)));
    return `剩余 ${hours} 小时`;
  }

  function renderTrashList() {
    if (!trashListEl) return;
    purgeExpiredTrash();
    updateTrashBadges();
    trashListEl.innerHTML = '';

    if (trashItems.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'trash-card';
      empty.innerHTML = `<div class="trash-body" style="opacity:0.56; text-align:center; padding:12px 0;">垃圾站是空的。删除或归档移除的记录会在这里安心保存 7 天。</div>`;
      trashListEl.appendChild(empty);
      return;
    }

    for (const entry of trashItems) {
      const isGap = entry.category === 'gaps';
      const faceName = isGap
        ? (entry.item && entry.item.gapLabel ? `间隙 · ${entry.item.gapLabel}` : getGapSlotMeta(entry.faceId).title)
        : (FACES[entry.faceId] || FACES.zhen).name;
      const catLabel = getCategoryDisplayName(entry.faceId, entry.category);
      const origDate = getItemDisplayDate(entry.item);
      const li = document.createElement('li');
      li.className = 'trash-card';
      li.innerHTML = `
        <div class="trash-card-top">
          <div class="trash-tags">
            <span class="trash-tag">${escapeHTML(faceName)}</span>
            <span class="trash-tag cat">${escapeHTML(catLabel)}</span>
            ${entry.category === 'tasks' && entry.item.level ? `<span class="trash-tag">L${escapeHTML(String(entry.item.level))}</span>` : ''}
          </div>
          <span class="trash-ttl">${escapeHTML(formatTrashRemaining(entry.trashedAt))}</span>
        </div>
        <div class="trash-body">${escapeHTML(String(entry.item.text || ''))}</div>
        <div class="trash-card-foot">
          <span class="trash-orig-date">${escapeHTML(origDate)}</span>
          <div class="trash-card-btns">
            <button type="button" class="card-action-btn trash-purge-btn">彻底删除</button>
            <button type="button" class="trash-restore-btn">恢复</button>
          </div>
        </div>
      `;
      li.querySelector('.trash-restore-btn').addEventListener('click', () => {
        restoreTrashEntries([entry.trashKey]);
        showToast('已恢复记录并自动同步');
      });
      li.querySelector('.trash-purge-btn').addEventListener('click', () => {
        purgeTrashEntriesPermanently([entry.trashKey]);
        showToast('已彻底删除该条记录');
      });
      trashListEl.appendChild(li);
    }
  }

  function switchArchiveTab(tabName) {
    const isTrash = tabName === 'trash';
    if (tabBtnExport) {
      tabBtnExport.classList.toggle('active', !isTrash);
      tabBtnExport.setAttribute('aria-selected', String(!isTrash));
    }
    if (tabBtnTrash) {
      tabBtnTrash.classList.toggle('active', isTrash);
      tabBtnTrash.setAttribute('aria-selected', String(isTrash));
    }
    if (archiveTabExport) archiveTabExport.classList.toggle('hidden', isTrash);
    if (archiveTabTrash) archiveTabTrash.classList.toggle('hidden', !isTrash);
    if (isTrash) {
      renderTrashList();
    } else {
      updateExportMatchSummary();
    }
  }

  function toISODateInput(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function applyExportRangePreset(preset) {
    if (!exportDateStart || !exportDateEnd) return;
    const now = new Date();
    if (preset === 'all') {
      exportDateStart.value = '';
      exportDateEnd.value = '';
    } else if (preset === '7d') {
      const start = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      exportDateStart.value = toISODateInput(start);
      exportDateEnd.value = toISODateInput(now);
    } else if (preset === '30d') {
      const start = new Date(now.getTime() - 29 * 24 * 60 * 60 * 1000);
      exportDateStart.value = toISODateInput(start);
      exportDateEnd.value = toISODateInput(now);
    } else if (preset === 'month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      exportDateStart.value = toISODateInput(start);
      exportDateEnd.value = toISODateInput(now);
    }
    if (exportRangePresets) {
      exportRangePresets.querySelectorAll('.chip-btn').forEach((b) => {
        b.classList.toggle('selected', b.dataset.range === preset);
      });
    }
    updateExportMatchSummary();
  }

  function getItemTimestampMs(item) {
    const idNum = Number(item && item.id);
    if (Number.isFinite(idNum) && idNum > 1000000000000) return idNum;
    const updNum = Number(item && item.updatedAt);
    if (Number.isFinite(updNum) && updNum > 1000000000000) return updNum;
    return 0;
  }

  function getSelectedExportFilter() {
    const faces = exportFaceChecks
      ? Array.from(exportFaceChecks.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value)
      : [...ALL_FACES];
    const cats = exportCatChecks
      ? Array.from(exportCatChecks.querySelectorAll('input[type="checkbox"]:checked')).map((el) => el.value)
      : ['tasks', 'stand', 'boundary', 'insights', 'gaps'];
    const startVal = exportDateStart ? exportDateStart.value : '';
    const endVal = exportDateEnd ? exportDateEnd.value : '';

    let startMs = 0;
    let endMs = Infinity;
    if (startVal) {
      const [y, m, d] = startVal.split('-').map(Number);
      startMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    }
    if (endVal) {
      const [y, m, d] = endVal.split('-').map(Number);
      endMs = new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
    }

    const rangeLabel = startVal || endVal
      ? `${startVal ? startVal.replace(/-/g, '/') : '最初'} — ${endVal ? endVal.replace(/-/g, '/') : '至今'}`
      : '全部时间';

    return { faces, cats, startMs, endMs, rangeLabel };
  }

  function collectFilteredExportData() {
    const filter = getSelectedExportFilter();
    const orderedFaces = [...getOrderedScheduleFaces(), 'tetra'].filter((id) => filter.faces.includes(id));
    const chapters = [];
    const flatEntries = [];
    let completedTasks = 0;
    let totalTasks = 0;
    let totalReflections = 0;

    for (const faceId of orderedFaces) {
      const face = FACES[faceId];
      const sections = [];
      let chapterCount = 0;

      for (const cat of ['tasks', 'stand', 'boundary', 'insights']) {
        if (!filter.cats.includes(cat)) continue;
        const meta = CATEGORY_META[cat];
        const rawList = Array.isArray(meta.getStore()[faceId]) ? meta.getStore()[faceId] : [];
        const matched = rawList
          .filter((item) => {
            const ts = getItemTimestampMs(item);
            if (!ts) return !filter.startMs && !Number.isFinite(filter.endMs);
            return ts >= filter.startMs && ts <= filter.endMs;
          })
          .sort((a, b) => (getItemTimestampMs(a) || 0) - (getItemTimestampMs(b) || 0));
        if (!matched.length) continue;

        chapterCount += matched.length;
        for (const item of matched) {
          flatEntries.push({ faceId, category: cat, item });
          if (cat === 'tasks') {
            totalTasks += 1;
            if (item.done) completedTasks += 1;
          } else {
            totalReflections += 1;
          }
        }
        sections.push({
          category: cat,
          title: getCategoryDisplayName(faceId, cat),
          items: matched,
        });
      }

      if (sections.length) {
        chapters.push({ faceId, face, count: chapterCount, sections });
      }
    }

    if (filter.cats.includes('gaps')) {
      const gapSections = [];
      let gapTotal = 0;
      for (const slotKey of GAP_SLOTS) {
        const rawList = Array.isArray(gapNotesBySlot[slotKey]) ? gapNotesBySlot[slotKey] : [];
        const matched = rawList
          .filter((item) => {
            const ts = getItemTimestampMs(item);
            if (!ts) return !filter.startMs && !Number.isFinite(filter.endMs);
            return ts >= filter.startMs && ts <= filter.endMs;
          })
          .sort((a, b) => (getItemTimestampMs(a) || 0) - (getItemTimestampMs(b) || 0));
        if (!matched.length) continue;
        gapTotal += matched.length;
        for (const item of matched) {
          flatEntries.push({ faceId: slotKey, category: 'gaps', item });
          totalReflections += 1;
        }
        gapSections.push({
          category: 'gaps',
          title: getGapSlotMeta(slotKey).title,
          items: matched,
        });
      }
      if (gapSections.length) {
        chapters.push({
          faceId: 'gaps',
          face: { name: '间隙 · Buddha · Yeshua · 道' },
          count: gapTotal,
          sections: gapSections,
        });
      }
    }

    return {
      filter,
      chapters,
      flatEntries,
      stats: {
        total: flatEntries.length,
        totalTasks,
        completedTasks,
        totalReflections,
        chapterCount: chapters.length,
      },
    };
  }

  function updateExportMatchSummary() {
    if (!exportMatchSummary) return;
    const data = collectFilteredExportData();
    exportMatchSummary.textContent = `当前筛选命中 ${data.stats.total} 条记录（覆盖 ${data.stats.chapterCount} 个维度）`;
  }

  function buildReportHTML(exportData) {
    const { filter, chapters, stats } = exportData;
    const nowStr = formatFullDateTime(Date.now());
    const cnNums = ['一', '二', '三', '四', '五', '六'];

    const chaptersHTML = chapters.map((ch, idx) => {
      const numLabel = cnNums[idx] || String(idx + 1);
      const sectionsHTML = ch.sections.map((sec) => {
        const cardsHTML = sec.items.map((item) => {
          const dt = getItemDisplayDate(item);
          if (sec.category === 'tasks') {
            return `
              <div class="rpt-item-card">
                <div class="rpt-item-top">
                  <div class="rpt-item-badges">
                    <span class="rpt-pill">Level ${escapeHTML(String(item.level || '3'))}</span>
                    <span class="rpt-pill ${item.done ? 'done' : ''}">${item.done ? '已完成' : '进行中'}</span>
                  </div>
                  <span>${escapeHTML(dt)}</span>
                </div>
                <div class="rpt-item-body">${escapeHTML(String(item.text || ''))}</div>
              </div>
            `;
          }
          return `
            <div class="rpt-item-card is-quote">
              <div class="rpt-item-top">
                <div class="rpt-item-badges">
                  <span class="rpt-pill">${escapeHTML(sec.title)}</span>
                  ${item.duration ? `<span class="rpt-pill done">训练 ${escapeHTML(item.duration)}</span>` : ''}
                </div>
                <span>${escapeHTML(dt)}</span>
              </div>
              <div class="rpt-item-body">${escapeHTML(String(item.text || ''))}</div>
            </div>
          `;
        }).join('');

        return `
          <div class="rpt-section">
            <div class="rpt-section-title">${escapeHTML(sec.title)}（${sec.items.length} 条）</div>
            <div class="rpt-card-list">${cardsHTML}</div>
          </div>
        `;
      }).join('');

      return `
        <section class="rpt-chapter">
          <div class="rpt-chapter-head">
            <div class="rpt-chapter-title">${numLabel}、${escapeHTML(ch.face.name)}</div>
            <div class="rpt-chapter-count">${ch.count} 条记录</div>
          </div>
          ${sectionsHTML}
        </section>
      `;
    }).join('');

    return `
      <header class="rpt-cover">
        <div class="rpt-cover-top">
          <div class="rpt-brand">
            <div class="rpt-logo-badge">
              <svg viewBox="15 16 70 70" fill="none">
                <path d="M 47.37 29.96 L 61.18 74.84 A 3.40 3.40 0 0 1 57.41 79.20 L 24.98 74.19 A 3.40 3.40 0 0 1 22.42 69.39 L 41.04 29.52 A 3.40 3.40 0 0 1 47.37 29.96 Z" fill="#FFFFFF" />
                <path d="M 56.22 26.77 L 78.05 43.18 A 3.20 3.20 0 0 1 78.98 47.18 L 68.56 67.86 A 3.20 3.20 0 0 1 62.65 67.36 L 51.24 30.27 A 3.20 3.20 0 0 1 56.22 26.77 Z" fill="#FAF6EF" />
              </svg>
            </div>
            <div>
              <div class="rpt-title">四面体 · 阶段探索汇报</div>
              <div class="rpt-subtitle">观真得智 · 信美得勇 · 化善得仁 · 恒酣得圣</div>
            </div>
          </div>
        </div>
        <div class="rpt-meta-strip">
          <span>汇报周期：${escapeHTML(filter.rangeLabel)}</span>
          <span>生成时间：${escapeHTML(nowStr)}</span>
        </div>
        <div class="rpt-kpi-grid">
          <div class="rpt-kpi-card">
            <div class="rpt-kpi-num">${stats.total}</div>
            <div class="rpt-kpi-label">总记录条数</div>
          </div>
          <div class="rpt-kpi-card">
            <div class="rpt-kpi-num">${stats.completedTasks}/${stats.totalTasks}</div>
            <div class="rpt-kpi-label">空间已完成</div>
          </div>
          <div class="rpt-kpi-card">
            <div class="rpt-kpi-num">${stats.totalReflections}</div>
            <div class="rpt-kpi-label">心法与所得</div>
          </div>
        </div>
      </header>
      ${chaptersHTML}
      <footer class="rpt-footer">四面体 · 元容器 阶段探索档案 · 共 ${stats.total} 条记录</footer>
    `;
  }

  function buildReportPlainText(exportData) {
    const { filter, chapters, stats } = exportData;
    const lines = [
      '# 四面体 · 阶段空间探索汇报',
      `汇报周期：${filter.rangeLabel}`,
      `生成时间：${formatFullDateTime(Date.now())}`,
      `总计：${stats.total} 条（空间任务 ${stats.completedTasks}/${stats.totalTasks} 已完成，心法/边界/所得 ${stats.totalReflections} 条）`,
      '',
    ];
    for (const ch of chapters) {
      lines.push(`## ${ch.face.name}（${ch.count} 条）`);
      lines.push('');
      for (const sec of ch.sections) {
        lines.push(`### ${sec.title}`);
        for (const item of sec.items) {
          const dt = getItemDisplayDate(item);
          if (sec.category === 'tasks') {
            lines.push(`- [${dt}] Level ${item.level} (${item.done ? '已完成' : '进行中'})`);
          } else {
            const dur = item.duration ? ` · 训练 ${item.duration}` : '';
            lines.push(`- [${dt}${dur}]`);
          }
          for (const bl of String(item.text || '').split('\n')) lines.push(`  ${bl}`);
        }
        lines.push('');
      }
    }
    return lines.join('\n');
  }

  async function copyTextSafe(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {}
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }

  function openArchiveModal(initialTab = 'export') {
    closeSheet(settingsModal);
    switchArchiveTab(initialTab);
    updateTrashBadges();
    updateExportMatchSummary();
    openSheet(archiveModal);
  }

  if (btnOpenExport) btnOpenExport.addEventListener('click', () => openArchiveModal('export'));
  if (btnOpenTrash) btnOpenTrash.addEventListener('click', () => openArchiveModal('trash'));
  if (tabBtnExport) tabBtnExport.addEventListener('click', () => switchArchiveTab('export'));
  if (tabBtnTrash) tabBtnTrash.addEventListener('click', () => switchArchiveTab('trash'));

  if (btnToggleAllFaces && exportFaceChecks) {
    btnToggleAllFaces.addEventListener('click', () => {
      const boxes = Array.from(exportFaceChecks.querySelectorAll('input[type="checkbox"]'));
      const allChecked = boxes.every((b) => b.checked);
      boxes.forEach((b) => { b.checked = !allChecked; });
      updateExportMatchSummary();
    });
  }

  [exportFaceChecks, exportCatChecks].forEach((container) => {
    if (container) container.addEventListener('change', updateExportMatchSummary);
  });

  if (exportRangePresets) {
    exportRangePresets.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip-btn');
      if (!btn) return;
      applyExportRangePreset(btn.dataset.range);
    });
  }

  [exportDateStart, exportDateEnd].forEach((inp) => {
    if (!inp) return;
    inp.addEventListener('change', () => {
      if (exportRangePresets) {
        exportRangePresets.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('selected'));
      }
      updateExportMatchSummary();
    });
  });

  if (btnGenerateReport) {
    btnGenerateReport.addEventListener('click', () => {
      const data = collectFilteredExportData();
      if (data.stats.total === 0) {
        showToast('当前勾选的目录和时间段内没有记录');
        return;
      }
      lastPreparedExport = {
        data,
        wantBatchTrash: !!(exportTrashAfter && exportTrashAfter.checked),
        trashedDone: false,
      };
      const html = buildReportHTML(data);
      if (reportPreviewDoc) reportPreviewDoc.innerHTML = html;
      if (printReportRoot) printReportRoot.innerHTML = `<article class="tetra-report-doc">${html}</article>`;

      if (reportPostTrashBanner) {
        if (lastPreparedExport.wantBatchTrash) {
          reportPostTrashBanner.classList.remove('hidden');
          if (reportPostTrashText) {
            reportPostTrashText.textContent = `存好 PDF 后，点右侧即可将这 ${data.stats.total} 条批量移入垃圾站（保留 7 天）`;
          }
          if (btnConfirmBatchTrash) {
            btnConfirmBatchTrash.disabled = false;
            btnConfirmBatchTrash.textContent = `移入垃圾站 (${data.stats.total})`;
          }
        } else {
          reportPostTrashBanner.classList.add('hidden');
        }
      }

      closeSheet(archiveModal);
      if (reportPreviewOverlay) {
        reportPreviewOverlay.classList.remove('hidden');
        reportPreviewOverlay.setAttribute('aria-hidden', 'false');
      }
    });
  }

  if (btnCloseReport) {
    btnCloseReport.addEventListener('click', () => {
      if (reportPreviewOverlay) {
        reportPreviewOverlay.classList.add('hidden');
        reportPreviewOverlay.setAttribute('aria-hidden', 'true');
      }
    });
  }

  if (btnCopyReportText) {
    btnCopyReportText.addEventListener('click', async () => {
      if (!lastPreparedExport) return;
      const ok = await copyTextSafe(buildReportPlainText(lastPreparedExport.data));
      showToast(ok ? '已复制本份汇报全文' : '复制失败，请使用「存为 PDF / 打印」');
    });
  }

  // ================= SEAMLESS SINGLE-PAGE LONG PDF & LONG IMAGE EXPORTER =================
  const REPORT_FONT_SANS = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", -apple-system, sans-serif';

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }

  function wrapCanvasText(ctx, rawText, maxWidth) {
    const paragraphs = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
    const lines = [];
    for (const para of paragraphs) {
      if (!para) {
        lines.push('');
        continue;
      }
      // Keep ASCII word runs together while wrapping CJK character-by-character
      const tokens = para.match(/[A-Za-z0-9_./:-]+|\s+|./gu) || [];
      let current = '';
      for (const tok of tokens) {
        const next = current + tok;
        if (ctx.measureText(next).width <= maxWidth) {
          current = next;
        } else {
          if (current) {
            lines.push(current.trimEnd());
            current = '';
          }
          // If a single long token exceeds maxWidth, split it character by character
          if (ctx.measureText(tok).width > maxWidth) {
            for (const ch of Array.from(tok)) {
              if (ctx.measureText(current + ch).width <= maxWidth) {
                current += ch;
              } else {
                if (current) lines.push(current);
                current = ch;
              }
            }
          } else {
            current = tok.trimStart();
          }
        }
      }
      if (current) lines.push(current.trimEnd());
    }
    return lines.length ? lines : [''];
  }

  function computeReportCanvasLayout(exportData) {
    const { filter, chapters, stats } = exportData;
    const W = 760;
    const padX = 36;
    const contentW = W - padX * 2;
    const measureCanvas = document.createElement('canvas');
    const ctx = measureCanvas.getContext('2d');
    const nowStr = formatFullDateTime(Date.now());
    const cnNums = ['一', '二', '三', '四', '五', '六'];

    const blocks = [];
    let y = 34;

    // Cover header block
    const coverH = 212;
    blocks.push({
      type: 'cover',
      y,
      h: coverH,
      rangeLabel: filter.rangeLabel,
      nowStr,
      stats,
    });
    y += coverH + 22;

    const bodyLineH = 24;
    const cardPadX = 18;
    const cardPadTop = 14;
    const cardPadBot = 16;
    const cardTopBarH = 28;
    const textMaxW = contentW - cardPadX * 2;

    chapters.forEach((ch, idx) => {
      const numLabel = cnNums[idx] || String(idx + 1);
      const chH = 44;
      blocks.push({
        type: 'chapter',
        y,
        h: chH,
        title: `${numLabel}、${ch.face.name}`,
        countText: `${ch.count} 条记录`,
      });
      y += chH + 14;

      for (const sec of ch.sections) {
        const secH = 24;
        blocks.push({
          type: 'section',
          y,
          h: secH,
          title: `${sec.title}（${sec.items.length} 条）`,
        });
        y += secH + 10;

        ctx.font = `400 14px ${REPORT_FONT_SANS}`;
        for (const item of sec.items) {
          const dt = getItemDisplayDate(item);
          const badges = [];
          if (sec.category === 'tasks') {
            badges.push({ text: `Level ${String(item.level || '3')}`, done: false });
            badges.push({ text: item.done ? '已完成' : '进行中', done: !!item.done });
          } else {
            badges.push({ text: sec.title, done: false });
            if (item.duration) badges.push({ text: `训练 ${item.duration}`, done: true });
          }
          const lines = wrapCanvasText(ctx, String(item.text || ''), textMaxW);
          const cardH = cardPadTop + cardTopBarH + lines.length * bodyLineH + cardPadBot;
          blocks.push({
            type: 'card',
            y,
            h: cardH,
            isQuote: sec.category !== 'tasks',
            badges,
            dt,
            lines,
            bodyLineH,
            cardPadX,
            cardPadTop,
            cardTopBarH,
          });
          y += cardH + 10;
        }
        y += 8;
      }
      y += 10;
    });

    const footerH = 46;
    blocks.push({
      type: 'footer',
      y,
      h: footerH,
      text: `四面体 · 元容器 阶段探索档案 · 共 ${stats.total} 条记录`,
    });
    y += footerH + 26;

    return { width: W, height: Math.ceil(y), padX, contentW, blocks };
  }

  function drawReportLogoBadge(ctx, x, y, size) {
    ctx.save();
    drawRoundedRectPath(ctx, x, y, size, size, 12);
    ctx.fillStyle = '#4a6459';
    ctx.fill();
    // Draw the exact two rounded tetrahedron facets scaled cleanly into the badge
    ctx.translate(x + size * 0.5, y + size * 0.5);
    const s = (size * 0.64) / 70;
    ctx.scale(s, s);
    ctx.translate(-50, -51);
    const p1 = new Path2D('M 47.37 29.96 L 61.18 74.84 A 3.40 3.40 0 0 1 57.41 79.20 L 24.98 74.19 A 3.40 3.40 0 0 1 22.42 69.39 L 41.04 29.52 A 3.40 3.40 0 0 1 47.37 29.96 Z');
    const p2 = new Path2D('M 56.22 26.77 L 78.05 43.18 A 3.20 3.20 0 0 1 78.98 47.18 L 68.56 67.86 A 3.20 3.20 0 0 1 62.65 67.36 L 51.24 30.27 A 3.20 3.20 0 0 1 56.22 26.77 Z');
    ctx.fillStyle = '#FFFFFF';
    ctx.fill(p1);
    ctx.fillStyle = '#FAF6EF';
    ctx.fill(p2);
    ctx.restore();
  }

  function renderReportSliceCanvas(layout, yStart, sliceH, scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(layout.width * scale);
    canvas.height = Math.round(sliceH * scale);
    const ctx = canvas.getContext('2d');

    ctx.setTransform(scale, 0, 0, scale, 0, -yStart * scale);

    // Seamless warm parchment background across entire scroll
    ctx.fillStyle = '#faf5e8';
    ctx.fillRect(0, yStart - 2, layout.width, sliceH + 4);

    const { padX, contentW } = layout;
    const viewTop = yStart - 40;
    const viewBot = yStart + sliceH + 40;

    for (const b of layout.blocks) {
      if (b.y + b.h < viewTop || b.y > viewBot) continue;

      if (b.type === 'cover') {
        const y0 = b.y;
        drawReportLogoBadge(ctx, padX, y0 + 2, 46);

        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        ctx.font = `600 22px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#3e281d';
        ctx.fillText('四面体 · 阶段探索汇报', padX + 58, y0 + 24);

        ctx.font = `400 12px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#7b5f4f';
        ctx.fillText('观真得智 · 信美得勇 · 化善得仁 · 恒酣得圣', padX + 58, y0 + 44);

        ctx.font = `400 12.5px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#6f5546';
        ctx.fillText(`汇报周期：${b.rangeLabel}     生成时间：${b.nowStr}`, padX, y0 + 78);

        // 3 KPI summary cards
        const gap = 12;
        const kpiW = (contentW - gap * 2) / 3;
        const kpiY = y0 + 96;
        const kpiH = 82;
        const kpis = [
          { num: String(b.stats.total), label: '总记录条数' },
          { num: `${b.stats.completedTasks}/${b.stats.totalTasks}`, label: '空间已完成' },
          { num: String(b.stats.totalReflections), label: '心法与所得' },
        ];
        kpis.forEach((k, i) => {
          const kx = padX + i * (kpiW + gap);
          drawRoundedRectPath(ctx, kx, kpiY, kpiW, kpiH, 12);
          ctx.fillStyle = '#fffdf8';
          ctx.fill();
          ctx.strokeStyle = 'rgba(78, 51, 38, 0.14)';
          ctx.lineWidth = 1;
          ctx.stroke();

          ctx.textAlign = 'center';
          ctx.font = `700 24px ${REPORT_FONT_SANS}`;
          ctx.fillStyle = '#3e281d';
          ctx.fillText(k.num, kx + kpiW * 0.5, kpiY + 42);

          ctx.font = `400 12px ${REPORT_FONT_SANS}`;
          ctx.fillStyle = '#7e6353';
          ctx.fillText(k.label, kx + kpiW * 0.5, kpiY + 65);
        });

        // Divider below cover
        ctx.strokeStyle = 'rgba(78, 51, 38, 0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padX, y0 + b.h - 4);
        ctx.lineTo(padX + contentW, y0 + b.h - 4);
        ctx.stroke();
      } else if (b.type === 'chapter') {
        drawRoundedRectPath(ctx, padX, b.y, contentW, b.h, 11);
        const grad = ctx.createLinearGradient(padX, b.y, padX + contentW, b.y);
        grad.addColorStop(0, 'rgba(74, 100, 89, 0.14)');
        grad.addColorStop(1, 'rgba(74, 100, 89, 0.05)');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(74, 100, 89, 0.18)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Left sage accent stripe clipped cleanly inside the rounded chapter pill
        ctx.save();
        drawRoundedRectPath(ctx, padX, b.y, contentW, b.h, 11);
        ctx.clip();
        ctx.fillStyle = '#4a6459';
        ctx.fillRect(padX, b.y, 4.5, b.h);
        ctx.restore();

        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = `600 16px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#344c42';
        ctx.fillText(b.title, padX + 16, b.y + b.h * 0.5 + 0.5);

        ctx.textAlign = 'right';
        ctx.font = `500 12.5px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#5c7268';
        ctx.fillText(b.countText, padX + contentW - 14, b.y + b.h * 0.5 + 0.5);
      } else if (b.type === 'section') {
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.font = `600 13.5px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#4a6459';
        ctx.fillText(b.title, padX + 2, b.y + b.h * 0.5);
      } else if (b.type === 'card') {
        drawRoundedRectPath(ctx, padX, b.y, contentW, b.h, 12);
        ctx.fillStyle = b.isQuote ? '#fffcf5' : '#fffdf8';
        ctx.fill();
        ctx.strokeStyle = 'rgba(78, 51, 38, 0.13)';
        ctx.lineWidth = 1;
        ctx.stroke();

        if (b.isQuote) {
          drawRoundedRectPath(ctx, padX, b.y + 10, 3.2, b.h - 20, 2);
          ctx.fillStyle = 'rgba(93, 140, 122, 0.45)';
          ctx.fill();
        }

        // Top badges + coordinate date
        const topY = b.y + b.cardPadTop;
        let bx = padX + b.cardPadX;
        ctx.font = `600 11.5px ${REPORT_FONT_SANS}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        for (const badge of b.badges) {
          const bw = ctx.measureText(badge.text).width + 16;
          drawRoundedRectPath(ctx, bx, topY, bw, 21, 999);
          ctx.fillStyle = badge.done ? 'rgba(93, 140, 122, 0.2)' : 'rgba(78, 51, 38, 0.08)';
          ctx.fill();
          ctx.fillStyle = badge.done ? '#2f5b4a' : '#63483b';
          ctx.fillText(badge.text, bx + 8, topY + 10.8);
          bx += bw + 7;
        }

        ctx.textAlign = 'right';
        ctx.font = `400 12px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#8b6f5e';
        ctx.fillText(b.dt, padX + contentW - b.cardPadX, topY + 10.8);

        // Body lines
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = `400 14px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#3c261c';
        let ty = b.y + b.cardPadTop + b.cardTopBarH + 16;
        for (const line of b.lines) {
          if (line) ctx.fillText(line, padX + b.cardPadX, ty);
          ty += b.bodyLineH;
        }
      } else if (b.type === 'footer') {
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(78, 51, 38, 0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padX, b.y + 8);
        ctx.lineTo(padX + contentW, b.y + 8);
        ctx.stroke();
        ctx.restore();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `400 11.5px ${REPORT_FONT_SANS}`;
        ctx.fillStyle = '#8b6f5e';
        ctx.fillText(b.text, layout.width * 0.5, b.y + 30);
      }
    }
    return canvas;
  }

  function dataUrlToUint8Array(dataUrl) {
    const base64 = dataUrl.split(',')[1] || '';
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function buildSinglePagePdfBlob(exportData) {
    const layout = computeReportCanvasLayout(exportData);
    const scale = 2; // Crisp 2x Retina rendering
    const stripLogicalH = 2200; // 1520x4400 px per strip — safely under iOS Safari canvas limits
    const strips = [];

    for (let y = 0; y < layout.height; y += stripLogicalH) {
      const h = Math.min(stripLogicalH, layout.height - y);
      const canvas = renderReportSliceCanvas(layout, y, h, scale);
      const jpegBytes = dataUrlToUint8Array(canvas.toDataURL('image/jpeg', 0.92));
      strips.push({
        y,
        h,
        pxW: canvas.width,
        pxH: canvas.height,
        jpegBytes,
      });
      // Release canvas backing store immediately on iOS
      canvas.width = 1;
      canvas.height = 1;
    }

    // Assemble one continuous single-page PDF (zero page breaks, zero blank space!)
    const rawPageW = 595.28; // Standard A4 width in points (210mm)
    const ptPerPx = rawPageW / layout.width;
    const rawPageH = layout.height * ptPerPx;
    // Standard PDF max user-space coordinate is 14,400 units; use /UserUnit when > 14,000pt
    const userUnit = rawPageH > 14000 ? Math.ceil(rawPageH / 14000) : 1;
    const pageW = rawPageW / userUnit;
    const pageH = rawPageH / userUnit;
    const unitPerPx = ptPerPx / userUnit;

    const enc = new TextEncoder();
    const parts = [];
    let byteOffset = 0;
    const pushStr = (s) => {
      const b = enc.encode(s);
      parts.push(b);
      byteOffset += b.length;
    };
    const pushBytes = (b) => {
      parts.push(b);
      byteOffset += b.length;
    };

    const objOffsets = [0]; // index 0 unused (free head)
    const beginObj = (num) => {
      objOffsets[num] = byteOffset;
      pushStr(`${num} 0 obj\n`);
    };

    pushStr(userUnit > 1 ? '%PDF-1.6\n' : '%PDF-1.4\n');
    pushBytes(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

    // 1: Catalog
    beginObj(1);
    pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    // 2: Pages (single continuous page)
    beginObj(2);
    pushStr('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

    // 3: Single Page with exact total height
    const xObjRefs = strips.map((_, i) => `/Im${i} ${5 + i} 0 R`).join(' ');
    beginObj(3);
    pushStr(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}]` +
      (userUnit > 1 ? ` /UserUnit ${userUnit}` : '') +
      ` /Resources << /XObject << ${xObjRefs} >> >> /Contents 4 0 R >>\nendobj\n`
    );

    // 4: Page content stream stacking all strips seamlessly from top to bottom
    const drawOps = strips.map((st, idx) => {
      const overlap = idx < strips.length - 1 ? 0.35 / userUnit : 0;
      const drawH = st.h * unitPerPx + overlap;
      const drawY = pageH - (st.y + st.h) * unitPerPx - overlap;
      return `q ${pageW.toFixed(3)} 0 0 ${drawH.toFixed(3)} 0 ${Math.max(0, drawY).toFixed(3)} cm /Im${idx} Do Q\n`;
    }).join('');
    const contentBytes = enc.encode(drawOps);
    beginObj(4);
    pushStr(`<< /Length ${contentBytes.length} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('endstream\nendobj\n');

    // 5..: JPEG Image XObjects
    strips.forEach((st, i) => {
      beginObj(5 + i);
      pushStr(
        `<< /Type /XObject /Subtype /Image /Width ${st.pxW} /Height ${st.pxH} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${st.jpegBytes.length} >>\nstream\n`
      );
      pushBytes(st.jpegBytes);
      pushStr('\nendstream\nendobj\n');
    });

    // Cross-reference table
    const xrefOffset = byteOffset;
    const totalObjs = 4 + strips.length;
    pushStr(`xref\n0 ${totalObjs + 1}\n0000000000 65535 f \n`);
    for (let n = 1; n <= totalObjs; n++) {
      pushStr(`${String(objOffsets[n]).padStart(10, '0')} 00000 n \n`);
    }
    pushStr(`trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

    return new Blob(parts, { type: 'application/pdf' });
  }

  function buildLongImageBlob(exportData) {
    return new Promise((resolve, reject) => {
      try {
        const layout = computeReportCanvasLayout(exportData);
        // Auto-fit resolution within safe browser canvas pixel ceiling (~14M px on iOS Safari)
        const maxPixels = 14000000;
        let scale = 2;
        if (layout.width * layout.height * scale * scale > maxPixels) {
          scale = Math.max(1, Math.floor(Math.sqrt(maxPixels / (layout.width * layout.height)) * 20) / 20);
        }
        const canvas = renderReportSliceCanvas(layout, 0, layout.height, scale);
        const mime = layout.height > 4800 ? 'image/jpeg' : 'image/png';
        canvas.toBlob((blob) => {
          canvas.width = 1;
          canvas.height = 1;
          if (blob) resolve({ blob, ext: mime === 'image/jpeg' ? 'jpg' : 'png', mime });
          else reject(new Error('Canvas export failed'));
        }, mime, 0.93);
      } catch (err) {
        reject(err);
      }
    });
  }

  async function deliverExportBlob(blob, filename, mimeType) {
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    // On iOS Safari / Standalone PWA, native Share Sheet lets user tap "存储到文件" / "存储图像" directly
    if (isIOS && navigator.share && typeof File !== 'undefined') {
      try {
        const file = new File([blob], filename, { type: mimeType });
        if (!navigator.canShare || navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          return 'shared';
        }
      } catch (err) {
        if (err && err.name === 'AbortError') return 'cancelled';
      }
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return 'downloaded';
  }

  function makeExportDateStamp() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  if (btnExportReportImg) {
    btnExportReportImg.addEventListener('click', async () => {
      if (!lastPreparedExport) return;
      const origLabel = btnExportReportImg.textContent;
      btnExportReportImg.disabled = true;
      btnExportReportImg.textContent = '生成中…';
      try {
        await new Promise((r) => setTimeout(r, 30));
        const { blob, ext, mime } = await buildLongImageBlob(lastPreparedExport.data);
        const filename = `四面体探索汇报_${makeExportDateStamp()}.${ext}`;
        const mode = await deliverExportBlob(blob, filename, mime);
        if (mode === 'downloaded') showToast('已导出整张无缝长图');
      } catch {
        showToast('生成长图失败，请重试或改用长页 PDF');
      } finally {
        btnExportReportImg.disabled = false;
        btnExportReportImg.textContent = origLabel;
      }
    });
  }

  if (btnPrintReportPdf) {
    btnPrintReportPdf.addEventListener('click', async () => {
      if (!lastPreparedExport) return;
      const origLabel = btnPrintReportPdf.textContent;
      btnPrintReportPdf.disabled = true;
      btnPrintReportPdf.textContent = '生成中…';
      try {
        await new Promise((r) => setTimeout(r, 30));
        const pdfBlob = buildSinglePagePdfBlob(lastPreparedExport.data);
        const filename = `四面体探索汇报_${makeExportDateStamp()}.pdf`;
        const mode = await deliverExportBlob(pdfBlob, filename, 'application/pdf');
        if (mode === 'downloaded') showToast('已导出单页无缝长卷 PDF（无分页）');
      } catch {
        showToast('生成长页 PDF 失败，请重试');
      } finally {
        btnPrintReportPdf.disabled = false;
        btnPrintReportPdf.textContent = origLabel;
      }
    });
  }

  if (btnConfirmBatchTrash) {
    btnConfirmBatchTrash.addEventListener('click', () => {
      if (!lastPreparedExport || lastPreparedExport.trashedDone) return;
      const count = moveEntriesToTrash(lastPreparedExport.data.flatEntries);
      lastPreparedExport.trashedDone = true;
      btnConfirmBatchTrash.disabled = true;
      btnConfirmBatchTrash.textContent = '已移入垃圾站';
      if (reportPostTrashText) {
        reportPostTrashText.textContent = `已将 ${count} 条记录移入垃圾站，7 天内随时可在「设置 → 垃圾站」恢复`;
      }
      showToast(`已将 ${count} 条记录批量移入垃圾站（保留 7 天）`);
    });
  }

  if (btnTrashRestoreAll) {
    btnTrashRestoreAll.addEventListener('click', () => {
      if (trashItems.length === 0) {
        showToast('垃圾站里暂无可恢复的记录');
        return;
      }
      const count = restoreTrashEntries(trashItems.map((e) => e.trashKey));
      showToast(`已全部恢复 ${count} 条记录`);
    });
  }

  if (btnTrashEmptyAll) {
    btnTrashEmptyAll.addEventListener('click', () => {
      if (trashItems.length === 0) {
        showToast('垃圾站已经是空的');
        return;
      }
      if (!emptyTrashConfirmArmed) {
        emptyTrashConfirmArmed = true;
        btnTrashEmptyAll.classList.add('is-confirming');
        btnTrashEmptyAll.textContent = '再点确认彻底清空';
        clearTimeout(emptyTrashConfirmTimer);
        emptyTrashConfirmTimer = setTimeout(() => {
          emptyTrashConfirmArmed = false;
          btnTrashEmptyAll.classList.remove('is-confirming');
          btnTrashEmptyAll.textContent = '清空垃圾站';
        }, 5000);
        return;
      }
      clearTimeout(emptyTrashConfirmTimer);
      emptyTrashConfirmArmed = false;
      btnTrashEmptyAll.classList.remove('is-confirming');
      btnTrashEmptyAll.textContent = '清空垃圾站';
      const count = purgeTrashEntriesPermanently(trashItems.map((e) => e.trashKey));
      showToast(`已彻底清空 ${count} 条垃圾站记录`);
    });
  }

  targetHoursInput.addEventListener('change', persistSettingsFromModal);

  settingsForm.addEventListener('submit', (e) => {
    e.preventDefault();
    persistSettingsFromModal();
    closeSheet(settingsModal);
    showToast('顺序与默认时段已保存');
  });

  document.getElementById('btn-reset-settings').addEventListener('click', () => {
    settings = defaultSettings();
    for (const id of SCHEDULE_FACES) {
      accumStore.manualOverride[id] = false;
      if (accumStore.overtimeAllowed) accumStore.overtimeAllowed[id] = false;
      accumStore.minutes[id] = 0;
    }
    accumStore.cycleKey = getCycleDayKey();
    accumStore.overrideSchema = 2;
    markLocalSettingsEdit();
    markLocalAccumEdit();
    saveJSON(STORAGE_KEYS.ACCUM, accumStore);
    saveJSON(STORAGE_KEYS.SETTINGS, settings);
    checkScheduledStageRollover();
    renderMenuDots();
    updateBars();
    scheduleCloudSync(true);
    openSettings();
    showToast('已恢复默认顺序与时段（恒酣 20:00 起 24h）');
  });

  // ================= ZERO-DATA-LOSS CROSS-DEVICE AUTO-SYNC (iPhone <-> Mac) =================
  const syncState = {
    available: null, // null | true | false (only permanently false on localhost 404)
    reason: null, // null | 'local_preview' | 'offline' | 'unconfigured'
    pushTimer: null,
    isPulling: false,
    isPushing: false,
    hasSyncedOnce: false,
    lastPushMs: 0,
  };

  function updateSyncBadge() {
    if (!syncStatusBadge) return;
    if (syncState.available === true) {
      syncStatusBadge.textContent = syncMeta.dirty ? '正在自动同步…' : '云端自动同步中';
      syncStatusBadge.classList.add('is-online');
    } else if (syncState.reason === 'local_preview') {
      syncStatusBadge.textContent = '本地预览（不同步）';
      syncStatusBadge.classList.remove('is-online');
    } else if (syncState.reason === 'offline') {
      syncStatusBadge.textContent = '离线待自动同步';
      syncStatusBadge.classList.remove('is-online');
    } else {
      syncStatusBadge.textContent = '本地模式';
      syncStatusBadge.classList.remove('is-online');
    }
  }

  // Non-destructive CRDT merge helpers (identical semantics to api/sync.js)
  function mergeDeletedIdMaps(a, b) {
    const out = {};
    const add = (src) => {
      if (!src || typeof src !== 'object') return;
      for (const [k, v] of Object.entries(src)) {
        const ts = Number(v) || 0;
        if (ts > (out[k] || 0)) out[k] = ts;
      }
    };
    add(a);
    add(b);
    return out;
  }

  function getItemVersionTs(item) {
    if (!item || typeof item !== 'object') return 0;
    return Math.max(Number(item.updatedAt) || 0, Number(item.completedAt) || 0, Number(item.id) || 0);
  }

  function mergeItemLists(listA, listB, mergedDeleted) {
    const byId = new Map();
    const ingest = (list) => {
      if (!Array.isArray(list)) return;
      for (const item of list) {
        if (!item || typeof item !== 'object' || item.id === undefined || item.id === null) continue;
        const key = String(item.id);
        const prev = byId.get(key);
        if (!prev) {
          byId.set(key, item);
        } else {
          const prevTs = getItemVersionTs(prev);
          const curTs = getItemVersionTs(item);
          if (curTs > prevTs) {
            byId.set(key, item);
          } else if (curTs === prevTs) {
            const prevScore = String(prev.text || '').length + (prev.done ? 10 : 0);
            const curScore = String(item.text || '').length + (item.done ? 10 : 0);
            if (curScore > prevScore) byId.set(key, item);
          }
        }
      }
    };
    ingest(listA);
    ingest(listB);

    const result = [];
    for (const [key, item] of byId.entries()) {
      const delTs = Number(mergedDeleted && mergedDeleted[key]) || 0;
      const itemTs = getItemVersionTs(item);
      if (delTs > 0 && delTs >= itemTs) continue;
      result.push(item);
    }
    result.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
    return result;
  }

  function mergeFaceCollections(localCol, remoteCol, mergedDeleted) {
    const out = {};
    for (const face of ALL_FACES) {
      out[face] = mergeItemLists(localCol && localCol[face], remoteCol && remoteCol[face], mergedDeleted);
    }
    return out;
  }

  function mergeGapCollections(localCol, remoteCol, mergedDeleted) {
    const out = {};
    for (const slot of GAP_SLOTS) {
      out[slot] = mergeItemLists(localCol && localCol[slot], remoteCol && remoteCol[slot], mergedDeleted);
    }
    return out;
  }

  function collectionFingerprint(col, keys = ALL_FACES) {
    const out = {};
    for (const key of keys) {
      const list = Array.isArray(col && col[key]) ? col[key] : [];
      out[key] = list.map((it) => `${it.id}:${getItemVersionTs(it)}:${String(it.text || '').length}:${it.done ? 1 : 0}`);
    }
    return JSON.stringify(out);
  }

  function mergeTrashLists(listA, listB, mergedPurged) {
    const nowMs = Date.now();
    const byKey = new Map();
    const ingest = (list) => {
      if (!Array.isArray(list)) return;
      for (const entry of list) {
        if (!entry || typeof entry !== 'object' || !entry.item || entry.id === undefined || entry.id === null) continue;
        const trashKey = entry.trashKey || `${entry.category || 'tasks'}:${entry.faceId || 'zhen'}:${entry.id}:${entry.trashedAt || 0}`;
        const prev = byKey.get(trashKey);
        if (!prev || (Number(entry.trashedAt) || 0) >= (Number(prev.trashedAt) || 0)) {
          byKey.set(trashKey, { ...entry, trashKey });
        }
      }
    };
    ingest(listA);
    ingest(listB);

    const out = [];
    for (const [trashKey, entry] of byKey.entries()) {
      const trashedAt = Number(entry.trashedAt) || 0;
      const purgedAt = Number(mergedPurged && mergedPurged[trashKey]) || 0;
      if (purgedAt > 0 && purgedAt >= trashedAt) continue;
      if (trashedAt > 0 && nowMs - trashedAt >= TRASH_TTL_MS) continue;
      out.push(entry);
    }
    out.sort((a, b) => (Number(b.trashedAt) || 0) - (Number(a.trashedAt) || 0));
    return out;
  }

  function buildSyncPayload(explicitUserAction = false) {
    ensureCycleFresh();
    purgeExpiredTrash();
    const now = Date.now();
    const activeMins = getEffectiveMinutes(currentFaceId);
    accumStore.minutes[currentFaceId] = activeMins;
    return {
      updatedAt: now,
      explicitUserAction,
      explicitAccumEdit: pendingAccumEditVer > 0,
      settingsVersion: Number(syncMeta.settingsVersion) || 0,
      settingsUpdatedAt: Number(syncMeta.settingsUpdatedAt) || 0,
      accumVersion: Number(syncMeta.accumVersion) || 0,
      accumUpdatedAt: Number(syncMeta.accumUpdatedAt) || 0,
      settings,
      tasksByFace,
      overviewsByFace,
      insightsByFace,
      boundaryNotesByFace,
      standNotesByFace,
      gapNotesBySlot,
      deletedIds,
      trashItems,
      purgedTrashIds,
      accumStore,
      session: {
        activeFaceId: currentFaceId,
        isPaused,
        scheduledSlotId: detectDefaultFace().faceId,
        cycleKey: getCycleDayKey(),
        startedAtMs: now,
        baseMinutes: activeMins,
      },
    };
  }

  function isUntouchedDefaultSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return true;
    if (snap.explicitUserAction) return false;
    const def = defaultSettings();
    const s = snap.settings;
    if (s) {
      if (Number(s.targetHours) !== def.targetHours) return false;
      const order = Array.isArray(s.order) ? s.order : def.order;
      if (order.join(',') !== def.order.join(',')) return false;
      for (const id of SCHEDULE_FACES) {
        const slot = s.slots && s.slots[id];
        if (!slot || slot.start !== def.slots[id].start || slot.end !== def.slots[id].end) return false;
      }
    }
    const tasks = snap.tasksByFace || {};
    for (const id of ALL_FACES) {
      if (Array.isArray(tasks[id]) && tasks[id].length > 0) return false;
    }
    const overviews = snap.overviewsByFace || {};
    for (const id of ALL_FACES) {
      if (overviews[id] && String(overviews[id]).trim()) return false;
    }
    const insights = snap.insightsByFace || {};
    for (const id of ALL_FACES) {
      if (Array.isArray(insights[id]) && insights[id].length > 0) return false;
    }
    const bNotes = snap.boundaryNotesByFace || {};
    for (const id of ALL_FACES) {
      if (Array.isArray(bNotes[id]) && bNotes[id].length > 0) return false;
    }
    const sNotes = snap.standNotesByFace || {};
    for (const id of ALL_FACES) {
      if (Array.isArray(sNotes[id]) && sNotes[id].length > 0) return false;
    }
    const gNotes = snap.gapNotesBySlot || {};
    for (const slot of GAP_SLOTS) {
      if (Array.isArray(gNotes[slot]) && gNotes[slot].length > 0) return false;
    }
    const overrides = (snap.accumStore && snap.accumStore.manualOverride) || {};
    for (const id of ALL_FACES) {
      if (overrides[id]) return false;
    }
    return true;
  }

  function hasLocalCustomData() {
    return !isUntouchedDefaultSnapshot({
      explicitUserAction: false,
      settings,
      tasksByFace,
      overviewsByFace,
      insightsByFace,
      boundaryNotesByFace,
      standNotesByFace,
      gapNotesBySlot,
      accumStore,
    });
  }

  // Non-destructive remote merge: NEVER wipes local notes/tasks that aren't in remote yet!
  // Returns { needsPushBack: boolean } when local had newer/extra items to rescue into cloud.
  function applyRemoteState(remote, { skipAccum = false, serverNowMs = 0 } = {}) {
    if (!remote || typeof remote !== 'object') return { needsPushBack: false };
    const remoteTs = Number(remote.serverUpdatedAt) || Number(remote.updatedAt) || 0;
    const isRemoteNewer = remoteTs > (syncMeta.updatedAt || 0);

    // 1. Always merge deleted tombstones, 7-day trash & all 4 content collections non-destructively!
    const mergedDeleted = mergeDeletedIdMaps(deletedIds, remote.deletedIds);
    const mergedPurgedTrash = mergeDeletedIdMaps(purgedTrashIds, remote.purgedTrashIds);
    const mergedTasks = mergeFaceCollections(tasksByFace, remote.tasksByFace, mergedDeleted);
    const mergedInsights = mergeFaceCollections(insightsByFace, remote.insightsByFace, mergedDeleted);
    const mergedBoundary = mergeFaceCollections(boundaryNotesByFace, remote.boundaryNotesByFace, mergedDeleted);
    const mergedStand = mergeFaceCollections(standNotesByFace, remote.standNotesByFace, mergedDeleted);
    const mergedGaps = mergeGapCollections(gapNotesBySlot, remote.gapNotesBySlot, mergedDeleted);
    const mergedTrash = mergeTrashLists(trashItems, remote.trashItems, mergedPurgedTrash);

    const trashFp = (arr) => JSON.stringify((Array.isArray(arr) ? arr : []).map((e) => e && e.trashKey));

    const localContentChanged =
      collectionFingerprint(mergedTasks) !== collectionFingerprint(tasksByFace) ||
      collectionFingerprint(mergedInsights) !== collectionFingerprint(insightsByFace) ||
      collectionFingerprint(mergedBoundary) !== collectionFingerprint(boundaryNotesByFace) ||
      collectionFingerprint(mergedStand) !== collectionFingerprint(standNotesByFace) ||
      collectionFingerprint(mergedGaps, GAP_SLOTS) !== collectionFingerprint(gapNotesBySlot, GAP_SLOTS) ||
      trashFp(mergedTrash) !== trashFp(trashItems) ||
      JSON.stringify(mergedDeleted) !== JSON.stringify(deletedIds) ||
      JSON.stringify(mergedPurgedTrash) !== JSON.stringify(purgedTrashIds);

    const remoteMissingLocalContent =
      collectionFingerprint(mergedTasks) !== collectionFingerprint(remote.tasksByFace) ||
      collectionFingerprint(mergedInsights) !== collectionFingerprint(remote.insightsByFace) ||
      collectionFingerprint(mergedBoundary) !== collectionFingerprint(remote.boundaryNotesByFace) ||
      collectionFingerprint(mergedStand) !== collectionFingerprint(remote.standNotesByFace) ||
      collectionFingerprint(mergedGaps, GAP_SLOTS) !== collectionFingerprint(remote.gapNotesBySlot, GAP_SLOTS) ||
      trashFp(mergedTrash) !== trashFp(remote.trashItems);

    deletedIds = mergedDeleted;
    purgedTrashIds = mergedPurgedTrash;
    tasksByFace = mergedTasks;
    insightsByFace = mergedInsights;
    boundaryNotesByFace = mergedBoundary;
    standNotesByFace = mergedStand;
    gapNotesBySlot = mergedGaps;
    trashItems = mergedTrash;

    if (localContentChanged) {
      saveJSON(STORAGE_KEYS.DELETED_IDS, deletedIds);
      saveJSON(STORAGE_KEYS.PURGED_TRASH, purgedTrashIds);
      saveJSON(STORAGE_KEYS.TRASH, trashItems);
      saveJSON(STORAGE_KEYS.TASKS, tasksByFace);
      saveJSON(STORAGE_KEYS.INSIGHTS, insightsByFace);
      saveJSON(STORAGE_KEYS.BOUNDARY_NOTES, boundaryNotesByFace);
      saveJSON(STORAGE_KEYS.STAND_NOTES, standNotesByFace);
      saveJSON(STORAGE_KEYS.GAP_NOTES, gapNotesBySlot);
      recordLocalBackupSnapshot();
      updateTrashBadges();
      if (archiveModal && !archiveModal.classList.contains('hidden')) {
        renderTrashList();
        updateExportMatchSummary();
      }
    }

    if (remote.overviewsByFace && typeof remote.overviewsByFace === 'object' && isRemoteNewer) {
      overviewsByFace = remote.overviewsByFace;
      saveJSON(STORAGE_KEYS.OVERVIEWS, overviewsByFace);
    }

    // 2. Settings: clock-independent logical version wins (immune to cross-device clock skew)
    const remoteSetVer = Number(remote.settingsVersion) || 0;
    const localSetVer = Number(syncMeta.settingsVersion) || 0;
    const remoteSettingsTs = Number(remote.settingsUpdatedAt) || (isRemoteNewer ? remoteTs : 0);
    const localSettingsTs = Number(syncMeta.settingsUpdatedAt) || 0;
    const remoteSettingsWin =
      (remoteSetVer > localSetVer) ||
      (remoteSetVer === localSetVer && remoteSetVer === 0 && remoteSettingsTs > localSettingsTs);
    if (remote.settings && remote.settings.slots && remoteSettingsWin) {
      settings = remote.settings;
      getOrderedScheduleFaces();
      syncMeta.settingsVersion = remoteSetVer;
      syncMeta.settingsUpdatedAt = remoteSettingsTs;
      saveJSON(STORAGE_KEYS.SETTINGS, settings);
    }

    // 3. Accum store & active session: clock-independent accumVersion prevents ANY snap-back!
    const localAccumVer = Number(syncMeta.accumVersion) || 0;
    const remoteAccumVer = Number(remote.accumVersion) || 0;
    const canApplyAccum = !skipAccum && !scrub.pointerDown && !scrub.active && pendingAccumEditVer === 0;
    const localAccumIsNewer = localAccumVer > remoteAccumVer || pendingAccumEditVer > 0;
    const remoteAccumIsNewer = remoteAccumVer > localAccumVer;
    const shouldApplyAccumBlock = canApplyAccum && !localAccumIsNewer && (remoteAccumIsNewer || isRemoteNewer);

    const remoteNeedsSchemaHeal = !!(remote.accumStore && Number(remote.accumStore.overrideSchema) < 2);
    if (shouldApplyAccumBlock) {
      if (isRemoteNewer) syncMeta.updatedAt = remoteTs;
      if (remote.accumStore && remote.accumStore.minutes) {
        const remoteHasV2 = Number(remote.accumStore.overrideSchema) >= 2;
        const remoteDay = normalizeCycleDay(remote.accumStore.cycleKey);
        const localDay = normalizeCycleDay(accumStore.cycleKey);
        if (remoteDay && localDay && remoteDay !== localDay) {
          if (remoteDay > localDay) {
            accumStore = {
              ...remote.accumStore,
              cycleKey: getCycleDayKey(),
              overrideSchema: 2,
              manualOverride: remoteHasV2
                ? { ...(remote.accumStore.manualOverride || {}) }
                : { zhen: false, mei: false, shan: false, han: false, tetra: false },
            };
          }
        } else {
          accumStore.cycleKey = getCycleDayKey();
          accumStore.overrideSchema = 2;
          for (const face of ALL_FACES) {
            const rm = Math.max(0, Number(remote.accumStore.minutes[face]) || 0);
            const lm = Math.max(0, Number(accumStore.minutes[face]) || 0);
            const rOv = remoteHasV2 && !!(remote.accumStore.manualOverride && remote.accumStore.manualOverride[face]);
            if (remoteAccumIsNewer) {
              accumStore.minutes[face] = rm;
              accumStore.manualOverride[face] = rOv;
            } else if (accumStore.manualOverride[face]) {
              // Same logical version and locally overridden: never let stale value jump it back
              accumStore.minutes[face] = lm;
            } else {
              accumStore.minutes[face] = Math.max(lm, rm);
              if (rOv) accumStore.manualOverride[face] = true;
            }
          }
        }
        if (remoteAccumIsNewer) {
          syncMeta.accumVersion = remoteAccumVer;
          syncMeta.accumUpdatedAt = Math.max(Number(remote.accumUpdatedAt) || 0, Number(syncMeta.accumUpdatedAt) || 0);
        }
        if (!accumStore.manualOverride) {
          accumStore.manualOverride = { zhen: false, mei: false, shan: false, han: false, tetra: false };
        }
        if (!accumStore.overtimeAllowed) {
          accumStore.overtimeAllowed = { zhen: false, mei: false, shan: false, han: false, tetra: false };
        }
        if (remote.accumStore.overtimeAllowed) {
          for (const face of ALL_FACES) {
            if (remoteAccumIsNewer) {
              accumStore.overtimeAllowed[face] = !!remote.accumStore.overtimeAllowed[face];
            } else if (remote.accumStore.overtimeAllowed[face]) {
              accumStore.overtimeAllowed[face] = true;
            }
          }
        }
        if (accumStore.minutes.tetra === undefined) accumStore.minutes.tetra = 0;
      }

      const sess = remote.session;
      const nowScheduled = detectDefaultFace();
      const todayKey = getCycleDayKey();
      const sessSlotId = (sess && sess.scheduledSlotId) || (sess && sess.activeFaceId);
      const sessIsCurrentSlot =
        !!sess &&
        (!sess.cycleKey || normalizeCycleDay(sess.cycleKey) === todayKey) &&
        (!nowScheduled.inScheduledSlot || sessSlotId === nowScheduled.faceId || sess.activeFaceId === 'tetra');

      if (sess && FACES[sess.activeFaceId] && !syncMeta.dirty && sessIsCurrentSlot) {
        isPaused = !!sess.isPaused;
        const baseMins = Number(sess.baseMinutes) || 0;
        // Compute elapsed ONLY from single Vercel server clock (zero device clock skew!)
        let elapsedMins = 0;
        if (!isPaused && serverNowMs > 0 && Number(sess.serverStartedAtMs) > 0) {
          elapsedMins = clamp((serverNowMs - Number(sess.serverStartedAtMs)) / 60000, 0, 1440);
        }
        const remoteHasV2 = Number(remote.accumStore && remote.accumStore.overrideSchema) >= 2;
        const remoteOv = remoteHasV2 && !!(remote.accumStore && remote.accumStore.manualOverride && remote.accumStore.manualOverride[sess.activeFaceId]);
        if (remoteAccumIsNewer) {
          accumStore.minutes[sess.activeFaceId] = baseMins + elapsedMins;
          accumStore.manualOverride[sess.activeFaceId] = remoteOv || isPaused;
        } else if (!accumStore.manualOverride[sess.activeFaceId]) {
          accumStore.minutes[sess.activeFaceId] = Math.max(accumStore.minutes[sess.activeFaceId] || 0, baseMins + elapsedMins);
          if (remoteOv || isPaused) {
            accumStore.manualOverride[sess.activeFaceId] = true;
          }
        }
        saveJSON(STORAGE_KEYS.ACCUM, accumStore);

        if (currentView === 'face' && sess.activeFaceId !== currentFaceId && !scrub.active && !isEditingOverview && !syncMeta.dirty) {
          enterFace(sess.activeFaceId, { resetCam: false, announce: false, fromSync: true });
        }
      } else {
        saveJSON(STORAGE_KEYS.ACCUM, accumStore);
      }
      saveJSON(STORAGE_KEYS.SYNC_META, syncMeta);
    }

    if (remoteNeedsSchemaHeal) {
      accumStore.overrideSchema = 2;
      if (!isPaused) {
        accumStore.manualOverride = { zhen: false, mei: false, shan: false, han: false, tetra: false };
      }
      markLocalAccumEdit();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
      saveJSON(STORAGE_KEYS.SYNC_META, syncMeta);
    }

    // Re-render UI cleanly without interrupting active inline edits
    if (localContentChanged || shouldApplyAccumBlock || remoteNeedsSchemaHeal) {
      const isEditingTask = !!(publishedList && publishedList.querySelector('.inline-edit-box'));
      const isEditingDawn = !!(dawnHistoryList && dawnHistoryList.querySelector('.inline-edit-box'));
      const isEditingGap = !!(gapHistoryList && gapHistoryList.querySelector('.inline-edit-box'));
      if (!dawnResultView.classList.contains('hidden') && !isEditingDawn) renderDawnInsights();
      if (gapModal && !gapModal.classList.contains('hidden') && !isEditingGap) renderGapHistory();
      if (!isEditingTask) renderPublishedTasks();
      renderTrinitySection();
      renderMenuDots();
      syncPauseUI();
      updateBars();
    }

    return { needsPushBack: remoteMissingLocalContent || localAccumIsNewer || localSetVer > remoteSetVer || remoteNeedsSchemaHeal };
  }

  async function pushCloudState(explicitUserAction = true, { keepalive = false, forceConcurrent = false } = {}) {
    if (syncState.available === false && syncState.reason === 'local_preview') return false;
    // Enforce strict single-flight ordering so two rapid drags never arrive out of order on the server
    // (only allow bypassing the lock on pagehide/background flush).
    if (syncState.isPushing && !forceConcurrent) return false;

    if (explicitUserAction) {
      syncMeta.dirty = true;
      saveJSON(STORAGE_KEYS.SYNC_META, syncMeta);
      updateSyncBadge();
    }

    syncState.isPushing = true;
    const pushSeq = localWriteSeq;
    const pushAccumEditVer = pendingAccumEditVer;
    const payload = buildSyncPayload(explicitUserAction);

    try {
      const res = await fetch(`/api/sync?room=${encodeURIComponent(syncMeta.room || 'default')}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive,
      });
      if (res.status === 404 && IS_LOCAL_PREVIEW_HOST) {
        syncState.available = false;
        syncState.reason = 'local_preview';
        updateSyncBadge();
        return false;
      }
      if (res.status === 503) {
        syncState.available = null;
        syncState.reason = 'unconfigured';
        updateSyncBadge();
        return false;
      }
      if (res.ok) {
        const data = await res.json();
        syncState.available = true;
        syncState.reason = null;
        syncState.hasSyncedOnce = true;
        syncState.lastPushMs = Date.now();
        // Only clear dirty / pending accum edit if no newer local write happened while this POST was in flight!
        if (localWriteSeq === pushSeq) {
          syncMeta.dirty = false;
        }
        if (pendingAccumEditVer === pushAccumEditVer) {
          pendingAccumEditVer = 0;
        }
        if (data && data.state) {
          // Adopt server's bumped accumVersion so future pushes stay strictly monotonic
          const srvAccumVer = Number(data.state.accumVersion) || 0;
          if (srvAccumVer > (Number(syncMeta.accumVersion) || 0) && pendingAccumEditVer === 0) {
            syncMeta.accumVersion = srvAccumVer;
          }
          // Always apply server's merged union so we immediately absorb items from other devices too!
          applyRemoteState(data.state, {
            skipAccum: localWriteSeq !== pushSeq || pendingAccumEditVer > 0 || scrub.pointerDown || scrub.active,
            serverNowMs: Number(data.serverNowMs) || 0,
          });
          const srvTs = Number(data.state.serverUpdatedAt) || Number(data.state.updatedAt) || 0;
          if (srvTs) {
            syncMeta.updatedAt = Math.max(syncMeta.updatedAt || 0, srvTs);
          }
        }
        saveJSON(STORAGE_KEYS.SYNC_META, syncMeta);
        updateSyncBadge();
        return true;
      }
    } catch {
      // Transient offline / cellular blip: keep dirty=true so next heartbeat / reconnect auto-pushes!
      if (!IS_LOCAL_PREVIEW_HOST) {
        syncState.reason = 'offline';
        updateSyncBadge();
      }
    } finally {
      syncState.isPushing = false;
      // If user wrote again while the previous push was in flight, immediately flush the newer write!
      if (localWriteSeq > pushSeq && syncMeta.dirty) {
        setTimeout(() => pushCloudState(true, { keepalive: true }), 40);
      }
    }
    return false;
  }

  function scheduleCloudSync(immediate = false) {
    if (syncState.available === false && syncState.reason === 'local_preview') return;
    localWriteSeq += 1;
    syncMeta.dirty = true;
    saveJSON(STORAGE_KEYS.SYNC_META, syncMeta);
    updateSyncBadge();
    clearTimeout(syncState.pushTimer);
    if (immediate) {
      pushCloudState(true, { keepalive: true });
    } else {
      syncState.pushTimer = setTimeout(() => pushCloudState(true, { keepalive: true }), 250);
    }
  }

  async function pullCloudState(forceCheck = false) {
    if (syncState.isPulling) return;
    if (!forceCheck && syncState.available === false && syncState.reason === 'local_preview') return;
    syncState.isPulling = true;
    const pullStartSeq = localWriteSeq;
    try {
      const res = await fetch(`/api/sync?room=${encodeURIComponent(syncMeta.room || 'default')}`, {
        cache: 'no-store',
      });
      if (res.status === 404 && IS_LOCAL_PREVIEW_HOST) {
        syncState.available = false;
        syncState.reason = 'local_preview';
        updateSyncBadge();
        return;
      }
      if (res.status === 503) {
        syncState.available = null;
        syncState.reason = 'unconfigured';
        updateSyncBadge();
        return;
      }
      if (res.ok) {
        const data = await res.json();
        syncState.available = true;
        syncState.reason = null;
        syncState.hasSyncedOnce = true;
        updateSyncBadge();
        if (data && data.state) {
          const skipAccum = scrub.pointerDown || scrub.active || localWriteSeq !== pullStartSeq || syncMeta.dirty || pendingAccumEditVer > 0;
          const { needsPushBack } = applyRemoteState(data.state, {
            skipAccum,
            serverNowMs: Number(data.serverNowMs) || 0,
          });
          // Rescue any local unsynced notes/tasks or flush pending dirty edits immediately!
          if (needsPushBack || syncMeta.dirty || (isUntouchedDefaultSnapshot(data.state) && hasLocalCustomData())) {
            await pushCloudState(true, { keepalive: true });
          }
        } else if (hasLocalCustomData() || syncMeta.dirty) {
          await pushCloudState(true, { keepalive: true });
        }
      }
    } catch {
      if (!IS_LOCAL_PREVIEW_HOST) {
        syncState.reason = 'offline';
        updateSyncBadge();
      }
    } finally {
      syncState.isPulling = false;
    }
  }

  const btnForcePushSync = document.getElementById('btn-force-push-sync');
  if (btnForcePushSync) {
    btnForcePushSync.addEventListener('click', async () => {
      syncState.available = null;
      const ok = await pushCloudState(true, { keepalive: true });
      if (ok) {
        showToast('已将本机全部内容与云端合并同步');
      } else {
        showToast('当前为本地预览模式，请在 tetratemple.vercel.app 中使用云端同步');
      }
    });
  }

  window.addEventListener('online', () => {
    pullCloudState(true);
  });

  window.addEventListener('pagehide', () => {
    if (syncMeta.dirty) {
      pushCloudState(true, { keepalive: true, forceConcurrent: true });
    }
  });

  document.addEventListener('visibilitychange', () => {
    const isHidden = document.visibilityState !== 'visible';
    document.body.classList.toggle('is-page-hidden', isHidden);
    if (!isHidden) {
      advanceActiveTimer();
      checkScheduledStageRollover();
      updateBars();
      wakeRenderLoop(true);
      pullCloudState(true);
    } else {
      stopRenderLoop();
      if (syncMeta.dirty || (syncState.available === true && syncState.hasSyncedOnce)) {
        pushCloudState(syncMeta.dirty, { keepalive: true, forceConcurrent: true });
      }
    }
  });

  // ================= SHEET & BUTTON WIRING =================
  function openSheet(el) {
    el.classList.remove('hidden');
    el.setAttribute('aria-hidden', 'false');
  }

  function closeSheet(el) {
    el.classList.add('hidden');
    el.setAttribute('aria-hidden', 'true');
    wakeRenderLoop(true);
  }

  document.getElementById('btn-to-menu').addEventListener('click', enterMenu);
  btnMenuRelease.addEventListener('click', () => {
    syncLotusUI();
    openSheet(releaseModal);
  });
  document.getElementById('btn-open-settings').addEventListener('click', openSettings);
  document.getElementById('btn-enter-snapped').addEventListener('click', () => {
    beginUnfoldToFace(snappedFaceId);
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
    updateScrollZones();
    wakeRenderLoop(true);
  }

  const ro = new ResizeObserver(resizeCanvases);
  ro.observe(phoneShell);
  window.addEventListener('resize', resizeCanvases);
  window.addEventListener('orientationchange', () => setTimeout(resizeCanvases, 120));
  resizeCanvases();
  setTimeout(resizeCanvases, 160);

  // iOS Safari / Standalone PWA keyboard viewport sync & auto-scroll focused editor to upper viewport
  let keyboardReleaseTimer = null;

  function isTextEditableElement(el) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA') return true;
    if (el.tagName === 'INPUT') {
      const t = (el.type || 'text').toLowerCase();
      return t === 'text' || t === 'search' || t === 'email' || t === 'url' || t === 'number';
    }
    return false;
  }

  function clearKeyboardEditingClasses() {
    document.querySelectorAll('.is-keyboard-editing').forEach((sc) => {
      if (!sc.querySelector('.inline-edit-box')) {
        sc.classList.remove('is-keyboard-editing');
      }
    });
  }

  function scrollEditorAnchorOnce(el, smooth = true) {
    if (!el || !document.body.contains(el)) return;
    const scroller = el.closest('.face-scroll-view, .dawn-result-scroll, .sheet-panel');
    if (!scroller) return;
    clearTimeout(keyboardReleaseTimer);
    scroller.classList.add('is-keyboard-editing');

    const anchor =
      el.closest('.published-card, .dawn-history-card, .gap-card, .inline-edit-box, .task-compose-form, .gap-compose-form, .dawn-insight-form, .lotus-field') ||
      el;
    const scRect = scroller.getBoundingClientRect();
    const anRect = anchor.getBoundingClientRect();
    const topClearance = scroller.classList.contains('sheet-panel') ? 54 : 108;
    const targetTop = Math.max(0, scroller.scrollTop + (anRect.top - scRect.top) - topClearance);
    scroller.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' });
  }

  function bringEditableToTop(el) {
    if (!isTextEditableElement(el)) return;
    scrollEditorAnchorOnce(el, true);
    setTimeout(() => {
      if (document.activeElement === el) scrollEditorAnchorOnce(el, true);
    }, 150);
    setTimeout(() => {
      if (document.activeElement === el) scrollEditorAnchorOnce(el, true);
    }, 360);
  }

  phoneShell.addEventListener('focusin', (e) => {
    if (isTextEditableElement(e.target)) {
      bringEditableToTop(e.target);
    }
  });

  phoneShell.addEventListener('focusout', () => {
    clearTimeout(keyboardReleaseTimer);
    keyboardReleaseTimer = setTimeout(() => {
      if (!isTextEditableElement(document.activeElement)) {
        clearKeyboardEditingClasses();
      }
    }, 240);
  });

  if (window.visualViewport) {
    const syncVisualViewport = () => {
      const active = document.activeElement;
      if (isTextEditableElement(active)) {
        if (window.innerWidth <= 480 || window.matchMedia('(display-mode: standalone)').matches) {
          window.scrollTo(0, 0);
        }
        scrollEditorAnchorOnce(active, true);
      }
    };
    window.visualViewport.addEventListener('resize', syncVisualViewport);
  }

  // ================= POINTER INTERACTIONS =================
  // 1. Face Canvas: drag green sky-ground plane in 3D (yaw + vertical pitch);
  //    in 「四面体」 sub-view, 1-finger drag rotates & 2-finger pinch / trackpad pinch / wheel zooms the space;
  //    vertical drag starting on the lower beige earth scrolls the long page smoothly!
  const facePtr = { down: false, lastX: 0, lastY: 0, scrollMode: false };
  const activeFacePointers = new Map();
  let lastPinchDist = 0;
  const farFloat = { x: 0, y: 0, vx: 0, vy: 0, lagX: 0, lagY: 0 };

  faceCanvas.addEventListener('pointerdown', (e) => {
    const rect = faceCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    activeFacePointers.set(e.pointerId, { x, y });

    if (currentFaceId === 'tetra' && activeFacePointers.size === 2) {
      const pts = Array.from(activeFacePointers.values());
      lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      facePtr.down = false;
    } else {
      facePtr.down = true;
      facePtr.lastX = x;
      facePtr.lastY = y;
      facePtr.scrollMode = y > height * 0.71;
    }
    faceCanvas.setPointerCapture(e.pointerId);
    wakeRenderLoop(true);
  });

  faceCanvas.addEventListener('pointermove', (e) => {
    const rect = faceCanvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (activeFacePointers.has(e.pointerId)) {
      activeFacePointers.set(e.pointerId, { x, y });
    }

    // Two-finger pinch-to-zoom in 「四面体」 sub-view
    if (currentFaceId === 'tetra' && activeFacePointers.size === 2) {
      const pts = Array.from(activeFacePointers.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      if (lastPinchDist > 8) {
        const ratio = dist / lastPinchDist;
        tetraZoomTarget = clamp(tetraZoomTarget * ratio, 0.52, 2.2);
      }
      lastPinchDist = dist;
      return;
    }

    if (!facePtr.down) return;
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

    // Distant floating character drifts very gently near center, staying tightly anchored to the meridian
    farFloat.lagX = clamp(farFloat.lagX + dx * 0.24, -20, 20);
    farFloat.lagY = clamp(farFloat.lagY + dy * 0.14, -10, 10);
  });

  function releaseFacePointer(e) {
    activeFacePointers.delete(e.pointerId);
    if (activeFacePointers.size < 2) lastPinchDist = 0;
    if (activeFacePointers.size === 0) facePtr.down = false;
  }

  faceCanvas.addEventListener('pointerup', releaseFacePointer);
  faceCanvas.addEventListener('pointercancel', releaseFacePointer);

  // Desktop trackpad pinch (ctrlKey) or wheel over the floating tetrahedron zooms 「四面体」 space
  faceCanvas.addEventListener('wheel', (e) => {
    if (currentFaceId !== 'tetra') return;
    const rect = faceCanvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const isPinch = e.ctrlKey;
    const overTetraArea = y < height * 0.68 && faceScrollView.scrollTop < 4;
    if (!isPinch && !overTetraArea) return;
    // Allow natural downward scroll into overview/34578 if already zoomed all the way out
    if (!isPinch && e.deltaY > 0 && tetraZoomTarget <= 0.54) return;

    e.preventDefault();
    const sensitivity = isPinch ? 0.009 : 0.0022;
    tetraZoomTarget = clamp(tetraZoomTarget * Math.exp(-e.deltaY * sensitivity), 0.52, 2.2);
    wakeRenderLoop(true);
  }, { passive: false });

  faceCanvas.addEventListener('dblclick', () => {
    if (currentFaceId === 'tetra') {
      tetraZoomTarget = 1.0;
      wakeRenderLoop(true);
    }
  });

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
    wakeRenderLoop(true);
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
        beginUnfoldToFace(hitId);
      } else {
        // Only trigger 「四面体」 when tapping strictly within the safe blank zone around the floating tetrahedron:
        // - Below the top utility bar (破 / 设置 buttons) + 16px buffer
        // - At least ~1.1cm (68px on iPhone 17 ~60.6pt/cm) above the bottom face title (观真 / 信美 / 化善 / 恒酣)
        const topBarEl = document.querySelector('.menu-top-bar');
        const titleEl = document.getElementById('btn-enter-snapped');
        const minY = topBarEl ? (topBarEl.getBoundingClientRect().bottom - rect.top + 16) : height * 0.14;
        const maxY = titleEl ? (titleEl.getBoundingClientRect().top - rect.top - 68) : height * 0.56;
        if (y > minY && y < maxY) {
          beginTetraSpaceTransition(x, y);
        }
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

  function renderFaceScene(nowSec, unfoldP = 1, rushP = 0) {
    const ctx = faceCtx;
    const pal = FACES[currentFaceId].palette;
    const isUnfolding = unfoldP < 0.999;
    const isRushing = rushP > 0.001;

    if (!facePtr.down) {
      faceCam.yaw += faceCam.vx;
      faceCam.pitch = clamp(faceCam.pitch + faceCam.vy, -0.34, 0.44);
      faceCam.vx *= 0.92;
      faceCam.vy *= 0.9;
    }

    // Update distant floating character (真/美/善/酣/四) with tight, subtle center-anchored parallax
    const floatDecay = facePtr.down ? 0.94 : 0.91;
    farFloat.lagX *= floatDecay;
    farFloat.lagY *= floatDecay;
    const targetFloatX = farFloat.lagX;
    const targetFloatY = farFloat.lagY + (faceCam.pitch - 0.04) * 14;
    farFloat.vx = (farFloat.vx + (targetFloatX - farFloat.x) * 0.068) * 0.84;
    farFloat.vy = (farFloat.vy + (targetFloatY - farFloat.y) * 0.068) * 0.84;
    farFloat.x += farFloat.vx;
    farFloat.y += farFloat.vy;

    const hoverX = Math.sin(nowSec * 0.75) * 1.4;
    const hoverY = Math.sin(nowSec * 1.18) * 3.2;
    const tiltZ = clamp(farFloat.vx * 0.22, -2.0, 2.0);
    const tiltY = clamp(-farFloat.x * 0.18 - farFloat.vx * 0.7, -10, 10);
    const tiltX = clamp(5 + (faceCam.pitch - 0.04) * 14 + farFloat.vy * 0.5, -8, 12);
    farChar.style.transform = `translate3d(${(farFloat.x + hoverX).toFixed(2)}px, ${(farFloat.y + hoverY).toFixed(2)}px, 0) rotateX(${tiltX.toFixed(2)}deg) rotateY(${tiltY.toFixed(2)}deg) rotateZ(${tiltZ.toFixed(2)}deg)`;

    // Clean, crisp subtle depth shadow that shifts softly with 3D perspective angle (cached to avoid idle DOM style churn)
    const shX = clamp(-tiltY * 0.22, -4, 4);
    const nextShadow = `${shX.toFixed(1)}px 8px 18px rgba(24, 52, 44, 0.24)`;
    if (nextShadow !== lastFarShadowStr) {
      lastFarShadowStr = nextShadow;
      farChar.style.textShadow = nextShadow;
    }

    // During unfold (0 -> 1): inner tetrahedron face tilts down and opens into the boundless ground
    // During dawn arrow-rush (rushP 0 -> 1): camera shoots straight toward the farthest horizon glow
    const invU = 1 - unfoldP;
    const rushEase = rushP * rushP * (3 - 2 * rushP);
    const effPitch = faceCam.pitch + invU * 0.54 - rushEase * 0.14;
    const horizonY = height * (0.715 + invU * 0.22 + rushEase * 0.32);
    const edgeY = horizonY + 14;
    const ctrlY = horizonY - 28 * unfoldP * (1 - rushEase);
    const farY = clamp(height * (0.105 + effPitch * 0.36 + rushEase * 0.24), -height * 0.08, horizonY - 90);
    const depthScale = (horizonY - farY) * (112 - effPitch * 44) * (0.45 + 0.55 * unfoldP) * (1 + rushEase * 1.45);

    // Exact Y coordinate of the farthest vanishing edge of the green perspective grid (extent = 3800)
    const gridFarEdgeY = farY + depthScale / 3800;

    // Position the clickable dawn hotspot right over the pre-dawn horizon glow (only write DOM when moved)
    const nextHorizonTop = `${gridFarEdgeY.toFixed(1)}px`;
    if (nextHorizonTop !== lastHorizonTopStr) {
      lastHorizonTopStr = nextHorizonTop;
      btnHorizonDawn.style.top = nextHorizonTop;
    }

    if (isRushing) {
      const fadeOut = clamp(1 - rushEase * 1.45, 0, 1);
      farCharWrap.style.opacity = fadeOut.toFixed(3);
      farCharWrap.style.transform = `translate(-50%, ${(rushEase * 160).toFixed(1)}px) scale(${(1 + rushEase * 1.4).toFixed(3)})`;
      standingWrap.style.opacity = clamp(1 - rushEase * 2.2, 0, 1).toFixed(3);
      standingWrap.style.transform = `translate(-50%, ${(6 + rushEase * 140).toFixed(1)}px) scale(${(1 + rushEase * 0.8).toFixed(3)})`;
      faceFooter.style.opacity = clamp(1 - rushEase * 2.4, 0, 1).toFixed(3);
    } else if (isUnfolding) {
      const uiAlpha = clamp((unfoldP - 0.22) / 0.78, 0, 1);
      farCharWrap.style.opacity = uiAlpha.toFixed(3);
      farCharWrap.style.transform = `translate(-50%, ${(invU * 34).toFixed(1)}px) scale(${(0.86 + 0.14 * unfoldP).toFixed(3)})`;
      standingWrap.style.opacity = uiAlpha.toFixed(3);
      standingWrap.style.transform = `translate(-50%, ${(6 + invU * 32).toFixed(1)}px)`;
      faceFooter.style.opacity = clamp((unfoldP - 0.35) / 0.65, 0, 1).toFixed(3);
    }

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
    const rushShift = isRushing ? (rushP * rushP * 1900) % step : 0;
    ctx.lineWidth = 0.95;

    // Batch all grid lines into 2 single stroke calls (major + minor) instead of 82 separate strokes per frame
    const majorSegs = [];
    const minorSegs = [];
    for (let v = -extent; v <= extent; v += step) {
      const target = Math.round(v / step) % 2 === 0 ? majorSegs : minorSegs;
      const segX = clipAndProjectPlaneSeg(-extent, v - rushShift, extent, v - rushShift, faceCam.yaw, farY, depthScale);
      if (segX) target.push(segX);
      const segZ = clipAndProjectPlaneSeg(v, -extent, v, extent, faceCam.yaw, farY, depthScale);
      if (segZ) target.push(segZ);
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.beginPath();
    for (let i = 0; i < minorSegs.length; i++) {
      const s = minorSegs[i];
      ctx.moveTo(s[0].x, s[0].y);
      ctx.lineTo(s[1].x, s[1].y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.21)';
    ctx.beginPath();
    for (let i = 0; i < majorSegs.length; i++) {
      const s = majorSegs[i];
      ctx.moveTo(s[0].x, s[0].y);
      ctx.lineTo(s[1].x, s[1].y);
    }
    ctx.stroke();

    const veilBottom = Math.max(height * 0.22, farY + height * 0.22);
    const depthVeil = ctx.createLinearGradient(0, 0, 0, veilBottom);
    depthVeil.addColorStop(0, 'rgba(28, 48, 43, 0.52)');
    depthVeil.addColorStop(0.55, 'rgba(46, 78, 69, 0.22)');
    depthVeil.addColorStop(1, 'rgba(46, 78, 69, 0)');
    ctx.fillStyle = depthVeil;
    ctx.fillRect(0, 0, width, veilBottom);

    // Pre-dawn horizon light (曙光: sun still below the dark horizon, gentle first light seeping behind 智/勇/仁/圣)
    if (gridFarEdgeY > 0 && gridFarEdgeY < edgeY) {
      const dawnBreath = 0.88 + 0.12 * Math.sin(nowSec * 0.65);

      ctx.save();
      // Clip to the sky above the farthest grid horizon so the dawn rises only from behind the horizon
      ctx.beginPath();
      ctx.rect(0, 0, width, gridFarEdgeY + 2);
      ctx.clip();

      // Broad soft pre-dawn sky blush
      const wideDawn = ctx.createRadialGradient(
        width * 0.5, gridFarEdgeY + 8, 4,
        width * 0.5, gridFarEdgeY + 8, width * 0.48
      );
      wideDawn.addColorStop(0, `rgba(255, 242, 212, ${(0.24 * dawnBreath).toFixed(3)})`);
      wideDawn.addColorStop(0.32, `rgba(214, 232, 218, ${(0.14 * dawnBreath).toFixed(3)})`);
      wideDawn.addColorStop(0.68, `rgba(126, 178, 158, ${(0.05 * dawnBreath).toFixed(3)})`);
      wideDawn.addColorStop(1, 'rgba(61, 97, 89, 0)');
      ctx.fillStyle = wideDawn;
      ctx.fillRect(0, Math.max(0, gridFarEdgeY - width * 0.5), width, width * 0.5 + 4);

      // Tighter warm rim right where the unseen sun is about to break the horizon
      const rushGlowMul = 1 + rushEase * 2.4;
      const coreDawn = ctx.createRadialGradient(
        width * 0.5, gridFarEdgeY + 2, 1,
        width * 0.5, gridFarEdgeY + 2, 58 * rushGlowMul
      );
      coreDawn.addColorStop(0, `rgba(255, 248, 226, ${clamp(0.38 * dawnBreath + rushEase * 0.58, 0, 0.96).toFixed(3)})`);
      coreDawn.addColorStop(0.45, `rgba(246, 234, 204, ${clamp(0.15 * dawnBreath + rushEase * 0.42, 0, 0.72).toFixed(3)})`);
      coreDawn.addColorStop(1, 'rgba(246, 232, 200, 0)');
      ctx.fillStyle = coreDawn;
      ctx.fillRect(0, 0, width, gridFarEdgeY + 4);
      ctx.restore();

      // Arrow-rush speed light rays streaming outward from the horizon dawn point
      if (isRushing) {
        ctx.save();
        const rayAlpha = Math.sin(rushP * Math.PI) * 0.34;
        ctx.strokeStyle = `rgba(255, 252, 240, ${rayAlpha.toFixed(3)})`;
        ctx.lineWidth = 1.2;
        for (let i = 0; i < 16; i++) {
          const ang = (i / 16) * Math.PI * 2;
          const r1 = 22 + rushEase * 30;
          const r2 = 120 + rushEase * 420;
          ctx.beginPath();
          ctx.moveTo(width * 0.5 + Math.cos(ang) * r1, gridFarEdgeY + Math.sin(ang) * r1);
          ctx.lineTo(width * 0.5 + Math.cos(ang) * r2, gridFarEdgeY + Math.sin(ang) * r2);
          ctx.stroke();
        }
        // Brightening dawn arrival veil
        if (rushP > 0.35) {
          const arrivalAlpha = clamp((rushP - 0.35) / 0.65, 0, 1);
          const arrivalBloom = ctx.createRadialGradient(
            width * 0.5, gridFarEdgeY, 10,
            width * 0.5, gridFarEdgeY, width * (0.6 + arrivalAlpha * 1.1)
          );
          arrivalBloom.addColorStop(0, `rgba(255, 252, 242, ${(arrivalAlpha * 0.92).toFixed(3)})`);
          arrivalBloom.addColorStop(0.55, `rgba(222, 238, 226, ${(arrivalAlpha * 0.68).toFixed(3)})`);
          arrivalBloom.addColorStop(1, `rgba(134, 187, 164, ${(arrivalAlpha * 0.38).toFixed(3)})`);
          ctx.fillStyle = arrivalBloom;
          ctx.fillRect(0, 0, width, height);
        }
        ctx.restore();
      }

      // Whisper-thin horizon boundary line catching the faint dawn at the center
      const hLineGrad = ctx.createLinearGradient(0, gridFarEdgeY, width, gridFarEdgeY);
      hLineGrad.addColorStop(0, 'rgba(255, 250, 238, 0.02)');
      hLineGrad.addColorStop(0.35, 'rgba(255, 248, 230, 0.11)');
      hLineGrad.addColorStop(0.5, `rgba(255, 246, 224, ${(0.32 * dawnBreath).toFixed(3)})`);
      hLineGrad.addColorStop(0.65, 'rgba(255, 248, 230, 0.11)');
      hLineGrad.addColorStop(1, 'rgba(255, 250, 238, 0.02)');
      ctx.strokeStyle = hLineGrad;
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(0, gridFarEdgeY);
      ctx.lineTo(width, gridFarEdgeY);
      ctx.stroke();
    }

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

    // Dissolving inner jade sanctuary triangle veil as the inner face unfolds into the vast ground
    if (isUnfolding) {
      const veilAlpha = Math.pow(invU, 1.35);
      ctx.save();
      const spread = 1 + unfoldP * 1.6;
      const apexY = height * (0.12 - unfoldP * 0.25);
      const baseY = horizonY + invU * 80;
      const halfW = width * 0.58 * spread;
      const triPts = [
        { x: width * 0.5, y: apexY },
        { x: width * 0.5 - halfW, y: baseY },
        { x: width * 0.5 + halfW, y: baseY },
      ];

      // Translucent jade portal glow opening outward
      const portalGrad = ctx.createRadialGradient(
        width * 0.5, height * 0.42, 10,
        width * 0.5, height * 0.42, width * (0.65 + unfoldP * 0.7)
      );
      portalGrad.addColorStop(0, `rgba(255, 255, 250, ${(0.82 * veilAlpha).toFixed(3)})`);
      portalGrad.addColorStop(0.55, `rgba(218, 238, 226, ${(0.58 * veilAlpha).toFixed(3)})`);
      portalGrad.addColorStop(1, 'rgba(218, 238, 226, 0)');
      ctx.fillStyle = portalGrad;
      ctx.fillRect(0, 0, width, height);

      // Luminous inner jade triangle rim expanding beyond viewport edges
      traceRoundedTri(ctx, triPts, 0.12);
      ctx.strokeStyle = `rgba(255, 255, 252, ${(0.9 * veilAlpha).toFixed(3)})`;
      ctx.lineWidth = 2.4 + invU * 3.0;
      ctx.stroke();
      ctx.restore();
    }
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

  function renderTetraTemple(ctx, dtSec, nowSec, { centerYRatio = 0.365, interactiveDown = false, updateSnapped = true, diveProgress = 0, zoom = 1.0, lightPoint = null } = {}) {
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#f8f1df');
    bgGrad.addColorStop(0.55, '#f2e6ca');
    bgGrad.addColorStop(1, '#ead9b6');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    const floatOffset = Math.sin(nowSec * 1.35) * 5.5 * (1 - diveProgress);
    const centerY = height * (centerYRatio + diveProgress * (0.46 - centerYRatio)) + floatOffset;

    // Warm pearlescent jade sanctuary aura
    const auraPulse = 0.93 + Math.sin(nowSec * 1.65) * 0.07;
    const aura = ctx.createRadialGradient(width * 0.5, centerY, 8, width * 0.5, centerY, 210 * auraPulse * (0.75 + 0.25 * zoom));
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
    if (diveProgress > 0 && enterTransition.active && enterTransition.faceId) {
      tetraQuat = quatSlerp(enterTransition.startQuat, TARGET_QUATS[enterTransition.faceId], Math.min(1, diveProgress * 1.25));
    } else if (!interactiveDown) {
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
    const scale = width * (0.305 * zoom + diveProgress * 1.18);
    const camDist = 4.2 - diveProgress * 1.1;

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

        // Lightweight pearlescent outer halo stroke (avoids expensive Safari ctx.shadowBlur Gaussian pass per face)
        ctx.strokeStyle = 'rgba(255, 254, 248, 0.34)';
        ctx.lineWidth = 4.6;
        ctx.stroke();
        ctx.fillStyle = jadeBody;
        ctx.fill();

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

        // Sanctuary face character (真 / 美 / 善 / 酣) — only show when face is clearly facing forward & clipped cleanly inside the rounded jade face
        if (f.frontZ > 0.14) {
          ctx.save();
          traceRoundedTri(ctx, f.pts, 0.15);
          ctx.clip();
          ctx.globalAlpha = clamp((f.frontZ - 0.14) * 1.35, 0, 0.94);
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const isHighlighted = updateSnapped && f.id === snappedFaceId;
          ctx.font = `600 ${isHighlighted ? 34 : 28}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
          // Fast crisp luminous edge without expensive per-frame text shadowBlur
          ctx.lineWidth = 2.6;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
          ctx.strokeText(face.boundary, cx, cy);
          ctx.fillStyle = '#4e3326';
          ctx.fillText(face.boundary, cx, cy);
          ctx.restore();
        }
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
      if (c.layer === 'front') drawCloud(ctx, c, 0.86 * (1 - diveProgress));
    }

    // Luminous celadon-jade portal bloom as camera passes into the tetrahedron
    if (diveProgress > 0.15) {
      const bloomAlpha = clamp((diveProgress - 0.15) / 0.85, 0, 1);
      const portalBloom = ctx.createRadialGradient(width * 0.5, centerY, 6, width * 0.5, centerY, width * (0.35 + bloomAlpha * 0.85));
      portalBloom.addColorStop(0, `rgba(255, 255, 252, ${(0.92 * bloomAlpha).toFixed(3)})`);
      portalBloom.addColorStop(0.55, `rgba(218, 238, 226, ${(0.78 * bloomAlpha).toFixed(3)})`);
      portalBloom.addColorStop(1, `rgba(182, 218, 200, ${(0.45 * bloomAlpha).toFixed(3)})`);
      ctx.fillStyle = portalBloom;
      ctx.fillRect(0, 0, width, height);
    }

    // Whitish glowing light point & soft veil when clicking empty space to enter 「四面体」 sub-view
    if (lightPoint) {
      const { x, y, phase, p } = lightPoint;
      ctx.save();
      if (phase === 'in') {
        const coreR = 14 + p * 84;
        const haloR = 32 + p * 195;
        const ptGrad = ctx.createRadialGradient(x, y, 2, x, y, haloR);
        ptGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.98 * (1 - p * 0.15)).toFixed(3)})`);
        ptGrad.addColorStop(0.28, `rgba(255, 253, 246, ${(0.82 * (1 - p * 0.1)).toFixed(3)})`);
        ptGrad.addColorStop(0.65, `rgba(255, 250, 238, ${(0.34 * p).toFixed(3)})`);
        ptGrad.addColorStop(1, 'rgba(255, 250, 238, 0)');
        ctx.fillStyle = ptGrad;
        ctx.fillRect(0, 0, width, height);

        // Expanding pearlescent ring
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.85 * (1 - p * 0.5)).toFixed(3)})`;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(x, y, coreR, 0, Math.PI * 2);
        ctx.stroke();

        // Gentle whole-screen white-ivory veil
        ctx.fillStyle = `rgba(255, 254, 248, ${(p * 0.42).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      } else {
        // Phase 'out': soft luminous veil fading away as view sharpens
        const fade = 1 - p;
        ctx.fillStyle = `rgba(255, 254, 248, ${(fade * 0.42).toFixed(3)})`;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.restore();
    }
  }

  function renderMenuScene(dtSec, nowSec, diveProgress = 0, lightPoint = null) {
    renderTetraTemple(menuCtx, dtSec, nowSec, {
      centerYRatio: 0.365,
      interactiveDown: menuPtr.down,
      updateSnapped: diveProgress === 0 && !lightPoint,
      diveProgress,
      lightPoint,
    });
  }

  // ================= LOW-POWER ADAPTIVE MAIN LOOP =================
  function isBlockingModalOpen() {
    if (!dawnResultView.classList.contains('hidden')) return true;
    if (!settingsModal.classList.contains('hidden')) return true;
    if (archiveModal && !archiveModal.classList.contains('hidden')) return true;
    if (!releaseModal.classList.contains('hidden')) return true;
    return false;
  }

  function hasActiveTransitionOrDrag() {
    if (dawnRushTransition.active || enterTransition.active || tetraSpaceTransition.active) return true;
    if (facePtr.down || menuPtr.down) return true;
    if (Math.abs(faceCam.vx) > 0.00025 || Math.abs(faceCam.vy) > 0.00025) return true;
    if (Math.abs(farFloat.vx) > 0.04 || Math.abs(farFloat.vy) > 0.04 || Math.abs(farFloat.x) > 0.25 || Math.abs(farFloat.y) > 0.25) return true;
    if (Math.hypot(tetraSpinVel.x, tetraSpinVel.y) > 0.003 || Math.abs(tetraZoomTarget - tetraZoom) > 0.002 || !!manualTargetFace) return true;
    return false;
  }

  function getTargetRenderIntervalMs() {
    if (document.hidden) return -1;
    const activeMotion = hasActiveTransitionOrDrag();
    if (isBlockingModalOpen() && !activeMotion) return -1;

    if (currentView === 'menu' || currentFaceId === 'tetra') {
      // Smooth 60fps while dragging/transitioning, energy-saving 24fps gentle idle float
      return activeMotion ? 0 : 42;
    }

    const p1 = isPage1Visible();
    const p3 = isPage3Visible();
    if (!p1 && !p3 && !activeMotion) {
      // Sitting on Page 2 (Tasks): zero canvas work needed!
      return -1;
    }
    if (activeMotion) return 0;
    if (p3) return 50; // 20fps silky qi-smoke helix
    return 100; // 10fps gentle ambient dawn breath on Page 1 (~90% less CPU/GPU on 120Hz screens)
  }

  function stopRenderLoop() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (idleTimerId !== null) {
      clearTimeout(idleTimerId);
      idleTimerId = null;
    }
  }

  function wakeRenderLoop(immediate = false) {
    if (!isAppInitialized || document.hidden) return;
    if (immediate) {
      stopRenderLoop();
      rafId = requestAnimationFrame(tick);
      return;
    }
    if (rafId === null && idleTimerId === null) {
      rafId = requestAnimationFrame(tick);
    }
  }

  function advanceActiveTimer() {
    const nowMs = Date.now();
    const clockDtSec = Math.min(1440 * 60, Math.max(0, (nowMs - lastTickTime) / 1000));
    lastTickTime = nowMs;

    if (isPaused || scrub.active) return;

    ensureCycleFresh();
    const goalMin = getFaceGoalMinutes(currentFaceId);
    const overtimeOk = !!(accumStore.overtimeAllowed && accumStore.overtimeAllowed[currentFaceId]);
    let nextMins;
    if (currentFaceId === 'tetra' || accumStore.manualOverride[currentFaceId]) {
      nextMins = (accumStore.minutes[currentFaceId] || 0) + clockDtSec / 60;
    } else {
      nextMins = Math.max(
        getEffectiveMinutes(currentFaceId),
        (accumStore.minutes[currentFaceId] || 0) + clockDtSec / 60
      );
    }

    // Cap at preset goal duration (shows 「已完成」) without setting global isPaused=true
    // or polluting manualOverride, so preset schedule & next rollover stay clean!
    if (!overtimeOk && nextMins >= goalMin) {
      const wasBelow = (accumStore.minutes[currentFaceId] || 0) < goalMin - 0.001;
      accumStore.minutes[currentFaceId] = goalMin;
      if (wasBelow) {
        markLocalAccumEdit();
        saveJSON(STORAGE_KEYS.ACCUM, accumStore);
        updateBars();
        scheduleCloudSync(true);
        showToast(`「${FACES[currentFaceId].shortTitle}」已填满预设 ${formatGoalHoursLabel(goalMin)} · 已完成`);
      }
    } else {
      accumStore.minutes[currentFaceId] = nextMins;
    }
  }

  function tick(ts) {
    rafId = null;
    const targetInterval = getTargetRenderIntervalMs();
    if (targetInterval < 0) return;

    const nowPerf = typeof ts === 'number' ? ts : performance.now();
    const dtSec = Math.min(0.08, Math.max(0.001, (nowPerf - lastFrameAnimMs) / 1000));
    lastFrameAnimMs = nowPerf;
    const nowSec = nowPerf * 0.001;

    let diveProgress = 0;
    let unfoldProgress = 1;
    let rushProgress = 0;
    let tetraLightPoint = null;

    if (dawnRushTransition.active) {
      const rawT = clamp((nowPerf - dawnRushTransition.startMs) / dawnRushTransition.durationMs, 0, 1);
      rushProgress = rawT;
      if (rawT >= 0.7 && !dawnRushTransition.opened) {
        dawnRushTransition.opened = true;
        openDawnResultView();
      }
      if (rawT >= 1) {
        dawnRushTransition.active = false;
      }
    } else if (enterTransition.active) {
      const rawT = clamp((nowPerf - enterTransition.startMs) / enterTransition.durationMs, 0, 1);
      if (rawT < 0.42) {
        diveProgress = easeInCubic(rawT / 0.42);
      } else {
        if (!enterTransition.switchedToFace) {
          enterTransition.switchedToFace = true;
          enterFace(enterTransition.faceId, { resetCam: true, announce: true });
        }
        unfoldProgress = easeOutCubic((rawT - 0.42) / 0.58);
      }
      if (rawT >= 1) {
        enterTransition.active = false;
        clearUnfoldOverlayStyles();
      }
    } else if (tetraSpaceTransition.active) {
      const rawT = clamp((nowPerf - tetraSpaceTransition.startMs) / tetraSpaceTransition.durationMs, 0, 1);
      if (rawT < 0.44) {
        const p = easeOutCubic(rawT / 0.44);
        tetraLightPoint = { x: tetraSpaceTransition.x, y: tetraSpaceTransition.y, phase: 'in', p };
        menuView.style.filter = `blur(${(p * 11).toFixed(2)}px) brightness(${(1 + p * 0.14).toFixed(3)})`;
      } else {
        if (!tetraSpaceTransition.switched) {
          tetraSpaceTransition.switched = true;
          menuView.style.filter = '';
          enterFace('tetra', { resetCam: true, announce: true });
        }
        const p = easeOutCubic((rawT - 0.44) / 0.56);
        tetraLightPoint = { x: tetraSpaceTransition.x, y: tetraSpaceTransition.y, phase: 'out', p };
        const blurPx = (1 - p) * 11;
        faceScrollView.style.filter = `blur(${blurPx.toFixed(2)}px) brightness(${(1 + (1 - p) * 0.14).toFixed(3)})`;
      }
      if (rawT >= 1) {
        tetraSpaceTransition.active = false;
        clearUnfoldOverlayStyles();
      }
    }

    // Smoothly ease 「四面体」 sub-view zoom
    tetraZoom += (tetraZoomTarget - tetraZoom) * Math.min(1, dtSec * 12);

    if (currentView === 'face') {
      if (currentFaceId === 'tetra') {
        renderTetraTemple(faceCtx, dtSec, nowSec, {
          centerYRatio: 0.43,
          interactiveDown: facePtr.down && !facePtr.scrollMode,
          updateSnapped: false,
          zoom: tetraZoom,
          lightPoint: tetraLightPoint,
        });
      } else {
        if (isPage1Visible() || hasActiveTransitionOrDrag()) {
          renderFaceScene(nowSec, unfoldProgress, rushProgress);
        }
        if (isPage3Visible()) {
          renderTrinityQiHelix(nowSec);
        }
      }
    } else {
      renderMenuScene(dtSec, nowSec, diveProgress, tetraLightPoint);
    }

    const nextInterval = getTargetRenderIntervalMs();
    if (nextInterval === 0) {
      rafId = requestAnimationFrame(tick);
    } else if (nextInterval > 0) {
      idleTimerId = setTimeout(() => {
        idleTimerId = null;
        if (!document.hidden && rafId === null) {
          rafId = requestAnimationFrame(tick);
        }
      }, nextInterval);
    }
  }

  const initialDetectedSlot = detectDefaultFace();
  let lastScheduledFaceId = initialDetectedSlot.inScheduledSlot ? initialDetectedSlot.faceId : null;

  function checkScheduledStageRollover() {
    ensureCycleFresh();
    const detected = detectDefaultFace();
    if (!detected.inScheduledSlot) return false;
    if (detected.faceId !== lastScheduledFaceId) {
      const prevFaceId = lastScheduledFaceId;
      lastScheduledFaceId = detected.faceId;
      if (prevFaceId && FACES[prevFaceId] && prevFaceId !== detected.faceId) {
        if (!isPaused) {
          const prevGoalMin = getFaceGoalMinutes(prevFaceId);
          const prevOvertime = !!(accumStore.overtimeAllowed && accumStore.overtimeAllowed[prevFaceId]);
          const elapsedSinceTickMin = Math.min(1440, Math.max(0, (Date.now() - lastTickTime) / 60000));
          const prevBase = Math.max(getEffectiveMinutes(prevFaceId), (accumStore.minutes[prevFaceId] || 0) + elapsedSinceTickMin);
          accumStore.minutes[prevFaceId] = !prevOvertime && prevBase >= prevGoalMin ? prevGoalMin : prevBase;
        } else {
          accumStore.minutes[prevFaceId] = getEffectiveMinutes(prevFaceId);
        }
      }
      // Even if the user paused the previous stage, arriving at the next stage's start time
      // automatically transitions to the new stage and runs according to the preset schedule!
      isPaused = false;
      lastTickTime = Date.now();
      accumStore.manualOverride[detected.faceId] = false;
      markLocalAccumEdit();
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);

      snappedFaceId = detected.faceId;
      if (currentView === 'face' && currentFaceId !== 'tetra') {
        enterFace(detected.faceId, { resetCam: false, announce: false });
      } else if (currentView === 'menu') {
        currentFaceId = detected.faceId;
        manualTargetFace = detected.faceId;
        renderMenuDots();
        syncPauseUI();
        updateBars();
        scheduleCloudSync(true);
      } else {
        // User is currently writing in 「四面体」: don't interrupt their view, just sync & let new stage run on schedule
        renderMenuDots();
        syncPauseUI();
        updateBars();
        scheduleCloudSync(true);
      }
      const slot = settings.slots[detected.faceId];
      showToast(`已到 ${slot.start} · 自动转入「${FACES[detected.faceId].shortTitle}」`);
      return true;
    }
    return false;
  }

  setInterval(() => {
    tickLotusCountdown();
    checkScheduledStageRollover();
    advanceActiveTimer();
    if (!document.hidden && !scrub.active) {
      updateBars();
    }
  }, 1000);

  // Energy-friendly background sync: skip completely when tab/PWA is hidden; pull every 25s when idle
  setInterval(() => {
    if (document.hidden) return;
    const accumSig = `${accumStore.cycleKey}:${Math.round((accumStore.minutes[currentFaceId] || 0) * 10)}:${isPaused ? 1 : 0}`;
    if (accumSig !== lastSavedAccumSig) {
      lastSavedAccumSig = accumSig;
      saveJSON(STORAGE_KEYS.ACCUM, accumStore);
    }
    const settingsOpen = !settingsModal.classList.contains('hidden');
    if (syncState.reason === 'local_preview') return;
    if (syncMeta.dirty) {
      pushCloudState(true, { keepalive: true });
    } else if (!scrub.active && !isEditingOverview && !settingsOpen) {
      pullCloudState(syncState.available !== true);
    }
  }, 25000);

  // ================= INIT =================
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const { faceId: initialFace } = detectDefaultFace();
  isAppInitialized = true;
  enterFace(initialFace, { resetCam: true, announce: false, fromSync: true });
  pullCloudState(true);
  wakeRenderLoop(true);
})();
