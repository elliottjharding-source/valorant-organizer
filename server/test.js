'use strict';
// Run with:  node --test server/        (no dependencies)
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), vm = require('node:vm');

const KEY = 'test-admin-key-123', PORT = 3900 + Math.floor(Math.random() * 90);
const B = `http://127.0.0.1:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oce-test-'));
const ADM = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.9' }; // behaves like a request through a proxy
let srv;
const J = async (p, o = {}) => { const r = await fetch(B + p, o); let b = null; try { b = await r.json(); } catch {} return [r.status, b]; };
const post = (p, body, h = { 'Content-Type': 'application/json' }) => J(p, { method: 'POST', headers: h, body: JSON.stringify(body) });
const sleep = ms => new Promise(r => setTimeout(r, ms));

before(async () => {
  srv = spawn('node', [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dir, ADMIN_KEY: KEY, DISCORD_CLIENT_ID: '', DISCORD_BOT_TOKEN: '' }, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/healthz'); return; } catch { await sleep(100); } }
  throw new Error('server did not start');
});
after(() => { srv && srv.kill(); fs.rmSync(dir, { recursive: true, force: true }); });

const team = (id, name) => ({ id, name });
const publish = tournaments => J('/api/state', { method: 'PUT', headers: ADM, body: JSON.stringify({ tournaments }) });

test('health and static pages', async () => {
  assert.deepEqual((await J('/healthz'))[1], { ok: true });
  for (const p of ['/', '/admin/', '/veto.html', '/overlay.html', '/vt.js']) assert.equal((await fetch(B + p)).status, 200, p);
  assert.equal((await fetch(B + '/../server.js')).status, 404, 'path traversal must not leak source');
  assert.equal((await fetch(B + '/data.json')).status, 404);
});

test('admin endpoints need the key when reached through a proxy', async () => {
  assert.equal((await J('/api/admin/store', { headers: { 'x-forwarded-for': '1.2.3.4' } }))[0], 401);
  assert.equal((await J('/api/admin/store', { headers: { 'x-forwarded-for': '1.2.3.4', Authorization: 'Bearer wrong' } }))[0], 401);
  assert.equal((await J('/api/admin/store', { headers: ADM }))[0], 200);
  assert.equal((await J('/api/signups', { headers: { 'x-forwarded-for': '1.2.3.4' } }))[0], 401);
});

test('publishing sanitizes input and never leaks contacts or party codes by default', async () => {
  const [st] = await publish([{ id: 't1', name: 'Cup', tz: 'Not/AZone', signupsOpen: true, maxPlayers: 7, publicCodes: false,
    teams: [{ ...team('a', 'Alpha'), logo: 'javascript:alert(1)', color: 'red' }, team('b', 'Bravo')],
    players: [{ id: 'p1', riotId: 'One#AAA', discord: 'secret-user', discordId: '999', rank: 'Gold', role: 'Duelist', teamId: 'a' }],
    matches: [{ id: 'm1', r: 0, i: 0, a: 'a', b: 'b', code: 'SECRET1', sa: 3, sb: 1, stats: {}, veto: { steps: [{ act: 'ban', team: 'a', map: 'Bind' }] } }] }]);
  assert.equal(st, 200);
  const [, pub] = await J('/api/state'), t = pub.tournaments[0];
  assert.equal(t.tz, 'Australia/Sydney', 'invalid zone falls back to OCE default');
  assert.equal(t.teams[0].logo, '', 'non-http logo URLs are dropped');
  assert.equal(t.teams[0].color, '', 'bad colours are dropped');
  assert.equal(t.matches[0].code, '', 'party code hidden unless publicCodes');
  assert.ok(!JSON.stringify(pub).includes('secret-user') && !JSON.stringify(pub).includes('999'), 'no Discord data in public state');
  assert.deepEqual(t.matches[0].veto.steps[0].map, 'Bind');
});

test('signup validation, honeypot, duplicates and party cap', async () => {
  const ok = { tid: 't1', riotId: 'Alice#OCE1', discord: 'alice', rank: 'Gold', role: 'Flex' };
  assert.equal((await post('/api/signups', ok))[0], 200);
  assert.equal((await post('/api/signups', { ...ok, riotId: 'alice#oce1' }))[0], 400, 'duplicate Riot ID (case-insensitive)');
  assert.equal((await post('/api/signups', { ...ok, riotId: 'NoTag' }))[0], 400, 'Riot ID needs #TAG');
  assert.equal((await post('/api/signups', { ...ok, riotId: 'Bob#OCE2', discord: '' }))[0], 400, 'Discord required');
  assert.equal((await post('/api/signups', { ...ok, riotId: 'Bot#OCE3', website: 'http://spam' }))[0], 200, 'honeypot answers OK…');
  const [, list] = await J('/api/signups', { headers: ADM });
  assert.ok(!list.some(s => s.riotId === 'Bot#OCE3'), '…but stores nothing');
  assert.equal((await post('/api/signups', { ...ok, tid: 'nope', riotId: 'X#1111' }))[0], 400, 'unknown tournament');
  for (let i = 0; i < 5; i++) assert.equal((await post('/api/signups', { ...ok, riotId: `Squad${i}#S${i}x`, party: 'Squad' }))[0], 200);
  const [s6, b6] = await post('/api/signups', { ...ok, riotId: 'Squad9#S9xx', party: 'squad' });
  assert.equal(s6, 400); assert.match(b6.error, /5 players/);
  // over capacity (maxPlayers 7: 1 published + 6 pending) → waitlist, not a rejection
  const [sf, bf] = await post('/api/signups', { ...ok, riotId: 'Late#LATE' });
  assert.equal(sf, 200); assert.equal(bf.waitlist, true); assert.equal(bf.position, 1);
  for (const s of list) await J('/api/signups/' + s.id, { method: 'DELETE', headers: ADM });
});

test('closed signups are refused', async () => {
  await publish([{ id: 't2', name: 'Closed', signupsOpen: false, teams: [], players: [], matches: [] }]);
  assert.equal((await post('/api/signups', { tid: 't2', riotId: 'A#BBBB', discord: 'a' }))[0], 400);
});

