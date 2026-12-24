'use strict';
// Sets up a throwaway environment and calls api handlers without a server. Require before anything under lib/.
const fs = require('fs'), os = require('os'), path = require('path');

for (const k of ['DATABASE_URL', 'VERCEL', 'BLOB_READ_WRITE_TOKEN', 'SESSION_SECRET', 'ADMIN_NAME',
  'RESEND_API_KEY', 'MAIL_FROM', 'APP_URL', 'VERCEL_PROJECT_PRODUCTION_URL']) delete process.env[k];
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'eis-test-'));
process.env.ADMIN_EMAIL = 'lead@example.test';
process.env.ADMIN_PASSWORD = require('crypto').randomBytes(12).toString('hex');
process.on('exit', () => fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }));

async function call(handler, { method = 'GET', body, cookie, url = '/', headers = {} } = {}) {
  const req = { method, body, url, headers: { host: 'app.test', ...(cookie ? { cookie } : {}), ...headers }, socket: {} };
  const res = { code: 200, headers: {}, body: null,
    status(c) { this.code = c; return this; },
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; return this; },
    json(b) { this.body = JSON.parse(JSON.stringify(b)); return this; },
    end() { return this; } };
  await handler(req, res);
  return res;
}
const cookieOf = res => String(res.headers['set-cookie'] || '').split(';')[0];
module.exports = { call, cookieOf };
