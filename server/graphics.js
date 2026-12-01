'use strict';
// Public read-only JSON API for broadcast graphics (OBS browser sources, vMix, CasparCG, Streamer.bot, your own overlays).
// Everything here is already public on the site; asset URLs are absolute so any tool can load them.
const sideOf = (t, m, VT) => {
  const c = m.cur; if (!m.veto || !c || !c.map) return null;
  const s = m.veto.steps.find(x => x.map === c.map); if (!s || !s.side || !s.sideTeam) return null;
  const r = (+c.ra || 0) + (+c.rb || 0) + 1, startAtk = s.side === 'Attack' ? s.sideTeam : (s.sideTeam === 'a' ? 'b' : 'a');
  const sw = r <= 12 ? false : r <= 24 ? true : ((r - 25) % 2 === 1), atk = sw ? (startAtk === 'a' ? 'b' : 'a') : startAtk;
  return { a: atk === 'a' ? 'ATK' : 'DEF', b: atk === 'b' ? 'ATK' : 'DEF' };
};

function createGraphics({ getDb, VT, getMapArt }) {
  const status = m => (m.winner ? (m.bye ? 'bye' : 'finished') : m.live ? 'live' : (m.a && m.b ? 'upcoming' : 'waiting'));
  const pick = (db, id) => (db.tournaments || []).find(x => x.id === id) || (db.tournaments || [])[0] || null;

  function build(base) {
    const abs = u => (!u ? '' : /^https?:/.test(u) ? u : base + u);
    return {
      team(t, id) { const x = (t.teams || []).find(q => q.id === id); if (!x) return null; const ps = (t.players || []).filter(p => p.teamId === id), avg = ps.length ? VT.RANKS[Math.round(ps.reduce((a, p) => a + Math.max(0, VT.RANKS.indexOf(p.rank)), 0) / ps.length)] : null; return { id: x.id, name: x.name, color: x.color || '', logo: abs(x.logo), players: ps.length, averageRank: avg }; },
      player(t, p, m, art) {
        const st = m && m.stats && m.stats[p.id], lo = m && m.cur && m.cur.loadout && m.cur.loadout[p.id];
        return { id: p.id, riotId: p.riotId, name: String(p.riotId || '').split('#')[0], rank: p.rank, role: p.role, agent: p.agent || '', agentImage: p.agent && VT.agentImg(p.agent) ? abs(VT.agentImg(p.agent)) : null,
          card: p.card ? { id: p.card, small: abs(`/api/card/${p.card}/small.png`), large: abs(`/api/card/${p.card}/large.png`), wide: abs(`/api/card/${p.card}/wide.png`) } : null,
          loadout: lo ? { gun: lo.gun || '', armor: lo.armor || '' } : null, matchStats: st ? { agent: st.agent || '', agentImage: st.agent && VT.agentImg(st.agent) ? abs(VT.agentImg(st.agent)) : null, kills: st.k, deaths: st.d, assists: st.a, acs: st.acs } : null };
      },
      mapImg(name, art) { const a = art[name]; return a ? { splash: abs(a.splash), wide: abs(a.wide), tall: abs(a.tall) } : null; },
    };
  }

  function matchPayload(t, m, B, art) {
    const sd = sideOf(t, m, VT), c = m.cur || {}, bo = VT.boOf(t, m), tz = VT.okTz(t.tz || VT.DEF_TZ), start = m.time ? VT.parseTz(m.time, tz) : null;
    const side = k => ({ ...B.team(t, m[k]), seriesScore: m.sa === '' || m.sa == null ? 0 : (k === 'a' ? +m.sa : +m.sb) || 0, roundScore: c.ra === '' || c.ra == null ? null : +(k === 'a' ? c.ra : c.rb), side: sd ? sd[k] : null, mapsNeeded: Math.max(0, Math.ceil(bo / 2) - ((k === 'a' ? +m.sa : +m.sb) || 0)),
      roster: (t.players || []).filter(p => p.teamId === m[k]).map(p => B.player(t, p, m, art)) });
    const w = VT.winCond(c.ra, c.rb, m.sa, m.sb, bo);
    return { id: m.id, tournamentId: t.id, round: VT.mname(t, m), bestOf: bo, status: status(m), startsAt: start && !isNaN(start) ? new Date(start).toISOString() : null, timezone: tz, partyCode: t.publicCodes ? m.code || '' : undefined, vod: m.vod || '',
      teamA: m.a ? side('a') : null, teamB: m.b ? side('b') : null, winner: m.winner ? (m.winner === m.a ? 'a' : 'b') : null,
      currentMap: c.map ? { name: c.map, image: B.mapImg(c.map, art) } : null,
      winCondition: m.live || (c.ra !== '' && c.ra != null) ? { started: w.started, overtime: w.ot, teamA: { roundsToWin: w.a.rounds, mapPoint: w.a.point, mapsNeeded: Math.max(0, w.mapsA) }, teamB: { roundsToWin: w.b.rounds, mapPoint: w.b.point, mapsNeeded: Math.max(0, w.mapsB) } } : null,
      veto: m.veto ? m.veto.steps.map(s => ({ action: s.act, team: s.team, map: s.map || null, image: s.map ? B.mapImg(s.map, art) : null, sideChosenBy: s.sideTeam || null, side: s.side || null })) : null };
  }

  async function handle(req, res, p, h, base) {
    if (!p.startsWith('/api/graphics') || req.method !== 'GET') return false;
    const q = new URL(req.url, 'http://x').searchParams, db = getDb(), t = pick(db, q.get('t')), art = await getMapArt(), B = build(base), send = (c, o) => { res.setHeader('Cache-Control', 'no-store'); return h.json(c, o), true; };
    const sub = p.replace(/^\/api\/graphics\/?/, '');
    if (sub === '') return send(200, { name: 'Valorant OCE Tournament Maker graphics API', note: 'Read-only, public, CORS-enabled JSON. Pass ?t=<tournamentId> (defaults to the first tournament). Live updates: subscribe to /api/events (Server-Sent Events, event "update") and re-fetch.',
      tournaments: (db.tournaments || []).map(x => ({ id: x.id, name: x.name, archived: !!x.archived })),
      endpoints: { tournament: '/api/graphics/tournament', live: '/api/graphics/live', match: '/api/graphics/match/{matchId}', standings: '/api/graphics/standings', bracket: '/api/graphics/bracket', schedule: '/api/graphics/schedule', player: '/api/graphics/player/{playerId}', maps: '/api/graphics/maps' }, docs: base + '/graphics-api.html' });
    if (!t) return send(404, { error: 'No tournament yet.' });
    if (sub === 'tournament') { const ch = VT.champion(t), ms = (t.matches || []).filter(m => !m.bye); return send(200, { id: t.id, name: t.name, format: VT.fmtOf(t), formatName: VT.FORMATS[VT.fmtOf(t)], bestOf: t.bo, finalsBestOf: t.finalsBo, timezone: VT.okTz(t.tz || VT.DEF_TZ), startDate: t.startDate || null, stream: t.stream || '', signupsOpen: !!t.signupsOpen, prizes: t.prizes || '', archived: !!t.archived,
      counts: { teams: (t.teams || []).length, players: (t.players || []).length, matches: ms.length, finished: ms.filter(m => m.winner).length, live: ms.filter(m => m.live).length }, champion: ch ? B.team(t, ch) : null, teams: (t.teams || []).map(x => B.team(t, x.id)), logo: base + '/icon.png' }); }
    if (sub === 'live') { const ms = (t.matches || []).filter(m => m.a && m.b && !m.bye), m = ms.find(x => x.live) || ms.filter(x => !x.winner).sort((x, y) => (x.time || '9').localeCompare(y.time || '9') || x.r - y.r)[0] || [...ms].reverse().find(x => x.winner); return m ? send(200, matchPayload(t, m, B, art)) : send(404, { error: 'No match yet.' }); }
    let mm;
    if ((mm = sub.match(/^match\/([A-Za-z0-9_-]{1,20})$/))) { const m = (t.matches || []).find(x => x.id === mm[1]) || (db.tournaments || []).flatMap(x => x.matches || []).find(x => x.id === mm[1]); if (!m) return send(404, { error: 'No such match.' }); const tt = (db.tournaments || []).find(x => (x.matches || []).includes(m)) || t; return send(200, matchPayload(tt, m, B, art)); }
    if (sub === 'standings') { const tabs = VT.tables(t), fmt = r => ({ ...r }), st = tabs.length === 1 ? tabs[0].rows : tabs.flatMap(tb => tb.rows); const groups = tabs.length > 1 ? tabs.map(tb => ({ title: tb.title, rows: tb.rows.map(r => ({ team: B.team(t, r.team), played: r.p, wins: r.w, losses: r.l, difference: r.pf - r.pa })) })) : undefined; return send(200, { tournamentId: t.id, format: VT.fmtOf(t), groups, champion: VT.champion(t) ? B.team(t, VT.champion(t)) : null, rows: st.map((r, i) => ({ position: i + 1, team: B.team(t, r.team), played: r.p, wins: r.w, losses: r.l, mapsOrRoundsFor: r.pf, mapsOrRoundsAgainst: r.pa, difference: r.pf - r.pa, buchholz: r.bh == null ? undefined : r.bh })) }); }
    if (sub === 'bracket') return send(200, { tournamentId: t.id, format: VT.fmtOf(t), champion: VT.champion(t) ? B.team(t, VT.champion(t)) : null, sections: VT.sections(t).map(s => ({ title: s.title, columns: s.cols.map(c => ({ title: c.title, matches: c.matches.map(m => ({ id: m.id, status: status(m), teamA: m.a ? B.team(t, m.a) : null, teamB: m.b ? B.team(t, m.b) : null, scoreA: m.winner || m.live ? +m.sa || 0 : null, scoreB: m.winner || m.live ? +m.sb || 0 : null, winner: m.winner ? (m.winner === m.a ? 'a' : 'b') : null, bye: !!m.bye })) })) })) });
    if (sub === 'schedule') { const tz = VT.okTz(t.tz || VT.DEF_TZ); return send(200, { tournamentId: t.id, timezone: tz, matches: (t.matches || []).filter(m => m.a && m.b && !m.bye && !m.winner).map(m => ({ id: m.id, round: VT.mname(t, m), bestOf: VT.boOf(t, m), status: status(m), startsAt: m.time && !isNaN(VT.parseTz(m.time, tz)) ? new Date(VT.parseTz(m.time, tz)).toISOString() : null, teamA: B.team(t, m.a), teamB: B.team(t, m.b) })).sort((x, y) => (x.startsAt || '9').localeCompare(y.startsAt || '9')) }); }
    if ((mm = sub.match(/^player\/([A-Za-z0-9_-]{1,20})$/))) { const o = VT.playerStats(t).find(x => x.p.id === mm[1]); if (!o) return send(404, { error: 'No such player.' });
      const top = Object.entries(o.agents).sort((a, b) => b[1] - a[1])[0]; return send(200, { ...B.player(t, o.p, null, art), team: o.team ? B.team(t, o.p.teamId) : null, stats: { maps: o.matches, wins: o.w, losses: o.l, kills: o.k, deaths: o.d, assists: o.a, kd: o.d ? +(o.k / o.d).toFixed(2) : o.k, averageAcs: o.acsN ? Math.round(o.acsSum / o.acsN) : null, topAgent: top ? top[0] : null, topAgentImage: top && VT.agentImg(top[0]) ? abs(VT.agentImg(top[0])) : null, agents: o.agents } }); }
    if (sub === 'maps') { const ms = VT.mapStats ? VT.mapStats(t) : {}; return send(200, { tournamentId: t.id, pool: (t.pool || []).map(n => ({ name: n, image: B.mapImg(n, art) })), stats: Object.values(ms).map(o => ({ name: o.name, image: B.mapImg(o.name, art), played: o.played, picks: (o.picks || 0) + (o.deciders || 0), bans: o.bans || 0 })) }); }
    return send(404, { error: 'Unknown graphics endpoint. See /api/graphics for the list.' });
  }
  return { handle };
}
module.exports = { createGraphics };