test('captain veto: turn order, view-only links, sides, decider, party code, agreeing result', async () => {
  await publish([{ id: 't3', name: 'Veto', teams: [team('a', 'A'), team('b', 'B')], players: [], matches: [{ id: 'mv1', r: 0, i: 0, a: 'a', b: 'b' }] }]);
  const steps = [{ act: 'ban', team: 'a' }, { act: 'ban', team: 'b' }, { act: 'pick', team: 'a' }, { act: 'pick', team: 'b' }, { act: 'ban', team: 'a' }, { act: 'ban', team: 'b' }, { act: 'decider' }];
  const [so, e] = await post('/api/admin/veto/open', { mid: 'mv1', tid: 't3', pool: ['Abyss', 'Ascent', 'Bind', 'Haven', 'Lotus', 'Split', 'Sunset'], steps }, ADM);
  assert.equal(so, 200); assert.ok(e.tokA && e.tokB && e.tokA !== e.tokB);
  assert.equal((await post('/api/admin/veto/open', { mid: 'mv1', tid: 't3', pool: ['X', 'Y', 'Z'], steps }, ADM))[1].tokA, e.tokA, 'opening twice keeps the same links');
  const act = (k, body) => post('/api/veto', { mid: 'mv1', k, ...body });
  assert.equal((await act(e.tokB, { type: 'ban', map: 'Bind' }))[0], 400, 'B cannot go first');
  assert.equal((await act('', { type: 'ban', map: 'Bind' }))[0], 403, 'no token = view only');
  assert.equal((await act('wrong', { type: 'ban', map: 'Bind' }))[0], 403);
  assert.equal((await act(e.tokA, { type: 'ban', map: 'Nowhere' }))[0], 400, 'map must be in the pool');
  assert.equal((await act(e.tokA, { type: 'ban', map: 'Bind' }))[0], 200);
  assert.equal((await act(e.tokA, { type: 'ban', map: 'Haven' }))[0], 400, 'A cannot go twice');
  assert.equal((await act(e.tokB, { type: 'ban', map: 'Bind' }))[0], 400, 'banned map is gone');
  assert.equal((await act(e.tokB, { type: 'ban', map: 'Haven' }))[0], 200);
  assert.equal((await act(e.tokA, { type: 'pick', map: 'Ascent' }))[0], 200);
  let [, v] = await J(`/api/veto/mv1?k=${e.tokA}`);
  assert.equal(v.turn.need, 'side'); assert.equal(v.turn.who, 'b', "the other team chooses the side on A's pick");
  assert.equal((await act(e.tokA, { type: 'side', side: 'Attack' }))[0], 400, 'picker cannot choose own side');
  assert.equal((await act(e.tokB, { type: 'side', side: 'Sideways' }))[0], 400);
  assert.equal((await act(e.tokB, { type: 'side', side: 'Defend' }))[0], 200);
  assert.equal((await act(e.tokB, { type: 'pick', map: 'Lotus' }))[0], 200);
  assert.equal((await act(e.tokA, { type: 'side', side: 'Attack' }))[0], 200);
  assert.equal((await act(e.tokA, { type: 'ban', map: 'Abyss' }))[0], 200);
  assert.equal((await act(e.tokB, { type: 'ban', map: 'Split' }))[0], 200);
  [, v] = await J(`/api/veto/mv1?k=${e.tokA}`);
  const dec = v.steps[6]; assert.equal(dec.map, 'Sunset', 'last remaining map is the decider'); assert.equal(dec.sideTeam, 'a', 'team that did not make the last ban picks the decider side');
  assert.equal((await act(e.tokA, { type: 'side', side: 'Defend' }))[0], 200);
  assert.ok((await J(`/api/veto/mv1?k=${e.tokA}`))[1].turn.done);
  // published state carries the veto for the bracket/overlays
  assert.equal((await J('/api/state'))[1].tournaments.find(t => t.id === 't3').matches[0].veto.steps.filter(s => s.map).length, 7);
  // party code + results
  const code = (k, c) => post('/api/veto/code', { mid: 'mv1', k, code: c }), rep = (k, sa, sb) => post('/api/veto/report', { mid: 'mv1', k, sa, sb });
  assert.equal((await code(e.tokA, 'no good!'))[0], 400);
  assert.equal((await code('', 'ABC123'))[0], 403);
  assert.equal((await code(e.tokA, 'ABC123'))[0], 200);
  assert.equal((await J(`/api/veto/mv1?k=${e.tokB}`))[1].code, 'ABC123', 'opponent captain sees the code');
  assert.equal((await J('/api/veto/mv1'))[1].code, '', 'spectators do not');
  assert.equal((await rep(e.tokA, 13, 13))[0], 400, 'no ties');
  const [, r1] = await rep(e.tokA, 13, 9); assert.equal(r1.matched, false);
  const [, r2] = await rep(e.tokB, 13, 7); assert.equal(r2.dispute, true, 'different scores = dispute, no result');
  assert.equal((await J(`/api/veto/mv1?k=${e.tokA}`))[1].result, null);
  const [, r3] = await rep(e.tokB, 13, 9); assert.equal(r3.matched, true, 'matching reports confirm the result');
  assert.deepEqual((await J(`/api/veto/mv1?k=${e.tokA}`))[1].result.sa, 13);
  assert.equal((await rep(e.tokA, 1, 2))[0], 400, 'confirmed results are locked');
  assert.equal((await post('/api/admin/veto/clear-report', { mid: 'mv1' }, ADM))[0], 200);
  assert.equal((await J(`/api/veto/mv1?k=${e.tokA}`))[1].result, null);
});

test('veto page cannot be used before the veto is finished for code/report', async () => {
  await publish([{ id: 't4', name: 'V2', teams: [team('a', 'A'), team('b', 'B')], players: [], matches: [{ id: 'mv2', r: 0, i: 0, a: 'a', b: 'b' }] }]);
  const [, e] = await post('/api/admin/veto/open', { mid: 'mv2', tid: 't4', pool: ['A1', 'B1', 'C1'], steps: [{ act: 'ban', team: 'a' }, { act: 'ban', team: 'b' }, { act: 'decider' }] }, ADM);
  assert.equal((await post('/api/veto/code', { mid: 'mv2', k: e.tokA, code: 'ABC123' }))[0], 400);
  assert.equal((await post('/api/veto/report', { mid: 'mv2', k: e.tokA, sa: 13, sb: 5 }))[0], 400);
});

test('organizer data store round-trips and keeps a daily backup', async () => {
  const data = { list: [{ id: 'x', name: 'Persist' }], cur: 'x' };
  assert.equal((await J('/api/admin/store', { method: 'PUT', headers: ADM, body: JSON.stringify(data) }))[0], 200);
  assert.deepEqual((await J('/api/admin/store', { headers: ADM }))[1].data, data);
  assert.ok(fs.readdirSync(path.join(dir, 'backups')).length >= 1);
  assert.equal((await J('/api/admin/store', { method: 'PUT', headers: ADM, body: '{not json' }))[0], 400);
});

test('time zone helpers handle OCE zones and daylight saving', () => {
  const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx);
  const V = ctx.window.VT, utc = (s, z) => new Date(V.parseTz(s, z)).toISOString();
  assert.equal(utc('2026-12-01T19:00', 'Australia/Sydney'), '2026-12-01T08:00:00.000Z');   // AEDT +11
  assert.equal(utc('2026-07-01T19:00', 'Australia/Sydney'), '2026-07-01T09:00:00.000Z');   // AEST +10
  assert.equal(utc('2026-12-01T19:00', 'Australia/Perth'), '2026-12-01T11:00:00.000Z');    // AWST +8
  assert.equal(utc('2026-12-01T19:00', 'Australia/Brisbane'), '2026-12-01T09:00:00.000Z'); // no DST
  assert.equal(utc('2026-12-01T19:00', 'Pacific/Auckland'), '2026-12-01T06:00:00.000Z');   // NZDT +13
  assert.equal(V.toInputTz(Date.UTC(2026, 11, 1, 8, 0), 'Australia/Sydney'), '2026-12-01T19:00');
  assert.equal(V.okTz('Bad/Zone'), 'Australia/Sydney');
  assert.ok(isNaN(V.parseTz('', 'Australia/Sydney')));
});

