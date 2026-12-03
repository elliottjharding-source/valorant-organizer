'use strict';
// Discord integration: "Verify with Discord" (OAuth2 → joins your server + Verified role),
// slash commands over HTTP interactions (/verify /invite /team), invite links, and team roles/channels.
// Configure with env vars (see README): DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_BOT_TOKEN,
// DISCORD_PUBLIC_KEY, DISCORD_GUILD_ID, optional DISCORD_VERIFIED_ROLE_ID, DISCORD_INVITE_CHANNEL_ID, PUBLIC_URL.
const { createPromo } = require('./promo.js');
const https = require('https'), http = require('http'), crypto = require('crypto'), fs = require('fs'), path = require('path');

// fancy small-caps names for channels/categories (letters only; digits, emoji and hyphens stay as they are)
const SC = str => String(str).replace(/[a-z]/g, c => 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ'['abcdefghijklmnopqrstuvwxyz'.indexOf(c)]);
// name matching that survives renames (plain, emoji and small-caps styles all reduce to the same text), so a rebuild finds old channels instead of creating copies
const SCL = 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ', ABC = 'abcdefghijklmnopqrstuvwxyz';
const norm = s => [...String(s || '')].map(c => { const i = SCL.indexOf(c); return i >= 0 ? ABC[i] : c; }).join('').toLowerCase().replace(/[^a-z0-9]/g, '');
const CAT_ALIAS = { info: ['info'], tournament: ['tournament'], community: ['community'], voice: ['voice'], staff: ['staff'] };
const CH_ALIAS = { boosters: ['boosters'], rules: ['welcomerules', 'welcomeandrules'], announcements: ['announcements'], 'how-to-join': ['howtojoin'], 'match-links': ['matchlinks'], results: ['results'], general: ['general'], 'find-a-team': ['findateam'], support: ['support'], lobby: ['lobby'], watch: ['watchparty'], 'staff-chat': ['staffchat', 'staff'], disputes: ['disputes'] };
const CH_TYPE = { lobby: 2, watch: 2 };
// every bot message is a styled embed ("box"): box(text, { title, color, fields, footer })
const BRAND = 0xff4655;
const box = (desc, o = {}) => { const e = { description: String(desc == null ? '' : desc).slice(0, 4000), color: o.color == null ? BRAND : o.color }; if (o.title) e.title = String(o.title).slice(0, 250); if (o.fields) e.fields = o.fields; if (o.footer) e.footer = { text: String(o.footer).slice(0, 200) }; if (o.thumbnail) e.thumbnail = { url: o.thumbnail }; if (o.url) e.url = o.url; return e; };
// a "what to do here" card pinned in every channel
const GUIDE_FOOT = 'Channel guide';
const GUIDES = {
  announcements: { title: '📢 Announcements: what to do', text: 'Official news lands here **automatically**: brackets, match times, results and reminders.\n\n**What to do**\n▫️ Turn on notifications for this channel so you never miss a match.\n▫️ Type `/schedule` anywhere to see upcoming matches.\n▫️ This channel is read-only. Chat in the community channels.' },
  'match-links': { title: '🔗 Match links: what to do', text: 'The **live board** below updates by itself, and veto links and party codes are posted here.\n\n**What to do**\n▫️ **Captains:** open the private veto link the bot DMs you, ban/pick maps, then share the party code.\n▫️ **Players:** type `/team` to see your next match and party code.\n▫️ **Viewers:** use the Watch links to tune in.', buttons: s => [['Open the site', s + '/']] },
  results: { title: '🏁 Results: what to do', text: 'Every finished match is posted here **automatically** with the score, MVP and a recap image.\n\n**What to do**\n▫️ Type `/results` or `/standings` for the latest.\n▫️ Think a score is wrong? Open a ticket in the support channel with the match name.\n▫️ Captains: both of you report the score on your veto page. When they match, it posts here.' },
  general: { title: '💬 General: what to do', text: 'Hang out, talk Valorant and share clips.\n\n**What to do**\n▫️ Be respectful, no harassment or cheating talk.\n▫️ Not verified yet? Type `/verify`.\n▫️ Need teammates? Head to the find-a-team channel.' },
  'find-a-team': { title: '🤝 Find a team: what to do', text: 'Solo, duo, trio or a full stack: everyone can play. The organisers place players on teams.\n\n**What to do**\n▫️ Post your **Riot ID, rank, role** and when you can play.\n▫️ **Sign up on the site**, because posting here alone does not register you.\n▫️ Playing with friends? Use the same *party name* when you sign up.', buttons: s => [['Sign up', s + '/#signup']] },
  support: { title: '🆘 Support: what to do', text: 'Questions for the organisers.\n\n**What to do**\n▫️ Click **Open a ticket** below (or type `/ticket`) for anything private: no-shows, rank disputes, scheduling, reports.\n▫️ Include your Riot ID and the match name.\n▫️ General questions? Ask here and anyone can help.', ticket: true },
  'staff-chat': { title: '🔒 Staff chat: what to do', text: 'Organisers only.\n\n**What to do**\n▫️ Coordinate matches, casters and the stream.\n▫️ Claim tickets from the tickets category, and close them when solved (the transcript is saved).\n▫️ The admin panel is where results, vetoes and the overlay are controlled.' },
  boosters: { title: '💎 Boosters: what to do', text: 'Thank you for boosting the server! Only boosters (and organisers) can see this channel.\n\n**Your perks**\n▫️ A shiny booster role and name colour in the member list.\n▫️ Ask the organisers about early access to signups, a shout-out on stream, or suggesting the next map pool or format.\n▫️ Tell us what you want to see: this is the place for ideas.' },
  disputes: { title: '⚖️ Disputes: what to do', text: 'Score disputes and escalations.\n\n**What to do**\n▫️ When captains report different scores, check both in the admin panel (Autopilot tab) and ask for screenshots.\n▫️ Decide, enter the final result, then clear the reports.\n▫️ Tell both captains the outcome.' },
};
const CAT = (emoji, label) => `▬▬ ${emoji} ${SC(label)} ▬▬`;
const E = process.env;
const API = process.env.DISCORD_API_BASE || 'https://discord.com/api/v10';
const cfg = () => ({
  clientId: E.DISCORD_CLIENT_ID || '', clientSecret: E.DISCORD_CLIENT_SECRET || '', botToken: E.DISCORD_BOT_TOKEN || '',
  publicKey: E.DISCORD_PUBLIC_KEY || '', guildId: E.DISCORD_GUILD_ID || '', verifiedRole: E.DISCORD_VERIFIED_ROLE_ID || '',
  inviteChannel: E.DISCORD_INVITE_CHANNEL_ID || '', announceChannel: E.DISCORD_ANNOUNCE_CHANNEL_ID || '', publicUrl: (E.PUBLIC_URL || '').replace(/\/+$/, '')
});
const enabled = () => { const c = cfg(); return !!(c.clientId && c.clientSecret && c.botToken && c.guildId); };
const BOT_PERMS = String(1 + 16 + 32 + 1024 + 2048 + 8192 + 65536 + 1048576 + 268435456); // invite, manage channels, view, send, connect, manage roles

function request(method, url, { body, headers = {}, form } = {}) {
  return new Promise((resolve, reject) => {
    const data = form ? new URLSearchParams(form).toString() : body !== undefined ? JSON.stringify(body) : null;
    const u = new URL(url);
    const lib = u.protocol === 'http:' ? http : https;
    const req = lib.request({ method, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, timeout: 10000,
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
    if (r.status >= 400) throw new Error(`Discord ${r.status}${r.body && r.body.code ? ' (' + r.body.code + ')' : ''}: ${(r.body && (r.body.message || JSON.stringify(r.body.errors || {}))) || 'error'}`);
    return r.body;
  }
}

function createDiscord({ dataDir, adminFile, secret, vetoEntry, VT, getDb, getMapArt }) {
  const FILE = path.join(dataDir, 'discord.json');
  let store = { invite: '', teams: {}, setup: null, templateUrl: '' };
  try { store = Object.assign(store, JSON.parse(fs.readFileSync(FILE, 'utf8'))); } catch {}
  const eff = () => { const c = cfg(), st = store.setup || {}; return { ...c, verifiedRole: c.verifiedRole || st.verified || '', announceChannel: c.announceChannel || (st.channels && st.channels.announcements) || '', inviteChannel: c.inviteChannel || (st.channels && st.channels['how-to-join']) || '' }; };
  const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(store)); fs.renameSync(FILE + '.tmp', FILE); };
  const hmac = s => crypto.createHmac('sha256', secret).update(s).digest('base64url');
  const sign = obj => { const v = Buffer.from(JSON.stringify(obj)).toString('base64url'); return v + '.' + hmac(v); };
  const unsign = tok => { if (!tok || !tok.includes('.')) return null; const [v, s] = tok.split('.'); const want = hmac(v);
    if (s.length !== want.length || !crypto.timingSafeEqual(Buffer.from(s), Buffer.from(want))) return null;
    try { const o = JSON.parse(Buffer.from(v, 'base64url').toString()); return o.exp > Date.now() ? o : null; } catch { return null; } };
  const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
  const base = req => eff().publicUrl || `${(req.headers['x-forwarded-proto'] || '').split(',')[0] || (/^(localhost|127\.)/.test(req.headers.host || '') ? 'http' : 'https')}://${req.headers.host}`;
  const secure = req => base(req).startsWith('https') ? '; Secure' : '';
  const verifiedUser = req => unsign(cookies(req).dv);
  const organizer = () => { try { return JSON.parse(fs.readFileSync(adminFile, 'utf8')) || { list: [] }; } catch { return { list: [] }; } };

  async function addToGuild(user, accessToken) {
    const c = eff();
    const r = await request('PUT', `${API}/guilds/${c.guildId}/members/${user.id}`, { body: { access_token: accessToken, ...(c.verifiedRole ? { roles: [c.verifiedRole] } : {}) }, headers: { Authorization: 'Bot ' + c.botToken } });
    if (r.status >= 400) throw new Error('Could not add you to the Discord server (' + r.status + ').');
    if (r.status === 204 && c.verifiedRole) await bot('PUT', `/guilds/${c.guildId}/members/${user.id}/roles/${c.verifiedRole}`).catch(() => {});
  }
  async function makeInvite() {
    const c = eff(); let ch = c.inviteChannel;
    if (!ch) { const chans = await bot('GET', `/guilds/${c.guildId}/channels`); const t = (chans || []).filter(x => x.type === 0).sort((a, b) => a.position - b.position)[0]; if (!t) throw new Error('No text channel to create an invite for.'); ch = t.id; }
    const inv = await bot('POST', `/channels/${ch}/invites`, { max_age: 0, max_uses: 0, unique: false });
    store.invite = 'https://discord.gg/' + inv.code; save(); return store.invite;
  }
  const COMMANDS = [
    { name: 'verify', description: 'Link your Discord to your tournament signup', type: 1 },
    { name: 'invite', description: 'Get the server invite link to share', type: 1 },
    { name: 'team', description: 'Your team, next match and party code', type: 1 },
    { name: 'referrals', description: 'How many people you have invited', type: 1 },
    { name: 'recruiters', description: 'Top recruiters leaderboard', type: 1 },
    { name: 'ticket', description: 'Open a private support ticket with the organisers', type: 1 },
    { name: 'schedule', description: 'Upcoming matches', type: 1 },
    { name: 'standings', description: 'Current standings / group tables', type: 1 },
    { name: 'results', description: 'Latest results', type: 1 },
    { name: 'stats', description: 'Your stats this season', type: 1 }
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
    if (next) s += `\nNext: **${nm(next.a)}** vs **${nm(next.b)}**${next.time ? ` · ${next.time.replace('T', ' ')} (${t.tz || 'Australia/Sydney'})` : ''}${next.code ? `\nParty code: \`${next.code}\`` : ''}${next.live ? '\n🔴 Live now' : ''}`;
    return s;
  }
  // ---- support tickets: private channel per ticket (opener + organisers), claim/close buttons, saved transcript ----
  const TK = () => (store.tickets = store.tickets || { n: 0, list: [], category: '', panel: null });
  const TDIR = path.join(dataDir, 'tickets');
  const orgRole = () => (store.setup && store.setup.roles && store.setup.roles.organizer) || E.DISCORD_STAFF_ROLE_ID || '';
  const isStaff = i => { const m = i.member || {}; let perms = 0n; try { perms = BigInt(m.permissions || 0); } catch {} const o = orgRole(); return !!((o && (m.roles || []).includes(o)) || (perms & 0x8n) || (perms & 0x10n)); };
  const slug = s => String(s || 'user').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 20) || 'user';
  const TBTN = [{ type: 1, components: [{ type: 2, style: 4, label: 'Close ticket', emoji: { name: '🔒' }, custom_id: 'tk:close' }, { type: 2, style: 2, label: 'Claim', emoji: { name: '🙋' }, custom_id: 'tk:claim' }] }];
  const ticketModal = () => ({ type: 9, data: { custom_id: 'tk:new', title: 'Open a support ticket', components: [
    { type: 1, components: [{ type: 4, custom_id: 'subject', label: 'What do you need help with?', style: 1, min_length: 3, max_length: 80, required: true, placeholder: 'e.g. Teammate did not show / wrong rank' }] },
    { type: 1, components: [{ type: 4, custom_id: 'details', label: 'Details (optional)', style: 2, max_length: 1000, required: false }] }] } });
  async function ensureTicketCategory() {
    const c = eff(), t = TK(), me = c.clientId, g = c.guildId, o = orgRole();
    if (t.category) { try { await bot('GET', `/channels/${t.category}`); return t.category; } catch {} }
    const ow = [{ id: g, type: 0, deny: '1024' }, { id: me, type: 1, allow: String(1024 + 2048 + 65536 + 8192 + 16) }, ...(o ? [{ id: o, type: 0, allow: String(1024 + 2048 + 65536 + 8192) }] : [])];
    const cat = await bot('POST', `/guilds/${g}/channels`, { name: CAT('🎫', 'tickets'), type: 4, permission_overwrites: ow }); t.category = cat.id; save(); return cat.id;
  }
  async function openTicket(i, uid, uname, subject, details) {
    const t = TK(), mine = t.list.filter(x => x.status === 'open' && x.opener === uid);
    if (mine.length >= 2) return `You already have open tickets: ${mine.map(x => `<#${x.channelId}>`).join(' ')}. Please use those or close one first.`;
    const g = eff().guildId, me = eff().clientId, o = orgRole(), parent = await ensureTicketCategory(), n = ++t.n;
    const base = String(1024 + 2048 + 65536 + 32768 + 16384);
    const ow = [{ id: g, type: 0, deny: '1024' }, { id: uid, type: 1, allow: base }, { id: me, type: 1, allow: String(1024 + 2048 + 65536 + 8192 + 16) }, ...(o ? [{ id: o, type: 0, allow: String(+base + 8192) }] : [])];
    const ch = await bot('POST', `/guilds/${g}/channels`, { name: `🎫・${SC('ticket')}-${String(n).padStart(4, '0')}-${SC(slug(uname))}`, type: 0, parent_id: parent, topic: `Ticket #${n} · ${subject}`.slice(0, 200), permission_overwrites: ow });
    t.list.push({ n, channelId: ch.id, opener: uid, openerName: String(uname).slice(0, 40), subject, status: 'open', at: Date.now(), claimedBy: '', claimedName: '' });
    if (t.list.length > 500) t.list = t.list.filter((x, k) => x.status === 'open' || k >= t.list.length - 400);
    save();
    try { await bot('POST', `/channels/${ch.id}/messages`, { content: `<@${uid}>${o ? ` <@&${o}>` : ''}`, allowed_mentions: { users: [uid], roles: o ? [o] : [] },
      embeds: [{ title: `Ticket #${n} — ${subject}`.slice(0, 250), description: details || '*No extra details.*', color: 0xff4655, fields: [{ name: 'What to do', value: '▫️ Describe the problem and add screenshots.\n▫️ Include your Riot ID and the match name.\n▫️ An organiser will reply here. Use **Close ticket** when it is solved.' }], footer: { text: 'Organisers will reply here. Use the buttons below to claim or close.' } }], components: TBTN }); } catch {}
    return `Your ticket is open: <#${ch.id}>`;
  }
  async function closeTicket(tk, by) {
    let text = '';
    try { const msgs = (await bot('GET', `/channels/${tk.channelId}/messages?limit=100`)) || []; text = msgs.slice().reverse().map(m => `[${m.timestamp || ''}] ${(m.author && m.author.username) || '?'}: ${m.content || ''}${(m.embeds || []).length ? ' [embed: ' + ((m.embeds[0] && m.embeds[0].title) || '') + ']' : ''}${(m.attachments || []).map(a => ' ' + a.url).join('')}`).join('\n'); } catch {}
    try { fs.mkdirSync(TDIR, { recursive: true }); fs.writeFileSync(path.join(TDIR, tk.n + '.txt'), `Ticket #${tk.n} · ${tk.subject}\nOpened by ${tk.openerName} (${tk.opener}) at ${new Date(tk.at).toISOString()}\nClosed by ${by} at ${new Date().toISOString()}\n\n${text}\n`); } catch {}
    tk.status = 'closed'; tk.closedAt = Date.now(); tk.closedBy = by; save();
    try { await bot('DELETE', `/channels/${tk.channelId}`); } catch {}
  }
  async function postTicketPanel(channelId) {
    const t = TK(), ch = channelId || (t.panel && t.panel.channelId) || eff().inviteChannel || (await announceChannelId());
    const msg = await bot('POST', `/channels/${ch}/messages`, { embeds: [{ title: '🎫 Need help?', description: 'Click the button to open a **private ticket** with the tournament organisers: no-shows, rank disputes, scheduling, reports, anything.', color: 0xff4655 }],
      components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Open a ticket', emoji: { name: '🎫' }, custom_id: 'tk:open' }] }] });
    t.panel = { channelId: ch, messageId: msg && msg.id, at: Date.now() }; save(); return t.panel;
  }
  function verifyInteraction(req, raw) {
    const sig = req.headers['x-signature-ed25519'], ts = req.headers['x-signature-timestamp'], pk = eff().publicKey;
    if (!sig || !ts || !/^[0-9a-f]{64}$/i.test(pk)) return false;
    try { const key = crypto.createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(pk, 'hex')]), format: 'der', type: 'spki' });
      return crypto.verify(null, Buffer.from(ts + raw), key, Buffer.from(sig, 'hex')); } catch { return false; }
  }
  // ---- map-veto messages ----
  const publicBase = () => eff().publicUrl || E.PUBLIC_URL || '';
  async function announceChannelId() {
    const c = eff(); if (c.announceChannel) return c.announceChannel; if (c.inviteChannel) return c.inviteChannel;
    const chans = await bot('GET', `/guilds/${c.guildId}/channels`); const t = (chans || []).filter(x => x.type === 0).sort((a, b) => a.position - b.position)[0];
    if (!t) throw new Error('No text channel to post in.'); return t.id;
  }
  const linkRow = buttons => ({ type: 1, components: buttons.map(([label, url]) => ({ type: 2, style: 5, label, url })) });
  async function dm(userId, content, components) {
    const ch = await bot('POST', '/users/@me/channels', { recipient_id: userId });
    return bot('POST', `/channels/${ch.id}/messages`, { embeds: [typeof content === 'string' ? box(content, { footer: 'OCE Tournaments' }) : content], components, allowed_mentions: { parse: [] } });
  }
  function findMatch(mid) {
    for (const t of organizer().list || []) { const m = (t.matches || []).find(x => x.id === mid); if (m) return { t, m }; }
    return null;
  }
  const tname = (t, id) => ((t.teams || []).find(x => x.id === id) || {}).name || 'TBD';
  function captainOf(t, teamId) {
    const team = (t.teams || []).find(x => x.id === teamId); if (!team) return null;
    const ps = (t.players || []).filter(p => p.teamId === teamId);
    const chosen = ps.find(p => p.id === team.captain);
    const p = (chosen && chosen.discordId ? chosen : null) || ps.find(x => x.discordId);
    return p ? { p, chosen: !!(chosen && chosen.discordId), team } : { p: null, chosen: false, team, needsPick: !!chosen };
  }
  async function vetoNotify(mid, site) {
    const f = findMatch(mid), e = vetoEntry && vetoEntry(mid); if (!f) throw new Error('Match not found — save your tournament first.'); if (!e) throw new Error('Open the team veto page first.');
    const { t, m } = f, A = tname(t, m.a), B = tname(t, m.b), pubUrl = `${site}/veto.html?m=${mid}`, round = m.r != null ? '' : '';
    const out = { dms: [], channel: '' };
    for (const [k, tok, team] of [['a', e.tokA, m.a], ['b', e.tokB, m.b]]) {
      const cap = captainOf(t, team), tm = tname(t, team), opp = tname(t, k === 'a' ? m.b : m.a);
      if (!cap || !cap.p) { out.dms.push({ team: tm, ok: false, why: 'no Discord-verified player on this team' }); continue; }
      try {
        await dm(cap.p.discordId, `🗺 **Map veto — ${tm} vs ${opp}** (${t.name})
You're the captain for **${tm}**. This link is **only for you** — don't share it:
${pubUrl}&k=${tok}

You'll ban/pick maps and choose your starting side when it's your turn. Anyone can watch with the public link: ${pubUrl}`, [linkRow([['Open captain veto', `${pubUrl}&k=${tok}`], ['Watch (public)', pubUrl]])]);
        out.dms.push({ team: tm, ok: true, to: cap.p.riotId + (cap.chosen ? '' : ' (no captain set — used first verified player)') });
      } catch (err) { out.dms.push({ team: tm, ok: false, to: cap.p.riotId, why: /50007/.test(err.message) ? 'their DMs are closed to server members' : err.message }); }
    }
    const ch = await announceChannelId();
    await bot('POST', `/channels/${ch}/messages`, { embeds: [box('Captains have been sent their private links. Watch it live:', { title: `🗺 Map veto is open: ${A} vs ${B}`, footer: t.name })], components: [linkRow([['Watch the veto', pubUrl]])], allowed_mentions: { parse: [] } });
    out.channel = ch; return out;
  }
  async function announceCode(e) {
    if (!enabled()) return;
    const f = findMatch(e.mid); if (!f) return; const { t, m } = f;
    for (const team of [m.a, m.b]) {
      const cap = captainOf(t, team); if (!cap || !cap.p) continue;
      const opp = tname(t, team === m.a ? m.b : m.a);
      try { await dm(cap.p.discordId, `🎮 **Party code for ${tname(t, m.a)} vs ${tname(t, m.b)}**\n\`${e.code}\`\nJoin the lobby and play. When it's over, both captains report the score on your veto page.`, undefined); } catch {}
    }
  }
  async function announceText(text) { const ch = await announceChannelId(); await bot('POST', `/channels/${ch}/messages`, { embeds: [box(text, { title: '📢 Announcement', footer: 'OCE Tournaments' })], allowed_mentions: { parse: [] } }); }
  async function announceEmbed(emb) { const ch = await announceChannelId(); await bot('POST', `/channels/${ch}/messages`, { embeds: [emb], allowed_mentions: { parse: [] } }); }
  async function announceDone(e) {
    if (!enabled()) return;
    try {
      const f = findMatch(e.mid); if (!f) return; const { t, m } = f, nm = k => tname(t, k === 'a' ? m.a : m.b);
      const maps = e.steps.filter(s => s.map && s.act !== 'ban').map((s, i) => `**Map ${i + 1}: ${s.map}**${s.side ? ` — ${nm(s.sideTeam)} starts ${s.side === 'Attack' ? 'attack' : 'defence'}` : ''}${s.team ? ` (picked by ${nm(s.team)})` : ' (decider)'}`);
      const bans = e.steps.filter(s => s.act === 'ban' && s.map).map(s => `${s.map} (${nm(s.team)})`);
      const ch = await announceChannelId();
      await bot('POST', `/channels/${ch}/messages`, { embeds: [box(maps.join('\n'), { title: `✅ Veto complete: ${tname(t, m.a)} vs ${tname(t, m.b)}`, color: 0x3ddc97, fields: [{ name: '🚫 Bans', value: bans.join(', ') || '–', inline: false }, ...(m.code ? [{ name: 'Party code', value: '`' + m.code + '`', inline: false }] : [])], footer: t.name })], allowed_mentions: { parse: [] } });
    } catch {}
  }
  // ---- one-click server layout + shareable template ----
  const P = { view: 1024, send: 2048, history: 65536, connect: 1048576, speak: 2097152, manageMsg: 8192, manageCh: 16 };
  // Build my server (rebuild=false): creates what's missing, leaves what exists alone.
  // Rebuild existing server (rebuild=true): also PATCHes names, colours, topics, permission overwrites and parents of the
  // roles/categories/channels that already exist, reorders channels, reposts the rules/how-to messages if they're gone,
  // and refreshes the bot's About Me. It never deletes anything.
  async function buildServer({ gate, site, rebuild }) {
    const c = eff(), g = c.guildId, st = store.setup = store.setup || { roles: {}, channels: {}, categories: {} }, made = [], reused = [], patched = [], notes = [];
    const roles = await bot('GET', `/guilds/${g}/roles`), chans = await bot('GET', `/guilds/${g}/channels`);
    const role = async (key, name, color, perms, hoist) => {
      const body = { name, color, hoist: !!hoist, mentionable: true, permissions: String(perms || 0) };
      let r = (roles || []).find(x => x.id === st.roles[key]) || (roles || []).find(x => x.name === name);
      if (r) { st.roles[key] = r.id; if (rebuild) { await bot('PATCH', `/guilds/${g}/roles/${r.id}`, body); patched.push('role ' + name); } else reused.push('role ' + name); return r.id; }
      r = await bot('POST', `/guilds/${g}/roles`, body);
      roles.push(r); st.roles[key] = r.id; made.push('role ' + name); return r.id;
    };
    const everyone = g, me = c.clientId;
    const organizer = await role('organizer', 'Organizer', 0xff4655, P.manageMsg | P.manageCh, true);
    await role('caster', 'Caster', 0x2fd0c8, 0, true);
    await role('captain', 'Captain', 0xf5b942, 0, true);
    await role('recruiter', 'Recruiter', 0xf5b942, 0, false);
    const verified = await role('verified', 'Verified', 0x3ddc97, 0, false);
    const vhc = String(P.view | P.send | P.history);
    // the bot is a MEMBER overwrite (type 1), the roles are role overwrites (type 0)
    const botAllow = { id: me, type: 1, allow: String(P.view | P.send | P.history | P.manageMsg) };
    const orgAllow = { id: organizer, type: 0, allow: vhc };
    const readOnly = [{ id: everyone, type: 0, deny: String(P.send) }, { id: organizer, type: 0, allow: String(P.send) }, botAllow];
    const gated = gate ? [{ id: everyone, type: 0, deny: String(P.view) }, { id: verified, type: 0, allow: vhc }, orgAllow, botAllow] : [];
    const gatedRO = gate ? [{ id: everyone, type: 0, deny: String(P.view | P.send) }, { id: verified, type: 0, allow: String(P.view | P.history) }, { id: organizer, type: 0, allow: vhc }, botAllow] : readOnly;
    const staffOw = [{ id: everyone, type: 0, deny: String(P.view) }, orgAllow, botAllow];
    const find = (key, bucket, pred) => (chans || []).find(x => x.id === st[bucket][key]) || (chans || []).find(pred);
    const cat = async (key, name, ow) => {
      const ch = find(key, 'categories', x => x.type === 4 && (norm(x.name) === norm(name) || (CAT_ALIAS[key] || []).includes(norm(x.name))));
      if (ch) { st.categories[key] = ch.id; if (rebuild) { await bot('PATCH', `/channels/${ch.id}`, { name, permission_overwrites: ow || [] }); patched.push('category ' + name); } else reused.push('category ' + name); return ch.id; }
      const n = await bot('POST', `/guilds/${g}/channels`, { name, type: 4, permission_overwrites: ow || [] }); chans.push(n); st.categories[key] = n.id; made.push('category ' + name); return n.id;
    };
    // ow: overwrites for a channel that should differ from its category (omitted on create = synced with the category)
    const chan = async (key, name, type, parent, extra = {}, catOw) => {
      const same = x => x.type === type && (x.name === name || (CH_ALIAS[key] || [norm(name)]).includes(norm(x.name)));
      const ch = (chans || []).find(x => x.id === st.channels[key]) || (chans || []).find(x => same(x) && x.parent_id === parent) || (chans || []).find(same);
      if (ch) {
        st.channels[key] = ch.id;
        if (rebuild) { const body = { name, parent_id: parent, permission_overwrites: extra.permission_overwrites || catOw || [] }; if (type === 0) body.topic = extra.topic || ''; await bot('PATCH', `/channels/${ch.id}`, body); patched.push((type === 2 ? '🔊 ' : '#') + name); } else reused.push((type === 2 ? '🔊 ' : '#') + name);
        return ch.id;
      }
      const n = await bot('POST', `/guilds/${g}/channels`, { name, type, parent_id: parent, ...extra }); chans.push(n); st.channels[key] = n.id; made.push((type === 2 ? '🔊 ' : '#') + name); return n.id;
    };
    const info = await cat('info', CAT('📌', 'info')), tour = await cat('tournament', CAT('🏆', 'tournament'), gatedRO), comm = await cat('community', CAT('💬', 'community'), gated), voice = await cat('voice', CAT('🔊', 'voice'), gated), staff = await cat('staff', CAT('🔒', 'staff'), staffOw);
    const rules = await chan('rules', '📜・' + SC('welcome-rules'), 0, info, { topic: '📜 Read this first: the rules and how the tournament works.', permission_overwrites: readOnly });
    const ann = await chan('announcements', '📢・' + SC('announcements'), 0, info, { topic: '📢 Teams, brackets, match times and results are posted here automatically.', permission_overwrites: readOnly });
    const how = await chan('how-to-join', '🚀・' + SC('how-to-join'), 0, info, { topic: '🚀 How to verify, sign up and get your team role.', permission_overwrites: readOnly });
    await chan('match-links', '🔗・' + SC('match-links'), 0, tour, { topic: '🔗 Map-veto links, party codes and live match links for every game.', permission_overwrites: gatedRO });
    await chan('results', '🏁・' + SC('results'), 0, tour, { topic: '🏁 Final scores as soon as both captains agree.', permission_overwrites: gatedRO });
    await chan('general', '💬・' + SC('general'), 0, comm, { topic: '💬 General chat: banter, clips and GG.' }, gated);
    await chan('find-a-team', '🤝・' + SC('find-a-team'), 0, comm, { topic: '🤝 Looking for a duo, trio or full team? Post your rank, role and Riot ID.' }, gated);
    await chan('support', '🆘・' + SC('support'), 0, comm, { topic: '🆘 Questions for the organisers. Use /ticket for anything private.' }, gated);
    // boosters-only lounge: only when the server has the managed Server Booster role (it appears with the first boost)
    const boostRole = (roles || []).find(r => r.tags && Object.prototype.hasOwnProperty.call(r.tags, 'premium_subscriber'));
    if (boostRole) await chan('boosters', '💎・' + SC('boosters'), 0, comm, { topic: '💎 Boosters only: thank you for supporting the server.', permission_overwrites: [{ id: everyone, type: 0, deny: String(P.view) }, { id: boostRole.id, type: 0, allow: vhc }, orgAllow, botAllow] });
    else notes.push('No Server Booster role yet, so the boosters-only channel was skipped. Run Build again after your first boost.');
    await chan('lobby', '🎮 ' + SC('lobby'), 2, voice, {}, gated); await chan('watch', '🍿 ' + SC('watch party'), 2, voice, {}, gated);
    await chan('staff-chat', '🔒・' + SC('staff-chat'), 0, staff, {}, staffOw); await chan('disputes', '⚖️・' + SC('disputes'), 0, staff, { topic: '⚖️ Score disputes and escalations.' }, staffOw);
    // reorder: categories in order, channels in order inside each category
    let reordered = false;
    if (rebuild) {
      const order = [['info', ['rules', 'announcements', 'how-to-join']], ['tournament', ['match-links', 'results']], ['community', ['general', 'find-a-team', 'support', ...(st.channels.boosters ? ['boosters'] : [])]], ['voice', ['lobby', 'watch']], ['staff', ['staff-chat', 'disputes']]];
      const body = []; order.forEach(([ck, kids], ci) => { body.push({ id: st.categories[ck], position: ci }); kids.forEach((k, ki) => body.push({ id: st.channels[k], position: ki, parent_id: st.categories[ck] })); });
      try { await bot('PATCH', `/guilds/${g}/channels`, body); reordered = true; } catch (e) { notes.push('Could not reorder channels: ' + e.message); }
    }
    st.builtAt = Date.now(); save();
    // rules + how-to: post if the bot's message isn't there (never duplicates, never deletes)
    const posted = [], guides = [];
    const ensureMsg = async (ch, marker, payload) => {
      let have = true;
      try { const msgs = await bot('GET', `/channels/${ch}/messages?limit=50`); have = (msgs || []).some(m => m.author && m.author.id === me && (String(m.content || '').startsWith(marker) || (m.embeds || []).some(e => e.title && ('# ' + e.title).startsWith(marker)))); }
      catch { have = made.some(m => m === '#📜・' + SC('welcome-rules') || m === '#🚀・' + SC('how-to-join')); /* can't read history: only post into channels created just now */ }
      if (!have) { await bot('POST', `/channels/${ch}/messages`, payload); posted.push(marker.replace(/^# /, '')); }
    };
    const verifyUrl = site + '/auth/discord';
    await ensureMsg(rules, '# Welcome', { embeds: [box('**Rules**\n▫️ Be respectful: no harassment, hate or cheating.\n▫️ Use your real Riot ID on signups.\n▫️ Captains: report scores honestly; both captains must agree.\n▫️ Organisers have the final say on disputes.\n▫️ Have fun, GG.', { title: 'Welcome 👋', footer: 'OCE Tournaments' })] });
    await ensureMsg(how, '# How to join', { embeds: [box('**1.** Verify with Discord on the tournament site (it also adds you here).\n**2.** Fill in your Riot ID, rank and role. Playing with friends? Use the same *party name*.\n**3.** Wait for teams: you\'ll get your team role and private channels.\n**4.** Captains get a DM with the map-veto link before each match.', { title: 'How to join', footer: 'OCE Tournaments' })], components: [linkRow([['Verify & sign up', site + '/'], ['Verify with Discord', verifyUrl]])] });
    const ensureGuide = async key => {
      const g = GUIDES[key], ch = st.channels[key]; if (!g || !ch) return;
      try { const msgs = await bot('GET', `/channels/${ch}/messages?limit=50`); if ((msgs || []).some(m => m.author && m.author.id === me && (m.embeds || []).some(e => e.footer && e.footer.text === GUIDE_FOOT))) return; } catch { return; }
      const comps = []; const btns = g.buttons ? g.buttons(site) : []; if (btns.length) comps.push(linkRow(btns)); if (g.ticket) comps.push({ type: 1, components: [{ type: 2, style: 1, label: 'Open a ticket', emoji: { name: '🎫' }, custom_id: 'tk:open' }] });
      const msg = await bot('POST', `/channels/${ch}/messages`, { embeds: [box(g.text, { title: g.title, footer: GUIDE_FOOT })], components: comps });
      try { await bot('PUT', `/channels/${ch}/pins/${msg.id}`); } catch {} guides.push(key);
    };
    for (const key of Object.keys(GUIDES)) { try { await ensureGuide(key); } catch (e) { notes.push('Could not post the guide card in ' + key + ': ' + e.message); } }
    // bot "About Me"
    let botDescription = 'skipped';
    try { await bot('PATCH', '/applications/@me', { description: `Valorant OCE Tournament Maker — sign up and verify: ${site}\n/verify link your Discord · /invite server invite · /team your team, next match and party code`.slice(0, 400) }); botDescription = 'updated'; }
    catch (e) { botDescription = 'failed: ' + e.message; }
    return { made, reused, patched, reordered, posted, guides, botDescription, notes, verifiedRole: verified, announce: ann };
  }
  async function makeTemplate() {
    const g = eff().guildId; let tpl;
    try { tpl = await bot('POST', `/guilds/${g}/templates`, { name: 'Valorant OCE Tournament', description: 'Channels, roles and rules for a Valorant OCE tournament server.' }); }
    catch (e) { const list = await bot('GET', `/guilds/${g}/templates`).catch(() => null); if (list && list[0]) { tpl = await bot('PUT', `/guilds/${g}/templates/${list[0].code}`).catch(() => list[0]); } else throw e; }
    store.templateUrl = 'https://discord.new/' + tpl.code; save(); return store.templateUrl;
  }
  async function teamsSetup(tid) {
    const c = eff(), t = (organizer().list || []).find(x => x.id === tid); if (!t) throw new Error('Tournament not found — save it first.');
    const st = store.teams[tid] = store.teams[tid] || { category: '', teams: {} }, out = [];
    if (!st.category) { const cat = await bot('POST', `/guilds/${c.guildId}/channels`, { name: `▬▬ 🏆 ${t.name} ▬▬`.slice(0, 95), type: 4 }); st.category = cat.id; save(); }
    for (const tm of t.teams || []) {
      let rec = st.teams[tm.id];
      if (!rec) {
        const color = /^#[0-9a-f]{6}$/i.test(tm.color || '') ? parseInt(tm.color.slice(1), 16) : 0x4aa8ff;
        const role = await bot('POST', `/guilds/${c.guildId}/roles`, { name: tm.name.slice(0, 90), color, mentionable: true });
        const ow = [{ id: c.guildId, type: 0, deny: String(1024) }, { id: role.id, type: 0, allow: String(1024 + 2048 + 1048576) }];
        const slug = tm.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'team';
        const text = await bot('POST', `/guilds/${c.guildId}/channels`, { name: '🛡・' + SC(slug), type: 0, parent_id: st.category, topic: ('Private channel for ' + tm.name).slice(0, 200), permission_overwrites: ow });
        const voice = await bot('POST', `/guilds/${c.guildId}/channels`, { name: '🔊 ' + SC(tm.name.toLowerCase()).slice(0, 85), type: 2, parent_id: st.category, permission_overwrites: ow });
        rec = st.teams[tm.id] = { role: role.id, text: text.id, voice: voice.id }; save();
        try { const gm = await bot('POST', `/channels/${text.id}/messages`, { embeds: [box(`This is **${tm.name}**'s private space. Only your team and the organisers can see it.\n\n**What to do**\n▫️ Say hi and agree who is playing and who is the **captain**.\n▫️ Check your matches any time with \`/team\` (next opponent, time, party code).\n▫️ Before each match your captain gets a private veto link: ban/pick maps, share the party code, report the score together.\n▫️ Need help? Open a ticket with \`/ticket\`.`, { title: `🛡 Welcome, ${tm.name}`, color: colorOf(t, tm.id), footer: GUIDE_FOOT })] }); try { await bot('PUT', `/channels/${text.id}/pins/${gm.id}`); } catch {} } catch {}
      }
      let added = 0, missing = 0;
      for (const p of (t.players || []).filter(x => x.teamId === tm.id)) {
        if (!p.discordId) { missing++; continue; }
        try { await bot('PUT', `/guilds/${c.guildId}/members/${p.discordId}/roles/${rec.role}`); added++; } catch { missing++; }
        const capRole = store.setup && store.setup.roles && store.setup.roles.captain; // team captains also get the server-wide Captain role
        if (capRole && tm.captain === p.id) { try { await bot('PUT', `/guilds/${c.guildId}/members/${p.discordId}/roles/${capRole}`); } catch {} }
      }
      out.push({ team: tm.name, added, missing });
    }
    return out;
  }

  // ---- rich embeds: results, live board, slash-command answers (public tournament data, so they match the site) ----
  const pubT = () => { const db = getDb ? getDb() : { tournaments: [] }; return (db.tournaments || []).find(x => !x.archived) || (db.tournaments || [])[0] || null; };
  const tmOf = (t, id) => (t.teams || []).find(x => x.id === id) || {};
  const colorOf = (t, id) => (/^#[0-9a-f]{6}$/i.test(tmOf(t, id).color || '') ? parseInt(tmOf(t, id).color.slice(1), 16) : 0xff4655);
  const absUrl = u => (!u ? '' : /^https?:/.test(u) ? u : publicBase() ? publicBase() + u : '');
  async function mapImage(name) { try { if (!name || !getMapArt) return ''; const a = (await getMapArt())[name]; return a ? absUrl(a.wide || a.splash) : ''; } catch { return ''; } }
  const when = (t, m) => { const at = m.time && VT ? VT.parseTz(m.time, VT.okTz(t.tz || VT.DEF_TZ)) : NaN; return isNaN(at) ? 0 : Math.floor(at / 1000); };
  const resSeen = () => (store.res = store.res || {});
  async function announceResult(t, m) {
    const A = tname(t, m.a), B = tname(t, m.b), bo = VT.boOf(t, m), ps = (t.players || []).filter(p => m.stats && m.stats[p.id] && (p.teamId === m.a || p.teamId === m.b)).sort((x, y) => (+m.stats[y.id].acs || 0) - (+m.stats[x.id].acs || 0)), mv = ps[0], base = publicBase();
    const fields = []; if (mv) { const s = m.stats[mv.id]; fields.push({ name: '⭐ MVP', value: `**${String(mv.riotId).split('#')[0]}** (${tname(t, mv.teamId)}) · ${s.agent || ''} ${s.k || 0}/${s.d || 0}/${s.a || 0} · ${s.acs || '–'} ACS`, inline: false }); }
    const map = m.cur && m.cur.map; if (map) fields.push({ name: '🗺 Map', value: map, inline: true });
    const emb = { title: `✅ ${A} ${m.sa}–${m.sb} ${B}`, description: `**${tname(t, m.winner)}** win · ${VT.mname(t, m)} · BO${bo}`, color: colorOf(t, m.winner), fields, footer: { text: t.name }, timestamp: new Date().toISOString() };
    const img = await mapImage(map); if (img) emb.thumbnail = { url: img };
    const ch = await announceChannelId();
    await bot('POST', `/channels/${ch}/messages`, { embeds: [emb], components: base ? [linkRow([['🖼 Recap', `${base}/recap.html?t=${encodeURIComponent(t.id)}&m=${encodeURIComponent(m.id)}`], ['Bracket', base + '/']])] : [], allowed_mentions: { parse: [] } });
  }
  let lbTimer = null;
  async function updateLiveBoard() {
    const t = pubT(); if (!enabled() || !VT || !t) return;
    const live = (t.matches || []).filter(m => m.live && m.a && m.b && !m.winner);
    if (!live.length && !(store.live && store.live.msg)) return; // only start a board once something goes live
    const fields = live.map(m => { const c = m.cur || {}, hasR = c.ra !== '' && c.ra != null; return { name: `🔴 ${tname(t, m.a)} vs ${tname(t, m.b)}`, value: `**${hasR ? c.ra : m.sa} – ${hasR ? c.rb : m.sb}**${c.map ? ' · ' + c.map : ''} · ${VT.mname(t, m)}${hasR ? ` · series ${m.sa || 0}–${m.sb || 0}` : ''}${t.stream ? `\n[Watch live](${t.stream})` : ''}`, inline: false }; });
    let desc = ''; if (!live.length) { const nx = (t.matches || []).filter(m => m.a && m.b && !m.winner && !m.live && m.time).sort((x, y) => when(t, x) - when(t, y))[0]; desc = nx ? `No match live right now.\nNext: **${tname(t, nx.a)} vs ${tname(t, nx.b)}** <t:${when(t, nx)}:R>` : 'No match live right now.'; }
    const emb = { title: `📺 ${t.name}: live board`, color: 0xff4655, description: desc, fields, footer: { text: 'Updates automatically' } }, hash = JSON.stringify([desc, fields]);
    if (store.live && store.live.hash === hash) return;
    const ch = (store.setup && store.setup.channels && store.setup.channels['match-links']) || await announceChannelId();
    if (store.live && store.live.ch === ch && store.live.msg) { try { await bot('PATCH', `/channels/${ch}/messages/${store.live.msg}`, { embeds: [emb] }); store.live.hash = hash; save(); return; } catch (e) { if (!/404|10008/.test(e.message)) throw e; } }
    const msg = await bot('POST', `/channels/${ch}/messages`, { embeds: [emb], allowed_mentions: { parse: [] } }); store.live = { ch, msg: msg.id, hash }; save();
  }
  // called by the server after every published state change
  async function onState(tournaments) {
    if (!enabled() || !VT) return;
    try {
      const seeded = !!store.resSeeded;
      for (const t of tournaments || []) for (const m of t.matches || []) { if (!m.winner || m.bye || !m.a || !m.b || resSeen()[m.id]) continue; resSeen()[m.id] = Date.now(); if (seeded) { try { await announceResult(t, m); } catch {} } }
      if (!seeded) store.resSeeded = true; save();
    } catch {}
    clearTimeout(lbTimer); lbTimer = setTimeout(() => updateLiveBoard().catch(() => {}), +E.DISCORD_LIVE_DEBOUNCE_MS || 4000); if (lbTimer.unref) lbTimer.unref();
  }
  // ---- slash-command answers ----
  const embedReply = (h, embeds) => h.json(200, { type: 4, data: { embeds, allowed_mentions: { parse: [] } } });
  function cmdSchedule() {
    const t = pubT(); if (!t) return { title: 'No tournament yet', color: 0xff4655 };
    const l = (t.matches || []).filter(m => m.a && m.b && !m.winner && !m.bye).sort((x, y) => (when(t, x) || 9e12) - (when(t, y) || 9e12)).slice(0, 8);
    return { title: `🗓 ${t.name}: upcoming`, color: 0xff4655, description: l.length ? l.map(m => `${m.live ? '🔴' : '▫️'} **${tname(t, m.a)} vs ${tname(t, m.b)}** · ${VT.mname(t, m)}${when(t, m) ? ` · <t:${when(t, m)}:f> (<t:${when(t, m)}:R>)` : ''}`).join('\n') : 'No upcoming matches.' };
  }
  function cmdStandings() {
    const t = pubT(); if (!t || !VT.hasTable(t)) return { title: t ? `${t.name}` : 'No tournament yet', color: 0xff4655, description: t ? 'This format is a bracket, so there are no standings tables. Use the site for the bracket.' : '' };
    const tabs = VT.tables(t); return { title: `📊 ${t.name}: standings`, color: 0xff4655, fields: tabs.slice(0, 6).map(tb => ({ name: tb.title, value: '```\n' + tb.rows.slice(0, 12).map((r, i) => `${String(i + 1).padStart(2)} ${r.name.slice(0, 18).padEnd(18)} ${r.w}-${r.l}  ${r.pf - r.pa >= 0 ? '+' : ''}${r.pf - r.pa}`).join('\n') + '\n```' })) };
  }
  function cmdResults() {
    const t = pubT(); if (!t) return { title: 'No tournament yet', color: 0xff4655 };
    const l = (t.matches || []).filter(m => m.winner && !m.bye && m.a && m.b).slice(-8).reverse();
    return { title: `✅ ${t.name}: latest results`, color: 0x3ddc97, description: l.length ? l.map(m => `**${tname(t, m.a)} ${m.sa}–${m.sb} ${tname(t, m.b)}** · ${VT.mname(t, m)}`).join('\n') : 'No results yet.' };
  }
  function cmdStats(discordId) {
    const f = findPlayer(discordId), t = pubT(); if (!f) return { title: 'No stats yet', color: 0xff4655, description: 'Verify with **/verify** and sign up on the site first.' };
    const o = t && VT.playerStats(t).find(x => String(x.p.riotId).toLowerCase() === String(f.p.riotId).toLowerCase());
    if (!o || !o.matches) return { title: f.p.riotId, color: 0xff4655, description: 'No recorded maps yet. Stats appear after your matches.' };
    const top = Object.entries(o.agents).sort((a, b) => b[1] - a[1])[0];
    return { title: `📈 ${f.p.riotId}`, color: 0xff4655, fields: [{ name: 'Maps', value: String(o.matches), inline: true }, { name: 'Record', value: `${o.w}–${o.l}`, inline: true }, { name: 'K/D', value: o.d ? (o.k / o.d).toFixed(2) : String(o.k), inline: true }, { name: 'Avg ACS', value: o.acsN ? String(Math.round(o.acsSum / o.acsN)) : '–', inline: true }, { name: 'Top agent', value: top ? top[0] : '–', inline: true }], footer: { text: t.name } };
  }
  // ---- match reminders: 15 minutes before a scheduled match, post in the announce channel (team roles pinged) and DM both captains ----
  const reminded = () => (store.reminded = store.reminded || {});
  async function remindTick() {
    if (!enabled() || !VT) return; const now = Date.now(), LEAD = 15 * 60e3;
    for (const t of organizer().list || []) for (const m of t.matches || []) {
      if (!m.time || m.winner || m.bye || !m.a || !m.b || reminded()[m.id]) continue;
      const at = VT.parseTz(m.time, VT.okTz(t.tz || VT.DEF_TZ)); if (isNaN(at) || at - now > LEAD || at - now < -10 * 60e3) continue;
      reminded()[m.id] = now; save();
      const A = tname(t, m.a), B = tname(t, m.b), ts = Math.floor(at / 1000), rec = k => store.teams[t.id] && store.teams[t.id].teams[k], ping = [m.a, m.b].map(k => rec(k) && rec(k).role).filter(Boolean);
      try { const ch = await announceChannelId(); await bot('POST', `/channels/${ch}/messages`, { content: ping.length ? ping.map(r => `<@&${r}>`).join(' ') : undefined, embeds: [{ title: `⏰ ${A} vs ${B}`, description: `Starts <t:${ts}:R> (<t:${ts}:t>)\nCaptains: be ready to veto and share the party code.`, color: 0xf5b942, footer: { text: t.name } }], allowed_mentions: { roles: ping } }); } catch {}
      for (const k of [m.a, m.b]) { const cap = captainOf(t, k); if (cap && cap.p && cap.p.discordId) { try { await dm(cap.p.discordId, `⏰ **Your match starts <t:${ts}:R>:** ${A} vs ${B}. Get your team ready.`); } catch {} } }
    }
  }
  let _promo; const promo = () => _promo || (_promo = createPromo({ bot, store: () => store, save, box, linkRow, VT, getDb: () => (getDb ? getDb() : { tournaments: [], signups: [] }), announceChannelId, publicBase, absUrl, enabled, eff, invite: () => store.invite || '' }));
  const remindTimer = setInterval(() => { remindTick().catch(() => {}); promo().tick().catch(() => {}); }, 60e3); if (remindTimer.unref) remindTimer.unref();

  // returns true when the request was handled
  async function handle(req, res, p, h) {
    const c = eff();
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
      const reply = (content, components) => h.json(200, { type: 4, data: { embeds: [box(content, { color: /^(Could not|Only |This is not|Please|Unknown|You already)/.test(String(content)) ? 0xe0405a : BRAND })], flags: 64, ...(components ? { components } : {}) } });
      const uid = (i.member && i.member.user && i.member.user.id) || (i.user && i.user.id);
      const name = i.data && i.data.name, site = base(req);
      const uname = (i.member && i.member.user && (i.member.user.global_name || i.member.user.username)) || (i.user && i.user.username) || 'user';
      if (i.type === 3 && i.data && /^gw:enter:/.test(i.data.custom_id || '')) { const r = promo().giveawayEnter(i.data.custom_id.slice(9), uid); return reply(r.msg), true; }
      if (i.type === 3 && i.data && /^tk:/.test(i.data.custom_id || '')) {
        const cid = i.data.custom_id;
        if (cid === 'tk:open') return h.json(200, ticketModal()), true;
        const tk = TK().list.find(x => x.channelId === i.channel_id && x.status === 'open');
        if (!tk) return reply('This is not an open ticket.'), true;
        if (cid === 'tk:claim') { if (!isStaff(i)) return reply('Only organisers can claim tickets.'), true; tk.claimedBy = uid; tk.claimedName = uname; save(); return h.json(200, { type: 4, data: { embeds: [box(`🙋 <@${uid}> claimed this ticket.`, { color: 0x3ddc97 })], allowed_mentions: { parse: [] } } }), true; }
        if (cid === 'tk:close') {
          if (!(isStaff(i) || uid === tk.opener)) return reply('Only the ticket owner or an organiser can close this.'), true;
          h.json(200, { type: 4, data: { embeds: [box('Saving the transcript and closing this ticket…', { title: '🔒 Closing', color: 0xf5b942 })], allowed_mentions: { parse: [] } } });
          setTimeout(() => closeTicket(tk, uname).catch(() => {}), 2500); return true;
        }
      }
      if (i.type === 5 && i.data && i.data.custom_id === 'tk:new') {
        const v = {}; for (const r of i.data.components || []) for (const c of r.components || []) v[c.custom_id] = String(c.value || '').trim();
        if (!v.subject) return reply('Please enter a subject.'), true;
        try { return reply(await openTicket(i, uid, uname, v.subject.slice(0, 80), v.details.slice(0, 1000))), true; } catch (e) { return reply('Could not open a ticket: ' + e.message), true; }
      }
      if (name === 'ticket') return h.json(200, ticketModal()), true;
      if (name === 'schedule') return embedReply(h, [cmdSchedule()]), true;
      if (name === 'standings') return embedReply(h, [cmdStandings()]), true;
      if (name === 'results') return embedReply(h, [cmdResults()]), true;
      if (name === 'stats') return h.json(200, { type: 4, data: { flags: 64, embeds: [cmdStats(uid)] } }), true;
      if (name === 'verify') return reply('Verify your Discord and sign up here:', [{ type: 1, components: [{ type: 2, style: 5, label: 'Verify with Discord', url: site + '/auth/discord' }, { type: 2, style: 5, label: 'Tournament site', url: site + '/' }] }]), true;
      if (name === 'invite') { try { const mine = await promo().personalInvite(uid, uname); return reply(`Your **personal invite link**: ${mine}\nEvery person who joins with it counts for you. ${5} invites earns the **Recruiter** role. Check your count with \`/referrals\`.`), true; } catch (e) { let inv = store.invite; if (!inv) { try { inv = await makeInvite(); } catch (e2) { return reply('Could not create an invite: ' + e2.message), true; } } return reply('Share this invite: ' + inv), true; } }
      if (name === 'referrals') { const u = (store.promo && store.promo.refs && store.promo.refs.users || {})[uid]; return reply(u ? `You have brought **${u.uses}** people to the server. ${u.uses >= 5 ? 'You are a **Recruiter**.' : `${5 - u.uses} more for the Recruiter role.`}` : 'You have no invite link yet. Type `/invite` to get your personal one.'), true; }
      if (name === 'recruiters') { const l = promo().board(); return embedReply(h, [{ title: '🏅 Top recruiters', color: 0xf5b942, description: l.length ? l.map((r, i) => `${['🥇', '🥈', '🥉'][i] || (i + 1) + '.'} **${r.name}** · ${r.uses}`).join('\n') : 'Nobody yet. Use `/invite` to get your personal link.' }]), true; }
      if (name === 'team') return reply(teamInfo(uid)), true;
      return reply('Unknown command.'), true;
    }
    if (p.startsWith('/api/admin/discord/')) {
      if (!h.admin()) return true;
      const site = base(req);
      if (p === '/api/admin/discord/config') return h.json(200, { enabled: enabled(), invite: store.invite || '', templateUrl: store.templateUrl || '', built: !!(store.setup && store.setup.builtAt),
        set: { DISCORD_CLIENT_ID: !!c.clientId, DISCORD_CLIENT_SECRET: !!c.clientSecret, DISCORD_BOT_TOKEN: !!c.botToken, DISCORD_PUBLIC_KEY: !!c.publicKey, DISCORD_GUILD_ID: !!c.guildId, DISCORD_VERIFIED_ROLE_ID: !!c.verifiedRole, DISCORD_INVITE_CHANNEL_ID: !!c.inviteChannel, DISCORD_ANNOUNCE_CHANNEL_ID: !!c.announceChannel },
        redirectUrl: site + '/auth/discord/callback', interactionsUrl: site + '/api/discord/interactions',
        botInviteUrl: c.clientId ? `https://discord.com/oauth2/authorize?client_id=${c.clientId}&scope=bot%20applications.commands&permissions=${BOT_PERMS}` + (c.guildId ? `&guild_id=${c.guildId}` : '') : '' }), true;
      if (p === '/api/admin/discord/tickets' && req.method === 'GET') return h.json(200, { panel: TK().panel, list: TK().list.slice().reverse().slice(0, 100).map(x => ({ ...x, transcript: fs.existsSync(path.join(TDIR, x.n + '.txt')) })) }), true;
      { const tm = p.match(/^\/api\/admin\/discord\/tickets\/(\d{1,6})$/); if (tm && req.method === 'GET') { try { const txt = fs.readFileSync(path.join(TDIR, tm[1] + '.txt'), 'utf8'); res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end(txt); } catch { h.json(404, { error: 'No transcript for that ticket.' }); } return true; } }
      if (p === '/api/admin/discord/promo' && req.method === 'GET') return h.json(200, promo().status()), true;
      if (!enabled()) return h.json(400, { error: 'Discord is not configured on the server yet.' }), true;
      try {
        if (p === '/api/admin/discord/ticket-panel' && req.method === 'POST') { const b = JSON.parse(await h.readBody(req, 1e3)); return h.json(200, await postTicketPanel(/^\d{5,25}$/.test(String(b.channelId || '')) ? String(b.channelId) : '')), true; }
        if (p === '/api/admin/discord/commands' && req.method === 'POST') { await bot('PUT', `/applications/${c.clientId}/guilds/${c.guildId}/commands`, COMMANDS); return h.json(200, { ok: true }), true; }
        if (p === '/api/admin/discord/event-ad' && req.method === 'POST') {
          const b = JSON.parse(await h.readBody(req, 1e3)), db = getDb ? getDb() : { tournaments: [] }, t = (db.tournaments || []).find(x => x.id === b.tid) || pubT();
          if (!t || !VT) return h.json(404, { error: 'No tournament to advertise yet. Publish one first.' }), true;
          const ch = await announceChannelId(); await promo().post(ch, await promo().eventAd(t, undefined, { ping: b.ping }));
          return h.json(200, { ok: true, channel: ch }), true;
        }
        if (p === '/api/admin/discord/promo-config' && req.method === 'POST') return h.json(200, promo().setConfig(JSON.parse(await h.readBody(req, 1e3)))), true;
        if (p === '/api/admin/discord/promo-now' && req.method === 'POST') { const b = JSON.parse((await h.readBody(req, 1e3)) || '{}'); if (b.weekly) await promo().weeklyDigest(true); await promo().tick(); return h.json(200, { ok: true }), true; }
        if (p === '/api/admin/discord/giveaway' && req.method === 'POST') { const b = JSON.parse(await h.readBody(req, 2e3)); return h.json(200, await promo().giveawayCreate(b)), true; }
        if (p === '/api/admin/discord/giveaway/end' && req.method === 'POST') { const b = JSON.parse(await h.readBody(req, 1e3)); return h.json(200, await promo().giveawayEnd(String(b.id || ''), !!b.reroll)), true; }
        if (p === '/api/admin/discord/follow-ready' && req.method === 'POST') { const ch = await announceChannelId(); await bot('PATCH', `/channels/${ch}`, { type: 5 }); promo().forgetTypes(); return h.json(200, { ok: true, channel: ch }), true; }
        if (p === '/api/admin/discord/dedupe' && req.method === 'POST') {
          const b = JSON.parse(await h.readBody(req, 1e3)), all = (await bot('GET', `/guilds/${c.guildId}/channels`)) || [], st = store.setup || { channels: {}, categories: {} };
          const keyOf = x => { if (x.type === 4) return Object.keys(CAT_ALIAS).find(k => CAT_ALIAS[k].includes(norm(x.name))) && 'cat:' + Object.keys(CAT_ALIAS).find(k => CAT_ALIAS[k].includes(norm(x.name))); const k = Object.keys(CH_ALIAS).find(k => (CH_TYPE[k] || 0) === x.type && CH_ALIAS[k].includes(norm(x.name))); return k && 'ch:' + k; };
          const groups = {}; all.forEach(x => { const k = keyOf(x); if (k) (groups[k] = groups[k] || []).push(x); });
          const out = [], deleted = [], skipped = [];
          for (const [k, list] of Object.entries(groups)) {
            if (list.length < 2) continue; const stored = k.startsWith('cat:') ? st.categories[k.slice(4)] : st.channels[k.slice(3)];
            const keep = list.find(x => x.id === stored) || [...list].sort((x, y) => (BigInt(x.id) < BigInt(y.id) ? -1 : 1))[0], extras = list.filter(x => x !== keep);
            out.push({ key: k, keep: { id: keep.id, name: keep.name }, extras: extras.map(x => ({ id: x.id, name: x.name })) });
            if (b.apply) for (const x of extras) { if (x.type === 4 && all.some(y => y.parent_id === x.id)) { skipped.push({ id: x.id, name: x.name, why: 'still has channels inside' }); continue; } try { await bot('DELETE', `/channels/${x.id}`); deleted.push({ id: x.id, name: x.name }); } catch (e) { skipped.push({ id: x.id, name: x.name, why: e.message }); } }
          }
          return h.json(200, { groups: out, deleted, skipped }), true;
        }
        if (p === '/api/admin/discord/remind-now' && req.method === 'POST') { await remindTick(); return h.json(200, { ok: true }), true; }
        if (p === '/api/admin/discord/invite' && req.method === 'POST') return h.json(200, { invite: await makeInvite() }), true;
        if (p === '/api/admin/discord/build' && req.method === 'POST') { const b = JSON.parse(await h.readBody(req, 2e3)); return h.json(200, await buildServer({ gate: !!b.gate, site, rebuild: !!b.rebuild })), true; }
        if (p === '/api/admin/discord/template' && req.method === 'POST') return h.json(200, { url: await makeTemplate() }), true;
        if (p === '/api/admin/discord/announce' && req.method === 'POST') { const b = JSON.parse(await h.readBody(req, 4e3)); await announceText(b.text || ''); return h.json(200, { ok: true }), true; }
        if (p === '/api/admin/discord/veto-notify' && req.method === 'POST') { const b = JSON.parse(await h.readBody(req, 1e4)); return h.json(200, await vetoNotify(String(b.mid || ''), base(req))), true; }
        if (p === '/api/admin/discord/teams' && req.method === 'POST') { const b = JSON.parse(await h.readBody(req, 1e4)); return h.json(200, { results: await teamsSetup(String(b.tid || '')) }), true; }
      } catch (e) { return h.json(502, { error: e.message }), true; }
      return h.json(404, { error: 'not found' }), true;
    }
    return false;
  }
  return { handle, onSignup: t => promo().signupMilestone(t), onState, remindTick, announce: text => announceText(text), announceEmbed, verifiedUser, enabled, announceDone, announceCode, inviteUrl: () => store.invite || '' };
}
module.exports = { createDiscord };
