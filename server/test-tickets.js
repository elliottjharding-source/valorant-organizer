'use strict';
// Discord support tickets over signed HTTP interactions + a mock Discord API.   node --test server/test-tickets.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http'), crypto = require('node:crypto'), { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const MOCK = 4060 + Math.floor(Math.random() * 20), PORT = 4080 + Math.floor(Math.random() * 20), GUILD = '555', ME = '999', STAFF = 'ORG1';
const KEY = 'tk-test-key-1', B = `http://127.0.0.1:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oce-tk-'));
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.8' };
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const pkHex = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
const chans = [], messages = {}, calls = [], crossposts = [], invites = [], rolePuts = []; let nid = 2000, mock, srv;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tx = d => (d.content || '') + ' ' + (d.embeds || []).map(e => (e.title || '') + ' ' + (e.description || '')).join(' ');
before(async () => {
  mock = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const body = b ? JSON.parse(b) : null, u = req.url, m = req.method; calls.push({ m, u, body }); let x;
    const j = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u === `/guilds/${GUILD}/channels` && m === 'POST') { const c = { id: String(nid++), ...body }; chans.push(c); return j(200, c); }
    if ((x = u.match(/^\/channels\/(\d+)$/)) && m === 'GET') { const c = chans.find(q => q.id === x[1]); return c ? j(200, c) : j(404, { message: 'Unknown Channel' }); }
    if ((x = u.match(/^\/channels\/(\d+)$/)) && m === 'DELETE') { const i = chans.findIndex(q => q.id === x[1]); if (i >= 0) chans.splice(i, 1); return j(200, {}); }
    if ((x = u.match(/^\/channels\/(\d+)\/messages(\?.*)?$/)) && m === 'GET') return j(200, (messages[x[1]] || []).slice().reverse());
    if ((x = u.match(/^\/channels\/(\d+)\/messages$/)) && m === 'POST') { const mm = { id: String(nid++), author: { id: ME, username: 'bot' }, timestamp: 'T', content: body.content || '', embeds: body.embeds || [], components: body.components }; (messages[x[1]] = messages[x[1]] || []).push(mm); return j(200, mm); }
    if ((x = u.match(/^\/channels\/(\d+)\/messages\/(\d+)$/)) && m === 'PATCH') { const mm = (messages[x[1]] || []).find(q => q.id === x[2]); if (!mm) return j(404, { message: 'Unknown Message', code: 10008 }); Object.assign(mm, { embeds: body.embeds }); return j(200, mm); }
    if ((x = u.match(/^\/channels\/(\d+)$/)) && m === 'PATCH') { let c = chans.find(q => q.id === x[1]); if (!c) { c = { id: x[1], name: 'x' }; chans.push(c); } Object.assign(c, body); return j(200, c); }
    if (u.match(/^\/channels\/\d+\/messages\/\d+\/crosspost$/) && m === 'POST') { crossposts.push(u); return j(200, {}); }
    if ((x = u.match(/^\/channels\/(\d+)\/invites$/)) && m === 'POST') { const inv = { code: 'inv' + nid++, uses: 0 }; invites.push(inv); return j(200, inv); }
    if (u === `/guilds/${GUILD}/invites` && m === 'GET') return j(200, invites);
    if (u.match(/^\/guilds\/555\/members\/\w+\/roles\/\w+$/) && m === 'PUT') { rolePuts.push(u); return j(204, {}); }
    j(404, { message: 'not mocked: ' + m + ' ' + u });
  }); }).listen(MOCK);
  srv = spawn('node', [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dir, ADMIN_KEY: KEY, DISCORD_API_BASE: `http://127.0.0.1:${MOCK}`, DISCORD_CLIENT_ID: ME, DISCORD_CLIENT_SECRET: 's', DISCORD_BOT_TOKEN: 't', DISCORD_GUILD_ID: GUILD, DISCORD_PUBLIC_KEY: pkHex, DISCORD_STAFF_ROLE_ID: STAFF, DISCORD_ANNOUNCE_CHANNEL_ID: '777', DISCORD_LIVE_DEBOUNCE_MS: '150', PUBLIC_URL: 'https://site.example' } });
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/healthz'); return; } catch { await sleep(100); } }
  throw new Error('server did not start');
});
after(() => { srv && srv.kill(); mock && mock.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const send = async (i, sign = true) => { const raw = JSON.stringify(i), ts = String(Date.now()), sig = sign ? crypto.sign(null, Buffer.from(ts + raw), privateKey).toString('hex') : 'ab'.repeat(32);
  const r = await fetch(B + '/api/discord/interactions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-signature-ed25519': sig, 'x-signature-timestamp': ts }, body: raw }); let j = null; try { j = await r.json(); } catch {} return [r.status, j]; };
