'use strict';
const KEY = 'valo-organizer-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const ALL_MAPS = ['Abyss', 'Ascent', 'Bind', 'Breeze', 'Corrode', 'Fracture', 'Haven', 'Icebox', 'Lotus', 'Pearl', 'Split', 'Sunset'];
const DEFAULT_POOL = ['Abyss', 'Ascent', 'Bind', 'Haven', 'Lotus', 'Split', 'Sunset'];

const D = window.desk || null;
let S = (() => { try { const raw = (D && D.loadData()) || localStorage.getItem(KEY); const s = JSON.parse(raw); if (s && s.list) return s; } catch {} return { list: [], cur: null, tab: 'teams', allMaps: ALL_MAPS.slice() }; })();
if (window.__locked) throw new Error('locked');
S.allMaps = S.allMaps || ALL_MAPS.slice();
S.tab = S.tab || 'overview';
S.list.forEach(t => { t.players = t.players || []; t.maxPlayers = t.maxPlayers ?? 50; t.pool = t.pool || DEFAULT_POOL.slice();
  if (!t.players.length) t.teams.forEach(tm => String(tm.players || '').split('\n').map(x => x.trim()).filter(Boolean).forEach(r => t.players.push({ id: uid(), riotId: r, discord: '', rank: 'Unranked', role: 'Flex', agent: '', teamId: tm.id })));
  t.teams.forEach(tm => { tm.players = ''; }); });
S.obs = S.obs || { host: 'localhost', port: 4455, password: '', auto: true, record: true, gameScene: '', breakScene: '', autoconnect: false };
async function dBuildRun(rebuild) { dResult = (rebuild ? 'Rebuilding' : 'Building') + '… this takes a few seconds'; render(); try { const r = await api('/api/admin/discord/build', { method: 'POST', body: JSON.stringify({ gate: !!($('#dgate') && $('#dgate').checked), rebuild }) }); dResult = `Server ${rebuild ? 'rebuilt' : 'ready'}.\nCreated: ${r.made.length ? r.made.join(', ') : 'nothing new'}\n${rebuild ? 'Updated: ' + r.patched.length + ' roles/channels' + (r.reordered ? ' (channels reordered)' : '') : 'Already existed: ' + r.reused.length}\nMessages posted: ${r.posted.length ? r.posted.join(', ') : 'none needed'}\nBot About Me: ${r.botDescription}${r.notes.length ? '\n' + r.notes.join('\n') : ''}\n\nVerified role id: ${r.verifiedRole}\nThe site now uses it automatically (no Render change needed).`; dcfg = null; } catch (e) { dResult = 'Failed: ' + e.message + (/403|Missing/.test(e.message) ? '\n(Give the bot role Administrator or Manage Roles + Manage Channels, and put it above the roles it manages.)' : ''); } render(); }
let storageInfo = null;
async function checkStorage() { try { storageInfo = await D.storage(); render(); } catch {} }
const storageBanner = () => (storageInfo && storageInfo.persistent === 'no' ? `<div class="card" style="border-color:var(--amb)"><b style="color:var(--amb)">⚠ The server is storing data on temporary storage.</b> <span class="mut">Tournaments and — especially — <b>signups are lost whenever the server restarts or redeploys</b> (${storageInfo.render ? 'Render free plan: no persistent disk is attached' : 'no separate disk/volume is mounted at ' + esc(storageInfo.dataDir)}). Your tournaments are mirrored in this browser, but signups are not. To fix it, attach a persistent disk and set <span class="code">DATA_DIR</span> to its mount path (see the README, “Data safety”).</span></div>` : '');
let vetoStore = {}, cvMsg = {};
async function syncCheckins() {
  try {
    const map = await api('/api/admin/checkins'); let changed = false;
    for (const t of S.list) for (const p of t.players) { const ts = p.token && map[p.token]; if (ts && p.checkedIn !== ts) { p.checkedIn = ts; changed = true; } }
    if (changed) { const a = document.activeElement; if (!(a && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) render(); else save(); }
  } catch {}
}
async function syncProfiles() {
  try {
    const map = await api('/api/admin/profiles'); let changed = false;
    for (const t of S.list) for (const p of t.players) { const pr = p.token && map[p.token]; if (!pr) continue; for (const k of ['role', 'agent', 'proof', 'card']) if (pr[k] !== undefined && p[k] !== pr[k]) { p[k] = pr[k]; changed = true; } }
    if (changed) { const a = document.activeElement; if (!(a && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) render(); else save(); }
  } catch {}
}
let subsList = [];
async function loadSubs() { try { const l = await api('/api/admin/veto-subs'); if (JSON.stringify(l) !== JSON.stringify(subsList)) { subsList = l; if (S.tab === 'players') render(); } } catch {} }
setInterval(() => { if (!document.hidden) { syncCheckins(); syncProfiles(); loadSubs(); } }, 20000);
async function cvNotify(mid) {
  save(); await new Promise(r => setTimeout(r, 800));
  try { const r = await api('/api/admin/discord/veto-notify', { method: 'POST', body: JSON.stringify({ mid }) });
    cvMsg[mid] = r.dms.map(d => `${d.ok ? '✓' : '✗'} ${d.team}: ${d.ok ? 'DM sent to ' + d.to : (d.to ? d.to + ' — ' : '') + d.why}`).join('\n') + '\n✓ Public link posted in the server channel'; }
  catch (e) { cvMsg[mid] = '✗ ' + e.message; }
  render();
}
async function syncVetos() {
  try {
    vetoStore = await api('/api/admin/vetos'); let changed = false;
    for (const t of S.list) for (const m of t.matches) { const e = vetoStore[m.id]; if (!e || m.manualVeto) continue; const v = { pool: e.pool, steps: e.steps.map(x => ({ ...x })) }; if (JSON.stringify(m.veto) !== JSON.stringify(v)) { m.veto = v; changed = true; } }
    if (changed || (S.tab === 'matches') ) { const a = document.activeElement; if (!(a && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) render(); }
  } catch {}
}
setInterval(() => { if (!document.hidden && (modal || S.tab === 'bracket')) syncVetos(); }, 8000);
let dcfg = null, dResult = '', dTk = null, dPr = null;
function loadPromo() { api('/api/admin/discord/promo').then(r => { dPr = r; if (S.tab === 'discord') render(); }).catch(() => { dPr = { cfg: {}, giveaways: [], recruiters: [] }; }); }
function loadTk() { api('/api/admin/discord/tickets').then(r => { dTk = r; if (S.tab === 'discord') render(); }).catch(() => { dTk = { list: [], panel: null }; }); }
function loadDcfg() { api('/api/admin/discord/config').then(c => { dcfg = c; if (S.tab === 'discord') render(); }).catch(e => { dcfg = { enabled: false, set: {}, redirectUrl: '', interactionsUrl: '', botInviteUrl: '', error: e.message }; if (S.tab === 'discord') render(); }); }
let pmodal = null, statSort = 'acs'; const sel = new Set();
let modal = null; // open match id
const save = () => { const j = JSON.stringify({ ...S, tab: undefined }); try { D ? D.saveData(j) : localStorage.setItem(KEY, j); } catch {} schedulePush(); };
let hostInfo = null;
S.site = S.site || { url: '', key: '', auto: true };
let pending = [], pushTimer = null;
const setSync = txt => { const el = $('#sync'); if (el) el.textContent = txt; };
const base = () => S.site.url.trim().replace(/\/+$/, '');
const members = (t, tm) => t.players.filter(p => p.teamId === tm.id);
const pubState = () => ({ tournaments: S.list.map(t => ({ id: t.id, name: t.name, bo: t.bo, finalsBo: t.finalsBo, signupsOpen: !!t.signupsOpen, requireDiscord: !!t.requireDiscord, requireRulesAccept: !!t.requireRulesAccept, format: VT.fmtOf(t), swissRounds: t.swissRounds || 0, groupCount: t.groupCount || 0, maxTeams: t.maxTeams ?? 16, maxPlayers: t.maxPlayers ?? 50, tz: t.tz || VT.DEF_TZ, rules: t.rules || '', prizes: t.prizes || '', news: (t.news || []).slice(0, 20), sponsors: t.sponsors || [], waitlist: t.waitlist !== false, checkin: { from: t.checkinFrom ? VT.parseTz(t.checkinFrom, t.tz) || 0 : 0, to: t.checkinTo ? VT.parseTz(t.checkinTo, t.tz) || 0 : 0 }, stream: t.stream || '', archived: !!t.archived, championName: (() => { const c = VT.champion(t); return c ? VT.teamName(t, c) : ''; })(), description: t.description || '', startDate: t.startDate || '', publicCodes: !!t.publicCodes, pool: t.pool,
  players: t.players.map(p => ({ id: p.id, riotId: p.riotId, rank: p.verifiedRank || p.rank, role: p.role, agent: p.agent || '', card: p.card || '', party: p.party || '', teamId: p.teamId })),
  scene: t.scene || 'auto', scenePlayer: t.scenePlayer || '', payouts: t.payouts || [], casters: t.casters || '', theme: t.theme || 'default', brandA: t.brandA || '', brandB: t.brandB || '', lowerThird: t.lowerThird || {}, sound: !!t.sound, ticker: t.ticker || '', featured: t.featured || '',
  teams: t.teams.map(x => ({ id: x.id, name: x.name, logo: x.logo || '', color: x.color || '', players: members(t, x).map(p => p.riotId).join('\n') })),
  matches: t.matches.map(m => ({ id: m.id, r: m.r, i: m.i, grp: m.grp || 0, br: m.br || 'W', rd: m.rd || 0, name: m.name || '', dead: !!m.dead, skip: !!m.skip, reset: !!m.reset, seed: !!m.seed, ff: !!m.ff, a: m.a, b: m.b, sa: m.sa, sb: m.sb, winner: m.winner, bye: m.bye, live: !!m.live, time: m.time, vod: m.vod || '', code: m.code, cur: m.cur || null, stats: m.stats || {}, veto: m.veto && { steps: m.veto.steps } })) })) });
const api = (path, opt = {}) => fetch(base() + path, { ...opt, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.site.key.trim() } }).then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status); return r.json(); });
// lastPub: what the public site already has. Automatic syncs skip when nothing public changed; on failure they retry.
let lastPub = null, pubFails = 0;
async function pushNow(auto) { if (!S.site.url || (!S.site.key && !S.site.local)) return auto ? undefined : toast('Set website URL + key in Settings'); const body = JSON.stringify(pubState()); if (auto && body === lastPub) return; setSync('⟳ syncing'); try { await api('/api/state', { method: 'PUT', body }); lastPub = body; pubFails = 0; setSync('● site synced ' + new Date().toLocaleTimeString()); } catch (e) { pubFails++; setSync('✕ sync failed: ' + e.message + ' — retrying'); clearTimeout(pushTimer); pushTimer = setTimeout(() => pushNow(true), Math.min(60, 5 * 2 ** (pubFails - 1)) * 1000); } }
function schedulePush() { if (!S.site.auto || !S.site.url || (!S.site.key && !S.site.local)) return; if (pubFails) return; /* a retry is already waiting */ clearTimeout(pushTimer); pushTimer = setTimeout(() => pushNow(true), 1200); }
const cur = () => S.list.find(t => t.id === S.cur);
const toast = msg => { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 1400); };
const copy = async txt => { try { await navigator.clipboard.writeText(txt); toast('Copied'); } catch { toast('Copy failed'); } };

// ---------- bracket logic ----------
const roundsOf = t => VT.rcount(t);
const boOf = (t, m) => VT.boOf(t, m);
const teamOf = (t, id) => t.teams.find(x => x.id === id);
const roundName = (t, m) => VT.mname(t, m);
const label = (t, m, s) => VT.slot(t, m, s);
const generate = t => VT.generate(t);
const recompute = t => VT.recompute(t);
const status = (t, m) => m.winner ? (m.bye ? 'bye' : 'done') : (m.a && m.b ? 'live' : 'tbd');

// ---------- veto logic ----------
function vetoPlan(n, bo) {
  // bans A,B, then alternating picks (bo-1 of them, each followed by the other team choosing a side), any remaining bans, then the decider.
  // Always uses exactly n maps; for a pool too small for the series it keeps as many picks as fit.
  const A = 'a', B = 'b', picks = Math.max(0, Math.min(bo - 1, n - 1)), bans = Math.max(0, n - picks - 1), open = Math.min(bans, 2), steps = [];
  const ban = team => ({ act: 'ban', team, map: null, sideTeam: null, side: null }), pick = team => ({ act: 'pick', team, map: null, sideTeam: team === A ? B : A, side: null });
  for (let k = 0; k < open; k++) steps.push(ban(k % 2 ? B : A));
  for (let k = 0; k < picks; k++) steps.push(pick(k % 2 ? B : A));
  for (let k = 0; k < bans - open; k++) steps.push(ban(k % 2 ? B : A));
  steps.push({ act: 'decider', team: null, map: null, sideTeam: null, side: null });
  return steps;
}
const curStep = v => v.steps.findIndex(s => !s.map);
function autoDecider(v) { const i = curStep(v); if (i >= 0 && v.steps[i].act === 'decider') { const left = v.pool.filter(m => !v.steps.some(s => s.map === m)); if (left.length === 1) v.steps[i].map = left[0]; } }
function summary(t, m) {
  const A = label(t, m, 'a'), B = label(t, m, 'b'), v = m.veto;
  let s = `${roundName(t, m)} — ${A} vs ${B} (BO${boOf(t, m)})\n`;
  if (m.time) s += `Time: ${m.time.replace('T', ' ')}\n`;
  if (m.code) s += `Party code: ${m.code}\n`;
  if (v) { const bans = v.steps.filter(x => x.act === 'ban' && x.map).map(x => `${x.map} (${x.team === 'a' ? A : B})`); if (bans.length) s += `Bans: ${bans.join(', ')}\n`;
    v.steps.filter(x => x.act !== 'ban' && x.map).forEach((x, i) => { s += `Map ${i + 1}: ${x.map}` + (x.side ? ` — ${x.sideTeam === 'a' ? A : B} starts ${x.side}` : '') + (x.act === 'pick' ? ` (picked by ${x.team === 'a' ? A : B})` : ' (decider)') + '\n'; }); }
  return s.trim();
}

// ---------- team maker ----------
const pkey = p => (p.party || '').trim().toLowerCase();
const rv = p => Math.max(0, VT.RANKS.indexOf(p.verifiedRank || p.rank));
const PNAME = { 1: 'Solo', 2: 'Duo', 3: 'Trio', 4: '4-stack', 5: 'Full team' };
function partySizes(t) { const c = {}; t.players.forEach(p => { if (pkey(p)) c[pkey(p)] = (c[pkey(p)] || 0) + 1; }); return c; }
function partyTag(t, p, sizes) { const n = pkey(p) ? sizes[pkey(p)] : 1; return `<span class="pill ${n >= 5 ? 'pill-on' : ''}" title="${esc(p.party || '')}">${PNAME[Math.min(n, 5)] || n + '-stack'}${pkey(p) ? ' · ' + esc(p.party) : ''}</span>`; }
// Fill teams of `size`, keeping parties together; solos are snake-balanced by rank.
function makeTeams(t, size, prefix) {
  const warnings = [], free = t.players.filter(p => !p.teamId);
  const groups = {}, solos = [];
  free.forEach(p => { const k = pkey(p); if (k) (groups[k] = groups[k] || []).push(p); else solos.push(p); });
  const multi = [];
  Object.values(groups).forEach(g => {
    if (g.length === 1) solos.push(g[0]);
    else if (g.length > size) { warnings.push(`Party "${g[0].party}" has ${g.length} players (max ${size}) — treated as solos.`); solos.push(...g); }
    else multi.push(g);
  });
  const bins = [];
  t.teams.forEach(tm => { const ms = t.players.filter(p => p.teamId === tm.id); if (ms.length && ms.length < size) bins.push({ team: tm, members: ms, add: [], cap: size - ms.length, parties: new Set() }); });
  const sum = b => [...b.members, ...b.add].reduce((a, p) => a + rv(p), 0);
  multi.sort((a, b) => b.length - a.length || b.reduce((x, p) => x + rv(p), 0) - a.reduce((x, p) => x + rv(p), 0));
  multi.forEach(g => {
    let best = null; bins.forEach(b => { if (b.cap >= g.length && (!best || b.cap < best.cap || (b.cap === best.cap && sum(b) > sum(best)))) best = b; });
    if (!best) { best = { team: null, members: [], add: [], cap: size, parties: new Set() }; bins.push(best); }
    best.add.push(...g); best.cap -= g.length; best.parties.add(g[0].party); best.tname = best.tname || g.map(p => p.teamName).find(Boolean);
  });
  const need = bins.reduce((a, b) => a + b.cap, 0), extra = solos.length - need, newBins = extra > 0 ? Math.floor(extra / size) : 0;
  for (let i = 0; i < newBins; i++) bins.push({ team: null, members: [], add: [], cap: size, parties: new Set() });
  const order = [...solos].sort((a, b) => rv(b) - rv(a) || Math.random() - .5), left = [];
  order.forEach(p => { let best = null; bins.forEach(b => { if (b.cap > 0 && (!best || sum(b) < sum(best))) best = b; }); if (best) { best.add.push(p); best.cap--; } else left.push(p); });
  let n = t.teams.length;
  bins.forEach(b => { if (!b.team) { const only = b.parties.size === 1 && b.add.every(p => pkey(p) === pkey(b.add[0])); b.name = b.tname || (only ? b.add[0].party : `${prefix} ${++n}`); } });
  const short = bins.filter(b => b.cap > 0); if (short.length) warnings.push(`${short.length} team(s) are short of ${size} players — add more solos or merge manually.`);
  return { bins, left, warnings };
}
function teamMakerDialog() {
  const t = cur(); if (t.generated) return toast('Reset the bracket first');
  if (!t.players.some(p => !p.teamId)) return toast('No unassigned players');
  const d = document.createElement('dialog'); document.body.appendChild(d);
  let size = 5, prefix = 'Team', res = null;
  const avg = ps => ps.length ? ps.reduce((a, p) => a + rv(p), 0) / ps.length : 0;
  const draw = () => {
    res = res || makeTeams(t, size, prefix); const sz = partySizes(t);
    d.innerHTML = `<div class="dh"><b>Team maker</b><button class="btn sm" data-x="cancel">✕</button></div><div class="db">
      <div class="row"><label>Team size <input id="tms" type="number" min="1" max="10" value="${size}" style="width:70px"></label><label>Name prefix <input id="tmp" value="${esc(prefix)}" style="width:110px"></label><button class="btn" data-x="shuffle">⟳ Shuffle</button></div>
      <p class="mut">Parties stay together (full teams first, then 4+1, 3+2, 2+2+1…). Solos fill the gaps and are balanced by rank.</p>
      ${res.warnings.map(w => `<p style="color:var(--amb)">⚠ ${esc(w)}</p>`).join('')}
      <div class="mapgrid" style="grid-template-columns:repeat(auto-fill,minmax(300px,1fr))">${res.bins.map(b => { const all = [...b.members, ...b.add]; return `<div class="card" style="margin:0"><h2>${esc(b.team ? b.team.name : b.name)} <span class="mut" style="font-weight:400;text-transform:none">${b.team ? '(existing)' : ''} · ${all.length}/${size} · avg ${VT.RANKS[Math.round(avg(all))]}</span></h2>
        ${all.map(p => `<div class="row" style="margin:3px 0"><b class="grow">${esc(p.riotId)}</b>${VT.rolePill(p.role)} ${VT.rankPill(p.rank)} ${pkey(p) ? `<span class="pill">${PNAME[Math.min(sz[pkey(p)], 5)] || ''}</span>` : ''}</div>`).join('')}</div>`; }).join('')}</div>
      ${res.left.length ? `<div class="card"><h2>Left over (${res.left.length})</h2><div class="chips">${res.left.map(p => `<span class="chip">${esc(p.riotId)}<em>${esc(p.rank)}</em></span>`).join('')}</div><p class="mut">Not enough players for another full team — they stay unassigned (subs/waitlist).</p></div>` : ''}
      <div class="row" style="margin-top:12px"><button class="btn red" data-x="apply" ${res.bins.length ? '' : 'disabled'}>Apply teams</button><button class="btn" data-x="cancel">Cancel</button></div></div>`;
  };
  d.addEventListener('change', e => { if (e.target.id === 'tms') { size = Math.max(1, Math.min(10, +e.target.value || 5)); res = null; draw(); } if (e.target.id === 'tmp') { prefix = e.target.value.trim() || 'Team'; res = null; draw(); } });
  d.addEventListener('click', e => { const x = e.target.closest('[data-x]'); if (!x) return;
    if (x.dataset.x === 'shuffle') { res = null; draw(); }
    if (x.dataset.x === 'cancel') { d.close(); d.remove(); }
    if (x.dataset.x === 'apply') { res.bins.forEach(b => { let tm = b.team; if (!tm) { tm = { id: uid(), name: b.name, players: '' }; t.teams.push(tm); } b.add.forEach(p => { p.teamId = tm.id; }); }); d.close(); d.remove(); render(); toast(res.bins.length + ' teams updated'); } });
  draw(); d.showModal();
}

