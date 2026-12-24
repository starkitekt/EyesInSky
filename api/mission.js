'use strict';
const E = require('../lib/engine');
const db = require('../lib/db');
const { handler, out, body } = require('../lib/http');

const META = { steps: E.STEPS, rank: E.POLICY.rank, choices: E.CHOICES, onexpiry: E.POLICY.onexpiry,
  ev: Object.fromEntries(Object.values(E.EV).map(e => [e.id, { step: e.step, name: e.name, src: e.src, owner: E.resolverOf(e.id) }])) };
const clone = v => JSON.parse(JSON.stringify(v));

async function current(now) {
  const { state, etag } = await db.loadMission();
  if (state) return { state, etag };
  const fresh = E.newState(now);
  if (await db.saveMission(fresh, etag)) return db.loadMission().then(m => (m.state ? m : { state: fresh, etag }));
  return db.loadMission(); // another request created it first
}

// adds the person's name to the log lines their action wrote
function sign(before, after, now, name) {
  if (db.kind === 'blob') return; // Blob objects are public: keep names out of them
  let skip = before.log.filter(l => l.t === now).length;
  for (const l of after.log) {
    if (l.t !== now) continue;
    if (skip > 0) skip--;
    else if (l.role && l.role !== 'system') l.by = name;
  }
}

module.exports = handler({ session: true }, async (req, res, user) => {
  const now = Date.now();
  if (req.method === 'GET') {
    let { state, etag } = await current(now);
    const t = clone(state);
    if (E.tick(t, now)) { t.v++; await db.saveMission(t, etag); state = t; }
    return out(res, 200, { now, store: db.kind, state, meta: META, database: db.connected });
  }

  const b = body(req);
  if (!b || typeof b.type !== 'string') return out(res, 400, { error: 'Bad action' });
  const isLead = user.role === 'lead';
  if (!isLead && (b.sim || b.type === 'reset')) return out(res, 403, { error: 'Mission lead only' });
  // everyone but the lead acts as their own role, whatever the request says
  const act = { type: b.type, role: isLead ? b.role : user.role, eid: b.eid, alert: b.alert, choice: b.choice, to: b.to, sim: !!b.sim };

  for (let i = 0; i < 12; i++) {
    if (i) await new Promise(r => setTimeout(r, Math.random() * 25 * i));
    const { state, etag } = await current(now);
    const before = clone(state);
    E.tick(before, now); // so lines written by timers are not credited to this person
    const r = E.apply(before, act, now);
    if (r.error) return out(res, 409, { error: r.error, now, store: db.kind, state });
    sign(before, r.state, now, user.name);
    if (await db.saveMission(r.state, etag)) return out(res, 200, { now, store: db.kind, state: r.state });
  }
  return out(res, 503, { error: 'Busy, try again' });
});
