// Vercel Serverless Function: Real-time cross-device sync for TetraTemple (iPhone <-> Mac)
// Uses Upstash Redis REST API (auto-injected by Vercel Marketplace as UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
// or KV_REST_API_URL / KV_REST_API_TOKEN). Zero npm dependencies required.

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
  if (typeof raw === 'string') return JSON.parse(raw);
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

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const { url: redisUrl, token: redisToken } = getRedisConfig();
  if (!redisUrl || !redisToken) {
    return res.status(503).json({
      ok: false,
      configured: false,
      error: 'Cloud sync storage not yet connected on Vercel',
    });
  }

  let rawRoom = req.query && req.query.room;
  if (!rawRoom && req.url) {
    try {
      rawRoom = new URL(req.url, 'http://localhost').searchParams.get('room');
    } catch {}
  }
  const room = sanitizeRoom(rawRoom);
  const key = `tetratemple:state:${room}`;

  try {
    if (req.method === 'GET') {
      const data = await redisCommand(redisUrl, redisToken, ['GET', key]);
      const parsed = parseStoredValue(data && data.result);
      return res.status(200).json({ ok: true, configured: true, state: parsed });
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const incoming = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (!incoming || typeof incoming !== 'object') {
        return res.status(400).json({ ok: false, error: 'Invalid payload' });
      }

      // Guard against stale writes overwriting newer state
      const existingRaw = await redisCommand(redisUrl, redisToken, ['GET', key]);
      const existing = parseStoredValue(existingRaw && existingRaw.result);
      const existingTs = existing ? Number(existing.updatedAt) || 0 : 0;
      const incomingTs = Number(incoming.updatedAt) || 0;
      if (existingTs && incomingTs && incomingTs < existingTs) {
        return res.status(200).json({ ok: true, configured: true, merged: true, state: existing });
      }

      const toSave = {
        ...incoming,
        updatedAt: incomingTs || Date.now(),
      };
      await redisCommand(redisUrl, redisToken, ['SET', key, JSON.stringify(toSave)]);
      return res.status(200).json({ ok: true, configured: true, state: toSave });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
