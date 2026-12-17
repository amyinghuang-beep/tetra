(() => {
  'use strict';

  const STORAGE_KEYS = {
    SETTINGS: 'tetra_space_settings_v2',
    NOTES: 'tetra_space_notes_v2',
    ACCUM: 'tetra_space_accum_v2',
    RELEASES: 'tetra_space_releases_v2',
  };

  const UNIFIED_PALETTE = {
    topShade: '#3d6159',
    skyTop: '#7eb99f',
    skyMid: '#a3d3ba',
    horizonMist: '#d7e9d4',
    earthTop: '#f6eedb',
    earthBottom: '#ead9b6',
    horizonLine: 'rgba(255, 255, 255, 0.72)',
    earthLine: 'rgba(130, 110, 78, 0.13)',
    skyMote: 'rgba(255, 255, 255, 0.52)',
    tetraRgb: [164, 214, 190],
  };

  const FACES = {
    zhen: {
      id: 'zhen',
      shortTitle: '观真',
      name: '观真得智',
      stand: '观',
      boundary: '真',
      fruit: '智',
      modelDesc: '收集数据（观）→ 预测模型（真：无瑕不轮回）→ 预期结果（智）',
      inputLabel: '此刻的「观」（观察 / 收集数据 / 临摹对象）',
      alignPlaceholder: '它如何对齐「真」？或卡在了哪里？',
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
      fruit: '勇',
      modelDesc: '收集数据（信）→ 预测模型（美：光明无垢）→ 预期结果（勇）',
      inputLabel: '此刻的「信」（感知 / 信赖的美与意象）',
      alignPlaceholder: '它如何对齐「美」？带来怎样的勇气？',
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
      fruit: '仁',
      modelDesc: '收集数据（化）→ 预测模型（善：最善的承载）→ 预期结果（仁）',
      inputLabel: '此刻的「化」（行动 / 转化 / 善的实践）',
      alignPlaceholder: '它如何对齐「善」？如何抵达「仁」？',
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
      fruit: '净',
      modelDesc: '收集数据（恒）→ 预测模型（酣：最酣的沉浸）→ 预期结果（净）',
      inputLabel: '此刻的「恒」（持续沉浸 / 稳定训练）',
      alignPlaceholder: '是否已触及「酣」并让震荡停下？',
      defaultStart: '20:00',
      defaultEnd: '06:00',
      palette: UNIFIED_PALETTE,
    },
  };

  const FACE_ORDER = ['zhen', 'mei', 'shan', 'han'];

  // ================= STATE =================
  const todayKey = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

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

  let notesByFace = loadJSON(STORAGE_KEYS.NOTES, {
    zhen: [],
    mei: [],
    shan: [],
    han: [],
  });

  let accumStore = loadJSON(STORAGE_KEYS.ACCUM, { date: todayKey(), minutes: { zhen: 0, mei: 0, shan: 0, han: 0 } });
  if (accumStore.date !== todayKey()) {
    accumStore = { date: todayKey(), minutes: { zhen: 0, mei: 0, shan: 0, han: 0 } };
    saveJSON(STORAGE_KEYS.ACCUM, accumStore);
  }

  let currentView = 'face'; // 'face' | 'menu'
  let currentFaceId = 'zhen';
  let snappedFaceId = 'zhen';
  let lastTickTime = Date.now();

  // Face camera: horizon and 观 stay still while yaw rotates sky/expanse & earth meridians
  const faceCam = {
    yaw: 0,
    vx: 0,
  };

  // ================= QUATERNION HELPERS FOR MAGNETIC TETRAHEDRON =================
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

  // Regular tetrahedron vertices centered at origin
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

  // Build canonical target quaternion for each face so its normal faces +Z (viewer) and stays upright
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
    // Screen +Y is down, so desired model vector mapped to +Y is -upProj
    const ym = { x: -upProj.x, y: -upProj.y, z: -upProj.z };
    const xm = vecNormalize(vecCross(ym, zm));
    const mat = [
      xm.x, xm.y, xm.z,
      ym.x, ym.y, ym.z,
      zm.x, zm.y, zm.z,
    ];
    TARGET_QUATS[tf.id] = mat3ToQuat(mat);
  }

  let tetraQuat = { ...TARGET_QUATS.zhen };
  let tetraSpinVel = { x: 0, y: 0 };
  let tetraProjectedFaces = [];

  // Sparse gentle clouds for Main Menu
  const clouds = [
    { x: 70, yRatio: 0.22, scale: 0.88, speed: 5.2, alpha: 0.32, layer: 'back' },
    { x: 280, yRatio: 0.45, scale: 1.0, speed: 4.0, alpha: 0.26, layer: 'back' },
    { x: 170, yRatio: 0.55, scale: 0.78, speed: 5.8, alpha: 0.2, layer: 'front' },
  ];

  // Sky motes for Face View
  const skyMotes = Array.from({ length: 64 }, () => ({
    angle: Math.random() * Math.PI * 2,
    heightRatio: 0.08 + Math.random() * 0.82,
    dist: 240 + Math.random() * 480,
    size: 0.9 + Math.random() * 1.9,
    phase: Math.random() * Math.PI * 2,
  }));

  // ================= DOM ELEMENTS =================
  const phoneShell = document.getElementById('phone-shell');
  const canvas = document.getElementById('space-canvas');
  const ctx = canvas.getContext('2d');

  const faceHud = document.getElementById('face-hud');
  const menuHud = document.getElementById('menu-hud');

  const farChar = document.getElementById('far-char');
  const standingChar = document.getElementById('standing-char');
  const faceProgressFill = document.getElementById('face-progress-fill');
  const faceProgressOverflow = document.getElementById('face-progress-overflow');
  const faceProgressOverflowFill = document.getElementById('face-progress-overflow-fill');
  const faceProgressCaption = document.getElementById('face-progress-caption');

  const menuFaceTitle = document.getElementById('menu-face-title');
  const menuFaceSubtitle = document.getElementById('menu-face-subtitle');
  const menuProgressFill = document.getElementById('menu-progress-fill');
  const menuProgressOverflow = document.getElementById('menu-progress-overflow');
  const menuProgressOverflowFill = document.getElementById('menu-progress-overflow-fill');
  const menuAccumLabel = document.getElementById('menu-accum-label');
  const menuFaceDots = document.getElementById('menu-face-dots');

  const practiceDrawer = document.getElementById('practice-drawer');
  const drawerTitle = document.getElementById('drawer-title');
  const drawerModelDesc = document.getElementById('drawer-model-desc');
  const practiceInputLabel = document.getElementById('practice-input-label');
  const practiceInput = document.getElementById('practice-input');
  const practiceAlignInput = document.getElementById('practice-align-input');
  const practiceForm = document.getElementById('practice-form');
  const practiceList = document.getElementById('practice-list');

  const settingsModal = document.getElementById('settings-modal');
  const settingsRows = document.getElementById('settings-rows');
  const targetHoursInput = document.getElementById('target-hours-input');
  const settingsForm = document.getElementById('settings-form');

  const releaseModal = document.getElementById('release-modal');
  const releaseCustomInput = document.getElementById('release-custom-input');
  const toastEl = document.getElementById('toast');

  // ================= TIME & PROGRESS LOGIC =================
  function parseMinutes(hhmm) {
    const [h, m] = (hhmm || '00:00').split(':').map(Number);
    return (h * 60 + m) % 1440;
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
    for (const id of FACE_ORDER) {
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

  function applyProgressBar(fillEl, overflowWrapEl, overflowFillEl, minutes, targetHours) {
    const goalMin = Math.max(30, targetHours * 60);
    if (minutes <= goalMin) {
      overflowWrapEl.classList.add('hidden');
      const pct = Math.min(100, (minutes / goalMin) * 100);
      fillEl.style.width = `${pct.toFixed(2)}%`;
      fillEl.style.opacity = pct > 0.15 ? '1' : '0';
    } else {
      fillEl.style.width = '100%';
      fillEl.style.opacity = '1';
      overflowWrapEl.classList.remove('hidden');
      const extraMin = minutes - goalMin;
      const extraPct = Math.min(100, Math.max(14, (extraMin / goalMin) * 100));
      overflowFillEl.style.width = `${extraPct.toFixed(2)}%`;
    }
  }

  function updateBars() {
    const targetHours = Number(settings.targetHours) || 4;
    const slot = settings.slots[currentFaceId];
    const faceMins = getEffectiveMinutes(currentFaceId);

    applyProgressBar(faceProgressFill, faceProgressOverflow, faceProgressOverflowFill, faceMins, targetHours);
    faceProgressCaption.textContent = faceMins > targetHours * 60
      ? `${slot.start} – ${slot.end} · 已超出 ${targetHours}h（${formatDurationWithSeconds(faceMins)}）`
      : `${slot.start} – ${slot.end} · ${formatDurationWithSeconds(faceMins)} / ${targetHours}h`;

    const snapFace = FACES[snappedFaceId];
    const snapSlot = settings.slots[snappedFaceId];
    const snapMins = getEffectiveMinutes(snappedFaceId);
    menuFaceTitle.textContent = snapFace.shortTitle;
    menuFaceSubtitle.textContent = `${snapFace.name} · ${snapSlot.start} – ${snapSlot.end}`;
    applyProgressBar(menuProgressFill, menuProgressOverflow, menuProgressOverflowFill, snapMins, targetHours);
    menuAccumLabel.textContent = snapMins > targetHours * 60
      ? `已累积时间 · ${formatDurationWithSeconds(snapMins)}（已越过 ${targetHours}h）`
      : `已累积时间 · ${formatDurationWithSeconds(snapMins)}`;
  }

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
      faceCam.vx = 0;
    }

    faceHud.classList.add('active');
    menuHud.classList.remove('active');
    renderPracticeList();
    updateBars();

    if (announce) {
      showToast(`已站在「${face.boundary}」之面 · ${face.name}`);
    }
  }

  function enterMenu() {
    currentView = 'menu';
    document.body.dataset.view = 'menu';
    snappedFaceId = currentFaceId;
    tetraQuat = { ...TARGET_QUATS[currentFaceId] };
    tetraSpinVel = { x: 0, y: 0 };

    faceHud.classList.remove('active');
    menuHud.classList.add('active');
    renderMenuDots();
    updateBars();
  }

  function renderMenuDots() {
    menuFaceDots.innerHTML = '';
    for (const id of FACE_ORDER) {
      const face = FACES[id];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `menu-dot-btn ${id === snappedFaceId ? 'active' : ''}`;
      btn.textContent = face.boundary;
      btn.title = face.name;
      btn.addEventListener('click', () => {
        snappedFaceId = id;
        tetraSpinVel = { x: 0, y: 0 };
        renderMenuDots();
        updateBars();
      });
      menuFaceDots.appendChild(btn);
    }
  }

  // ================= PRACTICE DRAWER =================
  function renderPracticeList() {
    const face = FACES[currentFaceId];
    const items = notesByFace[currentFaceId] || [];

    drawerTitle.textContent = `${face.name} · 三要素训练`;
    drawerModelDesc.textContent = face.modelDesc;
    practiceInputLabel.textContent = face.inputLabel;
    practiceAlignInput.placeholder = face.alignPlaceholder;

    practiceList.innerHTML = '';
    if (items.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'practice-item';
      empty.innerHTML = `<div class="practice-item-align">写下此刻「${face.stand}」的收集或临摹对象，对齐「${face.boundary}」。</div>`;
      practiceList.appendChild(empty);
      return;
    }

    for (const item of items) {
      const li = document.createElement('li');
      li.className = `practice-item ${item.settled ? 'settled' : ''}`;
      li.innerHTML = `
        <div class="practice-item-text">${escapeHTML(item.text)}</div>
        ${item.align ? `<div class="practice-item-align">对齐「${face.boundary}」：${escapeHTML(item.align)}</div>` : ''}
        <div class="practice-item-foot">
          <span class="practice-item-time">${item.time}</span>
          <button type="button" class="settle-btn">${item.settled ? `已入识 · 得${face.fruit}` : `标记入识（得${face.fruit}）`}</button>
        </div>
      `;
      li.querySelector('.settle-btn').addEventListener('click', () => {
        item.settled = !item.settled;
        saveJSON(STORAGE_KEYS.NOTES, notesByFace);
        renderPracticeList();
        if (item.settled) {
          showToast(`摸到容器边界，已得「${face.fruit}」`);
        }
      });
      practiceList.appendChild(li);
    }
  }

  practiceForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = practiceInput.value.trim();
    if (!text) return;

    const align = practiceAlignInput.value.trim();
    const now = new Date();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

    notesByFace[currentFaceId] = notesByFace[currentFaceId] || [];
    notesByFace[currentFaceId].unshift({ id: Date.now(), text, align, time: timeStr, settled: false });
    saveJSON(STORAGE_KEYS.NOTES, notesByFace);
    practiceInput.value = '';
    practiceAlignInput.value = '';
    renderPracticeList();
    showToast('已落入当前面向');
  });

  // ================= SETTINGS MODAL =================
  function openSettings() {
    settingsRows.innerHTML = '';
    for (const id of FACE_ORDER) {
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
    showToast('默认时段与目标已更新');
  });

  document.getElementById('btn-reset-settings').addEventListener('click', () => {
    settings = defaultSettings();
    saveJSON(STORAGE_KEYS.SETTINGS, settings);
    openSettings();
    showToast('已恢复默认设置（4h 基准）');
  });

  // ================= SMALL CONTAINER RELEASE =================
  document.getElementById('release-chips').addEventListener('click', (e) => {
    const btn = e.target.closest('.chip-btn');
    if (!btn) return;
    document.querySelectorAll('.chip-btn').forEach((c) => c.classList.remove('selected'));
    btn.classList.add('selected');
    releaseCustomInput.value = btn.dataset.chip || '';
  });

  document.getElementById('btn-confirm-release').addEventListener('click', () => {
    const label = releaseCustomInput.value.trim() || '狭小震荡容器';
    const releases = loadJSON(STORAGE_KEYS.RELEASES, []);
    releases.unshift({ label, time: new Date().toISOString() });
    saveJSON(STORAGE_KEYS.RELEASES, releases.slice(0, 50));

    releaseCustomInput.value = '';
    document.querySelectorAll('.chip-btn').forEach((c) => c.classList.remove('selected'));
    closeSheet(releaseModal);
    showToast(`已放下「${label}」`);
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
  document.getElementById('btn-standing-practice').addEventListener('click', () => openSheet(practiceDrawer));
  document.getElementById('btn-menu-release').addEventListener('click', () => openSheet(releaseModal));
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
    toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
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

  // ================= CANVAS SIZING TO IPHONE 17 SHELL =================
  let width = 402;
  let height = 874;
  let dpr = 1;

  function resizeCanvas() {
    const rect = phoneShell.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const ro = new ResizeObserver(resizeCanvas);
  ro.observe(phoneShell);
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  // ================= POINTER DRAG INTERACTION =================
  const pointer = {
    down: false,
    lastX: 0,
    lastY: 0,
    movedDist: 0,
  };

  function getLocalXY(e) {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  canvas.addEventListener('pointerdown', (e) => {
    const pos = getLocalXY(e);
    pointer.down = true;
    pointer.lastX = pos.x;
    pointer.lastY = pos.y;
    pointer.movedDist = 0;
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointer.down) return;
    const pos = getLocalXY(e);
    const dx = pos.x - pointer.lastX;
    const dy = pos.y - pointer.lastY;
    pointer.lastX = pos.x;
    pointer.lastY = pos.y;
    pointer.movedDist += Math.hypot(dx, dy);

    if (currentView === 'face') {
      // Rotate surrounding expanse/meridians while horizon & 观 stay still
      faceCam.vx = -dx * 0.0055;
      faceCam.yaw += faceCam.vx;
    } else {
      // Rotate 3D tetrahedron in space via quaternion trackball
      const rx = dy * 0.011;
      const ry = dx * 0.011;
      const qy = quatFromAxisAngle(0, 1, 0, ry);
      const qx = quatFromAxisAngle(1, 0, 0, rx);
      tetraQuat = quatNormalize(quatMultiply(qy, quatMultiply(qx, tetraQuat)));
      tetraSpinVel = { x: rx, y: ry };
      updateNearestSnappedFace();
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!pointer.down) return;
    pointer.down = false;

    if (currentView === 'menu' && pointer.movedDist < 8) {
      const pos = getLocalXY(e);
      const hitId = hitTestTetraFace(pos.x, pos.y);
      if (hitId) {
        enterFace(hitId, { resetCam: true, announce: true });
      }
    }
  });

  canvas.addEventListener('pointercancel', () => {
    pointer.down = false;
  });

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

  // ================= SCENE 1: VAST HORIZONTAL GREEN PLAIN + CURVED FOREGROUND =================
  function clipAndProjectPlaneSeg(x1, z1, x2, z2, yaw, farY, depthScale) {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);

    const rx1 = x1 * cy - z1 * sy;
    const rz1 = x1 * sy + z1 * cy;
    const rx2 = x2 * cy - z2 * sy;
    const rz2 = x2 * sy + z2 * cy;

    const nearZ = 82;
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
    const face = FACES[currentFaceId];
    const pal = face.palette;

    if (!pointer.down) {
      faceCam.yaw += faceCam.vx;
      faceCam.vx *= 0.92;
    }

    // Curved foreground boundary around ~71.5% down the screen (stay still!)
    const horizonY = height * 0.715;
    const edgeY = horizonY + 14;
    const ctrlY = horizonY - 28; // Quadratic curve apex at horizonY - 7
    const farY = height * 0.03;  // Infinite far horizon near top of screen
    const depthScale = (horizonY - farY) * 112;

    // 1. Vast Green Horizontal Ground Expanse with Far-Distance Shading
    const skyGrad = ctx.createLinearGradient(0, 0, 0, edgeY);
    skyGrad.addColorStop(0, pal.topShade);
    skyGrad.addColorStop(0.26, pal.skyTop);
    skyGrad.addColorStop(0.72, pal.skyMid);
    skyGrad.addColorStop(1, pal.horizonMist);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, width, edgeY + 2);

    // 2. Vast Horizontal 3D Perspective Ground Grid (receding flat away from 观 toward 真)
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
      ctx.strokeStyle = isMajor ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.11)';

      // X-parallel grid lines
      const segX = clipAndProjectPlaneSeg(-extent, v, extent, v, faceCam.yaw, farY, depthScale);
      if (segX) {
        ctx.beginPath();
        ctx.moveTo(segX[0].x, segX[0].y);
        ctx.lineTo(segX[1].x, segX[1].y);
        ctx.stroke();
      }

      // Z-parallel grid lines
      const segZ = clipAndProjectPlaneSeg(v, -extent, v, extent, faceCam.yaw, farY, depthScale);
      if (segZ) {
        ctx.beginPath();
        ctx.moveTo(segZ[0].x, segZ[0].y);
        ctx.lineTo(segZ[1].x, segZ[1].y);
        ctx.stroke();
      }
    }

    // Top-edge atmospheric depth shading over the receding horizon ("shading 变暗以表现远近关系")
    const depthVeil = ctx.createLinearGradient(0, 0, 0, height * 0.25);
    depthVeil.addColorStop(0, 'rgba(30, 52, 46, 0.52)');
    depthVeil.addColorStop(0.55, 'rgba(46, 78, 69, 0.22)');
    depthVeil.addColorStop(1, 'rgba(46, 78, 69, 0)');
    ctx.fillStyle = depthVeil;
    ctx.fillRect(0, 0, width, height * 0.25);

    // Subtle light motes drifting low across the vast plain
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

    // 3. Lower Curved Warm Earth Foreground (地面是弧的，没有网格线)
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

    // 4. Steady Curved Boundary Arc (stay still!)
    ctx.strokeStyle = pal.horizonLine;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, edgeY);
    ctx.quadraticCurveTo(width * 0.5, ctrlY, width, edgeY);
    ctx.stroke();
  }

  // ================= SCENE 2: ROLLING CLOUDS + MAGNETIC TETRAHEDRON =================
  function drawCloud(c, alphaMul = 1) {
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

  function renderMenuScene(dtSec) {
    // Warm cream-beige backdrop matching the earth tone ("四面体界面的背景一样是米色的")
    const snapFace = FACES[snappedFaceId];
    const [tr, tg, tb] = snapFace.palette.tetraRgb;
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, '#f8f1df');
    bgGrad.addColorStop(0.55, '#f2e6ca');
    bgGrad.addColorStop(1, '#e8d6b2');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle soft jade aura behind the tetrahedron
    const centerY = height * 0.37;
    const aura = ctx.createRadialGradient(width * 0.5, centerY, 12, width * 0.5, centerY, 210);
    aura.addColorStop(0, `rgba(${tr}, ${tg}, ${tb}, 0.28)`);
    aura.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = aura;
    ctx.fillRect(0, 0, width, height);

    // Update & draw background rolling clouds
    for (const c of clouds) {
      c.x += c.speed * dtSec;
      if (c.x > width + 140) c.x = -140;
      if (c.layer === 'back') drawCloud(c, 1.35);
    }

    // Physics / Magnetic snap of the 3D tetrahedron
    if (!pointer.down) {
      const speed = Math.hypot(tetraSpinVel.x, tetraSpinVel.y);
      if (speed > 0.004) {
        const qy = quatFromAxisAngle(0, 1, 0, tetraSpinVel.y);
        const qx = quatFromAxisAngle(1, 0, 0, tetraSpinVel.x);
        tetraQuat = quatNormalize(quatMultiply(qy, quatMultiply(qx, tetraQuat)));
        tetraSpinVel.x *= 0.9;
        tetraSpinVel.y *= 0.9;
        updateNearestSnappedFace();
      } else {
        tetraSpinVel.x = 0;
        tetraSpinVel.y = 0;
        tetraQuat = quatSlerp(tetraQuat, TARGET_QUATS[snappedFaceId], Math.min(1, dtSec * 6.5));
      }
    }

    // Render 3D Tetrahedron
    const mat = quatToMat3(tetraQuat);
    const scale = width * 0.29;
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
      return { id: tf.id, pts: pts2, avgZ, frontZ: normal.z };
    }).sort((a, b) => a.avgZ - b.avgZ);

    tetraProjectedFaces = sorted;

    for (const f of sorted) {
      const face = FACES[f.id];
      const isFront = f.frontZ > 0.05;
      const isSnapped = f.id === snappedFaceId;

      ctx.beginPath();
      ctx.moveTo(f.pts[0].x, f.pts[0].y);
      ctx.lineTo(f.pts[1].x, f.pts[1].y);
      ctx.lineTo(f.pts[2].x, f.pts[2].y);
      ctx.closePath();

      const fillAlpha = isFront ? (isSnapped ? 0.72 : 0.44) : 0.16;
      ctx.fillStyle = `rgba(122, 182, 155, ${fillAlpha})`;
      ctx.fill();

      ctx.strokeStyle = isSnapped
        ? 'rgba(255, 255, 255, 0.95)'
        : `rgba(78, 51, 38, ${isFront ? 0.28 : 0.12})`;
      ctx.lineWidth = isSnapped ? 2 : 1.1;
      ctx.stroke();

      // Write 真 / 美 / 善 / 酣 directly on the faces in PingFang SC
      if (isFront) {
        const cx = (f.pts[0].x + f.pts[1].x + f.pts[2].x) / 3;
        const cy = (f.pts[0].y + f.pts[1].y + f.pts[2].y) / 3;
        ctx.save();
        ctx.globalAlpha = Math.min(1, Math.max(0.28, f.frontZ * 1.15));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `600 ${isSnapped ? 38 : 26}px "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif`;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(42, 74, 60, 0.28)';
        ctx.shadowBlur = 10;
        ctx.fillText(face.boundary, cx, cy);
        ctx.restore();
      }
    }

    // Foreground wispy clouds passing gently around the lower edge
    for (const c of clouds) {
      if (c.layer === 'front') drawCloud(c, 1.15);
    }
  }

  // ================= MAIN LOOP =================
  function tick(ts) {
    const nowMs = Date.now();
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - lastTickTime) / 1000));
    lastTickTime = nowMs;

    // Accumulate active viewing time into currentFaceId when in Face View
    if (currentView === 'face') {
      accumStore.minutes[currentFaceId] = (accumStore.minutes[currentFaceId] || 0) + dtSec / 60;
      renderFaceScene(ts * 0.001);
    } else {
      renderMenuScene(dtSec);
    }

    requestAnimationFrame(tick);
  }

  // Live seconds update every 1s; persist accumulated time every 5s
  setInterval(updateBars, 1000);
  setInterval(() => {
    saveJSON(STORAGE_KEYS.ACCUM, accumStore);
  }, 5000);

  // ================= INIT =================
  const { faceId: initialFace } = detectDefaultFace();
  enterFace(initialFace, { resetCam: true, announce: false });
  requestAnimationFrame(tick);
})();
