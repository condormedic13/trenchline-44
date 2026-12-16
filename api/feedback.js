// Stores and lists player feedback for Trenchline '44 in a private Vercel Blob store.
const { put, list, get } = require('@vercel/blob');

const MAX = 1500;
const cors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
};
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, n);

async function readBlob(pathname) {
  const r = await get(pathname, { access: 'private' });
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  const text = await new Response(r.stream).text();
  try { return JSON.parse(text); } catch (e) { return null; }
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  try {
    if (req.method === 'POST') {
      let b = req.body;
      if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
      b = b || {};
      if (b.website) { res.status(200).json({ ok: true }); return; } // honeypot for bots
      const msg = clean(b.msg, MAX);
      if (msg.length < 2) { res.status(400).json({ ok: false, error: 'Feedback is empty.' }); return; }
      const item = { msg, name: clean(b.name, 30), mode: clean(b.mode, 20), device: clean(b.device, 60), t: Date.now() };
      const id = item.t + '-' + Math.random().toString(36).slice(2, 8);
      await put('feedback/' + id + '.json', JSON.stringify(item), { access: 'private', contentType: 'application/json', addRandomSuffix: false });
      res.status(200).json({ ok: true });
      return;
    }
    if (req.method === 'GET') {
      const { blobs } = await list({ prefix: 'feedback/', limit: 1000 });
      blobs.sort((a, b) => (a.pathname < b.pathname ? 1 : -1));
      const items = (await Promise.all(blobs.slice(0, 100).map((x) => readBlob(x.pathname).catch(() => null)))).filter(Boolean);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, total: blobs.length, items });
      return;
    }
    res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'Feedback storage is not available right now.' });
  }
};
