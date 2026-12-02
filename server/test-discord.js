'use strict';
// Discord builder/rebuild against a stateful mock Discord API.   node --test server/test-discord.js
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http'), { spawn } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const MOCK = 3960 + Math.floor(Math.random() * 20), PORT = 3980 + Math.floor(Math.random() * 20), GUILD = '555', ME = '999';
const KEY = 'discord-test-key-1', B = `http://127.0.0.1:${PORT}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oce-dc-'));
const H = { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json', 'x-forwarded-for': '203.0.113.7' };
const roles = [{ id: GUILD, name: '@everyone' }], chans = [], messages = {}, calls = []; let nid = 1000, appDesc = null, tpl = null;
let mock, srv, failApp = false;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const post = async (p, body) => { const r = await fetch(B + p, { method: 'POST', headers: H, body: JSON.stringify(body || {}) }); return [r.status, await r.json()]; };

before(async () => {
  mock = http.createServer((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
    const body = b ? JSON.parse(b) : null, u = req.url, m = req.method; calls.push({ m, u, body });
    const j = (c, o) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    let x;
    if (u === `/guilds/${GUILD}/roles` && m === 'GET') return j(200, roles);
    if (u === `/guilds/${GUILD}/roles` && m === 'POST') { const r = { id: String(nid++), ...body }; roles.push(r); return j(200, r); }
    if ((x = u.match(/^\/guilds\/555\/roles\/(\d+)$/)) && m === 'PATCH') { Object.assign(roles.find(r => r.id === x[1]), body); return j(200, {}); }
    if (u === `/guilds/${GUILD}/channels` && m === 'GET') return j(200, chans);
    if (u === `/guilds/${GUILD}/channels` && m === 'POST') { const c = { id: String(nid++), position: 0, ...body }; chans.push(c); return j(200, c); }
    if (u === `/guilds/${GUILD}/channels` && m === 'PATCH') { body.forEach(o => Object.assign(chans.find(c => c.id === o.id), o)); return j(204, {}); }
    if ((x = u.match(/^\/channels\/(\d+)$/)) && m === 'PATCH') { Object.assign(chans.find(c => c.id === x[1]), body); return j(200, {}); }
    if ((x = u.match(/^\/channels\/(\d+)\/messages(\?.*)?$/)) && m === 'GET') return j(200, messages[x[1]] || []);
    if ((x = u.match(/^\/channels\/(\d+)\/messages$/)) && m === 'POST') { (messages[x[1]] = messages[x[1]] || []).push({ id: String(nid++), author: { id: ME }, content: body.content, embeds: body.embeds }); return j(200, {}); }
    if (u.match(/^\/channels\/\d+\/pins\/\d+$/) && m === 'PUT') return j(204, {});
    if ((x = u.match(/^\/channels\/(\d+)$/)) && m === 'DELETE') { const i = chans.findIndex(c => c.id === x[1]); if (i >= 0) chans.splice(i, 1); return j(200, {}); }
    if (u === '/applications/@me' && m === 'PATCH') { if (failApp) return j(403, { message: 'Missing Access' }); appDesc = body.description; return j(200, {}); }
    if (u === `/guilds/${GUILD}/templates` && m === 'POST') { tpl = { code: 'TPL1' }; return j(200, tpl); }
    j(404, { message: 'not mocked: ' + m + ' ' + u });
  }); }).listen(MOCK);
  srv = spawn('node', [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: dir, ADMIN_KEY: KEY, DISCORD_API_BASE: `http://127.0.0.1:${MOCK}`, DISCORD_CLIENT_ID: ME, DISCORD_CLIENT_SECRET: 's', DISCORD_BOT_TOKEN: 'T', DISCORD_GUILD_ID: GUILD }, stdio: 'ignore' });
  for (let i = 0; i < 40; i++) { try { await fetch(B + '/healthz'); return; } catch { await sleep(100); } }
  throw new Error('server did not start');
});
after(() => { srv && srv.kill(); mock && mock.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const byName = n => chans.find(c => c.name === n), rolesByName = n => roles.find(r => r.name === n);

test('build creates the layout, posts rules once and sets the bot About Me', async () => {
  const [st, r] = await post('/api/admin/discord/build', { gate: true });
  assert.equal(st, 200); assert.ok(r.made.length >= 17); assert.equal(r.patched.length, 0);
  assert.deepEqual(r.posted.sort(), ['How to join', 'Welcome']); assert.deepEqual([...r.guides].sort(), ['announcements', 'disputes', 'find-a-team', 'general', 'match-links', 'results', 'staff-chat', 'support'], 'a what-to-do card in every text channel');
  const sup = byName('🆘・ꜱᴜᴘᴘᴏʀᴛ'), gm = messages[sup.id].find(m => (m.embeds || []).some(e => e.footer && e.footer.text === 'Channel guide')); assert.match(gm.embeds[0].description, /What to do/);
  assert.equal(r.botDescription, 'updated'); assert.match(appDesc, /\/verify/); assert.match(appDesc, /\/team/); assert.ok(appDesc.length <= 400);
  // STAFF category: the bot must be a MEMBER overwrite (type 1) — not a role overwrite
  const staff = byName('▬▬ 🔒 ꜱᴛᴀꜰꜰ ▬▬'), me = staff.permission_overwrites.find(o => o.id === ME);
  assert.equal(me.type, 1, 'bot overwrite on the staff category is a member overwrite'); assert.equal(staff.permission_overwrites.find(o => o.id === GUILD).type, 0);
  assert.ok(!staff.permission_overwrites.some(o => o.type === 0 && o.id === ME), 'no role overwrite for the bot id');
});

test('plain build again is idempotent: no PATCH, no duplicate messages', async () => {
  const before = calls.length, nmsg = Object.values(messages).flat().length;
  const [, r] = await post('/api/admin/discord/build', { gate: true });
  assert.equal(r.made.length, 0); assert.equal(r.patched.length, 0); assert.equal(r.posted.length, 0); assert.equal(r.guides.length, 0, 'guide cards are never posted twice');
  assert.ok(!calls.slice(before).some(c => c.m === 'PATCH' && c.u !== '/applications/@me'), 'build never patches existing things');
  assert.equal(Object.values(messages).flat().length, nmsg);
});

test('rebuild repairs drift (names, colours, topics, parents, permissions, order), reposts missing rules, never deletes', async () => {
  // someone tampers with the server
  Object.assign(rolesByName('Verified'), { name: 'Verified', color: 0x000000 });
  const gen = byName('💬・ɢᴇɴᴇʀᴀʟ'); gen.topic = 'changed by a person'; const lobby = byName('🎮 ʟᴏʙʙʏ'); lobby.parent_id = byName('▬▬ 🔒 ꜱᴛᴀꜰꜰ ▬▬').id; lobby.position = 9;
  byName('📢・ᴀɴɴᴏᴜɴᴄᴇᴍᴇɴᴛꜱ').permission_overwrites = []; byName('▬▬ 🔒 ꜱᴛᴀꜰꜰ ▬▬').permission_overwrites = [{ id: ME, type: 0, allow: '1024' }]; // the old buggy role-type overwrite
  byName('▬▬ 📌 ɪɴꜰᴏ ▬▬').position = 4; byName('▬▬ 🔒 ꜱᴛᴀꜰꜰ ▬▬').position = 0;
  const rulesCh = byName('📜・ᴡᴇʟᴄᴏᴍᴇ-ʀᴜʟᴇꜱ'); messages[rulesCh.id] = []; // rules post deleted
  const start = calls.length; appDesc = null;
  const [st, r] = await post('/api/admin/discord/build', { gate: true, rebuild: true });
  assert.equal(st, 200); const rc = calls.slice(start);
  assert.equal(rc.filter(c => c.m === 'DELETE').length, 0, 'rebuild never deletes anything'); assert.equal(rc.filter(c => c.m === 'POST' && /\/guilds\/555\/(roles|channels)$/.test(c.u)).length, 0, 'and creates nothing that exists');
  assert.ok(r.patched.length >= 17); assert.equal(r.reordered, true);
  assert.equal(rolesByName('Verified').color, 0x3ddc97, 'colour restored');
  assert.equal(byName('💬・ɢᴇɴᴇʀᴀʟ').topic, '💬 General chat: banter, clips and GG.', 'topic restored');
  assert.equal(byName('🎮 ʟᴏʙʙʏ').parent_id, byName('▬▬ 🔊 ᴠᴏɪᴄᴇ ▬▬').id, 'channel moved back under its category');
  const ann = byName('📢・ᴀɴɴᴏᴜɴᴄᴇᴍᴇɴᴛꜱ'); assert.ok(ann.permission_overwrites.some(o => o.id === GUILD && o.deny === '2048'), 'read-only overwrite restored');
  const staff = byName('▬▬ 🔒 ꜱᴛᴀꜰꜰ ▬▬'); assert.equal(staff.permission_overwrites.find(o => o.id === ME).type, 1, 'old role-type bot overwrite replaced by a member overwrite');
  assert.deepEqual(['▬▬ 📌 ɪɴꜰᴏ ▬▬', '▬▬ 🏆 ᴛᴏᴜʀɴᴀᴍᴇɴᴛ ▬▬', '▬▬ 💬 ᴄᴏᴍᴍᴜɴɪᴛʏ ▬▬', '▬▬ 🔊 ᴠᴏɪᴄᴇ ▬▬', '▬▬ 🔒 ꜱᴛᴀꜰꜰ ▬▬'].map(n => byName(n).position), [0, 1, 2, 3, 4], 'categories reordered');
  assert.deepEqual(['📜・ᴡᴇʟᴄᴏᴍᴇ-ʀᴜʟᴇꜱ', '📢・ᴀɴɴᴏᴜɴᴄᴇᴍᴇɴᴛꜱ', '🚀・ʜᴏᴡ-ᴛᴏ-ᴊᴏɪɴ'].map(n => byName(n).position), [0, 1, 2]);
  assert.deepEqual(r.posted, ['Welcome'], 'only the missing rules post is reposted'); assert.equal(messages[rulesCh.id].length, 1);
  assert.equal(r.botDescription, 'updated'); assert.ok(appDesc);
  // and a second rebuild changes nothing visible / posts nothing
  const [, r2] = await post('/api/admin/discord/build', { gate: true, rebuild: true }); assert.deepEqual(r2.posted, []); assert.equal(messages[rulesCh.id].length, 1);
});

test('rebuild without the gate un-gates the community channels', async () => {
  await post('/api/admin/discord/build', { gate: false, rebuild: true });
  assert.deepEqual(byName('▬▬ 💬 ᴄᴏᴍᴍᴜɴɪᴛʏ ▬▬').permission_overwrites, [], 'no gate = open to everyone');
});

test('a failing bot-description call is reported but does not fail the build', async () => {
  failApp = true;
  const [st, r] = await post('/api/admin/discord/build', { gate: false, rebuild: true });
  failApp = false;
  assert.equal(st, 200); assert.match(r.botDescription, /^failed: Discord 403/); assert.ok(r.patched.length >= 17, 'everything else still rebuilt');
});

test('duplicate channels (e.g. copies left by an old naming scheme) are found and removed safely; names in any style match on rebuild', async () => {
  const voice = byName('▬▬ 🔊 ᴠᴏɪᴄᴇ ▬▬'), before = chans.length;
  chans.push({ id: '9001', name: '🎮 Lobby', type: 2, parent_id: voice.id }, { id: '9002', name: '━━ 📌 INFO ━━', type: 4 }, { id: '9003', name: 'my-own-channel', type: 0 });
  let [st, r] = await post('/api/admin/discord/dedupe', { apply: false }); assert.equal(st, 200);
  const flat = r.groups.flatMap(g => g.extras.map(x => x.id)).sort(); assert.deepEqual(flat, ['9001', '9002'], 'only copies of the bot\'s own channels are listed, never custom ones'); assert.equal(chans.length, before + 3, 'a dry run deletes nothing');
  [st, r] = await post('/api/admin/discord/dedupe', { apply: true }); assert.deepEqual(r.deleted.map(x => x.id).sort(), ['9001', '9002']);
  assert.ok(!chans.some(c => c.id === '9001' || c.id === '9002')); assert.ok(chans.some(c => c.id === '9003'), 'the custom channel is untouched'); assert.ok(byName('🎮 ʟᴏʙʙʏ') && byName('▬▬ 📌 ɪɴꜰᴏ ▬▬'), 'the real ones are kept');
  // a rebuild now recognises an old-style name instead of creating a copy
  const n0 = chans.length; byName('🎮 ʟᴏʙʙʏ').name = '🎮 Lobby'; const [, b] = await post('/api/admin/discord/build', { gate: true }); assert.equal(chans.length, n0, 'no new channels were created'); assert.equal(b.made.length, 0);
});

test('boosters-only channel appears once the Server Booster role exists, and is hidden from everyone else', async () => {
  assert.ok(!byName('💎・ʙᴏᴏꜱᴛᴇʀꜱ'), 'not created without the managed booster role');
  roles.push({ id: '4242', name: 'Server Booster', tags: { premium_subscriber: null } });
  const [, r] = await post('/api/admin/discord/build', { gate: true }); const ch = byName('💎・ʙᴏᴏꜱᴛᴇʀꜱ'); assert.ok(ch, 'created'); assert.ok(r.made.includes('#💎・ʙᴏᴏꜱᴛᴇʀꜱ'));
  assert.equal(ch.permission_overwrites.find(o => o.id === GUILD).deny, '1024'); assert.ok(ch.permission_overwrites.some(o => o.id === '4242' && o.type === 0), 'boosters can see it');
  assert.ok(r.guides.includes('boosters'), 'and it has its guide card');
});
