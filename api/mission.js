'use strict';
const E = require('../lib/engine'), S = require('../lib/store');
const MAX_AGE = 6 * 3600 * 1000; // demo state resets itself after 6 h idle

async function current(now) {
  let { state, etag } = await S.load();
  if (!state || now - (state.touched || state.created) > MAX_AGE) { state = E.newState(now); etag = etag || null; state.fresh = true; }
  return { state, etag };
}
const META = { steps: E.STEPS, rank: E.POLICY.rank, choices: E.CHOICES, onexpiry: E.POLICY.onexpiry,
  ev: Object.fromEntries(Object.values(E.EV).map(e => [e.id, { step: e.step, name: e.name, src: e.src, owner: E.resolverOf(e.id) }])) };
function out(res, code, body) { res.status(code).setHeader('Cache-Control', 'no-store'); res.json(body); }

module.exports = async (req, res) => {
  const now = Date.now();
  try {
    if (req.method === 'GET') {
      let { state, etag } = await current(now);
      const t = JSON.parse(JSON.stringify(state));
      if (E.tick(t, now)) { t.v++; if (await S.save(t, etag)) state = t; else state = t; }
      else if (state.fresh) { delete state.fresh; await S.save(state, etag); }
      return out(res, 200, { now, store: S.kind, state, meta: META });
    }
    if (req.method !== 'POST') return out(res, 405, { error: 'GET or POST' });
    const act = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (!act || typeof act.type !== 'string') return out(res, 400, { error: 'Bad action' });
    for (let i = 0; i < 4; i++) {
      const { state, etag } = await current(now);
      delete state.fresh;
      const r = E.apply(state, act, now);
      if (r.error) return out(res, 409, { error: r.error, now, state });
      r.state.touched = now;
      if (await S.save(r.state, etag)) return out(res, 200, { now, store: S.kind, state: r.state });
    }
    return out(res, 503, { error: 'Busy, try again' });
  } catch (e) { console.error(e); return out(res, 500, { error: 'Server error' }); }
};
