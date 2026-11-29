const { app, BrowserWindow, shell, ipcMain } = require('electron');
const path = require('path'), fs = require('fs'), crypto = require('crypto');
const { createServer } = require('./server/server.js');

let win = null, srv = null, cfg = null;
const P = n => path.join(app.getPath('userData'), n);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeAtomic = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', s); fs.renameSync(f + '.tmp', f); };
function config() {
  if (!cfg) { cfg = readJson(P('host.json'), null) || {}; if (!cfg.key) { cfg.key = crypto.randomBytes(24).toString('base64url'); cfg.port = cfg.port || 3000; cfg.autostart = false; writeAtomic(P('host.json'), JSON.stringify(cfg)); } }
  return cfg;
}
const status = () => { const c = config(); return { running: !!srv, port: srv ? srv.port : c.port, key: c.key, autostart: !!c.autostart, urls: srv ? srv.lan.map(a => `http://${a}:${srv.port}`) : [], dataDir: P('site-data') }; };

ipcMain.on('store:load', e => { try { e.returnValue = fs.readFileSync(P('data.json'), 'utf8'); } catch { e.returnValue = null; } });
ipcMain.on('store:save', (_e, s) => {
  if (typeof s !== 'string') return;
  writeAtomic(P('data.json'), s);
  // one backup per day, keep the newest 14
  const day = new Date().toISOString().slice(0, 10), bf = P(path.join('backups', day + '.json'));
  try { if (!fs.existsSync(bf)) { writeAtomic(bf, s); const all = fs.readdirSync(P('backups')).sort(); all.slice(0, Math.max(0, all.length - 14)).forEach(f => fs.unlinkSync(P(path.join('backups', f)))); } } catch {}
});
ipcMain.handle('host:status', () => status());
ipcMain.handle('host:start', async (_e, opts = {}) => {
  const c = config(); if (opts.port) { c.port = +opts.port; writeAtomic(P('host.json'), JSON.stringify(c)); }
  if (srv) return { ok: true, ...status() };
  try { srv = await createServer({ port: c.port, key: c.key, dataDir: P('site-data') }); return { ok: true, ...status() }; }
  catch (e) { srv = null; return { ok: false, error: e.code === 'EADDRINUSE' ? `Port ${c.port} is already in use.` : e.message, ...status() }; }
});
ipcMain.handle('host:stop', async () => { if (srv) { await srv.close(); srv = null; } return status(); });
ipcMain.handle('host:set', (_e, o) => { const c = config(); if ('autostart' in o) c.autostart = !!o.autostart; if (o.port) c.port = +o.port; writeAtomic(P('host.json'), JSON.stringify(c)); return status(); });
ipcMain.handle('open:data', () => shell.openPath(app.getPath('userData')));

function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 980, minHeight: 640,
    backgroundColor: '#0f1923', title: 'Valorant Tournament Organizer', icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.js') }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); } });
}
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => { createWindow(); app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); }); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', () => { if (srv) srv.close(); });
}
