// Minimal OBS WebSocket v5 client (OBS 28+ has it built in: Tools → WebSocket Server Settings).
(function (g) {
  let ws = null; const pend = new Map(), subs = [];
  const state = { connected: false, scenes: [], current: '', recording: false, error: '' };
  const emit = () => subs.forEach(f => { try { f(); } catch {} });
  const sha = async str => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(str)))));
  function close() { if (ws) { ws.onclose = null; try { ws.close(); } catch {} ws = null; } state.connected = false; }
  function req(type, data) {
    return new Promise((res, rej) => {
      if (!ws || ws.readyState !== 1) return rej(new Error('OBS is not connected'));
      const id = Math.random().toString(36).slice(2); pend.set(id, { res, rej });
      ws.send(JSON.stringify({ op: 6, d: { requestType: type, requestId: id, requestData: data || {} } }));
      setTimeout(() => { if (pend.has(id)) { pend.delete(id); rej(new Error('OBS timed out')); } }, 8000);
    });
  }
  async function refresh() {
    const l = await req('GetSceneList'); state.scenes = l.scenes.map(s => s.sceneName).reverse(); state.current = l.currentProgramSceneName;
    try { state.recording = (await req('GetRecordStatus')).outputActive; } catch {} emit();
  }
  function connect({ host, port, password }) {
    close(); state.error = '';
    return new Promise((resolve, reject) => {
      let ok = false;
      try { ws = new WebSocket(`ws://${host || 'localhost'}:${port || 4455}`); } catch (e) { state.error = 'Cannot open connection'; emit(); return reject(new Error(state.error)); }
      ws.onmessage = async ev => {
        const m = JSON.parse(ev.data);
        if (m.op === 0) {
          const id = { op: 1, d: { rpcVersion: 1, eventSubscriptions: 1 << 6 | 1 } };
          if (m.d.authentication) id.d.authentication = await sha((await sha((password || '') + m.d.authentication.salt)) + m.d.authentication.challenge);
          ws.send(JSON.stringify(id));
        } else if (m.op === 2) { ok = true; state.connected = true; refresh().then(resolve).catch(reject); }
        else if (m.op === 5) { if (m.d.eventType === 'CurrentProgramSceneChanged') { state.current = m.d.eventData.sceneName; emit(); } if (m.d.eventType === 'RecordStateChanged') { state.recording = !!m.d.eventData.outputActive; emit(); } }
        else if (m.op === 7) { const p = pend.get(m.d.requestId); if (p) { pend.delete(m.d.requestId); m.d.requestStatus.result ? p.res(m.d.responseData || {}) : p.rej(new Error(m.d.requestStatus.comment || 'OBS error ' + m.d.requestStatus.code)); } }
      };
      ws.onerror = () => { state.error = 'Cannot reach OBS. Open OBS, enable Tools → WebSocket Server Settings, and use Chrome/Edge/Firefox.'; emit(); if (!ok) reject(new Error(state.error)); };
      ws.onclose = ev => { state.connected = false; if (!ok && ev.code === 4009) state.error = 'Wrong OBS WebSocket password.'; emit(); if (!ok) reject(new Error(state.error || 'Connection closed')); };
    });
  }
  const setScene = name => req('SetCurrentProgramScene', { sceneName: name });
  const startRecord = async () => { if (!state.recording) await req('StartRecord'); };
  const stopRecord = async () => { if (state.recording) await req('StopRecord'); };
  async function addInput(scene, name, kind, settings) {
    try { await req('CreateInput', { sceneName: scene, inputName: name, inputKind: kind, inputSettings: settings, sceneItemEnabled: true }); return 'created'; }
    catch (e) { if (/already exists/i.test(e.message)) { await req('SetInputSettings', { inputName: name, inputSettings: settings, overlay: true }); return 'updated'; } throw e; }
  }
  g.OBS = { state, connect, close, req, refresh, setScene, startRecord, stopRecord, addInput, onChange: f => subs.push(f) };
})(window);
