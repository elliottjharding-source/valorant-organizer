'use strict';
// Discord integration: "Verify with Discord" (OAuth2 → joins your server + Verified role),
// slash commands over HTTP interactions (/verify /invite /team), invite links, and team roles/channels.
// Configure with env vars (see README): DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_BOT_TOKEN,
// DISCORD_PUBLIC_KEY, DISCORD_GUILD_ID, optional DISCORD_VERIFIED_ROLE_ID, DISCORD_INVITE_CHANNEL_ID, PUBLIC_URL.
const https = require('https'), crypto = require('crypto'), fs = require('fs'), path = require('path');

const E = process.env;
const API = 'https://discord.com/api/v10';
const cfg = () => ({
  clientId: E.DISCORD_CLIENT_ID || '', clientSecret: E.DISCORD_CLIENT_SECRET || '', botToken: E.DISCORD_BOT_TOKEN || '',
  publicKey: E.DISCORD_PUBLIC_KEY || '', guildId: E.DISCORD_GUILD_ID || '', verifiedRole: E.DISCORD_VERIFIED_ROLE_ID || '',
  inviteChannel: E.DISCORD_INVITE_CHANNEL_ID || '', publicUrl: (E.PUBLIC_URL || '').replace(/\/+$/, '')
});
const enabled = () => { const c = cfg(); return !!(c.clientId && c.clientSecret && c.botToken && c.guildId); };
const BOT_PERMS = String(1 + 16 + 1024 + 2048 + 1048576 + 268435456); // invite, manage channels, view, send, connect, manage roles

