// Shared helpers for the admin panel and the public site: ranks, roles, agents, map art, player + map stats, shared HTML.
(function (g) {
  const E = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const RANKS = ['Unranked', 'Iron', 'Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Ascendant', 'Immortal', 'Radiant'];
  const ROLES = ['Flex', 'Duelist', 'Initiator', 'Controller', 'Sentinel'];
  const AGENTS = ['Astra', 'Breach', 'Brimstone', 'Chamber', 'Clove', 'Cypher', 'Deadlock', 'Fade', 'Gekko', 'Harbor', 'Iso', 'Jett', 'KAY/O', 'Killjoy', 'Neon', 'Omen', 'Phoenix', 'Raze', 'Reyna', 'Sage', 'Skye', 'Sova', 'Tejo', 'Veto', 'Viper', 'Vyse', 'Waylay', 'Yoru'];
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
  const mapBg = (n, kind = 'splash') => { const a = ART[n], u = a && a[kind]; return u && /^https:\/\/[^\s"'()<>]+$/.test(u) ? `url(${u}) center/cover no-repeat,${mapGrad(n)}` : mapGrad(n); };
  const mapSites = n => (MAPS[n] ? MAPS[n].s : 2);
  const rankPill = r => `<span class="pill rk-${E(String(r || 'Unranked').toLowerCase())}">${E(r || 'Unranked')}</span>`;
  const rolePill = r => `<span class="pill role-${E(String(r || 'Flex').toLowerCase())}">${E(r || 'Flex')}</span>`;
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
    return `<div class="phead"><div class="avatar big">${E((o.p.riotId || '?')[0])}</div><div><h2 style="margin:0">${E(o.p.riotId)}</h2><div>${rankPill(o.p.rank)} ${rolePill(o.p.role)} ${o.team ? `<span class="mut">· ${E(o.team)}</span>` : ''}</div></div></div>
      <div class="ptiles">${tile(o.matches, 'Maps')}${tile(o.w + '–' + o.l, 'Record')}${tile(f1(o.kd), 'K/D')}${tile(f1(o.kda), 'KDA')}${tile(o.acs == null ? '—' : Math.round(o.acs), 'Avg ACS')}${tile(E(o.top[0] || '—'), 'Top agent')}</div>
      <h3>Match log</h3>${o.log.length ? `<div class="tscroll"><table class="stt"><tr><th>Opponent</th><th>Result</th><th>Agent</th><th>K</th><th>D</th><th>A</th><th>ACS</th></tr>${o.log.map(l => `<tr><td>${E(l.opp || '—')}</td><td>${l.won == null ? '—' : `<span class="pill ${l.won ? 'pill-on' : ''}">${l.won ? 'W' : 'L'}</span> ${E(l.score)}`}</td><td>${E(l.s.agent || '—')}</td><td>${l.k}</td><td>${l.d}</td><td>${l.a}</td><td>${l.s.acs === '' || l.s.acs == null ? '—' : E(l.s.acs)}</td></tr>`).join('')}</table></div>` : '<p class="mut">No matches recorded yet.</p>'}`;
  }
  g.VT = { E, RANKS, ROLES, AGENTS, mapGrad, mapBg, loadMapArt, mapSites, rankPill, rolePill, playerStats, mapStats, mapCards, statsTable, profileHtml };
})(window);
