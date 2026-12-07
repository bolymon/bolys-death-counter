'use strict';
/**
 * Servidor local HTTP + WebSocket.
 *  /overlay, /overlay.css, /overlay.js : overlay para OBS (solo GET)
 *  /ws          : overlay, SOLO LECTURA (lo que envíe el cliente se ignora)
 *  /ws-control  : moderadores (token obligatorio, sin cabecera Origin => los navegadores quedan fuera)
 * Escucha en 127.0.0.1; solo en 0.0.0.0 si el administrador activa el control remoto.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const C = require('../shared/constants');

const OVERLAY_DIR = path.join(__dirname, '..', 'overlay');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const ROUTES = { '/overlay': 'overlay.html', '/overlay/': 'overlay.html', '/overlay.css': 'overlay.css', '/overlay.js': 'overlay.js' };
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self' ws: wss:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
};
// Los ficheros del overlay son 3 y pequeños: se cargan una vez en memoria.
const FILES = {};
for (const f of new Set(Object.values(ROUTES))) FILES[f] = fs.readFileSync(path.join(OVERLAY_DIR, f));

const cleanIp = (a) => String(a || '').replace(/^::ffff:/, '');

function startServer({ counter, hub, host, port: preferred }) {
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
    const file = ROUTES[(req.url || '/').split('?')[0]];
    if (!file) { res.writeHead(404, HEADERS); return res.end('Not found'); }
    res.writeHead(200, { ...HEADERS, 'Content-Type': MIME[path.extname(file)] });
    res.end(req.method === 'HEAD' ? undefined : FILES[file]);
  });
  server.requestTimeout = 5000; server.headersTimeout = 5000;
  server.on('clientError', (_e, socket) => socket.destroy());

  const opts = { noServer: true, perMessageDeflate: false };
  const overlayWss = new WebSocketServer({ ...opts, maxPayload: 256 });
  const controlWss = new WebSocketServer({ ...opts, maxPayload: 2048 });

  server.on('upgrade', (req, socket, head) => {
    const url = (req.url || '').split('?')[0];
    if (url === '/ws') {
      if (overlayWss.clients.size >= C.MAX_OVERLAY_CLIENTS) return socket.destroy();
      return overlayWss.handleUpgrade(req, socket, head, (ws) => overlayWss.emit('connection', ws));
    }
    if (url === '/ws-control' && hub) {
      if (req.headers.origin) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return socket.destroy(); }
      const ip = cleanIp(req.socket.remoteAddress);
      return controlWss.handleUpgrade(req, socket, head, (ws) => hub.handleConnection(ws, ip));
    }
    socket.destroy();
  });

  overlayWss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('message', () => { /* solo lectura */ });
    ws.on('error', () => {});
    ws.send(JSON.stringify(counter.getPublicState()));
    counter.emit('clients', overlayWss.clients.size);
  });
  overlayWss.on('connection', (ws) => ws.on('close', () => counter.emit('clients', overlayWss.clients.size)));

  const broadcast = (msg) => { for (const c of overlayWss.clients) if (c.readyState === 1) c.send(msg); };
  const onChange = (ev) => {
    if (!overlayWss.clients.size) return;
    if (ev.kind === 'count') broadcast(`{"type":"c","n":${ev.count}}`);       // mensaje mínimo
    else if (ev.kind === 'settings') broadcast(JSON.stringify(counter.getPublicState()));
  };
  counter.on('change', onChange);

  const heartbeat = setInterval(() => {
    for (const ws of overlayWss.clients) { if (!ws.isAlive) { ws.terminate(); continue; } ws.isAlive = false; ws.ping(); }
  }, 15000);
  heartbeat.unref();

  return new Promise((resolve, reject) => {
    let port = preferred;
    const listen = () => server.listen(port, host);
    server.on('error', (e) => {
      if (e.code === 'EADDRINUSE' && port < preferred + 20) { port++; setImmediate(listen); } else reject(e);
    });
    server.once('listening', () => resolve({
      port, host,
      overlayClients: () => overlayWss.clients.size,
      close: () => new Promise((done) => {
        clearInterval(heartbeat); counter.off('change', onChange);
        for (const c of overlayWss.clients) c.terminate();
        for (const c of controlWss.clients) c.terminate();
        overlayWss.close(); controlWss.close();
        if (server.closeAllConnections) server.closeAllConnections();
        server.close(() => done());
      })
    }));
    listen();
  });
}

module.exports = { startServer };
