'use strict';
const assert = require('assert');
const EventEmitter = require('events');
const { Database } = require('../database/db');
const { Counter } = require('../server/counter');
const { RemoteHub } = require('../server/remote');
const A = require('../server/auth');

class Sock extends EventEmitter {
  constructor() { super(); this.sent = []; this.closed = null; }
  send(s) { this.sent.push(JSON.parse(s)); }
  close(code) { if (this.closed === null) { this.closed = code; this.emit('close'); } }
  terminate() { this.close(1006); }
  last(t) { return [...this.sent].reverse().find((m) => m.type === t); }
  msg(o) { this.emit('message', JSON.stringify(o)); }
}

const db = new Database(':memory:'); const counter = new Counter(db); const hub = new RemoteHub(counter, db);
const mk = (name, o = {}) => { const t = A.createToken(); db.insertToken({ id: t.id, name, secretHash: t.secretHash, canUndo: !!o.undo, canEdit: !!o.edit, created: Date.now(), expires: o.expires || 0 }); return t; };
const login = (t, ip = '1.1.1.1') => { const s = new Sock(); hub.handleConnection(s, ip); const nonce = s.last('hello').nonce; s.msg({ type: 'auth', id: t.id, proof: A.makeProof(t.secret, nonce) }); return s; };

// Tokens / invitaciones
const t1 = mk('Ana'); const inv = A.buildInvite('10.0.0.5', 3000, t1.token);
const p = A.parseInvite(inv); assert.strictEqual(p.host, '10.0.0.5'); assert.strictEqual(p.port, 3000); assert.strictEqual(p.id, t1.id);
assert.strictEqual(A.parseInvite('dc://x:3000/mal'), null);

// Login correcto, +1/−1, difusión
const ana = login(t1); assert.ok(ana.last('welcome')); assert.strictEqual(ana.last('welcome').name, 'Ana');
ana.msg({ type: 'cmd', op: 'add' });
assert.strictEqual(counter.value, 1); assert.strictEqual(ana.last('state').count, 1); assert.strictEqual(db.listHistory(1)[0].actor, 'Ana');
ana.msg({ type: 'cmd', op: 'sub' }); assert.strictEqual(counter.value, 0);
// Permisos
ana.msg({ type: 'cmd', op: 'reset' }); assert.strictEqual(ana.last('error').code, 'forbidden');
ana.msg({ type: 'cmd', op: 'undo' }); assert.strictEqual(ana.last('error').code, 'forbidden');
const t2 = mk('Boss', { undo: true, edit: true }); const boss = login(t2, '2.2.2.2');
boss.msg({ type: 'cmd', op: 'set', value: 50 }); assert.strictEqual(counter.value, 50);
boss.msg({ type: 'cmd', op: 'set', value: -3 }); assert.strictEqual(boss.last('error').code, 'bad');
boss.msg({ type: 'cmd', op: 'undo' }); assert.strictEqual(counter.value, 0);
ana.msg({ type: 'cmd', op: 'hack' }); assert.strictEqual(ana.last('error').code, 'bad');
// Ritmo
let rate = false; for (let i = 0; i < 40; i++) { ana.msg({ type: 'cmd', op: 'add' }); if (ana.last('error').code === 'rate') rate = true; }
assert.ok(rate, 'limitador de ritmo');
// Token incorrecto + bloqueo por IP
const bad = A.createToken(); let last;
for (let i = 0; i < 5; i++) { last = new Sock(); hub.handleConnection(last, '9.9.9.9'); last.msg({ type: 'auth', id: t1.id, proof: A.makeProof(bad.secret, last.last('hello').nonce) }); assert.ok(last.last('denied')); assert.strictEqual(last.closed, 1008); }
const blocked = new Sock(); hub.handleConnection(blocked, '9.9.9.9'); assert.strictEqual(blocked.closed, 1008); assert.ok(!blocked.last('hello'));
// Token desconocido, caducado, mensaje sin auth
const unk = new Sock(); hub.handleConnection(unk, '3.3.3.3'); unk.msg({ type: 'auth', id: 'aaaaaaaaaaaa', proof: 'a'.repeat(64) }); assert.ok(unk.last('denied'));
const t3 = mk('Old', { expires: Date.now() - 1000 }); assert.ok(login(t3, '4.4.4.4').last('denied'));
const noauth = new Sock(); hub.handleConnection(noauth, '5.5.5.5'); noauth.msg({ type: 'cmd', op: 'add' }); assert.strictEqual(noauth.closed, 1008);
const junk = new Sock(); hub.handleConnection(junk, '6.6.6.6'); junk.emit('message', 'no-json'); assert.strictEqual(junk.closed, 1003);
// Listado, expulsar, revocar
assert.strictEqual(hub.connections().length, 2);
hub.kickConnection(boss.last('welcome') && hub.connections().find((c) => c.name === 'Boss').connId); assert.strictEqual(boss.closed, 1008);
db.deleteToken(t1.id); hub.kickToken(t1.id); assert.strictEqual(ana.closed, 1008);
assert.strictEqual(hub.connections().length, 0);
// Replay: una prueba hecha con otro nonce no sirve
const t4 = mk('Replay'); const s1 = new Sock(); hub.handleConnection(s1, '7.7.7.7'); const s2 = new Sock(); hub.handleConnection(s2, '7.7.7.7');
s2.msg({ type: 'auth', id: t4.id, proof: A.makeProof(t4.secret, s1.last('hello').nonce) }); assert.ok(s2.last('denied'));
hub.shutdown(); console.log('OK hub');
