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
    watch: { source: '', minKills: 1, alerts: true, showReplay: true, bufferSec: 150, fx: true },
    layout: { screen: 'game', score: true, cam: true, goal: false, ticker: false, lower: true, camX: 1452, camY: 300, camW: 452, camH: 290, scoreY: 400 },
    live: { obs: { ok: false, msg: 'Not connected' }, scenes: [], scene: '', inputs: [], watch: { running: false, fps: 0, score: 0, ready: {}, log: [] } },
  };
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  function merge(a, b) { for (const k of Object.keys(b || {})) { if (isObj(b[k]) && isObj(a[k])) merge(a[k], b[k]); else a[k] = b[k]; } return a; }
  const clone = o => JSON.parse(JSON.stringify(o));

  let raw = null, state = clone(DEFAULT);
  let bridged = false;
  function read() { if (bridged) return false; try { const r = localStorage.getItem(KEY); if (r && r !== raw) { raw = r; state = merge(clone(DEFAULT), JSON.parse(r)); return true; } } catch {} return false; }
  read();

  const subs = [];
  const emit = () => subs.forEach(f => { try { f(state); } catch (e) { console.error(e); } });
  let bc = null; try { bc = new BroadcastChannel('harbour-desk'); bc.onmessage = () => { if (read()) emit(); }; } catch {}
  addEventListener('storage', e => { if (e.key === KEY && read()) emit(); });
  setInterval(() => { if (read()) emit(); }, 700); // fallback if the other two don't cross processes

  // ---- room sync through the website (panel in any browser -> overlays in OBS) ----
  const qs = new URLSearchParams(location.search), hk = /[#&]k=([A-Za-z0-9_-]{16,64})/.exec(location.hash);
  const isPanel = /\/harbour\/(index\.html)?$/.test(location.pathname);
  let ROOM = qs.get('k') || (hk && hk[1]) || null;
  try { if (ROOM && isPanel) localStorage.setItem('harbour-key', ROOM); if (!ROOM) ROOM = localStorage.getItem('harbour-key'); } catch {}
  if (!ROOM && isPanel) { const a = new Uint8Array(18); crypto.getRandomValues(a); ROOM = btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, ''); try { localStorage.setItem('harbour-key', ROOM); } catch {} }
  const ME = Math.random().toString(36).slice(2);
  const LOCAL_ONLY = ['obs', 'live'];
  let pushT = null;
  function push() {
    if (!ROOM || !isPanel) return;
    clearTimeout(pushT);
    pushT = setTimeout(() => {
      const out = { _by: ME }; for (const k in state) if (!LOCAL_ONLY.includes(k)) out[k] = state[k];
      fetch('/api/harbour/' + ROOM, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(out) }).catch(() => {});
    }, 120);
  }
  let remoteOk = false;
  function listen() {
    // inside the all-in-one overlay: share the parent page's connection instead of opening another
    try { if (window.parent !== window && window.parent.HD) { bridged = true; remoteOk = true; window.parent.HD.on(st => { state = clone(st); raw = JSON.stringify(state); emit(); }); return; } } catch {}
    if (!ROOM || typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/harbour/' + ROOM + '/events');
    es.addEventListener('state', e => {
      let r; try { r = JSON.parse(e.data); } catch { return; }
      remoteOk = true;
      if (r._by === ME) return;
      delete r._by;
      const keep = {}; LOCAL_ONLY.forEach(k => keep[k] = state[k]);
      state = merge(merge(clone(DEFAULT), r), keep);
      raw = JSON.stringify(state); try { localStorage.setItem(KEY, raw); } catch {}
      emit();
    });
    es.onerror = () => { remoteOk = false; };
  }
  listen();
  if (isPanel) setTimeout(() => { if (!remoteOk) push(); }, 2500); // first visit: give the room our state

  function set(patch) {
    merge(state, patch);
    raw = JSON.stringify(state);
    try { localStorage.setItem(KEY, raw); } catch {}
    try { bc && bc.postMessage(1); } catch {}
    if (!(Object.keys(patch).length === 1 && patch.live)) push();
    emit();
  }

  // ---- OBS (obs-websocket v5, built into OBS 28+) ----
  async function b64sha(s) { const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return btoa(String.fromCharCode(...new Uint8Array(d))); }
  const obs = { ws: null, ready: false, n: 0, pending: new Map(), retry: null };
  const status = (ok, msg) => set({ live: { obs: { ok, msg } } });
  obs.connect = function () {
    const { url, password } = state.obs; clearTimeout(obs.retry);
    try { obs.ws && (obs.ws.onclose = null, obs.ws.close()); } catch {}
    let ws; try { ws = obs.ws = new WebSocket(url); } catch (e) { return status(false, /insecure|security|mixed/i.test(String(e)) ? 'This browser blocks connecting to OBS — use Chrome' : 'Bad WebSocket URL — use ws://127.0.0.1:4455'); }
    obs.ready = false;
    ws.onmessage = async m => {
      const { op, d } = JSON.parse(m.data);
      if (op === 0) {
        const id = { rpcVersion: 1, eventSubscriptions: 4 | 8 | 64 | 256 };
        if (d.authentication) id.authentication = await b64sha(await b64sha((password || '') + d.authentication.salt) + d.authentication.challenge);
        ws.send(JSON.stringify({ op: 1, d: id }));
      } else if (op === 2) { obs.ready = true; status(true, 'OBS connected'); refreshScenes(); fixOverlays().catch(() => {}); }
      else if (op === 5) onEvent(d.eventType, d.eventData || {});
      else if (op === 9) { const p = obs.pending.get(d.requestId); if (!p) return; obs.pending.delete(d.requestId); p.ok(d.results || []); }
      else if (op === 7) { const p = obs.pending.get(d.requestId); if (!p) return; obs.pending.delete(d.requestId); d.requestStatus.result ? p.ok(d.responseData || {}) : p.bad(new Error(d.requestStatus.comment || 'OBS error ' + d.requestStatus.code)); }
    };
    let opened = false; ws.onopen = () => { opened = true; };
    ws.onclose = e => {
      obs.ready = false;
      const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(navigator.userAgent);
      status(false, e.code === 4009 ? 'Wrong OBS password — copy it again from OBS → Tools → WebSocket Server Settings → Show Connect Info'
        : opened ? 'OBS closed the connection' + (e.code ? ' (' + e.code + ')' : '')
        : safari ? 'Safari blocks this — open the panel in Chrome'
        : "Can't reach OBS — is OBS open with Tools → WebSocket Server Settings → Enable WebSocket server ticked (port 4455)? If Chrome asked to access apps on this device, click Allow (or site settings → Local network access → Allow)");
      if (e.code !== 4009 && obs.ws === ws) obs.retry = setTimeout(obs.connect, 5000);
    };
  };
  obs.batch = requests => {
    if (!obs.ready) return Promise.reject(new Error('OBS not connected'));
    const requestId = 'b' + (++obs.n);
    return new Promise((ok, bad) => {
      obs.pending.set(requestId, { ok, bad });
      obs.ws.send(JSON.stringify({ op: 8, d: { requestId, haltOnFailure: false, executionType: 0, requests } }));
      setTimeout(() => obs.pending.has(requestId) && (obs.pending.delete(requestId), bad(new Error('OBS timeout'))), 8000);
    });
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
    try { const r = await obs.call('GetInputList'); set({ live: { inputs: r.inputs.filter(i => !/audio|wasapi|pulse|alsa|jack|text_|color_source/i.test(i.inputKind || '') && i.inputName !== OVL).map(i => i.inputName) } }); } catch {}
    try { const r = await obs.call('GetSceneList'); set({ live: { scenes: r.scenes.map(x => x.sceneName).reverse(), scene: r.currentProgramSceneName || '' } }); } catch {}
  }

  // ---- put the overlay into OBS / fix overlay links that miss the room key ----
  const OVL = 'Harbour Overlay';
  const ovlUrl = () => new URL('overlays/all.html?k=' + ROOM, location.href.split('#')[0].split('?')[0]).href;
  async function fixOverlays() {
    if (!ROOM || !isPanel) return 0;
    const r = await obs.call('GetInputList', { inputKind: 'browser_source' });
    let n = 0;
    for (const i of r.inputs || []) {
      const u = ((await obs.call('GetInputSettings', { inputName: i.inputName })).inputSettings || {}).url || '';
      let x; try { x = new URL(u); } catch { continue; }
      const local = /^(localhost|127\.0\.0\.1)$/.test(x.hostname) && /^\/overlays\//.test(x.pathname); // old local version
      if (!/\/harbour\/overlays\//.test(x.pathname) && !local) continue;
      const nx = new URL((local ? '/harbour' : '') + x.pathname + x.search, location.origin);
      nx.searchParams.set('k', ROOM);
      if (nx.href !== u) {
        await obs.call('SetInputSettings', { inputName: i.inputName, inputSettings: { url: nx.href } });
        obs.call('PressInputPropertiesButton', { inputName: i.inputName, propertyName: 'refreshnocache' }).catch(() => {});
        n++;
      }
    }
    return n;
  }
  async function addOverlay() {
    if (!ROOM) throw new Error('No room key yet — reload the panel');
    const fixed = await fixOverlays();
    const cur = await obs.call('GetCurrentProgramScene'), sceneName = cur.sceneName || cur.currentProgramSceneName;
    const v = await obs.call('GetVideoSettings').catch(() => ({ baseWidth: 1920, baseHeight: 1080 }));
    const have = ((await obs.call('GetInputList', { inputKind: 'browser_source' })).inputs || []).some(i => i.inputName === OVL);
    const url = ovlUrl(); let id;
    if (have) {
      await obs.call('SetInputSettings', { inputName: OVL, inputSettings: { url, width: 1920, height: 1080, shutdown: false } });
      try { id = (await obs.call('GetSceneItemId', { sceneName, sourceName: OVL })).sceneItemId; }
      catch { id = (await obs.call('CreateSceneItem', { sceneName, sourceName: OVL })).sceneItemId; }
      obs.call('PressInputPropertiesButton', { inputName: OVL, propertyName: 'refreshnocache' }).catch(() => {});
    } else {
      id = (await obs.call('CreateInput', { sceneName, inputName: OVL, inputKind: 'browser_source', inputSettings: { url, width: 1920, height: 1080, shutdown: false, restart_when_active: false } })).sceneItemId;
    }
    await obs.call('SetSceneItemTransform', { sceneName, sceneItemId: id, sceneItemTransform: { positionX: 0, positionY: 0, rotation: 0, scaleX: (v.baseWidth || 1920) / 1920, scaleY: (v.baseHeight || 1080) / 1080, boundsType: 'OBS_BOUNDS_NONE', cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0 } }).catch(() => {});
    const items = ((await obs.call('GetSceneItemList', { sceneName }).catch(() => ({}))).sceneItems || []);
    if (items.length) await obs.call('SetSceneItemIndex', { sceneName, sceneItemId: id, sceneItemIndex: items.length - 1 }).catch(() => {});
    await obs.call('SetSceneItemEnabled', { sceneName, sceneItemId: id, sceneItemEnabled: true }).catch(() => {});
    return 'Overlay is on top in "' + sceneName + '"' + (fixed ? ' · fixed ' + fixed + ' old overlay link' + (fixed > 1 ? 's' : '') : '');
  }

  const RB_OFF = "OBS replay buffer isn't enabled — OBS → Settings → Output → Replay Buffer → tick Enable Replay Buffer, then OK";
  const saveKinds = []; // one entry per save in flight, so the saved event knows which save it was
  let lastReplay = null, prevScene = null, backTimer = null, pendingKind = null;
  async function saveReplay(kind) {
    pendingKind = kind || 'Instant replay';
    saveKinds.push(pendingKind);
    try { await obs.call('SaveReplayBuffer'); return 'Saving replay…'; }
    catch (e) {
      saveKinds.pop();
      if (/not active|inactive|501/i.test(e.message)) {
        await obs.call('StartReplayBuffer').catch(() => { throw new Error(RB_OFF); });
        throw new Error('Replay buffer was off — started it. Try again in a few seconds.');
      }
      throw e;
    }
  }
  // make the Replay scene + media source if they don't exist yet
  async function ensureReplayScene(file) {
    const o = state.obs, sceneName = o.replayScene || 'Replay', inputName = o.mediaSource || 'Replay Media';
    const scenes = ((await obs.call('GetSceneList')).scenes || []).map(x => x.sceneName);
    if (!scenes.includes(sceneName)) await obs.call('CreateScene', { sceneName });
    const inputs = ((await obs.call('GetInputList')).inputs || []).map(i => i.inputName);
    let id = null;
    try { id = (await obs.call('GetSceneItemId', { sceneName, sourceName: inputName })).sceneItemId; } catch {}
    if (id == null) {
      if (inputs.includes(inputName)) id = (await obs.call('CreateSceneItem', { sceneName, sourceName: inputName })).sceneItemId;
      else id = (await obs.call('CreateInput', { sceneName, inputName, inputKind: 'ffmpeg_source', inputSettings: { is_local_file: true, local_file: file, restart_on_activate: true, close_when_inactive: true, looping: false } })).sceneItemId;
      const v = await obs.call('GetVideoSettings').catch(() => ({ baseWidth: 1920, baseHeight: 1080 }));
      await obs.call('SetSceneItemTransform', { sceneName, sceneItemId: id, sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: v.baseWidth || 1920, boundsHeight: v.baseHeight || 1080 } }).catch(() => {});
      await obs.call('SetSceneItemIndex', { sceneName, sceneItemId: id, sceneItemIndex: 0 }).catch(() => {});
      // replay banner on top, if the overlay exists
      if (inputs.includes(OVL)) {
        let oid = null; try { oid = (await obs.call('GetSceneItemId', { sceneName, sourceName: OVL })).sceneItemId; } catch {}
        if (oid == null) try {
          oid = (await obs.call('CreateSceneItem', { sceneName, sourceName: OVL })).sceneItemId;
          await obs.call('SetSceneItemTransform', { sceneName, sceneItemId: oid, sceneItemTransform: { positionX: 0, positionY: 0, scaleX: (v.baseWidth || 1920) / 1920, scaleY: (v.baseHeight || 1080) / 1080 } }).catch(() => {});
        } catch {}
      }
      wlog('Made the ' + sceneName + ' scene in OBS');
    }
    await obs.call('SetSceneItemEnabled', { sceneName, sceneItemId: id, sceneItemEnabled: true }).catch(() => {});
  }
  async function playReplay(file) {
    await ensureReplayScene(file);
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
      const now = Date.now() / 1000, win = Math.max(state.watch.bufferSec || 30, 150);
      const kills = W.kills.filter(k => now - k < win).map(k => +(k - now).toFixed(2)); // seconds before the end of the file
      const utils = W.utils.filter(u => now - u.t < win).map(u => ({ b: +(u.t - now).toFixed(2), name: u.name }));
      const sk = saveKinds.length ? saveKinds.shift() : pendingKind;
      const auto = sk && sk.startsWith('auto:');
      const kind = auto ? sk.slice(5) : sk;
      const walls = W.kills.filter(k => now - k < win);
      // an earlier auto-clip whose kills are all inside this replay is redundant
      const rid = auto ? (W.roundId || W.closingRound || '') : '';
      const older = state.clips.map(c => !auto && c.auto && !c.used && c.walls && c.walls.length && c.walls.every(k => now - k < win) && c.walls.every(k => walls.includes(k)) ? { ...c, used: true, note: (c.note ? c.note + ' · ' : '') + 'inside a later clip' } : c);
      set({ clips: [{ id: Date.now(), t, at: Date.now(), map: state.session.map || '', note: kind && kind !== 'Instant replay' && !auto ? kind : '', tag: kills.length ? kills.length + 'K' : 'Highlight', stars: Math.min(5, Math.max(2, kills.length + 1)), used: false, file: lastReplay, kills, utils, auto, walls, saved: +now.toFixed(2), round: rid }, ...older] });
      if (auto) {
        pendingKind = null;
        W.files.push({ file: lastReplay, end: now });
        if (kind === 'Round') {
          const ks = W.saving || []; W.saving = null;
          const files = W.files.splice(0);
          if (state.watch.showReplay && ks.length) playRound(files, ks).catch(e => { W.playing = false; wlog('Replay failed: ' + e.message); if (state.replay.playing) back(); });
        }
      } else if (state.obs.autoPlay) { pendingKind = kind; playReplay(lastReplay).catch(e => wlog('Replay failed: ' + e.message)); }
      else pendingKind = null;
    }
    if (type === 'MediaInputPlaybackEnded' && d.inputName === state.obs.mediaSource && state.replay.playing) back();
    if (type === 'CurrentProgramSceneChanged') set({ live: { scene: d.sceneName } });
    if (/^Scene(ListChanged|NameChanged|Created|Removed)$|^Input(Created|Removed|NameChanged)$/.test(type)) refreshScenes();
  }

  // ---- auto-clipper: reads the game HUD from OBS screenshots ----
  const W = { running: false, kills: [], utils: [], timer: null, tracker: null, log: [], roundKills: [], saving: null, fall: null, playing: false, files: [], saveT: null, firstUnsaved: 0, rbSec: 0 };
  const wait = ms => obs.batch([{ requestType: 'Sleep', requestData: { sleepMillis: ms } }]); // not slowed down in a background tab
  // Cuts: kills less than 10 s apart play straight through; longer gaps skip to 3 s before the next kill.
  function cuts(rk) {
    const k = rk.slice().sort((x, y) => x - y), out = [];
    let g = [k[0]];
    for (let i = 1; i < k.length; i++) { if (k[i] - g[g.length - 1] > 10) { out.push(g); g = [k[i]]; } else g.push(k[i]); }
    out.push(g);
    return out.map(x => [x[0] - 3, x[x.length - 1] + 2]);
  }
  // Plays the round from the replays saved during it (wall-clock times). Each file holds its last RB seconds.
  async function playRound(files, ks) {
    if (W.playing) return;
    W.playing = true;
    const n = ks.length, label = n > 2 ? 'Round replay · ' + n + ' kills' : n === 2 ? 'Double kill' : 'Kill';
    const segs = cuts(ks), inputName = state.obs.mediaSource, rb = W.rbSec || 30, K = ks.slice().sort((x, y) => x - y);
    await prepZoom().catch(() => {});
    files.forEach(f => f.start = f.end - rb);
    wlog('Round over — ' + n + ' kill' + (n > 1 ? 's' : '') + ', replaying' + (n > 2 ? ' the round' : '') + (segs.length > 1 ? ', skipping ' + (segs.length - 1) + ' gap' + (segs.length > 2 ? 's' : '') : ''));
    let cur = null, started = false;
    async function load(f) {
      if (!started) { pendingKind = label; await playReplay(f.file); started = true; clearTimeout(backTimer); backTimer = setTimeout(back, 200000); }
      else {
        await obs.call('SetInputSettings', { inputName, inputSettings: { local_file: f.file } });
        await obs.call('TriggerMediaInputAction', { inputName, mediaAction: 'OBS_WEBSOCKET_MEDIA_INPUT_ACTION_RESTART' }).catch(() => {});
      }
      let st = {};
      for (let i = 0; i < 30; i++) { await wait(100); st = await obs.call('GetMediaInputStatus', { inputName }).catch(() => ({})); if (st.mediaDuration > 0) break; }
      if (st.mediaDuration > 0) f.start = f.end - st.mediaDuration / 1000;
      cur = f;
    }
    for (let i = 0; i < segs.length; i++) {
      let [from, to] = segs[i];
      if (i > 0 && started) set({ replay: { kind: '⏩ Skipping ahead' } });
      let guard = 0;
      while (from < to - 0.2 && guard++ < 10 && (!started || state.replay.playing)) {
        const later = files.filter(f => f.end > from + 0.5);
        if (!later.length) break;
        const cover = later.filter(f => f.start <= from + 0.5);
        let f = cover.includes(cur) ? cur : cover.length ? cover.reduce((x, y) => y.end > x.end ? y : x) : later.reduce((x, y) => y.start < x.start ? y : x);
        if (f !== cur) await load(f);
        if (from < f.start) from = f.start; // older than anything saved
        const end = Math.min(to, f.end);
        let ki = K.findIndex(k => k >= from - 0.05); if (ki < 0) ki = K.length;
        await obs.call('SetMediaInputCursor', { inputName, mediaCursor: Math.max(0, Math.round((from - f.start) * 1000)) }).catch(() => {});
        if (i > 0) setTimeout(() => state.replay.playing && set({ replay: { kind: label } }), 700);
        for (let g = 0; g < 600 && state.replay.playing; g++) {
          const r = await obs.batch([{ requestType: 'Sleep', requestData: { sleepMillis: 150 } }, { requestType: 'GetMediaInputStatus', requestData: { inputName } }]).catch(() => []);
          const m = (r[1] && r[1].responseData) || {};
          const pos = f.start + m.mediaCursor / 1000;
          while (ki < K.length && K[ki] <= pos + 0.12 && K[ki] <= end) { killFx(ki + 1, K.length); ki++; } // a little early: OBS lags behind the cursor
          if (pos >= end || m.mediaState === 'OBS_MEDIA_STATE_ENDED') break;
        }
        from = end;
      }
    }
    W.playing = false;
    if (state.replay.playing) await back();
  }
  // ---- kill effects on the live replay: white flash (overlay) + zoom punch (crop on the replay media) ----
  const Z = { id: null, base: null };
  async function prepZoom() {
    const sceneName = state.obs.replayScene, sourceName = state.obs.mediaSource;
    Z.id = (await obs.call('GetSceneItemId', { sceneName, sourceName })).sceneItemId;
    let t = (await obs.call('GetSceneItemTransform', { sceneName, sceneItemId: Z.id })).sceneItemTransform;
    if (!t.boundsType || t.boundsType === 'OBS_BOUNDS_NONE') { // zoom needs the media to fill a box: make it full screen
      const v = await obs.call('GetVideoSettings');
      await obs.call('SetSceneItemTransform', { sceneName, sceneItemId: Z.id, sceneItemTransform: { positionX: 0, positionY: 0, alignment: 5, boundsType: 'OBS_BOUNDS_SCALE_INNER', boundsAlignment: 0, boundsWidth: v.baseWidth, boundsHeight: v.baseHeight } });
      t = (await obs.call('GetSceneItemTransform', { sceneName, sceneItemId: Z.id })).sceneItemTransform;
    }
    Z.base = t;
  }
  function killFx(n, of) {
    if (state.watch.fx === false) return;
    set({ replay: { fx: Date.now(), fxText: n === of && of > 2 ? (of === 5 ? 'ACE' : of + 'K') : 'Kill ' + n + (of > 1 ? '/' + of : '') } });
    const b = Z.base; if (Z.id == null || !b || !b.sourceWidth) return;
    const steps = [1.06, 1.12, 1.18, 1.16, 1.13, 1.10, 1.08, 1.06, 1.045, 1.03, 1.02, 1.01, 1];
    const req = [];
    for (const z of steps) {
      const cx = Math.round(b.sourceWidth * (1 - 1 / z) / 2), cy = Math.round(b.sourceHeight * (1 - 1 / z) / 2);
      req.push({ requestType: 'SetSceneItemTransform', requestData: { sceneName: state.obs.replayScene, sceneItemId: Z.id, sceneItemTransform: { cropLeft: b.cropLeft + cx, cropRight: b.cropRight + cx, cropTop: b.cropTop + cy, cropBottom: b.cropBottom + cy } } });
      req.push({ requestType: 'Sleep', requestData: { sleepMillis: 33 } });
    }
    obs.batch(req).catch(() => {});
  }

  // round over: save one replay covering the whole round, then play it
  function endRound(why) {
    clearTimeout(W.fall);
    const ks = W.roundKills.splice(0);
    if (!ks.length) { W.roundId = null; return 'No kills this round'; }
    if (ks.length < (state.watch.minKills || 1)) { W.roundId = null; wlog('Round over — ' + ks.length + ' kill, not clipped'); return ''; }
    clearTimeout(W.saveT); W.saveT = null;
    W.closingRound = W.roundId; W.roundId = null;
    W.saving = ks;
    saveReplay('auto:Round').catch(e => { W.saving = null; wlog('Replay not saved: ' + e.message); });
    return why === 'button' ? 'Saving the round…' : '';
  }
  const canvas = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  if (canvas) { canvas.width = 640; canvas.height = 360; }
  const ctx = canvas && canvas.getContext('2d', { willReadFrequently: true });
  function wlog(msg) { W.log = [new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + '  ' + msg, ...W.log].slice(0, 30); }
  async function grab(name) {
    const res = await obs.batch([
      { requestType: 'GetSourceScreenshot', requestData: { sourceName: name, imageFormat: 'jpg', imageWidth: 640, imageHeight: 360, imageCompressionQuality: 55 } },
      { requestType: 'Sleep', requestData: { sleepMillis: 60 } },
    ]);
    const a = res[0] || {};
    if (!a.requestStatus || !a.requestStatus.result) throw new Error((a.requestStatus && a.requestStatus.comment) || 'Screenshot failed — check the source name');
    const r = a.responseData;
    const b64 = r.imageData.slice(r.imageData.indexOf(',') + 1), bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const blob = new Blob([u8], { type: 'image/jpeg' });
    const bmp = await createImageBitmap(blob);
    ctx.drawImage(bmp, 0, 0, 640, 360); bmp.close && bmp.close();
    return ctx.getImageData(0, 0, 640, 360).data;
  }
  function onHud(e) {
    const ws = state.watch;
    if (e.type === 'kill') {
      W.kills.push(e.wall); W.kills = W.kills.filter(k => e.wall - k < 120);
      wlog(e.name + (e.n > 1 ? ' (' + e.n + ')' : ''));
      if (ws.alerts && e.n >= 2) set({ alert: { id: Date.now(), kind: state.brand.name, text: e.name.toUpperCase() } });
      W.roundKills.push(e.wall);
      if (!W.roundId) W.roundId = 'r' + Date.now().toString(36);
      // save quietly during the round so early kills aren't lost from a short replay buffer
      if (!W.saveT) W.firstUnsaved = e.wall;
      clearTimeout(W.saveT);
      W.saveT = setTimeout(() => { W.saveT = null; saveReplay('auto:mid').catch(err => wlog('Replay not saved: ' + err.message)); }, e.wall - W.firstUnsaved > 15 ? 500 : 4000);
      clearTimeout(W.fall); W.fall = setTimeout(() => endRound('timeout'), 90000); // if the round end is missed
    } else if (e.type === 'util') { W.utils.push({ t: e.wall, name: e.name }); W.utils = W.utils.filter(u => e.wall - u.t < 120); wlog(e.name); }
    else if (e.type === 'ult-ready') wlog('Ult ready');
    else if (e.type === 'round') { wlog('New round'); endRound('round'); }
  }
  async function watchLoop() {
    let frames = 0, fpsT = performance.now(), lastPub = 0;
    while (W.running) {
      const t0 = performance.now();
      try {
        const d = await grab(state.watch.source);
        const wall = Date.now() / 1000;
        for (const e of W.tracker.push(wall, d)) { e.wall = e.t; onHud(e); }
        frames++;
      } catch (e) { wlog('Capture error: ' + e.message); await new Promise(r => setTimeout(r, 2000)); }
      const now = performance.now();
      if (now - lastPub > 500) {
        const fps = frames / ((now - fpsT) / 1000); frames = 0; fpsT = now; lastPub = now;
        const lv = W.tracker.levels || {}, rd = {}; for (const k in lv) rd[k] = lv[k] > 0.3;
        set({ live: { watch: { running: true, fps: +fps.toFixed(1), score: +W.tracker.score.toFixed(2), ready: rd, log: W.log } } });
      }
    }
    set({ live: { watch: { running: false, fps: 0, log: W.log } } });
  }
  function watchStart() {
    if (W.running) return 'Already watching';
    if (!obs.ready) throw new Error('Connect OBS first (Scenes → OBS connection)');
    if (!state.watch.source) throw new Error('Pick your game capture source first');
    if (!window.HDDetect) throw new Error('Detector not loaded');
    W.tracker = new HDDetect.Tracker(); W.running = true; wlog('Watching ' + state.watch.source); watchLoop();
    obs.call('GetReplayBufferStatus').then(r => { if (!r.outputActive) obs.call('StartReplayBuffer').then(() => wlog('Started replay buffer')).catch(() => wlog(RB_OFF)); }).catch(() => {});
    checkBuffer();
    return 'Auto-clipper on';
  }
  function watchStop() { W.running = false; clearTimeout(W.fall); clearTimeout(W.saveT); W.saveT = null; W.roundKills = []; W.files = []; return 'Auto-clipper off'; }
  async function checkBuffer() { // the whole round has to fit in the replay buffer
    try {
      const mode = (await obs.call('GetProfileParameter', { parameterCategory: 'Output', parameterName: 'Mode' })).parameterValue;
      const sec = +(await obs.call('GetProfileParameter', { parameterCategory: mode === 'Advanced' ? 'AdvOut' : 'SimpleOutput', parameterName: 'RecRBTime' })).parameterValue;
      if (sec) W.rbSec = sec;
      if (sec && sec < 60) wlog('Tip: replay buffer is ' + sec + ' s. 60–150 s (OBS → Settings → Output → Replay Buffer → Maximum Replay Time) gives smoother round replays');
    } catch {}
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
      addOverlay, fixOverlays,
    },
    watch: { start: watchStart, stop: watchStop, running: () => W.running, endRound: () => endRound('button') },
    room: () => ROOM, synced: () => remoteOk,
  };
})();
