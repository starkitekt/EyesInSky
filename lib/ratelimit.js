'use strict';
// Per-instance counter. Serverless instances do not share it, so it slows guessing but does not stop it.
function limiter(max, windowMs) {
  const hits = new Map();
  return {
    // counts one attempt; false once the limit is passed
    take(key, now = Date.now()) {
      if (hits.size > 5000) for (const [k, v] of hits) if (v.until <= now) hits.delete(k);
      if (hits.size > 20000) hits.clear();
      let h = hits.get(key);
      if (!h || h.until <= now) hits.set(key, h = { n: 0, until: now + windowMs });
      return ++h.n <= max;
    },
    clear(key) { hits.delete(key); },
    refund(key) { const h = hits.get(key); if (h && h.n > 0) h.n--; },
  };
}
module.exports = limiter;
