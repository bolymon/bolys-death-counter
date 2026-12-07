'use strict';
/**
 * RemoteHub: lógica de control remoto (moderadores). Independiente del
 * transporte: recibe objetos "socket" con send/close/terminate/on, así se
 * puede probar sin red.
 *
 * Seguridad:
 *  - Autenticación por desafío con token (el secreto no viaja por la red).
 *  - 5 s para autenticarse; bloqueo temporal por IP tras 5 fallos.
 *  - Permisos por token (undo / edit). +1 y −1 siempre permitidos.
 *  - Límite de ritmo por conexión (token bucket) y de conexiones totales.
 *  - Tokens con caducidad y revocables; revocar expulsa al instante.
 */
const EventEmitter = require('events');
const crypto = require('crypto');
const { verifyProof } = require('./auth');
const C = require('../shared/constants');

class RemoteHub extends EventEmitter {
  constructor(counter, db) {
    super();
    this.counter = counter; this.db = db;
    this.conns = new Map(); this.nextId = 1;
    this.fails = new Map(); this.pending = new Map();
    this._onChange = (ev) => { if (ev.kind !== 'settings') this._broadcast(ev); };
    counter.on('change', this._onChange);
    this._sweepTimer = setInterval(() => this.sweep(), 10000);
    this._sweepTimer.unref();
  }

  _send(ws, obj) { try { ws.send(JSON.stringify(obj)); } catch { /* socket cerrado */ } }

  handleConnection(ws, ip) {
    const f = this.fails.get(ip);
    if (f && f.until > Date.now()) { ws.close(1008, 'blocked'); return; }
    if ((this.pending.get(ip) || 0) >= 5 || this.conns.size >= C.MAX_REMOTE_CONNS) { ws.close(1013, 'busy'); return; }
    this.pending.set(ip, (this.pending.get(ip) || 0) + 1);

    const st = {
      ws, ip, authed: false, pend: true, nonce: crypto.randomBytes(16).toString('hex'),
      tokenId: null, name: '', perms: null, connId: 0, since: 0, lastAction: 0, actions: 0,
      bucket: C.RATE_BURST, bucketAt: Date.now(), alive: true
    };
    st.endPending = () => {
      if (!st.pend) return; st.pend = false;
      const n = (this.pending.get(ip) || 1) - 1;
      if (n > 0) this.pending.set(ip, n); else this.pending.delete(ip);
    };
    st.timer = setTimeout(() => ws.close(1008, 'auth timeout'), C.AUTH_TIMEOUT_MS);
    if (st.timer.unref) st.timer.unref();

    ws.on('message', (data) => this._onMessage(st, data));
    ws.on('pong', () => { st.alive = true; });
    ws.on('error', () => {});
    ws.on('close', () => {
      clearTimeout(st.timer); st.endPending();
      if (st.authed && this.conns.delete(st.connId)) this.emit('connections');
    });
    this._send(ws, { type: 'hello', nonce: st.nonce, v: 1 });
  }

  _onMessage(st, data) {
    let m;
    try { m = JSON.parse(String(data)); } catch { return st.ws.close(1003, 'bad'); }
    if (!m || typeof m !== 'object') return st.ws.close(1003, 'bad');
    if (!st.authed) return m.type === 'auth' ? this._auth(st, m) : st.ws.close(1008, 'auth required');
    if (m.type === 'cmd') return this._cmd(st, m);
  }

