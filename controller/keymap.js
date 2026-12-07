'use strict';
/**
 * Convierte un KeyboardEvent en un "accelerator" de Electron.
 * Se usa event.code (tecla física) para letras, números, F-teclas, teclado
 * numérico y teclas especiales, y event.key para los símbolos, porque su
 * posición cambia entre distribuciones (en un teclado español, "+" y "-"
 * están en sitios distintos que en uno US).
 */
window.KeyMap = (() => {
  const SPECIAL = {
    Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
    Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    PrintScreen: 'PrintScreen', ScrollLock: 'Scrolllock', NumLock: 'Numlock',
    NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult',
    NumpadDivide: 'numdiv', NumpadDecimal: 'numdec', NumpadEnter: 'Enter'
  };
  const SYMBOLS = { '+': 'Plus', '-': 'Minus', ',': ',', '.': '.', '/': '/', ';': ';', "'": "'", '[': '[', ']': ']', '\\': '\\', '=': '=', '`': '`' };
  const MODS = ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'];

  function fromEvent(e) {
    if (MODS.includes(e.key)) return { pending: true };
    if (e.getModifierState && e.getModifierState('AltGraph')) {
      return { error: 'AltGr no es compatible con atajos globales de Windows (por eso "}" o "{" no se pueden registrar). Usa otra tecla.' };
    }
    const mods = [];
    if (e.ctrlKey) mods.push('Ctrl');
    if (e.altKey) mods.push('Alt');
    if (e.shiftKey) mods.push('Shift');
    if (e.metaKey) mods.push('Super');

    let key = null;
    const c = e.code;
    if (/^Key[A-Z]$/.test(c)) key = c.slice(3);
    else if (/^Digit[0-9]$/.test(c)) key = c.slice(5);
    else if (/^F([1-9]|1[0-9]|2[0-4])$/.test(c)) key = c;
    else if (/^Numpad[0-9]$/.test(c)) key = 'num' + c.slice(6);
    else if (SPECIAL[c]) key = SPECIAL[c];
    else if (SYMBOLS[e.key]) key = SYMBOLS[e.key];
    if (!key) return { error: 'Esa tecla no se puede usar como atajo global.' };
    return { accelerator: [...mods, key].join('+') };
  }

  /** Texto legible para mostrar en la interfaz. */
  function pretty(acc) {
    if (!acc) return '—';
    return acc.split('+').map((p, i, arr) => {
      if (p === '' ) return '+';               // "Ctrl++" (no se genera, por seguridad)
      const m = { Plus: '+', Minus: '−', numadd: 'NUM +', numsub: 'NUM −', nummult: 'NUM ×', numdiv: 'NUM ÷', numdec: 'NUM .', Up: '↑', Down: '↓', Left: '←', Right: '→' };
      if (m[p]) return m[p];
      if (/^num[0-9]$/.test(p)) return 'NUM ' + p.slice(3);
      return p;
    }).join(' + ');
  }
  const NUMPAD = { NumpadAdd: 'NUM +', NumpadSubtract: 'NUM −', NumpadMultiply: 'NUM ×', NumpadDivide: 'NUM ÷', NumpadDecimal: 'NUM .', NumpadEnter: 'NUM ↵' };
  /** Etiqueta para mostrar la tecla pulsada (con AltGr muestra el carácter resultante, p. ej. "}"). */
  function label(e) {
    let k;
    if (NUMPAD[e.code]) k = NUMPAD[e.code];
    else if (/^Numpad[0-9]$/.test(e.code)) k = 'NUM ' + e.code.slice(6);
    else if (e.key && e.key.length === 1) k = e.key === ' ' ? 'Space' : e.key.toUpperCase();
    else k = ({ ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' })[e.key] || e.key || e.code;
    const altGr = e.getModifierState && e.getModifierState('AltGraph');
    if (altGr || (e.ctrlKey && e.altKey && e.key && e.key.length === 1)) return k;   // AltGr: el carácter ya lo incluye
    const mods = [];
    if (e.ctrlKey) mods.push('Ctrl'); if (e.altKey) mods.push('Alt');
    if (e.shiftKey && !(e.key && e.key.length === 1 && !/[A-Za-z0-9]/.test(e.key))) mods.push('Shift');
    if (e.metaKey) mods.push('Win');
    return [...mods, k].join(' + ');
  }
  return { fromEvent, pretty, label };
})();
