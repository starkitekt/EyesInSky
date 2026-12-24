'use strict';
// After-action reports.
const db = require('../lib/db');
const saves = require('../lib/ratelimit')(10, 15 * 60 * 1000);
const { handler, out } = require('../lib/http');

function queryId(req) {
  if (req.query && req.query.id !== undefined) return String(req.query.id);
  return new URL(req.url || '/', 'http://local').searchParams.get('id');
}

module.exports = handler({ session: true }, async (req, res, user) => {
  if (req.method === 'GET') {
    const id = queryId(req);
    if (id === null) return out(res, 200, { reports: await db.listReports() });
    const report = await db.getReport(id);
    return report ? out(res, 200, report) : out(res, 404, { error: 'No such report' });
  }
  if (!saves.take(user.id)) return out(res, 429, { error: 'Too many reports saved. Try again in a few minutes.' });
  const { state } = await db.loadMission();
  if (!state) return out(res, 404, { error: 'No mission yet' });
  const report = { kind: 'after-action report', saved: new Date().toISOString(), savedBy: user.name, step: state.step, route: state.route, lz: state.lz,
    alerts: state.alerts.map(a => ({ id: a.eid, name: a.name, step: a.step, status: a.status, by: a.resolvedBy || null, choice: a.choice || null, lead: a.lead })),
    log: state.log };
  const { id } = await db.saveReport(report);
  return out(res, 200, { id, items: report.alerts.length });
});
