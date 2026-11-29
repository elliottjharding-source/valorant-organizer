'use strict';
const KEY = 'valo-organizer-v1';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Math.random().toString(36).slice(2, 9);
const ALL_MAPS = ['Abyss', 'Ascent', 'Bind', 'Breeze', 'Corrode', 'Fracture', 'Haven', 'Icebox', 'Lotus', 'Pearl', 'Split', 'Sunset'];
const DEFAULT_POOL = ['Abyss', 'Ascent', 'Bind', 'Haven', 'Lotus', 'Split', 'Sunset'];

const D = window.desk || null;
let S = (() => { try { const raw = (D && D.loadData()) || localStorage.getItem(KEY); const s = JSON.parse(raw); if (s && s.list) return s; } catch {} return { list: [], cur: null, tab: 'teams', allMaps: ALL_MAPS.slice() }; })();
S.allMaps = S.allMaps || ALL_MAPS.slice();
let modal = null; // open match id
const save = () => { const j = JSON.stringify(S); try { D ? D.saveData(j) : localStorage.setItem(KEY, j); } catch {} schedulePush(); };
let hostInfo = null;
S.site = S.site || { url: '', key: '', auto: true };
let pending = [], pushTimer = null;
const setSync = txt => { const el = $('#sync'); if (el) el.textContent = txt; };
const base = () => S.site.url.trim().replace(/\/+$/, '');
const pubState = () => ({ tournaments: S.list.map(t => ({ id: t.id, name: t.name, bo: t.bo, finalsBo: t.finalsBo, signupsOpen: !!t.signupsOpen, maxTeams: t.maxTeams ?? 16, description: t.description || '', startDate: t.startDate || '', publicCodes: !!t.publicCodes,
  teams: t.teams.map(x => ({ id: x.id, name: x.name, players: x.players })),
  matches: t.matches.map(m => ({ id: m.id, r: m.r, i: m.i, a: m.a, b: m.b, sa: m.sa, sb: m.sb, winner: m.winner, bye: m.bye, live: !!m.live, time: m.time, code: m.code, veto: m.veto && { steps: m.veto.steps } })) })) });
const api = (path, opt = {}) => fetch(base() + path, { ...opt, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.site.key.trim() } }).then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status); return r.json(); });
async function pushNow() { if (!S.site.url || !S.site.key) return toast('Set website URL + key in Settings'); setSync('⟳ syncing'); try { await api('/api/state', { method: 'PUT', body: JSON.stringify(pubState()) }); setSync('● site synced ' + new Date().toLocaleTimeString()); } catch (e) { setSync('✕ sync failed: ' + e.message); } }
function schedulePush() { if (!S.site.auto || !S.site.url || !S.site.key) return; clearTimeout(pushTimer); pushTimer = setTimeout(pushNow, 1200); }
const cur = () => S.list.find(t => t.id === S.cur);
const toast = msg => { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); setTimeout(() => el.classList.remove('on'), 1400); };
const copy = async txt => { try { await navigator.clipboard.writeText(txt); toast('Copied'); } catch { toast('Copy failed'); } };

// ---------- bracket logic ----------
const seedOrder = n => { let o = [1]; while (o.length < n) { const m = o.length * 2 + 1; o = o.flatMap(x => [x, m - x]); } return o; };
const roundsOf = t => Math.max(...t.matches.map(m => m.r)) + 1;
const boOf = (t, m) => (m.r === roundsOf(t) - 1 ? t.finalsBo : t.bo);
const teamOf = (t, id) => t.teams.find(x => x.id === id);
const roundName = (t, r) => { const n = roundsOf(t) - r; return n === 1 ? 'Final' : n === 2 ? 'Semi-finals' : n === 3 ? 'Quarter-finals' : 'Round ' + (r + 1); };
const label = (t, m, s) => { const x = teamOf(t, m[s]); return x ? x.name : (m.r === 0 ? 'BYE' : 'TBD'); };

