'use strict';
/**
 * Lógica central del contador: ÚNICA fuente de verdad. Botones, atajos y
 * moderadores remotos pasan todos por aquí. Emite 'change' con
 * { kind: 'count'|'settings'|'history', op, actor, count }.
 */
const EventEmitter = require('events');
const { HISTORY_LIMIT, HISTORY_VISIBLE, OPS, MAX_COUNT } = require('../shared/constants');
const { DEFAULTS, SCHEMA, merge, sanitize, clone } = require('../settings/defaults');

class Counter extends EventEmitter {
  constructor(db) {
    super();
    this.db = db;
    this.value = Math.min(MAX_COUNT, Math.max(0, parseInt(db.getJSON('count', 0), 10) || 0));
    const saved = db.getJSON('settings', {}) || {};
    if (!saved.schema || saved.schema < SCHEMA) delete saved.hotkeys; // migración: nuevo formato de atajos
    this.settings = sanitize(merge(DEFAULTS, saved));
    this.settings.schema = SCHEMA;
  }

  getState() { return { count: this.value, history: this.db.listHistory(HISTORY_VISIBLE), settings: clone(this.settings) }; }
  getPublicState() { return { type: 'state', count: this.value, overlay: clone(this.settings.overlay) }; }

  _emit(kind, op, actor) { this.emit('change', { kind, op, actor: actor || '', count: this.value }); }

  _commit(type, next, actor) {
    next = Math.min(MAX_COUNT, Math.max(0, Math.floor(next)));
    const before = this.value;
    this.db.transaction(() => {
      this.db.addHistory(type, before, next, actor, HISTORY_LIMIT);
      this.db.setJSON('count', next);
    });
    this.value = next;
    this._emit('count', type, actor);
    return this.value;
  }

  add(actor) { return this.value >= MAX_COUNT ? this.value : this._commit(OPS.ADD, this.value + 1, actor); }
  sub(actor) { return this.value === 0 ? 0 : this._commit(OPS.SUB, this.value - 1, actor); }
  set(n, actor) {
    const v = typeof n === 'number' ? n : parseInt(String(n), 10);
    if (!Number.isInteger(v) || v < 0 || v > MAX_COUNT) throw new Error('Valor no válido');
    return v === this.value ? this.value : this._commit(OPS.SET, v, actor);
  }
  reset(actor) { return this.value === 0 ? 0 : this._commit(OPS.RESET, 0, actor); }
  undo(actor) {
    const last = this.db.lastHistory();
    if (!last) return this.value;
    this.db.transaction(() => { this.db.deleteHistory(last.id); this.db.setJSON('count', last.before); });
    this.value = last.before;
    this._emit('count', OPS.UNDO, actor);
    return this.value;
  }
  clearHistory() { this.db.clearHistory(); this._emit('history', 'history'); }

  updateSettings(patch) {
    this.settings = sanitize(merge(this.settings, patch));
    this.db.setJSON('settings', this.settings);
    this._emit('settings', 'settings');
    return clone(this.settings);
  }
  /** Restaura personalización, sonido y atajos. La configuración remota se conserva. */
  resetSettings() {
    const keep = this.settings.remote;
    this.settings = clone(DEFAULTS); this.settings.remote = keep;
    this.db.setJSON('settings', this.settings);
    this._emit('settings', 'settings');
    return clone(this.settings);
  }
}

module.exports = { Counter };
