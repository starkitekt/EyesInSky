'use strict';
// State lives in one Vercel Blob (mission/state.json). Falls back to memory when no token (local dev).
const KEY = 'mission/state.json';
const useBlob = !!process.env.BLOB_READ_WRITE_TOKEN;
let mem = null, memTag = 0;
let cache = null; // { at, state, etag } short read cache per warm instance
const TTL = 1000;

async function blob() { return require('@vercel/blob'); }

async function load() {
  if (!useBlob) return { state: mem, etag: String(memTag) };
  if (cache && Date.now() - cache.at < TTL) return cache;
  const b = await blob();
  const { blobs } = await b.list({ prefix: KEY, limit: 1 });
  if (!blobs.length) return (cache = { at: Date.now(), state: null, etag: null });
  const head = await b.head(blobs[0].url); // before the body: a write in between then conflicts and retries
  const r = await fetch(blobs[0].url + '?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('blob read ' + r.status);
  const state = await r.json();
  return (cache = { at: Date.now(), state, etag: head.etag });
}

// returns true on success, false on write conflict
async function save(state, etag) {
  if (!useBlob) { if (String(memTag) !== String(etag) && mem) return false; mem = state; memTag++; return true; }
  const b = await blob();
  try {
    await b.put(KEY, JSON.stringify(state), {
      access: 'public', contentType: 'application/json', addRandomSuffix: false,
      allowOverwrite: true, cacheControlMaxAge: 60, ...(etag ? { ifMatch: etag } : {}),
    });
    cache = null; return true;
  } catch (e) {
    cache = null;
    if (/precondition|etag|412/i.test(String(e && (e.name + e.message)))) return false;
    throw e;
  }
}
async function putFile(path, text) {
  if (!useBlob) return { url: null };
  const b = await blob();
  return b.put(path, text, { access: 'public', contentType: 'application/json', addRandomSuffix: true });
}
module.exports = { load, save, putFile, kind: useBlob ? 'blob' : 'memory' };