function generate(t) {
  const n = t.teams.length, size = 2 ** Math.ceil(Math.log2(Math.max(2, n))), order = seedOrder(size);
  t.matches = [];
  for (let r = 0, c = size / 2; c >= 1; r++, c /= 2)
    for (let i = 0; i < c; i++) t.matches.push({ id: uid(), r, i, a: null, b: null, sa: '', sb: '', winner: null, code: '', time: '', notes: '', veto: null });
  t.matches.filter(m => m.r === 0).forEach(m => { m.a = t.teams[order[m.i * 2] - 1]?.id || null; m.b = t.teams[order[m.i * 2 + 1] - 1]?.id || null; });
  t.generated = true; recompute(t);
}
function recompute(t) {
  const by = (r, i) => t.matches.find(m => m.r === r && m.i === i);
  [...t.matches].sort((x, y) => x.r - y.r).forEach(m => {
    if (m.r > 0) { m.a = by(m.r - 1, m.i * 2).winner; m.b = by(m.r - 1, m.i * 2 + 1).winner; }
    const bye = m.r === 0 && !!m.a !== !!m.b;
    if (bye) { m.winner = m.a || m.b; m.bye = true; }
    else { m.bye = false; if (m.winner && m.winner !== m.a && m.winner !== m.b) { m.winner = null; m.sa = m.sb = ''; } }
  });
}
const status = (t, m) => m.winner ? (m.bye ? 'bye' : 'done') : (m.a && m.b ? 'live' : 'tbd');

// ---------- veto logic ----------
function vetoPlan(n, bo) {
  const A = 'a', B = 'b';
  let pre = bo === 1 ? [] : bo === 3 ? [['ban', A], ['ban', B], ['pick', A], ['pick', B]] : [['ban', A], ['ban', B], ['pick', A], ['pick', B], ['pick', A], ['pick', B]];
  if (n < pre.length + 1) pre = [];
  const steps = pre.map(([act, team]) => ({ act, team, map: null, sideTeam: act === 'pick' ? (team === A ? B : A) : null, side: null }));
  for (let k = 0, left = n - pre.length - 1; k < left; k++) steps.push({ act: 'ban', team: k % 2 ? B : A, map: null, sideTeam: null, side: null });
  steps.push({ act: 'decider', team: null, map: null, sideTeam: null, side: null });
  return steps;
}
const curStep = v => v.steps.findIndex(s => !s.map);
function autoDecider(v) { const i = curStep(v); if (i >= 0 && v.steps[i].act === 'decider') { const left = v.pool.filter(m => !v.steps.some(s => s.map === m)); if (left.length === 1) v.steps[i].map = left[0]; } }
function summary(t, m) {
  const A = label(t, m, 'a'), B = label(t, m, 'b'), v = m.veto;
  let s = `${roundName(t, m.r)} — ${A} vs ${B} (BO${boOf(t, m)})\n`;
  if (m.time) s += `Time: ${m.time.replace('T', ' ')}\n`;
  if (m.code) s += `Party code: ${m.code}\n`;
  if (v) { const bans = v.steps.filter(x => x.act === 'ban' && x.map).map(x => `${x.map} (${x.team === 'a' ? A : B})`); if (bans.length) s += `Bans: ${bans.join(', ')}\n`;
    v.steps.filter(x => x.act !== 'ban' && x.map).forEach((x, i) => { s += `Map ${i + 1}: ${x.map}` + (x.side ? ` — ${x.sideTeam === 'a' ? A : B} starts ${x.side}` : '') + (x.act === 'pick' ? ` (picked by ${x.team === 'a' ? A : B})` : ' (decider)') + '\n'; }); }
  return s.trim();
}