test('bracket engine: double elimination is correct for every size, with upsets and bracket resets', () => {
  const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx);
  const V = ctx.window.VT; let resets = 0;
  for (let n = 3; n <= 20; n++) for (let rep = 0; rep < 25; rep++) {
    const t = { format: 'double', bo: 1, finalsBo: 3, teams: Array.from({ length: n }, (_, i) => ({ id: 't' + (i + 1), name: 'T' + (i + 1) })), players: [], matches: [] };
    V.generate(t); const losses = {};
    for (let g = 0; g < 300; g++) {
      const m = t.matches.find(x => x.a && x.b && !x.winner && !x.bye && !x.dead); if (!m) break;
      assert.ok((losses[m.a] || 0) < 2 && (losses[m.b] || 0) < 2, 'a team with two losses must never play again');
      const wa = Math.random() < .5; m.sa = wa ? 13 : 7; m.sb = wa ? 7 : 13; m.winner = wa ? m.a : m.b; const lo = wa ? m.b : m.a; losses[lo] = (losses[lo] || 0) + 1; V.recompute(t);
    }
    const ch = V.champion(t); assert.ok(ch, `n=${n}: a champion is decided`);
    assert.ok(t.teams.filter(x => x.id !== ch).every(x => losses[x.id] === 2), `n=${n}: everyone else lost exactly twice`);
    assert.ok((losses[ch] || 0) <= 1, 'champion has at most one loss');
    if (!t.matches.find(m => m.reset).skip) resets++;
  }
  assert.ok(resets > 0, 'the bracket-reset path was exercised');
  for (const n of [4, 8, 16]) { const t = { format: 'double', bo: 1, finalsBo: 3, teams: Array.from({ length: n }, (_, i) => ({ id: 't' + (i + 1), name: 'T' + (i + 1) })), players: [], matches: [] }; V.generate(t);
    let played = 0; for (let g = 0; g < 100; g++) { const m = t.matches.find(x => x.a && x.b && !x.winner && !x.bye && !x.dead); if (!m) break; m.sa = 13; m.sb = 4; m.winner = m.a; played++; V.recompute(t); }
    assert.equal(played, 2 * n - 2, `n=${n}: 2n-2 matches when the winners-bracket champion never loses`); }
});

test('bracket engine: round robin plays every pair once and ranks by wins', () => {
  const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx);
  const V = ctx.window.VT;
  for (const n of [3, 4, 5, 6, 8, 9]) {
    const t = { format: 'rr', bo: 1, finalsBo: 1, teams: Array.from({ length: n }, (_, i) => ({ id: 't' + (i + 1), name: 'T' + (i + 1) })), players: [], matches: [] }; V.generate(t);
    assert.equal(new Set(t.matches.map(m => [m.a, m.b].sort().join())).size, n * (n - 1) / 2);
    assert.equal(V.champion(t), null, 'no champion until every match is played');
    t.matches.forEach(m => { const wa = +m.a.slice(1) < +m.b.slice(1); m.sa = wa ? 13 : 4; m.sb = wa ? 4 : 13; m.winner = wa ? m.a : m.b; });
    assert.equal(V.champion(t), 't1'); assert.equal(V.standings(t)[0].w, n - 1);
  }
});

test('bracket engine: single elimination is unchanged (byes go to top seeds) and seeding works', () => {
  const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx);
  const V = ctx.window.VT, t = { bo: 1, finalsBo: 3, teams: Array.from({ length: 5 }, (_, i) => ({ id: 't' + (i + 1), name: 'T' + (i + 1) })), players: [], matches: [] };
  V.generate(t);
  assert.equal(t.matches.filter(m => m.r === 0 && m.bye).length, 3, '5 teams in an 8 bracket = 3 byes');
  assert.equal(V.boOf(t, t.matches.find(m => m.r === 2)), 3); assert.equal(V.mname(t, t.matches.find(m => m.r === 2)), 'Final');
  const r = { format: 'single', seeding: 'rank', bo: 1, finalsBo: 1, teams: [{ id: 'lo', name: 'Low' }, { id: 'hi', name: 'High' }], players: [{ teamId: 'lo', rank: 'Iron' }, { teamId: 'hi', rank: 'Radiant' }], matches: [] };
  V.generate(r); assert.equal(r.teams[0].id, 'hi', 'seeding by rank puts the strongest team first');
});

test('format fields survive publishing (so the public site draws the right bracket)', async () => {
  await publish([{ id: 't9', name: 'DE', format: 'double', teams: [team('a', 'A')], players: [], matches: [{ id: 'g1', r: 4, i: 0, br: 'G', rd: 1, name: 'Grand Final', a: 'a', b: null, dead: false, reset: false, sa: 'FF', sb: 0 }, { id: 'g2', r: 5, i: 1, br: 'G', rd: 2, name: 'Bracket Reset', reset: true, skip: true, bye: true }] }]);
  const t = (await J('/api/state'))[1].tournaments.find(x => x.id === 't9');
  assert.equal(t.format, 'double'); assert.equal(t.matches[0].br, 'G'); assert.equal(t.matches[0].name, 'Grand Final'); assert.equal(t.matches[0].sa, 'FF'); assert.equal(t.matches[1].reset, true); assert.equal(t.matches[1].skip, true);
  await publish([{ id: 't9', name: 'Bad', format: 'hacked', teams: [], players: [], matches: [] }]);
  assert.equal((await J('/api/state'))[1].tournaments[0].format, 'single', 'unknown formats fall back to single');
});

test('admin lockout: valid keys never count, only failed ones do (and then lock out)', async () => {
  // the admin page polls constantly through the proxy; hundreds of good requests must never 429
  for (let i = 0; i < 120; i++) { const [st] = await J('/api/admin/store', { headers: ADM }); assert.equal(st, 200, 'request ' + i); }
  // wrong keys from the same address: 30 get a 401, then the limiter kicks in
  const bad = { Authorization: 'Bearer nope', 'x-forwarded-for': '198.51.100.77' }; let seen401 = 0, first429 = -1;
  for (let i = 0; i < 40; i++) { const [st] = await J('/api/admin/store', { headers: bad }); if (st === 401) seen401++; if (st === 429 && first429 < 0) first429 = i; }
  assert.equal(seen401, 30); assert.equal(first429, 30, 'the 31st wrong attempt is throttled');
  // a good key from the locked-out address still works (the lockout only gates guessing)
  assert.equal((await J('/api/admin/store', { headers: { ...ADM, 'x-forwarded-for': '198.51.100.77' } }))[0], 200);
});

test('storage diagnostics tell you whether DATA_DIR is on a persistent mount', async () => {
  const [st, b] = await J('/api/admin/storage', { headers: ADM });
  assert.equal(st, 200); assert.equal(typeof b.dataDir, 'string'); assert.ok(['likely', 'no'].includes(b.persistent)); assert.equal(typeof b.uptimeSec, 'number');
  assert.equal((await J('/api/admin/storage', { headers: { 'x-forwarded-for': '1.2.3.4' } }))[0], 401);
});

test('automatic description follows the tournament settings', () => {
  const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx);
  const V = ctx.window.VT, base = { name: 'Summer Cup', bo: 1, finalsBo: 3, maxTeams: 8, maxPlayers: 40, signupsOpen: true, startDate: '2026-12-01T19:00', tz: 'Australia/Perth', teams: [], matches: [] };
  const single = V.autoDescription(base);
  assert.match(single, /Summer Cup is a single elimination Valorant tournament for up to 8 teams \(40 players max\)/); assert.match(single, /best of 1, and the final is best of 3/); assert.match(single, /Starts .*7:00.*pm.*AWST/i); assert.match(single, /Sign up on this page with your Riot ID/);
  const dbl = V.autoDescription({ ...base, format: 'double', requireDiscord: true });
  assert.match(dbl, /double elimination/); assert.match(dbl, /grand final is best of 3/); assert.match(dbl, /lose twice/); assert.match(dbl, /verify with Discord first/); assert.match(dbl, /team role and private team channels/);
  const rr = V.autoDescription({ ...base, format: 'rr', signupsOpen: false, startDate: '' });
  assert.match(rr, /round robin/); assert.match(rr, /All matches are best of 1/); assert.doesNotMatch(rr, /Starts/); assert.match(rr, /Signups are not open yet/);
  assert.match(V.autoDescription(base, { discord: true }), /team role/);
});

