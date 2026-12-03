// Shared helpers for the admin panel and the public site: ranks, roles, agents, map art, player + map stats, shared HTML.
(function (g) {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RANKS = ['Unranked', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Immortal', 'Radiant'];
  const ROLES = ['Flex', 'Duelist', 'Initiator', 'Controller', 'Sentinel'];
  const AGENTS = ['Astra', 'Breach', 'Brimstone', 'Chamber', 'Clove', 'Cypher', 'Deadlock', 'Fade', 'Gekko', 'Harbor', 'Hush', 'Iso', 'Jett', 'KAY/O', 'Killjoy', 'Miks', 'Neon', 'Omen', 'Phoenix', 'Raze', 'Reyna', 'Sage', 'Skye', 'Sova', 'Tejo', 'Veto', 'Viper', 'Vyse', 'Waylay', 'Yoru'];
  const MAPS = {
    Abyss: { s: 2, c: ['#2b3a8f', '#06070f'] }, Ascent: { s: 2, c: ['#3d7ab8', '#c98a3a'] }, Bind: { s: 2, c: ['#d9822b', '#3a1f10'] }, Breeze: { s: 2, c: ['#14a39b', '#1d5a6a'] },
    Corrode: { s: 2, c: ['#8a4b2a', '#233a2e'] }, Fracture: { s: 2, c: ['#3a8a4a', '#4a3320'] }, Haven: { s: 3, c: ['#2fa86a', '#0f2f33'] }, Icebox: { s: 2, c: ['#3a9ac8', '#1b3a52'] },
    Lotus: { s: 3, c: ['#a04ac8', '#c0407a'] }, Pearl: { s: 2, c: ['#2a6fd0', '#1aa89a'] }, Split: { s: 2, c: ['#c8404a', '#222c38'] }, Sunset: { s: 2, c: ['#f08a3a', '#a8307a'] }
  };
  const hue = n => { let h = 0; for (const ch of n) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
  const mapGrad = n => { const i = MAPS[n]; if (i) return `linear-gradient(135deg,${i.c[0]},${i.c[1]})`; const h = hue(n); return `linear-gradient(135deg,hsl(${h},55%,36%),hsl(${(h + 50) % 360},55%,16%))`; };
  let ART = {};
  const loadMapArt = () => fetch('/api/maps').then(r => r.json()).then(d => { ART = d || {}; return ART; }).catch(() => ART);
  // CSS background: official art when available (kind: splash | wide | tall), gradient underneath as fallback
  const mapBg = (n, kind = 'splash') => { const a = ART[n], u = a && a[kind]; return u && /^(https:\/\/|\/maps\/)[^\s"'()<>]+$/.test(u) ? `url(${u}) center/cover no-repeat,${mapGrad(n)}` : mapGrad(n); };
  const mapSites = n => (MAPS[n] ? MAPS[n].s : 2);
  const rankPill = r => `<span class="pill rk-${E(String(r || 'Unranked').toLowerCase())}">${E(r || 'Unranked')}</span>`;
  const rolePill = r => `<span class="pill role-${E(String(r || 'Flex').toLowerCase())}">${E(r || 'Flex')}</span>`;
  // tracker.gg profile for a Riot ID like "Name#TAG" ('' if it isn't one)
  const trackerUrl = id => /^[^#]+#[^#]+$/.test(String(id || '').trim()) ? 'https://tracker.gg/valorant/profile/riot/' + encodeURIComponent(String(id).trim()) + '/overview' : '';
  const trackerLink = id => { const u = trackerUrl(id); return u ? ` <a href="${E(u)}" target="_blank" rel="noopener noreferrer" title="Check rank on tracker.gg" style="font-size:12px;opacity:.75;white-space:nowrap">tracker.gg ↗</a>` : ''; };
  const f1 = v => (Math.round(v * 100) / 100).toFixed(2);

  function playerStats(t) {
    const tn = id => (t.teams.find(x => x.id === id) || {}).name || '';
    return (t.players || []).map(p => {
      const o = { p, team: tn(p.teamId), matches: 0, w: 0, l: 0, k: 0, d: 0, a: 0, acsSum: 0, acsN: 0, agents: {}, log: [] };
      (t.matches || []).forEach(m => {
        const s = m.stats && m.stats[p.id]; if (!s) return;
        const has = [s.k, s.d, s.a, s.acs, s.agent].some(v => v !== '' && v != null); if (!has) return;
        const k = +s.k || 0, d = +s.d || 0, a = +s.a || 0;
        o.matches++; o.k += k; o.d += d; o.a += a;
        if (s.acs !== '' && s.acs != null && !isNaN(+s.acs)) { o.acsSum += +s.acs; o.acsN++; }
        if (s.agent) o.agents[s.agent] = (o.agents[s.agent] || 0) + 1;
        const side = m.a === p.teamId ? 'a' : m.b === p.teamId ? 'b' : null, opp = side ? (side === 'a' ? m.b : m.a) : null;
        const won = m.winner && side ? m.winner === m[side] : null; if (won === true) o.w++; if (won === false) o.l++;
        o.log.push({ m, s, k, d, a, won, opp: tn(opp), score: side ? (side === 'a' ? `${m.sa}–${m.sb}` : `${m.sb}–${m.sa}`) : '' });
      });
      o.kd = o.d ? o.k / o.d : o.k; o.kda = (o.k + o.a) / Math.max(o.d, 1); o.acs = o.acsN ? o.acsSum / o.acsN : null;
      o.top = Object.entries(o.agents).sort((x, y) => y[1] - x[1]).map(x => x[0]);
      return o;
    });
  }
  function mapStats(t) {
    const acc = {}; const get = n => acc[n] || (acc[n] = { name: n, bans: 0, picks: 0, deciders: 0, played: 0 });
    (t.pool || []).forEach(get);
    (t.matches || []).forEach(m => { if (!m.veto) return; m.veto.steps.forEach(s => { if (!s.map) return; const o = get(s.map); if (s.act === 'ban') o.bans++; else { s.act === 'pick' ? o.picks++ : o.deciders++; if (m.winner) o.played++; } }); });
    return Object.values(acc);
  }
  function mapCards(t, opt = {}) {
    const st = {}; mapStats(t).forEach(o => (st[o.name] = o));
    const names = opt.all || Object.keys(st), pool = new Set(t.pool || []);
    const maxBan = Math.max(1, ...Object.values(st).map(o => o.bans));
    if (!names.length) return '<p class="mut">No maps yet.</p>';
    return `<div class="mapgrid">${names.map(n => { const o = st[n] || { bans: 0, picks: 0, deciders: 0, played: 0 }, inp = pool.has(n);
      return `<div class="mapcard ${inp ? 'on' : 'off'}" style="--g:${mapBg(n)}" ${opt.attr ? opt.attr(n) : ''}><div class="mc-top"><span class="pill ${inp ? 'pill-on' : ''}">${inp ? 'IN POOL' : 'OUT'}</span><span>${mapSites(n)} sites</span></div>
      <div class="mc-name">${E(n)}</div><div class="mc-stats"><div><b>${o.played}</b>played</div><div><b>${o.picks + o.deciders}</b>picked</div><div><b>${o.bans}</b>banned</div></div><div class="bar"><i style="width:${Math.round(o.bans / maxBan * 100)}%"></i></div></div>`; }).join('')}</div>`;
  }
  const COLS = [['matches', 'Maps'], ['wl', 'W–L'], ['k', 'K'], ['d', 'D'], ['a', 'A'], ['kd', 'K/D'], ['kda', 'KDA'], ['acs', 'ACS']];
  function statsTable(t, opt = {}) {
    const sort = opt.sort || 'acs', rows = playerStats(t).filter(o => o.matches > 0);
    if (!rows.length) return '<p class="mut">No player stats yet. They appear once match stats are entered.</p>';
    const val = (o, k) => (k === 'wl' ? o.w : o[k]);
    rows.sort((x, y) => (val(y, sort) ?? -1) - (val(x, sort) ?? -1));
    return `<div class="tscroll"><table class="stt"><tr><th>#</th><th>Player</th><th>Team</th>${COLS.map(([k, n]) => `<th class="sortable ${sort === k ? 'sorted' : ''}" ${opt.sortAttr ? opt.sortAttr(k) : ''}>${n}</th>`).join('')}<th>Agents</th></tr>
      ${rows.map((o, i) => `<tr class="clk" ${opt.attr ? opt.attr(o) : ''}><td class="mut">${i + 1}</td><td><b>${E(o.p.riotId)}</b></td><td class="mut">${E(o.team)}</td><td>${o.matches}</td><td>${o.w}–${o.l}</td><td>${o.k}</td><td>${o.d}</td><td>${o.a}</td><td>${f1(o.kd)}</td><td>${f1(o.kda)}</td><td>${o.acs == null ? '—' : Math.round(o.acs)}</td><td class="mut">${E(o.top.slice(0, 2).join(', '))}</td></tr>`).join('')}</table></div>`;
  }
  function profileHtml(t, o) {
    const tile = (v, l) => `<div class="ptile"><b>${v}</b><span>${l}</span></div>`;
    return `<div class="phead">${o.p.card ? `<img src="/api/card/${E(o.p.card)}/large.png" alt="" style="height:150px;border-radius:8px">` : `<div class="avatar big">${E((o.p.riotId || '?')[0])}</div>`}<div><h2 style="margin:0">${E(o.p.riotId)} ${trackerUrl(o.p.riotId) ? `<a href="${E(trackerUrl(o.p.riotId))}" target="_blank" rel="noopener noreferrer" style="font-size:12px;font-weight:700;color:var(--grn,#3ddc97);text-decoration:none;letter-spacing:1px">tracker.gg ↗</a>` : ''}</h2><div>${rankPill(o.p.rank)} ${rolePill(o.p.role)} ${o.team ? `<span class="mut">· ${E(o.team)}</span>` : ''}</div></div></div>
      <div class="ptiles">${tile(o.matches, 'Maps')}${tile(o.w + '–' + o.l, 'Record')}${tile(f1(o.kd), 'K/D')}${tile(f1(o.kda), 'KDA')}${tile(o.acs == null ? '—' : Math.round(o.acs), 'Avg ACS')}${tile(E(o.top[0] || '—'), 'Top agent')}</div>
      <h3>Match log</h3>${o.log.length ? `<div class="tscroll"><table class="stt"><tr><th>Opponent</th><th>Result</th><th>Agent</th><th>K</th><th>D</th><th>A</th><th>ACS</th></tr>${o.log.map(l => `<tr><td>${E(l.opp || '—')}</td><td>${l.won == null ? '—' : `<span class="pill ${l.won ? 'pill-on' : ''}">${l.won ? 'W' : 'L'}</span> ${E(l.score)}`}</td><td>${E(l.s.agent || '—')}</td><td>${l.k}</td><td>${l.d}</td><td>${l.a}</td><td>${l.s.acs === '' || l.s.acs == null ? '—' : E(l.s.acs)}</td></tr>`).join('')}</table></div>` : '<p class="mut">No matches recorded yet.</p>'}`;
  }
  // ---- time zones: match times are wall-clock strings ("2026-12-01T19:00") in the tournament's zone (default OCE: Sydney) ----
  const TZ_LIST = [['Australia/Sydney', 'Sydney / Melbourne (AEST/AEDT)'], ['Australia/Brisbane', 'Brisbane (AEST, no DST)'], ['Australia/Adelaide', 'Adelaide (ACST/ACDT)'], ['Australia/Darwin', 'Darwin (ACST)'], ['Australia/Perth', 'Perth (AWST)'], ['Australia/Hobart', 'Hobart (AEST/AEDT)'], ['Pacific/Auckland', 'New Zealand (NZST/NZDT)'], ['Pacific/Fiji', 'Fiji'], ['Pacific/Port_Moresby', 'Papua New Guinea'], ['UTC', 'UTC']];
  const DEF_TZ = 'Australia/Sydney';
  const okTz = tz => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return tz; } catch { return DEF_TZ; } };
  const offMs = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(ms)).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000; };
  const parseTz = (str, tz) => { const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(str || ''); if (!m) return NaN; tz = okTz(tz || DEF_TZ); const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]); let t = wall - offMs(wall, tz); t = wall - offMs(t, tz); return t; };
  const toInputTz = (ms, tz) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: okTz(tz || DEF_TZ), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map(x => [x.type, x.value])); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  const fmtTz = (ms, tz, o) => new Intl.DateTimeFormat('en-AU', { timeZone: okTz(tz || DEF_TZ), weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZoneName: 'short', ...(o || {}) }).format(ms);
  // "Tue 1 Dec, 19:00 AEDT" (+ " · your time: …" when the viewer is in a different zone)
  const when = (str, tz, opt = {}) => { const ms = parseTz(str, tz); if (isNaN(ms)) return ''; const a = fmtTz(ms, tz, opt.o); let mine = ''; try { const vz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (!opt.noLocal && vz && vz !== okTz(tz || DEF_TZ) && offMs(ms, vz) !== offMs(ms, okTz(tz || DEF_TZ))) mine = ' · your time: ' + fmtTz(ms, vz, { weekday: undefined, day: undefined, month: undefined, timeZoneName: 'short' }); } catch {} return a + mine; };
  const ics = (title, startMs, mins, desc, url) => { const f = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); return 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Valorant OCE Tournament Maker//EN\r\nBEGIN:VEVENT\r\nUID:' + startMs + '-' + title.replace(/\W/g, '') + '@oce-tournament\r\nDTSTAMP:' + f(Date.now()) + '\r\nDTSTART:' + f(startMs) + '\r\nDTEND:' + f(startMs + mins * 60000) + '\r\nSUMMARY:' + title.replace(/[,;]/g, ' ') + '\r\nDESCRIPTION:' + String(desc || '').replace(/[,;\n]/g, ' ') + '\r\nURL:' + (url || '') + '\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'; };

  // ================= bracket engine: single elimination, double elimination, round robin =================
  // A match: { id, br:'W'|'L'|'G'|'R', r (stage/wave), i, rd (round inside its section), name, a, b, sa, sb, winner, bye, dead, src? }
  // Double elimination matches carry src:{a:{id,k},b:{id,k}} — k 'W' = winner of that match, 'L' = loser of it, 'A'/'B' = team a/b of it (bracket reset).
  const uidE = () => Math.random().toString(36).slice(2, 9);
  const seedOrder = n => { let o = [1]; while (o.length < n) { const m = o.length * 2 + 1; o = o.flatMap(x => [x, m - x]); } return o; };
  const fmtOf = t => (t.format === 'double' ? 'double' : t.format === 'rr' ? 'rr' : t.format === 'swiss' ? 'swiss' : t.format === 'groups' ? 'groups' : 'single');
  const hasTable = t => ['rr', 'swiss', 'groups'].includes(fmtOf(t));
  const FORMATS = { single: 'Single elimination', double: 'Double elimination', rr: 'Round robin', swiss: 'Swiss', groups: 'Groups + playoffs' };
  const rkVal = p => Math.max(0, RANKS.indexOf(p.verifiedRank || p.rank));
  function applySeeding(t) {
    if (t.seeding === 'rank') { const avg = tm => { const ms = (t.players || []).filter(p => p.teamId === tm.id); return ms.length ? ms.reduce((a, p) => a + rkVal(p), 0) / ms.length : 0; }; t.teams.sort((x, y) => avg(y) - avg(x)); }
    else if (t.seeding === 'random') { for (let i = t.teams.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [t.teams[i], t.teams[j]] = [t.teams[j], t.teams[i]]; } }
  }
  const mkM = o => Object.assign({ id: uidE(), br: 'W', r: 0, i: 0, rd: 0, name: '', a: null, b: null, sa: '', sb: '', winner: null, code: '', time: '', notes: '', veto: null }, o);
  function genSingle(t) {
    const n = t.teams.length, size = 2 ** Math.ceil(Math.log2(Math.max(2, n))), order = seedOrder(size);
    for (let r = 0, c = size / 2; c >= 1; r++, c /= 2) for (let i = 0; i < c; i++) t.matches.push(mkM({ r, i, rd: r + 1 }));
    t.matches.filter(m => m.r === 0).forEach(m => { m.a = t.teams[order[m.i * 2] - 1]?.id || null; m.b = t.teams[order[m.i * 2 + 1] - 1]?.id || null; });
  }
  function genDouble(t) {
    const n = t.teams.length, size = 2 ** Math.ceil(Math.log2(Math.max(3, n))), k = Math.log2(size), order = seedOrder(size), ms = t.matches;
    const W = [], L = [];
    for (let rd = 1; rd <= k; rd++) { W[rd] = []; for (let i = 0; i < size / 2 ** rd; i++) { const m = mkM({ br: 'W', i, rd, name: rd === k ? 'Winners Final' : rd === k - 1 ? 'Winners Semi-final' : 'Winners Round ' + rd }); W[rd].push(m); ms.push(m); } }
    W[1].forEach((m, i) => { m.a = t.teams[order[i * 2] - 1]?.id || null; m.b = t.teams[order[i * 2 + 1] - 1]?.id || null; m.seed = true; });
    for (let rd = 2; rd <= k; rd++) W[rd].forEach((m, i) => { m.src = { a: { id: W[rd - 1][2 * i].id, k: 'W' }, b: { id: W[rd - 1][2 * i + 1].id, k: 'W' } }; });
    const lr = 2 * (k - 1);
    for (let rd = 1; rd <= lr; rd++) { L[rd] = []; const cnt = size / 2 ** (Math.floor((rd + 1) / 2) + 1); for (let i = 0; i < cnt; i++) { const m = mkM({ br: 'L', i, rd, name: rd === lr ? 'Losers Final' : rd === lr - 1 ? 'Losers Semi-final' : 'Losers Round ' + rd }); L[rd].push(m); ms.push(m); } }
    L[1].forEach((m, i) => { m.src = { a: { id: W[1][2 * i].id, k: 'L' }, b: { id: W[1][2 * i + 1].id, k: 'L' } }; });
    for (let rd = 2; rd <= lr; rd++) L[rd].forEach((m, i) => {
      if (rd % 2 === 0) { const j = rd / 2, cnt = L[rd].length, wi = j % 2 === 1 ? i : cnt - 1 - i; m.src = { a: { id: L[rd - 1][i].id, k: 'W' }, b: { id: W[j + 1][wi].id, k: 'L' } }; }
      else m.src = { a: { id: L[rd - 1][2 * i].id, k: 'W' }, b: { id: L[rd - 1][2 * i + 1].id, k: 'W' } };
    });
    const g1 = mkM({ br: 'G', i: 0, rd: 1, name: 'Grand Final' }), g2 = mkM({ br: 'G', i: 1, rd: 2, name: 'Bracket Reset' });
    g1.src = { a: { id: W[k][0].id, k: 'W' }, b: { id: L[lr][0].id, k: 'W' } }; g2.reset = true; g2.src = { a: { id: g1.id, k: 'A' }, b: { id: g1.id, k: 'B' } };
    ms.push(g1, g2);
    const depth = {}; ms.forEach(m => { const ids = m.src ? [m.src.a.id, m.src.b.id] : []; m.r = ids.length ? 1 + Math.max(...ids.map(id => depth[id])) : 0; depth[m.id] = m.r; });
  }
  function genRR(t) {
    const ids = t.teams.map(x => x.id); if (ids.length % 2) ids.push(null);
    const n = ids.length, arr = [...ids];
    for (let r = 0; r < n - 1; r++) {
      let i = 0; for (let k = 0; k < n / 2; k++) { const a = arr[k], b = arr[n - 1 - k]; if (a && b) t.matches.push(mkM({ br: 'R', r, i: i++, rd: r + 1, name: 'Round ' + (r + 1), a: r % 2 && k === 0 ? b : a, b: r % 2 && k === 0 ? a : b })); }
      arr.splice(1, 0, arr.pop());
    }
  }
  function generate(t) { applySeeding(t); t.matches = []; const f = fmtOf(t); if (f === 'double' && t.teams.length >= 3) genDouble(t); else if (f === 'rr') genRR(t); else if (f === 'swiss' && t.teams.length >= 3) { genSwiss(t); } else if (f === 'groups' && t.teams.length >= 4) { genGroups(t); } else { t.format = 'single'; genSingle(t); } t.generated = true; recompute(t); }
  function recSingle(t) {
    const by = (r, i) => t.matches.find(m => m.r === r && m.i === i);
    [...t.matches].sort((x, y) => x.r - y.r).forEach(m => {
      if (m.r > 0) { m.a = by(m.r - 1, m.i * 2).winner; m.b = by(m.r - 1, m.i * 2 + 1).winner; }
      const bye = m.r === 0 && !!m.a !== !!m.b;
      if (bye) { m.winner = m.a || m.b; m.bye = true; }
      else { m.bye = false; if (m.winner && m.winner !== m.a && m.winner !== m.b) { m.winner = null; m.sa = m.sb = ''; } }
    });
  }
  function recDouble(t) {
    const by = Object.fromEntries(t.matches.map(m => [m.id, m]));
    const res = src => { const s = by[src.id]; if (src.k === 'A' || src.k === 'B') { const x = src.k === 'A' ? s.a : s.b; return x ? { team: x } : {}; }
      if (src.k === 'W') return s.dead ? { dead: true } : s.winner ? { team: s.winner } : {};
      if (s.dead || s.bye) return { dead: true }; const lo = s.winner ? (s.winner === s.a ? s.b : s.a) : null; return lo ? { team: lo } : {}; };
    t.matches.forEach(m => {
      m.bye = false; m.dead = false;
      if (m.reset) {
        const g = by[m.src.a.id];
        if (g.winner) { m.a = g.a; m.b = g.b; if (g.winner === g.a) { m.bye = true; m.skip = true; m.winner = g.winner; m.sa = m.sb = ''; } else { m.skip = false; if (m.winner && m.winner !== m.a && m.winner !== m.b) { m.winner = null; m.sa = m.sb = ''; } } }
        else { m.a = m.b = null; m.skip = false; m.winner = null; m.sa = m.sb = ''; }
        return;
      }
      let x, y;
      if (m.seed) { x = m.a ? { team: m.a } : { dead: true }; y = m.b ? { team: m.b } : { dead: true }; }
      else { x = res(m.src.a); y = res(m.src.b); m.a = x.team || null; m.b = y.team || null; }
      if (x.dead && y.dead) { m.dead = true; m.winner = null; return; }
      if (x.dead || y.dead) { const t1 = x.dead ? y.team : x.team; if (t1) { m.bye = true; m.winner = t1; m.sa = m.sb = ''; } else m.winner = null; return; }
      if (m.winner && m.winner !== m.a && m.winner !== m.b) { m.winner = null; m.sa = m.sb = ''; }
    });
  }
  // ---- Groups + playoffs: snake-seeded round-robin groups, then the top two of each group go into a single-elimination bracket ----
  const groupCount = t => Math.max(2, Math.min(4, Math.floor((t.teams || []).length / 2), +t.groupCount || ((t.teams || []).length >= 12 ? 4 : 2)));
  const gLetter = g => String.fromCharCode(65 + g);
  function genGroups(t) {
    const G = groupCount(t), groups = Array.from({ length: G }, () => []);
    t.teams.forEach((tm, i) => { const row = Math.floor(i / G); groups[row % 2 ? G - 1 - (i % G) : i % G].push(tm.id); });
    let GR = 0;
    groups.forEach((ids, g) => {
      const arr = [...ids]; if (arr.length % 2) arr.push(null); const n = arr.length; GR = Math.max(GR, n - 1);
      for (let r = 0; r < n - 1; r++) { let i = 0; for (let k = 0; k < n / 2; k++) { const a = arr[k], b = arr[n - 1 - k]; if (a && b) t.matches.push(mkM({ br: 'R', grp: g, r, i: g * 100 + i++, rd: r + 1, name: 'Round ' + (r + 1), a, b })); } arr.splice(1, 0, arr.pop()); }
    });
    const Q = G * 2, size = 2 ** Math.ceil(Math.log2(Q)), k = Math.log2(size), order = seedOrder(size), rounds = [];
    const nameOf = n => (n === 1 ? 'Final' : n === 2 ? 'Semi-finals' : n === 3 ? 'Quarter-finals' : 'Round of ' + 2 ** n);
    for (let r = 0; r < k; r++) { rounds[r] = []; for (let i = 0; i < size / 2 ** (r + 1); i++) rounds[r].push(mkM({ br: 'P', r: GR + r, i, rd: r + 1, name: nameOf(k - r) })); }
    const slot = s => (s - 1 < Q ? { g: (s - 1) % G, pos: Math.floor((s - 1) / G) } : null);
    rounds[0].forEach((m, i) => { m.qa = slot(order[i * 2]); m.qb = slot(order[i * 2 + 1]); });
    for (let r = 1; r < k; r++) rounds[r].forEach((m, i) => { m.src = { a: { id: rounds[r - 1][2 * i].id, k: 'W' }, b: { id: rounds[r - 1][2 * i + 1].id, k: 'W' } }; });
    rounds.flat().forEach(m => t.matches.push(m));
  }
  function groupTables(t) {
    const G = new Set((t.matches || []).filter(m => m.br === 'R').map(m => m.grp)).size, out = [];
    for (let g = 0; g < G; g++) {
      const ids = new Set(); (t.matches || []).filter(m => m.br === 'R' && m.grp === g).forEach(m => { ids.add(m.a); ids.add(m.b); });
      const row = {}; ids.forEach(id => { row[id] = { team: id, name: teamName(t, id), p: 0, w: 0, l: 0, pf: 0, pa: 0 }; });
      (t.matches || []).filter(m => m.br === 'R' && m.grp === g && m.winner && row[m.a] && row[m.b]).forEach(m => { const A = row[m.a], B = row[m.b], sa = +m.sa || 0, sb = +m.sb || 0; A.p++; B.p++; A.pf += sa; A.pa += sb; B.pf += sb; B.pa += sa; (m.winner === m.a ? A : B).w++; (m.winner === m.a ? B : A).l++; });
      out.push({ title: 'Group ' + gLetter(g), rows: Object.values(row).sort((x, y) => y.w - x.w || (y.pf - y.pa) - (x.pf - x.pa) || y.pf - x.pf || x.name.localeCompare(y.name)) });
    }
    return out;
  }
  function recGroups(t) {
    const ms = t.matches, by = Object.fromEntries(ms.map(m => [m.id, m]));
    ms.filter(m => m.br === 'R').forEach(m => { if (m.winner && m.winner !== m.a && m.winner !== m.b) { m.winner = null; m.sa = m.sb = ''; } });
    const groupDone = ms.filter(m => m.br === 'R').every(m => m.winner), tabs = groupDone ? groupTables(t) : null;
    const settle = (m, x, y) => { // x / y: {team} | {dead} | {}
      if (m.winner && m.winner !== x.team && m.winner !== y.team) { m.winner = null; m.sa = m.sb = ''; }
      m.a = x.team || null; m.b = y.team || null; m.bye = false; m.dead = false;
      if (x.dead && y.dead) { m.dead = true; m.winner = null; return; }
      if (x.dead || y.dead) { const t1 = x.dead ? y.team : x.team; if (t1) { m.bye = true; m.winner = t1; m.sa = m.sb = ''; } else m.winner = null; }
    };
    ms.filter(m => m.br === 'P').sort((p, q) => p.r - q.r || p.i - q.i).forEach(m => {
      const res = q => q === null || q === undefined ? { dead: true } : tabs ? ((tabs[q.g] && tabs[q.g].rows[q.pos]) ? { team: tabs[q.g].rows[q.pos].team } : { dead: true }) : {};
      if (m.src) { const r = s => { const o = by[s.id]; return o.dead ? { dead: true } : o.winner ? { team: o.winner } : {}; }; settle(m, r(m.src.a), r(m.src.b)); }
      else settle(m, res(m.qa), res(m.qb));
    });
  }
  // every format that shows tables: [{ title, rows }]
  const tables = t => (fmtOf(t) === 'groups' ? groupTables(t) : hasTable(t) ? [{ title: 'Standings', rows: standings(t) }] : []);
  // ---- Swiss: fixed number of rounds, each round pairs teams on similar records, no rematches, byes for odd counts ----
  const swissTotal = t => Math.max(2, Math.min(10, +t.swissRounds || Math.ceil(Math.log2(Math.max(2, (t.teams || []).length)))));
  function swissTable(t) {
    const row = {}; (t.teams || []).forEach((tm, i) => { row[tm.id] = { id: tm.id, seed: i, w: 0, d: 0, opp: [], bye: false }; });
    (t.matches || []).forEach(m => { const A = row[m.a], B = row[m.b];
      if (m.bye && m.winner && row[m.winner]) { row[m.winner].w++; row[m.winner].bye = true; return; }
      if (!A || !B || !m.winner) return; A.opp.push(m.b); B.opp.push(m.a); (m.winner === m.a ? A : B).w++; const d = (+m.sa || 0) - (+m.sb || 0); A.d += d; B.d -= d; });
    Object.values(row).forEach(r => { r.bh = r.opp.reduce((s, o) => s + (row[o] ? row[o].w : 0), 0); });
    return row;
  }
  function pairSwiss(order, played) {
    // backtracking: pair the best remaining team with the best opponent it has not met; returns null if impossible
    const res = []; const used = new Set();
    const go = () => { const a = order.find(x => !used.has(x)); if (!a) return true; used.add(a);
      for (const b of order) { if (used.has(b) || played[a].has(b)) continue; used.add(b); res.push([a, b]); if (go()) return true; res.pop(); used.delete(b); }
      used.delete(a); return false; };
    return go() ? res : null;
  }
  function swissNext(t) {
    const rd = Math.max(-1, ...t.matches.map(m => m.r)) + 1, row = swissTable(t), played = Object.fromEntries(Object.keys(row).map(k => [k, new Set(row[k].opp)]));
    let order = Object.values(row).sort((x, y) => (rd === 0 ? 0 : y.w - x.w || y.bh - x.bh || y.d - x.d) || x.seed - y.seed).map(r => r.id), bye = null;
    if (order.length % 2) { bye = [...order].reverse().find(id => !row[id].bye) || order[order.length - 1]; order = order.filter(id => id !== bye); }
    let pairs;
    if (rd === 0) { const h = order.length / 2; pairs = order.slice(0, h).map((id, i) => [id, order[i + h]]); } // seed 1 v middle, etc.
    else pairs = pairSwiss(order, played) || order.reduce((acc, id, i) => (i % 2 ? acc : acc.concat([[id, order[i + 1]]])), []);
    let i = 0; pairs.forEach(([a, b]) => t.matches.push(mkM({ br: 'R', r: rd, i: i++, rd: rd + 1, name: 'Round ' + (rd + 1), a, b })));
    if (bye) t.matches.push(mkM({ br: 'R', r: rd, i: i++, rd: rd + 1, name: 'Round ' + (rd + 1), a: bye, b: null, bye: true, winner: bye }));
  }
  function genSwiss(t) { swissNext(t); }
  function recSwiss(t) {
    t.matches.forEach(m => { if (m.bye) return; if (m.winner && m.winner !== m.a && m.winner !== m.b) { m.winner = null; m.sa = m.sb = ''; } });
    const last = Math.max(-1, ...t.matches.map(m => m.r)); if (last < 0 || last + 1 >= swissTotal(t)) return;
    if (t.matches.filter(m => m.r === last).every(m => m.winner)) swissNext(t);
  }
  function recRR(t) { t.matches.forEach(m => { m.bye = false; if (m.winner && m.winner !== m.a && m.winner !== m.b) { m.winner = null; m.sa = m.sb = ''; } }); }
  function recompute(t) { const f = fmtOf(t); if (f === 'double' && t.matches.some(m => m.src)) recDouble(t); else if (f === 'rr') recRR(t); else if (f === 'swiss') recSwiss(t); else if (f === 'groups' && t.matches.some(m => m.br === 'P')) recGroups(t); else recSingle(t); }
  const rcount = t => Math.max(0, ...t.matches.map(m => m.r)) + 1;
  const mname = (t, m) => { if (fmtOf(t) !== 'single') return m.name || 'Round ' + (m.r + 1); const R = rcount(t), n = R - m.r; return n === 1 ? 'Final' : n === 2 ? 'Semi-finals' : n === 3 ? 'Quarter-finals' : 'Round ' + (m.r + 1); };
  const boOf = (t, m) => { const f = fmtOf(t); if (f === 'double') return m.br === 'G' ? t.finalsBo : t.bo; if (f === 'groups') { const lastP = Math.max(...t.matches.filter(x => x.br === 'P').map(x => x.r)); return m.br === 'P' && m.r === lastP ? t.finalsBo : t.bo; } if (f === 'rr' || f === 'swiss') return t.bo; return m.r === rcount(t) - 1 ? t.finalsBo : t.bo; };
  const slot = (t, m, s) => { const x = (t.teams || []).find(q => q.id === m[s]); return x ? x.name : (m.bye || m.seed || (fmtOf(t) === 'single' && m.r === 0) ? 'BYE' : 'TBD'); };
  const teamName = (t, id) => ((t.teams || []).find(q => q.id === id) || {}).name || '';
  function standings(t) {
    const row = {}; (t.teams || []).forEach(tm => { row[tm.id] = { team: tm.id, name: tm.name, p: 0, w: 0, l: 0, pf: 0, pa: 0 }; });
    (t.matches || []).filter(m => m.bye && m.winner && row[m.winner] && fmtOf(t) === 'swiss').forEach(m => { row[m.winner].w++; });
    (t.matches || []).filter(m => m.winner && !m.bye && row[m.a] && row[m.b]).forEach(m => { const A = row[m.a], B = row[m.b], sa = +m.sa || 0, sb = +m.sb || 0; A.p++; B.p++; A.pf += sa; A.pa += sb; B.pf += sb; B.pa += sa; (m.winner === m.a ? A : B).w++; (m.winner === m.a ? B : A).l++; });
    if (fmtOf(t) === 'swiss') { const sw = swissTable(t); Object.values(row).forEach(r => { r.bh = (sw[r.team] || {}).bh || 0; }); return Object.values(row).sort((x, y) => y.w - x.w || y.bh - x.bh || (y.pf - y.pa) - (x.pf - x.pa) || x.name.localeCompare(y.name)); }
    return Object.values(row).sort((x, y) => y.w - x.w || (y.pf - y.pa) - (x.pf - x.pa) || y.pf - x.pf || x.name.localeCompare(y.name));
  }
  function champion(t) {
    const ms = t.matches || []; if (!ms.length) return null; const f = fmtOf(t);
    if (f === 'groups') { const ps = ms.filter(m => m.br === 'P'); if (!ps.length) return null; const last = ps.reduce((a, b) => (b.r > a.r ? b : a)); return last.winner || null; }
    if (f === 'swiss') { const R = swissTotal(t); if (Math.max(-1, ...ms.map(m => m.r)) + 1 < R || !ms.every(m => m.winner)) return null; return standings(t)[0].team; }
    if (f === 'rr') { if (!ms.every(m => m.winner)) return null; const s = standings(t); return s[0] ? s[0].team : null; }
    if (f === 'double') { const g2 = ms.find(m => m.reset); return g2 && g2.winner ? g2.winner : null; }
    const last = ms.find(m => m.r === rcount(t) - 1); return last && last.winner ? last.winner : null;
  }
  // shared by every bracket renderer: [{ title, cols:[{ title, matches }] }]
  function sections(t) {
    const f = fmtOf(t), vis = (t.matches || []).filter(m => !m.dead && !(m.reset && m.skip));
    const group = (list, key) => { const cols = {}; list.forEach(m => (cols[key(m)] = cols[key(m)] || []).push(m)); return Object.keys(cols).map(Number).sort((x, y) => x - y).map(k => ({ title: cols[k][0].name || mname(t, cols[k][0]), matches: cols[k].sort((x, y) => x.i - y.i) })); };
    if (f === 'single') return [{ title: '', cols: group(vis, m => m.r).map((c, i, all) => ({ ...c, title: mname(t, c.matches[0]) })) }];
    if (f === 'rr' || f === 'swiss') return [{ title: 'Fixtures', cols: group(vis, m => m.r) }];
    if (f === 'groups') { const gs = [...new Set(vis.filter(m => m.br === 'R').map(m => m.grp))].sort((x, y) => x - y); return [...gs.map(g => ({ title: 'Group ' + gLetter(g), cols: group(vis.filter(m => m.br === 'R' && m.grp === g), m => m.r) })), { title: 'Playoffs', cols: group(vis.filter(m => m.br === 'P'), m => m.rd) }].filter(s => s.cols.length); }
    return [['Winners bracket', 'W'], ['Losers bracket', 'L'], ['Grand final', 'G']].map(([title, br]) => ({ title, cols: group(vis.filter(m => m.br === br), m => m.rd) })).filter(s => s.cols.length);
  }

  // Public-page description written from the tournament's own settings. Used whenever the organiser
  // leaves the Description box empty, so it always matches the current format, dates and rules.
  function autoDescription(t, opt = {}) {
    const f = fmtOf(t), teams = t.maxTeams ?? 16, players = t.maxPlayers ?? 50, tz = okTz(t.tz || DEF_TZ);
    const finalName = f === 'double' ? 'grand final' : 'final';
    const lines = [`${t.name} is a ${FORMATS[f].toLowerCase()} Valorant tournament for up to ${teams} teams (${players} players max).`];
    if (f === 'double') lines.push('Every team gets a second chance: lose once and you drop to the lower bracket; lose twice and you\'re out.');
    if (f === 'rr') lines.push('Every team plays every other team; the standings decide the winner.');
    if (f === 'groups') lines.push(`Group stage first: teams are split into ${groupCount(t)} groups and play each other once. The top two of every group advance to a single-elimination playoff bracket.`);
    if (f === 'swiss') lines.push(`Swiss system: ${swissTotal(t)} rounds, and each round you play a team with a similar record. Nobody is eliminated and you never face the same team twice. The best record after the last round wins.`);
    lines.push(f === 'rr' || f === 'swiss' ? `All matches are best of ${t.bo}.` : `Matches are best of ${t.bo}, and the ${finalName} is best of ${t.finalsBo}.`);
    const start = t.startDate ? when(t.startDate, tz) : '';
    if (start) lines.push(`Starts ${start}.`);
    lines.push('', 'How it works');
    if (t.signupsOpen) lines.push(t.requireDiscord ? '• Sign up on this page — verify with Discord first; it adds you to the server.' : '• Sign up on this page with your Riot ID, rank and role.');
    else lines.push('• Signups are not open yet — check back soon.');
    lines.push('• Playing with friends? Use the same party name and you\'ll be put on the same team.');
    if (t.requireDiscord || opt.discord) lines.push('• Once teams are set you get your team role and private team channels in Discord.');
    lines.push('• Before each match, captains do the map veto and get the party code.');
    lines.push('• Both captains report the score after the match.');
    return lines.join('\n');
  }
  // Tournament awards from the stats organisers entered (only players with at least one recorded map)
  function awards(t) {
    const ps = playerStats(t).filter(o => o.matches > 0); if (!ps.length) return [];
    const best = (list, f) => list.reduce((b, o) => (b === null || f(o) > f(b) ? o : b), null);
    const out = [], add = (icon, title, o, val, sub) => { if (o) out.push({ icon, title, player: o.p.riotId, team: o.team, value: val, sub: sub || '' }); };
    const k = best(ps, o => o.k); add('🎯', 'Top fragger', k, k && k.k, 'kills');
    const acs = best(ps.filter(o => o.acs != null), o => o.acs); add('⚡', 'Highest average ACS', acs, acs && Math.round(acs.acs), 'ACS');
    const kd = best(ps.filter(o => o.matches >= 2 || ps.length < 4), o => o.kd); add('☠', 'Best K/D', kd, kd && f1(kd.kd), 'K/D');
    const as = best(ps, o => o.a); add('🤝', 'Most assists', as, as && as.a, 'assists');
    const win = best(ps.filter(o => o.w + o.l > 0), o => o.w * 100 + o.k / 100); add('🏆', 'Most wins', win, win && win.w, 'wins');
    const ag = best(ps, o => Object.keys(o.agents).length); if (ag && Object.keys(ag.agents).length > 1) add('🎭', 'Most versatile', ag, Object.keys(ag.agents).length, 'agents played');
    return out;
  }
  // agent portraits ship with the site (public/agents/<name>.png)
  const agentSlug = n => String(n || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const AGENT_OK = new Set(AGENTS.map(agentSlug));
  const agentImg = n => (AGENT_OK.has(agentSlug(n)) ? `/agents/${agentSlug(n)}.png` : '');
  const agentIcon = (n, s = 32, extra = '') => { const u = agentImg(n); return u ? `<img class="agi" src="${u}" alt="${E(n)}" title="${E(n)}" width="${s}" height="${s}" style="width:${s}px;height:${s}px;border-radius:6px;object-fit:cover;vertical-align:middle;background:#0a141d;${extra}">` : ''; };
  const GUNS = { Sidearm: ['Classic', 'Shorty', 'Frenzy', 'Ghost', 'Sheriff'], SMG: ['Stinger', 'Spectre'], Shotgun: ['Bucky', 'Judge'], Rifle: ['Bulldog', 'Guardian', 'Phantom', 'Vandal'], Sniper: ['Marshal', 'Outlaw', 'Operator'], 'Machine gun': ['Ares', 'Odin'], Melee: ['Knife'] };
  const GUN_LIST = Object.values(GUNS).flat(), ARMOR = ['Light shield', 'Heavy shield'];
  // what a team needs to take the map (first to 13, win by 2 from 12-12) and the series
  function winCond(ra, rb, sa, sb, bo) {
    const A = +ra || 0, B = +rb || 0, started = ra !== '' && ra != null && rb !== '' && rb != null, need = Math.ceil((bo || 1) / 2);
    const ot = A >= 12 && B >= 12, n = (x, y) => (ot ? Math.max(1, 2 - (x - y)) : Math.max(1, 13 - x));
    const per = (x, y) => ({ rounds: n(x, y), point: !ot && x === 12 && y < 12 || ot && x - y === 1 });
    return { started, ot, a: per(A, B), b: per(B, A), mapsA: need - (+sa || 0), mapsB: need - (+sb || 0), need };
  }
  // QR codes (needs /vendor/qrcode.js on the page; returns '' / null when it is not loaded, e.g. in Node)
  const qrMatrix = text => { if (typeof g.qrcode !== 'function') return null; const q = g.qrcode(0, 'M'); q.addData(String(text)); q.make(); return q; };
  const qrSvg = (text, px = 240, dark = '#0a1118') => { const q = qrMatrix(text); if (!q) return ''; const n = q.getModuleCount(), m = 2; let d = ''; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`; return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n + 2 * m} ${n + 2 * m}" width="${px}" height="${px}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="${dark}"/></svg>`; };
  g.VT = { qrSvg, qrMatrix, tables, groupCount, agentImg, agentIcon, mapArt: () => ART, swissTotal, hasTable, GUNS, GUN_LIST, ARMOR, winCond, trackerUrl, trackerLink, awards, autoDescription, generate, recompute, applySeeding, fmtOf, FORMATS, mname, boOf, slot, standings, champion, sections, rcount, teamName, seedOrder, TZ_LIST, DEF_TZ, okTz, parseTz, toInputTz, fmtTz, when, ics, E, RANKS, ROLES, AGENTS, mapGrad, mapBg, loadMapArt, mapSites, rankPill, rolePill, playerStats, mapStats, mapCards, statsTable, profileHtml };
})(window);
