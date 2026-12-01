'use strict';
// Rank lookup against a mock of the community API.   node --test server/test-tracker.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http'), { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { parseMmr, baseRank } = require('./tracker.js');

const MOCK = 4140 + Math.floor(Math.random() * 20), PORT = 4170 + Math.floor(Math.random() * 20), KEY = 'tracker-admin-key-1', APIKEY = 'HDEV-test-key';
const B = `http://127.0.0.1:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oce-tr-'));
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.5' };
const hits = []; let mock, srv, noKeySrv;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lookup = async (riotId, base = B) => { const r = await fetch(base + '/api/admin/lookup', { method: 'POST', headers: H, body: JSON.stringify({ riotId }) }); return [r.status, await r.json()]; };
const start = (port, env) => spawn('node', [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: fs.mkdtempSync(path.join(dir, 'd-')), ADMIN_KEY: KEY, ...env }, stdio: 'ignore' });
const waitUp = async port => { for (let i = 0; i < 40; i++) { try { await fetch(`http://127.0.0.1:${port}/healthz`); return; } catch { await sleep(100); } } throw new Error('no start'); };

before(async () => {
  mock = http.createServer((req, res) => {
    hits.push({ u: req.url, auth: req.headers.authorization }); const j = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    let m;
    if ((m = req.url.match(/^\/valorant\/v2\/account\/([^/]+)\/([^/]+)$/))) {
      const n = decodeURIComponent(m[1]).toLowerCase();
      if (req.headers.authorization !== APIKEY) return j(401, { status: 401 }); if (n === 'ghost') return j(404, { status: 404 }); if (n === 'busy') return j(429, { status: 429 });
      return j(200, { status: 200, data: { puuid: 'x', region: n === 'kiwi' ? 'ap' : 'eu', account_level: 123, name: m[1], tag: m[2] } });
    }
    if ((m = req.url.match(/^\/valorant\/v3\/mmr\/([^/]+)\/pc\/([^/]+)\/([^/]+)$/))) {
      const n = decodeURIComponent(m[2]).toLowerCase();
      if (n === 'newbie') return j(200, { status: 200, data: { current: { tier: { id: 0, name: 'Unrated' }, rr: 0 }, peak: null } });
      if (n === 'oldshape') return j(200, { status: 200, data: { current_data: { currenttierpatched: 'Platinum 3', ranking_in_tier: 41 }, highest_rank: { patched_tier: 'Diamond 1' } } });
      return j(200, { status: 200, data: { account: {}, current: { tier: { id: 12, name: 'Gold 2' }, rr: 37 }, peak: { tier: { id: 21, name: 'Diamond 1' } }, seasonal: [] } });
    }
    if ((m = req.url.match(/^\/valorant\/v4\/matches\/([^/]+)\/pc\/([^/]+)\/([^/?]+)\?/))) {
      const n = decodeURIComponent(m[2]).toLowerCase(); if (n === 'v3only') return j(404, { status: 404 }); if (n === 'nogames') return j(200, { status: 200, data: [] });
      const pl = (name, tag, team, agent, k, d, a, score) => ({ name, tag, team_id: team, agent: { name: agent }, stats: { score, kills: k, deaths: d, assists: a } });
      return j(200, { status: 200, data: [{ metadata: { match_id: 'mm1', map: { name: 'Ascent' }, started_at: '2026-12-01T10:00:00Z', queue: { id: 'custom' } }, rounds: new Array(20).fill({}), teams: [{ team_id: 'Red', won: true, rounds: { won: 13, lost: 7 } }, { team_id: 'Blue', won: false, rounds: { won: 7, lost: 13 } }],
        players: [pl('Kiwi', 'OCE1', 'Red', 'Jett', 20, 10, 3, 5600), pl('Bob', 'OCE2', 'Blue', 'Sova', 12, 15, 6, 3000)] }] });
    }
    if ((m = req.url.match(/^\/valorant\/v3\/matches\/([^/]+)\/([^/]+)\/([^/?]+)\?/))) {
      return j(200, { status: 200, data: [{ metadata: { matchid: 'old1', map: 'Bind', game_start: 1780000000, rounds_played: 24, mode: 'Custom Game' }, teams: { red: { has_won: false, rounds_won: 11 }, blue: { has_won: true, rounds_won: 13 } },
        players: { all_players: [{ name: 'V3Guy', tag: 'AP1', team: 'Red', character: 'Raze', stats: { score: 4800, kills: 18, deaths: 14, assists: 2 } }] } }] });
    }
    j(404, { status: 404 });
  }).listen(MOCK);
  srv = start(PORT, { HENRIK_API_KEY: APIKEY, HENRIK_API_BASE: `http://127.0.0.1:${MOCK}` }); noKeySrv = start(PORT + 30, { HENRIK_API_KEY: '' });
  await waitUp(PORT); await waitUp(PORT + 30);
});
after(() => { srv && srv.kill(); noKeySrv && noKeySrv.kill(); mock && mock.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test('rank names reduce to the app\'s ranks and tolerate different response shapes', () => {
  assert.equal(baseRank('Gold 2'), 'Gold'); assert.equal(baseRank('Radiant'), 'Radiant'); assert.equal(baseRank('Unrated'), 'Unranked'); assert.equal(baseRank(''), 'Unranked'); assert.equal(baseRank('Ascendant 3'), 'Ascendant'); assert.equal(baseRank('Immortal 1'), 'Immortal');
  assert.deepEqual({ ...parseMmr({ current: { tier: { name: 'Gold 2' }, rr: 37 }, peak: { tier: { name: 'Diamond 1' } } }) }, { tier: 'Gold 2', rank: 'Gold', rr: 37, peakTier: 'Diamond 1', peak: 'Diamond' });
  assert.equal(parseMmr({ current_data: { currenttierpatched: 'Platinum 3', ranking_in_tier: 41 }, highest_rank: { patched_tier: 'Diamond 1' } }).rank, 'Platinum');
  assert.equal(parseMmr({ current: { tier: 'Silver 1' } }).rank, 'Silver'); assert.equal(parseMmr({}).rank, 'Unranked'); assert.equal(parseMmr(null).rank, 'Unranked');
});

test('lookup returns rank, peak, level, region and a tracker.gg link — and sends the key to the API only', async () => {
  const [st, r] = await lookup('Player One#OCE1');
  assert.equal(st, 200); assert.equal(r.rank, 'Gold'); assert.equal(r.tier, 'Gold 2'); assert.equal(r.rr, 37); assert.equal(r.peak, 'Diamond'); assert.equal(r.level, 123); assert.equal(r.region, 'eu');
  assert.equal(r.profileUrl, 'https://tracker.gg/valorant/profile/riot/Player%20One%23OCE1/overview');
  assert.ok(hits.length >= 2 && hits.every(h => h.auth === APIKEY), 'the API key is sent to the rank service');
  assert.ok(!JSON.stringify(r).includes(APIKEY), 'the key never appears in the response');
  assert.equal((await lookup('Kiwi#AP01'))[1].region, 'ap', 'the account\'s own region is used for the rank request');
  assert.ok(hits.some(h => /\/mmr\/ap\/pc\/Kiwi\/AP01$/.test(h.u)));
});

test('unranked, old response shape, and the cache', async () => {
  assert.equal((await lookup('Newbie#NEW1'))[1].rank, 'Unranked');
  assert.equal((await lookup('OldShape#OLD1'))[1].rank, 'Platinum');
  const before = hits.length; const [, again] = await lookup('Player One#OCE1'); assert.equal(again.cached, true); assert.equal(hits.length, before, 'repeat lookups come from the cache');
});

test('clear errors: bad Riot ID, unknown account, rate limit, rejected key, missing key', async () => {
  assert.equal((await lookup('no-tag-here'))[0], 400);
  const [s404, b404] = await lookup('Ghost#GONE'); assert.equal(s404, 404); assert.match(b404.error, /not found/i);
  const [s429, b429] = await lookup('Busy#BUSY'); assert.equal(s429, 429); assert.match(b429.error, /rate limited/i);
  const bad = start(PORT + 31, { HENRIK_API_KEY: 'WRONG', HENRIK_API_BASE: `http://127.0.0.1:${MOCK}` }); await waitUp(PORT + 31);
  try { const [sk, bk] = await lookup('Player One#OCE1', `http://127.0.0.1:${PORT + 31}`); assert.equal(sk, 502); assert.match(bk.error, /key was rejected/i); } finally { bad.kill(); }
  const [s503, b503] = await lookup('Player One#OCE1', `http://127.0.0.1:${PORT + 30}`); assert.equal(s503, 503); assert.match(b503.error, /HENRIK_API_KEY/);
});

test('only the organizer can use the lookup', async () => {
  const r = await fetch(B + '/api/admin/lookup', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '1.2.3.4' }, body: JSON.stringify({ riotId: 'A#BBBB' }) });
  assert.equal(r.status, 401);
  assert.equal((await (await fetch(B + '/api/admin/lookup/status', { headers: H })).json()).configured, true);
  assert.equal((await (await fetch(`http://127.0.0.1:${PORT + 30}/api/admin/lookup/status`, { headers: H })).json()).configured, false);
});

