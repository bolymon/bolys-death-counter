'use strict';
// Constantes compartidas entre main, servidor y pruebas.
module.exports = {
  DEFAULT_PORT: 3000,
  LOCAL_HOST: '127.0.0.1',
  REMOTE_HOST: '0.0.0.0',
  HISTORY_LIMIT: 200,
  HISTORY_VISIBLE: 8,
  MAX_COUNT: 999999999,
  MAX_NAME: 32,
  MAX_TOKENS: 20,
  MAX_REMOTE_CONNS: 30,
  MAX_OVERLAY_CLIENTS: 20,
  AUTH_TIMEOUT_MS: 5000,
  AUTH_MAX_FAILS: 5,
  AUTH_BLOCK_MS: 5 * 60 * 1000,
  RATE_BURST: 10,
  RATE_PER_SEC: 8,
  OPS: Object.freeze({ ADD: 'add', SUB: 'sub', SET: 'set', RESET: 'reset', UNDO: 'undo' })
};
