'use strict';
// Postgres adapter. Tables are in db/schema.sql (`npm run db:setup`). Every value is passed as a parameter.
const crypto = require('crypto');
const MISSION = 'current';

const USER_COLS = 'id, email, name, role, password_hash AS "passwordHash", status';
const PATCHABLE = { name: 'name', role: 'role', status: 'status', passwordHash: 'password_hash' };

function poolQuery() {
  let pool = null;
  return (text, params) => {
    if (!pool) {
      const { Pool } = require('pg');
      pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3, connectionTimeoutMillis: 5000 });
      pool.on('error', e => console.error('postgres pool', e.message));
    }
    return pool.query(text, params);
  };
}

// `query(text, params)` can be injected for tests
function create(query = poolQuery()) {
  const one = async (text, params) => (await query(text, params)).rows[0] || null;
  return {
    connected: true,
    kind: 'postgres',

    async loadMission() {
      const r = await one('SELECT state, version FROM mission WHERE id = $1', [MISSION]);
      return r ? { state: r.state, etag: String(r.version) } : { state: null, etag: null };
    },
    // false when someone else wrote first
    async saveMission(state, etag) {
      const res = etag == null
        ? await query('INSERT INTO mission (id, state, version) VALUES ($1, $2::jsonb, 1) ON CONFLICT (id) DO NOTHING', [MISSION, JSON.stringify(state)])
        : await query('UPDATE mission SET state = $2::jsonb, version = version + 1, updated = now() WHERE id = $1 AND version = $3', [MISSION, JSON.stringify(state), etag]);
      return res.rowCount === 1;
    },

    async saveReport(report) {
      const id = crypto.randomUUID();
      const items = (report.alerts || []).length;
      await query('INSERT INTO reports (id, saved, step, items, body) VALUES ($1, $2, $3, $4, $5::jsonb)',
        [id, report.saved, report.step, items, JSON.stringify(report)]);
      return { id };
    },
    async listReports() {
      const { rows } = await query('SELECT id, saved, step, items FROM reports ORDER BY saved DESC LIMIT $1', [200]);
      return rows.map(r => ({ id: r.id, saved: new Date(r.saved).toISOString(), step: r.step, items: r.items }));
    },
    async getReport(id) {
      const r = await one('SELECT id, items, body FROM reports WHERE id = $1', [id]);
      return r ? { ...r.body, id: r.id, items: r.items } : null;
    },

    findUserByEmail(email) {
      return one(`SELECT ${USER_COLS} FROM users WHERE email = $1`, [String(email).toLowerCase()]);
    },
    getUser(id) {
      return one(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [id]);
    },
    async createUser({ email, name, role, passwordHash, status }) {
      try {
        return await one(`INSERT INTO users (id, email, name, role, password_hash, status) VALUES ($1, $2, $3, $4, $5, $6) RETURNING ${USER_COLS}`,
          [crypto.randomUUID(), String(email).toLowerCase(), name, role, passwordHash, status]);
      } catch (e) {
        if (e.code === '23505') throw Object.assign(new Error('Email already registered'), { code: 'EEXISTS' });
        throw e;
      }
    },
    async listUsers() {
      return (await query(`SELECT ${USER_COLS} FROM users ORDER BY created, email`, [])).rows;
    },
    async updateUser(id, patch) {
      // column names come from the fixed list above, never from the caller
      const keys = Object.keys(PATCHABLE).filter(k => patch[k] !== undefined);
      if (!keys.length) return this.getUser(id);
      const set = keys.map((k, i) => `${PATCHABLE[k]} = $${i + 2}`).join(', ');
      return one(`UPDATE users SET ${set} WHERE id = $1 RETURNING ${USER_COLS}`, [id, ...keys.map(k => patch[k])]);
    },
  };
}
module.exports = { create };