// ---------- demo data ----------
function makeDemo(fmt) {
  const R = a => a[Math.floor(Math.random() * a.length)], rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
  const names = ['Phantom Five', 'Spike Rush', 'Night Owls', 'Radiant Rats', 'Eco Kings', 'Clutch City', 'Ult Orb', 'Flash Point'];
  const colors = ['#4aa8ff', '#ff4655', '#3ddc97', '#f5b942', '#b08cff', '#ff8a3d', '#2fd0c8', '#ff6fb1'];
  const day = d => VT.toInputTz(Date.now() + d * 3600e3, VT.DEF_TZ);
  const t = { id: uid(), name: 'Demo Cup', format: fmt || 'single', seeding: 'rank', bo: 1, finalsBo: 3, teams: [], players: [], matches: [], generated: false, pool: DEFAULT_POOL.slice(), maxPlayers: 50, signupsOpen: true, maxTeams: 16,
    tz: VT.DEF_TZ, description: 'Demo tournament with sample teams, results and stats. Delete it any time in Settings.', startDate: day(-1), publicCodes: false, scene: 'auto', casters: 'Demo Caster & Co-Caster', ticker: 'Valorant OCE Tournament Maker · demo tournament · try the on-air controller in the Broadcast tab' };
  names.forEach((n, i) => { const tm = { id: uid(), name: n, players: '', color: colors[i] }; t.teams.push(tm);
    for (let k = 0; k < 5; k++) t.players.push({ id: uid(), riotId: `${n.split(' ')[0]}${k + 1}#${['EUW', 'NA1', 'GG', 'VAL', 'TAG'][k]}`, discord: n.split(' ')[0].toLowerCase() + (k + 1), rank: VT.RANKS[2 + ((i + k * 2) % 7)], role: VT.ROLES[(k + 1) % 5], agent: '', party: n, teamId: tm.id }); });
  [['LoneWolf#SOLO', 'Gold', ''], ['DuoOne#PAIR', 'Silver', 'Besties'], ['DuoTwo#PAIR', 'Platinum', 'Besties']].forEach(([r, k, pa]) => t.players.push({ id: uid(), riotId: r, discord: r.split('#')[0].toLowerCase(), rank: k, role: 'Flex', agent: '', party: pa, teamId: null }));
  generate(t);
  const sim = (m, full) => { const steps = vetoPlan(t.pool.length, boOf(t, m)), pool = [...t.pool].sort(() => Math.random() - .5);
    steps.forEach((st, i) => { st.map = pool[i]; if (st.act !== 'ban') { st.sideTeam = st.sideTeam || R(['a', 'b']); st.side = R(['Attack', 'Defend']); } });
    m.veto = { pool: t.pool.slice(), steps: full ? steps : steps.map((st, i) => (i < 3 ? st : { ...st, map: null, side: null })) }; };
  const stats = m => { m.stats = {}; t.players.filter(p => p.teamId === m.a || p.teamId === m.b).forEach(p => { m.stats[p.id] = { agent: R(VT.AGENTS), k: rnd(8, 26), d: rnd(8, 20), a: rnd(2, 11), acs: rnd(140, 320) }; }); };
  const playable = () => t.matches.filter(m => m.a && m.b && !m.winner && !m.bye && !m.dead).sort((x, y) => x.r - y.r || x.i - y.i);
  const target = { single: 2, double: 5, rr: 6 }[fmt || 'single'] ?? 2;
  [...t.matches].sort((x, y) => x.r - y.r || x.i - y.i).forEach((m, k) => { m.time = day((k - target) * 0.7 - 0.5); m.code = 'DEMO' + (k + 1); });
  for (let n = 0; n < target && playable().length; n++) { const m = playable()[0]; sim(m, true); stats(m); const w = Math.random() < .5; m.sa = w ? 13 : rnd(4, 11); m.sb = w ? rnd(4, 11) : 13; m.winner = w ? m.a : m.b; recompute(t); }
  const rest = playable(), lv = rest[0], pv = rest[1];
  if (lv) { sim(lv, true); stats(lv); lv.live = true; lv.sa = 0; lv.sb = 0; lv.cur = { map: lv.veto.steps[lv.veto.steps.length - 1].map, ra: 7, rb: 5 }; }
  if (pv) sim(pv, false);
  recompute(t);
  return t;
}

// ---------- autopilot ----------
const AP_DEF = { on: false, checkin: false, signups: true, teamsAt: '', whenFull: true, teamSize: 5, closeSignups: true, bracket: true, schedule: true, gap: 20, veto: true, lead: 30, discord: true, live: true, results: true };
const ap = t => (t.auto = Object.assign({}, AP_DEF, t.auto || {}));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const tzOf = t => VT.okTz((t && t.tz) || VT.DEF_TZ), toInput = (ms, t) => VT.toInputTz(ms, tzOf(t)), pt = (str, t) => VT.parseTz(str, tzOf(t));
function apLog(t, msg, bad) { t.autoLog = t.autoLog || []; t.autoLog.unshift({ at: Date.now(), msg, bad: !!bad }); t.autoLog.length = Math.min(t.autoLog.length, 50); }
async function ensureDcfg() { if (!dcfg) { try { dcfg = await api('/api/admin/discord/config'); } catch { dcfg = { enabled: false, set: {} }; } } return dcfg; }
async function say(text) { try { if ((await ensureDcfg()).enabled) await api('/api/admin/discord/announce', { method: 'POST', body: JSON.stringify({ text }) }); } catch {} }
async function flush() { save(); await sleep(1000); }
function applyBins(t, res) { res.bins.forEach(b => { let tm = b.team; if (!tm) { tm = { id: uid(), name: b.name, players: '' }; t.teams.push(tm); } b.add.forEach(p => { p.teamId = tm.id; }); }); }
const avgRank = (t, tm) => { const ms = t.players.filter(p => p.teamId === tm.id); return ms.length ? ms.reduce((a, p) => a + Math.max(0, VT.RANKS.indexOf(p.verifiedRank || p.rank)), 0) / ms.length : 0; };
function pickCaptains(t) { t.teams.forEach(tm => { const ms = t.players.filter(p => p.teamId === tm.id).sort((a, b) => (b.discordId ? 1 : 0) - (a.discordId ? 1 : 0) || VT.RANKS.indexOf(b.rank) - VT.RANKS.indexOf(a.rank)); if (ms.length && !tm.captain) tm.captain = ms[0].id; }); }
function applyResult(t, m, sa, sb) { m.sa = sa; m.sb = sb; m.live = false; m.winner = sa > sb ? m.a : m.b; recompute(t); }
async function apTournament(t, a) {
  let changed = false; const nm = (m, k) => label(t, m, k);
  // 1 · signups → players
  try { const all = await api('/api/signups'); pending = all; } catch {}
  const pend = pending.filter(x => x.tid === t.id);
  if (a.signups && pend.length) { const room = () => (t.maxPlayers ?? 50) - t.players.length, ok = pend.filter(x => !x.waitlist || (t.apCheckinDone && x.checkedIn && room() > 0)); ok.sort((x, y) => x.at - y.at); const take = []; for (const x of ok) { if (x.waitlist && take.filter(q => q.waitlist).length >= room()) break; take.push(x); } pend.length = 0; pend.push(...take); }
  if (a.signups && pend.length) { pend.forEach(x => addFromSignup(t, x)); pending = pending.filter(x => x.tid !== t.id); for (const x of pend) { try { await api('/api/signups/' + x.id, { method: 'DELETE' }); } catch {} } apLog(t, `Accepted ${pend.length} signup${pend.length > 1 ? 's' : ''} (${t.players.length} players)`); changed = true; }
  // 1b · check-in: when the window closes, drop players who didn't check in; waitlisted players who did fill the spots
  if (a.checkin && t.checkinTo && !t.generated && !t.apCheckinDone && pt(t.checkinTo, t) <= Date.now()) {
    await syncCheckins();
    const gone = t.players.filter(p => p.token && !p.checkedIn && !p.teamId); t.players = t.players.filter(p => !gone.includes(p));
    for (const p of gone) { apLog(t, `No-show removed: ${p.riotId}`); }
    t.apCheckinDone = true;
    try { const all = await api('/api/signups'); pending = all; } catch {}
    const room = (t.maxPlayers ?? 50) - t.players.length, wl = pending.filter(x => x.tid === t.id && x.waitlist && x.checkedIn).sort((x, y) => x.at - y.at).slice(0, Math.max(0, room));
    for (const x of wl) { addFromSignup(t, x); pending = pending.filter(q => q.id !== x.id); try { await api('/api/signups/' + x.id, { method: 'DELETE' }); } catch {} apLog(t, `Promoted from the waitlist: ${x.riotId}`); }
    apLog(t, `Check-in closed: ${t.players.filter(p => p.checkedIn).length} checked in, ${gone.length} removed${wl.length ? ', ' + wl.length + ' promoted from the waitlist' : ''}`); changed = true;
    await say(`✅ **${t.name}: check-in is closed** — ${t.players.length} players are in.`);
  }
  // 2 · teams
  if (!t.generated && !t.apTeams && t.players.some(p => !p.teamId) && !(a.checkin && t.checkinTo && !t.apCheckinDone)) {
    const size = Math.max(1, +a.teamSize || 5), time = a.teamsAt && pt(a.teamsAt, t) <= Date.now(), full = a.whenFull && t.players.length >= (t.maxPlayers ?? 50);
    if (time || full) {
      const res = makeTeams(t, size, 'Team');
      if (res.bins.length >= 2) {
        applyBins(t, res); t.teams.sort((x, y) => avgRank(t, y) - avgRank(t, x)); pickCaptains(t); t.apTeams = true; if (a.closeSignups) t.signupsOpen = false;
        apLog(t, `Formed ${t.teams.length} teams from ${t.players.length - res.left.length} players${res.left.length ? ` (${res.left.length} left over as subs)` : ''}${time ? '' : ' — signups were full'}`); changed = true;
        if (a.discord && (await ensureDcfg()).enabled) { await flush(); try { const r = await api('/api/admin/discord/teams', { method: 'POST', body: JSON.stringify({ tid: t.id }) }); apLog(t, 'Discord: team roles & channels created'); await say(`👥 **${t.name}: teams are set!**\n${t.teams.map((x, i) => `${i + 1}. ${x.name}`).join('\n')}`); } catch (e) { apLog(t, 'Discord team setup failed: ' + e.message, true); } }
      } else if (t.apNote !== 'few') { t.apNote = 'few'; apLog(t, `Waiting: need at least ${2 * size} players to make 2 teams of ${size} (have ${t.players.length})`, true); changed = true; }
    }
  }
  // 3 · bracket
  if (a.bracket && t.apTeams && !t.generated && t.teams.length >= 2) { generate(t); apLog(t, `Bracket generated (${t.teams.length} teams, seeded by average rank)`); changed = true; await say(`🏆 **${t.name}: the bracket is live!** ${location.origin}`); }
  if (!t.generated) return changed;
  // 4 · schedule
  if (a.schedule) {
    const ms = t.matches.filter(m => !m.bye && m.a && m.b && !m.winner && !m.time).sort((x, y) => x.r - y.r || x.i - y.i);
    if (ms.length) {
      let last = Math.max(Date.now() + 5 * 60000, pt(t.startDate, t) || 0, ...t.matches.map(m => (m.time ? pt(m.time, t) + (+a.gap || 20) * 60000 : 0)));
      ms.forEach(m => { m.time = toInput(last, t); apLog(t, `Scheduled ${nm(m, 'a')} vs ${nm(m, 'b')} for ${m.time.replace('T', ' ')}`); last += (+a.gap || 20) * 60000; }); changed = true;
    }
  }
  // 5 · captain veto
  if (a.veto && t.pool.length >= 3) {
    for (const m of t.matches.filter(x => !x.bye && x.a && x.b && !x.winner && !x.live)) {
      if (vetoStore[m.id] || m.manualVeto || m.veto || (m.time && pt(m.time, t) > Date.now() + (+a.lead || 30) * 60000)) continue;
      try {
        await flush(); const e = await api('/api/admin/veto/open', { method: 'POST', body: JSON.stringify({ mid: m.id, tid: t.id, pool: t.pool, steps: vetoPlan(t.pool.length, boOf(t, m)) }) }); vetoStore[m.id] = e;
        apLog(t, `Opened map veto: ${nm(m, 'a')} vs ${nm(m, 'b')}`); changed = true;
        if (a.discord && (await ensureDcfg()).enabled) { try { const r = await api('/api/admin/discord/veto-notify', { method: 'POST', body: JSON.stringify({ mid: m.id }) }); const bad = r.dms.filter(d => !d.ok); apLog(t, `Discord: veto links sent${bad.length ? ' — could not DM ' + bad.map(d => d.team + ' (' + d.why + ')').join(', ') : ''}`, bad.length > 0); } catch (err) { apLog(t, 'Discord veto message failed: ' + err.message, true); } }
      } catch (e) { apLog(t, 'Could not open veto: ' + e.message, true); }
    }
  }
  // 6 · party code → live
  for (const m of t.matches.filter(x => !x.bye && x.a && x.b && !x.winner)) {
    const e = vetoStore[m.id]; if (!e) continue;
    if (e.code && m.code !== e.code) { m.code = e.code; changed = true; }
    const done = e.steps && e.steps.every(s => s.map && (s.act === 'ban' || s.side));
    if (a.live && done && e.code && !m.live) {
      m.live = true; const pick = e.steps.filter(s => s.map && s.act !== 'ban')[0]; m.cur = { map: pick ? pick.map : '', ra: '', rb: '' }; apLog(t, `LIVE: ${nm(m, 'a')} vs ${nm(m, 'b')} (party code shared)`); changed = true; obsAuto('live'); await say(`🔴 **LIVE: ${nm(m, 'a')} vs ${nm(m, 'b')}** — ${t.name}\nWatch: ${location.origin}`);
    }
    // 7 · results
    if (a.results && e.result) { applyResult(t, m, e.result.sa, e.result.sb); apLog(t, `Result: ${nm(m, 'a')} ${e.result.sa}–${e.result.sb} ${nm(m, 'b')} (both captains agreed)`); changed = true; obsAuto('end'); /* the server posts the result embed to Discord itself */
      const ch = VT.champion(t); if (ch && !t.apChamp) { t.apChamp = ch; apLog(t, `Champion: ${teamOf(t, ch).name}`); t.scene = 'summary'; await say(`🏆 **${teamOf(t, ch).name} win ${t.name}!** GG to everyone.`); } }
    if (e.dispute && !m.winner && !m.apDispute) { m.apDispute = true; apLog(t, `Score dispute: ${nm(m, 'a')} vs ${nm(m, 'b')} — the captains reported different scores. Resolve it in the Autopilot tab.`, true); changed = true; await say(`⚠ **Score dispute:** ${nm(m, 'a')} vs ${nm(m, 'b')} — the organiser has been flagged.`); }
    if (!e.dispute && m.apDispute) { m.apDispute = false; }
  }
  return changed;
}
let apBusy = false;
async function apTick() {
  if (apBusy || !S.list.some(t => ap(t).on)) return; apBusy = true; let changed = false;
  try { await syncVetos(); for (const t of S.list) { const a = ap(t); if (a.on) { try { if (await apTournament(t, a)) changed = true; } catch (e) { apLog(t, 'Autopilot error: ' + e.message, true); changed = true; } } } }
  finally { apBusy = false; if (changed) { const el = document.activeElement; if (!(el && /INPUT|SELECT|TEXTAREA/.test(el.tagName)) || S.tab === 'autopilot') render(); else save(); } }
}
setInterval(apTick, 10000); setTimeout(apTick, 4000);

