'use strict';
// Zero-dependency tournament server: public site + signup API + live updates (SSE).
// Run standalone (node server.js) or embedded in the desktop app (require + createServer).
const { createDiscord } = require('./discord.js');
const { createVeto } = require('./veto.js');
const { createGraphics } = require('./graphics.js');
const tracker = require('./tracker.js');
const serverBuilder = require('./server-builder.js');
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto'), os = require('os');

const str = (v, n) => String(v ?? '').slice(0, n);
const num = v => (v === '' || v == null || isNaN(+v) ? '' : +v);
const RANKS = ['Unranked', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Immortal', 'Radiant'], ROLES = ['Flex', 'Duelist', 'Initiator', 'Controller', 'Sentinel'];
const SCENES = ['auto', 'starting', 'matchup', 'lineup', 'veto', 'live', 'stats', 'player', 'summary', 'bracket', 'schedule', 'brb', 'thanks', 'wincon', 'lowerthird', 'signup'];
const RIOT_ID = /^.{1,32}#[A-Za-z0-9]{2,8}$/;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self' ws:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'";

function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) out.push(n.address);
  return out;
}

const okTz = tz => { try { new Intl.DateTimeFormat('en', { timeZone: String(tz) }); return String(tz); } catch { return 'Australia/Sydney'; } };
function sanitize(body, mkLogo) {
  const out = [];
  for (const t of (Array.isArray(body.tournaments) ? body.tournaments : []).slice(0, 50)) {
    out.push({
      id: str(t.id, 20), name: str(t.name, 100), bo: +t.bo || 1, finalsBo: +t.finalsBo || 1,
      tz: okTz(t.tz), format: ['single', 'double', 'rr', 'swiss', 'groups'].includes(t.format) ? t.format : 'single', groupCount: Math.max(0, Math.min(4, +t.groupCount || 0)), swissRounds: Math.max(0, Math.min(10, +t.swissRounds || 0)), signupsOpen: !!t.signupsOpen, requireDiscord: !!t.requireDiscord, requireRulesAccept: !!t.requireRulesAccept, maxTeams: Math.min(+t.maxTeams || 16, 256), maxPlayers: Math.min(+t.maxPlayers || 50, 1000), pool: (t.pool || []).slice(0, 30).map(x => str(x, 30)),
      players: (t.players || []).slice(0, 1000).map(x => ({ id: str(x.id, 20), riotId: str(x.riotId, 40), rank: RANKS.includes(x.rank) ? x.rank : 'Unranked', role: ROLES.includes(x.role) ? x.role : 'Flex', agent: str(x.agent, 20), card: cardId(x.card), party: str(x.party, 40), teamId: x.teamId ? str(x.teamId, 20) : null })), description: str(t.description, 4000), startDate: str(t.startDate, 40),
      stream: httpUrl(t.stream), archived: !!t.archived, championName: str(t.championName, 60),
      rules: str(t.rules, 4000), prizes: str(t.prizes, 1500), waitlist: t.waitlist !== false, checkin: { from: +(t.checkin && t.checkin.from) || 0, to: +(t.checkin && t.checkin.to) || 0 },
      news: (Array.isArray(t.news) ? t.news : []).slice(0, 20).map(n => ({ id: str(n.id, 20), at: +n.at || 0, title: str(n.title, 120), body: str(n.body, 1500) })),
      payouts: (Array.isArray(t.payouts) ? t.payouts : []).slice(0, 12).map(x => ({ place: str(x && x.place, 20), amount: str(x && x.amount, 30), winner: str(x && x.winner, 60), paid: !!(x && x.paid) })).filter(x => x.place),
      sponsors: (Array.isArray(t.sponsors) ? t.sponsors : []).slice(0, 12).map(x => ({ name: str(x.name, 60), url: /^https?:\/\/[^\s"'<>]{1,300}$/.test(x.url || '') ? x.url : '', logo: /^https?:\/\/[^\s"'<>]{1,300}$/.test(x.logo || '') ? x.logo : '' })),
      scene: SCENES.includes(t.scene) ? t.scene : 'auto', scenePlayer: str(t.scenePlayer, 20), casters: str(t.casters, 120), theme: ['default', 'cyber', 'gold', 'mono', 'emerald'].includes(t.theme) ? t.theme : 'default', brandA: /^#[0-9a-f]{6}$/i.test(t.brandA || '') ? t.brandA : '', brandB: /^#[0-9a-f]{6}$/i.test(t.brandB || '') ? t.brandB : '', lowerThird: { title: str(t.lowerThird && t.lowerThird.title, 60), subtitle: str(t.lowerThird && t.lowerThird.subtitle, 100) }, sound: !!t.sound, ticker: str(t.ticker, 240), featured: str(t.featured, 20),
      teams: (t.teams || []).slice(0, 256).map(x => ({ id: str(x.id, 20), name: str(x.name, 60), players: str(x.players, 600), logo: mkLogo ? mkLogo(x.logo) : '', color: /^#[0-9a-fA-F]{6}$/.test(x.color || '') ? x.color : '' })),
      matches: (t.matches || []).slice(0, 600).map(m => ({
        id: str(m.id, 20), r: +m.r || 0, i: +m.i || 0, a: m.a ? str(m.a, 20) : null, b: m.b ? str(m.b, 20) : null,
        vod: httpUrl(m.vod), grp: Math.max(0, Math.min(7, +m.grp || 0)), teamVeto: !!m.teamVeto, br: ['W', 'L', 'G', 'R', 'P'].includes(m.br) ? m.br : 'W', rd: +m.rd || 0, name: str(m.name, 40), dead: !!m.dead, skip: !!m.skip, reset: !!m.reset, seed: !!m.seed, ff: !!m.ff, sa: m.sa === 'FF' ? 'FF' : num(m.sa), sb: m.sb === 'FF' ? 'FF' : num(m.sb), winner: m.winner ? str(m.winner, 20) : null, bye: !!m.bye, live: !!m.live, time: str(m.time, 30),
        code: t.publicCodes ? str(m.code, 40) : '',
        cur: m.cur && typeof m.cur === 'object' ? { map: str(m.cur.map, 30), ra: num(m.cur.ra), rb: num(m.cur.rb), econ: { a: num(m.cur.econ && m.cur.econ.a), b: num(m.cur.econ && m.cur.econ.b) }, loadout: Object.fromEntries(Object.entries(m.cur.loadout && typeof m.cur.loadout === 'object' ? m.cur.loadout : {}).slice(0, 10).map(([k, v]) => [str(k, 20), { gun: VTs && VTs.GUN_LIST.includes(v && v.gun) ? v.gun : '', armor: VTs && VTs.ARMOR.includes(v && v.armor) ? v.armor : '' }])) } : null,
        stats: Object.fromEntries(Object.entries(m.stats && typeof m.stats === 'object' ? m.stats : {}).slice(0, 30).map(([k, v]) => [str(k, 20), { agent: str(v && v.agent, 20), k: num(v && v.k), d: num(v && v.d), a: num(v && v.a), acs: num(v && v.acs) }])),
        veto: m.veto && Array.isArray(m.veto.steps) ? { steps: m.veto.steps.slice(0, 20).map(s => ({ act: str(s.act, 10), team: s.team ? str(s.team, 1) : null, map: s.map ? str(s.map, 30) : null, sideTeam: s.sideTeam ? str(s.sideTeam, 1) : null, side: s.side ? str(s.side, 10) : null })) } : null
      }))
    });
  }
  return out;
}

// Official map artwork via valorant-api.com (cached for a day; empty on failure so pages fall back to gradients)
// Standard maps ship with the site (public/maps/<uuid>.jpg), so the pictures always load, even offline or behind a blocking network.
const BUNDLED_MAPS = { Ascent: '7eaecc1b-4337-bbf6-6ab9-04b8f06b3319', Split: 'd960549e-485c-e861-8d71-aa9d1aed12a2', Fracture: 'b529448b-4d60-346e-e89e-00a4c527a405', Bind: '2c9d57ec-4431-9c5e-2939-8f9ef6dd5cba', Breeze: '2fb9a4fd-47b8-4e7d-a969-74b4046ebd53', Abyss: '224b0a95-48b9-f703-1bd8-67aca101a61f', Lotus: '2fe4ed3a-450a-948b-6d6b-e89a78e680a9', Sunset: '92584fbe-486a-b1b2-9faa-39b0f486b498', Pearl: 'fd267378-4d1d-484f-ff52-77821ed10dc2', Summit: '756da597-416b-c0f2-f47b-afbdf28670bc', Icebox: 'e2ad5c54-4114-a870-9641-8ea21279579a', Corrode: '1c18ab1f-420d-0d8b-71d0-77ad3c439115', Haven: '2bee0dc9-4ffe-519b-1cbd-7fbe763a6047' };
const bundledArt = () => { const out = {}; for (const [n, u] of Object.entries(BUNDLED_MAPS)) { if (fs.existsSync(path.join(__dirname, 'public/maps', u + '.jpg'))) { const url = `/maps/${u}.jpg`; out[n] = { std: true, splash: url, wide: url, tall: url }; } } return out; };
let mapArt = { at: 0, data: {} };
function fetchMapArt() {
  return new Promise(resolve => {
    const https = require('https');
    const req = https.get('https://valorant-api.com/v1/maps', { timeout: 8000 }, res => {
      let b = ''; res.on('data', c => { b += c; if (b.length > 5e6) req.destroy(); });
      res.on('end', () => { try { const out = {}; for (const m of JSON.parse(b).data || []) if (m.displayName && m.splash) out[m.displayName] = { std: !!m.tacticalDescription, splash: m.splash, wide: m.listViewIcon || m.splash, tall: m.listViewIconTall || m.splash }; resolve(out); } catch { resolve(null); } });
    });
    req.on('timeout', () => req.destroy()); req.on('error', () => resolve(null));
  });
}
async function getMapArt() {
  if (Date.now() - mapArt.at > (Object.keys(mapArt.data).length ? 864e5 : 6e5)) { const d = await fetchMapArt(); mapArt = { at: Date.now(), data: d || mapArt.data }; }
  return { ...mapArt.data, ...bundledArt() }; // bundled pictures win; online data adds any newer maps
}

// Valorant player-card catalogue (valorant-api.com, no key) + image proxy with disk cache
const VAPI = () => (process.env.VALORANT_API_BASE || 'https://valorant-api.com').replace(/\/+$/, ''), VMEDIA = () => (process.env.VALORANT_MEDIA_BASE || 'https://media.valorant-api.com').replace(/\/+$/, '');
const getBuf = (url, max) => new Promise(resolve => { const lib = url.startsWith('https') ? require('https') : require('http'); const req = lib.get(url, { timeout: 8000 }, res => { if (res.statusCode !== 200) { res.resume(); return resolve(null); } const ch = []; let n = 0; res.on('data', c => { n += c.length; if (n > max) { req.destroy(); resolve(null); } else ch.push(c); }); res.on('end', () => resolve(Buffer.concat(ch))); }); req.on('timeout', () => req.destroy()); req.on('error', () => resolve(null)); });
let cardCat = { at: 0, data: [] };
async function getCards() {
  if (Date.now() - cardCat.at > (cardCat.data.length ? 864e5 : 6e5)) { const b = await getBuf(VAPI() + '/v1/playercards', 5e6); let d = null; try { d = JSON.parse(b.toString()).data.map(c => ({ id: c.uuid, name: c.displayName })).filter(c => c.id && c.name); } catch {} cardCat = { at: Date.now(), data: d && d.length ? d : cardCat.data }; }
  return cardCat.data;
}
const CARD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, cardId = v => (CARD_ID.test(String(v || '')) ? String(v).toLowerCase() : '');
const STARTED = Date.now();
const httpUrl = v => (/^https?:\/\/[^\s"'<>]{1,300}$/.test(v || '') ? v : '');
// the shared browser library, loaded once so the server can do the same time-zone maths as the pages
const VTs = (() => { try { const vm = require('vm'), ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx); return ctx.window.VT; } catch { return null; } })();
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
  // team logos: http(s) URLs pass through; uploaded images (data: URLs from the organizer panel) are stored as files and served from /api/logo/<hash>
  const LOGOS = path.join(dataDir, 'logos'); try { fs.mkdirSync(LOGOS, { recursive: true }); } catch {}
  const mkLogo = v => {
    v = String(v || '');
    if (/^https?:\/\/[^\s"'<>]{1,300}$/.test(v)) return v;
    const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(v); if (!m) return '';
    const buf = Buffer.from(m[2], 'base64'); if (!buf.length || buf.length > 150e3) return '';
    const name = crypto.createHash('sha1').update(buf).digest('hex') + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]), f = path.join(LOGOS, name);
    try { if (!fs.existsSync(f)) fs.writeFileSync(f, buf); } catch { return ''; }
    return '/api/logo/' + name;
  };
  // version history: a snapshot of the organizer data at most every 5 minutes (and before every restore); the newest 60 are kept
  const HIST = path.join(dataDir, 'history'); let lastSnap = 0, lastSnapBody = '';
  try { fs.mkdirSync(HIST, { recursive: true }); const fl = fs.readdirSync(HIST).sort(); if (fl.length) lastSnap = +fl[fl.length - 1].replace(/\D/g, '') || 0; } catch {}
  function snapshot(body, force) {
    try { if (!force && (Date.now() - lastSnap < 300e3 || body === lastSnapBody)) return; const id = String(Date.now()); fs.writeFileSync(path.join(HIST, id + '.json'), body); lastSnap = +id; lastSnapBody = body; const all = fs.readdirSync(HIST).sort(); all.slice(0, Math.max(0, all.length - 60)).forEach(f => fs.unlinkSync(path.join(HIST, f))); } catch {}
  }
  const histList = () => { try { return fs.readdirSync(HIST).filter(f => /^\d+\.json$/.test(f)).sort().reverse().map(f => { const id = f.replace('.json', ''); let sum = {}; try { const d = JSON.parse(fs.readFileSync(path.join(HIST, f), 'utf8')); sum = { tournaments: (d.list || []).length, names: (d.list || []).map(t => t.name).slice(0, 4), players: (d.list || []).reduce((a, t) => a + (t.players || []).length, 0), teams: (d.list || []).reduce((a, t) => a + (t.teams || []).length, 0), matches: (d.list || []).reduce((a, t) => a + (t.matches || []).filter(m => m.winner && !m.bye).length, 0) }; } catch {} return { id, at: +id, size: fs.statSync(path.join(HIST, f)).size, ...sum }; }); } catch { return []; } };
  // player check-ins: token -> timestamp (the organizer panel mirrors these into the players)
  const CHECKINS = path.join(dataDir, 'checkins.json'); let checkins = {}; try { checkins = JSON.parse(fs.readFileSync(CHECKINS, 'utf8')) || {}; } catch {}
  const PROFILES = path.join(dataDir, 'profiles.json'); let profiles = {}; try { profiles = JSON.parse(fs.readFileSync(PROFILES, 'utf8')) || {}; } catch {}
  const saveProfiles = () => { fs.writeFileSync(PROFILES + '.tmp', JSON.stringify(profiles)); fs.renameSync(PROFILES + '.tmp', PROFILES); };
  const saveCheckins = () => { fs.writeFileSync(CHECKINS + '.tmp', JSON.stringify(checkins)); fs.renameSync(CHECKINS + '.tmp', CHECKINS); };
  const readOrg = () => { try { return JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8')) || { list: [] }; } catch { return { list: [] }; } };
  // find a player's token in pending signups or in the organizer's players
  function whoIs(token) {
    if (!token || typeof token !== 'string' || token.length < 10) return null;
    // a player already accepted into the organizer's data wins over their (not-yet-deleted) pending signup
    for (const ot of readOrg().list || []) { const pl = (ot.players || []).find(x => x.token && x.token === token); if (pl) { const t = db.tournaments.find(q => q.id === ot.id); if (t) return { kind: 'player', t, pl, ot, riotId: pl.riotId }; } }
    const sg = db.signups.find(x => x.token && x.token === token);
    if (sg) { const t = db.tournaments.find(q => q.id === sg.tid); return t ? { kind: 'signup', t, sg, riotId: sg.riotId } : null; }
    return null;
  }
  let veto = null;
  const discord = createDiscord({ dataDir, adminFile: ADMIN_FILE, secret: crypto.createHash('sha256').update('discord:' + key).digest('hex'), vetoEntry: mid => veto && veto.get(mid), VT: VTs, getDb: () => db, getMapArt });
  const graphics = VTs ? createGraphics({ getDb: () => db, VT: VTs, getMapArt }) : null;
  veto = createVeto({ dataDir, getDb: () => db, persist: () => persist(), broadcast: () => broadcast(), onDone: e => discord.announceDone(e), onCode: e => discord.announceCode(e) });

  // Harbour Desk rooms: key -> latest panel state (kept in memory, saved to disk a moment after each change)
  const HBDIR = path.join(dataDir, 'harbour'); try { fs.mkdirSync(HBDIR, { recursive: true }); } catch {}
  const hbRooms = new Map();
  const hbRoom = k => { let r = hbRooms.get(k); if (!r) { r = { body: null, subs: new Set(), t: null }; try { r.body = fs.readFileSync(path.join(HBDIR, k + '.json'), 'utf8'); } catch {} hbRooms.set(k, r); } return r; };
  const hbSave = (k, r) => { clearTimeout(r.t); r.t = setTimeout(() => { try { fs.writeFileSync(path.join(HBDIR, k + '.json'), r.body); } catch {} }, 2000); r.t.unref && r.t.unref(); };
  const hbPing = setInterval(() => hbRooms.forEach(r => r.subs.forEach(s => s.write(': ping\n\n'))), 25000); hbPing.unref();
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname;
    const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(obj)); };
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type'); res.setHeader('Access-Control-Allow-Methods', 'GET,PUT,POST,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    const admin = () => { if (authed(req)) return true; if (over('auth', ip, 30, 600e3)) { json(429, { error: 'Too many attempts.' }); return false; } json(401, { error: 'bad key' }); return false; };
    try {
      if (p === '/api/admin/store' && req.method === 'GET') { if (!admin()) return; let d = null; try { d = JSON.parse(fs.readFileSync(ADMIN_FILE, 'utf8')); } catch {} return json(200, { data: d }); }
      if (p === '/api/admin/store' && req.method === 'PUT') {
        if (!admin()) return; const body = await readBody(req, 20e6); JSON.parse(body); // validate
        const tmp = ADMIN_FILE + '.tmp'; fs.writeFileSync(tmp, body); fs.renameSync(tmp, ADMIN_FILE);
        snapshot(body);
        const day = new Date().toISOString().slice(0, 10), bd = path.join(dataDir, 'backups'), bf = path.join(bd, day + '.json');
        try { fs.mkdirSync(bd, { recursive: true }); if (!fs.existsSync(bf)) { fs.writeFileSync(bf, body); const all = fs.readdirSync(bd).sort(); all.slice(0, Math.max(0, all.length - 14)).forEach(f => fs.unlinkSync(path.join(bd, f))); } } catch {}
        return json(200, { ok: true });
      }
      if (p === '/api/admin/history' && req.method === 'GET') { if (!admin()) return; return json(200, histList()); }
      if (p === '/api/admin/history/restore' && req.method === 'POST') {
        if (!admin()) return; const b = JSON.parse(await readBody(req, 1e3)), id = String(b.id || '');
        if (!/^\d+$/.test(id) || !fs.existsSync(path.join(HIST, id + '.json'))) return json(404, { error: 'That version no longer exists.' });
        try { snapshot(fs.readFileSync(ADMIN_FILE, 'utf8'), true); } catch {}
        const body = fs.readFileSync(path.join(HIST, id + '.json'), 'utf8'); JSON.parse(body);
        fs.writeFileSync(ADMIN_FILE + '.tmp', body); fs.renameSync(ADMIN_FILE + '.tmp', ADMIN_FILE); lastSnapBody = ''; broadcast();
        return json(200, { ok: true });
      }
      if (p === '/api/admin/lookup/status' && req.method === 'GET') { if (!admin()) return; return json(200, { configured: tracker.configured() }); }
      if (p === '/api/admin/lookup' && req.method === 'POST') {
        if (!admin()) return;
        try { const b = JSON.parse(await readBody(req, 1e3)); return json(200, await tracker.lookup(b.riotId)); }
        catch (e) { return json(e.code && e.code < 600 ? e.code : 502, { error: e.message }); }
      }
      if (p === '/api/admin/valorant-matches' && req.method === 'GET') {
        if (!admin()) return;
        try { return json(200, await tracker.recentMatches(new URL(req.url, 'http://x').searchParams.get('riotId'), 5)); }
        catch (e) { return json(e.code && e.code < 600 ? e.code : 502, { error: e.message }); }
      }
      if (p === '/api/admin/storage' && req.method === 'GET') {
        if (!admin()) return;
        let dev = null, rootDev = null; try { dev = fs.statSync(dataDir).dev; rootDev = fs.statSync('/').dev; } catch {}
        const onOwnMount = dev !== null && rootDev !== null && dev !== rootDev;
        return json(200, { publicUrl: !!process.env.PUBLIC_URL, henrik: tracker.configured(), dataDir, dataDirFromEnv: !!process.env.DATA_DIR, onOwnMount, startedAt: STARTED, uptimeSec: Math.round((Date.now() - STARTED) / 1000), render: !!process.env.RENDER,
          persistent: onOwnMount ? 'likely' : 'no', note: onOwnMount ? 'DATA_DIR is on a separate mount (disk/volume): data should survive restarts and redeploys.' : 'DATA_DIR is on the container\'s temporary filesystem: tournaments and signups are lost on every restart/redeploy unless a persistent disk is attached.' });
      }
      if (p === '/api/admin/info' && req.method === 'GET') { if (!admin()) return; const pt = server.address().port; return json(200, { port: pt, urls: lanAddresses().map(a => `http://${a}:${pt}`) }); }
      if (await discord.handle(req, res, p, { json, readBody, admin })) return;
      if (await veto.handle(req, res, p, { json, readBody, admin, over, ip })) return;
      if (await serverBuilder.handle(req, res, p, { json, readBody, over, ip })) return;
      if (p === '/api/admin/pickem-post' && req.method === 'POST') {
        if (!admin()) return; const b = JSON.parse(await readBody(req, 1e3)), t = db.tournaments.find(x => x.id === b.tid) || db.tournaments[0]; if (!t) return json(404, { error: 'No tournament.' });
        const st = (db.pickem || {})[t.id] || {}, rows = Object.values(st).map(e => { let pts = 0, n = 0; for (const m of t.matches) if (m.winner && !m.bye && e.picks[m.id]) { n++; if (e.picks[m.id] === m.winner) pts++; } return { name: e.name, pts, n }; }).sort((x, y) => y.pts - x.pts || y.n - x.n).slice(0, 10);
        if (!rows.length) return json(400, { error: 'No pick\'em entries yet.' });
        try { const siteUrl = (process.env.PUBLIC_URL || '').replace(/\/+$/, '') || `${(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}`; await discord.announceEmbed({ title: `🔮 ${t.name}: Pick'em leaderboard`, description: rows.map((r, i) => `${['🥇', '🥈', '🥉'][i] || (i + 1) + '.'} **${r.name}** · ${r.pts}/${r.n}`).join('\n') + `\n\nMake your picks: ${siteUrl}/`, color: 0xffd75a, footer: { text: 'OCE Tournaments' } }); return json(200, { ok: true }); } catch (e) { return json(502, { error: e.message }); }
      }
      if (graphics && await graphics.handle(req, res, p, { json }, (process.env.PUBLIC_URL || '').replace(/\/+$/, '') || `${(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}`)) return;
      if (p === '/api/cards' && req.method === 'GET') { const d = await getCards(); res.setHeader('Cache-Control', 'public, max-age=3600'); return json(200, d); }
      { const cm = p.match(/^\/api\/card\/([0-9a-fA-F-]{36})\/(small|wide|large)\.png$/);
        if (cm && req.method === 'GET') {
          const id = cardId(cm[1]); if (!id) return json(404, { error: 'not found' });
          const f = path.join(dataDir, 'cards', id + '-' + cm[2] + '.png'); let buf = null;
          try { buf = fs.readFileSync(f); } catch {}
          if (!buf) { buf = await getBuf(`${VMEDIA()}/playercards/${id}/${cm[2]}art.png`, 3e6); if (!buf || buf[0] !== 0x89) return json(404, { error: 'not found' }); try { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, buf); } catch {} }
          res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800, immutable' }); return res.end(buf);
        } }
      if (p === '/api/maps' && req.method === 'GET') { const d = await getMapArt(); res.setHeader('Cache-Control', 'public, max-age=3600'); return json(200, d); }
      if (p === '/healthz') return json(200, { ok: true });
      if (p === '/api/state' && req.method === 'GET') return json(200, { tournaments: db.tournaments, signupCounts: Object.fromEntries(db.tournaments.map(t => [t.id, db.signups.filter(s => s.tid === t.id).length])) });
      // Harbour Desk relay: the streamer's control panel (any browser) pushes its state here; their OBS overlays follow it live.
      { const hm = /^\/api\/harbour\/([A-Za-z0-9_-]{16,64})(\/events)?$/.exec(p);
        if (hm) {
          const room = hbRoom(hm[1]);
          if (hm[2] && req.method === 'GET') {
            res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
            res.write(room.body ? `event: state\ndata: ${room.body}\n\n` : ': empty\n\n'); room.subs.add(res); req.on('close', () => room.subs.delete(res)); return;
          }
          if (req.method === 'GET') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(room.body || '{}'); }
          if (req.method === 'PUT') {
            if (over('harbour', ip, 900, 60e3)) return json(429, { error: 'Slow down.' });
            const body = await readBody(req, 400e3), obj = JSON.parse(body);
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return json(400, { error: 'bad state' });
            room.body = JSON.stringify(obj); room.subs.forEach(r => r.write(`event: state\ndata: ${room.body}\n\n`)); hbSave(hm[1], room);
            return json(200, { ok: true });
          }
          return json(405, { error: 'method' });
        } }
      if (p === '/api/events') { res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' }); res.write(': ok\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return; }
      if (p === '/api/state' && req.method === 'PUT') { if (!admin()) return; db.tournaments = sanitize(JSON.parse(await readBody(req, 8e6)), mkLogo); veto.overlay(db.tournaments); persist(); broadcast(); try { discord.onState(db.tournaments); } catch {} return json(200, { ok: true }); }
      // Pick'em: visitors predict match winners (locks when a match starts), leaderboard by correct picks
      if (p === '/api/pickem' && (req.method === 'GET' || req.method === 'POST')) {
        const isPost = req.method === 'POST', b = isPost ? JSON.parse(await readBody(req, 20e3)) : {}, q = new URL(req.url, 'http://x').searchParams;
        const t = db.tournaments.find(x => x.id === (isPost ? b.tid : q.get('tid'))); if (!t) return json(404, { error: 'No such tournament.' });
        const store = (db.pickem = db.pickem || {})[t.id] = (db.pickem || {})[t.id] || {}, k = String((isPost ? b.k : q.get('k')) || '');
        const open = m => !m.bye && !m.dead && m.a && m.b && !m.winner && !m.live && !(m.time && VTs && VTs.parseTz(m.time, t.tz) <= Date.now());
        const score = e => { let pts = 0, n = 0; for (const m of t.matches) if (m.winner && !m.bye && e.picks[m.id]) { n++; if (e.picks[m.id] === m.winner) pts++; } return { pts, n }; };
        if (isPost) {
          if (over('pickem', ip, 60, 3600e3)) return json(429, { error: 'Too many requests, try again later.' });
          const name = String(b.name || '').replace(/[<>\n\r]/g, '').trim().slice(0, 24); if (name.length < 2) return json(400, { error: 'Enter a name (2+ characters).' });
          let e = k && store[k]; if (!e) { if (Object.keys(store).length >= 2000) return json(400, { error: 'Pick\'em is full.' }); const nk = crypto.randomBytes(9).toString('base64url'); e = store[nk] = { name, picks: {}, at: Date.now() }; b.k = nk; }
          e.name = name; const picks = b.picks && typeof b.picks === 'object' ? b.picks : {};
          for (const [mid, tid] of Object.entries(picks).slice(0, 200)) { const m = t.matches.find(x => x.id === mid); if (m && open(m) && (tid === m.a || tid === m.b)) e.picks[mid] = tid; }
          persist(); broadcast(); const tok = k && store[k] ? k : b.k; return json(200, { ok: true, k: tok });
        }
        const rows = Object.entries(store).map(([tk, e]) => ({ tk, name: e.name, ...score(e), picked: Object.keys(e.picks).length })).sort((x, y) => y.pts - x.pts || y.n - x.n || x.name.localeCompare(y.name));
        const me = k && store[k] ? { name: store[k].name, picks: store[k].picks, ...score(store[k]) } : null;
        return json(200, { board: rows.slice(0, 50).map(r => ({ name: r.name, points: r.pts, scored: r.n, picked: r.picked, you: r.tk === k })), total: rows.length, me, open: t.matches.filter(open).map(m => m.id) });
      }
      if (p === '/api/signups' && req.method === 'POST') {
        if (over('signup', ip, 40, 3600e3)) return json(429, { error: 'Too many signups, try again later.' });
        const b = JSON.parse(await readBody(req, 10e3));
        if (b.website) return json(200, { ok: true }); // honeypot
        const t = db.tournaments.find(x => x.id === b.tid);
        if (!t || !t.signupsOpen) return json(400, { error: 'Signups are closed.' });
        if (t.requireRulesAccept && !b.accept) return json(400, { error: 'Please tick the box to accept the rules.' });
        const party = str(b.party, 40).trim(), teamName = str(b.teamName, 40).trim(), riotId = str(b.riotId, 40).trim(), discordIn = str(b.discord, 60).trim(), agent = str(b.agent, 20).trim(), note = str(b.note, 200).trim(), proof = httpUrl(str(b.proof, 300).trim()), card = cardId(b.card), avail = str(b.avail, 120).trim();
        const rank = RANKS.includes(b.rank) ? b.rank : 'Unranked', role = ROLES.includes(b.role) ? b.role : 'Flex';
        if (!RIOT_ID.test(riotId)) return json(400, { error: 'Enter your Riot ID like Name#TAG.' });
        const dv = discord.verifiedUser(req);
        if (t.requireDiscord && discord.enabled() && !dv) return json(400, { error: 'Verify with Discord first (button above the form).' });
        const discordName = dv ? dv.name : discordIn;
        if (dv && db.signups.some(x => x.tid === t.id && x.discordId === dv.id)) return json(400, { error: 'This Discord account has already signed up.' });
        if (!discordName) return json(400, { error: 'Discord is required so the organiser can contact you.' });
        const lc = riotId.toLowerCase();
        if ((t.players || []).some(x => x.riotId.toLowerCase() === lc) || db.signups.some(x => x.tid === t.id && x.riotId.toLowerCase() === lc)) return json(400, { error: 'That Riot ID is already signed up.' });
        if (party) { const pk = party.toLowerCase(); if ((t.players || []).filter(x => (x.party || '').toLowerCase() === pk).length + db.signups.filter(x => x.tid === t.id && (x.party || '').toLowerCase() === pk).length >= 5) return json(400, { error: 'That party already has 5 players.' }); }
        const taken = (t.players || []).length + db.signups.filter(x => x.tid === t.id).length, cap = t.maxPlayers || 50;
        let waitlist = false;
        if (taken >= cap) { if (t.waitlist === false || taken >= cap + 20) return json(400, { error: 'Signups are full.' }); waitlist = true; }
        const token = crypto.randomBytes(12).toString('base64url');
        db.signups.push({ id: crypto.randomBytes(5).toString('hex'), tid: t.id, riotId, discord: discordName, discordId: dv ? dv.id : '', rank, role, agent, note, proof, card, avail, acceptedAt: b.accept ? Date.now() : 0, party, teamName, token, waitlist, at: Date.now() }); persist(); broadcast(); try { discord.onSignup(t); } catch {}
        return json(200, { ok: true, me: token, waitlist, position: waitlist ? taken - cap + 1 : 0 });
      }
      if (p === '/api/signups' && req.method === 'GET') { if (!admin()) return; return json(200, db.signups.map(x => ({ ...x, checkedIn: checkins[x.token] || 0 }))); }
      if (p === '/api/admin/checkins' && req.method === 'GET') { if (!admin()) return; return json(200, checkins); }
      if (p.startsWith('/api/signups/') && req.method === 'DELETE') { if (!admin()) return; const id = p.split('/').pop(); db.signups = db.signups.filter(s => s.id !== id); persist(); broadcast(); return json(200, { ok: true }); }
      if (p === '/calendar.ics' && req.method === 'GET') {
        const q = new URL(req.url, 'http://x').searchParams.get('t'), t = db.tournaments.find(x => x.id === q) || db.tournaments[0];
        const base = (process.env.PUBLIC_URL || '').replace(/\/+$/, '') || `${(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}`;
        const fold = l => (l.length <= 73 ? l : l.match(/.{1,73}/g).join('\r\n ')), ts = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''), esc2 = x => String(x).replace(/\\/g, '\\\\').replace(/[,;]/g, m => '\\' + m).replace(/\n/g, '\\n');
        const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Valorant OCE Tournament Maker//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:' + esc2(t ? t.name : 'Valorant OCE Tournament'), 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
        if (t && VTs) for (const m of t.matches || []) {
          if (!m.time || !m.a || !m.b || m.bye || m.dead) continue; const start = VTs.parseTz(m.time, t.tz); if (isNaN(start)) continue;
          const nm = id => (t.teams.find(x => x.id === id) || {}).name || 'TBD';
          out.push('BEGIN:VEVENT', `UID:${m.id}@oce-tournament`, 'DTSTAMP:' + ts(Date.now()), 'DTSTART:' + ts(start), 'DTEND:' + ts(start + 60 * 60000), fold('SUMMARY:' + esc2(`${nm(m.a)} vs ${nm(m.b)} — ${t.name}`)), fold('DESCRIPTION:' + esc2(`${VTs.mname(t, m)} · BO${VTs.boOf(t, m)}${m.winner ? ' · finished' : ''}\n${base}/`)), 'URL:' + base + '/', 'STATUS:CONFIRMED', 'END:VEVENT');
        }
        out.push('END:VCALENDAR'); res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'public, max-age=300', 'Content-Disposition': 'inline; filename="tournament.ics"' }); return res.end(out.join('\r\n') + '\r\n');
      }
      if (p === '/api/logo' || p.startsWith('/api/logo/')) {
        const m = /^\/api\/logo\/([a-f0-9]{40})\.(png|jpg|webp)$/.exec(p), f = m && path.join(LOGOS, m[1] + '.' + m[2]);
        if (!f || !fs.existsSync(f)) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'Content-Type': { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[m[2]], 'Cache-Control': 'public, max-age=31536000, immutable' }); return fs.createReadStream(f).pipe(res);
      }
      if (p === '/api/me' && req.method === 'GET') {
        if (over('me', ip, 240, 600e3)) return json(429, { error: 'Slow down.' });
        const w = whoIs(new URL(req.url, 'http://x').searchParams.get('k')); if (!w) return json(404, { error: 'This link is not valid (or has expired).' });
        const t = w.t, now = Date.now(), ci = t.checkin || {}, tok = w.kind === 'signup' ? w.sg.token : w.pl.token;
        const src = w.kind === 'signup' ? w.sg : w.pl, pr0 = profiles[tok] || {}, out = { profile: { role: pr0.role ?? src.role ?? 'Flex', agent: pr0.agent ?? src.agent ?? '', proof: pr0.proof ?? src.proof ?? '' }, riotId: w.riotId, tournament: { id: t.id, name: t.name, tz: t.tz, startDate: t.startDate, format: t.format }, status: w.kind === 'signup' ? (w.sg.waitlist ? 'waitlist' : 'pending') : 'confirmed',
          checkin: { configured: !!(ci.from || ci.to), open: !!((ci.from || ci.to) && now >= (ci.from || 0) && (!ci.to || now <= ci.to)), from: ci.from || 0, to: ci.to || 0, done: checkins[tok] || 0 }, team: null, matches: [] };
        if (w.kind === 'player' && w.pl.teamId) {
          const team = (t.teams || []).find(x => x.id === w.pl.teamId);
          if (team) {
            out.team = { name: team.name, logo: team.logo || '', color: team.color || '', mates: (t.players || []).filter(x => x.teamId === team.id).map(x => ({ riotId: x.riotId, role: x.role, rank: x.rank })) };
            const nm = id => ((t.teams || []).find(x => x.id === id) || {}).name || 'TBD';
            out.matches = (t.matches || []).filter(m => !m.bye && !m.dead && (m.a === team.id || m.b === team.id)).sort((x, y) => x.r - y.r).map(m => ({ id: m.id, round: m.name || 'Round ' + (m.r + 1), opponent: nm(m.a === team.id ? m.b : m.a), time: m.time || '', live: !!m.live, veto: !!m.teamVeto, done: !!m.winner, won: m.winner ? m.winner === team.id : null, score: m.winner ? (m.a === team.id ? m.sa + '–' + m.sb : m.sb + '–' + m.sa) : '' }));
          }
        }
        return json(200, out);
      }
      if (p === '/api/admin/profiles' && req.method === 'GET') { if (!admin()) return; return json(200, profiles); }
      if (p === '/api/me/profile' && req.method === 'POST') {
        if (over('profile', ip, 30, 600e3)) return json(429, { error: 'Slow down.' });
        const b = JSON.parse(await readBody(req, 2e3)), w = whoIs(b.k); if (!w) return json(404, { error: 'This link is not valid.' });
        const tok = w.kind === 'signup' ? w.sg.token : w.pl.token, pr = profiles[tok] = profiles[tok] || {};
        if (b.role !== undefined) pr.role = ROLES.includes(b.role) ? b.role : 'Flex';
        if (b.agent !== undefined) pr.agent = VTs && VTs.AGENTS.includes(b.agent) ? b.agent : '';
        if (b.proof !== undefined) pr.proof = httpUrl(str(b.proof, 300).trim());
        if (b.card !== undefined) pr.card = cardId(b.card);
        pr.at = Date.now(); saveProfiles();
        if (w.kind === 'signup') { Object.assign(w.sg, { role: pr.role ?? w.sg.role, agent: pr.agent ?? w.sg.agent, proof: pr.proof ?? w.sg.proof, card: pr.card ?? w.sg.card }); persist(); }
        broadcast(); return json(200, { ok: true, profile: pr });
      }
      if (p === '/api/me/checkin' && req.method === 'POST') {
        if (over('checkin', ip, 60, 600e3)) return json(429, { error: 'Slow down.' });
        const b = JSON.parse(await readBody(req, 1e3)), w = whoIs(b.k); if (!w) return json(404, { error: 'This link is not valid.' });
        const ci = w.t.checkin || {}, now = Date.now();
        if (!(ci.from || ci.to)) return json(400, { error: 'Check-in is not set up for this tournament.' });
        if (now < (ci.from || 0)) return json(400, { error: 'Check-in has not opened yet.' });
        if (ci.to && now > ci.to) return json(400, { error: 'Check-in has closed.' });
        const tok = w.kind === 'signup' ? w.sg.token : w.pl.token; checkins[tok] = now; saveCheckins(); broadcast();
        return json(200, { ok: true, at: now });
      }
      if (p.startsWith('/api/')) return json(404, { error: 'not found' });
      if (p === '/admin') { res.writeHead(301, { Location: '/admin/' }); return res.end(); }
      const f = path.join(pub, path.normalize(p.endsWith('/') ? p + 'index.html' : p).replace(/^(\.\.[/\\])+/, ''));
      if (!f.startsWith(pub) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
      if (f === path.join(pub, 'index.html')) {
        const t = db.tournaments[0], esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
        const title = t ? t.name + ' · Valorant OCE Tournament' : 'Valorant OCE Tournament Maker';
        const desc = t ? (t.description ? t.description.replace(/\s+/g, ' ').slice(0, 200) : `${t.teams.length} teams, ${t.players.length} players. Live bracket, results and signups.`) : 'Brackets, signups, map vetoes and live results for Valorant OCE tournaments.';
        const base = (process.env.PUBLIC_URL || '').replace(/\/+$/, '') || `${(req.headers['x-forwarded-proto'] || 'http').split(',')[0]}://${req.headers.host}`;
        const tags = `<meta property="og:type" content="website"><meta property="og:site_name" content="Valorant OCE Tournament Maker"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${esc(base)}/icon.png"><meta name="twitter:card" content="summary"><meta name="description" content="${esc(desc)}">`;
        const html = fs.readFileSync(f, 'utf8').replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`).replace('</head>', tags + '</head>');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(html);
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': /^\/maps\//.test(p) ? 'public, max-age=604800' : 'no-cache' }); fs.createReadStream(f).pipe(res);
    } catch (e) { if (process.env.DEBUG) console.error(e); json(400, { error: 'bad request' }); }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve({
      port: server.address().port, lan: lanAddresses(),
      close: () => new Promise(r => { clearInterval(ping); clearInterval(hbPing); clients.forEach(c => c.end()); hbRooms.forEach(h => { clearTimeout(h.t); h.subs.forEach(c => c.end()); }); server.close(() => r()); server.closeAllConnections?.(); })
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
      console.log(`\nValorant OCE Tournament Maker is running.\n  Organizer panel: http://localhost:${s.port}/admin/\n  Public site:                     http://localhost:${s.port}/`);
      s.lan.forEach(a => console.log(`  Players on your network:         http://${a}:${s.port}/`));
      console.log(`  Admin key for other devices:     ${key}   (also in ${kf})\n`);
    })
    .catch(e => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set PORT=3001 (or another).` : e.message); process.exit(1); });
}
