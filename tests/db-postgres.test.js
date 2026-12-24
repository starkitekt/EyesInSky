'use strict';
// No database here: a fake query function checks what would be sent and how rows are mapped.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { create } = require('../lib/db/postgres');

function fake(...results) {
  const calls = [];
  const db = create(async (text, params = []) => {
    calls.push({ text, params });
    const r = results.shift() || { rows: [], rowCount: 0 };
    if (r instanceof Error) throw r;
    return r;
  });
  return { db, calls };
}
// placeholders used must match the parameters passed
const wellFormed = calls => calls.forEach(({ text, params }) => {
  const used = [...new Set((text.match(/\$\d+/g) || []))].map(s => +s.slice(1)).sort((a, b) => a - b);
  assert.deepEqual(used, params.map((_, i) => i + 1), text);
});

test('every query is parameterised: values never appear in the SQL', async () => {
  const evil = "x'; DROP TABLE users; --";
  const { db, calls } = fake();
  await db.loadMission(); await db.saveMission({ a: evil }, null); await db.saveMission({ a: evil }, '3');
  await db.saveReport({ saved: evil, step: 1, alerts: [] }); await db.listReports(); await db.getReport(evil);
  await db.findUserByEmail(evil); await db.getUser(evil); await db.listUsers();
  await db.createUser({ email: evil, name: evil, role: evil, passwordHash: evil, status: evil });
  await db.updateUser(evil, { name: evil, role: evil, status: evil, passwordHash: evil, ['id = 1; --']: 'x' });
  wellFormed(calls);
  for (const c of calls) assert.ok(!/DROP TABLE|1; --/i.test(c.text), c.text);
});

test('mission version works as the etag', async () => {
  const { db, calls } = fake({ rows: [{ state: { n: 1 }, version: '7' }] }, { rowCount: 1 }, { rowCount: 0 });
  assert.deepEqual(await db.loadMission(), { state: { n: 1 }, etag: '7' });
  assert.equal(await db.saveMission({ n: 2 }, '7'), true);
  assert.equal(await db.saveMission({ n: 3 }, '7'), false);
  assert.match(calls[1].text, /version = version \+ 1.*version = \$3/);
});

test('rows are mapped to the adapter shapes', async () => {
  const { db } = fake({ rows: [{ id: 'r', saved: new Date(0), step: 2, items: 1 }] }, { rows: [{ id: 'r', items: 1, body: { step: 2 } }] });
  assert.deepEqual(await db.listReports(), [{ id: 'r', saved: '1970-01-01T00:00:00.000Z', step: 2, items: 1 }]);
  assert.deepEqual(await db.getReport('r'), { step: 2, id: 'r', items: 1 });
  assert.equal(await db.getUser('none'), null);
});

test('a duplicate email becomes EEXISTS', async () => {
  const { db } = fake(Object.assign(new Error('dup'), { code: '23505' }));
  await assert.rejects(db.createUser({ email: 'a@example.test' }), { code: 'EEXISTS' });
});

test('the schema defines every table and column the adapter uses', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  for (const [table, cols] of Object.entries({ users: 'id email name role password_hash status created', mission: 'id state version updated', reports: 'id saved step items body' })) {
    const def = sql.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${table} \\(([\\s\\S]*?)\\n\\);`))[1];
    for (const c of cols.split(' ')) assert.match(def, new RegExp(`^\\s*${c}\\s`, 'm'), table + '.' + c);
  }
});