// ---------- views ----------
const views = {
  overview(t) {
    const ms = t.matches.filter(m => !m.bye), done = ms.filter(m => m.winner).length, live = ms.filter(m => m.live);
    const ready = ms.filter(m => !m.winner && m.a && m.b), nxt = ready.filter(m => !m.live).sort((a, b) => (a.time || '9').localeCompare(b.time || '9') || a.r - b.r).slice(0, 6);
    const sp = pending.filter(x => x.tid === t.id).length, synced = !!(S.site.url && S.site.key);
    const steps = [[t.teams.length >= 2, 'Add teams', 'teams'], [t.generated, 'Generate the bracket', 'bracket'], [t.generated && ready.length > 0 && ready.every(m => m.code), 'Set a party code on every ready match', 'matches'], [synced, 'Publish to a website', 'settings'], [t.signupsOpen, 'Open signups for players', 'settings']];
    const line = m => `<div class="team"><div class="grow"><b>${esc(label(t, m, 'a'))}</b> <span class="mut">vs</span> <b>${esc(label(t, m, 'b'))}</b><small>${t.generated ? roundName(t, m.r) : ''} ${m.time ? '· ' + esc(m.time.replace('T', ' ')) : ''}</small></div>${m.live ? '<span class="tag live">LIVE ' + esc(m.sa) + '–' + esc(m.sb) + '</span>' : ''}<button class="btn sm" data-act="open" data-id="${m.id}">Open</button></div>`;
    const urls = hostInfo && hostInfo.running ? hostInfo.urls : (S.site.url ? [S.site.url] : []);
    return `<div class="stats"><div class="stat"><b>${t.teams.length}<small>/${t.maxTeams ?? 16}</small></b><span>Teams</span></div><div class="stat"><b>${done}<small>/${ms.length}</small></b><span>Matches played</span></div>
      <div class="stat ${live.length ? 'hot' : ''}"><b>${live.length}</b><span>Live now</span></div><div class="stat"><b>${sp}</b><span>Pending signups</span></div></div>
      <div class="grid2" style="grid-template-columns:1fr 1fr">
      <div><div class="card"><h2>Checklist</h2>${steps.map(([ok, txt, tab]) => `<div class="chk2 ${ok ? 'ok' : ''}" data-act="tab" data-tab="${tab}"><span>${ok ? '✓' : '○'}</span>${txt}</div>`).join('')}</div>
      ${urls.length ? `<div class="card"><h2>Share with players</h2>${urls.map(u => `<div class="row" style="margin:4px 0"><span class="code grow">${esc(u)}</span><button class="btn sm" data-act="copyText" data-v="${esc(u)}">Copy</button></div>`).join('')}</div>` : ''}</div>
      <div>${live.length ? `<div class="card live"><h2>Live now</h2>${live.map(line).join('')}</div>` : ''}<div class="card"><h2>Up next</h2>${nxt.length ? nxt.map(line).join('') : '<p class="mut">Nothing ready to play.</p>'}</div></div></div>`;
  },
  teams(t) {
    const locked = t.generated;
    return `<div class="grid2"><div class="card"><h2>Add team</h2>
      <input id="tn" placeholder="Team name" style="width:100%" ${locked ? 'disabled' : ''}><div class="sp"></div>
      <textarea id="tp" placeholder="Players (Riot ID, one per line)\nName#TAG" ${locked ? 'disabled' : ''}></textarea><div class="sp"></div>
      <div class="row"><button class="btn red" data-act="addTeam" ${locked ? 'disabled' : ''}>Add team</button>
      <button class="btn" data-act="bulk" ${locked ? 'disabled' : ''}>Bulk add</button>
      <button class="btn" data-act="shuffle" ${locked ? 'disabled' : ''}>Shuffle seeds</button></div>
      ${locked ? '<p class="mut">Bracket is generated — teams locked. Reset the bracket in Bracket tab to edit.</p>' : ''}</div>
      <div>${S.site.url ? `<div class="card"><h2>Website signups</h2><div class="row"><button class="btn" data-act="fetchSignups">Fetch signups</button><span class="mut">${t.signupsOpen ? 'Signups open' : 'Signups closed (Settings)'}</span></div>
        ${pending.filter(x => x.tid === t.id).map(x => `<div class="team"><div class="grow"><b>${esc(x.team)}</b> <span class="mut">· ${esc(x.contact)}</span><small>${esc(x.players)}</small></div>
        <button class="btn sm red" data-act="acceptSignup" data-id="${x.id}" ${locked ? 'disabled' : ''}>Accept</button><button class="btn sm" data-act="rejectSignup" data-id="${x.id}">Reject</button></div>`).join('')}</div>` : ''}
      <div class="card"><h2>Teams (${t.teams.length})</h2>${t.teams.length ? t.teams.map((x, i) => `<div class="team"><div class="seed">${i + 1}</div><div class="grow"><b>${esc(x.name)}</b><small>${esc(x.players)}</small></div>
        ${locked ? '' : `<button class="btn sm" data-act="up" data-i="${i}">↑</button><button class="btn sm" data-act="down" data-i="${i}">↓</button><button class="btn sm" data-act="delTeam" data-i="${i}">✕</button>`}</div>`).join('') : '<p class="mut">No teams yet.</p>'}</div></div></div>`;
  },
  bracket(t) {
    if (!t.generated) return `<div class="card empty"><h2>${t.teams.length} teams</h2><p>Single-elimination bracket, seeded in team order. Byes go to top seeds.</p>
      <button class="btn red" data-act="gen" ${t.teams.length < 2 ? 'disabled' : ''}>Generate bracket</button></div>`;
    const R = roundsOf(t);
    return `<div class="row" style="margin-bottom:10px"><button class="btn" data-act="reset">Reset bracket</button><span class="mut">Click a match for party code, map veto and result.</span></div>
    <div class="bracket">${Array.from({ length: R }, (_, r) => `<div class="col"><h4>${roundName(t, r)} · BO${r === R - 1 ? t.finalsBo : t.bo}</h4>${t.matches.filter(m => m.r === r).sort((a, b) => a.i - b.i).map(m => matchCard(t, m)).join('')}</div>`).join('')}</div>
    ${(() => { const f = t.matches.find(m => m.r === R - 1); return f.winner ? `<div class="card" style="margin-top:14px"><h2>🏆 Champion: ${esc(teamOf(t, f.winner).name)}</h2></div>` : ''; })()}`;
  },
  matches(t) {
    if (!t.generated) return '<div class="card empty">Generate the bracket first.</div>';
    const ms = [...t.matches].filter(m => !m.bye).sort((a, b) => (a.time || '9').localeCompare(b.time || '9') || a.r - b.r || a.i - b.i);
    return `<div class="card"><table><tr><th>Round</th><th>Match</th><th>Time</th><th>Party code</th><th>Status</th><th></th></tr>${ms.map(m => `<tr>
      <td>${roundName(t, m.r)}</td><td>${esc(label(t, m, 'a'))} <span class="mut">vs</span> ${esc(label(t, m, 'b'))}</td>
      <td><input type="datetime-local" data-change="field" data-id="${m.id}" data-k="time" value="${esc(m.time)}"></td>
      <td><input class="code" size="10" placeholder="CODE" data-change="field" data-id="${m.id}" data-k="code" value="${esc(m.code)}"> <button class="btn sm" data-act="copyCode" data-id="${m.id}">Copy</button></td>
      <td><span class="tag ${status(t, m)}">${status(t, m) === 'done' ? esc(m.sa + '–' + m.sb) : status(t, m) === 'live' ? (m.live ? 'LIVE ' + esc(m.sa + '–' + m.sb) : 'ready') : 'waiting'}</span></td>
      <td><button class="btn sm" data-act="open" data-id="${m.id}">Open</button></td></tr>`).join('')}</table></div>`;
  },
  maps(t) {
    return `<div class="card"><h2>Active map pool (${t.pool.length})</h2><p class="mut">Used for vetoes. Changes only affect vetoes not yet started.</p>
      <div class="row">${S.allMaps.map(m => `<label class="chk"><input type="checkbox" data-change="pool" data-map="${esc(m)}" ${t.pool.includes(m) ? 'checked' : ''}>${esc(m)}</label>`).join('')}</div><div class="sp"></div>
      <div class="row"><input id="nm" placeholder="Add custom map"><button class="btn" data-act="addMap">Add</button><button class="btn" data-act="defaultPool">Reset to default 7</button></div>
      ${t.pool.length < 3 ? '<p style="color:var(--amb)">Need at least 3 maps for a veto.</p>' : ''}</div>`;
  },
  settings(t) {
    return `<div class="card"><h2>Tournament</h2><div class="row"><input id="sn" value="${esc(t.name)}" data-change="rename">
      <label>Default <select data-change="bo">${[1, 3, 5].map(n => `<option ${t.bo === n ? 'selected' : ''} value="${n}">BO${n}</option>`).join('')}</select></label>
      <label>Final <select data-change="fbo">${[1, 3, 5].map(n => `<option ${t.finalsBo === n ? 'selected' : ''} value="${n}">BO${n}</option>`).join('')}</select></label></div>
      <p class="mut">Format changes apply to new vetoes only.</p>
      <h3>Public page</h3><textarea data-change="tfield" data-k="description" placeholder="Description, rules, prizes…">${esc(t.description || '')}</textarea><div class="sp"></div>
      <div class="row"><label>Start <input type="datetime-local" data-change="tfield" data-k="startDate" value="${esc(t.startDate || '')}"></label>
      <label>Max teams <input type="number" min="2" style="width:80px" data-change="tfield" data-k="maxTeams" value="${t.maxTeams ?? 16}"></label>
      <label class="chk"><input type="checkbox" data-change="tfield" data-k="signupsOpen" ${t.signupsOpen ? 'checked' : ''}>Signups open</label>
      <label class="chk"><input type="checkbox" data-change="tfield" data-k="publicCodes" ${t.publicCodes ? 'checked' : ''}>Show party codes publicly</label></div></div>
      ${D ? hostCard() : ''}
      <div class="card"><h2>${D ? 'Or use an online server' : 'Website sync'}</h2><div class="row"><input data-change="sfield" data-k="url" placeholder="https://your-site.com" value="${esc(S.site.url)}" style="width:300px">
      <input type="password" data-change="sfield" data-k="key" placeholder="Admin key" value="${esc(S.site.key)}">
      <label class="chk"><input type="checkbox" data-change="sfield" data-k="auto" ${S.site.auto ? 'checked' : ''}>Auto-sync</label>
      <button class="btn red" data-act="pushNow">Sync now</button></div><p class="mut">Pushes teams, bracket, live scores and vetoes to your site on every change.</p></div>
      <div class="card"><h2>Data</h2><div class="row"><button class="btn" data-act="export">Export all (JSON)</button><button class="btn" data-act="import">Import</button>
      <button class="btn" data-act="delT" style="color:var(--red)">Delete this tournament</button></div><input type="file" id="file" accept=".json" hidden></div>`;
  }
};
function hostCard() {
  const h = hostInfo || { running: false, port: 3000, urls: [], autostart: false };
  return `<div class="card"><h2>Host on my network</h2>
    ${h.running ? `<p><span class="tag done">● Running</span> Players on your Wi-Fi/LAN can open:</p>
      ${[`http://localhost:${h.port}`, ...h.urls].map(u => `<div class="row" style="margin:4px 0"><span class="code grow">${esc(u)}</span><button class="btn sm" data-act="copyText" data-v="${esc(u)}">Copy</button></div>`).join('')}
      <div class="sp"></div><button class="btn" data-act="hostStop">Stop hosting</button>`
    : `<div class="row"><label>Port <input type="number" id="hp" value="${h.port}" style="width:90px"></label><button class="btn red" data-act="hostStart">Start hosting</button></div>
      <p class="mut">Runs the public site inside this app. Your bracket, live scores and signups are served from this computer.</p>`}
    <label class="chk" style="margin-top:8px"><input type="checkbox" data-change="hostauto" ${h.autostart ? 'checked' : ''}>Start hosting automatically when the app opens</label>
    <p class="mut">Keep this computer on while players use the site. The first time, allow the app through the firewall (private networks). To reach it from the internet, use a tunnel such as Cloudflare Tunnel or Tailscale Funnel, or forward the port on your router.</p>
    <button class="btn sm" data-act="openData">Open data folder</button></div>`;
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
  $('#main').innerHTML = t ? (views[S.tab] || views.overview)(t) : '<div class="empty"><h2>No tournaments yet</h2><p>Create one to manage teams, brackets, party codes and map vetoes.</p></div>';
  renderModal();
  save();
}