test('player page: personal token, check-in window, waitlist and privacy', async () => {
  const now = Date.now(), org = path.join(dir, 'organizer.json');
  await publish([{ id: 'tc', name: 'Checkin Cup', signupsOpen: true, maxPlayers: 2, waitlist: true, checkin: { from: now - 60000, to: now + 3600e3 },
    teams: [{ id: 'ta', name: 'Alpha' }, { id: 'tb', name: 'Bravo' }], players: [], matches: [{ id: 'mc1', r: 0, i: 0, a: 'ta', b: 'tb', time: '2026-12-01T19:00', teamVeto: true }] }]);
  const s1 = await post('/api/signups', { tid: 'tc', riotId: 'First#AAAA', discord: 'd1', party: '' }), s2 = await post('/api/signups', { tid: 'tc', riotId: 'Second#BBBB', discord: 'd2' }), s3 = await post('/api/signups', { tid: 'tc', riotId: 'Third#CCCC', discord: 'd3' });
  assert.equal(s1[0], 200); assert.ok(s1[1].me && s1[1].me.length >= 10, 'signup returns a personal token'); assert.equal(s1[1].waitlist, false);
  assert.equal(s3[0], 200, 'over capacity goes to the waitlist instead of being rejected'); assert.equal(s3[1].waitlist, true); assert.equal(s3[1].position, 1);
  let [st, me] = await J('/api/me?k=' + s1[1].me);
  assert.equal(st, 200); assert.equal(me.status, 'pending'); assert.equal(me.riotId, 'First#AAAA'); assert.equal(me.checkin.open, true); assert.equal(me.checkin.done, 0);
  assert.equal((await J('/api/me?k=' + s3[1].me))[1].status, 'waitlist');
  assert.equal((await J('/api/me?k=not-a-real-token-123'))[0], 404); assert.equal((await J('/api/me'))[0], 404);
  assert.ok(!JSON.stringify(me).includes('d1'), 'the player page never exposes the Discord contact');
  // check in (only with a valid token, only inside the window)
  assert.equal((await post('/api/me/checkin', { k: 'nope-nope-nope-1' }))[0], 404);
  assert.equal((await post('/api/me/checkin', { k: s1[1].me }))[0], 200);
  assert.ok((await J('/api/me?k=' + s1[1].me))[1].checkin.done > 0);
  assert.ok((await J('/api/admin/checkins', { headers: ADM }))[1][s1[1].me] > 0, 'organizer can read check-ins');
  assert.equal((await J('/api/admin/checkins', { headers: { 'x-forwarded-for': '1.2.3.4' } }))[0], 401);
  assert.ok((await J('/api/signups', { headers: ADM }))[1].find(x => x.token === s1[1].me).checkedIn > 0, 'signup list carries the check-in time for the organizer');
  await publish([{ id: 'tc', name: 'Checkin Cup', signupsOpen: true, maxPlayers: 2, checkin: { from: now + 3600e3, to: now + 7200e3 }, teams: [], players: [], matches: [] }]);
  assert.match((await post('/api/me/checkin', { k: s2[1].me }))[1].error, /not opened yet/);
  await publish([{ id: 'tc', name: 'Checkin Cup', signupsOpen: true, maxPlayers: 2, checkin: { from: now - 7200e3, to: now - 3600e3 }, teams: [], players: [], matches: [] }]);
  assert.match((await post('/api/me/checkin', { k: s2[1].me }))[1].error, /closed/);
  // once accepted into the organizer's data, the same token shows the team and matches
  fs.writeFileSync(org, JSON.stringify({ list: [{ id: 'tc', name: 'Checkin Cup', players: [{ id: 'p1', riotId: 'First#AAAA', token: s1[1].me, teamId: 'ta', role: 'Duelist', rank: 'Gold' }, { id: 'p2', riotId: 'Mate#1111', teamId: 'ta', role: 'Flex', rank: 'Silver', discord: 'secret-mate' }] }] }));
  await publish([{ id: 'tc', name: 'Checkin Cup', teams: [{ id: 'ta', name: 'Alpha' }, { id: 'tb', name: 'Bravo' }], players: [{ id: 'p1', riotId: 'First#AAAA', teamId: 'ta', role: 'Duelist', rank: 'Gold' }, { id: 'p2', riotId: 'Mate#1111', teamId: 'ta', role: 'Flex', rank: 'Silver' }], matches: [{ id: 'mc1', r: 0, i: 0, a: 'ta', b: 'tb', time: '2026-12-01T19:00', teamVeto: true }] }]);
  [st, me] = await J('/api/me?k=' + s1[1].me);
  assert.equal(me.status, 'confirmed'); assert.equal(me.team.name, 'Alpha'); assert.deepEqual(me.team.mates.map(m => m.riotId).sort(), ['First#AAAA', 'Mate#1111']);
  assert.equal(me.matches[0].opponent, 'Bravo'); assert.equal(me.matches[0].veto, true); assert.ok(!JSON.stringify(me).includes('secret-mate'));
});

test('waitlist can be switched off', async () => {
  await publish([{ id: 'tw', name: 'No waitlist', signupsOpen: true, maxPlayers: 1, waitlist: false, teams: [], players: [], matches: [] }]);
  assert.equal((await post('/api/signups', { tid: 'tw', riotId: 'One#1111', discord: 'a' }))[0], 200);
  assert.match((await post('/api/signups', { tid: 'tw', riotId: 'Two#2222', discord: 'b' }))[1].error, /full/i);
});

test('uploaded team logos are stored as files and served; bad images are dropped', async () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  await publish([{ id: 'tl', name: 'Logos', teams: [{ id: 'a', name: 'A', logo: 'data:image/png;base64,' + png.toString('base64') }, { id: 'b', name: 'B', logo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }, { id: 'c', name: 'C', logo: 'data:image/png;base64,' + Buffer.alloc(200e3).toString('base64') }, { id: 'd', name: 'D', logo: 'https://example.com/l.png' }], players: [], matches: [] }]);
  const t = (await J('/api/state'))[1].tournaments.find(x => x.id === 'tl');
  assert.match(t.teams[0].logo, /^\/api\/logo\/[a-f0-9]{40}\.png$/, 'uploaded PNG becomes a served file'); assert.equal(t.teams[1].logo, '', 'SVG uploads are refused'); assert.equal(t.teams[2].logo, '', 'oversized images are refused'); assert.equal(t.teams[3].logo, 'https://example.com/l.png');
  const r = await fetch(B + t.teams[0].logo); assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.match(r.headers.get('cache-control'), /immutable/); assert.deepEqual(Buffer.from(await r.arrayBuffer()), png);
  assert.equal((await fetch(B + '/api/logo/../../server.js')).status, 404); assert.equal((await fetch(B + '/api/logo/' + 'a'.repeat(40) + '.png')).status, 404);
});

