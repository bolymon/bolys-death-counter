'use strict';
/**
 * Atajos globales. Dos motores:
 *  1) "hook" (preferido): hook de teclado de bajo nivel (uiohook-napi). Funciona con cualquier
 *     ventana en primer plano, guarda la TECLA FÍSICA + modificadores (independiente del idioma
 *     del teclado, admite AltGr como "}") y NO bloquea la tecla para otros programas.
 *     Privacidad: solo se compara cada pulsación con los atajos configurados; nada se guarda
 *     ni se registra, excepto mientras el usuario captura un atajo nuevo.
 *  2) "shortcut" (reserva si uiohook no carga): Electron globalShortcut (RegisterHotKey).
 */
const { globalShortcut, app } = require('electron');
const fs = require('fs');
const path = require('path');

function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}`;
  console.log('[hotkeys]', msg);
  try { fs.appendFileSync(path.join(app.getPath('userData'), 'hotkeys.log'), line + '\n'); } catch { /* sin log */ }
}

// Teclas modificadoras (códigos libuiohook): Ctrl, CtrlDcha, Alt, AltGr/AltDcha, Shift, ShiftDcha, Win, WinDcha
const MODIFIERS = new Set([29, 3613, 56, 3640, 42, 54, 3675, 3676]);

class HotkeyManager {
  constructor(actions) {
    this.actions = actions; this.status = {}; this.engine = 'none';
    this.bindings = []; this.keycodes = new Set(); this.down = new Set(); this.pendingCapture = null; this.uio = null;
  }

  start() {
    try {
      const { uIOhook } = require('uiohook-napi');
      uIOhook.on('keydown', (e) => this._onDown(e));
      uIOhook.on('keyup', (e) => this.down.delete(e.keycode));
      uIOhook.start();
      this.uio = uIOhook; this.engine = 'hook';
    } catch (e) {
      log('uiohook-napi no disponible, uso globalShortcut: ' + (e && e.message));
      this.engine = 'shortcut';
    }
    log('motor de atajos: ' + this.engine);
    return this.engine;
  }

  _onDown(e) {
    const cap = this.pendingCapture;
    if (cap) {                                   // modo captura: la primera tecla no modificadora
      if (MODIFIERS.has(e.keycode)) return;
      this.pendingCapture = null; clearTimeout(cap.timer);
      cap.resolve({ keycode: e.keycode, ctrl: !!e.ctrlKey, alt: !!e.altKey, shift: !!e.shiftKey, meta: !!e.metaKey });
      return;
    }
    if (!this.keycodes.has(e.keycode) || this.down.has(e.keycode)) return;   // camino rápido
    this.down.add(e.keycode);                                                // una acción por pulsación
    const ctrl = !!e.ctrlKey, alt = !!e.altKey, shift = !!e.shiftKey, meta = !!e.metaKey;
    for (const b of this.bindings) {
      if (b.keycode === e.keycode && b.ctrl === ctrl && b.alt === alt && b.shift === shift && b.meta === meta) {
        try { b.action(); } catch (err) { log('error en acción: ' + err.message); }
      }
    }
  }

  /** Espera la siguiente pulsación (solo motor hook). */
  captureNext(timeoutMs = 15000) {
    if (this.engine !== 'hook') return Promise.reject(new Error('unsupported'));
    this.cancelCapture();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pendingCapture = null; reject(new Error('timeout')); }, timeoutMs);
      this.pendingCapture = { resolve, reject, timer };
    });
  }
  cancelCapture() {
    const c = this.pendingCapture; if (!c) return;
    this.pendingCapture = null; clearTimeout(c.timer); c.reject(new Error('cancelled'));
  }

  apply(hotkeys) {
    this.status = {};
    return this.engine === 'hook' ? this._applyHook(hotkeys) : this._applyShortcut(hotkeys);
  }

  _applyHook(hotkeys) {
    const used = new Map(); this.bindings = [];
    for (const name of Object.keys(this.actions)) {
      const h = hotkeys[name];
      const st = { enabled: h.enabled, registered: false, error: null, label: h.label };
      this.status[name] = st;
      if (!h.enabled) continue;
      if (!h.keycode) { st.error = 'Sin tecla asignada'; continue; }
      const key = [h.keycode, +h.ctrl, +h.alt, +h.shift, +h.meta].join('-');
      if (used.has(key)) { st.error = `Conflicto: la misma tecla ya está asignada a "${used.get(key)}"`; continue; }
      used.set(key, name); st.registered = true;
      this.bindings.push({ keycode: h.keycode, ctrl: h.ctrl, alt: h.alt, shift: h.shift, meta: h.meta, action: this.actions[name] });
    }
    this.keycodes = new Set(this.bindings.map((b) => b.keycode));
    return this.status;
  }

  _applyShortcut(hotkeys) {
    globalShortcut.unregisterAll();
    const used = new Map();
    for (const name of Object.keys(this.actions)) {
      const h = hotkeys[name];
      const st = { enabled: h.enabled, registered: false, error: null, label: h.label };
      this.status[name] = st;
      if (!h.enabled) continue;
      if (!h.accelerator) { st.error = 'Sin tecla asignada'; continue; }
      const key = h.accelerator.toLowerCase();
      if (used.has(key)) { st.error = `Conflicto: la misma tecla ya está asignada a "${used.get(key)}"`; continue; }
      try {
        const ok = globalShortcut.register(h.accelerator, () => this.actions[name]());
        const reg = ok && globalShortcut.isRegistered(h.accelerator);
        log(`${name}: register("${h.accelerator}") -> ${ok}`);
        if (reg) { st.registered = true; used.set(key, name); } else st.error = 'Windows no permitió registrar esta tecla (¿otra aplicación la tiene reservada?)';
      } catch (e) { st.error = 'Tecla no válida para un atajo global'; }
    }
    return this.status;
  }

  suspend() { if (this.engine === 'shortcut') globalShortcut.unregisterAll(); }
  dispose() {
    this.cancelCapture();
    try { globalShortcut.unregisterAll(); if (this.uio) this.uio.stop(); } catch { /* cierre */ }
  }
}

module.exports = { HotkeyManager };