function renderModal() {
  const t = cur(), dlg = $('#dlg'), m = t && modal && t.matches.find(x => x.id === modal);
  if (!m) { if (dlg.open) dlg.close(); return; }
  const A = label(t, m, 'a'), B = label(t, m, 'b'), v = m.veto, ready = m.a && m.b, nm = k => (k === 'a' ? A : B);
  let veto = '';
  if (!ready) veto = '<p class="mut">Waiting for both teams.</p>';
  else if (!v) veto = `<button class="btn red" data-act="vetoStart" data-id="${m.id}" ${t.pool.length < 3 ? 'disabled' : ''}>Start map veto (BO${boOf(t, m)}, ${t.pool.length} maps)</button>${t.pool.length < 3 ? ' <span class="mut">Add maps in Map Pool.</span>' : ''}`;
  else {
    const ci = curStep(v), st = ci >= 0 ? v.steps[ci] : null;
    const used = v.steps.map(s => s.map).filter(Boolean);
    veto = `<div class="grid2" style="grid-template-columns:1fr 1fr">
      <div class="steps">${v.steps.map((s, i) => `<div class="step ${s.act} ${i === ci ? 'cur' : ''}"><span class="k">${s.act}</span><span class="grow">${s.map ? '<b>' + esc(s.map) + '</b>' : '<span class="mut">—</span>'} ${s.team ? '<span class="mut">· ' + esc(nm(s.team)) + '</span>' : ''}</span>
        ${s.map && s.act !== 'ban' ? (s.side ? `<span class="tag done">${esc(nm(s.sideTeam))}: ${s.side}</span>` : (s.act === 'pick' ? `<span class="mut">${esc(nm(s.sideTeam))} picks side:</span> ` + sideBtns(m.id, i, [s.sideTeam]) : sideBtns(m.id, i, ['a', 'b'], nm))) : ''}</div>`).join('')}</div>
      <div>${st ? `<h3>${st.act === 'decider' ? 'Decider' : esc(nm(st.team)) + ' — ' + st.act}</h3><div class="maps">${v.pool.map(mp => `<div class="map ${used.includes(mp) ? 'off' : ''}" ${used.includes(mp) ? '' : `data-act="vetoMap" data-id="${m.id}" data-map="${esc(mp)}"`}>${esc(mp)}</div>`).join('')}</div>` : '<h3>Veto complete</h3>'}
      <div class="sp"></div><div class="row"><button class="btn sm" data-act="vetoUndo" data-id="${m.id}">Undo</button><button class="btn sm" data-act="vetoReset" data-id="${m.id}">Reset veto</button></div></div></div>`;
  }
  $('#dlg').innerHTML = `<div class="dh"><b>${roundName(t, m.r)} · BO${boOf(t, m)}</b><button class="btn sm" data-act="close">✕</button></div><div class="db">
    <h2>${esc(A)} <span class="mut">vs</span> ${esc(B)}</h2>
    <div class="row"><label>Party code <input class="code" id="mc" size="12" value="${esc(m.code)}" data-change="field" data-id="${m.id}" data-k="code"></label>
    <button class="btn sm" data-act="copyCode" data-id="${m.id}">Copy</button>
    <label>Time <input type="datetime-local" value="${esc(m.time)}" data-change="field" data-id="${m.id}" data-k="time"></label></div>
    <h3>Result</h3><div class="row">${esc(A)} <input type="number" min="0" size="3" style="width:60px" id="sa" value="${esc(m.sa)}"> – <input type="number" min="0" style="width:60px" id="sb" value="${esc(m.sb)}"> ${esc(B)}
    <button class="btn red" data-act="result" data-id="${m.id}" ${ready ? '' : 'disabled'}>Save final result</button>
    ${m.winner ? '' : `<button class="btn" data-act="liveScore" data-id="${m.id}" ${ready ? '' : 'disabled'}>${m.live ? 'Update live score' : '● Go live'}</button>${m.live ? `<button class="btn" data-act="endLive" data-id="${m.id}">End live</button>` : ''}`}
    ${m.winner && !m.bye ? `<button class="btn" data-act="clearResult" data-id="${m.id}">Clear</button><span class="tag done">Winner: ${esc(teamOf(t, m.winner).name)}</span>` : ''}</div>
    <h3>Map veto</h3>${veto}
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
    <label>Default <select name="bo"><option value="1">BO1</option><option value="3">BO3</option></select></label><label>Final <select name="fbo"><option value="1">BO1</option><option value="3" selected>BO3</option><option value="5">BO5</option></select></label></div>`, d => {
    const f = d.querySelector('form'), t = { id: uid(), name: f.n.value.trim() || 'Untitled tournament', bo: +f.bo.value, finalsBo: +f.fbo.value, teams: [], matches: [], generated: false, pool: DEFAULT_POOL.slice(), signupsOpen: false, maxTeams: 16, description: '', startDate: '', publicCodes: false };
    S.list.push(t); S.cur = t.id; S.tab = 'overview'; render();
  }),
  addTeam: () => { const n = $('#tn').value.trim(); if (!n) return toast('Enter a team name'); cur().teams.push({ id: uid(), name: n, players: $('#tp').value.trim() }); render(); $('#tn').focus(); },
  bulk: () => formDialog('Bulk add teams', '<p class="mut">One team name per line.</p><textarea name="b" style="height:220px"></textarea>', d => {
    d.querySelector('form').b.value.split('\n').map(s => s.trim()).filter(Boolean).forEach(n => cur().teams.push({ id: uid(), name: n, players: '' })); render(); }),
  shuffle: () => { const a = cur().teams; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } render(); },
  up: d => { const a = cur().teams, i = +d.i; if (i > 0) { [a[i], a[i - 1]] = [a[i - 1], a[i]]; render(); } },
  down: d => { const a = cur().teams, i = +d.i; if (i < a.length - 1) { [a[i], a[i + 1]] = [a[i + 1], a[i]]; render(); } },
  delTeam: d => { const x = cur().teams[+d.i]; if (x && confirm('Remove team "' + x.name + '"?')) { cur().teams.splice(+d.i, 1); render(); } },
  copyText: d => copy(d.v),
  gen: () => { generate(cur()); S.tab = 'bracket'; render(); },
  reset: () => { if (confirm('Reset bracket? All results, codes and vetoes will be lost.')) { const t = cur(); t.matches = []; t.generated = false; render(); } },
  open: d => { modal = d.id; renderModal(); },
  close: () => { modal = null; $('#dlg').close(); render(); },
  copyCode: d => { const m = M(d.id); m.code ? copy(m.code) : toast('No code set'); },
  copySummary: d => copy(summary(cur(), M(d.id))),
  result: d => { const t = cur(), m = M(d.id), sa = parseInt($('#sa').value), sb = parseInt($('#sb').value);
    if (isNaN(sa) || isNaN(sb) || sa === sb) return toast('Enter a valid non-tied score');
    m.sa = sa; m.sb = sb; m.live = false; m.winner = sa > sb ? m.a : m.b; recompute(t); render(); },
  clearResult: d => { const t = cur(), m = M(d.id); m.winner = null; m.live = false; m.sa = m.sb = ''; recompute(t); render(); },
  vetoStart: d => { const t = cur(), m = M(d.id), pool = t.pool.slice(); m.veto = { pool, steps: vetoPlan(pool.length, boOf(t, m)) }; autoDecider(m.veto); render(); },
  vetoMap: d => { const v = M(d.id).veto, i = curStep(v); if (i < 0) return; v.steps[i].map = d.map; autoDecider(v); render(); },
  vetoSide: d => { const s = M(d.id).veto.steps[+d.i]; s.sideTeam = d.team; s.side = d.side; render(); },
  vetoUndo: d => { const v = M(d.id).veto; for (let i = v.steps.length - 1; i >= 0; i--) if (v.steps[i].map) { const s = v.steps[i]; s.map = null; s.side = null; if (s.act === 'decider') s.sideTeam = null; break; } render(); },
  vetoReset: d => { const m = M(d.id); m.veto = null; render(); },
  addMap: () => { const n = $('#nm').value.trim(); if (!n) return; if (!S.allMaps.includes(n)) S.allMaps.push(n); const t = cur(); if (!t.pool.includes(n)) t.pool.push(n); render(); },
  defaultPool: () => { cur().pool = DEFAULT_POOL.slice(); render(); },
  export: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' })); a.download = 'valorant-organizer-backup.json'; a.click(); },
  import: () => $('#file').click(),
  liveScore: d => { const m = M(d.id); m.sa = parseInt($('#sa').value) || 0; m.sb = parseInt($('#sb').value) || 0; m.live = true; render(); toast('Live score updated'); },
  endLive: d => { M(d.id).live = false; render(); },
  pushNow: () => pushNow(),
  hostStart: async () => { const r = await D.hostStart({ port: +($('#hp')?.value) || undefined }); hostInfo = r; if (!r.ok) return (toast(r.error), render()); S.site = { url: 'http://localhost:' + r.port, key: r.key, auto: true, local: true }; render(); pushNow(); },
  hostStop: async () => { hostInfo = await D.hostStop(); if (S.site.local) S.site = { url: '', key: '', auto: true }; setSync(''); render(); },
  openData: () => D.openFolder(),
  fetchSignups: async () => { try { pending = await api('/api/signups'); render(); toast(pending.length + ' signups'); } catch (e) { toast('Failed: ' + e.message); } },
  acceptSignup: async d => { const x = pending.find(s => s.id === d.id), t = cur(); if (!x || t.generated) return; t.teams.push({ id: uid(), name: x.team, players: x.players }); pending = pending.filter(s => s.id !== d.id); render(); try { await api('/api/signups/' + d.id, { method: 'DELETE' }); } catch {} },
  rejectSignup: async d => { pending = pending.filter(s => s.id !== d.id); render(); try { await api('/api/signups/' + d.id, { method: 'DELETE' }); } catch {} },
  delT: () => { if (confirm('Delete this tournament?')) { S.list = S.list.filter(t => t.id !== S.cur); S.cur = S.list[0]?.id || null; render(); } }
};
const changes = {
  switch: el => { S.cur = el.value; modal = null; render(); },
  field: el => { const m = M(el.dataset.id); m[el.dataset.k] = el.value; save(); if (S.tab === 'matches' || S.tab === 'bracket') { const sx = scrollX; render(); scrollTo(sx, scrollY); } },
  pool: el => { const t = cur(); t.pool = S.allMaps.filter(m => m === el.dataset.map ? el.checked : t.pool.includes(m)); render(); },
  tfield: el => { const t = cur(); t[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.type === 'number' ? +el.value : el.value; render(); },
  sfield: el => { S.site[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; render(); },
  hostauto: async el => { hostInfo = await D.hostSet({ autostart: el.checked }); },
  rename: el => { cur().name = el.value.trim() || cur().name; render(); },
  bo: el => { cur().bo = +el.value; render(); },
  fbo: el => { cur().finalsBo = +el.value; render(); }
};
document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (!el || el.disabled) return; if (el.tagName !== 'BUTTON' && e.target.closest('button,input')) return; actions[el.dataset.act]?.(el.dataset); });
document.addEventListener('change', e => {
  const el = e.target;
  if (el.id === 'file') { const r = new FileReader(); r.onload = () => { try { const s = JSON.parse(r.result); if (!s.list) throw 0; s.site = S.site; S = s; render(); toast('Imported'); } catch { toast('Invalid file'); } }; r.readAsText(el.files[0]); return; }
  changes[el.dataset.change]?.(el);
});
$('#dlg').addEventListener('close', () => { if (modal) { modal = null; render(); } });
render();
schedulePush();
(async () => {
  if (!D) return;
  hostInfo = await D.hostStatus();
  if (hostInfo.autostart && !hostInfo.running) hostInfo = await D.hostStart();
  if (hostInfo.running) { S.site = { url: 'http://localhost:' + hostInfo.port, key: hostInfo.key, auto: true, local: true }; pushNow(); }
  render();
})();
