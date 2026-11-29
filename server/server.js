'use strict';
// Zero-dependency tournament server: public site + signup API + live updates (SSE).
// Run standalone (node server.js) or embedded in the desktop app (require + createServer).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');

const str = (v, n) => String(v ?? '').slice(0, n);
const num = v => (v === '' || v == null || isNaN(+v) ? '' : +v);
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) out.push(n.address);
  return out;
}

function sanitize(body) {
  const out = [];
  for (const t of (Array.isArray(body.tournaments) ? body.tournaments : []).slice(0, 50)) {
    out.push({
      id: str(t.id, 20), name: str(t.name, 100), bo: +t.bo || 1, finalsBo: +t.finalsBo || 1,
      signupsOpen: !!t.signupsOpen, maxTeams: Math.min(+t.maxTeams || 16, 256), description: str(t.description, 4000), startDate: str(t.startDate, 40),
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

function createServer({ port = 3000, host = '0.0.0.0', key, dataDir, log = console.log }) {
  if (!key || key.length < 8) throw new Error('ADMIN_KEY must be at least 8 characters.');
  fs.mkdirSync(dataDir, { recursive: true });
  const FILE = path.join(dataDir, 'data.json'), ADMIN_FILE = path.join(dataDir, 'organizer.json');
  let db = { tournaments: [], signups: [] };
  try { db = Object.assign(db, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch {}
  const persist = () => { const tmp = FILE + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(db)); fs.renameSync(tmp, FILE); };
  const clients = new Set();
  const broadcast = () => clients.forEach(r => r.write('event: update\ndata: 1\n\n'));
  const ping = setInterval(() => clients.forEach(r => r.write(': ping\n\n')), 25000); ping.unref();
  const keyHash = crypto.createHash('sha256').update(key).digest();
  const isLocal = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && !['x-forwarded-for', 'forwarded', 'x-real-ip', 'cf-connecting-ip', 'x-forwarded-host'].some(h => req.headers[h]);
  const authed = req => { if (isLocal(req)) return true; return keyOk(req); };
  const keyOk = req => { const h = (req.headers.authorization || '').replace(/^Bearer /, ''); return crypto.timingSafeEqual(crypto.createHash('sha256').update(h).digest(), keyHash); };
  const buckets = new Map();
  const over = (kind, ip, max, windowMs) => { const k = kind + ip, now = Date.now(), a = (buckets.get(k) || []).filter(t => now - t < windowMs); a.push(now); buckets.set(k, a); return a.length > max; };
  setInterval(() => buckets.clear(), 3600e3).unref();
  const readBody = (req, max) => new Promise((res, rej) => { let b = '', n = 0; req.on('data', c => { n += c.length; if (n > max) { rej(new Error('too large')); req.destroy(); } else b += c; }); req.on('end', () => res(b)); req.on('error', rej); });
  const pub = path.join(__dirname, 'public');

  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const admin = () => { if (isLocal(req)) return true; if (over('auth', ip, 30, 600e3)) { json(429, { error: 'Too many attempts.' }); return false; } if (!authed(req)) { json(401, { error: 'bad key' }); return false; } return true; };
    try {
      if (p === '/api/admin/store' && req.method === 'GET') { if (!admin()) return; let d = null; try { d = JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8')); } catch {} return json(200, { data: d }); }
      if (p === '/api/admin/store' && req.method === 'PUT') {
        if (!admin()) return; const body = await readBody(req, 20e6); JSON.parse(body); // validate
        const tmp = ADMIN_FILE + '.tmp'; fs.writeFileSync(tmp, body); fs.renameSync(tmp, ADMIN_FILE);
        const day = new Date().toISOString().slice(0, 10), bd = path.join(dataDir, 'backups'), bf = path.join(bd, day + '.json');
        try { fs.mkdirSync(bd, { recursive: true }); if (!fs.existsSync(bf)) { fs.writeFileSync(bf, body); const all = fs.readdirSync(bd).sort(); all.slice(0, Math.max(0, all.length - 14)).forEach(f => fs.unlinkSync(path.join(bd, f))); } } catch {}
        return json(200, { ok: true });
      }
      if (p === '/api/admin/info' && req.method === 'GET') { if (!admin()) return; const pt = server.address().port; return json(200, { port: pt, urls: lanAddresses().map(a => `http://${a}:${pt}`) }); }
      if (p === '/healthz') return json(200, { ok: true });
      if (p === '/api/state' && req.method === 'GET') return json(200, { tournaments: db.tournaments, signupCounts: Object.fromEntries(db.tournaments.map(t => [t.id, db.signups.filter(s => s.tid === t.id).length])) });
      if (p === '/api/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }); res.write(': ok\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return; }
      if (p === '/api/state' && req.method === 'PUT') { if (!admin()) return; db.tournaments = sanitize(JSON.parse(await readBody(req, 5e6))); persist(); broadcast(); return json(200, { ok: true }); }
      if (p === '/api/signups' && req.method === 'POST') {
        if (over('signup', ip, 8, 3600e3)) return json(429, { error: 'Too many signups, try again later.' });
        const b = JSON.parse(await readBody(req, 10e3));
        if (b.website) return json(200, { ok: true }); // honeypot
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
      if (p === '/api/signups' && req.method === 'GET') { if (!admin()) return; return json(200, db.signups); }
      if (p.startsWith('/api/signups/') && req.method === 'DELETE') { if (!admin()) return; const id = p.split('/').pop(); db.signups = db.signups.filter(s => s.id !== id); persist(); broadcast(); return json(200, { ok: true }); }
      if (p.startsWith('/api/')) return json(404, { error: 'not found' });
      if (p === '/admin') { res.writeHead(301, { Location: '/admin/' }); return res.end(); }
      const f = path.join(pub, path.normalize(p.endsWith('/') ? p + 'index.html' : p).replace(/^(\.\.[/\\])+/, ''));
      if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-cache' }); fs.createReadStream(f).pipe(res);
    } catch (e) { json(400, { error: 'bad request' }); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({
      port: server.address().port, lan: lanAddresses(),
      close: () => new Promise(r => { clearInterval(ping); clients.forEach(c => c.end()); server.close(() => r()); server.closeAllConnections?.(); })
    }));
  });
}

module.exports = { createServer, lanAddresses };

if (require.main === module) {
  const port = +process.env.PORT || 3000, dataDir = process.env.DATA_DIR || path.join(__dirname, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  let key = process.env.ADMIN_KEY; const kf = path.join(dataDir, 'key.txt');
  if (!key) { try { key = fs.readFileSync(kf, 'utf8').trim(); } catch {} }
  if (!key) { key = crypto.randomBytes(18).toString('base64url'); fs.writeFileSync(kf, key); }
  createServer({ port, host: process.env.HOST || '0.0.0.0', key, dataDir })
    .then(s => {
      console.log(`\nValorant Tournament Organizer is running.\n  Organizer panel (this computer): http://localhost:${s.port}/admin/\n  Public site:                     http://localhost:${s.port}/`);
      s.lan.forEach(a => console.log(`  Players on your network:         http://${a}:${s.port}/`));
      console.log(`  Admin key for other devices:     ${key}   (also in ${kf})\n`);
      if (!process.env.NO_OPEN) { const { exec } = require('child_process'); const u = `http://localhost:${s.port}/admin/`; exec(process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`, () => {}); }
    })
    .catch(e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT=3001 (or another).` : e.message); process.exit(1); });
}