test('news, rules, prizes and sponsors are sanitised; link previews carry the tournament name', async () => {
  await publish([{ id: 'tn', name: 'Preview <b>Cup</b>', description: 'A "great" event', rules: 'No cheating', prizes: '$100', teams: [], players: [], matches: [],
    news: [{ id: 'n1', at: 5, title: 'Hello', body: 'World' }], sponsors: [{ name: 'Acme', url: 'javascript:alert(1)', logo: 'https://x.test/l.png' }, { name: 'Ok', url: 'https://ok.test', logo: '' }] }]);
  const t = (await J('/api/state'))[1].tournaments[0];
  assert.equal(t.rules, 'No cheating'); assert.equal(t.news[0].title, 'Hello'); assert.equal(t.sponsors[0].url, '', 'unsafe sponsor URLs dropped'); assert.equal(t.sponsors[1].url, 'https://ok.test');
  const html = await (await fetch(B + '/')).text();
  assert.match(html, /<meta property="og:title" content="Preview &lt;b&gt;Cup&lt;\/b&gt; · Valorant OCE Tournament">/); assert.match(html, /og:description" content="A &quot;great&quot; event"/); assert.ok(!html.includes('<b>Cup</b>'), 'tournament names are escaped in the meta tags');
});

test('captain player stats, calendar feed, stream links and version history', async () => {
  await publish([{ id: 't9', name: 'Feat Cup', tz: 'Australia/Sydney', stream: 'https://twitch.tv/oce', championName: 'Zed', archived: true,
    teams: [team('a', 'Alpha'), team('b', 'Bravo')], players: [{ id: 'pa1', riotId: 'Ann#OCE', teamId: 'a' }, { id: 'pb1', riotId: 'Bob#OCE', teamId: 'b' }],
    matches: [{ id: 'mf1', r: 0, i: 0, a: 'a', b: 'b', time: '2030-05-01T19:30', vod: 'https://youtu.be/x' }, { id: 'mf2', r: 0, i: 1, a: 'a', b: 'b', vod: 'javascript:alert(1)' }] }]);
  const t = (await J('/api/state'))[1].tournaments.find(x => x.id === 't9');
  assert.equal(t.stream, 'https://twitch.tv/oce'); assert.equal(t.archived, true); assert.equal(t.championName, 'Zed');
  assert.equal(t.matches[0].vod, 'https://youtu.be/x'); assert.equal(t.matches[1].vod, '', 'only http(s) links are kept');
  // calendar
  const r = await fetch(B + '/calendar.ics?t=t9'), ics = await r.text();
  assert.match(r.headers.get('content-type'), /text\/calendar/); assert.match(ics, /BEGIN:VEVENT/); assert.match(ics, /SUMMARY:Alpha vs Bravo/);
  assert.match(ics, /DTSTART:20300501T093000Z/, '19:30 Sydney (AEST, UTC+10) is 09:30 UTC'); assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1, 'matches without a time are skipped');
  // captain stats
  const steps = [{ act: 'ban', team: 'a' }, { act: 'ban', team: 'b' }, { act: 'decider' }];
  const [, e] = await post('/api/admin/veto/open', { mid: 'mf1', tid: 't9', pool: ['Bind', 'Haven', 'Lotus'], steps }, ADM);
  const st = (k, rows) => post('/api/veto/stats', { mid: 'mf1', k, rows });
  assert.equal((await st(e.tokA, [{ pid: 'pa1', agent: 'Jett', k: 20, d: 10, a: 3, acs: 280 }]))[0], 400, 'must finish the veto first');
  await post('/api/veto', { mid: 'mf1', k: e.tokA, type: 'ban', map: 'Bind' }); await post('/api/veto', { mid: 'mf1', k: e.tokB, type: 'ban', map: 'Haven' });
  await post('/api/veto', { mid: 'mf1', k: e.tokA, type: 'side', side: 'Attack' });
  assert.equal((await st(e.tokB, [{ pid: 'pa1', k: 1 }]))[0], 400, "cannot enter the other team's players");
  assert.equal((await st('nope', [{ pid: 'pa1', k: 1 }]))[0], 403);
  assert.equal((await st(e.tokA, [{ pid: 'pa1', agent: 'Jett', k: 20, d: 10, a: 3, acs: 280 }]))[0], 200);
  const [, v] = await J(`/api/veto/mf1?k=${e.tokA}`); assert.deepEqual(v.roster.map(x => x.id), ['pa1']); assert.equal(v.myStats.pa1.k, 20);
  assert.equal((await J('/api/veto/mf1'))[1].roster.length, 0, 'spectators get no roster');
  const m = (await J('/api/state'))[1].tournaments.find(x => x.id === 't9').matches[0];
  assert.equal(m.stats.pa1.agent, 'Jett'); assert.equal(m.stats.pa1.acs, 280);
  // history
  assert.equal((await J('/api/admin/history', { headers: { 'x-forwarded-for': '1.2.3.4' } }))[0], 401);
  const put = o => J('/api/admin/store', { method: 'PUT', headers: ADM, body: JSON.stringify(o) });
  await put({ list: [{ id: 'x', name: 'Version One' }] });
  const [hs, hl] = await J('/api/admin/history', { headers: ADM }); assert.equal(hs, 200); assert.ok(hl.length >= 1);
  const v1 = hl[hl.length - 1];
  await J('/api/admin/store', { method: 'PUT', headers: ADM, body: JSON.stringify({ list: [{ id: 'y', name: 'Version Two' }] }) });
  assert.equal((await post('/api/admin/history/restore', { id: '../x' }, ADM))[0], 404);
  assert.equal((await post('/api/admin/history/restore', { id: v1.id }, ADM))[0], 200);
  const cur = (await J('/api/admin/store', { headers: ADM }))[1].data; assert.notEqual(cur.list[0].name, 'Version Two', 'rolled back to the snapshot');
  assert.ok((await J('/api/admin/history', { headers: ADM }))[1].length >= 2, 'restoring snapshots the current data first');
});

test('signup keeps an https rank-proof link and drops other schemes', async () => {
  await publish([{ id: 'tp', name: 'Proof', signupsOpen: true, teams: [], players: [], matches: [] }]);
  const [c] = await post('/api/signups', { tid: 'tp', riotId: 'Pru#OCE1', discord: 'pru', rank: 'Gold', role: 'Flex', proof: 'https://i.imgur.com/a.png' });
  assert.equal(c, 200);
  await post('/api/signups', { tid: 'tp', riotId: 'Bad#OCE2', discord: 'bad', rank: 'Gold', role: 'Flex', proof: 'javascript:alert(1)' });
  const [, l] = await J('/api/signups', { headers: ADM });
  assert.equal(l.find(x => x.riotId === 'Pru#OCE1').proof, 'https://i.imgur.com/a.png'); assert.equal(l.find(x => x.riotId === 'Bad#OCE2').proof, '');
});

test('player card ids are validated and travel with signups', async () => {
  await publish([{ id: 'tc', name: 'Cards', signupsOpen: true, teams: [], players: [], matches: [] }]);
  await post('/api/signups', { tid: 'tc', riotId: 'Cardy#OCE1', discord: 'c1', rank: 'Gold', role: 'Flex', card: '1711D20D-4B1C-C64A-14BE-D4AE58A457C6' });
  await post('/api/signups', { tid: 'tc', riotId: 'Evil#OCE2', discord: 'c2', rank: 'Gold', role: 'Flex', card: '../../etc/passwd' });
  const [, l] = await J('/api/signups', { headers: ADM });
  assert.equal(l.find(x => x.riotId === 'Cardy#OCE1').card, '1711d20d-4b1c-c64a-14be-d4ae58a457c6'); assert.equal(l.find(x => x.riotId === 'Evil#OCE2').card, '');
  assert.equal((await fetch(B + '/api/card/not-a-uuid/large.png')).status, 404);
  await publish([{ id: 'tc', name: 'Cards', teams: [], players: [{ id: 'p1', riotId: 'A#B', card: '1711d20d-4b1c-c64a-14be-d4ae58a457c6' }, { id: 'p2', riotId: 'C#D', card: 'bad' }], matches: [] }]);
  const t = (await J('/api/state'))[1].tournaments.find(x => x.id === 'tc'); assert.equal(t.players[0].card, '1711d20d-4b1c-c64a-14be-d4ae58a457c6'); assert.equal(t.players[1].card, '');
});

