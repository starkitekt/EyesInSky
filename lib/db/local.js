'use strict';
// Stand-in used until a database is connected.
// Locally: JSON files under .data/. On Vercel: memory, except mission state, which uses lib/store.js (Blob).
// Users and password hashes are never written to Blob, because Blob objects are public.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const dataDir = require('../datadir');

const copy = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
const PATCHABLE = ['name', 'role', 'status', 'passwordHash'];

function memoryFiles() {
  const data = new Map();
  return { read: (n, fallback) => (data.has(n) ? copy(data.get(n)) : fallback), write: (n, v) => { data.set(n, copy(v)); } };
}
function diskFiles(dir) {
  const file = n => path.join(dir, n + '.json');
  return {
    read(n, fallback) {
      try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); }
      catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } // never overwrite a damaged file with an empty one
    },
    write(n, v) {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = file(n) + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(v, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, file(n));
    },
  };
}

function fileMission(files) {
  return {
    async load() {
      const m = files.read('mission', null);
      return m ? { state: m.state, etag: String(m.version) } : { state: null, etag: null };
    },
    async save(state, etag) {
      const m = files.read('mission', null);
      if (m ? String(m.version) !== String(etag) : etag != null) return false;
      files.write('mission', { version: m ? m.version + 1 : 1, state });
      return true;
    },
  };
}

function create({ vercel = !!process.env.VERCEL, dir = dataDir() } = {}) {
  const files = vercel ? memoryFiles() : diskFiles(dir);
  const store = vercel ? require('../store') : null;
  const mission = store || fileMission(files);
  const users = () => files.read('users', []);
  const reports = () => files.read('reports', []);

  return {
    connected: false,
    kind: store ? store.kind : 'file',

    async loadMission() {
      const { state, etag } = await mission.load();
      return { state: copy(state), etag };
    },
    async saveMission(state, etag) { return mission.save(copy(state), etag); },

    async saveReport(report) {
      const id = crypto.randomUUID();
      files.write('reports', [...reports(), { ...report, id, items: (report.alerts || []).length }]);
      return { id };
    },
    async listReports() {
      return reports().reverse().map(r => ({ id: r.id, saved: r.saved, step: r.step, items: r.items }));
    },
    async getReport(id) { return reports().find(r => r.id === id) || null; },

    async findUserByEmail(email) {
      const e = String(email).toLowerCase();
      return users().find(u => u.email === e) || null;
    },
    async getUser(id) { return users().find(u => u.id === id) || null; },
    // read and write happen without an await in between, so one process cannot create the same email twice
    async createUser({ email, name, role, passwordHash, status }) {
      const all = users(), e = String(email).toLowerCase();
      if (all.some(u => u.email === e)) throw Object.assign(new Error('Email already registered'), { code: 'EEXISTS' });
      const u = { id: crypto.randomUUID(), email: e, name, role, passwordHash, status };
      files.write('users', [...all, u]);
      return copy(u);
    },
    async listUsers() { return users(); },
    async updateUser(id, patch) {
      const all = users(), u = all.find(x => x.id === id);
      if (!u) return null;
      for (const k of PATCHABLE) if (patch[k] !== undefined) u[k] = patch[k];
      files.write('users', all);
      return copy(u);
    },
  };
}
module.exports = { create };
