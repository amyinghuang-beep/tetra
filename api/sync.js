// Vercel Serverless Function: Real-time cross-device sync for TetraTemple (iPhone <-> Mac)
// Uses Upstash Redis REST API (auto-injected by Vercel Marketplace as UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN
// or KV_REST_API_URL / KV_REST_API_TOKEN). Zero npm dependencies required.

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';

function sanitizeRoom(raw) {
  const cleaned = String(raw || 'default')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 40);
  return cleaned || 'default';
}

async function redisCommand(cmdArray) {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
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

  if (!REDIS_URL || !REDIS_TOKEN) {
    return res.status(503).json({
      ok: false,
      configured: false,
      error: 'Cloud sync storage not yet connected on Vercel',
    });
  }

  const room = sanitizeRoom(req.query && req.query.room);
  const key = `tetratemple:state:${room}`;

  try {
    if (req.method === 'GET') {
      const data = await redisCommand(['GET', key]);
      const parsed = data && data.result ? JSON.parse(data.result) : null;
      return res.status(200).json({ ok: true, configured: true, state: parsed });
    }

    if (req.method === 'POST' || req.method === 'PUT') {
      const incoming = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      if (!incoming || typeof incoming !== 'object') {
        return res.status(400).json({ ok: false, error: 'Invalid payload' });
      }

      // Guard against stale writes overwriting newer state
      const existingRaw = await redisCommand(['GET', key]);
      const existing = existingRaw && existingRaw.result ? JSON.parse(existingRaw.result) : null;
      if (existing && existing.updatedAt && incoming.updatedAt && incoming.updatedAt < existing.updatedAt) {
        return res.status(200).json({ ok: true, configured: true, merged: true, state: existing });
      }

      const toSave = {
        ...incoming,
        updatedAt: Number(incoming.updatedAt) || Date.now(),
      };
      await redisCommand(['SET', key, JSON.stringify(toSave)]);
      return res.status(200).json({ ok: true, configured: true, state: toSave });
    }

    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (err) {
    return res.status(500).json({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}