test('win condition maths and loadouts (guns/armor) are validated', async () => {
  const src = fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(src, ctx); const VT = ctx.window.VT;
  let w = VT.winCond('', '', 0, 0, 3); assert.equal(w.started, false);
  w = VT.winCond(12, 9, 1, 0, 3); assert.equal(w.a.rounds, 1); assert.equal(w.a.point, true); assert.equal(w.b.rounds, 4); assert.equal(w.mapsA, 1); assert.equal(w.mapsB, 2);
  w = VT.winCond(12, 12, 0, 0, 1); assert.equal(w.ot, true); assert.equal(w.a.rounds, 2, 'overtime: win by two'); assert.equal(w.a.point, false);
  w = VT.winCond(13, 12, 0, 0, 1); assert.equal(w.a.rounds, 1); assert.equal(w.a.point, true); assert.equal(w.b.rounds, 3);
  await publish([{ id: 'tw', name: 'Win', teams: [team('a', 'A'), team('b', 'B')], players: [], matches: [{ id: 'w1', r: 0, i: 0, a: 'a', b: 'b', live: true, cur: { map: 'Bind', ra: 5, rb: 3, loadout: { p1: { gun: 'Vandal', armor: 'Heavy shield' }, p2: { gun: 'Death ray', armor: 'Tin foil' } } } }] }]);
  const lo = (await J('/api/state'))[1].tournaments.find(x => x.id === 'tw').matches[0].cur.loadout;
  assert.deepEqual(lo.p1, { gun: 'Vandal', armor: 'Heavy shield' }); assert.deepEqual(lo.p2, { gun: '', armor: '' });
});

test("pick'em: picks validate, lock when a match starts or finishes, and the leaderboard scores them", async () => {
  await publish([{ id: 'tk', name: 'Pick', tz: 'Australia/Sydney', teams: [team('a', 'A'), team('b', 'B'), team('c', 'C'), team('d', 'D')],
    matches: [{ id: 'k1', r: 0, i: 0, a: 'a', b: 'b' }, { id: 'k2', r: 0, i: 1, a: 'c', b: 'd', time: '2001-01-01T10:00' }, { id: 'k3', r: 0, i: 2, a: 'a', b: 'c', live: true }, { id: 'k4', r: 1, i: 0, a: 'b', b: 'd' }] }]);
  const pk = body => post('/api/pickem', { tid: 'tk', ...body });
  assert.equal((await pk({ name: 'x' }))[0], 400, 'name too short');
  const [s, r] = await pk({ name: 'Zed', picks: { k1: 'a', k2: 'c', k3: 'a', k4: 'nobody' } }); assert.equal(s, 200); assert.ok(r.k);
  let [, g] = await J(`/api/pickem?tid=tk&k=${r.k}`);
  assert.deepEqual(g.me.picks, { k1: 'a' }, 'only open matches with valid teams are stored'); assert.deepEqual(g.open.sort(), ['k1', 'k4']);
  const [, r2] = await pk({ k: r.k, name: 'Zed', picks: { k4: 'd' } }); assert.equal(r2.k, r.k, 'same token updates the same entry');
  await post('/api/pickem', { tid: 'tk', name: 'Amy', picks: { k1: 'b' } });
  await publish([{ id: 'tk', name: 'Pick', teams: [team('a', 'A'), team('b', 'B')], matches: [{ id: 'k1', r: 0, i: 0, a: 'a', b: 'b', winner: 'a', sa: 1, sb: 0 }, { id: 'k4', r: 1, i: 0, a: 'b', b: 'd' }] }]);
  [, g] = await J(`/api/pickem?tid=tk&k=${r.k}`);
  assert.equal(g.board[0].name, 'Zed'); assert.equal(g.board[0].points, 1); assert.equal(g.board[0].you, true); assert.equal(g.board[1].name, 'Amy'); assert.equal(g.board[1].points, 0);
  const [, r3] = await pk({ k: r.k, name: 'Zed', picks: { k1: 'b' } }); assert.equal(r3.ok, true);
  assert.equal((await J(`/api/pickem?tid=tk&k=${r.k}`))[1].me.picks.k1, 'a', 'a finished match cannot be re-picked');
  assert.equal(JSON.stringify((await J('/api/pickem?tid=tk'))[1]).includes(r.k), false, 'tokens never leak');
  assert.equal((await J('/api/pickem?tid=zzz'))[0], 404);
});

test('Swiss: pairings never repeat, byes are spread, rounds auto-advance, a champion is crowned', () => {
  const src = fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(src, ctx); const VT = ctx.window.VT;
  for (const n of [3, 4, 5, 7, 8, 11, 16, 23]) for (let run = 0; run < 30; run++) {
    const t = { id: 's', name: 'S', format: 'swiss', bo: 1, finalsBo: 1, seeding: 'order', teams: Array.from({ length: n }, (_, i) => ({ id: 't' + i, name: 'T' + i })), players: [], matches: [] };
    VT.generate(t); const R = VT.swissTotal(t); assert.ok(t.generated !== false);
    for (let guard = 0; guard < 500; guard++) { const m = t.matches.find(x => !x.winner && x.a && x.b); if (!m) break; const w = Math.random() < .5; m.sa = w ? 13 : 7; m.sb = w ? 7 : 13; m.winner = w ? m.a : m.b; VT.recompute(t); }
    const rounds = Math.max(...t.matches.map(m => m.r)) + 1; assert.equal(rounds, R, `n=${n}: ${R} rounds`);
    const seen = new Set(), byes = {};
    for (const m of t.matches) { if (m.bye) { byes[m.a] = (byes[m.a] || 0) + 1; continue; } const k = [m.a, m.b].sort().join('|'); assert.ok(!seen.has(k), `rematch in n=${n}`); seen.add(k); }
    if (n % 2) assert.ok(Object.values(byes).every(c => c <= Math.ceil(R / n) + (R > n ? 1 : 0)), 'byes spread out'); else assert.equal(Object.keys(byes).length, 0);
    for (let r = 0; r < R; r++) { const inR = t.matches.filter(m => m.r === r), teams = new Set(); inR.forEach(m => { [m.a, m.b].filter(Boolean).forEach(x => { assert.ok(!teams.has(x), 'team twice in a round'); teams.add(x); }); }); assert.equal(teams.size, n, 'everyone plays every round'); }
    assert.ok(VT.champion(t), `champion n=${n}`); assert.equal(VT.champion(t), VT.standings(t)[0].team);
  }
  const t2 = { id: 's', name: 'S', format: 'swiss', bo: 1, finalsBo: 1, teams: Array.from({ length: 8 }, (_, i) => ({ id: 't' + i, name: 'T' + i })), players: [], matches: [] }; VT.generate(t2);
  assert.equal(t2.matches.length, 4, 'only round 1 exists at first'); assert.equal(VT.champion(t2), null);
});

test('veto plan uses every map in the pool and always yields enough maps for the series', () => {
  const src = fs.readFileSync(path.join(__dirname, 'public/admin/app.js'), 'utf8'), i = src.indexOf('function vetoPlan'), j = src.indexOf('const curStep');
  const vetoPlan = new Function(src.slice(i, j) + '; return vetoPlan;')();
  for (const bo of [1, 3, 5]) for (let n = 3; n <= 14; n++) {
    const s = vetoPlan(n, bo), picks = s.filter(x => x.act === 'pick').length;
    assert.equal(s.length, n, `BO${bo} n=${n}: every map gets a step`); assert.equal(s[s.length - 1].act, 'decider');
    if (n >= bo) assert.equal(picks + 1, bo, `BO${bo} n=${n}: picks+decider = series length`); else assert.equal(picks, n - 1);
    s.filter(x => x.act === 'pick').forEach(x => assert.notEqual(x.sideTeam, x.team, 'the other team picks the side'));
  }
  assert.deepEqual(vetoPlan(7, 3).map(x => x.act + (x.team || '')), ['bana', 'banb', 'picka', 'pickb', 'bana', 'banb', 'decider']);
  assert.deepEqual(vetoPlan(3, 3).map(x => x.act), ['pick', 'pick', 'decider'], 'tiny pool still gives a BO3 its three maps');
});

