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
module.exports = { lookup, parseMmr, baseRank, configured: () => !!key() };
