// Harbour Desk — Valorant HUD reader. Works on 640x360 RGBA frames (ImageData.data) from a 16:9 capture.
// Kill: the kill banner ring at bottom centre (bright ring, darker either side). A new kill = ring appears,
//       or the ring blinks off and on again (the banner re-animates for each kill).
// Util: the teal "ready" bar under each ability slot (Q, C, E, X). Used = ready -> not ready.
(function (root) {
  const W = 640, H = 360, CX = 320, CY = 288;
  const N = 64, COS = [], SIN = [];
  for (let i = 0; i < N; i++) { COS.push(Math.cos(2 * Math.PI * i / N)); SIN.push(Math.sin(2 * Math.PI * i / N)); }
  const lum = (d, x, y) => { const i = ((y | 0) * W + (x | 0)) * 4; return (d[i] + d[i + 1] + d[i + 2]) / 3; };

  function ringScore(d) {
    let best = 0;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let r = 19; r <= 21; r++) {
      let hit = 0;
      for (let i = 0; i < N; i++) {
        const c = COS[i], s = SIN[i], x = CX + dx, y = CY + dy;
        const on = lum(d, Math.round(x + r * c), Math.round(y + r * s));
        if (on <= 170) continue;
        const inn = lum(d, Math.round(x + (r - 4) * c), Math.round(y + (r - 4) * s));
        const out = lum(d, Math.round(x + (r + 5) * c), Math.round(y + (r + 5) * s));
        if (on - inn > 45 && on - out > 45) hit++;
      }
      if (hit / N > best) best = hit / N;
    }
    return best;
  }

  const SLOTS = [['Q', 262], ['C', 300], ['E', 338], ['X', 376]];
  function utilReady(d) {
    const out = {};
    for (const [k, cx] of SLOTS) {
      let t = 0, n = 0;
      for (let y = 346; y <= 350; y++) for (let x = cx - 10; x <= cx + 10; x++) {
        const i = (y * W + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
        if (g > 160 && g - r > 60 && b > 110) t++; n++;
      }
      out[k] = t / n;
    }
    return out;
  }

  const NAMES = { 2: 'Double kill', 3: 'Triple kill', 4: 'Quadra kill', 5: 'ACE' };
  const UTIL = { Q: 'Cove', C: 'Cascade', E: 'High Tide', X: 'Reckoning' };

  // Feed frames in time order: tracker.push(timeSeconds, rgbaData) -> array of events
  class Tracker {
    constructor() { this.reset(); }
    reset() {
      this.on = false; this.onSince = 0; this.offSince = -1; this.pending = null; this.streak = 0; this.lastKill = -1e9;
      this.ready = {}; this.cnt = {}; this.score = 0; this.levels = {}; this.refill = {}; this.lastRound = -1e9; this.hudGone = -1e9;
    }
    push(t, d) {
      const ev = [], s = ringScore(d); this.score = s;
      // --- kills ---
      if (!this.on && s > 0.3) { this.on = true; this.onSince = t; this.pending = t; }
      else if (this.on && s < 0.25) { this.on = false; this.offSince = t; this.pending = null; }
      if (this.on && this.pending !== null && t - this.onSince >= 0.15) {
        if (this.pending - this.lastKill > 45) this.streak = 0; // new round / long gap
        this.streak++; this.lastKill = this.pending;
        ev.push({ type: 'kill', t: this.pending, n: this.streak, name: NAMES[Math.min(this.streak, 5)] || 'Kill' });
        this.pending = null;
      }
      // --- util (debounced 3 frames) ---
      const lv = utilReady(d); this.levels = lv;
      const now = {};
      for (const k in lv) {
        const want = lv[k] > 0.3 ? 1 : lv[k] < 0.1 ? 0 : this.ready[k] ?? 0;
        this.cnt[k] = want === this.ready[k] ? 0 : (this.cnt[k] || 0) + 1;
        if (this.ready[k] === undefined) this.ready[k] = want;
        else if (this.cnt[k] >= 3) { now[k] = [this.ready[k], want]; this.ready[k] = want; this.cnt[k] = 0; }
      }
      const used = Object.keys(now).filter(k => now[k][0] === 1 && now[k][1] === 0);
      const back = Object.keys(now).filter(k => now[k][0] === 0 && now[k][1] === 1);
      if (used.length >= 3) { this.hudGone = t; ev.push({ type: 'hud-gone', t }); } // death / round end / menu: not util
      else for (const k of used) ev.push({ type: 'util', t: t - 0.2, slot: k, name: UTIL[k] });
      // new round = 2+ abilities refill within 8 s (buy phase), not just a HUD flicker or switching who you spectate
      for (const k of back) this.refill[k] = t;
      const recent = Object.keys(this.refill).filter(k => t - this.refill[k] <= 8);
      if (back.length && recent.length >= 2 && t - this.lastRound > 20 && t - this.hudGone > 4) { this.lastRound = t; this.refill = {}; this.streak = 0; ev.push({ type: 'round', t }); }
      else if (back.includes('X')) ev.push({ type: 'ult-ready', t });
      return ev;
    }
  }
  root.HDDetect = { W, H, ringScore, utilReady, Tracker, UTIL };
  if (typeof module !== 'undefined') module.exports = root.HDDetect;
})(typeof window !== 'undefined' ? window : globalThis);