test('graphics API: public JSON with absolute asset URLs, map art always available', async () => {
  await publish([{ id: 'gx', name: 'Gfx', bo: 3, finalsBo: 3, tz: 'Australia/Sydney', pool: ['Ascent'], teams: [team('a', 'Alpha'), team('b', 'Bravo')], players: [{ id: 'p1', riotId: 'Ann#OCE', rank: 'Gold', role: 'Duelist', teamId: 'a', card: '1711d20d-4b1c-c64a-14be-d4ae58a457c6' }],
    matches: [{ id: 'gm', r: 0, i: 0, a: 'a', b: 'b', live: true, sa: 1, sb: 0, time: '2030-01-01T19:00', cur: { map: 'Ascent', ra: 12, rb: 9, loadout: { p1: { gun: 'Vandal', armor: 'Light shield' } } } }] }]);
  const g = async p => { const r = await fetch(B + '/api/graphics' + p); return [r.status, await r.json(), r.headers.get('access-control-allow-origin')]; };
  let [s, j, cors] = await g('/match/gm?t=gx'); assert.equal(s, 200); assert.equal(cors, '*');
  assert.equal(j.status, 'live'); assert.equal(j.bestOf, 3); assert.equal(j.startsAt, '2030-01-01T08:00:00.000Z'); assert.equal(j.teamA.roundScore, 12); assert.equal(j.teamA.seriesScore, 1);
  assert.equal(j.winCondition.teamA.mapPoint, true); assert.equal(j.teamA.roster[0].loadout.gun, 'Vandal'); assert.match(j.teamA.roster[0].card.small, /^http.*\/api\/card\/1711d20d.*small\.png$/);
  assert.match(j.currentMap.image.splash, /^http.*\/maps\/[0-9a-f-]+\.jpg$/); assert.equal(j.partyCode, undefined, 'party codes stay private');
  const img = await fetch(j.currentMap.image.splash.replace(/^https?:\/\/[^/]+/, B)); assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/jpeg');
  for (const p of ['', '/tournament', '/live', '/standings', '/bracket', '/schedule', '/player/p1', '/maps']) assert.equal((await g(p + (p ? '?t=gx' : '')))[0], 200, p);
  assert.equal((await g('/match/nope'))[0], 404); assert.equal((await g('/zzz'))[0], 404);
  assert.ok(Object.keys((await J('/api/maps'))[1]).includes('Ascent') && (await J('/api/maps'))[1].Ascent.wide.startsWith('/maps/'), 'bundled map art is served first');
  assert.equal(JSON.stringify(j).includes('discord'), false);
});

test('CSP lets the hosted admin page reach OBS WebSocket on the streaming PC', async () => {
  const r = await fetch(B + '/admin/'); assert.match(r.headers.get('content-security-policy'), /connect-src 'self' ws:;/);
});

test('agent portraits ship with the site and map every agent name', async () => {
  const src = fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(src, ctx); const VT = ctx.window.VT;
  assert.equal(VT.agentImg('KAY/O'), '/agents/kayo.png'); assert.equal(VT.agentImg('Nobody'), ''); assert.match(VT.agentIcon('Jett', 30), /<img[^>]+src="\/agents\/jett\.png"/); assert.equal(VT.agentIcon('<script>'), '');
  for (const a of VT.AGENTS) { const r = await fetch(B + VT.agentImg(a)); assert.equal(r.status, 200, a); assert.equal(r.headers.get('content-type'), 'image/png'); }
});

test('overlay design assets are served (fonts, backgrounds, stylesheet)', async () => {
  for (const [p, type] of [['/overlay-v2.css', /css/], ['/fonts/fonts.css', /css/], ['/fonts/barlow-condensed-800.woff2', /font\/woff2/], ['/art/bg-main.jpg', /jpeg/], ['/art/bg-versus.jpg', /jpeg/], ['/art/bg-brb.jpg', /jpeg/], ['/art/bg-gold.jpg', /jpeg/]]) { const r = await fetch(B + p); assert.equal(r.status, 200, p); assert.match(r.headers.get('content-type'), type, p); }
  const html = await (await fetch(B + '/overlay.html')).text(); assert.match(html, /overlay-v2\.css/); assert.match(html, /fonts\/fonts\.css/);
});

test('overlay settings (theme, brand colours, lower third, economy, sound) are validated on publish', async () => {
  await publish([{ id: 'to', name: 'Ov', theme: 'cyber', brandA: '#112233', brandB: 'red', lowerThird: { title: 'Tom', subtitle: 'Caster' }, sound: true, sponsors: [{ name: 'Acme', url: 'https://a.example', logo: 'https://a.example/l.png' }],
    teams: [team('a', 'A'), team('b', 'B')], matches: [{ id: 'o1', r: 0, i: 0, a: 'a', b: 'b', live: true, cur: { map: 'Bind', ra: 3, rb: 2, econ: { a: 12400, b: 'x' } } }] }, { id: 'tx', name: 'Bad', theme: 'rainbow<script>', brandA: 'javascript:1', teams: [], matches: [] }]);
  const ts = (await J('/api/state'))[1].tournaments, a = ts.find(x => x.id === 'to'), b = ts.find(x => x.id === 'tx');
  assert.equal(a.theme, 'cyber'); assert.equal(a.brandA, '#112233'); assert.equal(a.brandB, ''); assert.deepEqual(a.lowerThird, { title: 'Tom', subtitle: 'Caster' }); assert.equal(a.sound, true);
  assert.equal(a.matches[0].cur.econ.a, 12400); assert.equal(a.matches[0].cur.econ.b, ''); assert.equal(b.theme, 'default'); assert.equal(b.brandA, '');
  const html = await (await fetch(B + '/overlay.html')).text(); for (const k of ['lowerthird(t)', 'sponsorTick', 'function cue', 'data-theme']) assert.ok(html.includes(k) || html.includes(k.replace('data-theme', 'dataset.theme')), k);
});

test('prize payouts are sanitised and published', async () => {
  await publish([{ id: 'tpay', name: 'Pay', teams: [], matches: [], payouts: [{ place: '1st', amount: '$200', winner: 'Alpha', paid: true }, { place: '', amount: 'x' }, { place: '2nd', amount: '$100', winner: '<b>B</b>', paid: 'yes' }] }]);
  const t = (await J('/api/state'))[1].tournaments.find(x => x.id === 'tpay'); assert.equal(t.payouts.length, 2); assert.equal(t.payouts[0].paid, true); assert.equal(t.payouts[1].paid, true);
  for (const p of ['/recap.html', '/card.html', '/promo.html']) assert.equal((await fetch(B + p)).status, 200, p);
});

