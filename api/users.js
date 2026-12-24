'use strict';
// Account approval and roles. Mission lead only.
const auth = require('../lib/auth');
const db = require('../lib/db');
const { handler, out, body } = require('../lib/http');

const STATUS = ['active', 'disabled', 'pending'];
const ROLES = ['lead', 'pilot', 'operator', 'crew'];

module.exports = handler({ lead: true }, async (req, res, me) => {
  if (req.method === 'GET') return out(res, 200, { users: (await db.listUsers()).map(auth.publicUser) });
  const b = body(req);
  if (!b || typeof b.id !== 'string' || !STATUS.includes(b.status) || (b.role !== undefined && !ROLES.includes(b.role)))
    return out(res, 400, { error: 'Send id, status and optionally role.' });
  if (b.id === me.id) return out(res, 400, { error: 'You cannot change your own account.' });
  const user = await db.updateUser(b.id, { status: b.status, role: b.role });
  return user ? out(res, 200, { user: auth.publicUser(user) }) : out(res, 404, { error: 'No such user' });
});
