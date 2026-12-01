'use strict';
// Captain map veto: each team gets a private link; the server enforces turn order and side choices.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

const other = s => (s === 'a' ? 'b' : 'a');
const str = (v, n) => String(v ?? '').slice(0, n);

// What the veto is waiting for: { done } | { who, need: 'side', i } | { who, need: 'ban'|'pick', i }
function turn(v) {
  const steps = v.steps;
  for (let i = 0; i < steps.length; i++) { const s = steps[i]; if (s.map && s.act !== 'ban' && !s.side) return { who: s.sideTeam, need: 'side', i }; }
  const i = steps.findIndex(s => !s.map);
  if (i < 0) return { done: true };
  return { who: steps[i].team, need: steps[i].act, i };
}
function autoDecider(v) {
  const i = v.steps.findIndex(s => !s.map);
  if (i < 0 || v.steps[i].act !== 'decider') return;
  const left = v.pool.filter(m => !v.steps.some(s => s.map === m));
  if (left.length !== 1) return;
  const lastBan = [...v.steps].reverse().find(s => s.act === 'ban' && s.map);
  v.steps[i].map = left[0]; v.steps[i].sideTeam = lastBan ? other(lastBan.team) : 'b';
}

function createVeto({ dataDir, getDb, persist, broadcast, onDone, onCode }) {
  const FILE = path.join(dataDir, 'vetos.json');
  let store = {};
  try { store = JSON.parse(fs.readFileSync(FILE, 'utf8')) || {}; } catch {}
  const save = () => { fs.writeFileSync(FILE + '.tmp', JSON.stringify(store)); fs.renameSync(FILE + '.tmp', FILE); };
  // substitute requests from captains (admin approves in the Players tab)
  const SUBS = path.join(dataDir, 'subs.json'); let subs = []; try { subs = JSON.parse(fs.readFileSync(SUBS, 'utf8')) || []; } catch {}
  const saveSubs = () => { fs.writeFileSync(SUBS + '.tmp', JSON.stringify(subs)); fs.renameSync(SUBS + '.tmp', SUBS); };
  const pub = e => ({ steps: e.steps.map(s => ({ act: s.act, team: s.team, map: s.map, sideTeam: s.sideTeam, side: s.side })) });
  // keep the published state in sync with captain vetoes (they win over whatever the admin last pushed)
  function overlay(tournaments) {
    for (const t of tournaments || []) for (const m of t.matches || []) { const e = store[m.id]; if (e) { m.veto = pub(e); m.teamVeto = true;
      if (e.stats) { m.stats = m.stats && typeof m.stats === 'object' ? m.stats : {}; for (const [pid, v] of Object.entries(e.stats)) { const o = m.stats[pid]; if (!o || (o.k === '' || o.k == null) && (o.d === '' || o.d == null) && !o.acs) m.stats[pid] = { ...v }; } } } }
  }
  function publish(mid) { const db = getDb(); overlay(db.tournaments); persist(); broadcast(); }
  // players of the captain's team (from the published tournament)
  function rosterOf(e, side) {
    for (const t of getDb().tournaments || []) { const m = (t.matches || []).find(x => x.id === e.mid); if (m) { const tid = m[side]; return (t.players || []).filter(p => tid && p.teamId === tid).map(p => ({ id: p.id, riotId: p.riotId, role: p.role })); } }
    return [];
  }
  const sideOf = (e, k) => (k && e.tokA && safeEq(k, e.tokA) ? 'a' : k && e.tokB && safeEq(k, e.tokB) ? 'b' : null);
  function safeEq(a, b) { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }

  async function handle(req, res, p, h) {
    // --- public ---
    const mm = p.match(/^\/api\/veto\/([A-Za-z0-9_-]{1,20})$/);
    if (mm && req.method === 'GET') {
      const e = store[mm[1]]; const k = new URL(req.url, 'http://x').searchParams.get('k');
      if (!e) return h.json(404, { error: 'No captain veto for this match.' }), true;
      const sd = sideOf(e, k), rp = e.reports || {};
      const roster = sd ? rosterOf(e, sd) : [];
      return h.json(200, { roster, myStats: Object.fromEntries(roster.filter(r => e.stats && e.stats[r.id]).map(r => [r.id, e.stats[r.id]])), side: sd, pool: e.pool, steps: pub(e).steps, turn: turn(e), code: sd ? e.code || '' : '', hasCode: !!e.code,
        my: sd && rp[sd] ? { sa: rp[sd].sa, sb: rp[sd].sb } : null, reported: { a: !!rp.a, b: !!rp.b }, result: e.result || null, dispute: !!e.dispute }), true;
    }
    if ((p === '/api/veto/code' || p === '/api/veto/report') && req.method === 'POST') {
      if (h.over('veto2', h.ip, 60, 600e3)) return h.json(429, { error: 'Slow down.' }), true;
      const b = JSON.parse(await h.readBody(req, 2e3)), e = store[str(b.mid, 20)];
      if (!e) return h.json(404, { error: 'No captain veto for this match.' }), true;
      const side = sideOf(e, b.k); if (!side) return h.json(403, { error: 'This link is view-only.' }), true;
      if (!turn(e).done) return h.json(400, { error: 'Finish the map veto first.' }), true;
      if (p === '/api/veto/code') {
        const code = str(b.code, 20).trim();
        if (!/^[A-Za-z0-9-]{3,20}$/.test(code)) return h.json(400, { error: 'Enter the party code exactly as shown in Valorant.' }), true;
        e.code = code; e.codeBy = side; e.at = Date.now(); save(); broadcast();
        if (onCode) { try { onCode(e); } catch {} }
        return h.json(200, { ok: true }), true;
      }
      if (e.result) return h.json(400, { error: 'The result is already confirmed. Ask the organiser to change it.' }), true;
      const sa = parseInt(b.sa, 10), sb = parseInt(b.sb, 10);
      if (!(sa >= 0 && sa <= 99 && sb >= 0 && sb <= 99) || sa === sb) return h.json(400, { error: 'Enter two different scores (no ties).' }), true;
      e.reports = e.reports || {}; e.reports[side] = { sa, sb, at: Date.now() };
      const ra = e.reports.a, rb = e.reports.b;
      if (ra && rb) { if (ra.sa === rb.sa && ra.sb === rb.sb) { e.result = { sa, sb, at: Date.now() }; e.dispute = false; } else { e.dispute = true; e.result = null; } }
      e.at = Date.now(); save(); broadcast();
      return h.json(200, { ok: true, matched: !!e.result, dispute: !!e.dispute }), true;
    }
    if (p === '/api/veto/sub' && req.method === 'POST') {
      if (h.over('veto4', h.ip, 20, 3600e3)) return h.json(429, { error: 'Slow down.' }), true;
      const b = JSON.parse(await h.readBody(req, 3e3)), e = store[str(b.mid, 20)];
      if (!e) return h.json(404, { error: 'No captain veto for this match.' }), true;
      const side = sideOf(e, b.k); if (!side) return h.json(403, { error: 'This link is view-only.' }), true;
      const out = rosterOf(e, side).find(r => r.id === str(b.out, 20)), riotId = str(b.riotId, 40).trim();
      if (!out) return h.json(400, { error: 'Pick which player is being replaced.' }), true;
      if (!/^.{1,32}#[A-Za-z0-9]{2,8}$/.test(riotId)) return h.json(400, { error: 'Enter the substitute\'s Riot ID as Name#TAG.' }), true;
      if (subs.filter(x => x.mid === e.mid && x.side === side).length >= 3) return h.json(400, { error: 'Too many pending requests for this match.' }), true;
      let teamId = null; for (const t of getDb().tournaments || []) { const m = (t.matches || []).find(x => x.id === e.mid); if (m) teamId = m[side]; }
      subs.push({ id: crypto.randomBytes(5).toString('hex'), tid: e.tid, mid: e.mid, side, teamId, out: out.id, outName: out.riotId, riotId, discord: str(b.discord, 60).trim(), note: str(b.note, 200).trim(), at: Date.now() }); saveSubs();
      return h.json(200, { ok: true }), true;
    }
    if (p === '/api/veto/stats' && req.method === 'POST') {
      if (h.over('veto3', h.ip, 60, 600e3)) return h.json(429, { error: 'Slow down.' }), true;
      const b = JSON.parse(await h.readBody(req, 8e3)), e = store[str(b.mid, 20)];
      if (!e) return h.json(404, { error: 'No captain veto for this match.' }), true;
      const side = sideOf(e, b.k); if (!side) return h.json(403, { error: 'This link is view-only.' }), true;
      if (!turn(e).done) return h.json(400, { error: 'Finish the map veto first.' }), true;
      const ok = new Set(rosterOf(e, side).map(r => r.id)), rows = Array.isArray(b.rows) ? b.rows.slice(0, 10) : [];
      const n = (v, max) => { if (v === '' || v == null) return ''; const x = Math.round(+v); return x >= 0 && x <= max ? x : ''; };
      e.stats = e.stats || {};
      for (const r of rows) { const id = str(r.pid, 20); if (!ok.has(id)) return h.json(400, { error: 'That player is not on your team.' }), true; e.stats[id] = { agent: str(r.agent, 20).trim(), k: n(r.k, 99), d: n(r.d, 99), a: n(r.a, 99), acs: n(r.acs, 999) }; }
      e.at = Date.now(); save(); publish(e.mid); return h.json(200, { ok: true }), true;
    }
    if (p === '/api/veto' && req.method === 'POST') {
      if (h.over('veto', h.ip, 120, 600e3)) return h.json(429, { error: 'Slow down.' }), true;
      const b = JSON.parse(await h.readBody(req, 4e3)), e = store[str(b.mid, 20)];
      if (!e) return h.json(404, { error: 'No captain veto for this match.' }), true;
      const side = sideOf(e, b.k); if (!side) return h.json(403, { error: 'This link is view-only.' }), true;
      const tn = turn(e);
      if (tn.done) return h.json(400, { error: 'The veto is finished.' }), true;
      if (tn.who !== side) return h.json(400, { error: "It's the other team's turn." }), true;
      if (b.type === 'side') {
        if (tn.need !== 'side') return h.json(400, { error: 'No side choice pending.' }), true;
        if (!['Attack', 'Defend'].includes(b.side)) return h.json(400, { error: 'Pick Attack or Defend.' }), true;
        e.steps[tn.i].side = b.side;
      } else {
        if (tn.need === 'side') return h.json(400, { error: 'Choose your starting side first.' }), true;
        const map = str(b.map, 30);
        if (!e.pool.includes(map) || e.steps.some(s => s.map === map)) return h.json(400, { error: 'That map is not available.' }), true;
        e.steps[tn.i].map = map; autoDecider(e);
      }
      e.at = Date.now(); save(); publish(e.mid);
      if (turn(e).done && onDone) { try { onDone(e); } catch {} }
      return h.json(200, { ok: true, steps: pub(e).steps, turn: turn(e) }), true;
    }
    // --- admin ---
    if (p.startsWith('/api/admin/veto')) {
      if (!h.admin()) return true;
      if (p === '/api/admin/vetos' && req.method === 'GET') return h.json(200, store), true;
      if (p === '/api/admin/veto-subs' && req.method === 'GET') return h.json(200, subs), true;
      { const dm = p.match(/^\/api\/admin\/veto-subs\/([a-f0-9]{10})$/); if (dm && req.method === 'DELETE') { subs = subs.filter(x => x.id !== dm[1]); saveSubs(); return h.json(200, { ok: true }), true; } }
      const b = req.method === 'POST' ? JSON.parse(await h.readBody(req, 2e4)) : {};
      const mid = str(b.mid, 20);
      if (p === '/api/admin/veto/open' && req.method === 'POST') {
        if (!store[mid]) {
          const pool = (Array.isArray(b.pool) ? b.pool : []).slice(0, 20).map(x => str(x, 30)).filter(Boolean);
          const steps = (Array.isArray(b.steps) ? b.steps : []).slice(0, 20).map(s => ({ act: ['ban', 'pick', 'decider'].includes(s.act) ? s.act : 'ban', team: s.team === 'a' || s.team === 'b' ? s.team : null, map: null, sideTeam: s.act === 'pick' ? other(s.team) : null, side: null }));
          if (pool.length < 3 || !steps.length) return h.json(400, { error: 'Need at least 3 maps.' }), true;
          if (new Set(pool).size !== pool.length) return h.json(400, { error: 'The map pool has a map listed twice.' }), true;
          if (steps.length > pool.length) return h.json(400, { error: `This veto needs ${steps.length} maps but the pool only has ${pool.length}.` }), true;
          store[mid] = { mid, tid: str(b.tid, 20), pool, steps, tokA: crypto.randomBytes(12).toString('base64url'), tokB: crypto.randomBytes(12).toString('base64url'), code: '', reports: {}, result: null, dispute: false, at: Date.now() };
          autoDecider(store[mid]); save(); publish(mid);
        }
        return h.json(200, store[mid]), true;
      }
      if (p === '/api/admin/veto/clear-report' && req.method === 'POST') { const e = store[mid]; if (e) { e.reports = {}; e.result = null; e.dispute = false; save(); broadcast(); } return h.json(200, { ok: true }), true; }
      if (p === '/api/admin/veto/reset' && req.method === 'POST') {
        delete store[mid]; save();
        const db = getDb(); for (const t of db.tournaments) for (const m of t.matches) if (m.id === mid) { m.veto = null; delete m.teamVeto; }
        persist(); broadcast(); return h.json(200, { ok: true }), true;
      }
      return h.json(404, { error: 'not found' }), true;
    }
    return false;
  }
  return { handle, overlay, get: mid => store[mid] };
}
module.exports = { createVeto, turn };
