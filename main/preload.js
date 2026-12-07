'use strict';
// API mínima y explícita expuesta al controlador (contextIsolation activado).
const { contextBridge, ipcRenderer } = require('electron');
const invoke = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
const listen = (ch, cb) => {
  const fn = (_e, data) => cb(data);
  ipcRenderer.on(ch, fn);
  return () => ipcRenderer.removeListener(ch, fn);
};

contextBridge.exposeInMainWorld('deathCounter', {
  getInfo: () => invoke('app:info'),
  getState: () => invoke('state:get'),
  add: () => invoke('counter:add'),
  sub: () => invoke('counter:sub'),
  set: (n) => invoke('counter:set', n),
  reset: () => invoke('counter:reset'),
  undo: () => invoke('counter:undo'),
  clearHistory: () => invoke('history:clear'),
  updateSettings: (patch) => invoke('settings:update', patch),
  resetSettings: () => invoke('settings:reset'),
  setHotkey: (name, patch) => invoke('hotkeys:set', name, patch),
  captureHotkey: (name) => invoke('hotkeys:capture', name),
  cancelCapture: () => invoke('hotkeys:cancel'),
  suspendHotkeys: () => invoke('hotkeys:suspend'),
  resumeHotkeys: () => invoke('hotkeys:resume'),
  copyText: (t) => invoke('clipboard:copy', t),
  adminGet: () => invoke('remote:admin'),
  adminSetEnabled: (on) => invoke('remote:setEnabled', on),
  adminSetHost: (h) => invoke('remote:setHost', h),
  adminCreateToken: (o) => invoke('remote:createToken', o),
  adminRevoke: (id) => invoke('remote:revoke', id),
  adminKick: (connId) => invoke('remote:kick', connId),
  modConnect: (invite) => invoke('remote:connect', invite),
  modDisconnect: () => invoke('remote:disconnect'),
  onState: (cb) => listen('state', cb),
  onHotkeys: (cb) => listen('hotkeys', cb),
  onClients: (cb) => listen('clients', cb),
  onAdmin: (cb) => listen('admin', cb),
  onModStatus: (cb) => listen('mod:status', cb),
  onRemoteError: (cb) => listen('mod:error', cb)
});
