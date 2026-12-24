'use strict';
const { call, cookieOf } = require('./helpers');
const test = require('node:test'), assert = require('node:assert');
const auth = require('../lib/auth');
const authApi = require('../api/auth'), usersApi = require('../api/users');

const post = (body, extra) => call(authApi, { method: 'POST', body, ...extra });
const login = (email, password, extra) => post({ action: 'login', email, password }, extra);
const lead = async () => cookieOf(await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD));
const person = { action: 'signup', email: 'Pat@Example.test', password: 'test-pass-1', name: 'Test Pilot', role: 'pilot' };

test('passwords are salted scrypt hashes', async () => {
  const a = await auth.hashPassword('same password'), b = await auth.hashPassword('same password');
  assert.notEqual(a, b);
  assert.ok(await auth.verifyPassword('same password', a));
  assert.ok(!(await auth.verifyPassword('other password', a)));
  assert.ok(!(await auth.verifyPassword('same password', 'garbage')));
});

test('signed out: GET reports no user and no database', async () => {
  const r = await call(authApi);
  assert.deepEqual(r.body, { user: null, database: false });
  assert.equal(r.headers['cache-control'], 'no-store');
});

test('signup is pending until the lead approves; disabling ends the session', async () => {
  assert.deepEqual((await post(person)).body, { pending: true });
  assert.equal((await post(person)).code, 409);
  assert.equal((await login(person.email, person.password)).code, 403);

  const boss = await lead();
  const list = (await call(usersApi, { cookie: boss })).body.users;
  assert.equal(list.length, 1);
  assert.equal(list[0].email, 'pat@example.test');
  assert.equal(list[0].passwordHash, undefined);
  const ok = await call(usersApi, { method: 'POST', cookie: boss, body: { id: list[0].id, status: 'active' } });
  assert.equal(ok.body.user.status, 'active');

  const r = await login(person.email, person.password);
  assert.equal(r.body.user.role, 'pilot');
  const set = r.headers['set-cookie'];
  for (const part of [/^eis_session=/, /HttpOnly/, /SameSite=Lax/, /Path=\//, /Max-Age=43200/]) assert.match(set, part);
  assert.doesNotMatch(set, /Secure/);
  const me = cookieOf(r);
  assert.equal((await call(authApi, { cookie: me })).body.user.name, 'Test Pilot');
  assert.equal((await call(usersApi, { cookie: me })).code, 403);

  await call(usersApi, { method: 'POST', cookie: boss, body: { id: list[0].id, status: 'disabled' } });
  assert.equal((await call(authApi, { cookie: me })).body.user, null);
});

test('signup refuses the lead role, short passwords and the built-in lead email', async () => {
  const email = 'new@example.test';
  assert.equal((await post({ ...person, email, role: 'lead' })).code, 400);
  assert.equal((await post({ ...person, email, password: 'short' })).code, 400);
  assert.equal((await post({ ...person, email: process.env.ADMIN_EMAIL })).code, 409);
});

test('wrong email and wrong password look the same', async () => {
  const a = await login('nobody@example.test', 'whatever-123'), b = await login(process.env.ADMIN_EMAIL, 'whatever-123');
  assert.equal(a.code, 401); assert.equal(b.code, 401);
  assert.deepEqual(a.body, b.body);
});

test('forged, altered and expired tokens are rejected', async () => {
  const good = await lead();
  assert.equal((await call(authApi, { cookie: good })).body.user.role, 'lead');
  assert.equal((await call(authApi, { cookie: good.slice(0, -2) + 'xx' })).body.user, null);
  const forged = Buffer.from(JSON.stringify({ sub: 'admin', st: 'x', exp: 9e9 })).toString('base64url');
  assert.equal((await call(authApi, { cookie: 'eis_session=' + forged + '.abc' })).body.user, null);
  const old = auth.signToken(auth.admin(), Date.now() - 13 * 3600 * 1000);
  assert.equal((await call(authApi, { cookie: 'eis_session=' + old })).body.user, null);
});

test('changing the lead password ends old sessions', async () => {
  const good = await lead(), was = process.env.ADMIN_PASSWORD;
  process.env.ADMIN_PASSWORD = was + '-changed';
  assert.equal((await call(authApi, { cookie: good })).body.user, null);
  process.env.ADMIN_PASSWORD = was;
});

test('cross-origin POSTs are refused, same origin is allowed', async () => {
  const bad = await post({ action: 'logout' }, { headers: { origin: 'https://evil.test' } });
  assert.equal(bad.code, 403);
  assert.equal((await post({ action: 'logout' }, { headers: { origin: 'null' } })).code, 403);
  const good = await post({ action: 'logout' }, { headers: { origin: 'https://app.test' } });
  assert.match(good.headers['set-cookie'], /Max-Age=0/);
});

test('https requests get a Secure cookie', async () => {
  const r = await login(process.env.ADMIN_EMAIL, process.env.ADMIN_PASSWORD, { headers: { 'x-forwarded-proto': 'https' } });
  assert.match(r.headers['set-cookie'], /; Secure/);
});

test('repeated failures are rate limited', async () => {
  const headers = { 'x-forwarded-for': '203.0.113.9' };
  let last;
  for (let i = 0; i < 11; i++) last = await login('guess@example.test', 'wrong-pass-' + i, { headers });
  assert.equal(last.code, 429);
});

test('bad requests get errors, not crashes', async () => {
  assert.equal((await post('{not json')).code, 400);
  assert.equal((await post({ action: 'nope' })).code, 400);
  assert.equal((await call(authApi, { method: 'PUT' })).code, 405);
});
