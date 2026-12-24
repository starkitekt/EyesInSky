'use strict';
require('./helpers');
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const local = require('../lib/db/local');
const db = require('../lib/db');

const dir = () => fs.mkdtempSync(path.join(process.env.DATA_DIR, 'd-'));
const user = { email: 'A@Example.test', name: 'A', role: 'crew', passwordHash: 'h', status: 'pending' };

test('without DATABASE_URL the local file adapter is used', () => {
  assert.equal(db.kind, 'file'); assert.equal(db.connected, false);
});

test('mission saves are optimistic: a stale etag is refused', async () => {
  const a = local.create({ dir: dir() });
  const first = await a.loadMission();
  assert.deepEqual(first, { state: null, etag: null });
  assert.ok(await a.saveMission({ n: 1 }, first.etag));
  assert.ok(!(await a.saveMission({ n: 9 }, first.etag)));
  const two = await a.loadMission();
  assert.ok(await a.saveMission({ n: 2 }, two.etag));
  assert.ok(!(await a.saveMission({ n: 3 }, two.etag)));
  assert.equal((await a.loadMission()).state.n, 2);
});

test('users and reports persist across instances', async () => {
  const d = dir(), a = local.create({ dir: d });
  const u = await a.createUser(user);
  assert.equal(u.email, 'a@example.test');
  await assert.rejects(a.createUser(user), { code: 'EEXISTS' });
  await a.updateUser(u.id, { status: 'active', email: 'changed@example.test' });
  const { id } = await a.saveReport({ saved: '2026-01-01T00:00:00.000Z', step: 2, alerts: [1, 2] });

  const b = local.create({ dir: d });
  assert.equal((await b.findUserByEmail('a@EXAMPLE.test')).status, 'active');
  assert.equal((await b.getUser(u.id)).email, 'a@example.test');
  assert.equal((await b.listUsers()).length, 1);
  assert.equal(await b.updateUser('nope', { status: 'active' }), null);
  assert.deepEqual(await b.listReports(), [{ id, saved: '2026-01-01T00:00:00.000Z', step: 2, items: 2 }]);
  assert.equal((await b.getReport(id)).alerts.length, 2);
});

test('a damaged data file is reported, not overwritten', async () => {
  const d = dir();
  fs.writeFileSync(path.join(d, 'users.json'), '{oops');
  await assert.rejects(local.create({ dir: d }).createUser(user), SyntaxError);
  assert.equal(fs.readFileSync(path.join(d, 'users.json'), 'utf8'), '{oops');
});

test('on Vercel without Blob everything stays in memory', async () => {
  const d = dir(), a = local.create({ vercel: true, dir: d });
  assert.equal(a.kind, 'memory');
  await a.createUser(user);
  await a.saveReport({ saved: 'x', step: 1, alerts: [] });
  assert.ok(await a.saveMission({ n: 1 }, (await a.loadMission()).etag));
  assert.equal((await a.loadMission()).state.n, 1);
  assert.deepEqual(fs.readdirSync(d), []);
});
