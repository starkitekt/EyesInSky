'use strict';
// Passwords (scrypt), signed session cookie (HMAC-SHA256) and the built-in first mission lead.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dataDir = require('./datadir');
const db = require('./db');

const COOKIE = 'eis_session';
const TTL = 12 * 3600; // seconds
const ADMIN_ID = 'admin';
const N = 16384, R = 8, P = 1, KEYLEN = 64;

class ConfigError extends Error {}

const scrypt = (pw, salt, len, opts) => new Promise((ok, no) =>
  crypto.scrypt(pw, salt, len, opts, (e, k) => (e ? no(e) : ok(k))));

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64url'), key.toString('base64url')].join('$');
}
async function verifyPassword(password, stored) {
  const [alg, n, r, p, salt, hash] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = await scrypt(password, Buffer.from(salt, 'base64url'), want.length, { N: +n, r: +r, p: +p });
  return crypto.timingSafeEqual(got, want);
}
// constant-time string compare, whatever the lengths
function safeEqual(a, b) {
  const h = v => crypto.createHash('sha256').update(String(v)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

let localSecret = null;
function secret() {
  const env = process.env.SESSION_SECRET;
  if (process.env.VERCEL) {
    if (!env || env.length < 32) throw new ConfigError('Sign-in is not configured: set SESSION_SECRET (at least 32 characters) on the server.');
    return env;
  }
  if (env) return env;
  if (localSecret) return localSecret;
  const file = path.join(dataDir(), 'session-secret');
  fs.mkdirSync(dataDir(), { recursive: true });
  try { fs.writeFileSync(file, crypto.randomBytes(32).toString('base64url'), { flag: 'wx', mode: 0o600 }); }
  catch (e) { if (e.code !== 'EEXIST') throw e; }
  localSecret = fs.readFileSync(file, 'utf8').trim();
  if (localSecret.length < 32) throw new ConfigError('The file .data/session-secret is damaged; delete it and retry.');
  return localSecret;
}
const mac = text => crypto.createHmac('sha256', secret()).update(text).digest('base64url');

function admin() {
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase(), password = process.env.ADMIN_PASSWORD;
  if (!email || !password) return null;
  return { id: ADMIN_ID, email, name: process.env.ADMIN_NAME || 'Mission lead', role: 'lead', status: 'active' };
}
// changes when the password changes, which ends older sessions
const stamp = user => mac('stamp:' + user.id + ':' + (user.id === ADMIN_ID ? user.email + ':' + process.env.ADMIN_PASSWORD : user.passwordHash)).slice(0, 16);

const publicUser = u => ({ id: u.id, email: u.email, name: u.name, role: u.role, status: u.status });

function signToken(user, now = Date.now()) {
  const body = Buffer.from(JSON.stringify({ sub: user.id, st: stamp(user), exp: Math.floor(now / 1000) + TTL })).toString('base64url');
  return body + '.' + mac(body);
}
function readToken(token, now = Date.now()) {
  const [body, sig, extra] = String(token || '').split('.');
  if (!body || !sig || extra !== undefined || !safeEqual(sig, mac(body))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    return p && typeof p.sub === 'string' && p.exp * 1000 > now ? p : null;
  } catch { return null; }
}

const isHttps = req => !!process.env.VERCEL || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' || !!(req.socket && req.socket.encrypted);
const cookie = (req, value, age) => `${COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${isHttps(req) ? '; Secure' : ''}`;
const startSession = (req, res, user) => res.setHeader('Set-Cookie', cookie(req, signToken(user), TTL));
const endSession = (req, res) => res.setHeader('Set-Cookie', cookie(req, '', 0));

// The signed-in user, or null. The account is looked up again on every request.
async function currentUser(req) {
  const found = String(req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(COOKIE + '='));
  const token = found && found.slice(COOKIE.length + 1);
  if (!token) return null;
  const p = readToken(token);
  if (!p) return null;
  const user = p.sub === ADMIN_ID ? admin() : await db.getUser(p.sub);
  if (!user || user.status !== 'active' || !safeEqual(p.st, stamp(user))) return null;
  return publicUser(user);
}

// Email verification links carry the whole sign-up, encrypted (AES-256-GCM), so no user exists until the click.
const VERIFY_TTL = 24 * 3600 * 1000;
const verifyKey = () => crypto.createHmac('sha256', secret()).update('verify-email').digest();

function sealSignup({ email, name, role, passwordHash }, now = Date.now()) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', verifyKey(), iv);
  const data = Buffer.concat([c.update(JSON.stringify({ email, name, role, passwordHash, exp: now + VERIFY_TTL }), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), data]).toString('base64url');
}
// the sign-up, or null if the token is altered or expired
function openSignup(token, now = Date.now()) {
  const raw = Buffer.from(String(token || ''), 'base64url'), key = verifyKey();
  if (raw.length <= 28) return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 });
    d.setAuthTag(raw.subarray(12, 28));
    const p = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8'));
    return p.exp > now ? p : null;
  } catch { return null; }
}

let dummy = null;
// { user } when email and password match (any status), else null. Unknown emails cost the same time.
async function checkLogin(email, password) {
  const a = admin();
  const lead = !!a && email === a.email;
  const user = lead ? null : await db.findUserByEmail(email);
  if (!user) {
    dummy = dummy || await hashPassword(crypto.randomBytes(16).toString('hex'));
    await verifyPassword(password, dummy); // the lead's email costs the same time as any other
    return lead && safeEqual(password, process.env.ADMIN_PASSWORD) ? { user: a } : null;
  }
  return (await verifyPassword(password, user.passwordHash)) ? { user } : null;
}

module.exports = { COOKIE, TTL, ConfigError, hashPassword, verifyPassword, signToken, readToken, sealSignup, openSignup, secret,
  admin, publicUser, startSession, endSession, currentUser, checkLogin };
