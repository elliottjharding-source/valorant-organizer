'use strict';
// Promotion engine for the Discord bot. Everything here posts into YOUR server (and, through Discord's built-in
// "follow announcements" feature, into partner servers that chose to follow). It never posts into servers on its own.
//   • auto event ads at 7 days / 3 days / 1 day / 1 hour before the start
//   • signup milestones (25 / 50 / 75 / 100% of the slots)
//   • a weekly digest (upcoming matches, latest results, pick'em leaders)
//   • giveaways (button to enter, random winners, reroll)
//   • referral tracking with personal invite links, a recruiter leaderboard and a Recruiter role
//   • crossposting to follower servers when the announcement channel is an Announcement channel
// Guard rails: a daily cap on automatic posts, each milestone sent once, no automatic @everyone.
const crypto = require('crypto');

const DEFAULT_CFG = { auto: true, signups: true, weekly: true, crosspost: true, maxPerDay: 4 };
const MILESTONES = [['d7', 7 * 24 * 3600e3, '📅 One week to go'], ['d3', 3 * 24 * 3600e3, '⏳ 3 days left'], ['d1', 24 * 3600e3, '🚨 Tomorrow'], ['h1', 3600e3, '🔴 Starting in 1 hour']];
const WINDOW = 6 * 3600e3; // a milestone only fires within 6 hours after it becomes due (never a late flood)
const REF_ROLE_AT = 5;     // invites needed for the Recruiter role

