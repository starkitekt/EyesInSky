'use strict';
const auth = require('../lib/auth');
const db = require('../lib/db');
const mail = require('../lib/mail');
const limiter = require('../lib/ratelimit');
const { handler, out, body } = require('../lib/http');

const WINDOW = 15 * 60 * 1000;
const perAccount = limiter(10, WINDOW), perAddress = limiter(50, WINDOW), signups = limiter(10, WINDOW);
const SIGNUP_ROLES = ['pilot', 'operator', 'crew']; // a lead is never self-registered
const BAD_LOGIN = 'Email or password not recognised.';

const address = req => String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
const text = v => (typeof v === 'string' ? v : '');
// 'pat.lee@x.test' -> 'Pat Lee'
function nameFrom(email) {
  const local = email.split('@')[0];
  const words = local.split(/[._+-]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1));
  return (words.join(' ') || local).slice(0, 80).trim();
}
// where emailed links point. On Vercel never taken from the Host header, which the sender controls.
function baseUrl(req) {
  const set = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (set) return set;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return 'https://' + process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (process.env.VERCEL) throw new auth.ConfigError('Email verification is not configured: set APP_URL on the server.');
  return 'http://' + req.headers.host;
}

async function login(req, res, b) {
  const email = text(b.email).trim().toLowerCase(), password = text(b.password);
  if (!email || !password || email.length > 254 || password.length > 200) return out(res, 400, { error: 'Enter your email and password.' });
  const ip = address(req), key = ip + ' ' + email;
  if (!perAddress.take(ip) || !perAccount.take(key)) return out(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
  auth.secret(); // fail before checking anything if sessions cannot be signed
  const found = await auth.checkLogin(email, password);
  if (!found) return out(res, 401, { error: BAD_LOGIN });
  const { user } = found;
  // only someone who knows the password learns the account status
  if (user.status === 'pending') return out(res, 403, { error: 'Your account is waiting for approval by the mission lead.' });
  if (user.status !== 'active') return out(res, 403, { error: 'This account is disabled.' });
  perAccount.clear(key);
  perAddress.refund(ip); // a whole team can share one address: only failures count
  const role = text(b.role);
  if (role && role !== user.role) return out(res, 403, { error: 'This account is not registered for that role.' });
  auth.startSession(req, res, user);
  return out(res, 200, { user: auth.publicUser(user) });
}

async function signup(req, res, b) {
  if (process.env.VERCEL && !db.connected) return out(res, 503, { error: 'Accounts open once the database is connected.' });
  const email = text(b.email).trim().toLowerCase(), password = text(b.password), role = text(b.role);
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return out(res, 400, { error: 'Enter a valid email address.' });
  const name = text(b.name).trim() || nameFrom(email);
  if (name.length > 80) return out(res, 400, { error: 'Enter your name (up to 80 characters).' });
  if (password.length < 8 || password.length > 200) return out(res, 400, { error: 'Password must be 8 to 200 characters.' });
  if (!SIGNUP_ROLES.includes(role)) return out(res, 400, { error: 'Choose pilot, operator or crew.' });
  if (!signups.take(address(req))) return out(res, 429, { error: 'Too many attempts. Try again in a few minutes.' });
  const exists = () => out(res, 409, { error: 'An account with that email already exists.' });
  const a = auth.admin();
  if (a && a.email === email) return exists();
  if (mail.configured()) {
    if (await db.findUserByEmail(email)) return exists();
    return sendVerification(req, res, { email, name, role, passwordHash: await auth.hashPassword(password) });
  }
  try {
    await db.createUser({ email, name, role, passwordHash: await auth.hashPassword(password), status: 'pending' });
  } catch (e) {
    if (e.code === 'EEXISTS') return exists();
    throw e;
  }
  return out(res, 200, { pending: true });
}

async function sendVerification(req, res, account) {
  const link = baseUrl(req) + '/api/auth?verify=' + auth.sealSignup(account);
  try {
    await mail.send({
      to: account.email,
      subject: 'Verify your email for E.I.S.',
      text: 'Open this link within 24 hours to verify your email address:\n\n' + link +
        '\n\nThe mission lead then approves the account. If you did not sign up, ignore this email.',
    });
  } catch (e) {
    console.error(e.message);
    return out(res, 502, { error: 'We could not send the verification email. Try again.' });
  }
  return out(res, 200, { verify: true });
}

// the link in the verification email
async function verify(res, token) {
  const done = ok => { res.status(302).setHeader('Location', '/?verified=' + (ok ? 1 : 0)); res.end(); };
  const p = auth.openSignup(token);
  if (!p || (process.env.VERCEL && !db.connected)) return done(false);
  const a = auth.admin();
  if (a && a.email === p.email) return done(true);
  try {
    await db.createUser({ email: p.email, name: p.name, role: p.role, passwordHash: p.passwordHash, status: 'pending' });
  } catch (e) {
    if (e.code !== 'EEXISTS') throw e;
  }
  return done(true);
}

module.exports = handler({}, async (req, res) => {
  if (req.method === 'GET') {
    const token = new URL(req.url || '/', 'http://localhost').searchParams.get('verify');
    if (token !== null) return verify(res, token);
    return out(res, 200, { user: await auth.currentUser(req), database: db.connected });
  }
  const b = body(req);
  if (!b) return out(res, 400, { error: 'Bad request' });
  if (b.action === 'login') return login(req, res, b);
  if (b.action === 'signup') return signup(req, res, b);
  if (b.action === 'logout') { auth.endSession(req, res); return out(res, 200, { user: null }); }
  return out(res, 400, { error: 'Unknown action' });
});
