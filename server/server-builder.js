// One-click Discord server setup for a streamer / content community.
// The page at /discord/ sends a bot token + server id; we build roles, channels and welcome posts with Discord's REST API.
// The token is used for this one request and never stored.
'use strict';
const https = require('https'), http = require('http');
const API = process.env.DISCORD_API_BASE || 'https://discord.com/api/v10';

const P = { VIEW: 1n << 10n, SEND: 1n << 11n, CONNECT: 1n << 20n, SPEAK: 1n << 21n, REACT: 1n << 6n, THREADS: 1n << 35n, MANAGE_MSG: 1n << 13n, ADMIN: 1n << 3n, KICK: 1n << 1n, BAN: 1n << 2n, MUTE: 1n << 22n, MOVE: 1n << 24n, TIMEOUT: 1n << 40n, NICK: 1n << 26n };
const S = v => String(v);

function call(token, method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body !== undefined ? JSON.stringify(body) : null, u = new URL(API + p), lib = u.protocol === 'http:' ? http : https;
    const req = lib.request({ method, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, timeout: 15000,
      headers: { Authorization: 'Bot ' + token, 'User-Agent': 'DiscordBot (server-builder, 1.0)', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, res => {
      let b = ''; res.on('data', c => (b += c)); res.on('end', () => { let j = null; try { j = b ? JSON.parse(b) : null; } catch {} resolve({ status: res.statusCode, body: j }); });
    });
    req.on('timeout', () => req.destroy(new Error('Discord timed out'))); req.on('error', reject);
    if (data) req.write(data); req.end();
  });
}
async function api(token, method, p, body) {
  for (let i = 0; i < 4; i++) {
    const r = await call(token, method, p, body);
    if (r.status === 429) { await new Promise(s => setTimeout(s, Math.min(10000, ((r.body && r.body.retry_after) || 1) * 1000 + 100))); continue; }
    if (r.status >= 400) {
      const msg = r.status === 401 ? 'The bot token is wrong — copy it again (Bot → Reset Token)'
        : r.status === 403 ? 'The bot is missing permissions — invite it again with the link on this page (it asks for Administrator)'
        : (r.body && r.body.message) || 'Discord error ' + r.status;
      const e = new Error(msg); e.status = r.status; throw e;
    }
    return r.body;
  }
  throw new Error('Discord is rate limiting — wait a minute and press Build again');
}

const RANKS = [['Iron', 0x5d5d5d], ['Bronze', 0xa5855d], ['Silver', 0xc0c6c9], ['Gold', 0xe8b84a], ['Platinum', 0x3fa7b5], ['Diamond', 0xc58cf2], ['Ascendant', 0x2fbf71], ['Immortal', 0xd8414f], ['Radiant', 0xfff1a8]];

