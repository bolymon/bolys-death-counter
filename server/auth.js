'use strict';
/**
 * Tokens de moderador y autenticación por desafío (challenge-response):
 * el secreto NUNCA viaja por la red; el cliente demuestra que lo conoce con
 * HMAC-SHA256(sha256(secreto), nonce). El servidor solo guarda sha256(secreto).
 */
const crypto = require('crypto');
const { MAX_NAME } = require('../shared/constants');

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (keyHex, msg) => crypto.createHmac('sha256', Buffer.from(keyHex, 'hex')).update(msg).digest('hex');
const DUMMY_HASH = sha256('dummy');

function createToken() {
  const id = crypto.randomBytes(6).toString('hex');                 // 12 hex
  const secret = crypto.randomBytes(24).toString('base64url');      // 32 chars
  return { id, secret, token: `${id}.${secret}`, secretHash: sha256(secret) };
}
function parseToken(t) {
  const m = /^([0-9a-f]{12})\.([A-Za-z0-9_-]{32})$/.exec(String(t || '').trim());
  return m ? { id: m[1], secret: m[2] } : null;
}
const makeProof = (secret, nonce) => hmac(sha256(secret), nonce);
function verifyProof(storedHash, nonce, proof) {
  const exp = Buffer.from(hmac(storedHash || DUMMY_HASH, nonce), 'hex');
  if (typeof proof !== 'string' || !/^[0-9a-f]{64}$/.test(proof)) return false;
  return crypto.timingSafeEqual(Buffer.from(proof, 'hex'), exp);
}
const sanitizeName = (n) => String(n || '').replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, MAX_NAME);

/** Invitación: dc://host:puerto/id.secreto */
function buildInvite(host, port, token) { return `dc://${host}:${port}/${token}`; }
function parseInvite(s) {
  const m = /^dc:\/\/([A-Za-z0-9.\-]{1,100}):(\d{1,5})\/([0-9a-f]{12}\.[A-Za-z0-9_-]{32})$/.exec(String(s || '').trim());
  if (!m) return null;
  const port = parseInt(m[2], 10);
  if (port < 1 || port > 65535) return null;
  return { host: m[1], port, ...parseToken(m[3]) };
}

module.exports = { createToken, parseToken, makeProof, verifyProof, sanitizeName, buildInvite, parseInvite };