function createPromo(c) {
  const { bot, box, linkRow, VT } = c;
  const S = () => { const st = c.store(); st.promo = st.promo || {}; const p = st.promo; p.cfg = p.cfg || {}; p.sent = p.sent || {}; p.daily = p.daily || { day: '', n: 0 }; p.giveaways = p.giveaways || {}; p.refs = p.refs || { users: {}, uses: {}, lastPoll: 0 }; return p; };
  const cfg = () => ({ ...DEFAULT_CFG, ...S().cfg });
  const dayKey = () => new Date().toISOString().slice(0, 10);
  const tname = (t, id) => ((t.teams || []).find(x => x.id === id) || {}).name || 'TBD';
  const pubT = () => { const db = c.getDb(); return (db.tournaments || []).find(x => !x.archived) || (db.tournaments || [])[0] || null; };
  const startMs = t => { if (!t.startDate || !VT) return 0; const v = VT.parseTz(t.startDate, VT.okTz(t.tz || VT.DEF_TZ)); return isNaN(v) ? 0 : v; };

  // ---- posting ----
  const typeCache = {}; const forgetTypes = () => { for (const k of Object.keys(typeCache)) delete typeCache[k]; };
  async function isAnnouncement(ch) { const hit = typeCache[ch]; if (hit && Date.now() - hit.at < 600e3) return hit.v; let v = false; try { v = (await bot('GET', `/channels/${ch}`)).type === 5; } catch {} typeCache[ch] = { at: Date.now(), v }; return v; }
  async function post(ch, payload, o = {}) {
    const msg = await bot('POST', `/channels/${ch}/messages`, payload);
    if (o.crosspost !== false && cfg().crosspost && msg && msg.id && await isAnnouncement(ch)) { try { await bot('POST', `/channels/${ch}/messages/${msg.id}/crosspost`); } catch {} }
    return msg;
  }
  function allow() { const d = S().daily, k = dayKey(); if (d.day !== k) { d.day = k; d.n = 0; } return d.n < cfg().maxPerDay; }
  const spend = () => { const d = S().daily; if (d.day !== dayKey()) { d.day = dayKey(); d.n = 0; } d.n++; };

  // ---- the event ad embed (also used by the admin "Post event ad" button) ----
  async function eventAd(t, headline, o = {}) {
    const db = c.getDb(), ts = Math.floor(startMs(t) / 1000), taken = (t.players || []).length + (db.signups || []).filter(x => x.tid === t.id).length, base = c.publicBase();
    const desc = String(t.description || VT.autoDescription(t) || '').replace(/\s+/g, ' ').slice(0, 420);
    const fields = [{ name: '🎮 Format', value: `${VT.FORMATS[VT.fmtOf(t)]} · BO${t.bo}`, inline: true }, { name: '👥 Players', value: `${taken}/${t.maxPlayers || 50} signed up`, inline: true }];
    if (ts > 0) fields.unshift({ name: '📅 When', value: `<t:${ts}:F>\n<t:${ts}:R>`, inline: false });
    const pz = String(t.prizes || '').split('\n')[0].trim(); if (pz) fields.push({ name: '🏆 Prizes', value: pz.slice(0, 200), inline: false });
    const emb = { title: headline || `🔥 ${t.name}: ${t.signupsOpen ? 'signups are OPEN' : 'starting soon'}`, description: `**Free to enter · OCE only · solo, duo, trio or full stack**\n${desc}`, color: 0xff4655, fields, footer: { text: 'Free to enter · Not endorsed by Riot Games' } };
    const banner = c.absUrl('/art/ad-banner.png'); if (banner) emb.image = { url: banner };
    const btns = []; if (base) btns.push(['Sign up', base + '/#signup']); if (/^https?:/.test(t.stream || '')) btns.push(['Watch live', t.stream]); const inv = c.invite(); if (inv) btns.push(['Join Discord', inv]);
    const ping = o.ping === 'everyone' ? '@everyone' : o.ping === 'here' ? '@here' : undefined;
    return { content: ping, embeds: [emb], components: btns.length ? [linkRow(btns)] : [], allowed_mentions: ping ? { parse: [o.ping] } : { parse: [] } };
  }

  // ---- scheduler ----
  async function milestoneTick() {
    if (!cfg().auto) return; const t = pubT(); if (!t) return; const st = startMs(t); if (!st) return; const left = st - Date.now(), p = S();
    for (const [key, ms, head] of MILESTONES) {
      const id = `ms:${t.id}:${key}`; if (p.sent[id] || left > ms || left <= ms - WINDOW) continue;
      if (!allow()) return; p.sent[id] = Date.now(); spend(); c.save();
      try { const ch = await c.announceChannelId(); await post(ch, await eventAd(t, `${head}: ${t.name}`)); } catch {}
      return; // at most one milestone per tick
    }
  }
  async function signupMilestone(t) {
    if (!cfg().signups || !t || !VT) return; const db = c.getDb(), max = t.maxPlayers || 50, n = (t.players || []).length + (db.signups || []).filter(x => x.tid === t.id).length, pct = n / max * 100, p = S();
    for (const m of [100, 75, 50, 25]) { if (pct < m) continue; const id = `su:${t.id}:${m}`; if (p.sent[id]) break; // only the highest newly reached step; lower ones are marked so they never fire later
      for (const x of [25, 50, 75, 100]) if (x <= m) p.sent[`su:${t.id}:${x}`] = p.sent[`su:${t.id}:${x}`] || Date.now(); c.save();
      if (m === 25 && max < 8) break; if (!allow()) break; spend(); c.save();
      try { const ch = await c.announceChannelId(), base = c.publicBase(); await post(ch, { embeds: [box(m >= 100 ? `Every slot is taken. ${t.waitlist === false ? 'Signups are closed.' : 'Join the **waitlist** in case someone drops out.'}` : `**${n}/${max}** slots filled. Grab yours before they're gone.`, { title: m >= 100 ? `✅ ${t.name} is FULL` : `🔥 ${t.name}: ${m}% of the slots are taken`, color: m >= 100 ? 0x3ddc97 : 0xf5b942, footer: 'Free to enter · OCE only' })], components: base ? [linkRow([['Sign up', base + '/#signup']])] : [] }); } catch {}
      break; }
  }
  function localParts(tz) { const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', hour12: false, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()), g = k => (f.find(x => x.type === k) || {}).value; return { wd: g('weekday'), hour: +g('hour') % 24, ymd: `${g('year')}-${g('month')}-${g('day')}` }; }
  const weekKey = ymd => { const d = new Date(ymd + 'T00:00:00Z'), day = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - day); return d.toISOString().slice(0, 10); };
  async function weeklyDigest(force) {
    if (!force && !cfg().weekly) return; const t = pubT(); if (!t || !VT) return; const tz = VT.okTz(t.tz || VT.DEF_TZ), lp = localParts(tz), p = S(), id = `wk:${t.id}:${weekKey(lp.ymd)}`;
    if (!force && (lp.wd !== 'Mon' || lp.hour < 9 || p.sent[id])) return; if (!force && !allow()) return;
    const up = (t.matches || []).filter(m => m.a && m.b && !m.winner && !m.bye).sort((x, y) => (x.time || '9').localeCompare(y.time || '9')).slice(0, 5), done = (t.matches || []).filter(m => m.winner && !m.bye && m.a && m.b).slice(-3).reverse();
    const pk = Object.values((c.getDb().pickem || {})[t.id] || {}).map(e => { let pts = 0; for (const m of t.matches || []) if (m.winner && e.picks[m.id] === m.winner) pts++; return { name: e.name, pts }; }).sort((a, b) => b.pts - a.pts).slice(0, 3);
    const fields = []; if (up.length) fields.push({ name: '📅 Coming up', value: up.map(m => { const at = m.time ? Math.floor(VT.parseTz(m.time, tz) / 1000) : 0; return `**${tname(t, m.a)} vs ${tname(t, m.b)}** · ${VT.mname(t, m)}${at ? ` · <t:${at}:f>` : ''}`; }).join('\n') });
    if (done.length) fields.push({ name: '✅ Latest results', value: done.map(m => `**${tname(t, m.a)} ${m.sa}–${m.sb} ${tname(t, m.b)}**`).join('\n') });
    if (pk.length && pk[0].pts > 0) fields.push({ name: "🔮 Pick'em leaders", value: pk.map((r, i) => `${['🥇', '🥈', '🥉'][i]} ${r.name} · ${r.pts}`).join('\n') });
    if (!fields.length) return; if (!force) { p.sent[id] = Date.now(); spend(); c.save(); }
    const base = c.publicBase(), ch = await c.announceChannelId();
    await post(ch, { embeds: [{ title: `🗓 ${t.name}: this week`, color: 0xff4655, fields, footer: { text: 'Free to enter · Not endorsed by Riot Games' } }], components: base ? [linkRow([['Open the site', base + '/']])] : [] });
  }

  // ---- giveaways ----
  async function giveawayCreate({ prize, hours, winners }) {
    const h = Math.max(0.0003, Math.min(24 * 30, +hours || 24)), w = Math.max(1, Math.min(10, +winners || 1)), id = crypto.randomBytes(4).toString('hex'), endsAt = Date.now() + h * 3600e3, ch = await c.announceChannelId();
    const gw = { id, ch, prize: String(prize || 'A prize').slice(0, 120), winners: w, endsAt, entrants: [], ended: false, msg: '' };
    const msg = await post(ch, { embeds: [giveawayEmbed(gw)], components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Enter giveaway', emoji: { name: '🎉' }, custom_id: 'gw:enter:' + id }] }] });
    gw.msg = msg.id; S().giveaways[id] = gw; c.save(); return gw;
  }
  const giveawayEmbed = gw => box(`**Prize:** ${gw.prize}\n**Winners:** ${gw.winners}\n**Ends:** <t:${Math.floor(gw.endsAt / 1000)}:R>\n**Entries:** ${gw.entrants.length}\n\nClick the button to enter. Must be in the server.`, { title: gw.ended ? '🎉 Giveaway ended' : '🎉 GIVEAWAY', color: gw.ended ? 0x8fa3b5 : 0xffd75a, footer: 'Free to enter · one entry per person' });
  function giveawayEnter(id, uid) {
    const gw = S().giveaways[id]; if (!gw) return { ok: false, msg: 'This giveaway no longer exists.' }; if (gw.ended || Date.now() > gw.endsAt) return { ok: false, msg: 'This giveaway has ended.' };
    if (gw.entrants.includes(uid)) return { ok: true, msg: "You're already in. Good luck!" }; gw.entrants.push(uid); c.save(); return { ok: true, msg: "🎉 You're in! Good luck." };
  }
  function pick(list, n) { const a = [...list], out = []; while (a.length && out.length < n) out.push(a.splice(crypto.randomInt(a.length), 1)[0]); return out; }
  async function giveawayEnd(id, reroll) {
    const gw = S().giveaways[id]; if (!gw) throw new Error('No such giveaway.'); const win = pick(gw.entrants, gw.winners); gw.ended = true; gw.winnersList = win; c.save();
    try { await bot('PATCH', `/channels/${gw.ch}/messages/${gw.msg}`, { embeds: [giveawayEmbed(gw)], components: [] }); } catch {}
    await post(gw.ch, { content: win.length ? win.map(u => `<@${u}>`).join(' ') : undefined, embeds: [box(win.length ? `Congratulations ${win.map(u => `<@${u}>`).join(', ')}! You won **${gw.prize}**. An organiser will message you to arrange it.` : `Nobody entered, so there is no winner for **${gw.prize}**.`, { title: reroll ? '🎉 New winner' : '🎉 Giveaway winners', color: 0xffd75a })], allowed_mentions: { users: win } }, { crosspost: false });
    return gw;
  }
  async function giveawayTick() { for (const gw of Object.values(S().giveaways)) if (!gw.ended && Date.now() >= gw.endsAt) { try { await giveawayEnd(gw.id); } catch {} } }

  // ---- referrals ----
  async function personalInvite(uid, name) {
    const r = S().refs; if (r.users[uid]) return 'https://discord.gg/' + r.users[uid].code;
    const ch = c.eff().inviteChannel || await c.announceChannelId(), inv = await bot('POST', `/channels/${ch}/invites`, { max_age: 0, max_uses: 0, unique: true });
    r.users[uid] = { code: inv.code, name: String(name || 'member').slice(0, 40), uses: 0 }; r.uses[inv.code] = 0; c.save(); return 'https://discord.gg/' + inv.code;
  }
  async function pollInvites() {
    const r = S().refs; if (!Object.keys(r.users).length || Date.now() - (r.lastPoll || 0) < 150e3) return; r.lastPoll = Date.now();
    let list = []; try { list = (await bot('GET', `/guilds/${c.eff().guildId}/invites`)) || []; } catch { return; }
    const byCode = Object.fromEntries(list.map(i => [i.code, i.uses || 0]));
    for (const [uid, u] of Object.entries(r.users)) {
      if (byCode[u.code] == null) continue; const prev = r.uses[u.code] || 0, now = byCode[u.code], d = now - prev; r.uses[u.code] = now; if (d <= 0) continue; u.uses += d;
      if (u.uses >= REF_ROLE_AT && !u.rewarded) { u.rewarded = true; const role = c.store().setup && c.store().setup.roles && c.store().setup.roles.recruiter; if (role) { try { await bot('PUT', `/guilds/${c.eff().guildId}/members/${uid}/roles/${role}`); } catch {} }
        try { const ch = await c.announceChannelId(); await post(ch, { content: `<@${uid}>`, embeds: [box(`<@${uid}> has brought **${u.uses}** people to the server and earned the **Recruiter** role. Thank you!`, { title: '🏅 New recruiter', color: 0xf5b942 })], allowed_mentions: { users: [uid] } }, { crosspost: false }); } catch {} }
    }
    c.save();
  }
  const board = () => Object.entries(S().refs.users).map(([uid, u]) => ({ uid, name: u.name, uses: u.uses })).sort((a, b) => b.uses - a.uses).slice(0, 10);

  async function tick() { if (!c.enabled()) return; try { await giveawayTick(); await milestoneTick(); await weeklyDigest(false); await pollInvites(); } catch {} }
  const status = () => ({ cfg: cfg(), sentToday: S().daily.day === dayKey() ? S().daily.n : 0, giveaways: Object.values(S().giveaways).sort((a, b) => b.endsAt - a.endsAt).slice(0, 10).map(g => ({ id: g.id, prize: g.prize, winners: g.winners, endsAt: g.endsAt, ended: g.ended, entries: g.entrants.length, winnersList: g.winnersList || [] })), recruiters: board() });
  function setConfig(b) { const p = S(); for (const k of ['auto', 'signups', 'weekly', 'crosspost']) if (b[k] !== undefined) p.cfg[k] = !!b[k]; if (b.maxPerDay !== undefined) p.cfg.maxPerDay = Math.max(1, Math.min(12, +b.maxPerDay || 4)); c.save(); return cfg(); }
  return { tick, eventAd, post, signupMilestone, weeklyDigest, giveawayCreate, giveawayEnter, giveawayEnd, personalInvite, pollInvites, board, status, setConfig, isAnnouncement, forgetTypes };
}
module.exports = { createPromo, MILESTONES, REF_ROLE_AT };