function plan(o) {
  const n = o.name, live = o.liveUrl ? '\n🔴 Watch: ' + o.liveUrl : '';
  return {
    roles: [
      { key: 'owner', name: 'Streamer', color: 0xff4655, hoist: true, perms: P.ADMIN },
      { key: 'mod', name: 'Mod', color: 0x3ba55d, hoist: true, perms: P.KICK | P.BAN | P.MANAGE_MSG | P.MUTE | P.MOVE | P.TIMEOUT | P.NICK | P.VIEW | P.SEND | P.CONNECT | P.SPEAK },
      { key: 'vip', name: 'VIP', color: 0xf1c40f, hoist: true },
      { key: 'sub', name: 'Subscriber', color: 0x9b59b6, hoist: true },
      { key: 'creator', name: 'Clip Creator', color: 0x1abc9c },
      { key: 'dj', name: 'DJ', color: 0xe91e63 },
      ...(o.ranks ? RANKS.map(([r, c]) => ({ key: 'rank_' + r, name: r, color: c })) : []),
      { key: 'live', name: 'Live Pings', color: 0xe74c3c, mention: true },
      { key: 'events', name: 'Event Pings', color: 0x3498db, mention: true },
      { key: 'member', name: 'Member', color: 0x95a5a6 },
    ],
    // ro = read-only for everyone except mods; staff = only mods can see
    cats: [
      { name: '📌 START HERE', ch: [
        { name: 'welcome', ro: true, topic: 'Start here', post: `# Welcome to ${n}! 👋\nGlad you're here.${live}\n\n**Get started**\n1. Read <#rules>\n2. Grab your roles in <#roles>\n3. Say hi in <#general>` },
        { name: 'rules', ro: true, topic: 'Read before chatting', post: `# 📜 Rules\n**1.** Be respectful. No harassment, hate speech or slurs.\n**2.** No spam, self-promo or DM advertising (share your stuff in <#self-promo>).\n**3.** Keep it safe for work. No NSFW.\n**4.** Use the right channels.\n**5.** No cheats, account selling or boosting talk.\n**6.** Don't share personal info — yours or anyone else's.\n**7.** Listen to the mods. Follow Discord's Terms of Service.\n\nBreaking the rules gets a warning, timeout or ban.` },
        { name: 'announcements', ro: true, news: true, topic: 'News and updates' },
        { name: 'roles', ro: true, topic: 'Pick your roles', post: `# 🎭 Roles\n**Pings**\n🔴 **Live Pings** — get pinged when the stream goes live\n📅 **Event Pings** — community games, giveaways, tournaments\n${o.ranks ? '\n**Rank**\nIron · Bronze · Silver · Gold · Platinum · Diamond · Ascendant · Immortal · Radiant\n' : ''}\nAsk a mod, or turn on **Server Settings → Onboarding** so people can pick these themselves when they join.` },
      ] },
      { name: '🔴 STREAM', ch: [
        { name: 'going-live', ro: true, news: true, topic: 'Stream alerts' + (o.liveUrl ? ' · ' + o.liveUrl : '') },
        { name: 'stream-chat', topic: 'Chat while the stream is on' },
        { name: 'clips', topic: 'Best moments from stream — post the link + timestamp' },
        { name: 'suggestions', topic: 'Ideas for streams, videos and the server' },
      ] },
      { name: '💬 COMMUNITY', ch: [
        { name: 'general', topic: 'Talk about anything' },
        { name: 'memes', topic: 'Memes only' },
        { name: 'media', topic: 'Pics, setups, pets' },
        { name: 'self-promo', topic: 'Share your own stuff here — and only here' },
      ] },
      { name: '🎮 GAMING', ch: [
        { name: 'looking-for-group', topic: 'Find people to play with: game, rank, region, mic?' },
        { name: 'valorant', topic: 'Valorant talk, patches, agents' },
        { name: 'tips-and-lineups', topic: 'Lineups, setups and guides' },
        { name: 'clip-review', topic: 'Post your gameplay for feedback' },
        { name: 'other-games', topic: 'Everything that isn\'t Valorant' },
      ] },
      { name: '🎵 MUSIC', ch: [
        { name: 'music-requests', topic: 'Music bot commands go here — keeps other channels clean', post: `# 🎵 Music\nJoin **Music Lounge** and use the music bot's commands here.\n\n**DJ** role: can skip, stop and manage the queue.\nNo earrape, keep it chill. Share finds in <#song-share>.` },
        { name: 'song-share', topic: 'Post songs you love — Spotify, YouTube, SoundCloud links' },
        { name: 'stream-playlist', topic: 'Songs from stream and what\'s playing' },
        { name: 'Music Lounge', voice: true },
      ] },
      { name: '🔊 VOICE', ch: [
        { name: 'Lounge', voice: true }, { name: 'Duo', voice: true, limit: 2 }, { name: 'Squad 1', voice: true, limit: 5 },
        { name: 'Squad 2', voice: true, limit: 5 }, { name: 'Watch Party', voice: true }, { name: 'AFK', voice: true },
      ] },
      { name: '🛡️ STAFF', staff: true, ch: [
        { name: 'mod-chat', topic: 'Mods only' },
        { name: 'mod-log', topic: 'Warnings, timeouts and bans — write down what happened' },
        { name: 'Staff VC', voice: true },
      ] },
    ],
  };
}

