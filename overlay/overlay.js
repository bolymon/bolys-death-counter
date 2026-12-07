'use strict';
// Cliente WebSocket de solo lectura con reconexión automática.
(() => {
  const $ = (id) => document.getElementById(id);
  const wrap = $('wrap'), countEl = $('count'), glow = $('glow');
  let last = null, retry = 0, animations = true;

  function applySettings(o) {
    const r = document.documentElement.style;
    r.setProperty('--num', o.numberColor); r.setProperty('--accent', o.accentColor);
    r.setProperty('--num-size', o.numberSize + 'px'); r.setProperty('--title-size', o.titleSize + 'px');
    r.setProperty('--flex-align', { left: 'flex-start', center: 'center', right: 'flex-end' }[o.align] || 'center');
    $('title').textContent = o.title;
    $('title').style.display = $('bar').style.display = o.title ? '' : 'none';
    $('live').classList.toggle('off', !o.showLive);
    animations = o.animations;
    document.body.classList.toggle('no-anim', !animations);
  }
  function play(cls, withGlow) {
    countEl.classList.remove('pop', 'fade'); glow.classList.remove('on');
    void countEl.offsetWidth;                     // reinicia la animación
    countEl.classList.add(cls); if (withGlow) glow.classList.add('on');
  }
  function setCount(n) {
    if (last !== null && n !== last && animations) n > last ? play('pop', true) : play('fade', false);
    last = n; countEl.textContent = n; wrap.classList.remove('hidden');
  }

  function connect() {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onopen = () => { retry = 0; };
    ws.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type === 'c') setCount(m.n);                       // solo cambió el número
      else if (m.type === 'state') { applySettings(m.overlay); setCount(m.count); }
    };
    ws.onclose = () => setTimeout(connect, Math.min(3000, 400 * 2 ** retry++));
    ws.onerror = () => ws.close();
  }
  connect();
})();