const member = (id, name, extra = {}) => ({ user: { id, username: name }, roles: [], permissions: '0', ...extra });
const modal = (id, name, subject, details = '') => ({ type: 5, member: member(id, name), data: { custom_id: 'tk:new', components: [{ type: 1, components: [{ type: 4, custom_id: 'subject', value: subject }] }, { type: 1, components: [{ type: 4, custom_id: 'details', value: details }] }] } });
const btn = (id, name, cid, ch, extra) => ({ type: 3, channel_id: ch, member: member(id, name, extra), data: { custom_id: cid } });

test('unsigned interactions are rejected; /ticket and the panel button open a modal', async () => {
  assert.equal((await send({ type: 2, data: { name: 'ticket' } }, false))[0], 401);
  let [, r] = await send({ type: 2, member: member('u1', 'Ann'), data: { name: 'ticket' } }); assert.equal(r.type, 9); assert.equal(r.data.custom_id, 'tk:new');
  [, r] = await send({ type: 3, channel_id: '777', member: member('u1', 'Ann'), data: { custom_id: 'tk:open' } }); assert.equal(r.type, 9);
});

let t1;
test('submitting the modal creates a private channel with the right permissions and a ticket message', async () => {
  const [, r] = await send(modal('u1', 'Ann Lee', 'Teammate no-show', 'He never joined'));
  assert.equal(r.type, 4); assert.equal(r.data.flags, 64); assert.match(tx(r.data), /<#\d+>/);
  const cat = chans.find(c => c.type === 4); assert.ok(cat, 'tickets category created'); assert.equal(cat.name, '▬▬ 🎫 ᴛɪᴄᴋᴇᴛꜱ ▬▬');
  t1 = chans.find(c => c.type === 0); assert.match(t1.name, /^🎫・ᴛɪᴄᴋᴇᴛ-0001-ᴀɴɴ-ʟᴇᴇ$/); assert.equal(t1.parent_id, cat.id);
  const ow = t1.permission_overwrites; assert.equal(ow.find(o => o.id === GUILD).deny, '1024', '@everyone cannot see it');
  assert.equal(ow.find(o => o.id === 'u1').type, 1); assert.ok(ow.find(o => o.id === STAFF), 'organiser role can see it'); assert.equal(ow.find(o => o.id === ME).type, 1);
  const msg = messages[t1.id][0]; assert.match(msg.content, /<@u1>/); assert.equal(msg.embeds[0].title, 'Ticket #1 — Teammate no-show'); assert.equal(msg.components[0].components.length, 2);
});

test('limit of two open tickets per person', async () => {
  await send(modal('u1', 'Ann Lee', 'Second one'));
  const [, r] = await send(modal('u1', 'Ann Lee', 'Third one')); assert.match(tx(r.data), /already have open tickets/);
  assert.equal(chans.filter(c => c.type === 0).length, 2);
});

test('only organisers can claim; owner or organiser can close; transcript is saved and the channel deleted', async () => {
  let [, r] = await send(btn('u2', 'Rando', 'tk:claim', t1.id)); assert.match(tx(r.data), /Only organisers/);
  [, r] = await send(btn('o1', 'Org', 'tk:claim', t1.id, { roles: [STAFF] })); assert.match(tx(r.data), /claimed/);
  [, r] = await send(btn('u2', 'Rando', 'tk:close', t1.id)); assert.match(tx(r.data), /Only the ticket owner/);
  messages[t1.id].push({ id: '1', author: { id: 'u1', username: 'Ann' }, timestamp: 'T2', content: 'he left the lobby', embeds: [] });
  [, r] = await send(btn('u1', 'Ann Lee', 'tk:close', t1.id)); assert.match(tx(r.data), /Saving the transcript/);
  for (let i = 0; i < 40 && chans.some(c => c.id === t1.id); i++) await sleep(150);
  assert.ok(!chans.some(c => c.id === t1.id), 'channel deleted after closing');
  const res = await fetch(B + '/api/admin/discord/tickets/1', { headers: H }), txt = await res.text();
  assert.equal(res.status, 200); assert.match(txt, /Teammate no-show/); assert.match(txt, /he left the lobby/);
  const list = await (await fetch(B + '/api/admin/discord/tickets', { headers: H })).json(), a = list.list.find(x => x.n === 1);
  assert.equal(a.status, 'closed'); assert.equal(a.claimedName, 'Org'); assert.equal(a.transcript, true);
  assert.equal((await fetch(B + '/api/admin/discord/tickets', { headers: { 'x-forwarded-for': '1.2.3.4' } })).status, 401);
});

test('ticket panel is posted with an Open button and remembered', async () => {
  const r = await fetch(B + '/api/admin/discord/ticket-panel', { method: 'POST', headers: H, body: JSON.stringify({ channelId: '88800' }) }); assert.equal(r.status, 200);
  const m = messages['88800'][0]; assert.equal(m.components[0].components[0].custom_id, 'tk:open');
  assert.equal((await (await fetch(B + '/api/admin/discord/tickets', { headers: H })).json()).panel.channelId, '88800');
});

test('a closed ticket frees the slot: the person can open another', async () => {
  const [, r] = await send(modal('u1', 'Ann Lee', 'Fourth one')); assert.match(tx(r.data), /Your ticket is open/);
});

test('match reminders post once, 15 minutes before; pick\'em leaderboard can be posted', async () => {
  const soon = new Date(Date.now() + 10 * 60e3), pad = n => String(n).padStart(2, '0');
  // wall-clock time in the tournament zone (UTC here to keep the test simple)
  const wall = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  const data = { list: [{ id: 'tr', name: 'Remind Cup', tz: 'UTC', teams: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Bravo' }], players: [], matches: [{ id: 'r1', r: 0, i: 0, a: 'a', b: 'b', time: wall(soon) }, { id: 'r2', r: 0, i: 1, a: 'a', b: 'b', time: wall(new Date(Date.now() + 3 * 3600e3)) }] }] };
  assert.equal((await fetch(B + '/api/admin/store', { method: 'PUT', headers: H, body: JSON.stringify(data) })).status, 200);
  const before = (messages['777'] || []).length;
  await fetch(B + '/api/admin/discord/remind-now', { method: 'POST', headers: H, body: '{}' });
  const after = (messages['777'] || []).slice(before); assert.equal(after.length, 1, 'one reminder for the match that starts soon'); assert.match(after[0].embeds[0].title, /Alpha vs Bravo/); assert.match(after[0].embeds[0].description, /<t:\d+:R>/);
  await fetch(B + '/api/admin/discord/remind-now', { method: 'POST', headers: H, body: '{}' });
  assert.equal((messages['777'] || []).length, before + 1, 'never reminded twice');
  // pick'em leaderboard
  const st = { tournaments: [{ id: 'tp', name: 'Pick Cup', teams: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], matches: [{ id: 'k1', r: 0, i: 0, a: 'a', b: 'b' }] }] };
  const ps = await fetch(B + '/api/state', { method: 'PUT', headers: H, body: JSON.stringify(st) }); assert.equal(ps.status, 200, 'publish ' + JSON.stringify(await ps.json()));
  assert.equal((await fetch(B + '/api/admin/pickem-post', { method: 'POST', headers: H, body: JSON.stringify({ tid: 'tp' }) })).status, 400, 'nothing to post yet');
  await fetch(B + '/api/pickem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tid: 'tp', name: 'Zed', picks: { k1: 'a' } }) });
  assert.equal((await fetch(B + '/api/admin/pickem-post', { method: 'POST', headers: H, body: JSON.stringify({ tid: 'tp' }) })).status, 200);
  const last = messages['777'][messages['777'].length - 1]; assert.match(last.embeds[0].title, /Pick'em leaderboard/); assert.match(last.embeds[0].description, /Zed/);
});

test('Discord: result embeds, live board and slash-command answers', async () => {
  const ADMIN = { ...H }, put = (tournaments) => fetch(B + '/api/state', { method: 'PUT', headers: ADMIN, body: JSON.stringify({ tournaments }) });
  const mk = (extra = {}) => ({ id: 'dx', name: 'Embed Cup', tz: 'UTC', stream: 'https://twitch.tv/x', teams: [{ id: 'a', name: 'Alpha', color: '#4aa8ff' }, { id: 'b', name: 'Bravo', color: '#ff4655' }, { id: 'c', name: 'Cobra' }, { id: 'd', name: 'Delta' }],
    players: [{ id: 'p1', riotId: 'Ann#OCE', teamId: 'a', rank: 'Gold', role: 'Flex' }, { id: 'p2', riotId: 'Bob#OCE', teamId: 'b' }],
    matches: [{ id: 'e1', r: 0, i: 0, a: 'a', b: 'b', sa: 2, sb: 1, winner: 'a', cur: { map: 'Ascent' }, stats: { p1: { agent: 'Jett', k: 22, d: 9, a: 3, acs: 300 }, p2: { agent: 'Sova', k: 10, d: 14, a: 5, acs: 180 } } }, { id: 'e2', r: 0, i: 1, a: 'c', b: 'd', time: '2099-01-01T10:00', ...extra }] });
  const count = () => (messages['777'] || []).length, sleep2 = ms => new Promise(r => setTimeout(r, ms));
  await put([mk()]); await sleep2(400); const baseline = count(); // first publish only records what already finished
  await put([mk({ sa: 0, sb: 0 }), ]); await sleep2(300); assert.equal(count(), baseline, 'existing results are not re-announced');
  await put([{ ...mk(), matches: [...mk().matches.slice(0, 1), { id: 'e2', r: 0, i: 1, a: 'c', b: 'd', sa: 2, sb: 0, winner: 'c', time: '2099-01-01T10:00' }] }]); await sleep2(500);
  const posted = (messages['777'] || []).slice(baseline).filter(x => (x.embeds || []).some(e => /Cobra 2–0 Delta/.test(e.title || ''))); assert.equal(posted.length, 1, 'a new result posts one embed');
  assert.match(posted[0].components[0].components[0].url, /^https:\/\/site\.example\/recap\.html\?t=dx&m=e2$/);
  await put([{ ...mk(), matches: [...mk().matches.slice(0, 1), { id: 'e2', r: 0, i: 1, a: 'c', b: 'd', sa: 2, sb: 0, winner: 'c' }] }]); await sleep2(300);
  assert.equal((messages['777'] || []).filter(x => (x.embeds || []).some(e => /Cobra 2–0 Delta/.test(e.title || ''))).length, 1, 'never announced twice');
  // live board: created when a match goes live, then edited in place
  const live = (ra, rb) => put([{ ...mk(), matches: [mk().matches[0], { id: 'e2', r: 0, i: 1, a: 'c', b: 'd', live: true, sa: 0, sb: 0, cur: { map: 'Bind', ra, rb } }] }]);
  const before = count(); await live(3, 2); await sleep2(500); const boards = (messages['777'] || []).slice(before).filter(x => (x.embeds || []).some(e => /live board/.test(e.title || ''))); assert.equal(boards.length, 1);
  await live(7, 5); await sleep2(500); assert.equal((messages['777'] || []).slice(before).filter(x => (x.embeds || []).some(e => /live board/.test(e.title || ''))).length, 1, 'edited, not re-posted'); assert.match(JSON.stringify(boards[0].embeds), /7 – 5/);
  // slash commands
  const cmd = async name => (await send({ type: 2, member: member('u9', 'Ann'), data: { name } }))[1].data;
  let d = await cmd('schedule'); assert.match(d.embeds[0].title, /upcoming/); d = await cmd('results'); assert.match(d.embeds[0].description, /Alpha 2–1 Bravo/);
  d = await cmd('standings'); assert.match(d.embeds[0].description || d.embeds[0].title, /bracket|Embed Cup/);
  d = await cmd('stats'); assert.equal(d.flags, 64); assert.match(JSON.stringify(d.embeds[0]), /No stats yet|Verify/);
});

test('Discord event ad: flashy embed with banner, countdown and buttons; optional ping', async () => {
  const before = (messages['777'] || []).length;
  await fetch(B + '/api/state', { method: 'PUT', headers: H, body: JSON.stringify({ tournaments: [{ id: 'ad1', name: 'Winter Cup', tz: 'UTC', signupsOpen: true, startDate: '2099-03-01T19:00', stream: 'https://twitch.tv/oce', prizes: '1st $200\n2nd $100', teams: [], players: [], matches: [] }] }) });
  assert.equal((await fetch(B + '/api/admin/discord/event-ad', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-forwarded-for': '1.2.3.4' }, body: '{}' })).status, 401);
  assert.equal((await fetch(B + '/api/admin/discord/event-ad', { method: 'POST', headers: H, body: JSON.stringify({ tid: 'ad1' }) })).status, 200);
  const m = messages['777'][before]; assert.match(m.embeds[0].title, /Winter Cup: signups are OPEN/); assert.equal(m.embeds[0].image.url, 'https://site.example/art/ad-banner.png');
  assert.ok(m.embeds[0].fields.some(f => /<t:\d+:F>/.test(f.value)), 'Discord countdown timestamp'); assert.ok(m.embeds[0].fields.some(f => /\$200/.test(f.value)), 'prizes');
  assert.deepEqual(m.components[0].components.map(c => c.label), ['Sign up', 'Watch live']); assert.ok(!m.content, 'no ping by default');
  await fetch(B + '/api/admin/discord/event-ad', { method: 'POST', headers: H, body: JSON.stringify({ tid: 'ad1', ping: 'everyone' }) }); assert.equal(messages['777'][before + 1].content, '@everyone');
  assert.equal((await fetch(B + '/art/ad-banner.png')).status, 200);
});

test('promotion bot: milestone ads (once, capped, crossposted), signup milestones, weekly digest, giveaways, referrals', async () => {
  const put = ts => fetch(B + '/api/state', { method: 'PUT', headers: H, body: JSON.stringify({ tournaments: ts }) }), now = () => fetch(B + '/api/admin/discord/promo-now', { method: 'POST', headers: H, body: '{}' });
  const cfg = b => fetch(B + '/api/admin/discord/promo-config', { method: 'POST', headers: H, body: JSON.stringify(b) }).then(r => r.json()), pad2 = n => String(n).padStart(2, '0');
  const wall = ms => { const d = new Date(Date.now() + ms); return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`; };
  const T = (startIn, extra = {}) => ({ id: 'pm', name: 'Promo Cup', tz: 'UTC', signupsOpen: true, maxPlayers: 8, startDate: wall(startIn), prizes: '1st $100', teams: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Bravo' }], players: [], matches: [{ id: 'q1', r: 0, i: 0, a: 'a', b: 'b', time: wall(startIn + 3600e3) }], ...extra });
  const post = (p, body) => fetch(B + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async r => [r.status, await r.json().catch(() => null)]);
  const titles = () => (messages['777'] || []).flatMap(m => (m.embeds || []).map(e => e.title || ''));
  assert.equal((await fetch(B + '/api/admin/discord/follow-ready', { method: 'POST', headers: H, body: '{}' })).status, 200, 'announcement channel can be made followable'); assert.equal(chans.find(c => c.id === '777').type, 5);
  await cfg({ maxPerDay: 1, auto: true, crosspost: true });
  await put([T(7 * 24 * 3600e3 - 3600e3)]); const before = titles().length, cp = crossposts.length; await now(); await now();
  assert.equal(titles().slice(before).filter(x => /One week to go/.test(x)).length, 1, 'the 7-day ad is posted once'); assert.equal(crossposts.length, cp + 1, 'and crossposted to followers');
  await put([T(3 * 24 * 3600e3 - 3600e3)]); const mid = titles().length; await now(); assert.equal(titles().length, mid, 'the daily cap stops a second automatic ad');
  assert.equal((await cfg({ maxPerDay: 6 })).maxPerDay, 6); await now(); assert.equal(titles().slice(mid).filter(x => /3 days left/.test(x)).length, 1, 'posted once the cap allows it');
  await put([T(10 * 24 * 3600e3)]); const quiet = titles().length; await now(); assert.equal(titles().length, quiet, 'no ad when no milestone is due');
  // signup milestones
  await put([T(20 * 24 * 3600e3)]); const su = body => post('/api/signups', { tid: 'pm', discord: 'd', rank: 'Gold', role: 'Flex', ...body }); const s0 = titles().length;
  await su({ riotId: 'A1#OCE1' }); assert.equal(titles().length, s0, 'below 25% nothing is posted'); await su({ riotId: 'A2#OCE2' }); await sleep(120);
  assert.ok(titles().slice(s0).some(x => /25% of the slots/.test(x)), '25% milestone'); await su({ riotId: 'A3#OCE3' }); await su({ riotId: 'A4#OCE4' }); await sleep(120); assert.ok(titles().slice(s0).some(x => /50% of the slots/.test(x)), '50% milestone');
  // weekly digest (forced)
  const w0 = titles().length; await fetch(B + '/api/admin/discord/promo-now', { method: 'POST', headers: H, body: JSON.stringify({ weekly: true }) }); assert.ok(titles().slice(w0).some(x => /this week/.test(x)), 'weekly digest');
  // giveaway
  const gr = await (await fetch(B + '/api/admin/discord/giveaway', { method: 'POST', headers: H, body: JSON.stringify({ prize: 'A skin', hours: 0.0003, winners: 1 }) })).json(); assert.ok(gr.id);
  const gmsg = (messages['777'] || []).find(m => (m.components || []).some(r => r.components.some(c => c.custom_id === 'gw:enter:' + gr.id))); assert.ok(gmsg, 'giveaway posted with an Enter button');
  const enter = uid => send({ type: 3, channel_id: '777', member: member(uid, 'U' + uid), data: { custom_id: 'gw:enter:' + gr.id } });
  assert.match(tx((await enter('g1'))[1].data), /You're in/); assert.match(tx((await enter('g1'))[1].data), /already in/); await enter('g2');
  await sleep(1300); await now(); assert.match(JSON.stringify((messages['777'] || []).filter(m => (m.embeds || []).some(e => /Giveaway winners/.test(e.title || '')))), /<@g[12]>/, 'a winner is announced');
  assert.match(tx((await enter('g3'))[1].data), /ended/);
  // referrals
  const inv = tx((await send({ type: 2, member: member('r1', 'Rex'), data: { name: 'invite' } }))[1].data); const code = (inv.match(/discord\.gg\/(\w+)/) || [])[1]; assert.ok(code, 'a personal invite link');
  assert.equal(tx((await send({ type: 2, member: member('r1', 'Rex'), data: { name: 'invite' } }))[1].data).match(/discord\.gg\/(\w+)/)[1], code, 'the same link every time');
  invites.find(i => i.code === code).uses = 6; await now(); assert.match(tx((await send({ type: 2, member: member('r1', 'Rex'), data: { name: 'referrals' } }))[1].data), /\*\*6\*\*/);
  assert.ok(titles().some(x => /New recruiter/.test(x)), 'recruiter celebration'); assert.match(JSON.stringify((await send({ type: 2, member: member('r1', 'Rex'), data: { name: 'recruiters' } }))[1].data), /Rex/);
  const st = await (await fetch(B + '/api/admin/discord/promo', { headers: H })).json(); assert.ok(st.giveaways.length >= 1 && st.recruiters.length >= 1);
});
