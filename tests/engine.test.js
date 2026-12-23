const test = require('node:test'), assert = require('node:assert');
const E = require('../lib/engine');
const T0 = 1_000_000;
const ok = r => { assert.ok(!r.error, r.error); return r.state; };

test('crew emergency reaches pilot and operator at P1 with a 20 s timer', () => {
  let s = ok(E.apply(E.newState(T0), { type: 'raise', eid: 'E33', role: 'crew' }, T0));
  const a = s.alerts[0];
  assert.equal(a.rec.pilot.pri, 1); assert.equal(a.rec.operator.pri, 1);
  assert.equal(a.rec.pilot.expAt, T0 + 20000);
  assert.equal(a.rec.crew, undefined);
});
test('only the source role can raise a role event', () => {
  assert.ok(E.apply(E.newState(T0), { type: 'raise', eid: 'E33', role: 'pilot' }, T0).error);
});
test('pilot answer resolves; operator sees handled-by; crew told', () => {
  let s = ok(E.apply(E.newState(T0), { type: 'raise', eid: 'E33', role: 'crew' }, T0));
  s = ok(E.apply(s, { type: 'resolve', alert: 'A1', role: 'pilot' }, T0 + 5000));
  assert.equal(s.alerts[0].status, 'resolved'); assert.equal(s.alerts[0].rec.operator.handledBy, 'pilot');
  const r = E.apply(s, { type: 'resolve', alert: 'A1', role: 'pilot' }, T0 + 6000);
  assert.match(r.error, /Already handled by pilot/);
});
test('no answer in 20 s: alert expires, lead called, approvals stay paused', () => {
  let s = ok(E.apply(E.newState(T0), { type: 'raise', eid: 'E33', role: 'crew' }, T0));
  s = ok(E.apply(s, { type: 'raise', eid: 'E09', role: 'crew' }, T0 + 1000));
  const t = JSON.parse(JSON.stringify(s)); E.tick(t, T0 + 19999); assert.equal(t.alerts[0].status, 'live');
  E.tick(t, T0 + 20000);
  assert.equal(t.alerts[0].status, 'expired'); assert.equal(t.alerts[0].lead, true);
  assert.match(t.alerts[0].onexpiry, /voice-call the pilot/);
  assert.ok(E.paused(t));
  assert.match(E.apply(t, { type: 'step', to: 2, role: 'operator' }, T0 + 21000).error, /paused/);
  const u = ok(E.apply(t, { type: 'resolve', alert: 'A1', role: 'operator' }, T0 + 30000));
  assert.ok(!E.paused(u));
});
test('duplicate raise updates the live alert instead of stacking', () => {
  let s = ok(E.apply(E.newState(T0), { type: 'raise', eid: 'E33', role: 'crew' }, T0));
  s = ok(E.apply(s, { type: 'raise', eid: 'E33', role: 'crew' }, T0 + 1000));
  assert.equal(s.alerts.length, 1); assert.equal(s.alerts[0].count, 2);
});
test('obstacle expiry triggers the automatic go-around', () => {
  let s = ok(E.apply(E.newState(T0), { type: 'raise', eid: 'E28', role: 'pilot', sim: true }, T0));
  const t = JSON.parse(JSON.stringify(s)); E.tick(t, T0 + 15000);
  assert.ok(t.alerts.some(a => a.eid === 'E29'));
});
test('step change clears P3/P4 and carries open P1/P2 with a notice', () => {
  let s = E.newState(T0);
  s = ok(E.apply(s, { type: 'raise', eid: 'E06', role: 'pilot' }, T0));          // P3 for operator
  s = ok(E.apply(s, { type: 'raise', eid: 'E13', role: 'pilot', sim: true }, T0)); // P2 caution
  s = ok(E.apply(s, { type: 'step', to: 2, role: 'pilot' }, T0 + 1000));
  const v = E.view(s, 'operator', T0 + 1000).open.map(x => x.a.eid);
  assert.ok(v.includes('E13') && v.includes('E34') && !v.includes('E06'));
});
test('step moves by one and crew cannot change it', () => {
  assert.ok(E.apply(E.newState(T0), { type: 'step', to: 3, role: 'pilot' }, T0).error);
  assert.ok(E.apply(E.newState(T0), { type: 'step', to: 2, role: 'crew' }, T0).error);
});
test('crash mark confirm raises confirmed for operator and crew', () => {
  let s = ok(E.apply(E.newState(T0), { type: 'raise', eid: 'E16', role: 'operator' }, T0));
  s = ok(E.apply(s, { type: 'resolve', alert: 'A1', role: 'pilot', choice: 'Confirm' }, T0 + 1000));
  const e18 = s.alerts.find(a => a.eid === 'E18'); assert.ok(e18.rec.operator && e18.rec.crew);
});
test('every matrix event is raisable and ranks hold', () => {
  for (const id of Object.keys(E.EV)) { const s = ok(E.apply(E.newState(T0), { type: 'raise', eid: id, role: 'pilot', sim: true }, T0)); assert.equal(s.alerts[0].eid, id); }
  let s = E.newState(T0);
  for (const id of ['E14', 'E33', 'E10']) s = ok(E.apply(s, { type: 'raise', eid: id, role: 'pilot', sim: true }, T0));
  assert.deepEqual(E.view(s, 'pilot', T0).open.map(x => x.a.eid), ['E33', 'E10', 'E14']);
});