test('finished custom games: v4 and v3 shapes parse into players, score, map and rounds', async () => {
  const get = async r => { const x = await fetch(B + '/api/admin/valorant-matches?riotId=' + encodeURIComponent(r), { headers: H }); return [x.status, await x.json()]; };
  let [st, j] = await get('Kiwi#OCE1'); assert.equal(st, 200); assert.equal(j.matches.length, 1);
  const g = j.matches[0]; assert.equal(g.map, 'Ascent'); assert.equal(g.rounds, 20); assert.equal(g.teams.red.roundsWon, 13); assert.equal(g.teams.blue.roundsWon, 7);
  assert.deepEqual(g.players[0], { name: 'Kiwi', tag: 'OCE1', riotId: 'Kiwi#OCE1', team: 'red', agent: 'Jett', k: 20, d: 10, a: 3, score: 5600 });
  [st, j] = await get('V3only#OCE9'); assert.equal(st, 200); assert.equal(j.matches[0].map, 'Bind'); assert.equal(j.matches[0].rounds, 24); assert.equal(j.matches[0].players[0].agent, 'Raze'); assert.equal(j.matches[0].teams.blue.won, true);
  [st, j] = await get('Nogames#OCE1'); assert.equal(st, 200); assert.deepEqual(j.matches, []);
  assert.equal((await get('bad id'))[0], 400);
  assert.equal((await fetch(B + '/api/admin/valorant-matches?riotId=A%23BBBB', { headers: { 'x-forwarded-for': '1.2.3.4' } })).status, 401);
});
