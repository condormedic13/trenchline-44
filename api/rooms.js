// Open-room list for Trenchline '44. A player in a coded room who ticks "List this room" checks in
// every 2 minutes; each check-in is one blob whose name holds the room details, so listing the
// store returns the whole list in one request. Check-ins older than 5 minutes are treated as gone.
const { put, list, del } = require('@vercel/blob');

const cors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
};
const int = (v, lo, hi) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const unb64 = (s) => { try { return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')); } catch (e) { return null; } };
const LIVE = 5 * 60 * 1000;

async function all(prefix) {
  const out = [];
  let cursor;
  do {
    const r = await list({ prefix, limit: 1000, cursor });
    out.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor && out.length < 3000);
  return out;
}
const parse = (b) => {
  const m = /^rooms\/([a-z0-9-]{1,20})\/(\d+)-([A-Za-z0-9_-]+)\.json$/.exec(b.pathname);
  if (!m) return null;
  const info = unb64(m[3]);
  return info ? { code: m[1], t: +m[2], ...info, url: b.url } : null;
};

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  try {
    if (req.method === 'POST') {
      let b = req.body;
      if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
      b = b || {};
      const code = String(b.code || '').toLowerCase();
      if (!/^[a-z0-9-]{1,20}$/.test(code)) { res.status(400).json({ ok: false, error: 'Bad room code.' }); return; }
      const info = { m: String(b.map || 'front').replace(/[^a-z]/g, '').slice(0, 16), g: String(b.gt || 'tdm').replace(/[^a-z]/g, '').slice(0, 8),
        n: int(b.n, 1, 64), lv: int(b.lv, 1, 999) };
      const old = await all('rooms/' + code + '/');
      const t = Date.now();
      await put('rooms/' + code + '/' + t + '-' + b64(JSON.stringify(info)) + '.json', '1', { access: 'private', contentType: 'application/json', addRandomSuffix: false });
      if (old.length) await del(old.map((x) => x.url));
      res.status(200).json({ ok: true });
      return;
    }
    if (req.method === 'GET') {
      const blobs = await all('rooms/');
      const now = Date.now(), best = new Map(), stale = [];
      for (const b of blobs) {
        const r = parse(b);
        if (!r) continue;
        if (now - r.t > LIVE) { if (now - r.t > 10 * 60 * 1000) stale.push(b.url); continue; }
        const cur = best.get(r.code);
        if (!cur || cur.t < r.t) best.set(r.code, r);
      }
      if (stale.length) del(stale.slice(0, 100)).catch(() => {});
      const items = [...best.values()].sort((a, b) => b.n - a.n).slice(0, 50).map(({ code, m, g, n, lv, t }) => ({ code, map: m, gt: g, n, lv, age: Math.round((now - t) / 1000) }));
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, items });
      return;
    }
    res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (e) {
    console.error('rooms api', e && e.message);
    res.status(500).json({ ok: false, error: 'The room list is not available right now.' });
  }
};
