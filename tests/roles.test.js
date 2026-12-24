'use strict';
const { call, cookieOf } = require('./helpers');
const test = require('node:test'), assert = require('node:assert');
const auth = require('../lib/auth'), db = require('../lib/db');
const authApi = require('../api/auth'), mission = require('../api/mission'), report = require('../api/report'), users = require('../api/users');

const act = (cookie, body) => call(mission, { method: 'POST', cookie, body });
async function signIn(role) {
  const u = await db.createUser({ email: role + '@example.test', name: 'Test ' + role, role, passwordHash: await auth.hashPassword('test-pass-1'), status: 'active' });
  return cookieOf(await call(authApi, { method: 'POST', body: { action: 'login', email: u.email, password: 'test-pass-1' } }));
}
let pilot, crew, lead;
test.before(async () => {
  pilot = await signIn('pilot'); crew = await signIn('crew');
  lead = cookieOf(await call(authApi, { method: 'POST', body: { action: 'login', email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD } }));
});

test('every endpoint needs a session', async () => {
  for (const api of [mission, report, users]) {
    assert.equal((await call(api)).code, 401);
    assert.equal((await call(api, { method: 'POST', body: {} })).code, 401);
  }
});

test('GET mission returns state, meta, store and database', async () => {
  const r = await call(mission, { cookie: crew });
  assert.equal(r.code, 200);
  assert.equal(r.body.store, 'file'); assert.equal(r.body.database, false);
  assert.equal(r.body.state.step, 1); assert.ok(r.body.meta.ev.E33);
});

test('non-lead acts as their own role whatever they send, and is named in the log', async () => {
  const r = await act(crew, { type: 'raise', eid: 'E33', role: 'pilot' });
  assert.equal(r.code, 200, r.body.error);
  assert.equal(r.body.store, 'file');
  const line = r.body.state.log.at(-1);
  assert.equal(line.role, 'crew'); assert.equal(line.by, 'Test crew');
  // crew cannot change step even by claiming to be the pilot
  assert.equal((await act(crew, { type: 'step', to: 2, role: 'pilot' })).code, 409);
});

test('simulated events and reset are lead only', async () => {
  assert.equal((await act(pilot, { type: 'raise', eid: 'E13', sim: true })).code, 403);
  assert.equal((await act(pilot, { type: 'reset' })).code, 403);
  assert.equal((await act(lead, { type: 'raise', eid: 'E13', role: 'pilot', sim: true })).code, 200);
  assert.equal((await act(lead, { type: 'raise', eid: 'E13' })).code, 409); // the lead must pick a role
  const r = await act(lead, { type: 'reset' });
  assert.equal(r.body.state.alerts.length, 0);
});

test('mission state is kept when idle for a long time (no auto reset)', async () => {
  const { state, etag } = await db.loadMission();
  state.created = 0; state.step = 3; delete state.touched;
  assert.ok(await db.saveMission(state, etag));
  assert.equal((await call(mission, { cookie: pilot })).body.state.step, 3);
});

test('reports can be saved, listed and read back', async () => {
  const saved = await call(report, { method: 'POST', cookie: pilot });
  assert.equal(saved.code, 200);
  const list = (await call(report, { cookie: crew })).body.reports;
  assert.deepEqual(Object.keys(list[0]).sort(), ['id', 'items', 'saved', 'step']);
  assert.equal(list[0].id, saved.body.id);
  const full = (await call(report, { cookie: crew, url: '/api/report?id=' + saved.body.id })).body;
  assert.equal(full.step, 3); assert.equal(full.savedBy, 'Test pilot'); assert.ok(Array.isArray(full.log));
  assert.equal((await call(report, { cookie: crew, url: '/api/report?id=nope' })).code, 404);
});

test('only the lead manages users, and not their own account', async () => {
  assert.equal((await call(users, { cookie: pilot })).code, 403);
  assert.equal((await call(users, { method: 'POST', cookie: lead, body: { id: 'nope', status: 'active' } })).code, 404);
  assert.equal((await call(users, { method: 'POST', cookie: lead, body: { id: 'admin', status: 'disabled' } })).code, 400);
  assert.equal((await call(users, { method: 'POST', cookie: lead, body: { id: 'x', status: 'gone' } })).code, 400);
});
