'use strict';
const S = require('../lib/store');
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST' });
  const { state } = await S.load();
  if (!state) return res.status(404).json({ error: 'No mission yet' });
  const rep = { kind: 'after-action report', saved: new Date().toISOString(), step: state.step, route: state.route, lz: state.lz,
    alerts: state.alerts.map(a => ({ id: a.eid, name: a.name, step: a.step, status: a.status, by: a.resolvedBy || null, choice: a.choice || null, lead: a.lead })),
    log: state.log };
  const r = await S.putFile('reports/after-action.json', JSON.stringify(rep, null, 1));
  res.json({ url: r.url, items: rep.alerts.length });
};
