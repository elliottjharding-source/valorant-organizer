// Organizer data lives on the server; a copy is mirrored in this browser so nothing is lost if the host restarts (e.g. free hosting).
// Saving: every change is written to this browser at once and sent to the server shortly after, only when something actually
// changed, one request at a time, retried until it gets through. The corner badge shows whether the latest change is saved.
(function () {
  const KEYNAME = 'valo-admin-key', COPY = 'valo-organizer-copy';
  const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: k => { try { localStorage.removeItem(k); } catch {} } };
  const getKey = () => ls.get(KEYNAME) || '';
  const hdr = () => { const k = getKey(); return k ? { Authorization: 'Bearer ' + k } : {}; };
  function xhr(method, url) { const x = new XMLHttpRequest(); x.open(method, url, false); Object.entries(hdr()).forEach(([k, v]) => x.setRequestHeader(k, v)); x.send(); return x; }
  function login(bad) {
    document.title = 'Organizer login';
    document.body.innerHTML = `<form id="lf" style="max-width:360px;margin:15vh auto;padding:24px;background:#1b2733;border:1px solid #33475a;border-radius:8px;color:#ece8e1;font:15px sans-serif">
      <div style="font-weight:900;letter-spacing:2px;margin-bottom:14px">OCE <span style="color:#ff4655">//</span> ORGANIZER</div>
      <label>Admin key</label><input id="lk" type="password" autofocus style="width:100%;margin:6px 0 12px;padding:9px;background:#0f1923;border:1px solid #33475a;color:#fff;border-radius:4px">
      ${bad ? '<p style="color:#ff4655;margin:0 0 10px">Wrong key.</p>' : ''}<button style="width:100%;padding:10px;background:#ff4655;color:#fff;border:0;border-radius:4px;font-weight:700;cursor:pointer">Log in</button></form>`;
    document.getElementById('lf').onsubmit = e => { e.preventDefault(); ls.set(KEYNAME, document.getElementById('lk').value.trim()); location.reload(); };
    window.__locked = true; throw new Error('login required');
  }

  // ---- save badge (bottom-right corner) ----
  let badge = null;
  function show(text, color, title) {
    if (!document.body) return;
    if (!badge) { badge = document.createElement('div'); badge.id = 'savest'; badge.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:9999;padding:6px 12px;border-radius:6px;background:#1b2733;border:1px solid #33475a;font:600 13px sans-serif;box-shadow:0 2px 8px #0006'; document.body.appendChild(badge); }
    badge.textContent = text; badge.style.color = color; badge.title = title || '';
  }
  const savedBadge = () => show('✓ Saved ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), '#3ddc97', 'All changes are saved on the server.');

  // ---- loading ----
  // serverOk stays false if the server copy couldn't be read; then nothing is sent to the server,
  // so a failed load can never overwrite your real tournaments with an empty list.
  let serverOk = false, lastSaved = null;
  function loadData() {
    let x;
    try { x = xhr('GET', '/api/admin/store'); } catch { x = { status: 0 }; }
    if (x.status === 401) { const had = !!getKey(); ls.del(KEYNAME); login(had); }
    if (x.status !== 200) {
      setTimeout(() => show(`⚠ Couldn't load from the server (${x.status === 429 ? 'too many requests' : 'error ' + x.status}) — showing this browser's copy. Changes stay in this browser until you reload.`, '#f5b942'), 0);
      return ls.get(COPY);
    }
    serverOk = true;
    const d = JSON.parse(x.responseText).data;
    if (d) { lastSaved = JSON.stringify(d); return lastSaved; }
    return ls.get(COPY); // server is empty (fresh/restarted host): restore from this browser's copy (pushed on the first save)
  }

  // ---- saving ----
  let pending = null, timer = null, busy = false, fails = 0;
  const unsaved = () => serverOk && pending !== null && pending !== lastSaved;
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(push, ms); }
  async function push() {
    if (busy || !unsaved()) return;
    busy = true; const body = pending; show('Saving…', '#c9d1d9');
    try {
      const r = await fetch('/api/admin/store', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...hdr() }, body });
      if (r.status === 401) { show('⚠ Not saved — your admin key was rejected. Reload and log in again.', '#ff4655'); return; }
      if (!r.ok) throw new Error(r.status === 429 ? 'server busy' : 'error ' + r.status);
      lastSaved = body; fails = 0;
      if (unsaved()) schedule(300); else savedBadge();
    } catch (e) {
      fails++; const wait = Math.min(60, 5 * 2 ** (fails - 1));
      show(`⚠ Not saved yet (${e.message}) — retrying in ${wait}s`, '#f5b942', 'Your changes are kept in this browser and will be sent when the server answers.');
      schedule(wait * 1000);
    } finally { busy = false; }
  }
  function saveData(s) {
    ls.set(COPY, s);
    if (!serverOk) return;
    if (s === lastSaved && !unsaved()) return;  // nothing changed: no request
    pending = s;
    if (!unsaved()) { if (!busy) savedBadge(); return; } // changed back to exactly what the server already has
    // while a request is running, or a retry is already waiting, the newest change rides along with it
    if (!busy && !fails) { show('Unsaved changes…', '#c9d1d9'); schedule(1000); }
  }
  // closing the tab: send the last change if it's small enough, and warn if it might not have arrived
  addEventListener('pagehide', () => { if (unsaved() && pending.length < 60000) fetch('/api/admin/store', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...hdr() }, body: pending, keepalive: true }).catch(() => {}); });
  addEventListener('beforeunload', e => { if (unsaved()) { e.preventDefault(); e.returnValue = ''; } });

  window.desk = {
    web: true, key: getKey,
    loadData, saveData,
    info: () => fetch('/api/admin/info', { headers: hdr() }).then(r => r.json()),
    storage: () => fetch('/api/admin/storage', { headers: hdr() }).then(r => r.json())
  };
})();