async function build(token, guildId, o, log) {
  const t = (m, p, b) => api(token, m, p, b), g = guildId, everyone = g;
  const pl = plan(o);
  if (o.rename) { await t('PATCH', `/guilds/${g}`, { name: o.name }); log('Renamed the server to ' + o.name); }
  // clean a brand-new server's default channels
  const existing = await t('GET', `/guilds/${g}/channels`);
  if (o.clean) {
    const DEF = ['general', 'text channels', 'voice channels', 'general ', 'Text Channels', 'Voice Channels'];
    for (const c of existing) if (DEF.includes(c.name) || DEF.includes((c.name || '').toLowerCase())) { await t('DELETE', `/channels/${c.id}`).catch(() => {}); }
    log('Removed the default channels');
  }
  // roles (created lowest first so the list ends up in this order, Streamer on top)
  const have = await t('GET', `/guilds/${g}/roles`), R = {};
  for (const r of pl.roles.slice().reverse()) {
    const old = have.find(x => x.name === r.name);
    R[r.key] = old ? old.id : (await t('POST', `/guilds/${g}/roles`, { name: r.name, color: r.color, hoist: !!r.hoist, mentionable: !!r.mention, permissions: S(r.perms || 0n) })).id;
  }
  log('Roles: ' + pl.roles.length);
  const roNo = [{ id: everyone, type: 0, deny: S(P.SEND | P.THREADS), allow: S(P.VIEW | P.REACT) }, { id: R.mod, type: 0, allow: S(P.SEND), deny: '0' }];
  const staff = [{ id: everyone, type: 0, deny: S(P.VIEW), allow: '0' }, { id: R.mod, type: 0, allow: S(P.VIEW | P.SEND | P.CONNECT | P.SPEAK), deny: '0' }];
  const ids = {}, posts = [];
  let pos = 0;
  for (const cat of pl.cats) {
    const c = await t('POST', `/guilds/${g}/channels`, { name: cat.name, type: 4, position: pos++, permission_overwrites: cat.staff ? staff : [] });
    for (const ch of cat.ch) {
      const body = { name: ch.name, parent_id: c.id, position: pos++ };
      if (ch.voice) { body.type = 2; if (ch.limit) body.user_limit = ch.limit; if (ch.name === 'AFK') body.permission_overwrites = [{ id: everyone, type: 0, deny: S(P.SPEAK), allow: '0' }]; }
      else { body.type = 0; if (ch.topic) body.topic = ch.topic; if (ch.ro) body.permission_overwrites = roNo; if (ch.name === 'self-promo' || ch.name === 'clips') body.rate_limit_per_user = 60; }
      if (cat.staff) body.permission_overwrites = staff;
      let made;
      try { made = await t('POST', `/guilds/${g}/channels`, ch.news ? { ...body, type: 5 } : body); }
      catch (e) { if (ch.news) made = await t('POST', `/guilds/${g}/channels`, body); else throw e; } // announcement channels need Community on
      ids[ch.name] = made.id;
      if (ch.post) posts.push([made.id, ch.post]);
    }
    log('Made ' + cat.name);
  }
  for (const [cid, text] of posts) {
    const content = text.replace(/<#([a-z-]+)>/g, (m, k) => ids[k] ? `<#${ids[k]}>` : '#' + k);
    await t('POST', `/channels/${cid}/messages`, { content, allowed_mentions: { parse: [] } });
  }
  log('Posted welcome, rules and roles messages');
  // AFK channel + system messages into #general
  await t('PATCH', `/guilds/${g}`, { afk_channel_id: ids.AFK, afk_timeout: 900, system_channel_id: ids.general, default_message_notifications: 1 }).catch(() => {});
  return { channels: Object.keys(ids).length, roles: pl.roles.length, welcome: ids.welcome };
}

const botIdFromToken = tok => { try { return Buffer.from(String(tok).split('.')[0], 'base64').toString('utf8'); } catch { return ''; } };

async function handle(req, res, p, { json, readBody, over, ip }) {
    if (!p.startsWith('/api/server-builder/') || req.method !== 'POST') return false;
    if (over('sbuild', ip, 20, 60e3)) return json(429, { error: 'Too many tries — wait a minute' }), true;
    let b; try { b = JSON.parse(await readBody(req, 4e3)); } catch { return json(400, { error: 'Bad request' }), true; }
    const token = String(b.token || '').trim();
    if (!/^[\w-]{20,}\.[\w-]{4,}\.[\w-]{20,}$/.test(token)) return json(400, { error: "That doesn't look like a bot token — Discord Developer Portal → your app → Bot → Reset Token → Copy" }), true;
    try {
      if (p === '/api/server-builder/guilds') {
        const me = await api(token, 'GET', '/users/@me');
        const gs = await api(token, 'GET', '/users/@me/guilds');
        return json(200, { bot: me.username, id: me.id, guilds: gs.map(x => ({ id: x.id, name: x.name })) }), true;
      }
      if (p === '/api/server-builder/build') {
        const gid = String(b.guildId || '');
        if (!/^\d{5,25}$/.test(gid)) return json(400, { error: 'Pick a server' }), true;
        const name = String(b.name || '').trim().slice(0, 90) || 'My Community';
        const liveUrl = /^https:\/\/[\w.-]+\/[\w./?=&%-]*$/.test(String(b.liveUrl || '')) ? String(b.liveUrl) : '';
        const steps = [];
        const out = await build(token, gid, { name, liveUrl, rename: !!b.rename, clean: b.clean !== false, ranks: b.ranks !== false }, m => steps.push(m));
        return json(200, { ok: true, steps, ...out, url: `https://discord.com/channels/${gid}/${out.welcome || ''}` }), true;
      }
    } catch (e) { return json(200, { error: e.message }), true; }
    return json(404, { error: 'Not found' }), true;
}
module.exports = { handle, plan, botIdFromToken };
