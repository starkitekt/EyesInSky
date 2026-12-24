'use strict';
// Picks the storage adapter. Postgres when DATABASE_URL is set, otherwise a local stand-in.
module.exports = process.env.DATABASE_URL
  ? require('./postgres').create()
  : require('./local').create();
