'use strict';
const { call } = require('./helpers');
const test = require('node:test'), assert = require('node:assert');
const auth = require('../lib/auth'), db = require('../lib/db');
const authApi = require('../api/auth');

const post = (body, headers) => call(authApi, { method: 'POST', body, headers });
const signup = (email, extra, headers) => post({ action: 'signup', email, password: 'test-pass-1', role: 'pilot', ...extra }, headers);
const open = token => call(authApi, { url: '/api/auth?verify=' + token });
const from = n => ({ 'x-forwarded-for': '198.51.100.' + n }); // a fresh sign-up limit per test

// no real requests: record what would have been sent
const sent = [];
let status = 200;
globalThis.fetch = async (url, options) => { sent.push({ url, options, mail: JSON.parse(options.body) }); return { ok: status < 300, status }; };
const lastLink = () => new URL(sent.at(-1).mail.text.match(/https?:\/\/\S+/)[0]);
function withMail(t, env = {}) {
  const set = { RESEND_API_KEY: 'test-key', MAIL_FROM: 'eis@example.test', ...env };
  Object.assign(process.env, set);
  sent.length = 0; status = 200;
  t.after(() => { for (const k of Object.keys(set)) delete process.env[k]; });
}

test('without mail, signup stores a pending user with a name from the email', async () => {
  assert.deepEqual((await signup('pat.lee@x.test', {}, from(1))).body, { pending: true });
  assert.equal((await db.findUserByEmail('pat.lee@x.test')).name, 'Pat Lee');
  await signup('sam_o-neil@x.test', { name: '  ' }, from(1));
  assert.equal((await db.findUserByEmail('sam_o-neil@x.test')).name, 'Sam O Neil');
  await signup('a'.repeat(100) + '@x.test', {}, from(1));
  assert.equal((await db.findUserByEmail('a'.repeat(100) + '@x.test')).name.length, 80);
  assert.equal(sent.length, 0);
});

test('login role must match, and is only checked after the password', async () => {
  const email = 'role@x.test';
  const u = await db.createUser({ email, name: 'R', role: 'crew', passwordHash: await auth.hashPassword('test-pass-1'), status: 'active' });
  const login = (password, role) => post({ action: 'login', email, password, role }, from(2));
  const wrong = await login('test-pass-1', 'pilot');
  assert.equal(wrong.code, 403);
  assert.deepEqual(wrong.body, { error: 'This account is not registered for that role.' });
  assert.equal(wrong.headers['set-cookie'], undefined);
  assert.equal((await login('not-the-password', 'pilot')).code, 401);
  assert.equal((await login('test-pass-1', 'crew')).body.user.id, u.id);
  assert.equal((await login('test-pass-1')).code, 200);
});

test('with mail, the user is created only when the emailed link is opened', async t => {
  withMail(t);
  const email = 'vera@x.test';
  const r = await signup(email, {}, from(3));
  assert.deepEqual(r.body, { verify: true });
  assert.equal(await db.findUserByEmail(email), null);
  const { url, options, mail } = sent[0];
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(options.headers.Authorization, 'Bearer test-key');
  assert.deepEqual([mail.from, mail.to], ['eis@example.test', email]);

  const link = lastLink();
  assert.equal(link.origin + link.pathname, 'http://app.test/api/auth');
  const token = link.searchParams.get('verify');
  assert.doesNotMatch(Buffer.from(token, 'base64url').toString('latin1'), /vera|scrypt/);
  for (let i = 0; i < 2; i++) { // opening it twice is fine
    const v = await open(token);
    assert.equal(v.code, 302);
    assert.equal(v.headers.location, '/?verified=1');
  }
  const user = await db.findUserByEmail(email);
  assert.deepEqual([user.name, user.role, user.status], ['Vera', 'pilot', 'pending']);
  assert.ok(await auth.verifyPassword('test-pass-1', user.passwordHash));
  assert.equal((await signup(email, {}, from(3))).code, 409);
  assert.equal(sent.length, 1);
});

test('altered, expired and empty tokens create nothing', async () => {
  const account = { email: 'no@x.test', name: 'No', role: 'crew', passwordHash: 'x' };
  const good = auth.sealSignup(account);
  const flipped = Buffer.from(good, 'base64url');
  flipped[flipped.length - 1] ^= 1;
  const expired = auth.sealSignup(account, Date.now() - 25 * 3600 * 1000);
  for (const token of [flipped.toString('base64url'), good.slice(0, 30), expired, 'junk', '']) {
    const v = await open(token);
    assert.equal(v.code, 302);
    assert.equal(v.headers.location, '/?verified=0');
  }
  assert.equal(await db.findUserByEmail(account.email), null);
});

test('a failed send answers 502 and logs neither the key nor the link', async t => {
  withMail(t);
  const log = t.mock.method(console, 'error', () => {});
  status = 422;
  const r = await signup('fail@x.test', {}, from(4));
  assert.equal(r.code, 502);
  assert.deepEqual(r.body, { error: 'We could not send the verification email. Try again.' });
  assert.equal(await db.findUserByEmail('fail@x.test'), null);
  assert.doesNotMatch(String(log.mock.calls.map(c => c.arguments)), /test-key|verify=/);
});

test('verification emails are rate limited', async t => {
  withMail(t);
  let last;
  for (let i = 0; i < 11; i++) last = await signup('many' + i + '@x.test', {}, from(5));
  assert.equal(last.code, 429);
  assert.equal(sent.length, 10);
});

test('on Vercel the link never uses the Host header', async t => {
  withMail(t, { VERCEL: '1', SESSION_SECRET: 's'.repeat(32), VERCEL_PROJECT_PRODUCTION_URL: 'eis.example.test' });
  db.connected = true; // the file store stands in for Postgres here
  t.after(() => { db.connected = false; delete process.env.APP_URL; });
  await signup('v1@x.test', {}, { ...from(6), host: 'evil.test' });
  assert.equal(lastLink().origin, 'https://eis.example.test');
  process.env.APP_URL = 'https://app.example.test/';
  await signup('v2@x.test', {}, { ...from(6), host: 'evil.test' });
  assert.equal(lastLink().href.split('?')[0], 'https://app.example.test/api/auth');
  delete process.env.APP_URL;
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  t.mock.method(console, 'error', () => {});
  assert.equal((await signup('v3@x.test', {}, from(6))).code, 503);
  assert.equal(sent.length, 2);
});
