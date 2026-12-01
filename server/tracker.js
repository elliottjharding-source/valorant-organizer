'use strict';
// Player rank lookup through the community HenrikDev API (tracker.gg has no public API for third-party apps).
// Needs HENRIK_API_KEY on the server (free "Basic" key). Results are cached for an hour. Nothing is scraped.
const https = require('https'), http = require('http');
const RANKS = ['Unranked', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Immortal', 'Radiant'];
const base = () => (process.env.HENRIK_API_BASE || 'https://api.henrikdev.xyz').replace(/\/+$/, '');
const key = () => process.env.HENRIK_API_KEY || '';
const cache = new Map(); const TTL = 3600e3;

function get(p) {
  return new Promise((resolve, reject) => {
    const u = new URL(base() + p), lib = u.protocol === 'http:' ? http : https;
    const req = lib.get({ hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, timeout: 10000, headers: { Authorization: key(), Accept: 'application/json', 'User-Agent': 'oce-tournament-maker' } }, res => {
      let b = ''; res.on('data', c => { b += c; if (b.length > 2e6) req.destroy(); }); res.on('end', () => { let j = null; try { j = JSON.parse(b); } catch {} resolve({ status: res.statusCode, body: j }); });
    });
    req.on('timeout', () => req.destroy(new Error('The rank service timed out'))); req.on('error', reject);
  });
}
// "Gold 2" -> "Gold", "Radiant" -> "Radiant", "Unrated"/"" -> "Unranked"
const baseRank = name => { const n = String(name || '').toLowerCase(); return RANKS.slice(1).find(r => n.startsWith(r.toLowerCase())) || 'Unranked'; };
// tolerant of the different shapes the community API has used for a rank object
const tierName = o => { if (!o) return ''; if (typeof o === 'string') return o; const t = o.tier; return (t && (typeof t === 'string' ? t : t.name)) || o.currenttierpatched || o.patched_tier || o.name || ''; };
function parseMmr(d) {
  const cur = (d && (d.current || d.current_data)) || {}, peak = (d && (d.peak || d.highest_rank)) || {};
  const curName = tierName(cur) || (cur.data && tierName(cur.data)) || '', pkName = tierName(peak);
  return { tier: curName, rank: baseRank(curName), rr: cur.rr ?? cur.ranking_in_tier ?? null, peakTier: pkName, peak: baseRank(pkName) };
}
async function lookup(riotId) {
  const m = /^(.{1,32})#([A-Za-z0-9]{2,8})$/.exec(String(riotId || '').trim()); if (!m) throw Object.assign(new Error('Riot ID must look like Name#TAG'), { code: 400 });
  if (!key()) throw Object.assign(new Error('Rank lookup is not set up: add HENRIK_API_KEY on the server (free key from the HenrikDev Discord).'), { code: 503 });
  const [, name, tag] = m, id = (name + '#' + tag).toLowerCase(), hit = cache.get(id); if (hit && Date.now() - hit.at < TTL) return { ...hit.v, cached: true };
  const en = encodeURIComponent, fail = r => { throw Object.assign(new Error(r.status === 401 || r.status === 403 ? 'The rank API key was rejected.' : r.status === 429 ? 'Rank service is rate limited — try again in a minute.' : r.status === 404 ? 'Account not found (check the Riot ID).' : 'Rank service error ' + r.status), { code: r.status === 404 ? 404 : r.status === 429 ? 429 : 502 }); };
  const acct = await get(`/valorant/v2/account/${en(name)}/${en(tag)}`); if (acct.status !== 200) fail(acct);
  const ad = (acct.body && acct.body.data) || {}, region = String(ad.region || 'ap').toLowerCase().replace(/[^a-z]/g, '') || 'ap';
  const mmr = await get(`/valorant/v3/mmr/${en(region)}/pc/${en(name)}/${en(tag)}`); if (mmr.status !== 200) fail(mmr);
  const r = parseMmr((mmr.body && mmr.body.data) || {});
  const cd = ad.card && (typeof ad.card === 'string' ? ad.card : ad.card.id), v = { riotId: name + '#' + tag, ...r,  level: ad.account_level ?? null, region, at: Date.now(), profileUrl: `https://tracker.gg/valorant/profile/riot/${en(name)}%23${en(tag)}/overview` };
  if (/^[0-9a-f-]{36}$/i.test(cd || '')) v.card = cd.toLowerCase();
  cache.set(id, { v, at: Date.now() }); return v;
}
// ---- finished custom games (stats import). Riot has no feed for in-progress games, so this reads games that already ended. ----
const lc = s => String(s || '').toLowerCase();
const num = v => (Number.isFinite(+v) ? +v : 0);
// tolerant of the v3 and v4 response shapes
function parseMatches(body) {
  const arr = body && Array.isArray(body.data) ? body.data : []; const out = [];
  for (const m of arr) {
    const md = m.metadata || {}, v4 = Array.isArray(m.players);
    const plist = v4 ? m.players : (m.players && (m.players.all_players || [])) || [];
    const team = p => lc(p.team_id || p.team || ''), teams = {};
    if (Array.isArray(m.teams)) m.teams.forEach(t => { teams[lc(t.team_id || t.team_name)] = { roundsWon: num(t.rounds && t.rounds.won), won: !!t.won }; });
    else if (m.teams) for (const k of Object.keys(m.teams)) { const t = m.teams[k]; teams[lc(k)] = { roundsWon: num(t.rounds_won), won: !!t.has_won }; }
    const rounds = num(md.rounds_played) || (Array.isArray(m.rounds) ? m.rounds.length : 0) || Object.values(teams).reduce((a, t) => a + t.roundsWon, 0);
    const started = md.game_start ? num(md.game_start) * 1000 : md.started_at ? Date.parse(md.started_at) : 0;
    out.push({ id: md.matchid || md.match_id || '', map: (md.map && md.map.name) || (typeof md.map === 'string' ? md.map : '') || '', startedAt: started || 0, rounds, mode: md.mode || (md.queue && (md.queue.name || md.queue.id)) || '', teams,
      players: plist.map(p => ({ name: p.name || '', tag: p.tag || '', riotId: (p.name || '') + '#' + (p.tag || ''), team: team(p), agent: (p.character) || (p.agent && p.agent.name) || '', k: num(p.stats && p.stats.kills), d: num(p.stats && p.stats.deaths), a: num(p.stats && p.stats.assists), score: num(p.stats && p.stats.score) })) });
  }
  return out;
}
async function recentMatches(riotId, size = 5) {
  const m = /^(.{1,32})#([A-Za-z0-9]{2,8})$/.exec(String(riotId || '').trim()); if (!m) throw Object.assign(new Error('Riot ID must look like Name#TAG'), { code: 400 });
  if (!key()) throw Object.assign(new Error('Not set up: add HENRIK_API_KEY on the server.'), { code: 503 });
  const [, name, tag] = m, en = encodeURIComponent, acct = await lookup(name + '#' + tag), region = acct.region || 'ap', n = Math.max(1, Math.min(10, +size || 5));
  const tryGet = async p => { const r = await get(p); if (r.status === 401 || r.status === 403) throw Object.assign(new Error('The rank API key was rejected.'), { code: 502 }); if (r.status === 429) throw Object.assign(new Error('Rate limited. Try again in a minute.'), { code: 429 }); return r; };
  let r = await tryGet(`/valorant/v4/matches/${en(region)}/pc/${en(name)}/${en(tag)}?mode=custom&size=${n}`);
  if (r.status !== 200 || !r.body || !Array.isArray(r.body.data)) r = await tryGet(`/valorant/v3/matches/${en(region)}/${en(name)}/${en(tag)}?mode=custom&size=${n}`);
  if (r.status === 404) return { riotId: name + '#' + tag, matches: [] };
  if (r.status !== 200) throw Object.assign(new Error('Match lookup failed (' + r.status + ').'), { code: 502 });
  return { riotId: name + '#' + tag, matches: parseMatches(r.body) };
}
module.exports = { lookup, parseMmr, parseMatches, recentMatches, baseRank, configured: () => !!key() };
