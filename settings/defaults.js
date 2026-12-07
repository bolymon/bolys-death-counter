'use strict';
// Configuración por defecto + utilidades de fusión/validación.
const SCHEMA = 2;
const DEFAULTS = {
  schema: SCHEMA,
  overlay: {
    numberColor: '#ffffff', accentColor: '#e5383b',
    numberSize: 160, titleSize: 28, title: 'DEATHS',
    align: 'center', showLive: true, animations: true
  },
  sound: { enabled: false, onAdd: true, onSub: true, volume: 0.5 },
  // Cada atajo guarda la TECLA FÍSICA (keycode) + modificadores: no depende del idioma del teclado.
  // Por defecto: teclado numérico + y − (existen en cualquier distribución).
  hotkeys: {
    add: { enabled: true, keycode: 78, ctrl: false, alt: false, shift: false, meta: false, label: 'NUM +', accelerator: 'numadd' },
    sub: { enabled: true, keycode: 74, ctrl: false, alt: false, shift: false, meta: false, label: 'NUM −', accelerator: 'numsub' }
  },
  remote: { enabled: false, publicHost: '' }
};

const clone = (o) => JSON.parse(JSON.stringify(o));

/** Fusiona `patch` sobre `base` solo con claves conocidas y tipos coincidentes (sin prototype pollution). */
function merge(base, patch) {
  const out = clone(base);
  if (!patch || typeof patch !== 'object') return out;
  for (const k of Object.keys(out)) {
    if (!Object.prototype.hasOwnProperty.call(patch, k)) continue;
    if (out[k] && typeof out[k] === 'object') out[k] = merge(out[k], patch[k]);
    else if (typeof patch[k] === typeof out[k]) out[k] = patch[k];
  }
  return out;
}

const clean = (s, n) => String(s).replace(/[\u0000-\u001f\u007f<>]/g, '').slice(0, n);

function sanitize(s) {
  const o = s.overlay, hex = /^#[0-9a-fA-F]{6}$/;
  o.numberSize = Math.min(400, Math.max(40, Math.round(o.numberSize) || 160));
  o.titleSize = Math.min(120, Math.max(10, Math.round(o.titleSize) || 28));
  o.title = clean(o.title, 40);
  if (!['left', 'center', 'right'].includes(o.align)) o.align = 'center';
  if (!hex.test(o.numberColor)) o.numberColor = DEFAULTS.overlay.numberColor;
  if (!hex.test(o.accentColor)) o.accentColor = DEFAULTS.overlay.accentColor;
  s.sound.volume = Math.min(1, Math.max(0, Number(s.sound.volume) || 0));
  for (const h of Object.values(s.hotkeys)) {
    h.keycode = Math.min(65535, Math.max(0, Math.round(h.keycode) || 0));
    h.label = clean(h.label, 20); h.accelerator = clean(h.accelerator, 40);
  }
  s.remote.publicHost = /^[A-Za-z0-9.\-]{0,100}$/.test(s.remote.publicHost) ? s.remote.publicHost : '';
  return s;
}

module.exports = { DEFAULTS, SCHEMA, clone, merge, sanitize, clean };
