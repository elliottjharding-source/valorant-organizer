// Browser storage adapter: the organizer state lives on the server (works from any browser on the host machine).
(function () {
  const KEYNAME = 'valo-admin-key';
  const getKey = () => { try { return localStorage.getItem(KEYNAME) || ''; } catch { return ''; } };
  const hdr = () => { const k = getKey(); return k ? { Authorization: 'Bearer ' + k } : {}; };
  function xhr(method, url, body) {
    const x = new XMLHttpRequest(); x.open(method, url, false);
    Object.entries(hdr()).forEach(([k, v]) => x.setRequestHeader(k, v));
    x.send(body); return x;
  }
  function loadData() {
    let x = xhr('GET', '/api/admin/store');
    if (x.status === 401) {
      const k = prompt('Admin key (printed in the server console / DATA_DIR/key.txt):');
      if (k) { try { localStorage.setItem(KEYNAME, k.trim()); } catch {} x = xhr('GET', '/api/admin/store'); }
    }
    if (x.status !== 200) { document.title = 'Locked'; document.body.innerHTML = '<p style="padding:40px;font:16px sans-serif;color:#fff">Wrong or missing admin key. Reload to try again.</p>'; throw new Error('locked'); }
    const d = JSON.parse(x.responseText).data; return d ? JSON.stringify(d) : null;
  }
  window.desk = {
    web: true, key: getKey,
    loadData,
    saveData: s => fetch('/api/admin/store', { method: 'PUT', headers: { 'Content-Type': 'application/json', ...hdr() }, body: s, keepalive: s.length < 60000 }).catch(() => {}),
    info: () => fetch('/api/admin/info', { headers: hdr() }).then(r => r.json())
  };
})();