function request(method, url, { body, headers = {}, form } = {}) {
  return new Promise((resolve, reject) => {
    const data = form ? new URLSearchParams(form).toString() : body !== undefined ? JSON.stringify(body) : null;
    const u = new URL(url);
    const req = https.request({ method, hostname: u.hostname, path: u.pathname + u.search, timeout: 10000,
      headers: { 'User-Agent': 'DiscordBot (tournament-site, 1.0)', ...(data ? { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers } }, res => {
      let b = ''; res.on('data', c => (b += c)); res.on('end', () => { let j = null; try { j = b ? JSON.parse(b) : null; } catch {} resolve({ status: res.statusCode, body: j }); });
    });
    req.on('timeout', () => req.destroy(new Error('Discord timed out'))); req.on('error', reject);
    if (data) req.write(data); req.end();
  });
}
async function bot(method, p, body) {
  for (let i = 0; i < 2; i++) {
    const r = await request(method, API + p, { body, headers: { Authorization: 'Bot ' + cfg().botToken } });
    if (r.status === 429 && i === 0) { await new Promise(s => setTimeout(s, Math.min(5000, ((r.body && r.body.retry_after) || 1) * 1000))); continue; }
    if (r.status >= 400) throw new Error(`Discord ${r.status}: ${(r.body && (r.body.message || JSON.stringify(r.body.errors || {}))) || 'error'}`);
    return r.body;
  }
}

function createDiscord({ dataDir, adminFile, secret }) {
  const FILE = path.join(dataDir, 'discord.json');
  let store = { invite: '', teams: {} };
  try { store = Object.assign(store, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch {}
  const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(store)); fs.renameSync(FILE + '.tmp', FILE); };
  const hmac = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');
  const sign = obj => { const v = Buffer.from(JSON.stringify(obj)).toString('base64url'); return v + '.' + hmac(v); };
  const unsign = tok => { if (!tok || !tok.includes('.')) return null; const [v, s] = tok.split('.'); const want = hmac(v);
    if (s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) return null;
    try { const o = JSON.parse(Buffer.from(v, 'base64url').toString()); return o.exp > Date.now() ? o : null; } catch { return null; } };
  const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
  const base = req => cfg().publicUrl || `${(req.headers['x-forwarded-proto'] || '').split(',')[0] || (/^(localhost|127\.)/.test(req.headers.host || '') ? 'http' : 'https')}://${req.headers.host}`;
  const secure = req => base(req).startsWith('https') ? '; Secure' : '';
  const verifiedUser = req => unsign(cookies(req).dv);
  const organizer = () => { try { return JSON.parse(fs.readFileSync(adminFile, 'utf8')) || { list: [] }; } catch { return { list: [] }; } };

  async function addToGuild(user, accessToken) {
    const c = cfg();
    const r = await request('PUT', `${API}/guilds/${c.guildId}/members/${user.id}`, { body: { access_token: accessToken, ...(c.verifiedRole ? { roles: [c.verifiedRole] } : {}) }, headers: { Authorization: 'Bot ' + c.botToken } });
    if (r.status >= 400) throw new Error('Could not add you to the Discord server (' + r.status + ').');
    if (r.status === 204 && c.verifiedRole) await bot('PUT', `/guilds/${c.guildId}/members/${user.id}/roles/${c.verifiedRole}`).catch(() => {});
  }
  async function makeInvite() {
    const c = cfg(); let ch = c.inviteChannel;
    if (!ch) { const chans = await bot('GET', `/guilds/${c.guildId}/channels`); const t = (chans || []).filter(x => x.type === 0).sort((a, b) => a.position - b.position)[0]; if (!t) throw new Error('No text channel to create an invite for.'); ch = t.id; }
    const inv = await bot('POST', `/channels/${ch}/invites`, { max_age: 0, max_uses: 0, unique: false });
    store.invite = 'https://discord.gg/' + inv.code; save(); return store.invite;
  }
  const COMMANDS = [
    { name: 'verify', description: 'Link your Discord to your tournament signup', type: 1 },
    { name: 'invite', description: 'Get the server invite link to share', type: 1 },
    { name: 'team', description: 'Your team, next match and party code', type: 1 }
  ];
  function findPlayer(discordId) {
    for (const t of organizer().list || []) { const p = (t.players || []).find(x => x.discordId === discordId); if (p) return { t, p }; }
    return null;
  }
  function teamInfo(discordId) {
    const f = findPlayer(discordId); if (!f) return 'You are not in a tournament yet. Use **/verify** and sign up on the website.';
    const { t, p } = f, team = (t.teams || []).find(x => x.id === p.teamId);
    if (!team) return `You're signed up for **${t.name}** as **${p.riotId}** — waiting to be placed on a team.`;
    const mates = (t.players || []).filter(x => x.teamId === team.id).map(x => x.riotId).join(', ');
    const nm = id => ((t.teams || []).find(x => x.id === id) || {}).name || 'TBD';
    const next = (t.matches || []).filter(m => !m.winner && (m.a === team.id || m.b === team.id)).sort((a, b) => a.r - b.r)[0];
    let s = `**${t.name}** · team **${team.name}**\nRoster: ${mates}`;
    if (next) s += `\nNext: **${nm(next.a)}** vs **${nm(next.b)}**${next.time ? ` · ${next.time.replace('T', ' ')}` : ''}${next.code ? `\nParty code: \`${next.code}\`` : ''}${next.live ? '\n🔴 Live now' : ''}`;
    return s;
  }
  function verifyInteraction(req, raw) {
    const sig = req.headers['x-signature-ed25519'], ts = req.headers['x-signature-timestamp'], pk = cfg().publicKey;
    if (!sig || !ts || !/^[0-9a-f]{64}$/i.test(pk)) return false;
    try { const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(pk, 'hex')]), format: 'der', type: 'spki' });
      return crypto.verify(null, Buffer.from(ts + raw), key, Buffer.from(sig, 'hex')); } catch { return false; }
  }
  async function teamsSetup(tid) {
    const c = cfg(), t = (organizer().list || []).find(x => x.id === tid); if (!t) throw new Error('Tournament not found — save it first.');
    const st = store.teams[tid] = store.teams[tid] || { category: '', teams: {} }, out = [];
    if (!st.category) { const cat = await bot('POST', `/guilds/${c.guildId}/channels`, { name: t.name.slice(0, 90), type: 4 }); st.category = cat.id; save(); }
    for (const tm of t.teams || []) {
      let rec = st.teams[tm.id];
      if (!rec) {
        const color = /^#[0-9a-f]{6}$/i.test(tm.color || '') ? parseInt(tm.color.slice(1), 16) : 0x4aa8ff;
        const role = await bot('POST', `/guilds/${c.guildId}/roles`, { name: tm.name.slice(0, 90), color, mentionable: true });
        const ow = [{ id: c.guildId, type: 0, deny: String(1024) }, { id: role.id, type: 0, allow: String(1024 + 2048 + 1048576) }];
        const slug = tm.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'team';
        const text = await bot('POST', `/guilds/${c.guildId}/channels`, { name: slug, type: 0, parent_id: st.category, permission_overwrites: ow });
        const voice = await bot('POST', `/guilds/${c.guildId}/channels`, { name: tm.name.slice(0, 90), type: 2, parent_id: st.category, permission_overwrites: ow });
        rec = st.teams[tm.id] = { role: role.id, text: text.id, voice: voice.id }; save();
      }
      let added = 0, missing = 0;
      for (const p of (t.players || []).filter(x => x.teamId === tm.id)) {
        if (!p.discordId) { missing++; continue; }
        try { await bot('PUT', `/guilds/${c.guildId}/members/${p.discordId}/roles/${rec.role}`); added++; } catch { missing++; }
      }
      out.push({ team: tm.name, added, missing });
    }
    return out;
  }

  // returns true when the request was handled
  async function handle(req, res, p, h) {
    const c = cfg();
    if (p === '/api/discord/status') { const u = verifiedUser(req); return h.json(200, { enabled: enabled(), invite: store.invite || '', user: u ? { id: u.id, name: u.name } : null }), true; }
    if (p === '/api/discord/logout' && req.method === 'POST') { res.setHeader('Set-Cookie', `dv=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure(req)}`); return h.json(200, { ok: true }), true; }
    if (p === '/auth/discord') {
      if (!enabled()) { res.writeHead(302, { Location: '/' }); res.end(); return true; }
      const state = crypto.randomBytes(16).toString('hex');
      const url = `https://discord.com/oauth2/authorize?${new URLSearchParams({ client_id: c.clientId, response_type: 'code', redirect_uri: base(req) + '/auth/discord/callback', scope: 'identify guilds.join', state, prompt: 'none' })}`;
      res.writeHead(302, { Location: url, 'Set-Cookie': `ds=${state}; Path=/; Max-Age=600; HttpOnly; SameSite=Lax${secure(req)}` }); res.end(); return true;
    }
    if (p === '/auth/discord/callback') {
      const u = new URL(req.url, 'http://x'), code = u.searchParams.get('code'), state = u.searchParams.get('state');
      const back = (msg) => { res.writeHead(302, { Location: '/?discord=' + encodeURIComponent(msg) + '#signup' }); res.end(); };
      if (!code || !state || state !== cookies(req).ds) return back('Verification cancelled or expired. Try again.'), true;
      try {
        const tok = await request('POST', API + '/oauth2/token', { form: { client_id: c.clientId, client_secret: c.clientSecret, grant_type: 'authorization_code', code, redirect_uri: base(req) + '/auth/discord/callback' } });
        if (tok.status !== 200 || !tok.body || !tok.body.access_token) throw new Error('Discord login failed.');
        const me = await request('GET', API + '/users/@me', { headers: { Authorization: 'Bearer ' + tok.body.access_token } });
        if (me.status !== 200) throw new Error('Could not read your Discord account.');
        const user = { id: me.body.id, name: me.body.global_name ? `${me.body.global_name} (@${me.body.username})` : '@' + me.body.username };
        await addToGuild(me.body, tok.body.access_token);
        res.setHeader('Set-Cookie', [`dv=${sign({ ...user, exp: Date.now() + 7 * 864e5 })}; Path=/; Max-Age=${7 * 86400}; HttpOnly; SameSite=Lax${secure(req)}`, `ds=; Path=/; Max-Age=0${secure(req)}`]);
        back('ok');
      } catch (e) { back(e.message); }
      return true;
    }
    if (p === '/api/discord/interactions' && req.method === 'POST') {
      const raw = await h.readBody(req, 1e5);
      if (!verifyInteraction(req, raw)) { res.writeHead(401); res.end('invalid request signature'); return true; }
      const i = JSON.parse(raw);
      if (i.type === 1) return h.json(200, { type: 1 }), true;
      const reply = (content, components) => h.json(200, { type: 4, data: { content, flags: 64, ...(components ? { components } : {}) } });
      const uid = (i.member && i.member.user && i.member.user.id) || (i.user && i.user.id);
      const name = i.data && i.data.name, site = base(req);
      if (name === 'verify') return reply('Verify your Discord and sign up here:', [{ type: 1, components: [{ type: 2, style: 5, label: 'Verify with Discord', url: site + '/auth/discord' }, { type: 2, style: 5, label: 'Tournament site', url: site + '/' }] }]), true;
      if (name === 'invite') { let inv = store.invite; if (!inv) { try { inv = await makeInvite(); } catch (e) { return reply('Could not create an invite: ' + e.message), true; } } return reply('Share this invite: ' + inv), true; }
      if (name === 'team') return reply(teamInfo(uid)), true;
      return reply('Unknown command.'), true;
    }
    if (p.startsWith('/api/admin/discord/')) {
      if (!h.admin()) return true;
      const site = base(req);
      if (p === '/api/admin/discord/config') return h.json(200, { enabled: enabled(), invite: store.invite || '',
        set: { DISCORD_CLIENT_ID: !!c.clientId, DISCORD_CLIENT_SECRET: !!c.clientSecret, DISCORD_BOT_TOKEN: !!c.botToken, DISCORD_PUBLIC_KEY: !!c.publicKey, DISCORD_GUILD_ID: !!c.guildId, DISCORD_VERIFIED_ROLE_ID: !!c.verifiedRole, DISCORD_INVITE_CHANNEL_ID: !!c.inviteChannel },
        redirectUrl: site + '/auth/discord/callback', interactionsUrl: site + '/api/discord/interactions',
        botInviteUrl: c.clientId ? `https://discord.com/oauth2/authorize?client_id=${c.clientId}&scope=bot%20applications.commands&permissions=${BOT_PERMS}` + (c.guildId ? `&guild_id=${c.guildId}` : '') : '' }), true;
      if (!enabled()) return h.json(400, { error: 'Discord is not configured on the server yet.' }), true;
      try {
        if (p === '/api/admin/discord/commands' && req.method === 'POST') { await bot('PUT', `/applications/${c.clientId}/guilds/${c.guildId}/commands`, COMMANDS); return h.json(200, { ok: true }), true; }
        if (p === '/api/admin/discord/invite' && req.method === 'POST') return h.json(200, { invite: await makeInvite() }), true;
        if (p === '/api/admin/discord/teams' && req.method === 'POST') { const b = JSON.parse(await h.readBody(req, 1e4)); return h.json(200, { results: await teamsSetup(String(b.tid || '')) }), true; }
      } catch (e) { return h.json(502, { error: e.message }), true; }
      return h.json(404, { error: 'not found' }), true;
    }
    return false;
  }
  return { handle, verifiedUser, enabled, inviteUrl: () => store.invite || '' };
}
module.exports = { createDiscord };
