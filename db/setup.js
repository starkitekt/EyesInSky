'use strict';
// Applies db/schema.sql to DATABASE_URL: `npm run db:setup`
const fs = require('fs');
const path = require('path');

(async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const { Client } = require('pg');
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
    console.log('Schema applied.');
  } finally { await client.end(); }
})().catch(e => { console.error('db:setup failed:', e.message); process.exitCode = 1; });