test('substitute requests and player profile edits', async () => {
  await publish([{ id: 'tsb', name: 'Subs', signupsOpen: true, teams: [team('a', 'A'), team('b', 'B')], players: [{ id: 'sp1', riotId: 'Ann#OCE', teamId: 'a' }], matches: [{ id: 'sm1', r: 0, i: 0, a: 'a', b: 'b' }] }]);
  const [, e] = await post('/api/admin/veto/open', { mid: 'sm1', tid: 'tsb', pool: ['Bind', 'Haven', 'Lotus'], steps: [{ act: 'ban', team: 'a' }, { act: 'ban', team: 'b' }, { act: 'decider' }] }, ADM);
  const sub = (k, body) => post('/api/veto/sub', { mid: 'sm1', k, ...body });
  assert.equal((await sub('nope', { out: 'sp1', riotId: 'Sub#OCE' }))[0], 403);
  assert.equal((await sub(e.tokA, { out: 'zzz', riotId: 'Sub#OCE' }))[0], 400, 'must be on your roster');
  assert.equal((await sub(e.tokA, { out: 'sp1', riotId: 'bad id' }))[0], 400);
  assert.equal((await sub(e.tokA, { out: 'sp1', riotId: 'Sub#OCE', discord: 'sub' }))[0], 200);
  assert.equal((await J('/api/admin/veto-subs', { headers: { 'x-forwarded-for': '1.2.3.4' } }))[0], 401);
  const [, l] = await J('/api/admin/veto-subs', { headers: ADM }); assert.equal(l.length, 1); assert.equal(l[0].outName, 'Ann#OCE'); assert.equal(l[0].teamId, 'a');
  assert.equal((await J('/api/admin/veto-subs/' + l[0].id, { method: 'DELETE', headers: ADM }))[0], 200); assert.equal((await J('/api/admin/veto-subs', { headers: ADM }))[1].length, 0);
  // profile edit through the personal link (pending signup)
  const [, su] = await post('/api/signups', { tid: 'tsb', riotId: 'Prof#OCE1', discord: 'pf', rank: 'Gold', role: 'Flex' });
  const me0 = (await J('/api/me?k=' + su.me))[1]; assert.equal(me0.profile.role, 'Flex');
  assert.equal((await post('/api/me/profile', { k: su.me, role: 'Duelist', agent: 'Jett', proof: 'https://i.imgur.com/x.png' }))[0], 200);
  assert.equal((await post('/api/me/profile', { k: 'bad', role: 'Duelist' }))[0], 404);
  const me1 = (await J('/api/me?k=' + su.me))[1]; assert.deepEqual(me1.profile, { role: 'Duelist', agent: 'Jett', proof: 'https://i.imgur.com/x.png' });
  await post('/api/me/profile', { k: su.me, agent: 'Notanagent', proof: 'javascript:1' }); const me2 = (await J('/api/me?k=' + su.me))[1]; assert.equal(me2.profile.agent, ''); assert.equal(me2.profile.proof, '');
  assert.equal((await J('/api/admin/profiles', { headers: ADM }))[1][su.me].role, 'Duelist');
});

test('Groups + playoffs: groups play out, top two advance, playoffs fill in, a champion is crowned', () => {
  const src = fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(src, ctx); const VT = ctx.window.VT;
  for (const n of [4, 5, 6, 7, 8, 9, 12, 16]) for (let run = 0; run < 20; run++) {
    const t = { id: 'g', name: 'G', format: 'groups', bo: 1, finalsBo: 3, seeding: 'order', teams: Array.from({ length: n }, (_, i) => ({ id: 't' + i, name: 'T' + i })), players: [], matches: [] };
    VT.generate(t); assert.equal(VT.fmtOf(t), 'groups'); const G = VT.groupCount(t), gm = t.matches.filter(m => m.br === 'R'), pm = t.matches.filter(m => m.br === 'P');
    assert.ok(gm.length > 0 && pm.length > 0); assert.ok(pm.filter(m => m.a || m.b).length === 0, 'no playoff teams before the groups finish');
    // every team in exactly one group, no repeated pairing
    const grpOf = {}; gm.forEach(m => { for (const x of [m.a, m.b]) { assert.ok(grpOf[x] === undefined || grpOf[x] === m.grp, 'team in two groups'); grpOf[x] = m.grp; } }); assert.equal(Object.keys(grpOf).length, n);
    const seen = new Set(); gm.forEach(m => { const k = [m.a, m.b].sort().join('|'); assert.ok(!seen.has(k), 'repeat pairing'); seen.add(k); });
    const play = m => { const w = Math.random() < .5; m.sa = w ? 13 : 5; m.sb = w ? 5 : 13; m.winner = w ? m.a : m.b; VT.recompute(t); };
    for (const m of gm) { assert.equal(VT.champion(t), null); play(m); }
    const tabs = VT.tables(t); assert.equal(tabs.length, G); const qual = new Set(tabs.flatMap(x => x.rows.slice(0, 2).map(r => r.team)));
    const r1 = t.matches.filter(m => m.br === 'P' && m.r === Math.min(...pm.map(x => x.r))); const inR1 = new Set(r1.flatMap(m => [m.a, m.b]).filter(Boolean)); assert.deepEqual([...inR1].sort(), [...qual].sort(), 'exactly the top two of each group advance');
    for (let guard = 0; guard < 200; guard++) { const m = t.matches.find(x => x.br === 'P' && !x.winner && x.a && x.b); if (!m) break; play(m); }
    assert.ok(VT.champion(t), `champion n=${n}`); assert.equal(t.matches.filter(m => m.br === 'P' && !m.winner && !m.dead).length, 0);
    assert.ok(VT.sections(t).length >= G + 1); VT.boOf(t, t.matches.find(m => m.br === 'P' && m.name === 'Final'));
  }
  const t3 = { id: 'g', name: 'G', format: 'groups', bo: 1, finalsBo: 1, teams: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], players: [], matches: [] }; VT.generate(t3); assert.equal(VT.fmtOf(t3), 'single', 'too few teams falls back to single elimination');
});

test('launch checklist inputs: storage endpoint reports PUBLIC_URL and rank-key status; site shows the Riot disclaimer', async () => {
  const s = (await J('/api/admin/storage', { headers: ADM }))[1]; assert.equal(typeof s.publicUrl, 'boolean'); assert.equal(typeof s.henrik, 'boolean');
  const html = await (await fetch(B + '/')).text(); assert.match(html, /isn't endorsed by Riot Games/);
});

test('signup: availability is stored, "accept the rules" can be required, QR helper and scenes are served', async () => {
  await publish([{ id: 'tq', name: 'Rules Cup', signupsOpen: true, requireRulesAccept: true, rules: 'Be nice', teams: [], players: [], matches: [] }]);
  const su = body => post('/api/signups', { tid: 'tq', discord: 'qq', rank: 'Gold', role: 'Flex', ...body });
  assert.equal((await su({ riotId: 'NoAccept#OCE1' }))[0], 400, 'must accept the rules when required');
  assert.equal((await su({ riotId: 'Yes#OCE2', accept: '1', avail: 'weeknights after 7pm' }))[0], 200);
  const l = (await J('/api/signups', { headers: ADM }))[1].find(x => x.riotId === 'Yes#OCE2'); assert.equal(l.avail, 'weeknights after 7pm'); assert.ok(l.acceptedAt > 0);
  await publish([{ id: 'tq', name: 'Rules Cup', signupsOpen: true, teams: [], players: [], matches: [] }]);
  assert.equal((await su({ riotId: 'Free#OCE3' }))[0], 200, 'not required unless the organiser turns it on');
  for (const p of ['/vendor/qrcode.js', '/bracket-image.html']) assert.equal((await fetch(B + p)).status, 200, p);
  const src = fs.readFileSync(path.join(__dirname, 'public/vt.js'), 'utf8'), ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, 'public/vendor/qrcode.js'), 'utf8').replace('}(function', '}.call(window, function'), ctx);
  vm.runInContext(src, ctx); const g = ctx.window; assert.equal(typeof g.VT.qrSvg, 'function');
  assert.equal((await J('/api/state'))[1].tournaments.find(x => x.id === 'tq').requireRulesAccept, false);
});