  _auth(st, m) {
    const tok = typeof m.id === 'string' && /^[0-9a-f]{12}$/.test(m.id) ? this.db.getToken(m.id) : null;
    const valid = verifyProof(tok && tok.secretHash, st.nonce, m.proof); // se evalúa siempre (tiempo constante)
    if (!tok || !valid || (tok.expires !== 0 && tok.expires <= Date.now())) {
      const f = this.fails.get(st.ip) || { n: 0, until: 0 };
      if (++f.n >= C.AUTH_MAX_FAILS) { f.until = Date.now() + C.AUTH_BLOCK_MS; f.n = 0; }
      this.fails.set(st.ip, f);
      this._send(st.ws, { type: 'denied', reason: 'Token no válido o caducado' });
      return st.ws.close(1008, 'denied');
    }
    clearTimeout(st.timer); st.endPending(); this.fails.delete(st.ip);
    st.authed = true; st.tokenId = tok.id; st.name = tok.name;
    st.perms = { undo: tok.canUndo, edit: tok.canEdit };
    st.connId = this.nextId++; st.since = Date.now();
    this.conns.set(st.connId, st);
    this._send(st.ws, {
      type: 'welcome', name: st.name, perms: st.perms, count: this.counter.value,
      history: this.db.listHistory(C.HISTORY_VISIBLE)
    });
    this.emit('connections');
  }

  _cmd(st, m) {
    const now = Date.now();
    st.bucket = Math.min(C.RATE_BURST, st.bucket + ((now - st.bucketAt) / 1000) * C.RATE_PER_SEC);
    st.bucketAt = now;
    if (st.bucket < 1) return this._send(st.ws, { type: 'error', code: 'rate' });
    st.bucket -= 1;
    const p = st.perms, a = st.name;
    try {
      switch (m.op) {
        case 'add': this.counter.add(a); break;
        case 'sub': this.counter.sub(a); break;
        case 'undo': if (!p.undo) return this._send(st.ws, { type: 'error', code: 'forbidden' }); this.counter.undo(a); break;
        case 'set': if (!p.edit) return this._send(st.ws, { type: 'error', code: 'forbidden' }); this.counter.set(m.value, a); break;
        case 'reset': if (!p.edit) return this._send(st.ws, { type: 'error', code: 'forbidden' }); this.counter.reset(a); break;
        default: return this._send(st.ws, { type: 'error', code: 'bad' });
      }
    } catch { return this._send(st.ws, { type: 'error', code: 'bad' }); }
    st.lastAction = now; st.actions++;
    this.emit('connections');
  }

  _broadcast(ev) {
    if (!this.conns.size) return;
    const payload = JSON.stringify({
      type: 'state', count: ev.count, op: ev.op, actor: ev.actor || '',
      history: this.db.listHistory(C.HISTORY_VISIBLE)
    });
    for (const st of this.conns.values()) { try { st.ws.send(payload); } catch { /* ignorar */ } }
  }

  connections() {
    return [...this.conns.values()].map((s) => ({
      connId: s.connId, tokenId: s.tokenId, name: s.name, ip: s.ip,
      since: s.since, lastAction: s.lastAction, actions: s.actions
    }));
  }
  kickConnection(connId) { const s = this.conns.get(connId); if (s) s.ws.close(1008, 'kicked'); }
  kickToken(tokenId) { for (const s of [...this.conns.values()]) if (s.tokenId === tokenId) s.ws.close(1008, 'revoked'); }
  kickAll() { for (const s of [...this.conns.values()]) s.ws.close(1001, 'shutdown'); }

  /** Cada 10 s: expulsa tokens caducados/borrados y conexiones muertas. */
  sweep() {
    const now = Date.now();
    for (const s of [...this.conns.values()]) {
      const tok = this.db.getToken(s.tokenId);
      if (!tok || (tok.expires !== 0 && tok.expires <= now)) { s.ws.close(1008, 'expired'); continue; }
      if (!s.alive) { if (s.ws.terminate) s.ws.terminate(); continue; }
      s.alive = false; if (s.ws.ping) { try { s.ws.ping(); } catch { /* ignorar */ } }
    }
    for (const [ip, f] of this.fails) if (f.until && f.until < now) this.fails.delete(ip);
  }

  shutdown() { clearInterval(this._sweepTimer); this.counter.off('change', this._onChange); this.kickAll(); }
}

module.exports = { RemoteHub };
