'use strict';
/** Proceso principal de Electron: BD, servidor, atajos, control remoto y ventana. */
const { app, BrowserWindow, ipcMain, clipboard, Menu, session } = require('electron');
const path = require('path');
const os = require('os');
const { pathToFileURL } = require('url');
const { Database } = require('../database/db');
const { Counter } = require('../server/counter');
const { RemoteHub } = require('../server/remote');
const { startServer } = require('../server/server');
const { RemoteClient } = require('./remoteClient');
const { HotkeyManager } = require('./hotkeys');
const auth = require('../server/auth');
const C = require('../shared/constants');

// Rendimiento: evita que Windows "oculte" la ventana cuando un juego a pantalla completa la tapa.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

const CONTROLLER_FILE = path.join(__dirname, '..', 'controller', 'index.html');
const CONTROLLER_URL = pathToFileURL(CONTROLLER_FILE).href;

let win = null, db, counter, hub, server, hotkeys, remote;
let overlayClients = 0;

const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
const debounce = (fn, ms) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, ms); }; };

/* ---------- estado y backend (local o remoto) ---------- */
const remoteInfo = () => remote.info();
function buildState() {
  if (remote.isConnected()) return { count: remote.count, history: remote.history, settings: counter.settings };
  return counter.getState();
}
const pushState = (op, actor) => send('state', { op, actor, state: buildState(), remote: remoteInfo() });

function run(op, value) {
  if (remote.isConnected()) { try { remote.cmd(op, value); } catch { /* sin conexión */ } return; }
  switch (op) {
    case 'add': return counter.add();
    case 'sub': return counter.sub();
    case 'set': return counter.set(value);
    case 'reset': return counter.reset();
    case 'undo': return counter.undo();
  }
}

/* ---------- administración de moderadores ---------- */
function localAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const i of list || []) if (i.family === 'IPv4' && !i.internal) out.push({ name, address: i.address });
  }
  return out;
}
function adminSnapshot() {
  const conns = hub.connections();
  const s = counter.settings.remote;
  return {
    enabled: s.enabled, publicHost: s.publicHost, port: server.port, addresses: localAddresses(),
    tokens: db.listTokens().map((t) => ({
      id: t.id, name: t.name, canUndo: t.canUndo, canEdit: t.canEdit, created: t.created, expires: t.expires,
      online: conns.filter((c) => c.tokenId === t.id).map((c) => ({ connId: c.connId, ip: c.ip, since: c.since, lastAction: c.lastAction, actions: c.actions }))
    }))
  };
}
const pushAdmin = debounce(() => send('admin', adminSnapshot()), 150);

async function restartServer() {
  const wantRemote = counter.settings.remote.enabled;
  const port = server ? server.port : C.DEFAULT_PORT;
  if (server) await server.close();
  server = await startServer({ counter, hub, host: wantRemote ? C.REMOTE_HOST : C.LOCAL_HOST, port });
}

/* ---------- ventana ---------- */
function createWindow() {
  win = new BrowserWindow({
    width: 440, height: 700, minWidth: 380, minHeight: 560,
    backgroundColor: '#0e0e10', title: 'DEATH COUNTER',
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0e0e10', symbolColor: '#a1a1aa', height: 44 },
    autoHideMenuBar: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      devTools: !app.isPackaged, backgroundThrottling: false, spellcheck: false
    }
  });
  Menu.setApplicationMenu(null);
  win.loadFile(CONTROLLER_FILE);
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });
}

