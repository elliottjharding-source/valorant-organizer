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
const chans = [], messages = {}, calls = []; let nid = 2000, mock, srv;
const sleep = ms => new Promise(r => setTimeout(r, ms));
before(async () => {
  mock = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const body = b ? JSON.parse(b) : null, u = req.url, m = req.method; calls.push({ m, u, body }); let x;
    const j = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u === `/guilds/${GUILD}/channels` && m === 'POST') { const c = { id: String(nid++), ...body }; chans.push(c); return j(200, c); }
    if ((x = u.match(/^\/channels\/(\d+)$/)) && m === 'GET') { const c = chans.find(q => q.id === x[1]); return c ? j(200, c) : j(404, { message: 'Unknown Channel' }); }
    if ((x = u.match(/^\/channels\/(\d+)$/)) && m === 'DELETE') { const i = chans.findIndex(q => q.id === x[1]); if (i >= 0) chans.splice(i, 1); return j(200, {}); }
    if ((x = u.match(/^\/channels\/(\d+)\/messages(\?.*)?$/)) && m === 'GET') return j(200, (messages[x[1]] || []).slice().reverse());
    if ((x = u.match(/^\/channels\/(\d+)\/messages$/)) && m === 'POST') { const mm = { id: String(nid++), author: { id: ME, username: 'bot' }, timestamp: 'T', content: body.content || '', embeds: body.embeds || [], components: body.components }; (messages[x[1]] = messages[x[1]] || []).push(mm); return j(200, mm); }
    j(404, { message: 'not mocked: ' + m + ' ' + u });
  }); }).listen(MOCK);
  srv = spawn('node', [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dir, ADMIN_KEY: KEY, DISCORD_API_BASE: `http://127.0.0.1:${MOCK}`, DISCORD_CLIENT_ID: ME, DISCORD_CLIENT_SECRET: 's', DISCORD_BOT_TOKEN: 't', DISCORD_GUILD_ID: GUILD, DISCORD_PUBLIC_KEY: pkHex, DISCORD_STAFF_ROLE_ID: STAFF, DISCORD_ANNOUNCE_CHANNEL_ID: '777' } });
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
  assert.equal(r.type, 4); assert.equal(r.data.flags, 64); assert.match(r.data.content, /<#\d+>/);
  const cat = chans.find(c => c.type === 4); assert.ok(cat, 'tickets category created'); assert.equal(cat.name, '▬▬ 🎫 ᴛɪᴄᴋᴇᴛꜱ ▬▬');
  t1 = chans.find(c => c.type === 0); assert.match(t1.name, /^🎫・ᴛɪᴄᴋᴇᴛ-0001-ᴀɴɴ-ʟᴇᴇ$/); assert.equal(t1.parent_id, cat.id);
  const ow = t1.permission_overwrites; assert.equal(ow.find(o => o.id === GUILD).deny, '1024', '@everyone cannot see it');
  assert.equal(ow.find(o => o.id === 'u1').type, 1); assert.ok(ow.find(o => o.id === STAFF), 'organiser role can see it'); assert.equal(ow.find(o => o.id === ME).type, 1);
  const msg = messages[t1.id][0]; assert.match(msg.content, /<@u1>/); assert.equal(msg.embeds[0].title, 'Ticket #1 — Teammate no-show'); assert.equal(msg.components[0].components.length, 2);
});

test('limit of two open tickets per person', async () => {
  await send(modal('u1', 'Ann Lee', 'Second one'));
  const [, r] = await send(modal('u1', 'Ann Lee', 'Third one')); assert.match(r.data.content, /already have open tickets/);
  assert.equal(chans.filter(c => c.type === 0).length, 2);
});

test('only organisers can claim; owner or organiser can close; transcript is saved and the channel deleted', async () => {
  let [, r] = await send(btn('u2', 'Rando', 'tk:claim', t1.id)); assert.match(r.data.content, /Only organisers/);
  [, r] = await send(btn('o1', 'Org', 'tk:claim', t1.id, { roles: [STAFF] })); assert.match(r.data.content, /claimed/);
  [, r] = await send(btn('u2', 'Rando', 'tk:close', t1.id)); assert.match(r.data.content, /Only the ticket owner/);
  messages[t1.id].push({ id: '1', author: { id: 'u1', username: 'Ann' }, timestamp: 'T2', content: 'he left the lobby', embeds: [] });
  [, r] = await send(btn('u1', 'Ann Lee', 'tk:close', t1.id)); assert.match(r.data.content, /Saving the transcript/);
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
  const [, r] = await send(modal('u1', 'Ann Lee', 'Fourth one')); assert.match(r.data.content, /Your ticket is open/);
});

test('match reminders post once, 15 minutes before; pick\'em leaderboard can be posted', async () => {
  const soon = new Date(Date.now() + 10 * 60e3), pad = n => String(n).padStart(2, '0');
  // wall-clock time in the tournament zone (UTC here to keep the test simple)
  const wall = d => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  const data = { list: [{ id: 'tr', name: 'Remind Cup', tz: 'UTC', teams: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Bravo' }], players: [], matches: [{ id: 'r1', r: 0, i: 0, a: 'a', b: 'b', time: wall(soon) }, { id: 'r2', r: 0, i: 1, a: 'a', b: 'b', time: wall(new Date(Date.now() + 3 * 3600e3)) }] }] };
  assert.equal((await fetch(B + '/api/admin/store', { method: 'PUT', headers: H, body: JSON.stringify(data) })).status, 200);
  const before = (messages['777'] || []).length;
  await fetch(B + '/api/admin/discord/remind-now', { method: 'POST', headers: H, body: '{}' });
  const after = (messages['777'] || []).slice(before); assert.equal(after.length, 1, 'one reminder for the match that starts soon'); assert.match(after[0].content, /Alpha vs Bravo/); assert.match(after[0].content, /<t:\d+:R>/);
  await fetch(B + '/api/admin/discord/remind-now', { method: 'POST', headers: H, body: '{}' });
  assert.equal((messages['777'] || []).length, before + 1, 'never reminded twice');
  // pick'em leaderboard
  const st = { tournaments: [{ id: 'tp', name: 'Pick Cup', teams: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], matches: [{ id: 'k1', r: 0, i: 0, a: 'a', b: 'b' }] }] };
  const ps = await fetch(B + '/api/state', { method: 'PUT', headers: H, body: JSON.stringify(st) }); assert.equal(ps.status, 200, 'publish ' + JSON.stringify(await ps.json()));
  assert.equal((await fetch(B + '/api/admin/pickem-post', { method: 'POST', headers: H, body: JSON.stringify({ tid: 'tp' }) })).status, 400, 'nothing to post yet');
  await fetch(B + '/api/pickem', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ tid: 'tp', name: 'Zed', picks: { k1: 'a' } }) });
  assert.equal((await fetch(B + '/api/admin/pickem-post', { method: 'POST', headers: H, body: JSON.stringify({ tid: 'tp' }) })).status, 200);
  const last = messages['777'][messages['777'].length - 1]; assert.match(last.content, /Pick'em leaderboard/); assert.match(last.content, /Zed/);
});