// ---------- views ----------
const views = {
  overview(t) {
    const ms = t.matches.filter(m => !m.bye), done = ms.filter(m => m.winner).length, live = ms.filter(m => m.live);
    const ready = ms.filter(m => !m.winner && m.a && m.b), nxt = ready.filter(m => !m.live).sort((a, b) => (a.time || '9').localeCompare(b.time || '9') || a.r - b.r).slice(0, 6);
    const sp = pending.filter(x => x.tid === t.id).length, synced = !!(S.site.url && (S.site.key || S.site.local));
    const steps = [[t.signupsOpen || t.players.length > 0, 'Collect players (open signups)', 'players'], [t.teams.length >= 2, 'Form teams', 'teams'], [t.generated, 'Generate the bracket', 'bracket'], [t.generated && ready.length > 0 && ready.every(m => m.code), 'Set a party code on every ready match', 'matches'], [synced, 'Publish to a website', 'settings']];
    const line = m => `<div class="team"><div class="grow"><b>${esc(label(t, m, 'a'))}</b> <span class="mut">vs</span> <b>${esc(label(t, m, 'b'))}</b><small>${t.generated ? roundName(t, m) : ''} ${m.time ? '· ' + esc(m.time.replace('T', ' ')) : ''}</small></div>${m.live ? '<span class="tag live">LIVE ' + esc(m.sa) + '–' + esc(m.sb) + '</span>' : ''}<button class="btn sm" data-act="open" data-id="${m.id}">Open</button></div>`;
    if (!dcfg) loadDcfg();
    const lc = [[storageInfo ? storageInfo.persistent !== 'no' : null, 'Data survives redeploys', 'On Render, move off the free plan to Starter with the disk (render.yaml has it ready).', null],
      [storageInfo ? !!storageInfo.publicUrl : null, 'PUBLIC_URL is set on Render', 'Set PUBLIC_URL to your site address so Discord buttons and images link correctly.', null],
      [dcfg ? !!dcfg.enabled : null, 'Discord bot connected', 'Follow the steps in the Discord tab (five values in Render).', 'discord'],
      [storageInfo ? !!storageInfo.henrik : null, 'Rank lookup key (optional)', 'Optional: add HENRIK_API_KEY on Render. Players can also use rank proof links.', null],
      [!!t.startDate, 'Start date and time zone set', 'Settings → Start.', 'settings'], [!!(t.rules || '').trim(), 'Rules written', 'Settings → Rules & prizes.', 'settings'], [!!((t.prizes || '').trim() || (t.payouts || []).length), 'Prizes listed (or "bragging rights")', 'Settings → Rules & prizes. Check Riot\'s current rules before promising prizes.', 'settings'],
      [!!t.stream, 'Stream link added', 'Settings → Stream link, so the site shows Watch live.', 'settings'], [!!t.signupsOpen || t.players.length > 0, 'Signups open', 'Settings → Signups open.', 'settings'], [!!t.checkinFrom, 'Check-in window set', 'Settings → Check-in & waitlist.', 'settings'],
      [(t.sponsors || []).length > 0, 'Sponsors added (optional)', 'Settings → Sponsors, one per line.', 'settings']];
    const lcDone = lc.filter(x => x[0]).length, launch = lcDone < lc.length ? `<div class="card"><h2>🚀 Launch checklist (${lcDone}/${lc.length})</h2><p class="mut" style="margin:0 0 8px">Quick check that everything is set before you announce an event. Test the overlay in OBS too: <a target="_blank" href="${esc(base())}/overlay.html">open overlay</a>.</p>${lc.map(([ok, name, fix, tab]) => `<div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;padding:8px 0;border-top:1px solid var(--line)"><span style="flex:none">${ok === null ? '…' : ok ? '✅' : '⬜'}</span><b style="flex:none">${esc(name)}</b>${ok ? '' : `<span class="mut" style="flex:1;min-width:220px">${fix}</span>${tab ? `<button class="btn sm" data-act="tab" data-tab="${tab}">Go</button>` : ''}`}</div>`).join('')}</div>` : '';
    const urls = hostInfo && hostInfo.running ? hostInfo.urls : (S.site.url ? [S.site.url] : []);
    return `${launch}<div class="stats"><div class="stat"><b>${t.players.length}</b><span>Players</span></div><div class="stat"><b>${t.teams.length}<small>/${t.maxTeams ?? 16}</small></b><span>Teams</span></div><div class="stat"><b>${done}<small>/${ms.length}</small></b><span>Matches played</span></div>
      <div class="stat ${live.length ? 'hot' : ''}"><b>${live.length}</b><span>Live now</span></div><div class="stat"><b>${sp}</b><span>Pending signups</span></div></div>
      <div class="grid2" style="grid-template-columns:1fr 1fr">
      <div><div class="card"><h2>Checklist</h2>${steps.map(([ok, txt, tab]) => `<div class="chk2 ${ok ? 'ok' : ''}" data-act="tab" data-tab="${tab}"><span>${ok ? '✓' : '○'}</span>${txt}</div>`).join('')}</div>
      ${urls.length ? `<div class="card"><h2>Share with players</h2>${urls.map(u => `<div class="row" style="margin:4px 0"><span class="code grow">${esc(u)}</span><button class="btn sm" data-act="copyText" data-v="${esc(u)}">Copy</button></div>`).join('')}</div>` : ''}</div>
      <div>${live.length ? `<div class="card live"><h2>Live now</h2>${live.map(line).join('')}</div>` : ''}<div class="card"><h2>Up next</h2>${nxt.length ? nxt.map(line).join('') : '<p class="mut">Nothing ready to play.</p>'}</div></div></div>`;
  },
  players(t) {
    const pend = pending.filter(x => x.tid === t.id), locked = t.generated;
    const teamOpts = v => '<option value="">— no team —</option>' + t.teams.map(x => `<option value="${x.id}" ${v === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
    const opts = (arr, v) => arr.map(r => `<option ${r === v ? 'selected' : ''}>${r}</option>`).join('');
    const sz = partySizes(t), cnt = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; const seen = new Set(); t.players.filter(p => !p.teamId).forEach(p => { const k = pkey(p); if (!k) cnt[1]++; else if (!seen.has(k)) { seen.add(k); cnt[Math.min(sz[k], 5)]++; } });
    const rows = [...t.players].sort((a, b) => (a.teamId ? 1 : 0) - (b.teamId ? 1 : 0) || VT.RANKS.indexOf(b.rank) - VT.RANKS.indexOf(a.rank)).map(p => `<tr><td><input type="checkbox" data-change="psel" data-id="${p.id}" ${sel.has(p.id) ? 'checked' : ''}></td>
      <td><b>${esc(p.riotId)}</b>${VT.trackerLink(p.riotId)}${p.avail ? `<div class="mut" style="font-size:11px" title="Availability">🕒 ${esc(p.avail)}</div>` : ''}</td><td>${VT.rankPill(p.rank)}</td><td>${VT.rolePill(p.role)}</td><td><input value="${esc(p.party || '')}" data-change="pparty" data-id="${p.id}" placeholder="—" style="width:110px"> ${pkey(p) ? `<span class="pill">${PNAME[Math.min(sz[pkey(p)], 5)] || ''}</span>` : ''}</td><td class="mut">${esc(p.discord)} ${p.discordId ? '<span class="pill pill-on" title="Verified through Discord">✓</span>' : ''}</td><td>${p.checkedIn ? '<span class="pill pill-on" title="' + esc(new Date(p.checkedIn).toLocaleString()) + '">✓ in</span>' : (t.checkinFrom || t.checkinTo ? '<span class="pill">—</span>' : '')}${p.token ? ` <button class="btn sm" data-act="copyMe" data-t="${esc(p.token)}" title="Copy this player's private page link">🔗</button>` : ''}</td><td>${trackerCell(p)}</td><td><select data-change="assign" data-id="${p.id}">${teamOpts(p.teamId)}</select></td><td><button class="btn sm" data-act="delPlayer" data-id="${p.id}">✕</button></td></tr>`).join('');
    return `<div class="page-h"><h1>Players</h1><span class="mut">${t.players.length} total · ${t.players.filter(p => !p.teamId).length} without a team</span></div>
      ${subsList.length ? `<div class="card" style="border-color:var(--amb)"><h2>Substitute requests (${subsList.length})</h2>${subsList.map(x => `<div class="team"><div class="grow"><b>${esc(x.riotId)}</b> <span class="mut">replaces</span> <b>${esc(x.outName)}</b>${x.discord ? ` <span class="mut">· ${esc(x.discord)}</span>` : ''}<small>${esc(new Date(x.at).toLocaleString())}${x.note ? ' · ' + esc(x.note) : ''}</small></div><button class="btn sm red" data-act="subApprove" data-id="${x.id}">Approve</button><button class="btn sm" data-act="subDismiss" data-id="${x.id}">Dismiss</button></div>`).join('')}</div>` : ''}
      <div class="card"><div class="row"><h2 class="grow" style="margin:0">Signups inbox (${pend.length})</h2><button class="btn sm" data-act="fetchSignups">Refresh</button><button class="btn sm red" data-act="acceptAll" ${pend.length ? '' : 'disabled'}>Accept all</button></div>
        ${pend.length ? pend.map(x => `<div class="team"><div class="avatar">${esc(x.riotId[0])}</div><div class="grow"><b>${esc(x.riotId)}</b>${VT.trackerLink(x.riotId)} ${VT.rankPill(x.rank)}${x.proof ? ` <a href="${esc(x.proof)}" target="_blank" rel="noopener" title="Rank screenshot">📷</a>` : ''} ${VT.rolePill(x.role)}${x.waitlist ? ' <span class="pill" style="background:#3a3016;color:var(--amb)">waitlist</span>' : ''}${x.checkedIn ? ' <span class="pill pill-on">✓ checked in</span>' : ''}${x.discordId ? ' <span class="pill pill-on">✓ Discord</span>' : ''}${x.party ? ` <span class="pill">party · ${esc(x.party)}</span>` : ''}<small>${esc(x.discord)}${x.agent ? ' · main ' + esc(x.agent) : ''}${x.note ? ' · ' + esc(x.note) : ''}</small></div>
          <button class="btn sm red" data-act="acceptSignup" data-id="${x.id}">Accept</button><button class="btn sm" data-act="rejectSignup" data-id="${x.id}">Reject</button></div>`).join('') : `<p class="mut" style="margin:10px 0 0">No pending signups. ${t.signupsOpen ? 'Players sign up on the public site.' : 'Signups are closed — open them in Settings.'}</p>`}</div>
      <div class="card"><h2>Add player manually</h2><div class="row"><input id="pr" placeholder="Riot ID (Name#TAG)"><input id="pd" placeholder="Discord"><select id="pk">${opts(VT.RANKS, 'Unranked')}</select><select id="pl">${opts(VT.ROLES, 'Flex')}</select><input id="pp" placeholder="Party (optional)" style="width:130px"><button class="btn red" data-act="addPlayer">Add</button></div></div>
      <div class="card"><h2>Waiting to be placed</h2><div class="stats" style="margin:0">${[[1, 'Solos'], [2, 'Duos'], [3, 'Trios'], [4, '4-stacks'], [5, 'Full teams']].map(([k, n]) => `<div class="stat"><b>${cnt[k]}</b><span>${n}</span></div>`).join('')}</div></div>
      <div class="card"><div class="toolbar"><button class="btn red" data-act="teamMaker" ${locked ? 'disabled' : ''}>⚙ Team maker</button><button class="btn" data-act="makeTeam" ${locked ? 'disabled' : ''}>Make team from selected (${sel.size})</button><button class="btn" data-act="selUn">Select unassigned</button><button class="btn" data-act="lookupAll" title="Look up every player's current rank (tracker data via the community API)">🔎 Check ranks</button><button class="btn" data-act="useVerified" title="Replace claimed ranks with the verified ones">Use verified ranks</button><button class="btn" data-act="csvPlayers">⬇ CSV</button><button class="btn" data-act="csvImport">⬆ Import CSV</button><input type="file" id="csvf" accept=".csv,text/csv" hidden><button class="btn" data-act="unassignAll" ${locked ? 'disabled' : ''}>Unassign all</button></div>
        ${t.players.length ? `<table><tr><th></th><th>Riot ID</th><th>Rank</th><th>Role</th><th>Party</th><th>Discord</th><th>Check-in</th><th>Tracker</th><th>Team</th><th></th></tr>${rows}</table>` : '<p class="mut">No players yet.</p>'}</div>`;
  },
  teams(t) {
    const locked = t.generated;
    return `<div class="page-h"><h1>Teams</h1></div><div class="grid2"><div class="card"><h2>Add team</h2>
      <input id="tn" placeholder="Team name" style="width:100%" ${locked ? 'disabled' : ''}><div class="sp"></div>
      <textarea id="tp" placeholder="Players (optional) — Riot ID per line" ${locked ? 'disabled' : ''}></textarea><div class="sp"></div>
      <div class="row"><button class="btn red" data-act="addTeam" ${locked ? 'disabled' : ''}>Add team</button>
      <button class="btn" data-act="bulk" ${locked ? 'disabled' : ''}>Bulk add</button>
      <button class="btn" data-act="shuffle" ${locked ? 'disabled' : ''}>Shuffle seeds</button></div>
      <p class="mut">Tip: collect players with signups, then use <b>Players → Auto-balance teams</b>.</p>
      ${locked ? '<p class="mut">Bracket is generated — teams locked. Reset the bracket to edit.</p>' : ''}</div>
      <div class="card"><h2>Teams (${t.teams.length})</h2>${t.teams.length ? t.teams.map((x, i) => { const ms = members(t, x); return `<div class="team"><div class="seed">${i + 1}</div><div class="grow"><input class="tname" value="${esc(x.name)}" data-change="tname" data-i="${i}">
        <div class="chips">${ms.length ? ms.map(p => `<span class="chip">${esc(p.riotId)}<em>${esc(p.role)}</em></span>`).join('') : '<span class="mut">No players</span>'}</div>
        <div class="row" style="margin-top:6px"><label class="mut" style="font-size:12px">Captain <select data-change="tcaptain" data-i="${i}"><option value="">auto (first verified)</option>${ms.map(p => `<option value="${p.id}" ${x.captain === p.id ? 'selected' : ''}>${esc(p.riotId)}${p.discordId ? ' ✓' : ''}</option>`).join('')}</select></label></div>
        <div class="row" style="margin-top:6px"><label class="btn sm" style="cursor:pointer">⬆ Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" hidden data-change="logoFile" data-i="${i}"></label><input placeholder="…or logo image URL" value="${esc(x.logo || '')}" data-change="tlogo" data-i="${i}" style="flex:1;min-width:160px"><input type="color" title="Team colour" value="${/^#[0-9a-f]{6}$/i.test(x.color || '') ? x.color : (i % 2 ? '#ff4655' : '#4aa8ff')}" data-change="tcolor" data-i="${i}" style="padding:0;width:42px;height:34px"></div></div>
        ${locked ? '' : `<button class="btn sm" data-act="up" data-i="${i}">↑</button><button class="btn sm" data-act="down" data-i="${i}">↓</button><button class="btn sm" data-act="delTeam" data-i="${i}">✕</button>`}</div>`; }).join('') : '<p class="mut">No teams yet.</p>'}</div></div>`;
  },
  stats(t) {
    const aw = VT.awards(t);
    return `<div class="page-h"><h1>Player stats</h1></div>${aw.length ? `<div class="stats">${aw.map(a => `<div class="stat"><b style="font-size:20px">${a.icon} ${esc(a.value)}</b><span>${esc(a.title)} · ${esc(a.player)}</span></div>`).join('')}</div>` : ''}<div class="card">${VT.statsTable(t, { sort: statSort, attr: o => `data-act="openPlayer" data-id="${o.p.id}"`, sortAttr: k => `data-act="statSort" data-k="${k}"` })}
      <p class="mut">Enter each player's agent and K/D/A in the match (Bracket → open match → Player stats). Click a row for the player profile.</p></div>`;
  },
  bracket(t) {
    const f = VT.fmtOf(t), desc = { single: 'Single elimination: one loss and you\'re out. Byes go to the top seeds.', double: 'Double elimination: a team is out after two losses. Winners bracket, losers bracket, then a grand final (with a bracket reset if the losers-bracket team wins it).', rr: 'Round robin: every team plays every other team. The champion is the team with the most wins (ties broken by score difference).' }[f];
    if (!t.generated) return `<div class="card empty"><h2>${t.teams.length} teams · ${VT.FORMATS[f]}</h2><p>${desc}</p><p class="mut">Seeding: ${{ rank: 'by average rank', order: 'team list order', random: 'random' }[t.seeding || 'order']}. Change the format and seeding in Settings.</p>
      <button class="btn red" data-act="gen" ${t.teams.length < (f === 'double' ? 3 : 2) ? 'disabled' : ''}>Generate bracket</button>${f === 'double' && t.teams.length < 3 ? '<p style="color:var(--amb)">Double elimination needs at least 3 teams.</p>' : ''}</div>`;
    const ch = VT.champion(t), st = VT.hasTable(t) ? VT.tables(t) : null;
    const colHtml = c => `<div class="col"><h4>${esc(c.title)} · BO${VT.boOf(t, c.matches[0])}</h4><div class="cm">${c.matches.map(m => matchCard(t, m)).join('')}</div></div>`;
    return `<div class="row" style="margin-bottom:10px"><button class="btn" data-act="reset">Reset bracket</button><span class="tag tbd">${VT.FORMATS[f]}</span><span class="mut">Click a match for party code, map veto and result.</span></div>
    ${st && st.length ? st.map(tb => `<div class="card"><h2>${esc(tb.title)}</h2><table><tr><th>#</th><th>Team</th><th>P</th><th>W</th><th>L</th><th>Diff</th></tr>${tb.rows.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${r.p}</td><td>${r.w}</td><td>${r.l}</td><td>${r.pf - r.pa > 0 ? '+' : ''}${r.pf - r.pa}</td></tr>`).join('')}</table></div>`).join('') : ''}
    ${VT.sections(t).map(sec => `${sec.title && (!VT.hasTable(t) || f === 'groups') ? `<div class="sec" style="margin-top:14px">${esc(sec.title)}</div>` : ''}<div class="bracket">${sec.cols.map(colHtml).join('')}</div>`).join('')}
    ${ch ? `<div class="card" style="margin-top:14px"><h2>🏆 Champion: ${esc(teamOf(t, ch).name)}</h2></div>` : ''}`;
  },
  matches(t) {
    if (!t.generated) return '<div class="card empty">Generate the bracket first.</div>';
    const ms = [...t.matches].filter(m => !m.bye).sort((a, b) => (a.time || '9').localeCompare(b.time || '9') || a.r - b.r || a.i - b.i);
    return `<div class="card"><table><tr><th>Round</th><th>Match</th><th>Time</th><th>Party code</th><th>Status</th><th></th></tr>${ms.map(m => `<tr>
      <td>${roundName(t, m)}</td><td>${esc(label(t, m, 'a'))} <span class="mut">vs</span> ${esc(label(t, m, 'b'))}</td>
      <td><input type="datetime-local" data-change="field" data-id="${m.id}" data-k="time" value="${esc(m.time)}"></td>
      <td><input class="code" size="10" placeholder="CODE" data-change="field" data-id="${m.id}" data-k="code" value="${esc(m.code)}"> <button class="btn sm" data-act="copyCode" data-id="${m.id}">Copy</button></td>
      <td><span class="tag ${status(t, m)}">${status(t, m) === 'done' ? esc(m.sa + '–' + m.sb) : status(t, m) === 'live' ? (m.live ? 'LIVE ' + esc(m.sa + '–' + m.sb) : 'ready') : 'waiting'}</span></td>
      <td><button class="btn sm" data-act="open" data-id="${m.id}">Open</button></td></tr>`).join('')}</table></div>`;
  },
  maps(t) {
    return `<div class="page-h"><h1>Maps</h1><span class="mut">${t.pool.length} in pool</span></div><div class="card"><div class="row"><p class="mut grow" style="margin:0">Click a map to add or remove it from the veto pool. Pick/ban counts come from vetoes you run.</p><button class="btn sm" data-act="defaultPool">Reset to default 7</button></div><div class="sp"></div>
      ${VT.mapCards(t, { all: S.allMaps, attr: n => `data-act="togglePool" data-map="${esc(n)}"` })}<div class="sp"></div>
      <div class="row"><input id="nm" placeholder="Add custom map"><button class="btn" data-act="addMap">Add</button></div>
      ${t.pool.length < 3 ? '<p style="color:var(--amb)">Need at least 3 maps for a veto.</p>' : ''}${t.pool.length >= 3 && t.pool.length < Math.max(t.bo, t.finalsBo) ? `<p style="color:var(--amb)">A BO${Math.max(t.bo, t.finalsBo)} needs at least ${Math.max(t.bo, t.finalsBo)} maps in the pool (you have ${t.pool.length}).</p>` : ''}
      ${(() => { const art = VT.mapArt ? VT.mapArt() : {}, extra = Object.keys(art).filter(n => art[n].std && !S.allMaps.includes(n)); return extra.length ? `<div class="row" style="margin-top:8px"><span class="mut grow">New official maps found: ${esc(extra.join(', '))}</span><button class="btn sm" data-act="addOfficial">Add them</button></div>` : ''; })()}</div>`;
  },
  broadcast(t) {
    const o = S.obs, st = OBS.state, sc = st.scenes, o2 = (v) => sc.map(n => `<option ${n === v ? 'selected' : ''}>${esc(n)}</option>`).join(''), base = location.origin + '/overlay.html?t=' + t.id;
    const scene = (k, v) => sc.length ? `<select data-change="ofield" data-k="${k}"><option value="">— don't switch —</option>${o2(v)}</select>` : `<input data-change="ofield" data-k="${k}" value="${esc(v)}" placeholder="Scene name">`;
    const urls = [['ALL-IN-ONE (recommended)', base + '&mode=program'], ['Scorebug only', base + '&mode=live'], ['Map veto only', base + '&mode=veto'], ['Player stats only', base + '&mode=stats']];
    return `<div class="page-h"><h1>Broadcast</h1><span class="tag ${st.connected ? 'done' : 'tbd'}">${st.connected ? 'OBS connected' : 'OBS not connected'}</span></div>
      <div class="card"><h2>1 · Connect to OBS</h2><div class="row"><label>Host <input data-change="ofield" data-k="host" value="${esc(o.host)}" style="width:130px"></label><label>Port <input data-change="ofield" data-k="port" value="${esc(o.port)}" style="width:80px"></label>
        <label>Password <input type="password" data-change="ofield" data-k="password" value="${esc(o.password)}" style="width:150px"></label><button class="btn red" data-act="obsConnect">${st.connected ? 'Reconnect' : 'Connect'}</button>
        <label class="chk"><input type="checkbox" data-change="ofield" data-k="autoconnect" ${o.autoconnect ? 'checked' : ''}>Connect on open</label></div>
        ${st.error ? `<p style="color:var(--red)">${esc(st.error)}</p>` : ''}<p class="mut">In OBS: <b>Tools → WebSocket Server Settings</b> → enable the server (port 4455) and set a password. OBS and this page must be on the same computer. Use Chrome, Edge or Firefox (Safari blocks it).</p></div>
      <div class="card"><h2>2 · Auto footage</h2><p class="mut">When you click <b>● Go live</b> on a match, OBS switches scene and starts recording. When the match is finished (or live ends) it stops recording and switches back.</p>
        <div class="row"><label class="chk"><input type="checkbox" data-change="ofield" data-k="auto" ${o.auto ? 'checked' : ''}>Automatic control</label><label class="chk"><input type="checkbox" data-change="ofield" data-k="record" ${o.record ? 'checked' : ''}>Record each match</label></div><div class="sp"></div>
        <div class="row"><label>Game scene (match live) ${scene('gameScene', o.gameScene)}</label><label>Break scene (match over) ${scene('breakScene', o.breakScene)}</label></div>
        ${st.connected ? `<h3>Manual</h3><div class="row">${sc.map(n => `<button class="btn sm ${n === st.current ? 'red' : ''}" data-act="obsScene" data-n="${esc(n)}">${esc(n)}</button>`).join('')}<button class="btn sm ${st.recording ? 'red' : ''}" data-act="obsRec">${st.recording ? '■ Stop recording' : '● Start recording'}</button></div>` : ''}</div>
      <div class="card"><h2>On-air controller</h2><p class="mut">One browser source shows every graphic. Click to change what's on air — or pick <b>Auto</b> and it follows the match (starting soon → matchup → veto → live → summary).</p>
        <div class="row">${[['auto', 'Auto'], ['starting', 'Starting soon'], ['matchup', 'Matchup'], ['lineup', 'Lineups'], ['veto', 'Map veto'], ['live', 'Scorebug'], ['stats', 'Player stats'], ['player', 'Player card'], ['wincon', 'Win condition + loadouts'], ['lowerthird', 'Lower third'], ['signup', 'Scan to sign up'], ['summary', 'Summary'], ['bracket', 'Bracket'], ['schedule', 'Up next'], ['brb', 'BRB'], ['thanks', 'Thanks']].map(([k, n]) => `<button class="btn ${((t.scene || 'auto') === k) ? 'red' : ''}" data-act="onair" data-s="${k}">${n}</button>`).join('')}</div><div class="sp"></div>
        <div class="row"><label>Featured match <select data-change="tfield" data-k="featured"><option value="">Auto (live / next)</option>${t.matches.filter(m => m.a && m.b && !m.bye).map(m => `<option value="${m.id}" ${t.featured === m.id ? 'selected' : ''}>${esc(label(t, m, 'a'))} vs ${esc(label(t, m, 'b'))}</option>`).join('')}</select></label>
        <label>Player card <select data-change="tfield" data-k="scenePlayer"><option value="">—</option>${t.players.map(p => `<option value="${p.id}" ${t.scenePlayer === p.id ? 'selected' : ''}>${esc(p.riotId)}</option>`).join('')}</select></label></div><div class="sp"></div>
        <div class="row"><label class="grow">Casters <input data-change="tfield" data-k="casters" value="${esc(t.casters || '')}" placeholder="Tom & Sara" style="width:100%"></label><label class="grow" style="flex:2">Ticker text <input data-change="tfield" data-k="ticker" value="${esc(t.ticker || '')}" placeholder="Scrolling message along the bottom" style="width:100%"></label></div>
        <div class="row"><label>Lower third <input data-change="lt" data-f="title" value="${esc((t.lowerThird || {}).title || '')}" placeholder="Name, e.g. Tom" style="width:200px"></label><input data-change="lt" data-f="subtitle" value="${esc((t.lowerThird || {}).subtitle || '')}" placeholder="Role / caption, e.g. Lead caster" style="width:280px"><span class="mut">then hit the "Lower third" scene</span></div>
        <div class="row"><label class="chk"><input type="checkbox" data-change="tfield" data-k="requireRulesAccept" ${t.requireRulesAccept ? 'checked' : ''}>Players must tick "I accept the rules" when signing up</label></div>
      <div class="row"><label>Theme <select data-change="tfield" data-k="theme">${[['default', 'Valorant red / blue'], ['cyber', 'Cyber teal / violet'], ['gold', 'Gold / amber'], ['mono', 'Mono steel'], ['emerald', 'Emerald / blue']].map(([k, n]) => `<option value="${k}" ${(t.theme || 'default') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <label>Brand colours <input type="color" data-change="tfield" data-k="brandA" value="${esc(t.brandA || '#4aa8ff')}"> <input type="color" data-change="tfield" data-k="brandB" value="${esc(t.brandB || '#ff4655')}"></label><button class="btn sm" data-act="brandReset">Reset colours</button>
        <label class="chk"><input type="checkbox" data-change="tfield" data-k="sound" ${t.sound ? 'checked' : ''}>Sound cues (turn on "Control audio via OBS")</label></div>
        ${(() => { const sc = t.scene || 'auto', ms = t.matches.filter(m => m.a && m.b && !m.bye), need = { matchup: !ms.length && ['a match with two teams (generate the bracket)', 'Starting soon'], lineup: !ms.length && ['a match with two teams (generate the bracket)', 'Starting soon'], veto: !t.matches.some(m => m.veto) && ['a match with a map veto started', 'nothing'], live: !t.matches.some(m => m.live) && ['a match set to ● Go live', 'nothing'], stats: !t.matches.some(m => m.stats && Object.keys(m.stats).length) && ['player stats entered on a match', 'nothing'], summary: !t.matches.some(m => m.winner && !m.bye) && ['a finished match', 'Starting soon'], player: !t.scenePlayer && ['a player picked in "Player card"', 'nothing'], bracket: !t.generated && ['a generated bracket', 'Starting soon'], starting: !t.startDate && !ms.some(m => m.time) && ['a start date (Settings) or a match time for the countdown', 'Starting soon without a countdown'] }[sc]; return need ? `<p style="color:var(--amb);margin:12px 0 0">⚠ This graphic needs ${need[0]}. Until then the overlay shows ${need[1]}.</p>` : ''; })()}
        <h3>Live preview (exactly what OBS shows)</h3><div class="pv" id="pvslot"></div></div>
      <div class="card"><h2>3 · Overlay sources</h2><p class="mut">Browser sources, transparent, update automatically. Add them in OBS at 1920×1080 or let me add them.</p>
        ${urls.map(([n, u]) => `<div class="row" style="margin:6px 0"><b style="min-width:260px">${n}</b><span class="code grow" style="font-size:12px;word-break:break-all">${esc(u)}</span><button class="btn sm" data-act="copyText" data-v="${esc(u)}">Copy</button><a class="btn sm" target="_blank" href="${esc(u)}&demo=1">Preview</a></div>`).join('')}
        <div class="sp"></div><div class="row"><button class="btn red" data-act="obsSetup" ${st.connected ? '' : 'disabled'}>Add overlay to OBS scene</button><button class="btn" data-act="obsGame" ${st.connected ? '' : 'disabled'}>Add Valorant game capture (Windows)</button></div>
        <p class="mut">Adds to the selected <b>Game scene</b> (or the current scene). The game capture hooks the VALORANT window automatically once the game is running. Valorant has no public spectator API, so the in-game camera/observer is still controlled in the game's own observer client.</p></div>`;
  },
  autopilot(t) {
    const a = ap(t), st = [['Signups', t.players.length + ' players', t.players.length > 0], ['Teams', t.teams.length + ' teams', t.teams.length >= 2 && t.apTeams], ['Bracket', t.generated ? 'live' : 'waiting', t.generated], ['Matches', t.matches.filter(m => m.winner && !m.bye).length + '/' + t.matches.filter(m => !m.bye).length, t.generated && t.matches.filter(m => !m.bye).every(m => m.winner)], ['Champion', (() => { const c = t.generated && VT.champion(t); return c ? teamOf(t, c).name : '—'; })(), !!(t.generated && VT.champion(t))]];
    const dis = t.matches.filter(m => !m.winner && vetoStore[m.id] && vetoStore[m.id].dispute);
    const chk = (k, l, h) => `<label class="chk" title="${esc(h || '')}"><input type="checkbox" data-change="apfield" data-k="${k}" ${a[k] ? 'checked' : ''}>${l}</label>`;
    return `<div class="page-h"><h1>Autopilot</h1><span class="tag ${a.on ? 'done' : 'tbd'}">${a.on ? '● running' : 'off'}</span></div>
      <div class="card ${a.on ? '' : ''}"><div class="row"><div class="grow"><h2 style="margin:0">Run the whole tournament automatically</h2><p class="mut" style="margin:6px 0 0">Signups → teams → bracket → schedule → captain vetoes → party codes → live → results → champion, with Discord updates at every step. <b>It runs while this panel is open</b> (leave it open on your stream PC). Check it every 10 seconds.</p></div>
        <button class="btn ${a.on ? '' : 'red'}" style="font-size:16px;padding:12px 26px" data-act="apToggle">${a.on ? 'Turn autopilot OFF' : '▶ Turn autopilot ON'}</button></div></div>
      <div class="stats">${st.map(([n, v, ok]) => `<div class="stat ${ok ? 'hot' : ''}"><b style="font-size:22px">${esc(v)}</b><span>${n}</span></div>`).join('')}</div>
      ${dis.length ? `<div class="card live"><h2>⚠ Needs you: score disputes</h2>${dis.map(m => { const r = vetoStore[m.id].reports || {}; return `<div class="team"><div class="grow"><b>${esc(label(t, m, 'a'))}</b> vs <b>${esc(label(t, m, 'b'))}</b><small>${esc(label(t, m, 'a'))} captain said ${r.a ? r.a.sa + '–' + r.a.sb : '—'} · ${esc(label(t, m, 'b'))} captain said ${r.b ? r.b.sa + '–' + r.b.sb : '—'}</small></div>
        ${r.a ? `<button class="btn sm" data-act="apResolve" data-id="${m.id}" data-m="a">Use ${esc(label(t, m, 'a'))}'s</button>` : ''}${r.b ? `<button class="btn sm" data-act="apResolve" data-id="${m.id}" data-m="b">Use ${esc(label(t, m, 'b'))}'s</button>` : ''}<button class="btn sm" data-act="apResolve" data-id="${m.id}" data-m="clear">Ask again</button></div>`; }).join('')}</div>` : ''}
      ${a.on && a.discord && dcfg && dcfg.enabled && !t.requireDiscord ? `<div class="card" style="border-color:var(--amb)"><b style="color:var(--amb)">⚠ Captains can only be messaged if they verified with Discord.</b> <span class="mut">Turn on "Require Discord verification" in the Discord tab so every player can be reached.</span></div>` : ''}
      ${a.on && (!dcfg || !dcfg.enabled) ? `<div class="card" style="border-color:var(--amb)"><b style="color:var(--amb)">Discord isn't connected.</b> <span class="mut">Autopilot still runs, but captains won't be messaged — send them the links below yourself (or finish the Discord setup).</span></div>` : ''}
      ${(() => { const open = t.matches.filter(m => !m.winner && vetoStore[m.id]); if (!open.length) return ''; const cp = (l, u) => `<div class="row" style="margin:3px 0"><b style="min-width:170px">${l}</b><span class="code grow" style="font-size:11px;word-break:break-all">${esc(u)}</span><button class="btn sm" data-act="copyText" data-v="${esc(u)}">Copy</button></div>`; return `<div class="card"><h2>Open matches — captain links</h2><p class="mut" style="margin-top:0">Sent automatically by Discord when possible. If a captain wasn't reachable, copy their link here.</p>${open.map(m => { const e = vetoStore[m.id], u = k => location.origin + '/veto.html?m=' + m.id + (k ? '&k=' + k : ''); return `<div style="margin-bottom:12px"><b>${esc(label(t, m, 'a'))} vs ${esc(label(t, m, 'b'))}</b>${e.code ? ` <span class="pill pill-on">code shared</span>` : ''}${e.reports && (e.reports.a || e.reports.b) ? ' <span class="pill">score reported</span>' : ''}${cp(esc(label(t, m, 'a')) + ' captain', u(e.tokA))}${cp(esc(label(t, m, 'b')) + ' captain', u(e.tokB))}</div>`; }).join('')}</div>`; })()}
      <div class="grid2" style="grid-template-columns:1fr 1fr"><div class="card"><h2>What to automate</h2>
        <div class="row" style="flex-direction:column;align-items:stretch;gap:8px">
        ${chk('signups', 'Accept signups automatically')}
        <div class="row">${chk('whenFull', 'Make teams when signups are full')}<span class="mut">or at</span><input type="datetime-local" data-change="apfield" data-k="teamsAt" value="${esc(a.teamsAt)}" style="width:210px"></div>
        <div class="row"><label>Team size <input type="number" min="1" max="10" data-change="apfield" data-k="teamSize" value="${a.teamSize}" style="width:70px"></label>${chk('closeSignups', 'Close signups when teams are made')}</div>
        ${chk('checkin', 'Run check-in: remove no-shows when it closes, then fill spots from the waitlist (set the window in Settings)')}
        ${chk('bracket', 'Generate the bracket (seeded by average rank)')}
        <div class="row">${chk('schedule', 'Schedule matches')}<label>gap <input type="number" min="0" data-change="apfield" data-k="gap" value="${a.gap}" style="width:70px"> min</label></div>
        <div class="row">${chk('veto', 'Open the captain map veto')}<label>starts <input type="number" min="0" data-change="apfield" data-k="lead" value="${a.lead}" style="width:70px"> min before the match</label></div>
        ${chk('discord', 'Send everything to Discord (roles, DMs, announcements)')}
        ${chk('live', 'Go live automatically once the party code is shared (also starts OBS if connected)')}
        ${chk('results', 'Accept the result when both captains report the same score')}</div></div>
      <div class="card"><h2>Activity</h2>${(t.autoLog || []).length ? `<div style="max-height:420px;overflow:auto">${t.autoLog.map(l => `<div class="chk2" style="cursor:default;${l.bad ? 'color:var(--amb)' : ''}"><span style="width:62px;color:var(--mut)">${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>${esc(l.msg)}</div>`).join('')}</div>` : '<p class="mut">Nothing yet. Turn autopilot on and it will log every step here.</p>'}</div></div>
      <div class="card"><h2>What stays manual (Valorant can't be controlled from outside)</h2><p class="mut" style="margin:0">• Creating the party/lobby in Valorant (the captain does it and pastes the code) • Playing • The in-game observer camera • Player K/D/A stats (enter them in the match if you want stats pages) • Per-round live score. Everything else above runs by itself.</p></div>`;
  },
  discord(t) {
    if (!dcfg) { loadDcfg(); return '<div class="card">Loading Discord settings…</div>'; }
    const c = dcfg, ok = c.enabled, row = (k, need) => `<div class="row" style="margin:3px 0"><span class="pill ${c.set[k] ? 'pill-on' : ''}">${c.set[k] ? '✓ set' : need ? 'missing' : 'optional'}</span><span class="code" style="font-size:12px">${k}</span></div>`;
    const cp = v => `<div class="row" style="margin:4px 0"><span class="code grow" style="font-size:12px;word-break:break-all">${esc(v)}</span><button class="btn sm" data-act="copyText" data-v="${esc(v)}">Copy</button></div>`;
    return `<div class="page-h"><h1>Discord</h1><span class="tag ${ok ? 'done' : 'tbd'}">${ok ? 'Bot connected' : 'Not set up'}</span><button class="btn sm" data-act="dRefresh">Refresh</button></div>
      <div class="grid2" style="grid-template-columns:1fr 1fr"><div class="card"><h2>What it does</h2>
        <p>• <b>Verify with Discord</b> button on the signup form — proves who the player is and <b>adds them to your server</b> automatically (with a Verified role).</p>
        <p>• <b>/verify</b>, <b>/invite</b> and <b>/team</b> slash commands (team, roster, next match, party code — private to the player).</p>
        <p>• <b>Team roles + private text/voice channels</b> for every team, and players get their team role.</p>
        <p>• An invite link shown on the public site (“Join Discord”).</p>
        <p>• <b>Map veto links:</b> captains get their private link by DM and the public link is posted in your server. The result is posted when the veto finishes. Set each team's <b>Captain</b> in the Teams tab (needs a Discord-verified player).</p>
        <label class="chk" style="margin-top:10px"><input type="checkbox" data-change="dauto" ${S.dAuto ? 'checked' : ''}>Send veto links to Discord automatically when a team veto is opened</label>
        <label class="chk" style="margin-top:10px"><input type="checkbox" data-change="tfield" data-k="requireDiscord" ${t.requireDiscord ? 'checked' : ''} ${ok ? '' : 'disabled'}>Require Discord verification to sign up</label></div>
      <div class="card"><h2>Server settings (Render → Environment)</h2>${row('DISCORD_CLIENT_ID', 1)}${row('DISCORD_CLIENT_SECRET', 1)}${row('DISCORD_BOT_TOKEN', 1)}${row('DISCORD_GUILD_ID', 1)}${row('DISCORD_PUBLIC_KEY', 0)}${row('DISCORD_VERIFIED_ROLE_ID', 0)}${row('DISCORD_INVITE_CHANNEL_ID', 0)}${row('DISCORD_ANNOUNCE_CHANNEL_ID', 0)}
        <p class="mut">PUBLIC_KEY is needed for slash commands. VERIFIED_ROLE_ID = role given on verification. INVITE_CHANNEL_ID = channel the invite points to. ANNOUNCE_CHANNEL_ID = channel for veto links/results (defaults to the invite channel, then the first text channel).</p></div></div>
      <div class="card"><h2>Setup steps</h2><ol style="line-height:1.9;margin:0;padding-left:20px">
        <li>Go to <b>discord.com/developers/applications</b> → New Application.</li>
        <li><b>Bot</b> tab → Reset Token → copy it into <span class="code">DISCORD_BOT_TOKEN</span>.</li>
        <li><b>OAuth2</b> tab → copy Client ID / Client Secret into the env vars, and add this <b>Redirect</b>:${cp(c.redirectUrl)}</li>
        <li><b>General Information</b> → copy <b>Public Key</b> into <span class="code">DISCORD_PUBLIC_KEY</span> and set <b>Interactions Endpoint URL</b> to:${cp(c.interactionsUrl)}<span class="mut">(set this after the env vars are saved and the site has redeployed — Discord tests it immediately)</span></li>
        <li>In Discord: User Settings → Advanced → Developer Mode on → right-click your server → Copy Server ID → <span class="code">DISCORD_GUILD_ID</span>.</li>
        <li>Add the bot to your server${c.botInviteUrl ? `: <a class="btn sm red" target="_blank" href="${esc(c.botInviteUrl)}">Add bot to server</a>` : ' (button appears once the Client ID is set)'}. In Server Settings → Roles, drag the bot's role <b>above</b> the roles it should hand out.</li></ol></div>
      <div class="card"><h2>Discord server template</h2><p class="mut" style="margin-top:0">Don't have a server yet? Make an empty one in Discord, add the bot, then click <b>Build my server</b>. It creates roles (Organizer, Caster, Captain, Verified), channels (rules, announcements, how-to-join, match-links, results, general, find-a-team, support, voice, private staff) and posts the rules and how-to-join. <b>Rebuild existing server</b> does the same for a server you already built (or edited): it re-applies names, colours, topics, permissions and channel order, reposts the rules if they were removed, and refreshes the bot's About Me — it never deletes anything. Then <b>Create template link</b> gives you a <span class="code">discord.new</span> link you can reuse for future tournaments.</p>
        <div class="row"><label class="chk"><input type="checkbox" id="dgate">Only Verified members can see the community channels</label><button class="btn red" data-act="dBuild" ${ok ? '' : 'disabled'}>Build my server</button><button class="btn" data-act="dRebuild" ${ok ? '' : 'disabled'} title="Re-applies names, colours, topics, permissions and order to what already exists. Never deletes anything.">Rebuild existing server</button><button class="btn" data-act="dTemplate" ${ok ? '' : 'disabled'}>Create template link</button></div>
        ${c.templateUrl ? `<h3>Template link</h3>${cp(c.templateUrl)}` : ''}${c.built ? '<p class="mut">Server built ✓ — running it again only adds what is missing.</p>' : ''}</div>
      <div class="card"><h2>Actions</h2><div class="row"><button class="btn red" data-act="dCommands" ${ok ? '' : 'disabled'}>Register slash commands</button><button class="btn red" data-act="dEventAd" data-ping="" ${ok ? '' : 'disabled'}>📣 Post event ad</button><button class="btn" data-act="dEventAd" data-ping="everyone" ${ok ? '' : 'disabled'}>📣 Post ad + @everyone</button><button class="btn" data-act="dDedupe" ${ok ? '' : 'disabled'}>Find &amp; remove duplicate channels</button><button class="btn" data-act="dPickemPost" ${ok ? '' : 'disabled'}>Post pick'em leaderboard</button><button class="btn" data-act="dInvite" ${ok ? '' : 'disabled'}>Create invite link</button><button class="btn" data-act="dTeams" ${ok && t.teams.length ? '' : 'disabled'}>Create team roles &amp; channels</button></div>
        ${c.invite ? `<h3>Invite link</h3>${cp(c.invite)}` : ''}${dResult ? `<h3>Result</h3><pre style="white-space:pre-wrap;margin:0" class="mut">${esc(dResult)}</pre>` : ''}
        <p class="mut">Team roles go to players who verified with Discord (✓ in the Players tab). Running it again only adds missing members — channels aren't duplicated.</p></div>
      ${(() => { if (!dPr) { loadPromo(); return ''; } const pc = dPr.cfg || {}, chk = (k, label) => `<label class="chk"><input type="checkbox" data-change="dpc" data-k="${k}" ${pc[k] ? 'checked' : ''}>${label}</label>`;
        return `<div class="card"><h2>📣 Promotion bot</h2><p class="mut" style="margin:0 0 8px">Runs the advertising for your server by itself. It only posts in <b>your</b> server (and in partner servers that follow your announcements). It never posts into other servers on its own, and there is a daily cap.</p>
        <div class="row">${chk('auto', 'Auto event ads (7 days, 3 days, 1 day, 1 hour before)')}${chk('signups', 'Signup milestones (25 / 50 / 75 / 100%)')}${chk('weekly', 'Weekly digest (Monday 9am)')}${chk('crosspost', 'Send to follower servers')}<label>Max auto posts per day <input type="number" min="1" max="12" style="width:70px" data-change="dpc" data-k="maxPerDay" value="${esc(pc.maxPerDay ?? 4)}"></label></div>
        <div class="row" style="margin-top:8px"><button class="btn" data-act="dPromoNow" ${dcfg && dcfg.enabled ? '' : 'disabled'}>Run promo checks now</button><button class="btn" data-act="dWeeklyNow" ${dcfg && dcfg.enabled ? '' : 'disabled'}>Post the weekly digest now</button><button class="btn" data-act="dFollow" ${dcfg && dcfg.enabled ? '' : 'disabled'} title="Needs Community enabled in Server Settings">Make announcements followable</button><span class="mut">${dPr.sentToday || 0} auto posts today</span></div>
        <h3>🎉 Giveaway</h3><div class="row"><input id="gwp" placeholder="Prize, e.g. $20 gift card" style="flex:2;min-width:200px"><label>Hours <input id="gwh" type="number" min="1" value="24" style="width:70px"></label><label>Winners <input id="gww" type="number" min="1" max="10" value="1" style="width:60px"></label><button class="btn red" data-act="dGiveaway" ${dcfg && dcfg.enabled ? '' : 'disabled'}>Start giveaway</button></div>
        ${(dPr.giveaways || []).map(g => `<div class="team"><div class="grow"><b>${esc(g.prize)}</b> <span class="pill ${g.ended ? '' : 'pill-on'}">${g.ended ? 'ended' : 'running'}</span><small>${g.entries} entries · ${g.ended ? 'winners: ' + (g.winnersList || []).map(u => esc(u)).join(', ') : 'ends ' + esc(new Date(g.endsAt).toLocaleString())}</small></div>${g.ended ? `<button class="btn sm" data-act="dGwEnd" data-id="${esc(g.id)}" data-reroll="1">Reroll</button>` : `<button class="btn sm" data-act="dGwEnd" data-id="${esc(g.id)}">End now</button>`}</div>`).join('') || '<p class="mut" style="margin:6px 0 0">No giveaways yet.</p>'}
        <h3>🏅 Top recruiters</h3>${(dPr.recruiters || []).length ? dPr.recruiters.map((r, i) => `<div class="team"><div class="grow"><b>${i + 1}. ${esc(r.name)}</b></div><span class="pill pill-on">${r.uses} invited</span></div>`).join('') : '<p class="mut" style="margin:6px 0 0">Members get a personal link with <b>/invite</b>. 5 invites earns the Recruiter role.</p>'}
        <p class="mut" style="margin:12px 0 0"><b>Partner network:</b> make your announcements channel followable, then ask other servers to follow it (their mods: open any channel → Channel Settings → Integrations → Follow). Your ads then appear in their server automatically. They can unfollow any time. See <span class="code">docs/DISCORD-NETWORK.md</span>.</p></div>`; })()}
      ${(() => { if (!dTk) { loadTk(); return ''; } const tl = dTk.list || []; return `<div class="card"><h2>🎫 Support tickets</h2><p class="mut" style="margin:0 0 8px">Players click <b>Open a ticket</b> (or type <b>/ticket</b>) and the bot makes a private channel for them and your Organizer role. Organisers can claim and close it; the transcript is saved here. Register the slash commands again to add <b>/ticket</b>.</p>
        <div class="row"><button class="btn red" data-act="dTicketPanel" ${ok ? '' : 'disabled'}>${dTk.panel ? 'Post the ticket panel again' : 'Post the ticket panel'}</button><label>Channel ID <input id="dtkch" placeholder="default: your invite/announcements channel" style="width:260px"></label><button class="btn sm" data-act="dTkRefresh">Refresh</button></div>
        ${tl.length ? tl.map(x => `<div class="team"><div class="grow"><b>#${x.n} · ${esc(x.subject)}</b> <span class="pill ${x.status === 'open' ? 'pill-on' : ''}">${x.status}</span>${x.claimedName ? ` <span class="mut">claimed by ${esc(x.claimedName)}</span>` : ''}<small>${esc(x.openerName)} · ${esc(new Date(x.at).toLocaleString())}${x.closedAt ? ' · closed ' + esc(new Date(x.closedAt).toLocaleString()) + ' by ' + esc(x.closedBy || '') : ''}</small></div>${x.transcript ? `<button class="btn sm" data-act="dTranscript" data-n="${x.n}">Transcript</button>` : ''}</div>`).join('') : '<p class="mut" style="margin:10px 0 0">No tickets yet.</p>'}</div>`; })()}`;
  },
  settings(t) {
    return `<div class="card"><h2>Tournament</h2><div class="row"><input id="sn" value="${esc(t.name)}" data-change="rename">
      <label>Default <select data-change="bo">${[1, 3, 5].map(n => `<option ${t.bo === n ? 'selected' : ''} value="${n}">BO${n}</option>`).join('')}</select></label>
      <label>Format <select data-change="tfield" data-k="format" ${t.generated ? 'disabled title="Reset the bracket to change the format"' : ''}>${Object.entries(VT.FORMATS).map(([k, v]) => `<option value="${k}" ${VT.fmtOf(t) === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Seeding <select data-change="tfield" data-k="seeding" ${t.generated ? 'disabled' : ''}><option value="rank" ${t.seeding === 'rank' ? 'selected' : ''}>By average rank</option><option value="order" ${t.seeding === 'order' ? 'selected' : ''}>Team list order</option><option value="random" ${t.seeding === 'random' ? 'selected' : ''}>Random</option></select></label>
      ${VT.fmtOf(t) === 'groups' ? `<label>Groups <select data-change="tfield" data-k="groupCount" ${t.generated ? 'disabled' : ''}>${[2, 3, 4].map(n => `<option value="${n}" ${(t.groupCount || VT.groupCount(t)) === n ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}
      ${VT.fmtOf(t) === 'swiss' ? `<label>Swiss rounds <input type="number" min="2" max="10" style="width:70px" data-change="tfield" data-k="swissRounds" value="${t.swissRounds || VT.swissTotal(t)}" ${t.generated ? 'disabled' : ''}></label>` : ''}
      <label>Final <select data-change="fbo">${[1, 3, 5].map(n => `<option ${t.finalsBo === n ? 'selected' : ''} value="${n}">BO${n}</option>`).join('')}</select></label></div>
      <p class="mut">Format changes apply to new vetoes only.</p>
      <h3>Public page</h3><textarea data-change="tfield" data-k="description" rows="9" placeholder="${esc(VT.autoDescription(t))}">${esc(t.description || '')}</textarea>
      <h3>Rules &amp; prizes (public "Info" tab)</h3><div class="row" style="align-items:flex-start"><textarea data-change="tfield" data-k="rules" rows="6" style="flex:1;min-width:240px" placeholder="Rules, one per line…">${esc(t.rules || '')}</textarea><textarea data-change="tfield" data-k="prizes" rows="6" style="flex:1;min-width:240px" placeholder="Prizes, e.g. 1st — $200 · 2nd — $100">${esc(t.prizes || '')}</textarea></div><div class="sp"></div>
      <textarea data-change="sponsorsText" rows="3" placeholder="Sponsors, one per line:  Name | https://link | https://logo-url (optional)">${esc((t.sponsors || []).map(x => [x.name, x.url, x.logo].filter((v, i) => v || i < 1).join(' | ')).join('\n'))}</textarea>
      <h3>Check-in &amp; waitlist</h3><div class="row"><label>Check-in opens <input type="datetime-local" data-change="tfield" data-k="checkinFrom" value="${esc(t.checkinFrom || '')}"></label><label>closes <input type="datetime-local" data-change="tfield" data-k="checkinTo" value="${esc(t.checkinTo || '')}"></label>
        <label class="chk"><input type="checkbox" data-change="tfield" data-k="waitlist" ${t.waitlist !== false ? 'checked' : ''}>Waitlist when full</label></div><p class="mut" style="margin:4px 0">Leave both check-in times empty to skip check-in. Players check in on their personal page (link shown after signup). Autopilot can remove no-shows and fill the spots from the waitlist.</p>
      <h3>Announcements</h3><div class="row"><input id="nt" placeholder="Title" style="flex:1;min-width:160px"><input id="nb" placeholder="Message" style="flex:3;min-width:220px"><button class="btn red" data-act="postNews">Post</button></div>
      ${(t.news || []).map(n => `<div class="team"><div class="grow"><b>${esc(n.title)}</b> <span class="mut">· ${esc(new Date(n.at).toLocaleString())}</span><small>${esc(n.body)}</small></div><button class="btn sm" data-act="delNews" data-id="${esc(n.id)}">✕</button></div>`).join('')}
      <div class="sp"></div>
      <div class="row"><p class="mut grow" style="margin:4px 0">${t.description ? 'Your own description is shown. Clear the box to go back to the automatic one.' : 'Empty = automatic: the grey text above is shown on the public page and updates when you change the format, dates or signups.'}</p><button class="btn sm" data-act="autoDesc">${t.description ? 'Replace with automatic text' : 'Copy automatic text to edit'}</button></div><div class="sp"></div>
      <div class="row"><label>Time zone <select data-change="tfield" data-k="tz">${VT.TZ_LIST.map(([v, n]) => `<option value="${v}" ${(t.tz || VT.DEF_TZ) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>Start <input type="datetime-local" data-change="tfield" data-k="startDate" value="${esc(t.startDate || '')}"></label><span class="mut" style="font-size:12px">all times on this page are in the zone selected</span>
      <label>Max teams <input type="number" min="2" style="width:80px" data-change="tfield" data-k="maxTeams" value="${t.maxTeams ?? 16}"></label>
      <label>Max players <input type="number" min="2" style="width:80px" data-change="tfield" data-k="maxPlayers" value="${t.maxPlayers ?? 50}"></label>
      <label class="chk"><input type="checkbox" data-change="tfield" data-k="signupsOpen" ${t.signupsOpen ? 'checked' : ''}>Signups open</label>
      <label class="chk"><input type="checkbox" data-change="tfield" data-k="publicCodes" ${t.publicCodes ? 'checked' : ''}>Show party codes publicly</label></div>
      <div class="row"><label>Stream link <input type="url" style="min-width:260px" placeholder="https://twitch.tv/…" data-change="tfield" data-k="stream" value="${esc(t.stream || '')}"></label>
      <label class="chk"><input type="checkbox" data-change="tfield" data-k="archived" ${t.archived ? 'checked' : ''}>Archived (moves to "Past tournaments" on the public site)</label></div></div>
      <div class="card"><h2>📣 Promote</h2><p class="mut" style="margin:0 0 8px">Ready-made promo images (square, banner, story) and a caption with your link, dates and prizes. Post them on Discord, X, Instagram, Reddit or send them to friends.</p><div class="row"><a class="btn red" target="_blank" href="${esc(base())}/promo.html?t=${encodeURIComponent(t.id)}">Open promo kit</a></div></div>
      <div class="card"><h2>💰 Prizes &amp; payouts</h2><p class="mut" style="margin:0 0 8px">One per line: <b>Place | Amount | Winner | paid</b> (type "paid" when sent). Shown on the public Info tab.</p>
        <textarea data-change="payoutsText" rows="4" placeholder="1st | $200 | Alpha Wolves | paid&#10;2nd | $100 | Bravo Squad">${esc((t.payouts || []).map(x => [x.place, x.amount, x.winner, x.paid ? 'paid' : ''].join(' | ').replace(/( \| )+$/, '')).join('\n'))}</textarea>
        <div class="row" style="margin-top:8px"><button class="btn sm" data-act="payoutWinner">Fill 1st place with the champion</button><span class="mut">${(t.payouts || []).filter(x => !x.paid).length} unpaid of ${(t.payouts || []).length}</span></div></div>
      <div class="card"><h2>Version history</h2><p class="mut" style="margin:0 0 8px">Automatic snapshots of everything, taken as you work. Restoring snapshots the current data first, so you can undo it.</p><div class="row"><button class="btn" data-act="history">View versions</button><button class="btn" data-act="dupT">Duplicate this tournament</button></div></div>
      ${D ? hostCard() : ''}
      <div class="card"><h2>Exports</h2><div class="row"><button class="btn" data-act="csvPlayers">Players (CSV)</button><button class="btn" data-act="csvResults">Results (CSV)</button><button class="btn" data-act="csvStandings">Standings (CSV)</button><button class="btn" data-act="csvStats">Player stats (CSV)</button><button class="btn" data-act="hlExport">Highlights (.txt)</button></div></div>
      <div class="card"><h2>Data</h2><div class="row"><button class="btn" data-act="export">Export all (JSON)</button><button class="btn" data-act="import">Import</button>
      <button class="btn" data-act="delT" style="color:var(--red)">Delete this tournament</button></div><input type="file" id="file" accept=".json" hidden></div>`;
  }
};
function hostCard() {
  const lan = /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(location.hostname), urls = lan ? ((hostInfo && hostInfo.urls) || []) : [];
  return `<div class="card"><h2>Public site</h2><p class="mut">Share this address with players. It shows the live bracket, matches, teams and the signup form.</p>
    ${[location.origin, ...urls].map(u => `<div class="row" style="margin:4px 0"><span class="code grow">${esc(u)}</span><button class="btn sm" data-act="copyText" data-v="${esc(u)}">Copy</button></div>`).join('')}
    <p class="mut">Organizer login: your admin key. Your data is saved on the server and mirrored in this browser. Use <b>Export all</b> below for a backup file.</p></div>`;
}
function matchCard(t, m) {
  const row = s => { const win = m.winner && m.winner === m[s]; const lose = m.winner && !win && m[s]; return `<div class="t ${win ? 'w' : lose ? 'l' : ''}"><span>${esc(label(t, m, s))}</span><b>${m.bye ? '' : esc(m[s === 'a' ? 'sa' : 'sb'])}</b></div>`; };
  return `<div class="m" data-act="open" data-id="${m.id}">${row('a')}${row('b')}<div class="f"><span>${m.live ? '<b style="color:var(--red)">● LIVE</b> ' : ''}${m.code ? '🔑 ' + esc(m.code) : ''}</span><span>${m.time ? esc(m.time.replace('T', ' ')) : ''}</span></div></div>`;
}

function render() {
  const t = cur();
  $('#sel').innerHTML = S.list.map(x => `<option value="${x.id}" ${x.id === S.cur ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
  $('#sel').style.display = t ? '' : 'none';
  $('#tabs').style.display = t ? '' : 'none';
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  $('#main').innerHTML = t ? storageBanner() + (views[S.tab] || views.overview)(t) : '<div class="empty"><h2>No tournaments yet</h2><p>Create one to manage teams, brackets, party codes and map vetoes.</p><button class="btn red" data-act="demoT">Load demo tournament</button></div>';
  { const on = S.list.filter(x => ap(x).on).length, el = $('#apst'); if (el) { el.textContent = on ? '⚡ Autopilot ON' : ''; el.style.color = 'var(--grn)'; } }
  renderModal();
  placePreview();
  save();
}
function placePreview() {
  const w = $('#pvwrap'), slot = $('#pvslot'), t = cur(); if (!w) return;
  if (!slot || !t) { w.hidden = true; return; }
  const f = w.querySelector('iframe'), src = location.origin + '/overlay.html?t=' + t.id + '&mode=program';
  if (f.dataset.src !== src) { f.src = src; f.dataset.src = src; }
  const r = slot.getBoundingClientRect(); w.hidden = false; w.style.left = r.left + scrollX + 'px'; w.style.top = r.top + scrollY + 'px';
}
addEventListener('resize', placePreview); new ResizeObserver(() => placePreview()).observe(document.body);

function renderModal() {
  const t = cur(), dlg = $('#dlg'), m = t && modal && t.matches.find(x => x.id === modal);
  if (t && pmodal) {
    const o = VT.playerStats(t).find(x => x.p.id === pmodal);
    if (o) {
      dlg.innerHTML = `<div class="dh"><b>Player profile</b><button class="btn sm" data-act="close">✕</button></div><div class="db">${VT.profileHtml(t, o)}<h3>Edit</h3><div class="row">
        <label>Rank <select data-change="pfield" data-id="${o.p.id}" data-k="rank">${VT.RANKS.map(r => `<option ${r === o.p.rank ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
        <label>Role <select data-change="pfield" data-id="${o.p.id}" data-k="role">${VT.ROLES.map(r => `<option ${r === o.p.role ? 'selected' : ''}>${r}</option>`).join('')}</select></label></div></div>`;
      if (!dlg.open) dlg.showModal(); return;
    }
    pmodal = null;
  }
  if (!m) { if (dlg.open) dlg.close(); return; }
  const A = label(t, m, 'a'), B = label(t, m, 'b'), v = m.veto, ready = m.a && m.b, nm = k => (k === 'a' ? A : B);
  let veto = '';
  const cv = vetoStore[m.id], vu = k => `${location.origin}/veto.html?m=${m.id}${k ? '&k=' + k : ''}`;
  if (cv) {
    const done = v && v.steps.every(s => s.map && (s.act === 'ban' || s.side)), cvRow = (l, u) => `<div class="row" style="margin:4px 0"><b style="min-width:150px">${l}</b><span class="code grow" style="font-size:12px;word-break:break-all">${esc(u)}</span><button class="btn sm" data-act="copyText" data-v="${esc(u)}">Copy</button></div>`;
    veto = `<div class="card" style="margin:0"><div class="row"><b class="grow">Team veto page ${done ? '<span class="tag done">complete</span>' : '<span class="tag live">in progress</span>'}</b><button class="btn sm" data-act="cvDiscord" data-id="${m.id}">Send to Discord</button><button class="btn sm" data-act="cvReset" data-id="${m.id}">Reset</button></div>${cvMsg[m.id] ? `<pre style="white-space:pre-wrap;margin:8px 0 0;font-size:13px" class="mut">${esc(cvMsg[m.id])}</pre>` : ''}
      <p class="mut">Send each captain their private link. They ban, pick and choose sides themselves, in turn. Everyone else can watch the public link.</p>
      ${cvRow(esc(A) + ' captain', vu(cv.tokA))}${cvRow(esc(B) + ' captain', vu(cv.tokB))}${cvRow('Public / spectators', vu(''))}
      ${v ? `<div class="steps" style="margin-top:10px">${v.steps.map(s => `<div class="step ${s.act}"><span class="k">${s.act}</span><span class="grow">${s.map ? '<b>' + esc(s.map) + '</b>' : '<span class="mut">—</span>'} ${s.team ? '<span class="mut">· ' + esc(nm(s.team)) + '</span>' : ''}</span>${s.side ? `<span class="tag done">${esc(nm(s.sideTeam))}: ${s.side}</span>` : ''}</div>`).join('')}</div>` : ''}</div>`;
  } else if (!ready) veto = '<p class="mut">Waiting for both teams.</p>';
  else if (!v) veto = `<div class="row"><button class="btn red" data-act="cvOpen" data-id="${m.id}" ${t.pool.length < 3 ? 'disabled' : ''}>Open team veto page (captains vote)</button><span class="mut">or</span><button class="btn" data-act="vetoStart" data-id="${m.id}" ${t.pool.length < 3 ? 'disabled' : ''}>Run it myself (${boOf(t, m)} · ${t.pool.length} maps)</button></div>${t.pool.length < 3 ? '<span class="mut">Add maps in the Maps tab first.</span>' : ''}`;
  else {
    const ci = curStep(v), st = ci >= 0 ? v.steps[ci] : null;
    const used = v.steps.map(s => s.map).filter(Boolean);
    veto = `<div class="grid2" style="grid-template-columns:1fr 1fr">
      <div class="steps">${v.steps.map((s, i) => `<div class="step ${s.act} ${i === ci ? 'cur' : ''}"><span class="k">${s.act}</span><span class="grow">${s.map ? '<b>' + esc(s.map) + '</b>' : '<span class="mut">—</span>'} ${s.team ? '<span class="mut">· ' + esc(nm(s.team)) + '</span>' : ''}</span>
        ${s.map && s.act !== 'ban' ? (s.side ? `<span class="tag done">${esc(nm(s.sideTeam))}: ${s.side}</span>` : (s.act === 'pick' ? `<span class="mut">${esc(nm(s.sideTeam))} picks side:</span> ` + sideBtns(m.id, i, [s.sideTeam]) : sideBtns(m.id, i, ['a', 'b'], nm))) : ''}</div>`).join('')}</div>
      <div>${st ? `<h3>${st.act === 'decider' ? 'Decider' : esc(nm(st.team)) + ' — ' + st.act}</h3><div class="maps">${v.pool.map(mp => `<div class="map ${used.includes(mp) ? 'off' : ''}" style="background:${VT.mapBg(mp, 'wide')}" ${used.includes(mp) ? '' : `data-act="vetoMap" data-id="${m.id}" data-map="${esc(mp)}"`}>${esc(mp)}</div>`).join('')}</div>` : '<h3>Veto complete</h3>'}
      <div class="sp"></div><div class="row"><button class="btn sm" data-act="vetoUndo" data-id="${m.id}">Undo</button><button class="btn sm" data-act="vetoReset" data-id="${m.id}">Reset veto</button></div></div></div>`;
  }
  const tp = id => t.players.filter(p => p.teamId === id);
  const inp = (pid, f, v) => `<input data-change="mstat" data-id="${m.id}" data-pid="${pid}" data-f="${f}" value="${esc(v ?? '')}" ${f === 'agent' ? 'list="agents" style="width:120px" placeholder="Agent"' : 'type="number" min="0" style="width:62px" placeholder="' + f.toUpperCase() + '"'}>`;
  const statsBlock = ready ? [['a', A], ['b', B]].map(([k, nm2]) => `<h4 style="margin:10px 0 4px">${esc(nm2)}</h4>${tp(m[k]).length ? `<table class="st"><tr><th>Player</th><th>Agent</th><th>K</th><th>D</th><th>A</th><th>ACS</th></tr>${tp(m[k]).map(p => { const s = (m.stats && m.stats[p.id]) || {}; return `<tr><td>${esc(p.riotId)}</td><td>${inp(p.id, 'agent', s.agent)}</td><td>${inp(p.id, 'k', s.k)}</td><td>${inp(p.id, 'd', s.d)}</td><td>${inp(p.id, 'a', s.a)}</td><td>${inp(p.id, 'acs', s.acs)}</td></tr>`; }).join('')}</table>` : '<p class="mut">No players on this team — assign players in the Players tab.</p>'}`).join('') + `<datalist id="agents">${VT.AGENTS.map(a => `<option value="${a}">`).join('')}</datalist>` : '<p class="mut">Waiting for both teams.</p>';
  $('#dlg').innerHTML = `<div class="dh"><b>${roundName(t, m)} · BO${boOf(t, m)}</b><button class="btn sm" data-act="close">✕</button></div><div class="db">
    <h2>${esc(A)} <span class="mut">vs</span> ${esc(B)}</h2>
    <div class="row"><label>Party code <input class="code" id="mc" size="12" value="${esc(m.code)}" data-change="field" data-id="${m.id}" data-k="code"></label>
    <button class="btn sm" data-act="copyCode" data-id="${m.id}">Copy</button>
    <label>Time <input type="datetime-local" value="${esc(m.time)}" data-change="field" data-id="${m.id}" data-k="time"></label>
    <label>VOD link <input type="url" placeholder="https://…" value="${esc(m.vod || '')}" data-change="field" data-id="${m.id}" data-k="vod"></label></div>
    ${m.winner || !m.a || !m.b ? '' : `<h3>Loadouts <span class="mut" style="font-weight:400;font-size:12px">(shown on the "Win condition + loadouts" overlay)</span></h3><div class="grid2" style="grid-template-columns:1fr 1fr">${[m.a, m.b].map(id => `<div><b>${esc(teamOf(t, id).name)}</b>${t.players.filter(p => p.teamId === id).slice(0, 5).map(p => { const l = ((m.cur || {}).loadout || {})[p.id] || {}; return `<div class="row" style="margin:3px 0"><span class="grow">${esc((p.riotId || '').split('#')[0])}</span><select data-change="loadout" data-id="${m.id}" data-pid="${p.id}" data-f="gun"><option value="">—</option>${Object.entries(VT.GUNS).map(([k, v]) => `<optgroup label="${k}">${v.map(g => `<option ${l.gun === g ? 'selected' : ''}>${g}</option>`).join('')}</optgroup>`).join('')}</select><select data-change="loadout" data-id="${m.id}" data-pid="${p.id}" data-f="armor"><option value="">No armor</option>${VT.ARMOR.map(a => `<option ${l.armor === a ? 'selected' : ''}>${a}</option>`).join('')}</select></div>`; }).join('')}</div>`).join('')}</div><div class="row"><label>Credits ${esc(teamOf(t, m.a).name)} <input type="number" min="0" style="width:90px" data-change="econ" data-id="${m.id}" data-f="a" value="${esc(((m.cur || {}).econ || {}).a ?? '')}"></label><label>${esc(teamOf(t, m.b).name)} <input type="number" min="0" style="width:90px" data-change="econ" data-id="${m.id}" data-f="b" value="${esc(((m.cur || {}).econ || {}).b ?? '')}"></label><button class="btn sm" data-act="clearLoadout" data-id="${m.id}">Clear all (new round)</button></div>`}
    <h3>Result</h3><div class="row">${esc(A)} <input type="number" min="0" size="3" style="width:60px" id="sa" value="${esc(m.sa)}"> – <input type="number" min="0" style="width:60px" id="sb" value="${esc(m.sb)}"> ${esc(B)}
    <button class="btn red" data-act="result" data-id="${m.id}" ${ready ? '' : 'disabled'}>Save final result</button>
    ${m.winner ? '' : `<span class="mut">Map</span><select id="lm">${['', ...((m.veto ? m.veto.steps.filter(x => x.map && x.act !== 'ban').map(x => x.map) : t.pool))].map(x => `<option ${(m.cur && m.cur.map) === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><span class="mut">Rounds</span><input type="number" min="0" id="ra" style="width:56px" value="${esc(m.cur ? m.cur.ra : '')}">–<input type="number" min="0" id="rb" style="width:56px" value="${esc(m.cur ? m.cur.rb : '')}"><button class="btn" data-act="liveScore" data-id="${m.id}" ${ready ? '' : 'disabled'}>${m.live ? 'Update live score' : '● Go live'}</button>${m.live ? `<button class="btn" data-act="endLive" data-id="${m.id}">End live</button>` : ''}`}
    ${!m.winner && ready ? `<button class="btn sm" data-act="forfeit" data-id="${m.id}" data-w="a" title="Walkover: ${esc(A)} advances">${esc(A)} wins by forfeit</button><button class="btn sm" data-act="forfeit" data-id="${m.id}" data-w="b">${esc(B)} wins by forfeit</button>` : ''}
    ${m.winner && !m.bye ? `<button class="btn" data-act="clearResult" data-id="${m.id}">Clear</button><span class="tag done">Winner: ${esc(teamOf(t, m.winner).name)}</span>` : ''}</div>
    <h3>Map veto</h3>${veto}
    <h3>Player stats</h3>${statsBlock}
    ${m.a && m.b ? `<div class="row"><button class="btn sm" data-act="importVal" data-id="${m.id}" title="Fill K/D/A, agents, ACS and round score from the finished custom game">⬇ Import stats from Valorant (finished game)</button></div>` : ''}
    <h3>Highlights</h3><div class="row"><button class="btn sm" data-act="hlMark" data-id="${m.id}">⭐ Mark highlight now</button><span class="mut">${(m.hl || []).length} marked (timestamps for the editor; export in Settings)</span></div>
    <h3>Notes</h3><textarea data-change="field" data-id="${m.id}" data-k="notes">${esc(m.notes)}</textarea>
    <div class="sp"></div><button class="btn" data-act="copySummary" data-id="${m.id}">Copy match summary (for Discord)</button></div>`;
  if (!dlg.open) dlg.showModal();
}
const sideBtns = (id, i, teams, nm) => teams.map(tm => ['Attack', 'Defend'].map(sd => `<button class="btn sm" data-act="vetoSide" data-id="${id}" data-i="${i}" data-team="${tm}" data-side="${sd}">${nm ? esc(nm(tm)) + ' ' : ''}${sd[0]}</button>`).join('')).join(' ');

// ---------- dialogs ----------
function formDialog(title, html, onOk) {
  const d = document.createElement('dialog'); d.innerHTML = `<form method="dialog"><div class="dh"><b>${title}</b></div><div class="db">${html}<div class="sp"></div><div class="row"><button class="btn red" value="ok">OK</button><button class="btn" value="cancel" formnovalidate>Cancel</button></div></div></form>`;
  document.body.appendChild(d); d.addEventListener('close', () => { if (d.returnValue === 'ok') onOk(d); d.remove(); }); d.showModal(); d.querySelector('input,textarea')?.focus();
}

// ---------- actions ----------
const M = id => cur().matches.find(m => m.id === id);
const actions = {
  tab: d => { S.tab = d.tab; render(); },
  newT: () => formDialog('New tournament', `<div class="row"><input name="n" placeholder="Tournament name" style="flex:1" autofocus>
    <label>Default <select name="bo"><option value="1">BO1</option><option value="3">BO3</option></select></label><label>Final <select name="fbo"><option value="1">BO1</option><option value="3" selected>BO3</option><option value="5">BO5</option></select></label>
    <label>Format <select name="fmt">${Object.entries(VT.FORMATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label></div>`, d => {
    const f = d.querySelector('form'), t = { id: uid(), name: f.n.value.trim() || 'Untitled tournament', format: f.fmt.value, seeding: 'rank', bo: +f.bo.value, finalsBo: +f.fbo.value, teams: [], matches: [], generated: false, pool: DEFAULT_POOL.slice(), players: [], maxPlayers: 50, signupsOpen: false, maxTeams: 16, description: '', startDate: '', publicCodes: false };
    S.list.push(t); S.cur = t.id; S.tab = 'overview'; render();
  }),
  addTeam: () => { const t = cur(), n = $('#tn').value.trim(); if (!n) return toast('Enter a team name'); const tm = { id: uid(), name: n, players: '' }; t.teams.push(tm);
    $('#tp').value.split('\n').map(x => x.trim()).filter(Boolean).forEach(r => t.players.push({ id: uid(), riotId: r, discord: '', rank: 'Unranked', role: 'Flex', agent: '', teamId: tm.id })); render(); $('#tn').focus(); },
  bulk: () => formDialog('Bulk add teams', '<p class="mut">One team name per line.</p><textarea name="b" style="height:220px"></textarea>', d => {
    d.querySelector('form').b.value.split('\n').map(s => s.trim()).filter(Boolean).forEach(n => cur().teams.push({ id: uid(), name: n, players: '' })); render(); }),
  shuffle: () => { const a = cur().teams; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } render(); },
  up: d => { const a = cur().teams, i = +d.i; if (i > 0) { [a[i], a[i - 1]] = [a[i - 1], a[i]]; render(); } },
  down: d => { const a = cur().teams, i = +d.i; if (i < a.length - 1) { [a[i], a[i + 1]] = [a[i + 1], a[i]]; render(); } },
  delTeam: d => { const t = cur(), x = t.teams[+d.i]; if (x && confirm('Remove team "' + x.name + '"? Its players become unassigned.')) { t.players.forEach(p => { if (p.teamId === x.id) p.teamId = null; }); t.teams.splice(+d.i, 1); render(); } },
  addPlayer: () => { const r = $('#pr').value.trim(); if (!/^.{1,32}#[A-Za-z0-9]{2,8}$/.test(r)) return toast('Riot ID must look like Name#TAG'); const t = cur(); if (t.players.some(p => p.riotId.toLowerCase() === r.toLowerCase())) return toast('Already added'); t.players.push({ id: uid(), riotId: r, discord: $('#pd').value.trim(), rank: $('#pk').value, role: $('#pl').value, agent: '', party: $('#pp').value.trim(), teamId: null }); render(); },
  delPlayer: d => { const t = cur(), p = t.players.find(x => x.id === d.id); if (p && confirm('Remove ' + p.riotId + '?')) { t.players = t.players.filter(x => x.id !== d.id); sel.delete(d.id); render(); } },
  selUn: () => { cur().players.filter(p => !p.teamId).forEach(p => sel.add(p.id)); render(); },
  unassignAll: () => { if (confirm('Remove every player from their team?')) { cur().players.forEach(p => { p.teamId = null; }); render(); } },
  makeTeam: () => { const t = cur(); if (t.generated) return toast('Reset the bracket first'); if (!sel.size) return toast('Select players first'); formDialog('New team', '<input name="n" placeholder="Team name" style="width:100%" autofocus>', d => { const n = d.querySelector('form').n.value.trim() || 'Team ' + (t.teams.length + 1), tm = { id: uid(), name: n, players: '' }; t.teams.push(tm); t.players.forEach(p => { if (sel.has(p.id)) p.teamId = tm.id; }); sel.clear(); render(); }); },
  teamMaker: () => teamMakerDialog(),
  autoBalance: () => { const t = cur(); if (t.generated) return toast('Reset the bracket first'); const un = t.players.filter(p => !p.teamId); if (un.length < 2) return toast('Need at least 2 unassigned players');
    formDialog('Auto-balance teams', `<div class="row"><label>Team size <input name="sz" type="number" min="1" value="5" style="width:70px"></label><label>Name prefix <input name="px" value="Team"></label></div><p class="mut">${un.length} unassigned players are split into balanced new teams by rank (snake draft).</p>`, d => {
      const f = d.querySelector('form'), size = Math.max(1, +f.sz.value || 5), n = Math.max(1, Math.ceil(un.length / size)), px = f.px.value.trim() || 'Team';
      const ranked = [...un].sort((a, b) => VT.RANKS.indexOf(b.rank) - VT.RANKS.indexOf(a.rank) || Math.random() - .5);
      const teams = Array.from({ length: n }, (_, i) => ({ id: uid(), name: `${px} ${t.teams.length + i + 1}`, players: '' }));
      ranked.forEach((p, i) => { const r = Math.floor(i / n), k = i % n; p.teamId = teams[r % 2 ? n - 1 - k : k].id; });
      t.teams.push(...teams); render(); toast(n + ' teams created'); }); },
  openPlayer: d => { pmodal = d.id; modal = null; renderModal(); },
  statSort: d => { statSort = d.k; render(); },
  togglePool: d => { const t = cur(); t.pool = t.pool.includes(d.map) ? t.pool.filter(x => x !== d.map) : S.allMaps.filter(m => m === d.map || t.pool.includes(m)); render(); },
  copyText: d => copy(d.v),
  csvStandings: () => { const t = cur(), q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"'; const st = VT.standings(t); dl(`standings-${t.name}.csv`, ['Pos,Team,Played,Wins,Losses,For,Against,Diff', ...st.map((r, i) => [i + 1, q(r.name), r.p, r.w, r.l, r.pf, r.pa, r.pf - r.pa].join(','))].join('\n')); },
  csvStats: () => { const t = cur(), q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"'; dl(`player-stats-${t.name}.csv`, ['Player,Team,Maps,Wins,Losses,Kills,Deaths,Assists,K/D,Avg ACS,Top agent', ...VT.playerStats(t).filter(o => o.matches > 0).map(o => [q(o.p.riotId), q(o.team), o.matches, o.w, o.l, o.k, o.d, o.a, o.d ? (o.k / o.d).toFixed(2) : o.k, o.acsN ? Math.round(o.acsSum / o.acsN) : '', q(o.top[0] || '')].join(','))].join('\n')); },
  importVal: async d => { const t = cur(), m = M(d.id), seeds = t.players.filter(p => p.teamId === m.a && /#/.test(p.riotId)).slice(0, 3); let res = null, err = '';
    if (!seeds.length) return toast('Team A needs players with Riot IDs first');
    toast('Looking for finished custom games…');
    for (const s of seeds) { try { const r = await api('/api/admin/valorant-matches?riotId=' + encodeURIComponent(s.riotId)); if (r.matches.length) { res = r; break; } } catch (e) { err = e.message; if (/not set up|rejected/i.test(e.message)) break; } }
    if (!res) return toast(err || 'No finished custom games found for these players yet');
    const mine = new Map(); t.players.filter(p => p.teamId === m.a || p.teamId === m.b).forEach(p => mine.set(p.riotId.toLowerCase(), p));
    const d2 = document.createElement('dialog'); d2.innerHTML = `<form method="dialog"><div class="dh"><b>Import stats from Valorant</b></div><div class="db"><p class="mut">Recent custom games for ${esc(res.riotId)}. Pick the one that was this match; K/D/A, agent and ACS are filled for every player we can match by Riot ID.</p>${res.matches.map((g, i) => { const hit = g.players.filter(p => mine.has(p.riotId.toLowerCase())).length; const sc = Object.values(g.teams).map(x => x.roundsWon).join('–'); return `<div class="team"><div class="grow"><b>${esc(g.map || 'Unknown map')}</b> <span class="mut">${esc(sc)} · ${g.startedAt ? esc(new Date(g.startedAt).toLocaleString()) : ''} · ${hit}/10 of your players</span></div><button class="btn sm red" value="${i}">Import</button></div>`; }).join('')}<div class="sp"></div><button class="btn" value="cancel" formnovalidate>Cancel</button></div></form>`;
    document.body.appendChild(d2); d2.addEventListener('close', () => { const i = d2.returnValue; d2.remove(); if (!/^\d+$/.test(i)) return; applyValMatch(t, m, res.matches[+i], mine); }); d2.showModal(); },
  hlMark: d => { const m = M(d.id), note = prompt('Highlight note (optional)', '') ; if (note === null) return; m.hl = m.hl || []; m.hl.push({ at: Date.now(), note: note.slice(0, 120) }); save(); render(); toast('Highlight marked'); },
  hlExport: () => { const t = cur(), lines = []; t.matches.filter(m => (m.hl || []).length).forEach(m => { lines.push(`${roundName(t, m)}: ${label(t, m, 'a')} vs ${label(t, m, 'b')}`); m.hl.forEach(h => lines.push(`  ${new Date(h.at).toLocaleTimeString()}  ${h.note || '(highlight)'}`)); lines.push(''); }); if (!lines.length) return toast('No highlights marked yet'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain' })); a.download = 'highlights.txt'; a.click(); },
  csvPlayers: () => { const t = cur(), q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"', team = p => (t.teams.find(x => x.id === p.teamId) || {}).name || ''; dl(`players-${t.name}.csv`, ['Riot ID,Discord,Rank,Role,Party,Team,Checked in', ...t.players.map(p => [p.riotId, p.discord, p.rank, p.role, p.party, team(p), p.checkedIn ? 'yes' : ''].map(q).join(','))].join('\n')); },
  csvResults: () => { const t = cur(), q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"'; dl(`results-${t.name}.csv`, ['Round,Team A,Team B,Score A,Score B,Winner,Time,Map(s)', ...t.matches.filter(m => !m.bye && !m.dead).map(m => [roundName(t, m), label(t, m, 'a'), label(t, m, 'b'), m.sa, m.sb, m.winner ? teamOf(t, m.winner).name : '', m.time, (m.veto ? m.veto.steps.filter(s => s.map && s.act !== 'ban').map(s => s.map).join(' / ') : '')].map(q).join(','))].join('\n')); },
  csvImport: () => $('#csvf').click(),
  verifyP: d => { const p = cur().players.find(x => x.id === d.id); if (p) { p.verifiedRank = p.rank; p.tracker = { ...(p.tracker || {}), tier: p.rank, manual: true }; p.trackerErr = ''; render(); toast(p.riotId + ': rank marked verified'); } },
  lookupOne: async d => { const p = cur().players.find(x => x.id === d.id); const r = await lookupPlayer(p); render(); toast(r === true ? `${p.riotId}: ${p.verifiedRank}` : r.message); },
  lookupAll: async () => { const t = cur(); let st; try { st = await api('/api/admin/lookup/status'); } catch { st = { configured: false }; }
    if (!st.configured) return alert('Rank lookup needs a free API key.\n\n1. Get a "Basic" key from the HenrikDev community API (their Discord, docs.henrikdev.xyz).\n2. Add it on the server as HENRIK_API_KEY (Render → Environment) and redeploy.\n\nThe tracker.gg links next to each player work without a key.');
    const todo = t.players.filter(p => !p.tracker || Date.now() - p.tracker.at > 24 * 3600e3); if (!todo.length) return toast('Everyone was checked in the last 24 hours');
    if (!confirm(`Look up ${todo.length} players? This takes about ${Math.ceil(todo.length * 2.5 / 60)} min (rate-limited).`)) return;
    let ok = 0, bad = 0; for (let i = 0; i < todo.length; i++) { toast(`Checking ranks… ${i + 1}/${todo.length}`); const r = await lookupPlayer(todo[i]); r === true ? ok++ : bad++; if (r !== true && /rate limited|key was rejected/.test(r.message)) { toast(r.message); break; } render(); await new Promise(res => setTimeout(res, 2500)); }
    render(); const mism = t.players.filter(p => p.verifiedRank && p.verifiedRank !== p.rank).length; toast(`${ok} looked up${bad ? ', ' + bad + ' failed' : ''}${mism ? ' · ' + mism + ' rank mismatch(es)' : ''}`); },
  useVerified: () => { const t = cur(); let n = 0; t.players.forEach(p => { if (p.verifiedRank && p.verifiedRank !== p.rank) { p.rank = p.verifiedRank; n++; } }); render(); toast(n + ' ranks updated to the verified rank'); },
  copyMe: d => copy(location.origin + '/me.html?k=' + d.t),
  gen: () => { generate(cur()); S.tab = 'bracket'; render(); },
  reset: () => { if (confirm('Reset bracket? All results, codes and vetoes will be lost.')) { const t = cur(); t.matches = []; t.generated = false; render(); } },
  open: d => { modal = d.id; pmodal = null; renderModal(); },
  close: () => { modal = null; pmodal = null; $('#dlg').close(); render(); },
  copyCode: d => { const m = M(d.id); m.code ? copy(m.code) : toast('No code set'); },
  copySummary: d => copy(summary(cur(), M(d.id))),
  result: d => { const t = cur(), m = M(d.id), sa = parseInt($('#sa').value), sb = parseInt($('#sb').value);
    if (isNaN(sa) || isNaN(sb) || sa === sb) return toast('Enter a valid non-tied score');
    const was = m.live; m.sa = sa; m.sb = sb; m.live = false; m.winner = sa > sb ? m.a : m.b; recompute(t); render(); if (was) obsAuto('end'); },
  forfeit: d => { const t = cur(), m = M(d.id); if (!confirm('Record a forfeit win for ' + label(t, m, d.w) + '?')) return; m.ff = true; m.live = false; m.sa = d.w === 'a' ? 'FF' : 0; m.sb = d.w === 'b' ? 'FF' : 0; m.winner = m[d.w]; recompute(t); render(); },
  clearResult: d => { const t = cur(), m = M(d.id); m.ff = false; m.winner = null; m.live = false; m.sa = m.sb = ''; recompute(t); render(); },
  vetoStart: d => { const t = cur(), m = M(d.id), pool = t.pool.slice(); m.veto = { pool, steps: vetoPlan(pool.length, boOf(t, m)) }; m.manualVeto = true; autoDecider(m.veto); render(); },
  vetoMap: d => { const v = M(d.id).veto, i = curStep(v); if (i < 0) return; v.steps[i].map = d.map; autoDecider(v); render(); },
  vetoSide: d => { const s = M(d.id).veto.steps[+d.i]; s.sideTeam = d.team; s.side = d.side; render(); },
  vetoUndo: d => { const v = M(d.id).veto; for (let i = v.steps.length - 1; i >= 0; i--) if (v.steps[i].map) { const s = v.steps[i]; s.map = null; s.side = null; if (s.act === 'decider') s.sideTeam = null; break; } render(); },
  vetoReset: d => { const m = M(d.id); m.veto = null; m.manualVeto = false; render(); },
  addMap: () => { const n = $('#nm').value.trim(); if (!n) return; if (!S.allMaps.includes(n)) S.allMaps.push(n); const t = cur(); if (!t.pool.includes(n)) t.pool.push(n); render(); },
  addOfficial: () => { const art = VT.mapArt(); Object.keys(art).filter(n => art[n].std && !S.allMaps.includes(n)).forEach(n => S.allMaps.push(n)); S.allMaps.sort(); render(); toast('Official maps added. Click them to put them in the pool.'); },
  defaultPool: () => { cur().pool = DEFAULT_POOL.slice(); render(); },
  export: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' })); a.download = 'valorant-organizer-backup.json'; a.click(); },
  import: () => $('#file').click(),
  liveScore: d => { const m = M(d.id), was = m.live; m.sa = parseInt($('#sa').value) || 0; m.sb = parseInt($('#sb').value) || 0; const ra = $('#ra').value, rb = $('#rb').value; m.cur = { ...(m.cur || {}), map: $('#lm').value, ra: ra === '' ? '' : +ra, rb: rb === '' ? '' : +rb }; m.live = true; render(); toast('Live score updated'); if (!was) obsAuto('live'); },
  endLive: d => { M(d.id).live = false; render(); obsAuto('end'); },
  obsConnect: async () => { try { await OBS.connect(S.obs); toast('OBS connected'); } catch (e) { toast(e.message); } render(); },
  obsScene: d => OBS.setScene(d.n).catch(e => toast(e.message)),
  onair: d => { cur().scene = d.s; render(); },
  obsRec: () => (OBS.state.recording ? OBS.stopRecord() : OBS.startRecord()).catch(e => toast(e.message)),
  obsSetup: async () => { const t = cur(), sc = S.obs.gameScene || OBS.state.current, b = location.origin + '/overlay.html?t=' + t.id; try { for (const [n, m] of [['VCT Overlay', 'program']]) await OBS.addInput(sc, n, 'browser_source', { url: b + '&mode=' + m, width: 1920, height: 1080, css: '' }); toast('Overlays added to ' + sc); } catch (e) { toast(e.message); } },
  obsGame: async () => { const sc = S.obs.gameScene || OBS.state.current; try { await OBS.addInput(sc, 'Valorant', 'game_capture', { capture_mode: 'window', window: 'VALORANT  :UnrealWindow:VALORANT-Win64-Shipping.exe', priority: 2 }); toast('Game capture added to ' + sc); } catch (e) { toast(e.message); } },
  pushNow: () => pushNow(),
  fetchSignups: () => loadPending(false),
  acceptSignup: async d => { const x = pending.find(q => q.id === d.id), t = cur(); if (!x) return; addFromSignup(t, x); pending = pending.filter(q => q.id !== d.id); render(); try { await api('/api/signups/' + d.id, { method: 'DELETE' }); } catch {} },
  acceptAll: async () => { const t = cur(), list = pending.filter(q => q.tid === t.id); list.forEach(x => addFromSignup(t, x)); pending = pending.filter(q => q.tid !== t.id); render(); toast(list.length + ' players added'); for (const x of list) { try { await api('/api/signups/' + x.id, { method: 'DELETE' }); } catch {} } },
  rejectSignup: async d => { pending = pending.filter(q => q.id !== d.id); render(); try { await api('/api/signups/' + d.id, { method: 'DELETE' }); } catch {} },
  cvOpen: async d => { const t = cur(), m = M(d.id); save(); await new Promise(r => setTimeout(r, 700)); try { const e = await api('/api/admin/veto/open', { method: 'POST', body: JSON.stringify({ mid: m.id, tid: t.id, pool: t.pool, steps: vetoPlan(t.pool.length, boOf(t, m)) }) }); vetoStore[m.id] = e; await syncVetos(); toast('Team veto opened — copy the captain links'); if (S.dAuto) cvNotify(m.id); } catch (e) { toast('Failed: ' + e.message); } render(); },
  cvDiscord: d => cvNotify(d.id),
  apToggle: () => { const t = cur(), a = ap(t); a.on = !a.on; if (a.on) { loadPending(true); ensureDcfg(); } apLog(t, a.on ? 'Autopilot turned ON' : 'Autopilot turned OFF'); render(); if (a.on) setTimeout(apTick, 300); },
  apResolve: async d => { const t = cur(), m = M(d.id), e = vetoStore[d.id]; if (!e) return; try {
      if (d.m === 'clear') { await api('/api/admin/veto/clear-report', { method: 'POST', body: JSON.stringify({ mid: d.id }) }); m.apDispute = false; apLog(t, 'Asked the captains to report again'); }
      else { const r = (e.reports || {})[d.m]; if (r) { applyResult(t, m, r.sa, r.sb); await api('/api/admin/veto/clear-report', { method: 'POST', body: JSON.stringify({ mid: d.id }) }); apLog(t, `Resolved dispute: ${label(t, m, 'a')} ${r.sa}–${r.sb} ${label(t, m, 'b')}`); obsAuto('end'); say(`✅ **${label(t, m, 'a')} ${r.sa}–${r.sb} ${label(t, m, 'b')}** — ${t.name}`); } }
      await syncVetos(); } catch (er) { toast('Failed: ' + er.message); } render(); },
  cvReset: async d => { if (!confirm('Reset the team veto? Picks and bans made so far are lost.')) return; try { await api('/api/admin/veto/reset', { method: 'POST', body: JSON.stringify({ mid: d.id }) }); delete vetoStore[d.id]; M(d.id).veto = null; } catch (e) { toast('Failed: ' + e.message); } render(); },
  dBuild: async () => dBuildRun(false),
  dRebuild: async () => { if (!confirm('Rebuild: re-apply names, colours, topics, permissions and order to the roles/channels that already exist? Nothing is deleted, but manual changes to those settings will be reset.')) return; dBuildRun(true); },
  dTemplate: async () => { try { const r = await api('/api/admin/discord/template', { method: 'POST' }); dResult = 'Template link: ' + r.url; dcfg = null; } catch (e) { dResult = 'Failed: ' + e.message + '\n(Or in Discord: Server Settings → Server Template → Generate Template Link.)'; } render(); },
  postNews: async () => { const t = cur(), ti = $('#nt').value.trim(), bo = $('#nb').value.trim(); if (!ti) return toast('Add a title'); (t.news = t.news || []).unshift({ id: uid(), at: Date.now(), title: ti, body: bo }); t.news.length = Math.min(t.news.length, 20); render(); toast('Posted'); if (dcfg && dcfg.enabled) say(`📣 **${t.name}: ${ti}**${bo ? '\n' + bo : ''}`); },
  delNews: d => { const t = cur(); t.news = (t.news || []).filter(n => n.id !== d.id); render(); },
  autoDesc: () => { const t = cur(); if (t.description && !confirm('Replace your description with the automatic text?')) return; t.description = VT.autoDescription(t); render(); },
  dRefresh: () => { dcfg = null; render(); },
  dEventAd: async d => { if (d.ping === 'everyone' && !confirm('This pings @everyone in your announcements channel. Continue?')) return; try { await api('/api/admin/discord/event-ad', { method: 'POST', body: JSON.stringify({ tid: S.cur, ping: d.ping || '' }) }); dResult = 'Event ad posted' + (d.ping ? ' with @' + d.ping : '') + '.'; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dDedupe: async () => { try { const r = await api('/api/admin/discord/dedupe', { method: 'POST', body: JSON.stringify({ apply: false }) }); if (!r.groups.length) { dResult = 'No duplicate channels found.'; return render(); }
      const list = r.groups.map(g => `• keep "${g.keep.name}", delete ${g.extras.map(x => '"' + x.name + '"').join(', ')}`).join('\n'); if (!confirm('Duplicate channels found. Delete the extra copies?\n\n' + list + '\n\nThe copy the bot is using (or the oldest) is kept. Channels you made yourself are never touched.')) { dResult = 'Duplicates found, nothing deleted:\n' + list; return render(); }
      const d = await api('/api/admin/discord/dedupe', { method: 'POST', body: JSON.stringify({ apply: true }) }); dResult = `Deleted ${d.deleted.length} duplicate channel(s).${d.skipped.length ? '\nSkipped: ' + d.skipped.map(x => x.name + ' (' + x.why + ')').join(', ') : ''}`; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dPickemPost: async () => { try { await api('/api/admin/pickem-post', { method: 'POST', body: JSON.stringify({ tid: S.cur }) }); dResult = 'Pick\'em leaderboard posted.'; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dpc: el => { const k = el.dataset.k, body = { [k]: el.type === 'checkbox' ? el.checked : +el.value }; api('/api/admin/discord/promo-config', { method: 'POST', body: JSON.stringify(body) }).then(c => { dPr.cfg = c; toast('Saved'); }).catch(e => toast(e.message)); },
  dPromoNow: async () => { try { await api('/api/admin/discord/promo-now', { method: 'POST', body: '{}' }); dResult = 'Promo checks ran. Anything due was posted.'; dPr = null; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dWeeklyNow: async () => { try { await api('/api/admin/discord/promo-now', { method: 'POST', body: JSON.stringify({ weekly: true }) }); dResult = 'Weekly digest posted.'; dPr = null; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dFollow: async () => { try { await api('/api/admin/discord/follow-ready', { method: 'POST', body: '{}' }); dResult = 'Your announcements channel is now an Announcement channel: other servers can follow it.'; } catch (e) { dResult = 'Failed: ' + e.message + ' (turn on Community in Server Settings first)'; } render(); },
  dGiveaway: async () => { const prize = ($('#gwp') || {}).value || ''; if (!prize.trim()) return toast('Enter a prize'); try { await api('/api/admin/discord/giveaway', { method: 'POST', body: JSON.stringify({ prize, hours: +$('#gwh').value, winners: +$('#gww').value }) }); dResult = 'Giveaway posted in your announcements channel.'; dPr = null; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dGwEnd: async d => { try { await api('/api/admin/discord/giveaway/end', { method: 'POST', body: JSON.stringify({ id: d.id, reroll: !!d.reroll }) }); dResult = d.reroll ? 'New winner drawn.' : 'Giveaway ended.'; dPr = null; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dTkRefresh: () => { dTk = null; render(); },
  dTicketPanel: async () => { try { const ch = ($('#dtkch') || {}).value || ''; await api('/api/admin/discord/ticket-panel', { method: 'POST', body: JSON.stringify({ channelId: ch.trim() }) }); dResult = 'Ticket panel posted.'; dTk = null; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dTranscript: async d => { try { const r = await fetch(base() + '/api/admin/discord/tickets/' + encodeURIComponent(d.n), { headers: { Authorization: 'Bearer ' + S.site.key.trim() } }); const txt = await r.text(); const dl = document.createElement('dialog'); dl.innerHTML = `<form method="dialog"><div class="dh"><b>Ticket #${esc(d.n)} transcript</b></div><div class="db"><pre style="white-space:pre-wrap;max-height:60vh;overflow:auto;margin:0">${esc(txt)}</pre><div class="sp"></div><button class="btn" value="cancel">Close</button></div></form>`; document.body.appendChild(dl); dl.addEventListener('close', () => dl.remove()); dl.showModal(); } catch (e) { toast(e.message); } },
  dCommands: async () => { try { await api('/api/admin/discord/commands', { method: 'POST' }); dResult = 'Slash commands registered: /verify /invite /team /ticket /schedule /standings /results /stats'; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dInvite: async () => { try { const r = await api('/api/admin/discord/invite', { method: 'POST' }); dcfg.invite = r.invite; dResult = 'Invite created: ' + r.invite; } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  dTeams: async () => { save(); await new Promise(r => setTimeout(r, 600)); try { const r = await api('/api/admin/discord/teams', { method: 'POST', body: JSON.stringify({ tid: cur().id }) }); dResult = r.results.map(x => `${x.team}: ${x.added} given the role${x.missing ? `, ${x.missing} not verified / not in server` : ''}`).join('\n'); } catch (e) { dResult = 'Failed: ' + e.message; } render(); },
  demoT: () => formDialog('Demo tournament', `<label>Format <select name="fmt">${Object.entries(VT.FORMATS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><p class="mut">Creates sample teams, results, a live match and stats.</p>`, d => { const t = makeDemo(d.querySelector('form').fmt.value); S.list.push(t); S.cur = t.id; S.tab = 'overview'; render(); toast('Demo tournament created'); }),
  brandReset: () => { const t = cur(); t.brandA = ''; t.brandB = ''; render(); },
  clearLoadout: d => { const m = M(d.id); if (m.cur) m.cur.loadout = {}; render(); toast('Loadouts cleared'); },
  dupT: () => { const t = cur(), n = JSON.parse(JSON.stringify(t)); n.id = uid(); n.name = t.name + ' (copy)'; n.teams = []; n.players = []; n.matches = []; n.generated = false; n.signupsOpen = true; n.archived = false; n.news = []; n.apChamp = null; n.apTeams = false; n.startDate = ''; n.checkinFrom = ''; n.checkinTo = ''; n.stream = ''; S.list.push(n); S.cur = n.id; render(); toast('Duplicated with the same settings, rules and map pool. Teams and results are empty.'); },
  history: async () => { let list; try { list = await api('/api/admin/history'); } catch (e) { return toast(e.message, true); }
    const d = document.createElement('dialog'); d.innerHTML = `<form method="dialog"><div class="dh"><b>Version history</b></div><div class="db">${list.length ? list.map(v => `<div class="team"><div class="grow"><b>${esc(new Date(v.at).toLocaleString())}</b><small>${v.tournaments || 0} tournament(s) · ${v.players || 0} players · ${v.teams || 0} teams · ${v.matches || 0} results${v.names && v.names.length ? ' · ' + esc(v.names.join(', ')) : ''}</small></div><button class="btn sm red" value="${esc(v.id)}">Restore</button></div>`).join('') : '<p class="mut">No snapshots yet. They appear as you save changes.</p>'}<div class="sp"></div><button class="btn" value="cancel" formnovalidate>Close</button></div></form>`;
    document.body.appendChild(d); d.addEventListener('close', async () => { const id = d.returnValue; d.remove(); if (!/^\d+$/.test(id)) return; if (!confirm('Restore this version? The current data is snapshotted first.')) return; try { await api('/api/admin/history/restore', { method: 'POST', body: JSON.stringify({ id }) }); location.reload(); } catch (e) { toast(e.message, true); } }); d.showModal(); },
  delT: () => { if (confirm('Delete this tournament?')) { S.list = S.list.filter(t => t.id !== S.cur); S.cur = S.list[0]?.id || null; render(); } }
};
function applyValMatch(t, m, g, mine) {
  const sideOf = id => { const c = {}; g.players.forEach(p => { const pl = mine.get(p.riotId.toLowerCase()); if (pl && pl.teamId === id) c[p.team] = (c[p.team] || 0) + 1; }); return Object.keys(c).sort((x, y) => c[y] - c[x])[0] || null; };
  const sa = sideOf(m.a), sb = sideOf(m.b), rounds = Math.max(1, g.rounds); let n = 0;
  g.players.forEach(p => { const pl = mine.get(p.riotId.toLowerCase()); if (!pl) return; m.stats = m.stats || {}; m.stats[pl.id] = { agent: p.agent, k: p.k, d: p.d, a: p.a, acs: Math.round(p.score / rounds) }; n++; });
  m.cur = { ...(m.cur || {}), map: g.map || (m.cur || {}).map || '', ra: sa && g.teams[sa] ? g.teams[sa].roundsWon : (m.cur || {}).ra ?? '', rb: sb && g.teams[sb] ? g.teams[sb].roundsWon : (m.cur || {}).rb ?? '' };
  save(); render(); toast(`Imported stats for ${n} players${g.map ? ' on ' + g.map : ''}. Check them, then save the result.`);
}
function dl(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' })); a.download = name.replace(/[^\w.\- ]+/g, '_'); a.click(); }
function parseCsv(text) { const rows = []; let row = [], cell = '', q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; } if (cell || row.length) { row.push(cell); rows.push(row); } return rows.filter(r => r.some(x => x.trim())); }
// tracker.gg profile link + the rank the rank service reported (⚠ when it differs from what the player claimed)
function trackerCell(p) {
    const v = p.verifiedRank, diff = v ? VT.RANKS.indexOf(v) - Math.max(0, VT.RANKS.indexOf(p.rank)) : 0;
  const pill = v ? `<span class="pill ${diff === 0 ? 'pill-on' : ''}" style="${diff > 0 ? 'background:#3a3016;color:var(--amb)' : diff < 0 ? 'background:#2a2a1c;color:var(--mut)' : ''}" title="${esc(p.tracker ? (p.tracker.tier || v) + (p.tracker.peak && p.tracker.peak !== 'Unranked' ? ' · peak ' + p.tracker.peak : '') + (p.tracker.level ? ' · level ' + p.tracker.level : '') : '')}">${diff === 0 ? '✓ ' : '⚠ '}${esc(v)}${diff > 0 ? ' (claimed ' + esc(p.rank) + ')' : diff < 0 ? ' (claimed ' + esc(p.rank) + ')' : ''}</span>` : '';
  const proof = p.proof ? ` <a href="${esc(p.proof)}" target="_blank" rel="noopener" title="Open the rank screenshot">📷</a>` : '';
  return `${pill}${proof} <button class="btn sm" data-act="verifyP" data-id="${p.id}" title="I checked the proof: mark the claimed rank as verified">✓</button> <button class="btn sm" data-act="lookupOne" data-id="${p.id}" title="Look up this player's rank">🔎</button>${p.trackerErr ? `<div class="mut" style="font-size:11px;color:var(--amb)">${esc(p.trackerErr)}</div>` : ''}`;
}
async function lookupPlayer(p) {
  try { const r = await api('/api/admin/lookup', { method: 'POST', body: JSON.stringify({ riotId: p.riotId }) }); p.tracker = { tier: r.tier, peak: r.peak, peakTier: r.peakTier, rr: r.rr, level: r.level, region: r.region, at: r.at }; p.verifiedRank = r.rank; if (r.card) p.card = r.card; p.trackerErr = ''; return true; }
  catch (e) { p.trackerErr = e.message; return e; }
}
function addFromSignup(t, x) { if (!t.players.some(p => p.riotId.toLowerCase() === x.riotId.toLowerCase())) t.players.push({ id: uid(), riotId: x.riotId, discord: x.discord, rank: x.rank, role: x.role, agent: x.agent || '', party: x.party || '', teamName: x.teamName || '', discordId: x.discordId || '', proof: x.proof || '', card: x.card || '', avail: x.avail || '', token: x.token || '', checkedIn: x.checkedIn || 0, teamId: null }); }
async function loadPending(silent) { try { pending = await api('/api/signups'); if (!silent) toast(pending.length + ' pending'); const a = document.activeElement; if (silent && a && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) return; if (['players', 'overview'].includes(S.tab) && !modal && !pmodal) render(); } catch (e) { if (!silent) toast('Failed: ' + e.message); } }
setInterval(() => { if (!document.hidden) loadPending(true); }, 20000);
async function obsAuto(ev) {
  const o = S.obs; if (!o.auto || !OBS.state.connected) return;
  try {
    if (ev === 'live') { if (o.gameScene) await OBS.setScene(o.gameScene); if (o.record) await OBS.startRecord(); toast('OBS: live'); }
    else { if (o.record) await OBS.stopRecord(); if (o.breakScene) await OBS.setScene(o.breakScene); toast('OBS: match ended'); }
  } catch (e) { toast('OBS: ' + e.message); }
}
OBS.onChange(() => { if (S.tab === 'broadcast' && !/INPUT|SELECT/.test((document.activeElement || {}).tagName || '')) render(); });
if (S.obs.autoconnect) OBS.connect(S.obs).then(render).catch(() => {});
const changes = {
  ofield: el => { S.obs[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; save(); },
  pparty: el => { cur().players.find(x => x.id === el.dataset.id).party = el.value.trim(); render(); },
  psel: el => { el.checked ? sel.add(el.dataset.id) : sel.delete(el.dataset.id); render(); },
  assign: el => { const p = cur().players.find(x => x.id === el.dataset.id); p.teamId = el.value || null; render(); },
  apfield: el => { const a = ap(cur()); const k = el.dataset.k; a[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value; save(); render(); setTimeout(apTick, 300); },
  payoutsText: el => { cur().payouts = el.value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(a => a[0]).slice(0, 12).map(([place, amount, winner, paid]) => ({ place, amount: amount || '', winner: winner || '', paid: /^paid/i.test(paid || '') })); save(); },
  subApprove: async d => { const x = subsList.find(q => q.id === d.id); if (!x) return; const t = S.list.find(q => q.id === x.tid) || cur(), out = t.players.find(p => p.id === x.out);
    if (t.players.some(p => p.riotId.toLowerCase() === x.riotId.toLowerCase())) { if (!confirm(x.riotId + ' is already a player. Move them onto the team instead?')) return; const ex = t.players.find(p => p.riotId.toLowerCase() === x.riotId.toLowerCase()); ex.teamId = x.teamId || (out && out.teamId) || null; }
    else t.players.push({ id: uid(), riotId: x.riotId, discord: x.discord || '', rank: out ? out.rank : 'Unranked', role: out ? out.role : 'Flex', agent: '', party: '', teamName: '', discordId: '', token: '', checkedIn: 0, teamId: x.teamId || (out && out.teamId) || null });
    if (out) out.teamId = null; try { await api('/api/admin/veto-subs/' + x.id, { method: 'DELETE' }); } catch {} subsList = subsList.filter(q => q.id !== x.id); render(); toast('Substitute approved: ' + x.riotId + ' is on the team'); },
  subDismiss: async d => { try { await api('/api/admin/veto-subs/' + d.id, { method: 'DELETE' }); } catch {} subsList = subsList.filter(q => q.id !== d.id); render(); },
  payoutWinner: () => { const t = cur(), ch = VT.champion(t); if (!ch) return toast('No champion yet'); t.payouts = t.payouts || []; const f = t.payouts.find(x => /^1/.test(x.place)) || (t.payouts.unshift({ place: '1st', amount: '', winner: '', paid: false }), t.payouts[0]); f.winner = VT.teamName(t, ch); render(); },
  sponsorsText: el => { cur().sponsors = el.value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(a => a[0]).slice(0, 12).map(([name, url, logo]) => ({ name, url: url || '', logo: logo || '' })); render(); },
  logoFile: el => { const f = el.files[0], i = +el.dataset.i; if (!f) return; if (f.size > 8e6) return toast('That image is too big'); const fr = new FileReader();
    fr.onload = () => { const img = new Image(); // data: URL (the page's security policy blocks blob: images)
      img.onload = () => { const n = 192, c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), r = Math.min(n / img.width, n / img.height), w = img.width * r, h = img.height * r; g.clearRect(0, 0, n, n); g.drawImage(img, (n - w) / 2, (n - h) / 2, w, h);
        cur().teams[i].logo = c.toDataURL('image/png'); el.value = ''; render(); toast('Logo set'); };
      img.onerror = () => toast('Could not read that image'); img.src = fr.result; };
    fr.onerror = () => toast('Could not read that file'); fr.readAsDataURL(f); },
  tcaptain: el => { cur().teams[+el.dataset.i].captain = el.value || ''; render(); },
  dauto: el => { S.dAuto = el.checked; save(); },
  tlogo: el => { cur().teams[+el.dataset.i].logo = el.value.trim(); render(); },
  tcolor: el => { cur().teams[+el.dataset.i].color = el.value; render(); },
  tname: el => { cur().teams[+el.dataset.i].name = el.value.trim() || cur().teams[+el.dataset.i].name; render(); },
  pfield: el => { const p = cur().players.find(x => x.id === el.dataset.id); p[el.dataset.k] = el.value; render(); },
  mstat: el => { const m = M(el.dataset.id); m.stats = m.stats || {}; (m.stats[el.dataset.pid] = m.stats[el.dataset.pid] || {})[el.dataset.f] = el.value; save(); },
  switch: el => { S.cur = el.value; modal = null; pmodal = null; render(); },
  lt: el => { const t = cur(); t.lowerThird = t.lowerThird || {}; t.lowerThird[el.dataset.f] = el.value; save(); },
  econ: el => { const m = M(el.dataset.id); m.cur = m.cur || { map: '', ra: '', rb: '' }; m.cur.econ = m.cur.econ || {}; m.cur.econ[el.dataset.f] = el.value === '' ? '' : +el.value; save(); },
  loadout: el => { const m = M(el.dataset.id); m.cur = m.cur || { map: '', ra: '', rb: '' }; m.cur.loadout = m.cur.loadout || {}; const l = m.cur.loadout[el.dataset.pid] = m.cur.loadout[el.dataset.pid] || {}; l[el.dataset.f] = el.value; save(); },
  field: el => { const m = M(el.dataset.id); m[el.dataset.k] = el.value; save(); if (S.tab === 'matches' || S.tab === 'bracket') { const sx = scrollX; render(); scrollTo(sx, scrollY); } },
  pool: el => { const t = cur(); t.pool = S.allMaps.filter(m => m === el.dataset.map ? el.checked : t.pool.includes(m)); render(); },
  tfield: el => { const t = cur(); t[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value; render(); },
  sfield: el => { S.site[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; render(); },
  rename: el => { cur().name = el.value.trim() || cur().name; render(); },
  bo: el => { cur().bo = +el.value; render(); },
  fbo: el => { cur().finalsBo = +el.value; render(); }
};
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (!el || el.disabled) return; if (el.tagName !== 'BUTTON' && e.target.closest('button,input')) return; actions[el.dataset.act]?.(el.dataset); });
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'csvf') { const f = el.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => { const t = cur(), rows = parseCsv(String(r.result)), head = rows.shift().map(h => h.trim().toLowerCase().replace(/[^a-z]/g, '')), ix = k => head.findIndex(h => h.includes(k)); const iR = ix('riot') >= 0 ? ix('riot') : 0, iD = ix('discord'), iK = ix('rank'), iL = ix('role'), iP = ix('party'); let added = 0, bad = 0;
      rows.forEach(c => { const id = (c[iR] || '').trim(); if (!/^.{1,32}#[A-Za-z0-9]{2,8}$/.test(id)) return bad++; if (t.players.some(p => p.riotId.toLowerCase() === id.toLowerCase())) return; t.players.push({ id: uid(), riotId: id, discord: iD >= 0 ? (c[iD] || '').trim() : '', rank: VT.RANKS.find(x => x.toLowerCase() === (c[iK] || '').trim().toLowerCase()) || 'Unranked', role: VT.ROLES.find(x => x.toLowerCase() === (c[iL] || '').trim().toLowerCase()) || 'Flex', agent: '', party: iP >= 0 ? (c[iP] || '').trim() : '', teamId: null }); added++; });
      el.value = ''; render(); toast(`${added} players imported${bad ? ', ' + bad + ' skipped (bad Riot ID)' : ''}`); }; r.readAsText(f); return; }
  if (el.id === 'file') { const r = new FileReader(); r.onload = () => { try { const s = JSON.parse(r.result); if (!s.list) throw 0; s.site = S.site; S = s; render(); toast('Imported'); } catch { toast('Invalid file'); } }; r.readAsText(el.files[0]); return; }
  changes[el.dataset.change]?.(el);
});
$('#dlg').addEventListener('close', () => { if (modal || pmodal) { modal = null; pmodal = null; render(); } });
render();
schedulePush();
VT.loadMapArt().then(() => { render(); });
setTimeout(syncVetos, 1500);
(async () => {
  const info = await D.info().catch(() => ({ urls: [] }));
  hostInfo = { running: true, port: info.port, urls: info.urls || [], autostart: false };
  S.site = { url: location.origin, key: D.key(), auto: true, local: true };
  pushNow(true); render(); loadPending(true); checkStorage(); syncCheckins(); syncProfiles(); loadSubs();
})();
