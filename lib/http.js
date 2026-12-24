'use strict';
// Shared request handling for api/*: no-store, same-origin POSTs, sessions, JSON bodies, errors.
const auth = require('./auth');

function out(res, code, body) {
  res.status(code).setHeader('Cache-Control', 'no-store');
  res.json(body);
}

// browsers send Origin on cross-site POSTs; it must name this host
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try { return new URL(origin).host === String(req.headers.host || '').toLowerCase(); }
  catch { return false; }
}

// parsed JSON object, or null if it is not one
function body(req) {
  try {
    let b = req.body; // Vercel throws here on malformed JSON
    if (Buffer.isBuffer(b)) b = b.toString('utf8');
    if (typeof b === 'string') b = JSON.parse(b);
    return b && typeof b === 'object' && !Array.isArray(b) ? b : null;
  } catch { return null; }
}

// options: methods, session (require a signed-in user), lead (require the mission lead)
function handler({ methods = ['GET', 'POST'], session = false, lead = false }, fn) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (!methods.includes(req.method)) return out(res, 405, { error: methods.join(' or ') });
      if (req.method === 'POST' && !sameOrigin(req)) return out(res, 403, { error: 'Cross-origin request refused' });
      let user = null;
      if (session || lead) {
        user = await auth.currentUser(req);
        if (!user) return out(res, 401, { error: 'Sign in first' });
        if (lead && user.role !== 'lead') return out(res, 403, { error: 'Mission lead only' });
      }
      return await fn(req, res, user);
    } catch (e) {
      console.error(e);
      if (e instanceof auth.ConfigError) return out(res, 503, { error: e.message });
      return out(res, 500, { error: 'Server error' });
    }
  };
}

module.exports = { out, body, sameOrigin, handler };
