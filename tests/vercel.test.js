'use strict';
// Deployed on Vercel with a Blob token and no database. Blob is faked so writes can be inspected.
const { call, cookieOf } = require('./helpers');
process.env.VERCEL = '1';
process.env.BLOB_READ_WRITE_TOKEN = 'test-token';
const test = require('node:test'), assert = require('node:assert');

const writes = [];
const blobPath = require.resolve('@vercel/blob');
require.cache[blobPath] = { id: blobPath, filename: blobPath, loaded: true, exports: {
  list: async () => ({ blobs: [] }),
  head: async () => ({ etag: 'e' }),
  put: async (key, text) => { writes.push({ key, text }); return { url: 'https://blob.test/' + key }; },
} };

const db = require('../lib/db');
const authApi = require('../api/auth'), mission = require('../api/mission'), report = require('../api/report');
const post = body => call(authApi, { method: 'POST', body });
const signIn = () => post({ action: 'login', email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });

test('sign-in fails closed without SESSION_SECRET', async t => {
  t.mock.method(console, 'error', () => {});
  const r = await signIn();
  assert.equal(r.code, 503); assert.match(r.body.error, /SESSION_SECRET/);
  assert.equal(r.headers['set-cookie'], undefined);
  assert.equal((await call(mission, { cookie: 'eis_session=a.b' })).code, 503);
  assert.equal((await call(mission)).code, 401);
});

test('signup waits for the database', async () => {
  const r = await post({ action: 'signup', email: 'p@example.test', password: 'test-pass-1', name: 'P', role: 'crew' });
  assert.equal(r.code, 503);
  assert.equal(r.body.error, 'Accounts open once the database is connected.');
});

test('the built-in lead works; only mission state reaches Blob, without names or secrets', async () => {
  process.env.SESSION_SECRET = 'x'.repeat(40);
  const r = await signIn();
  assert.match(r.headers['set-cookie'], /; Secure/);
  const cookie = cookieOf(r);
  assert.equal(db.kind, 'blob');
  await db.createUser({ email: 'u@example.test', name: 'Hidden Name', role: 'crew', passwordHash: 'secret-hash', status: 'active' });
  assert.equal((await call(mission, { method: 'POST', cookie, body: { type: 'raise', eid: 'E33', role: 'crew' } })).code, 200);
  assert.equal((await call(report, { method: 'POST', cookie })).code, 404); // the fake Blob lists nothing back
  assert.ok(writes.length);
  for (const w of writes) {
    assert.equal(w.key, 'mission/state.json');
    assert.doesNotMatch(w.text, /secret-hash|example\.test|Hidden Name|Mission lead|"by"/);
  }
});
