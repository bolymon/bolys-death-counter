'use strict';
/** Cliente de moderador: se conecta al control remoto de otro DEATH COUNTER. */
const EventEmitter = require('events');
const WebSocket = require('ws');
const { makeProof, parseInvite } = require('../server/auth');

class RemoteClient extends EventEmitter {
  constructor() {
    super();
    this.ws = null; this.target = null; this.manual = true; this.denied = false; this.retry = 0;
    this.timer = null; this.watch = null; this.lastSeen = 0;
    this.status = { state: 'disconnected' };
    this._reset();
  }
  _reset() { this.count = 0; this.history = []; this.perms = { undo: false, edit: false }; this.name = ''; }
  isConnected() { return this.status.state === 'connected'; }
  info() { return this.isConnected() ? { name: this.name, perms: this.perms, host: this.target.host } : null; }
  _set(state, extra) { this.status = { state, ...extra }; this.emit('status', this.status); }

  connect(invite) {
    const t = parseInvite(invite);
    if (!t) throw new Error('Código de invitación no válido');
    this.disconnect();
    this.target = t; this.manual = false; this.denied = false; this.retry = 0;
    this._open();
  }

  _open() {
    this._set('connecting', { message: 'Conectando…' });
    const ws = new WebSocket(`ws://${this.target.host}:${this.target.port}/ws-control`, {
      handshakeTimeout: 6000, maxPayload: 16384, perMessageDeflate: false
    });
    this.ws = ws; this.lastSeen = Date.now();
    clearInterval(this.watch);
    this.watch = setInterval(() => { if (Date.now() - this.lastSeen > 35000) ws.terminate(); }, 10000);
    this.watch.unref();
    ws.on('ping', () => { this.lastSeen = Date.now(); });
    ws.on('message', (data) => {
      this.lastSeen = Date.now();
      let m; try { m = JSON.parse(String(data)); } catch { return; }
      if (!m || typeof m !== 'object') return;
      switch (m.type) {
        case 'hello':
          ws.send(JSON.stringify({ type: 'auth', id: this.target.id, proof: makeProof(this.target.secret, String(m.nonce)) })); break;
        case 'welcome':
          this.retry = 0; this.name = String(m.name || ''); this.perms = { undo: !!(m.perms && m.perms.undo), edit: !!(m.perms && m.perms.edit) };
          this.count = m.count | 0; this.history = Array.isArray(m.history) ? m.history : [];
          this._set('connected', {}); this.emit('state', { op: 'sync', actor: '' }); break;
        case 'state':
          this.count = m.count | 0; this.history = Array.isArray(m.history) ? m.history : [];
          this.emit('state', { op: String(m.op || ''), actor: String(m.actor || '') }); break;
        case 'denied':
          this.denied = true; this._set('error', { message: String(m.reason || 'Acceso denegado') }); break;
        case 'error':
          this.emit('remote-error', String(m.code || 'bad')); break;
      }
    });
    ws.on('error', (e) => { this._lastError = e && e.message; });
    ws.on('close', () => {
      clearInterval(this.watch);
      if (this.ws !== ws) return;               // conexión antigua
      this.ws = null; this._reset();
      if (this.manual) return;
      if (this.denied) { this.manual = true; this.emit('state', { op: 'sync', actor: '' }); return; }
      const delay = Math.min(10000, 1000 * 2 ** this.retry++);
      this._set('connecting', { message: `Reconectando en ${Math.round(delay / 1000)} s…${this._lastError ? ' (' + this._lastError + ')' : ''}` });
      this.emit('state', { op: 'sync', actor: '' });
      this.timer = setTimeout(() => this._open(), delay);
    });
  }

  cmd(op, value) {
    if (!this.isConnected() || !this.ws || this.ws.readyState !== 1) throw new Error('No conectado');
    this.ws.send(JSON.stringify({ type: 'cmd', op, value }));
  }

  disconnect() {
    this.manual = true; clearTimeout(this.timer); clearInterval(this.watch);
    const ws = this.ws; this.ws = null;
    if (ws) { try { ws.close(); } catch { /* ya cerrado */ } }
    const was = this.status.state !== 'disconnected';
    this._reset(); this._set('disconnected', {});
    if (was) this.emit('state', { op: 'sync', actor: '' });
  }
}

module.exports = { RemoteClient };
