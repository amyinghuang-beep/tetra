// Vercel Serverless Function: Zero-Data-Loss Cross-Device Sync for TetraTemple (iPhone <-> Mac)
// Uses Upstash Redis REST API (UPSTASH_REDIS_REST_URL / KV_REST_API_URL).
// GUARANTEES:
// 1. Non-destructive per-item ID union merge across tasks, insights (智勇仁净), boundary notes (真美善酣), and stand notes (观信化恒).
//    A stale or empty device can NEVER erase notes written on another device!
// 2. Items are ONLY removed across devices when explicitly deleted (tracked via deletedIds tombstones).
// 3. Automatic append-only revision backup ring (latest 50 content snapshots) in Redis for instant recovery.

const ALL_FACES = ['zhen', 'mei', 'shan', 'han', 'tetra'];
const GAP_SLOTS = ['gap_0', 'gap_1', 'gap_2', 'gap_3'];
const MAX_HISTORY_SNAPSHOTS = 50;
const TRASH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days retention

function sanitizeRoom(raw) {
  const cleaned = String(raw || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40);
  return cleaned || 'default';
}

function getRedisConfig() {
  const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  return { url, token };
}

function parseStoredValue(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }
  return raw;
}

async function redisCommand(url, token, cmdArray) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(cmdArray),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Redis error ${res.status}: ${text}`);
  }
  return res.json();
}

function mergeDeletedIds(a, b) {
  const out = {};
  const addFrom = (src) => {
    if (!src || typeof src !== 'object') return;
    for (const [k, v] of Object.entries(src)) {
      const ts = Number(v) || 0;
      if (ts > (out[k] || 0)) out[k] = ts;
    }
  };
  addFrom(a);
  addFrom(b);
  // Keep at most 1000 most recent tombstones so payload stays compact
  const entries = Object.entries(out);
  if (entries.length > 1000) {
    entries.sort((x, y) => y[1] - x[1]);
    return Object.fromEntries(entries.slice(0, 1000));
  }
  return out;
}

function getItemVersionTs(item) {
  if (!item || typeof item !== 'object') return 0;
  return Math.max(
    Number(item.updatedAt) || 0,
    Number(item.completedAt) || 0,
    Number(item.id) || 0
  );
}

function mergeItemList(listA, listB, deletedIds) {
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
          // Tie-breaker: never lose edited content or completion metadata
          const prevLen = String(prev.text || '').length + (prev.done ? 10 : 0);
          const curLen = String(item.text || '').length + (item.done ? 10 : 0);
          if (curLen > prevLen) byId.set(key, item);
        }
      }
    }
  };

  ingest(listA);
  ingest(listB);

  const merged = [];
  for (const [key, item] of byId.entries()) {
    const delTs = Number(deletedIds && deletedIds[key]) || 0;
    const itemTs = getItemVersionTs(item);
    // Only omit an item if it was EXPLICITLY deleted at or after its last edit
    if (delTs > 0 && delTs >= itemTs) continue;
    merged.push(item);
  }

  merged.sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0));
  return merged;
}

function mergeFaceCollection(colA, colB, deletedIds) {
  const out = {};
  for (const face of ALL_FACES) {
    out[face] = mergeItemList(colA && colA[face], colB && colB[face], deletedIds);
  }
  return out;
}

function mergeGapCollection(colA, colB, deletedIds) {
  const out = {};
  for (const slot of GAP_SLOTS) {
    out[slot] = mergeItemList(colA && colA[slot], colB && colB[slot], deletedIds);
  }
  return out;
}

function mergeOverviews(ovA, ovB, incomingIsNewer) {
  const out = {};
  for (const face of ALL_FACES) {
    const a = String((ovA && ovA[face]) || '');
    const b = String((ovB && ovB[face]) || '');
    if (a && !b) out[face] = a;
    else if (b && !a) out[face] = b;
    else out[face] = incomingIsNewer ? b : a;
  }
  return out;
}

function normalizeCycleDay(rawKey) {
  const s = String(rawKey || '').trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : s;
}

function mergeAccumStore(existing, incoming) {
  const ex = existing && existing.accumStore;
  const inc = incoming && incoming.accumStore;
  const exVer = Number(existing && existing.accumVersion) || 0;
  const incVer = Number(incoming && incoming.accumVersion) || 0;
  const isExplicitEdit = Boolean(incoming && incoming.explicitAccumEdit);

  if (!ex || !ex.minutes) {
    const cleanInc = inc
      ? { ...inc, cycleKey: normalizeCycleDay(inc.cycleKey) }
      : { cycleKey: '', minutes: {}, manualOverride: {}, overtimeAllowed: {} };
    return {
      accumStore: cleanInc,
      accumVersion: Math.max(exVer, incVer, isExplicitEdit ? 1 : 0),
      incomingWon: true,
    };
  }
  if (!inc || !inc.minutes) {
    return {
      accumStore: { ...ex, cycleKey: normalizeCycleDay(ex.cycleKey) },
      accumVersion: exVer,
      incomingWon: false,
    };
  }

  // Compare ONLY calendar cycle day (YYYY-MM-DD), stripping legacy "@HH:MM" suffix so changing
  // 恒酣 start time (e.g. 22:00 -> 21:00) NEVER causes "@22:00" > "@21:00" to reject drags!
  const exDay = normalizeCycleDay(ex.cycleKey);
  const incDay = normalizeCycleDay(inc.cycleKey);
  if (incDay && exDay && incDay !== exDay && !isExplicitEdit) {
    const pickInc = incDay > exDay;
    const chosen = pickInc ? inc : ex;
    return {
      accumStore: { ...chosen, cycleKey: pickInc ? incDay : exDay },
      accumVersion: Math.max(exVer, incVer),
      incomingWon: pickInc,
    };
  }

  // Clock-independent logical version check:
  // - An explicit live user drag/pause/undo (isExplicitEdit=true) ALWAYS wins & bumps accumVersion = max + 1,
  //   even if this device just woke from background with an older accumVersion or skewed clock!
  // - Background heartbeats / non-edit syncs (isExplicitEdit=false) NEVER overwrite a newer accumVersion.
  const incomingWins = isExplicitEdit || (incVer > exVer);
  const existingWins = !incomingWins && exVer > incVer;
  const exSchema = Number(ex.overrideSchema) || 0;
  const incSchema = Number(inc.overrideSchema) || 0;
  const nextSchema = Math.max(exSchema, incSchema);

  const minutes = {};
  const manualOverride = {};
  const overtimeAllowed = {};
  for (const face of ALL_FACES) {
    const em = Math.max(0, Number(ex.minutes[face]) || 0);
    const im = Math.max(0, Number(inc.minutes[face]) || 0);
    // Ignore polluted manualOverride flags from legacy pre-v82 clients once upgraded to schema >= 2
    const exOv = (nextSchema >= 2 && exSchema < 2) ? false : !!(ex.manualOverride && ex.manualOverride[face]);
    const incOv = (nextSchema >= 2 && incSchema < 2) ? false : !!(inc.manualOverride && inc.manualOverride[face]);
    const exOt = !!(ex.overtimeAllowed && ex.overtimeAllowed[face]);
    const incOt = !!(inc.overtimeAllowed && inc.overtimeAllowed[face]);

    if (incomingWins) {
      minutes[face] = im;
      manualOverride[face] = incOv;
      overtimeAllowed[face] = incOt;
    } else if (existingWins) {
      minutes[face] = em;
      manualOverride[face] = exOv;
      overtimeAllowed[face] = exOt;
    } else {
      // Same version & not an explicit scrub: allow normal forward timer ticking, never re-pollute manualOverride
      minutes[face] = Math.max(em, im);
      manualOverride[face] = exOv || incOv;
      overtimeAllowed[face] = exOt || incOt;
    }
  }

  const nextVer = isExplicitEdit
    ? Math.max(exVer, incVer) + 1
    : Math.max(exVer, incVer);

  return {
    accumStore: {
      cycleKey: (incomingWins ? incDay : exDay) || incDay || exDay,
      overrideSchema: nextSchema,
      minutes,
      manualOverride,
      overtimeAllowed,
    },
    accumVersion: nextVer,
    incomingWon: incomingWins,
  };
}

function contentFingerprint(state) {
  if (!state || typeof state !== 'object') return '';
  const summary = {};
  for (const colKey of ['tasksByFace', 'insightsByFace', 'boundaryNotesByFace', 'standNotesByFace']) {
    const col = state[colKey] || {};
    summary[colKey] = {};
    for (const face of ALL_FACES) {
      const list = Array.isArray(col[face]) ? col[face] : [];
      summary[colKey][face] = list.map((it) => `${it.id}:${getItemVersionTs(it)}:${String(it.text || '').length}:${it.done ? 1 : 0}`);
    }
  }
  const gaps = state.gapNotesBySlot || {};
  summary.gapNotesBySlot = {};
  for (const slot of GAP_SLOTS) {
    const list = Array.isArray(gaps[slot]) ? gaps[slot] : [];
    summary.gapNotesBySlot[slot] = list.map((it) => `${it.id}:${getItemVersionTs(it)}:${String(it.text || '').length}`);
  }
  return JSON.stringify(summary);
}

function mergeTrashItems(listA, listB, purgedTrashIds, nowMs) {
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

  const merged = [];
  for (const [trashKey, entry] of byKey.entries()) {
    const trashedAt = Number(entry.trashedAt) || 0;
    const purgedAt = Number(purgedTrashIds && purgedTrashIds[trashKey]) || 0;
    if (purgedAt > 0 && purgedAt >= trashedAt) continue;
    if (trashedAt > 0 && nowMs - trashedAt >= TRASH_TTL_MS) continue;
    merged.push(entry);
  }
  merged.sort((a, b) => (Number(b.trashedAt) || 0) - (Number(a.trashedAt) || 0));
  return merged;
}

function mergeStates(existing, incoming) {
  const now = Date.now();
  if (!existing || typeof existing !== 'object') {
    const deletedIds = mergeDeletedIds({}, incoming.deletedIds);
    const purgedTrashIds = mergeDeletedIds({}, incoming.purgedTrashIds);
    const firstSession = incoming.session ? { ...incoming.session, serverStartedAtMs: now } : null;
    return {
      ...incoming,
      serverUpdatedAt: now,
      accumVersion: Math.max(Number(incoming.accumVersion) || 0, incoming.explicitAccumEdit ? 1 : 0),
      settingsVersion: Number(incoming.settingsVersion) || 0,
      deletedIds,
      purgedTrashIds,
      trashItems: mergeTrashItems([], incoming.trashItems, purgedTrashIds, now),
      tasksByFace: mergeFaceCollection({}, incoming.tasksByFace, deletedIds),
      insightsByFace: mergeFaceCollection({}, incoming.insightsByFace, deletedIds),
      boundaryNotesByFace: mergeFaceCollection({}, incoming.boundaryNotesByFace, deletedIds),
      standNotesByFace: mergeFaceCollection({}, incoming.standNotesByFace, deletedIds),
      gapNotesBySlot: mergeGapCollection({}, incoming.gapNotesBySlot, deletedIds),
      session: firstSession,
      updatedAt: now,
    };
  }

  const existingServerTs = Number(existing.serverUpdatedAt) || 0;
  const serverUpdatedAt = Math.max(now, existingServerTs + 1);
  const existingTs = Number(existing.updatedAt) || 0;
  const incomingTs = Number(incoming.updatedAt) || 0;
  const incomingIsNewer = incomingTs >= existingTs;

  const deletedIds = mergeDeletedIds(existing.deletedIds, incoming.deletedIds);
  const purgedTrashIds = mergeDeletedIds(existing.purgedTrashIds, incoming.purgedTrashIds);

  const tasksByFace = mergeFaceCollection(existing.tasksByFace, incoming.tasksByFace, deletedIds);
  const insightsByFace = mergeFaceCollection(existing.insightsByFace, incoming.insightsByFace, deletedIds);
  const boundaryNotesByFace = mergeFaceCollection(existing.boundaryNotesByFace, incoming.boundaryNotesByFace, deletedIds);
  const standNotesByFace = mergeFaceCollection(existing.standNotesByFace, incoming.standNotesByFace, deletedIds);
  const gapNotesBySlot = mergeGapCollection(existing.gapNotesBySlot, incoming.gapNotesBySlot, deletedIds);
  const overviewsByFace = mergeOverviews(existing.overviewsByFace, incoming.overviewsByFace, incomingIsNewer);
  const trashItems = mergeTrashItems(existing.trashItems, incoming.trashItems, purgedTrashIds, now);

  // Settings: clock-independent logical version wins; fallback to timestamp only when both versions are 0
  const exSetVer = Number(existing.settingsVersion) || 0;
  const incSetVer = Number(incoming.settingsVersion) || 0;
  const exSetTs = Number(existing.settingsUpdatedAt) || (existing.explicitUserAction ? existingTs : 0);
  const incSetTs = Number(incoming.settingsUpdatedAt) || (incoming.explicitUserAction ? incomingTs : 0);
  const incomingSettingsWin =
    (incSetVer > exSetVer) ||
    (incSetVer === exSetVer && incSetVer === 0 && incSetTs >= exSetTs);
  const settings = (incomingSettingsWin && incoming.settings && incoming.settings.slots)
    ? incoming.settings
    : (existing.settings || incoming.settings);
  const settingsVersion = Math.max(exSetVer, incSetVer);
  const settingsUpdatedAt = Math.max(exSetTs, incSetTs);

  // Accumulation store (clock-independent logical version)
  const accumMerged = mergeAccumStore(existing, incoming);
  const accumStore = accumMerged.accumStore;
  const accumVersion = accumMerged.accumVersion;
  const accumUpdatedAt = Math.max(now, Number(existing.accumUpdatedAt) || 0, Number(incoming.accumUpdatedAt) || 0);

  // Session: update with server clock whenever incoming accum won or explicit user action without stale accumVersion
  const exAccumVer = Number(existing.accumVersion) || 0;
  const incAccumVer = Number(incoming.accumVersion) || 0;
  let session = existing.session || null;
  if (incoming.session && (accumMerged.incomingWon || (incAccumVer >= exAccumVer && incoming.explicitUserAction))) {
    session = { ...incoming.session, serverStartedAtMs: now };
  } else if (!session && incoming.session) {
    session = { ...incoming.session, serverStartedAtMs: now };
  }

  return {
    updatedAt: serverUpdatedAt,
    serverUpdatedAt,
    explicitUserAction: Boolean(existing.explicitUserAction || incoming.explicitUserAction),
    settingsVersion,
    settingsUpdatedAt,
    accumVersion,
    accumUpdatedAt,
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
    session,
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const { url: redisUrl, token: redisToken } = getRedisConfig();
  if (!redisUrl || !redisToken) {
    return res.status(503).json({
      ok: false,
      configured: false,
      error: 'Cloud sync storage not yet connected on Vercel',
    });
  }

  let rawRoom = req.query && req.query.room;
  let wantHistory = req.query && req.query.history;
  if ((!rawRoom || !wantHistory) && req.url) {
    try {
      const sp = new URL(req.url, 'http://localhost').searchParams;
      if (!rawRoom) rawRoom = sp.get('room');
      if (!wantHistory) wantHistory = sp.get('history');
    } catch {}
  }
  const room = sanitizeRoom(rawRoom);
  const key = `tetratemple:state:${room}`;
  const historyKey = `tetratemple:history:${room}`;

  try {
    if (req.method === 'GET') {
      if (wantHistory === '1' || wantHistory === 'true') {
        const histRes = await redisCommand(redisUrl, redisToken, ['LRANGE', historyKey, '0', '19']);
        const items = Array.isArray(histRes && histRes.result)
          ? histRes.result.map(parseStoredValue).filter(Boolean)
          : [];
        return res.status(200).json({ ok: true, configured: true, count: items.length, history: items });
      }

      const data = await redisCommand(redisUrl, redisToken, ['GET', key]);
      const parsed = parseStoredValue(data && data.result);
      return res.status(200).json({ ok: true, configured: true, serverNowMs: Date.now(), state: parsed });
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const incoming = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (!incoming || typeof incoming !== 'object') {
        return res.status(400).json({ ok: false, error: 'Invalid payload' });
      }

      const existingRaw = await redisCommand(redisUrl, redisToken, ['GET', key]);
      const existing = parseStoredValue(existingRaw && existingRaw.result);

      // ALWAYS perform non-destructive CRDT union merge (NEVER blindly overwrite!)
      const mergedState = mergeStates(existing, incoming);
      const prevFp = contentFingerprint(existing);
      const incFp = contentFingerprint(incoming);
      const mergedFp = contentFingerprint(mergedState);

      await redisCommand(redisUrl, redisToken, ['SET', key, JSON.stringify(mergedState)]);

      // Automatically record an append-only backup snapshot whenever any user text/task changes
      if (mergedFp !== prevFp) {
        try {
          const snapshot = JSON.stringify({ savedAt: Date.now(), state: mergedState });
          await redisCommand(redisUrl, redisToken, ['LPUSH', historyKey, snapshot]);
          await redisCommand(redisUrl, redisToken, ['LTRIM', historyKey, '0', String(MAX_HISTORY_SNAPSHOTS - 1)]);
        } catch {
          // Never fail primary sync if backup ring write has a transient hiccup
        }
      }

      return res.status(200).json({
        ok: true,
        configured: true,
        merged: mergedFp !== incFp,
        serverNowMs: Date.now(),
        state: mergedState,
      });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
