'use strict';
// Zero-dependency server: public tournament site + signup API + live updates (SSE).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000;
const KEY = process.env.ADMIN_KEY;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
if (!KEY) { console.error('Set the ADMIN_KEY environment variable.'); process.exit(1); }
fs.mkdirSync(DATA_DIR, { recursive: true });
const FILE = path.join(DATA_DIR, 'data.json');
let db = { tournaments: [], signups: [] };
try { db = Object.assign(db, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch {}
const persist = () => { const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, FILE); };

const clients = new Set();
const broadcast = () => clients.forEach(r => r.write('event: update\ndata: 1\n\n'));
setInterval(() => clients.forEach(r => r.write(': ping\n\n')), 25000).unref();

const str = (v, n) => String(v ?? '').slice(0, n);
const num = v => (v === '' || v == null || isNaN(+v) ? '' : +v);
function sanitize(body) {
  const out = [];
  for (const t of (Array.isArray(body.tournaments) ? body.tournaments : []).slice(0, 50)) {
    out.push({
      id: str(t.id, 20), name: str(t.name, 100), bo: +t.bo || 1, finalsBo: +t.finalsBo || 1,
      signupsOpen: !!t.signupsOpen, maxTeams: Math.min(+t.maxTeams || 16, 256), description: str(t.description, 2000), startDate: str(t.startDate, 40),
      teams: (t.teams || []).slice(0, 256).map(x => ({ id: str(x.id, 20), name: str(x.name, 60), players: str(x.players, 600) })),
      matches: (t.matches || []).slice(0, 600).map(m => ({
        id: str(m.id, 20), r: +m.r || 0, i: +m.i || 0, a: m.a ? str(m.a, 20) : null, b: m.b ? str(m.b, 20) : null,
        sa: num(m.sa), sb: num(m.sb), winner: m.winner ? str(m.winner, 20) : null, bye: !!m.bye, live: !!m.live, time: str(m.time, 30),
        code: t.publicCodes ? str(m.code, 40) : '',
        veto: m.veto && Array.isArray(m.veto.steps) ? m.veto.steps.slice(0, 20).map(s => ({ act: str(s.act, 10), team: s.team ? str(s.team, 1) : null, map: s.map ? str(s.map, 30) : null, sideTeam: s.sideTeam ? str(s.sideTeam, 1) : null, side: s.side ? str(s.side, 10) : null })) : null
      }))
    });
  }
  return out;
}
const authed = req => { const h = (req.headers.authorization || '').replace(/^Bearer /, ''); const a = crypto.createHash('sha256').update(h).digest(), b = crypto.createHash('sha256').update(KEY).digest(); return crypto.timingSafeEqual(a, b); };
const hits = new Map();
const limited = ip => { const now = Date.now(), arr = (hits.get(ip) || []).filter(t => now - t < 3600e3); arr.push(now); hits.set(ip, arr); return arr.length > 8; };
const readBody = (req, max) => new Promise((res, rej) => { let b = '', n = 0; req.on('data', c => { n += c.length; if (n > max) { rej(new Error('too large')); req.destroy(); } else b += c; }); req.on('end', () => res(b)); req.on('error', rej); });
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = u.pathname;
  const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  try {
    if (p === '/api/state' && req.method === 'GET') return json(200, { tournaments: db.tournaments, signupCounts: Object.fromEntries(db.tournaments.map(t => [t.id, db.signups.filter(s => s.tid === t.id).length])) });
    if (p === '/api/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }); res.write(': ok\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return; }
    if (p === '/api/state' && req.method === 'PUT') {
      if (!authed(req)) return json(401, { error: 'bad key' });
      db.tournaments = sanitize(JSON.parse(await readBody(req, 5e6))); persist(); broadcast(); return json(200, { ok: true });
    }
    if (p === '/api/signups' && req.method === 'POST') {
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      if (limited(ip)) return json(429, { error: 'Too many signups, try later.' });
      const b = JSON.parse(await readBody(req, 10e3));
      const t = db.tournaments.find(x => x.id === b.tid);
      if (!t || !t.signupsOpen) return json(400, { error: 'Signups are closed.' });
      const name = str(b.team, 60).trim(), players = str(b.players, 600).trim(), contact = str(b.contact, 100).trim();
      if (!name || !players || !contact) return json(400, { error: 'Team name, players and contact are required.' });
      const lc = name.toLowerCase();
      if (t.teams.some(x => x.name.toLowerCase() === lc) || db.signups.some(s => s.tid === t.id && s.team.toLowerCase() === lc)) return json(400, { error: 'That team name is taken.' });
      if (t.teams.length + db.signups.filter(s => s.tid === t.id).length >= t.maxTeams) return json(400, { error: 'Tournament is full.' });
      db.signups.push({ id: crypto.randomBytes(5).toString('hex'), tid: t.id, team: name, players, contact, at: Date.now() }); persist(); broadcast();
      return json(200, { ok: true });
    }
    if (p === '/api/signups' && req.method === 'GET') { if (!authed(req)) return json(401, { error: 'bad key' }); return json(200, db.signups); }
    if (p.startsWith('/api/signups/') && req.method === 'DELETE') { if (!authed(req)) return json(401, { error: 'bad key' }); const id = p.split('/').pop(); db.signups = db.signups.filter(s => s.id !== id); persist(); broadcast(); return json(200, { ok: true }); }
    if (p.startsWith('/api/')) return json(404, { error: 'not found' });
    const f = path.join(__dirname, 'public', p === '/' ? 'index.html' : path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!f.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  } catch (e) { json(400, { error: 'bad request' }); }
}).listen(PORT, () => console.log('Tournament site on :' + PORT));
