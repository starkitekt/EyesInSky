'use strict';
// Sends mail through Resend's REST API. Off until RESEND_API_KEY and MAIL_FROM are both set.
const configured = () => !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM);

async function send({ to, subject, text }) {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to, subject, text }),
    signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw new Error('Mail provider answered ' + r.status);
}
module.exports = { configured, send };
