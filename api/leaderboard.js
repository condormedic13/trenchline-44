// Online leaderboard for Trenchline '44. Each score is one blob whose name holds the score and the
// details, so listing the store returns the whole board in one request, already in score order.
const { put, list } = require('@vercel/blob');

const MODES = ['solo','og','atk','surv','hc','snp','gun','pist','bolt','oitc','mel','free','mus','inf','koth','pat','lms','tt','pilot','batt','raid','esc','fly','kc','wire','holdb','blowb','fline','jugg','train','camp','coop','mp'];
const MAPS = ['front','winter','village','forest','beach','salient','normandy','bulge','desert','stalingrad','verdun','passch','kursk','leningrad','iwo','somme','ypres','hurtgen','tobruk','gallipoli','cassino','anzio','arnhem','okinawa','jungle'];
const cors = (res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
};
const int = (v, lo, hi) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };
const cleanName = (s) => String(s || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16);
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const unb64 = (s) => { try { return JSON.parse(Buffer.from(s, 'base64url').toString('utf8')); } catch (e) { return null; } };

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.status(204).end(); return; }
  try {
    if (req.method === 'POST') {
      let b = req.body;
      if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
      b = b || {};
      const name = cleanName(b.name);
      const score = int(b.score, 0, 9999999);
      if (!name || score <= 0) { res.status(400).json({ ok: false, error: 'A name and a score are needed.' }); return; }
      const item = { n: name, s: score, w: int(b.wave, 0, 999), k: int(b.kills, 0, 99999),
        m: MODES.includes(b.mode) ? b.mode : 'solo', p: MAPS.includes(b.map) ? b.map : 'front', t: Date.now() };
      const key = 'scores/' + String(9999999 - score).padStart(7, '0') + '-' + item.t + '-' + Math.random().toString(36).slice(2, 6) + '-' + b64(JSON.stringify(item)) + '.json';
      await put(key, '1', { access: 'private', contentType: 'application/json', addRandomSuffix: false });
      res.status(200).json({ ok: true });
      return;
    }
    if (req.method === 'GET') {
      const blobs = [];
      let cursor;
      do {
        const r = await list({ prefix: 'scores/', limit: 1000, cursor });
        blobs.push(...r.blobs);
        cursor = r.hasMore ? r.cursor : undefined;
      } while (cursor && blobs.length < 5000);
      blobs.sort((a, b) => (a.pathname < b.pathname ? -1 : 1));
      if (/[?&]stats=1/.test(req.url || '')) {
        const all = blobs.map((x) => unb64(x.pathname.split('-').slice(3).join('-').replace(/\.json$/, ''))).filter(Boolean);
        const maps = {}, modes = {}, players = {};
        let kills = 0, bestWave = 0, week = 0;
        for (const x of all) {
          kills += x.k || 0; bestWave = Math.max(bestWave, x.w || 0);
          maps[x.p] = (maps[x.p] || 0) + 1; modes[x.m] = (modes[x.m] || 0) + 1;
          const pl = players[x.n] || (players[x.n] = { n: x.n, games: 0, kills: 0, best: 0 });
          pl.games++; pl.kills += x.k || 0; pl.best = Math.max(pl.best, x.s || 0);
          if (x.t && x.t > Date.now() - 7 * 864e5) week++;
        }
        const top = Object.values(players).sort((a, b) => b.kills - a.kills).slice(0, 10);
        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json({ ok: true, games: all.length, players: Object.keys(players).length, kills, bestWave, week, maps, modes, top });
        return;
      }
      const week = /[?&]week=1/.test(req.url || '');
      const all = (week ? blobs : blobs.slice(0, 100)).map((x) => unb64(x.pathname.split('-').slice(3).join('-').replace(/\.json$/, ''))).filter(Boolean);
      const items = (week ? all.filter((x) => x.t && x.t > Date.now() - 7 * 864e5) : all).slice(0, 100);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: true, total: blobs.length, items });
      return;
    }
    res.status(405).json({ ok: false, error: 'Method not allowed' });
  } catch (e) {
    res.status(500).json({ ok: false, error: 'The leaderboard is not available right now.' });
  }
};
