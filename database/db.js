'use strict';
/**
 * SQLite (node:sqlite integrado, sin módulos nativos). Escrituras síncronas
 * dentro de transacciones => cambios simultáneos nunca se pisan.
 */
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

class Database {
  constructor(file) {
    if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA temp_store = MEMORY;
      CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS history (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, type TEXT NOT NULL,
        before INTEGER NOT NULL, after INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS tokens (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, secret_hash TEXT NOT NULL,
        can_undo INTEGER NOT NULL DEFAULT 0, can_edit INTEGER NOT NULL DEFAULT 0,
        created INTEGER NOT NULL, expires INTEGER NOT NULL DEFAULT 0
      );
    `);
    // Migración: quién hizo cada cambio (moderadores)
    const cols = this.db.prepare('PRAGMA table_info(history)').all().map((c) => c.name);
    if (!cols.includes('actor')) this.db.exec("ALTER TABLE history ADD COLUMN actor TEXT NOT NULL DEFAULT ''");

    const p = (sql) => this.db.prepare(sql);
    this._get = p('SELECT value FROM kv WHERE key = ?');
    this._set = p('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    this._insHist = p('INSERT INTO history (ts, type, before, after, actor) VALUES (?, ?, ?, ?, ?)');
    this._lastHist = p('SELECT id, ts, type, before, after, actor FROM history ORDER BY id DESC LIMIT 1');
    this._delHist = p('DELETE FROM history WHERE id = ?');
    this._listHist = p('SELECT id, ts, type, before, after, actor FROM history ORDER BY id DESC LIMIT ?');
    this._trimHist = p('DELETE FROM history WHERE id <= (SELECT MAX(id) FROM history) - ?');
    this._insTok = p('INSERT INTO tokens (id, name, secret_hash, can_undo, can_edit, created, expires) VALUES (?, ?, ?, ?, ?, ?, ?)');
    this._getTok = p('SELECT * FROM tokens WHERE id = ?');
    this._listTok = p('SELECT * FROM tokens ORDER BY created DESC');
    this._delTok = p('DELETE FROM tokens WHERE id = ?');
  }

  getJSON(key, fallback) {
    const row = this._get.get(key);
    if (!row) return fallback;
    try { return JSON.parse(row.value); } catch { return fallback; }
  }
  setJSON(key, value) { this._set.run(key, JSON.stringify(value)); }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); this.db.exec('COMMIT'); return r; }
    catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  addHistory(type, before, after, actor, limit) {
    this._insHist.run(Date.now(), type, before, after, actor || '');
    this._trimHist.run(limit);
  }
  lastHistory() { return this._lastHist.get() || null; }
  deleteHistory(id) { this._delHist.run(id); }
  listHistory(n) { return this._listHist.all(n).map((r) => ({ ...r })); }
  clearHistory() { this.db.exec('DELETE FROM history'); }

  // --- Tokens de moderador (solo se guarda el hash del secreto) ---
  insertToken(t) { this._insTok.run(t.id, t.name, t.secretHash, t.canUndo ? 1 : 0, t.canEdit ? 1 : 0, t.created, t.expires || 0); }
  _tok(r) { return r && { id: r.id, name: r.name, secretHash: r.secret_hash, canUndo: !!r.can_undo, canEdit: !!r.can_edit, created: r.created, expires: r.expires }; }
  getToken(id) { return this._tok(this._getTok.get(id)); }
  listTokens() { return this._listTok.all().map((r) => this._tok(r)); }
  deleteToken(id) { this._delTok.run(id); }
  close() { this.db.close(); }
}

module.exports = { Database };
