// Organizer data lives on the server; a copy is mirrored in this browser so nothing is lost if the host restarts (e.g. free hosting).
(function () {
  const KEYNAME = 'valo-admin-key', COPY = 'valo-organizer-copy';
  const ls = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} }, del: k => { try { localStorage.removeItem(k); } catch {} } };
  const getKey = () => ls.get(KEYNAME) || '';
  const hdr = () => { const k = getKey(); return k ? { Authorization: 'Bearer ' + k } : {}; };
  function xhr(method, url) { const x = new XMLHttpRequest(); x.open(method, url, false); Object.entries(hdr()).forEach(([k, v]) => x.setRequestHeader(k, v)); x.send(); return x; }
  function login(bad) {
    document.title = 'Organizer login';
    document.body.innerHTML = `<form id="lf" style="max-width:360px;margin:15vh auto;padding:24px;background:#1b2733;border:1px solid #33475a;border-radius:8px;color:#ece8e1;font:15px sans-serif">
      <div style="font-weight:900;letter-spacing:2px;margin-bottom:14px">V<span style="color:#ff4655">//</span>ORGANIZER</div>
      <label>Admin key</label><input id="lk" type="password" autofocus style="width:100%;margin:6px 0 12px;padding:9px;background:#0f1923;border:1px solid #33475a;color:#fff;border-radius:4px">
      ${bad ? '<p style="color:#ff4655;margin:0 0 10px">Wrong key.</p>' : ''}<button style="width:100%;padding:10px;background:#ff4655;color:#fff;border:0;border-radius:4px;font-weight:700;cursor:pointer">Log in</button></form>`;
    document.getElementById('lf').onsubmit = e => { e.preventDefault(); ls.set(KEYNAME, document.getElementById('lk').value.trim()); location.reload(); };
    window.__locked = true; throw new Error('login required');
  }
  function loadData() {
    const x = xhr('GET', '/api/admin/store');
    if (x.status === 401) { const had = !!getKey(); ls.del(KEYNAME); login(had); }
    if (x.status !== 200) throw new Error('server error ' + x.status);
    const d = JSON.parse(x.responseText).data;
    if (d) return JSON.stringify(d);
    return ls.get(COPY); // server is empty (fresh/restarted host): restore from this browser's copy
  }
  window.desk = {
    web: true, key: getKey,
    loadData,
    saveData: s => { ls.set(COPY, s); fetch('/api/admin/store', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...hdr() }, body: s, keepalive: s.length < 60000 }).catch(() => {}); },
    info: () => fetch('/api/admin/info', { headers: hdr() }).then(r => r.json())
  };
})();
