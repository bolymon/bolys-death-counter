'use strict';
(() => {
  const api = window.deathCounter;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  let state = null, remote = null, engine = 'hook';
  let hkStatus = {}, overlayClients = 0, admin = null;
  let capturing = null, lastLabel = null, audioCtx = null;
  let histSig = '', settingsSig = '';

  /* ---------- utilidades ---------- */
  const get = (o, p) => p.split('.').reduce((a, k) => (a ? a[k] : undefined), o);
  const nest = (p, v) => p.split('.').reverse().reduce((acc, k) => ({ [k]: acc }), v);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 2800);
  }
  function confirmModal(text) {
    return new Promise((resolve) => {
      $('#modalText').textContent = text; $('#modal').hidden = false;
      const done = (v) => { $('#modal').hidden = true; $('#modalOk').onclick = $('#modalCancel').onclick = null; resolve(v); };
      $('#modalOk').onclick = () => done(true); $('#modalCancel').onclick = () => done(false);
      $('#modalCancel').focus();
    });
  }
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const fmtDate = (ts) => new Date(ts).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });
  const guard = (p) => p.catch((e) => toast(String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')));

  /* ---------- render principal ---------- */
  const canEdit = () => !remote || remote.perms.edit;
  const canUndo = () => !remote || remote.perms.undo;
  function renderCount(bump) {
    const c = $('#count');
    if (document.activeElement !== c) c.value = state.count;
    if (bump) { c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); }
    c.readOnly = !canEdit();
    $('#btnSub').disabled = state.count === 0;
    $('#btnUndo').disabled = !state.history.length || !canUndo();
    $('#btnEdit').disabled = !canEdit();
    $('#btnReset').disabled = !canEdit();
    $('#btnResetCounter').disabled = !!remote;
    $('#btnClearHistory').disabled = !!remote;
  }
  const OP_TEXT = { add: ['+', 'Muerte añadida'], sub: ['−', 'Muerte eliminada'], set: ['✎', 'Valor editado'], reset: ['⟲', 'Contador reiniciado'] };
  function renderHistory() {
    const sig = state.history.map((h) => h.id).join(',');
    if (sig === histSig) return; histSig = sig;
    const ul = $('#history'); ul.replaceChildren();
    if (!state.history.length) { const li = el('li'); li.appendChild(el('span', 'empty', 'Sin actividad todavía')); ul.appendChild(li); return; }
    const frag = document.createDocumentFragment();
    for (const h of state.history) {
      const [ic, txt] = OP_TEXT[h.type] || ['•', h.type];
      const li = el('li', h.type);
      const t = el('span', '', txt);
      if (h.actor) t.appendChild(el('span', 'hist-by', ' · ' + h.actor));
      li.append(el('span', 'ic', ic), t, el('span', 'val', `${h.before} → ${h.after}`), el('span', 'time', fmtTime(h.ts)));
      frag.appendChild(li);
    }
    ul.appendChild(frag);
  }
  function renderSettings() {
    const sig = JSON.stringify(state.settings);
    if (sig === settingsSig) return; settingsSig = sig;
    $$('[data-path]').forEach((inp) => {
      if (document.activeElement === inp) return;
      const v = get(state.settings, inp.dataset.path);
      if (inp.type === 'checkbox') inp.checked = !!v; else inp.value = v;
    });
    const hk = state.settings.hotkeys;
    for (const name of ['add', 'sub']) {
      const row = $(`.hk[data-hk="${name}"]`);
      if (capturing !== name) $(`[data-capture="${name}"]`, row).textContent = hk[name].label || '—';
      $(`[data-enable="${name}"]`, row).checked = hk[name].enabled;
    }
    renderHotkeyStatus();
  }
  function renderHotkeyStatus() {
    for (const name of ['add', 'sub']) {
      const e = $(`.hk[data-hk="${name}"] .hk-status`), st = hkStatus[name];
      if (!st) { e.textContent = ''; continue; }
      if (!st.enabled) { e.textContent = 'Desactivado'; e.className = 'hk-status'; }
      else if (st.registered) { e.textContent = '● Activo'; e.className = 'hk-status ok'; }
      else { e.textContent = '⚠ ' + (st.error || 'No registrado'); e.className = 'hk-status err'; }
    }
    const a = hkStatus.add, s = hkStatus.sub;
    $('#hotkeyHint').textContent = a && s ? `Atajos globales: ${a.registered ? a.label : '—'} suma · ${s.registered ? s.label : '—'} resta` : '';
    $('#engineNote').textContent = engine === 'hook'
      ? 'Motor: hook de teclado (funciona con cualquier juego en primer plano; no bloquea la tecla).'
      : 'Motor de reserva: RegisterHotKey de Windows (no admite AltGr; reserva la tecla). Instala uiohook-napi para el motor completo.';
  }
  function renderStatus() {
    const s = $('#status');
    if (remote) { s.classList.remove('off'); $('#statusText').textContent = `Moderador · ${remote.name}`; return; }
    s.classList.toggle('off', !overlayClients);
    $('#statusText').textContent = overlayClients ? `Overlay conectado${overlayClients > 1 ? ' ×' + overlayClients : ''}` : 'Overlay: sin conexión';
  }
  function renderAll(bump) { renderCount(bump); renderHistory(); renderSettings(); renderStatus(); renderMod(); }

  /* ---------- sonido (WebAudio) ---------- */
  function beep(freq, vol) {
    try {
      audioCtx = audioCtx || new AudioContext();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime;
      o.type = 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(vol * 0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g).connect(audioCtx.destination); o.start(); o.stop(t + 0.17);
    } catch { /* sin audio */ }
  }
  function playFor(op) {
    const s = state.settings.sound;
    if (!s.enabled || s.volume <= 0) return;
    if (op === 'add' && s.onAdd) beep(880, s.volume);
    if (op === 'sub' && s.onSub) beep(330, s.volume);
  }

  /* ---------- eventos del proceso principal ---------- */
  api.onState(({ op, state: s, remote: r }) => {
    const changed = !state || s.count !== state.count;
    state = s; remote = r;
    renderAll(changed);
    if (op === 'add' || op === 'sub') playFor(op);
  });
  api.onHotkeys((st) => { hkStatus = st; renderHotkeyStatus(); });
  api.onClients((n) => { overlayClients = n; renderStatus(); });
  api.onAdmin((snap) => { admin = snap; if (isTab('admin')) renderAdmin(); });
  api.onModStatus((st) => { modStatus = st; renderMod(); });
  api.onRemoteError((code) => toast({ forbidden: 'No tienes permiso para eso', rate: 'Vas demasiado rápido', bad: 'Acción no válida' }[code] || 'Error remoto'));

  /* ---------- botones principales ---------- */
  $('#btnAdd').onclick = () => guard(api.add());
  $('#btnSub').onclick = () => guard(api.sub());
  $('#btnUndo').onclick = () => guard(api.undo());
  $('#btnEdit').onclick = () => { const c = $('#count'); c.focus(); c.select(); };
  async function doReset() { if (await confirmModal('¿Reiniciar el contador a 0? Podrás deshacerlo con UNDO.')) guard(api.reset()); }
  $('#btnReset').onclick = doReset;
  $('#btnResetCounter').onclick = doReset;

  const countEl = $('#count');
  countEl.addEventListener('input', () => { countEl.value = countEl.value.replace(/\D/g, ''); });
  countEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') countEl.blur();
    if (e.key === 'Escape') { countEl.value = state.count; countEl.blur(); }
  });
  countEl.addEventListener('blur', async () => {
    const v = countEl.value === '' ? state.count : parseInt(countEl.value, 10);
    if (canEdit() && v !== state.count) await guard(api.set(v));
    countEl.value = state.count;
  });

  /* ---------- panel de ajustes y pestañas ---------- */
  const panel = $('#panel');
  const isTab = (n) => $(`.tab[data-tab="${n}"]`).classList.contains('active');
  function openPanel(o) {
    panel.classList.toggle('open', o); panel.setAttribute('aria-hidden', String(!o));
    if (!o) cancelCapture(); else if (isTab('admin')) loadAdmin();
  }
  $('#btnSettings').onclick = () => openPanel(!panel.classList.contains('open'));
  $('#btnBack').onclick = () => openPanel(false);
  $$('.tab').forEach((t) => t.addEventListener('click', () => {
    $$('.tab').forEach((x) => x.classList.toggle('active', x === t));
    $$('.tabpane').forEach((p) => { p.hidden = p.dataset.pane !== t.dataset.tab; });
    if (t.dataset.tab === 'admin') loadAdmin();
  }));
  $('#btnCopyUrl').onclick = async () => { await api.copyText($('#overlayUrl').value); toast('URL copiada'); };

  $$('[data-path]').forEach((inp) => {
    const save = () => {
      const v = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? Number(inp.value) : inp.value;
      guard(api.updateSettings(nest(inp.dataset.path, v)));
    };
    inp.addEventListener(['text', 'range', 'color'].includes(inp.type) ? 'input' : 'change', save);
  });
  $('#btnClearHistory').onclick = async () => { if (await confirmModal('¿Borrar todo el historial?')) guard(api.clearHistory()); };
  $('#btnDefaults').onclick = async () => { if (await confirmModal('¿Restaurar personalización, sonido y atajos?')) { await guard(api.resetSettings()); toast('Configuración restaurada'); } };

  /* ---------- atajos: activar y capturar ---------- */
  $$('[data-enable]').forEach((cb) => cb.addEventListener('change', async () => {
    hkStatus = await api.setHotkey(cb.dataset.enable, { enabled: cb.checked }); renderHotkeyStatus();
  }));
  $$('[data-capture]').forEach((btn) => btn.addEventListener('click', () => startCapture(btn.dataset.capture)));

  const MODKEYS = ['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'];
  function endCaptureUI() {
    window.removeEventListener('keydown', onCaptureKey, true);
    if (capturing) $(`[data-capture="${capturing}"]`).classList.remove('capturing');
    capturing = null; settingsSig = ''; if (state) renderSettings();
  }
  function cancelCapture() {
    if (!capturing) return;
    if (engine === 'hook') api.cancelCapture(); else api.resumeHotkeys();
    endCaptureUI();
  }
  async function startCapture(name) {
    if (capturing) cancelCapture();
    capturing = name; lastLabel = null;
    const btn = $(`[data-capture="${name}"]`);
    btn.classList.add('capturing'); btn.textContent = 'Pulsa una tecla…';
    window.addEventListener('keydown', onCaptureKey, true);
    if (engine === 'hook') {
      try {
        const b = await api.captureHotkey(name);
        if (capturing !== name) return;
        await sleep(90);                                   // deja llegar la pulsación al renderer para la etiqueta
        const label = lastLabel || `Tecla ${b.keycode}`;
        endCaptureUI();
        hkStatus = await api.setHotkey(name, { ...b, label, accelerator: '', enabled: true });
        renderHotkeyStatus();
        toast(hkStatus[name].registered ? `Atajo guardado: ${label}` : (hkStatus[name].error || 'No se pudo registrar'));
      } catch { if (capturing === name) endCaptureUI(); }
    } else {
      await api.suspendHotkeys();
    }
  }
  async function onCaptureKey(e) {
    e.preventDefault(); e.stopPropagation();
    if (e.key === 'Escape') return cancelCapture();
    if (!MODKEYS.includes(e.key)) lastLabel = KeyMap.label(e);
    if (engine === 'hook') return;                         // el motor hook recibe la tecla por su cuenta
    const r = KeyMap.fromEvent(e);                          // motor de reserva
    if (r.pending) return;
    if (r.error) return toast(r.error);
    const name = capturing; endCaptureUI();
    await api.setHotkey(name, { accelerator: r.accelerator, label: KeyMap.pretty(r.accelerator), keycode: 0, enabled: true });
    hkStatus = await api.resumeHotkeys(); renderHotkeyStatus();
    toast(hkStatus[name].registered ? `Atajo guardado: ${KeyMap.pretty(r.accelerator)}` : (hkStatus[name].error || 'No se pudo registrar'));
  }

  /* ---------- ADMIN: moderadores ---------- */
  async function loadAdmin() { admin = await guard(api.adminGet()); if (admin) renderAdmin(); }
  function renderAdmin() {
    const a = admin; if (!a) return;
    $('#remoteEnabled').checked = a.enabled;
    if (document.activeElement !== $('#publicHost')) $('#publicHost').value = a.publicHost;
    $('#portNote').textContent = `Puerto: ${a.port}${a.enabled ? '' : ' · control remoto desactivado'}`;
    $('#overlayUrl').value = `http://localhost:${a.port}/overlay`;
    $('#addrList').replaceChildren(...a.addresses.map((x) => { const o = el('option'); o.value = x.address; o.label = x.name; return o; }));
    const ul = $('#tokenList'); ul.replaceChildren();
    if (!a.tokens.length) { const li = el('li', 'note', 'Aún no hay invitaciones.'); ul.appendChild(li); return; }
    for (const t of a.tokens) {
      const li = el('li', 'tok');
      const nm = el('div', 'nm'); nm.append(el('span', 'dot' + (t.online.length ? ' on' : '')), document.createTextNode(t.name));
      const btns = el('div', 'btns');
      for (const c of t.online) {
        const k = el('button', 'ghost', 'Expulsar'); k.title = c.ip; k.onclick = () => guard(api.adminKick(c.connId)); btns.appendChild(k);
      }
      const r = el('button', 'ghost danger', 'Revocar');
      r.onclick = async () => { if (await confirmModal(`¿Revocar la invitación de "${t.name}"? Se desconectará al instante.`)) guard(api.adminRevoke(t.id)); };
      btns.appendChild(r);
      const perms = ['+1/−1', t.canUndo && 'deshacer', t.canEdit && 'editar/reset'].filter(Boolean).join(', ');
      const exp = t.expires ? `caduca ${fmtDate(t.expires)}` : 'sin caducidad';
      const live = t.online.length ? ` · ${t.online.map((c) => `${c.ip} (${c.actions} acciones)`).join(', ')}` : ' · desconectado';
      li.append(nm, btns, el('div', 'meta', `${perms} · ${exp}${live}`));
      ul.appendChild(li);
    }
  }
  $('#remoteEnabled').addEventListener('change', async (e) => {
    const on = e.target.checked;
    admin = await guard(api.adminSetEnabled(on)) || admin; renderAdmin();
    toast(on ? 'Control remoto activado' : 'Control remoto desactivado');
  });
  $('#publicHost').addEventListener('change', async (e) => { admin = await guard(api.adminSetHost(e.target.value.trim())) || admin; renderAdmin(); });
  $('#btnCreateToken').onclick = async () => {
    const r = await guard(api.adminCreateToken({
      name: $('#tokName').value, canUndo: $('#tokUndo').checked, canEdit: $('#tokEdit').checked, ttlHours: Number($('#tokTtl').value)
    }));
    if (!r) return;
    $('#inviteCode').value = r.invite; $('#inviteBox').hidden = false; $('#tokName').value = '';
    if (!r.enabled) toast('Invitación creada, pero el control remoto está desactivado');
    loadAdmin();
  };
  $('#btnCopyInvite').onclick = async () => { await api.copyText($('#inviteCode').value); toast('Invitación copiada'); };

  /* ---------- MODERADOR: conectarse ---------- */
  let modStatus = { state: 'disconnected' };
  function renderMod() {
    const info = $('#modInfo'), st = modStatus.state, connected = !!remote;
    $('#modForm').hidden = st === 'connected' || st === 'connecting';
    $('#btnModDisconnect').hidden = st === 'disconnected';
    $('#btnModConnect').disabled = false;
    info.className = 'modinfo';
    if (connected) {
      info.classList.add('ok');
      info.textContent = `Conectado como "${remote.name}" a ${remote.host}. Permisos: +1/−1${remote.perms.undo ? ', deshacer' : ''}${remote.perms.edit ? ', editar/reset' : ''}.`;
    } else if (st === 'connecting') info.textContent = modStatus.message || 'Conectando…';
    else if (st === 'error') { info.classList.add('err'); info.textContent = modStatus.message || 'Error de conexión'; }
    else info.textContent = '';
  }
  $('#btnModConnect').onclick = async () => {
    const code = $('#modInvite').value.trim();
    if (!code) return toast('Pega el código de invitación');
    await guard(api.modConnect(code));
  };
  $('#modInvite').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#btnModConnect').click(); });
  $('#btnModDisconnect').onclick = async () => { await guard(api.modDisconnect()); modStatus = { state: 'disconnected' }; renderMod(); $('#modInvite').value = ''; };

  /* ---------- arranque ---------- */
  (async () => {
    const [info, s] = await Promise.all([api.getInfo(), api.getState()]);
    state = s.state; remote = s.remote; hkStatus = info.hotkeys; engine = info.engine; overlayClients = info.clients;
    $('#overlayUrl').value = info.overlayUrl;
    renderAll(false);
  })();
})();