/* ---------- IPC (solo desde el controlador) ---------- */
function registerIpc() {
  const h = (ch, fn) => ipcMain.handle(ch, (e, ...a) => {
    if (!e.senderFrame || e.senderFrame.url.split('#')[0] !== CONTROLLER_URL) throw new Error('Origen no autorizado');
    return fn(...a);
  });
  const bool = (v) => v === true;

  h('app:info', () => ({ overlayUrl: `http://localhost:${server.port}/overlay`, clients: overlayClients, hotkeys: hotkeys.status, engine: hotkeys.engine }));
  h('state:get', () => ({ state: buildState(), remote: remoteInfo() }));
  h('counter:add', () => run('add'));
  h('counter:sub', () => run('sub'));
  h('counter:set', (n) => run('set', n));
  h('counter:reset', () => run('reset'));
  h('counter:undo', () => run('undo'));
  h('history:clear', () => counter.clearHistory());

  h('settings:update', (patch) => {
    const { hotkeys: _h, remote: _r, schema: _s, ...rest } = patch && typeof patch === 'object' ? patch : {};
    return counter.updateSettings(rest);
  });
  h('settings:reset', () => { const s = counter.resetSettings(); send('hotkeys', hotkeys.apply(s.hotkeys)); return s; });

  h('hotkeys:set', (name, patch) => {
    if (!['add', 'sub'].includes(name) || !patch || typeof patch !== 'object') throw new Error('Atajo desconocido');
    const c = {};
    if (typeof patch.enabled === 'boolean') c.enabled = patch.enabled;
    if (Number.isInteger(patch.keycode)) c.keycode = patch.keycode;
    for (const k of ['ctrl', 'alt', 'shift', 'meta']) if (typeof patch[k] === 'boolean') c[k] = patch[k];
    if (typeof patch.label === 'string') c.label = patch.label;
    if (typeof patch.accelerator === 'string') c.accelerator = patch.accelerator;
    counter.updateSettings({ hotkeys: { [name]: c } });
    const st = hotkeys.apply(counter.settings.hotkeys);
    send('hotkeys', st);
    return st;
  });
  h('hotkeys:capture', (name) => {
    if (!['add', 'sub'].includes(name)) throw new Error('Atajo desconocido');
    return hotkeys.captureNext();
  });
  h('hotkeys:cancel', () => hotkeys.cancelCapture());
  h('hotkeys:suspend', () => hotkeys.suspend());
  h('hotkeys:resume', () => { const st = hotkeys.apply(counter.settings.hotkeys); send('hotkeys', st); return st; });
  h('clipboard:copy', (t) => clipboard.writeText(String(t).slice(0, 300)));

  // --- Admin ---
  h('remote:admin', () => adminSnapshot());
  h('remote:setEnabled', async (on) => {
    counter.updateSettings({ remote: { enabled: bool(on) } });
    if (!on) hub.kickAll();
    await restartServer();
    return adminSnapshot();
  });
  h('remote:setHost', (host) => { counter.updateSettings({ remote: { publicHost: String(host || '').slice(0, 100) } }); return adminSnapshot(); });
  h('remote:createToken', (o) => {
    const name = auth.sanitizeName(o && o.name);
    if (!name) throw new Error('Pon un nombre al moderador');
    if (db.listTokens().length >= C.MAX_TOKENS) throw new Error(`Máximo ${C.MAX_TOKENS} invitaciones: revoca alguna`);
    const ttl = [0, 24, 168, 720].includes(o.ttlHours) ? o.ttlHours : 24;
    const t = auth.createToken();
    db.insertToken({ id: t.id, name, secretHash: t.secretHash, canUndo: bool(o.canUndo), canEdit: bool(o.canEdit), created: Date.now(), expires: ttl ? Date.now() + ttl * 3600000 : 0 });
    const host = counter.settings.remote.publicHost || (localAddresses()[0] || {}).address || 'localhost';
    pushAdmin();
    return { invite: auth.buildInvite(host, server.port, t.token), enabled: counter.settings.remote.enabled };
  });
  h('remote:revoke', (id) => { if (typeof id === 'string') { db.deleteToken(id); hub.kickToken(id); pushAdmin(); } });
  h('remote:kick', (connId) => { if (Number.isInteger(connId)) hub.kickConnection(connId); });

  // --- Moderador ---
  h('remote:connect', (invite) => { remote.connect(String(invite || '')); });
  h('remote:disconnect', () => remote.disconnect());
}

/* ---------- arranque ---------- */
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (e) => e.preventDefault());
    contents.on('will-attach-webview', (e) => e.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });

  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    session.defaultSession.setPermissionCheckHandler(() => false);

    db = new Database(path.join(app.getPath('userData'), 'death-counter.db'));
    counter = new Counter(db);
    hub = new RemoteHub(counter, db);
    remote = new RemoteClient();
    server = null;
    await restartServer();

    hotkeys = new HotkeyManager({ add: () => run('add'), sub: () => run('sub') });
    hotkeys.start();
    hotkeys.apply(counter.settings.hotkeys);

    counter.on('change', (ev) => {
      if (remote.isConnected() && ev.kind !== 'settings') return;     // en modo moderador manda el host
      pushState(ev.op, ev.actor);
    });
    counter.on('clients', (n) => { if (n !== overlayClients) { overlayClients = n; send('clients', n); } });
    hub.on('connections', pushAdmin);
    remote.on('state', ({ op, actor }) => pushState(op, actor));
    remote.on('status', (s) => send('mod:status', s));
    remote.on('remote-error', (code) => send('mod:error', code));

    registerIpc();
    createWindow();
  });

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => {
    try { hotkeys && hotkeys.dispose(); remote && remote.disconnect(); hub && hub.shutdown(); server && server.close(); db && db.close(); } catch { /* cierre */ }
  });
}
