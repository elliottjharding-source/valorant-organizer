// Harbour Desk: shared state, sync and OBS link. No server needed.
// The control panel (as an OBS Custom Browser Dock) and the overlays (OBS Browser Sources) share
// OBS's browser storage, so changes reach every overlay through localStorage + BroadcastChannel.
(function () {
  const KEY = 'harbour-desk-state';
  const DEFAULT = {
    brand: { name: 'YourName', tagline: 'Harbour one-trick', socials: 'twitch.tv/yourname · @yourname', accent: '#ff6b4a', water: '#1fb5a8' },
    session: { rank: 'Diamond 2', rr: 40, startRr: 40, wins: 0, losses: 0, draws: 0, startedAt: null, showRank: true, map: '' },
    scene: { title: 'Starting soon', sub: 'Grab a drink — Harbour is loading the tide', countdownTo: null },
    lower: { show: false, title: 'Harbour one-trick', sub: 'Wall tips every game' },
    ticker: { items: ['Harbour one-trick to Radiant', 'Type !walls for my setups', 'New video every week'], speed: 60 },
    goal: { label: 'Follower goal', current: 120, target: 200 },
    alert: { id: 0, text: '', kind: '' },
    clips: [],
    obs: { url: 'ws://127.0.0.1:4455', password: '', replayScene: 'Replay', mediaSource: 'Replay Media', autoPlay: true },
    replay: { id: 0, playing: false, kind: 'Instant replay' },
    layout: { screen: 'game', score: true, cam: true, goal: false, ticker: false, lower: true, camX: 1452, camY: 300, camW: 452, camH: 290, scoreY: 400 },
    live: { obs: { ok: false, msg: 'Not connected' }, scenes: [], scene: '' },
  };
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  function merge(a, b) { for (const k of Object.keys(b || {})) { if (isObj(b[k]) && isObj(a[k])) merge(a[k], b[k]); else a[k] = b[k]; } return a; }
  const clone = o => JSON.parse(JSON.stringify(o));

  let raw = null, state = clone(DEFAULT);
  function read() { try { const r = localStorage.getItem(KEY); if (r && r !== raw) { raw = r; state = merge(clone(DEFAULT), JSON.parse(r)); return true; } } catch {} return false; }
  read();

  const subs = [];
  const emit = () => subs.forEach(f => { try { f(state); } catch (e) { console.error(e); } });
  let bc = null; try { bc = new BroadcastChannel('harbour-desk'); bc.onmessage = () => { if (read()) emit(); }; } catch {}
  addEventListener('storage', e => { if (e.key === KEY && read()) emit(); });
  setInterval(() => { if (read()) emit(); }, 700); // fallback if the other two don't cross processes

  function set(patch) {
    merge(state, patch);
    raw = JSON.stringify(state);
    try { localStorage.setItem(KEY, raw); } catch {}
    try { bc && bc.postMessage(1); } catch {}
    emit();
  }

  // ---- OBS (obs-websocket v5, built into OBS 28+) ----
  async function b64sha(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return btoa(String.fromCharCode(...new Uint8Array(d))); }
  const obs = { ws: null, ready: false, n: 0, pending: new Map(), retry: null };
  const status = (ok, msg) => set({ live: { obs: { ok, msg } } });
  obs.connect = function () {
    const { url, password } = state.obs; clearTimeout(obs.retry);
    try { obs.ws && (obs.ws.onclose = null, obs.ws.close()); } catch {}
    let ws; try { ws = obs.ws = new WebSocket(url); } catch { return status(false, 'Bad WebSocket URL'); }
    obs.ready = false;
    ws.onmessage = async m => {
      const { op, d } = JSON.parse(m.data);
      if (op === 0) {
        const id = { rpcVersion: 1, eventSubscriptions: 4 | 64 | 256 };
        if (d.authentication) id.authentication = await b64sha(await b64sha((password || '') + d.authentication.salt) + d.authentication.challenge);
        ws.send(JSON.stringify({ op: 1, d: id }));
      } else if (op === 2) { obs.ready = true; status(true, 'OBS connected'); refreshScenes(); }
      else if (op === 5) onEvent(d.eventType, d.eventData || {});
      else if (op === 7) { const p = obs.pending.get(d.requestId); if (!p) return; obs.pending.delete(d.requestId); d.requestStatus.result ? p.ok(d.responseData || {}) : p.bad(new Error(d.requestStatus.comment || 'OBS error ' + d.requestStatus.code)); }
    };
    ws.onclose = e => {
      obs.ready = false;
      status(false, e.code === 4009 ? 'Wrong OBS password' : 'OBS not connected');
      if (e.code !== 4009 && obs.ws === ws) obs.retry = setTimeout(obs.connect, 5000);
    };
  };
  obs.call = (requestType, requestData) => {
    if (!obs.ready) return Promise.reject(new Error('OBS not connected — check Scenes → OBS connection'));
    const requestId = 'r' + (++obs.n);
    return new Promise((ok, bad) => {
      obs.pending.set(requestId, { ok, bad });
      obs.ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
      setTimeout(() => obs.pending.has(requestId) && (obs.pending.delete(requestId), bad(new Error('OBS timeout'))), 8000);
    });
  };
  async function refreshScenes() {
    try { const r = await obs.call('GetSceneList'); set({ live: { scenes: r.scenes.map(x => x.sceneName).reverse(), scene: r.currentProgramSceneName || '' } }); } catch {}
  }

  let lastReplay = null, prevScene = null, backTimer = null, pendingKind = null;
  async function saveReplay(kind) {
    pendingKind = kind || 'Instant replay';
    try { await obs.call('SaveReplayBuffer'); return 'Saving replay…'; }
    catch (e) {
      if (/not active|inactive|501/i.test(e.message)) { await obs.call('StartReplayBuffer').catch(() => {}); throw new Error('Replay buffer was off — started it. Try again in a few seconds.'); }
      throw e;
    }
  }
  async function playReplay(file) {
    const o = state.obs, cur = await obs.call('GetCurrentProgramScene'), name = cur.sceneName || cur.currentProgramSceneName;
    if (name !== o.replayScene) prevScene = name;
    await obs.call('SetInputSettings', { inputName: o.mediaSource, inputSettings: { is_local_file: true, local_file: file, restart_on_activate: true, close_when_inactive: true, looping: false } });
    await obs.call('SetCurrentProgramScene', { sceneName: o.replayScene });
    await obs.call('TriggerMediaInputAction', { inputName: o.mediaSource, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART' }).catch(() => {});
    set({ replay: { id: Date.now(), playing: true, kind: pendingKind || 'Instant replay' } });
    clearTimeout(backTimer); backTimer = setTimeout(back, 60000);
  }
  async function back() {
    clearTimeout(backTimer); pendingKind = null;
    set({ replay: { playing: false } });
    if (prevScene) await obs.call('SetCurrentProgramScene', { sceneName: prevScene }).catch(() => {});
  }
  function onEvent(type, d) {
    if (type === 'ReplayBufferSaved') {
      lastReplay = d.savedReplayPath;
      const t = state.session.startedAt ? Date.now() - state.session.startedAt : 0;
      set({ clips: [{ id: Date.now(), t, at: Date.now(), map: state.session.map || '', note: pendingKind && pendingKind !== 'Instant replay' ? pendingKind : '', tag: 'Highlight', stars: 3, used: false, file: lastReplay }, ...state.clips] });
      if (state.obs.autoPlay) playReplay(lastReplay).catch(e => console.log('Replay failed:', e.message));
    }
    if (type === 'MediaInputPlaybackEnded' && d.inputName === state.obs.mediaSource && state.replay.playing) back();
    if (type === 'CurrentProgramSceneChanged') set({ live: { scene: d.sceneName } });
    if (/^Scene(ListChanged|NameChanged|Created|Removed)$/.test(type)) refreshScenes();
  }

  window.HD = {
    get: () => state, set, on: f => { subs.push(f); f(state); },
    reset: keep => { const k = {}; (keep || []).forEach(x => k[x] = state[x]); state = merge(clone(DEFAULT), k); set({}); },
    obs: {
      connect: obs.connect,
      replay: saveReplay,
      again: () => lastReplay ? playReplay(lastReplay).then(() => 'Replaying') : Promise.reject(new Error('No replay saved yet')),
      back: () => back().then(() => 'Back to game'),
      scene: name => obs.call('SetCurrentProgramScene', { sceneName: name }).then(() => ''),
    },
  };
})();
