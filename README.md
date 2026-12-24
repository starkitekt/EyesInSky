# E.I.S.

Search-and-rescue mission app for a helicopter sortie with a scout drone. Three roles (helicopter pilot tablet, drone operator desktop, ground crew mobile) share one mission through seven mission steps, 150 designed screens and a shared alert model. Static pages live in `public/`; the mission API is in `api/` and `lib/`; `SPEC.md` is the build spec.

The Neelum Valley setting, coordinates, weather values and operating limits are assumed and must be confirmed by a flight-operations lead before real use. Aerial terrain imagery: DVIDS "Landslide, Neelum River, Pakistan" (public domain).

## Status

The app is ready for a database but is not connected to one yet. Accounts are checked on the server, and only the admin account from environment variables can sign in until a database is configured. No production certification, real drone integration or real terrain integration is included.

## Setup

1. Install dependencies: `npm install`
2. Copy the variables below into a local `.env` file (or the hosting provider's environment settings).
3. Create the database tables: `npm run db:setup`
4. Run the tests: `npm test`

### Environment variables

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Connection string for the Postgres database that stores accounts and sessions. |
| `SESSION_SECRET` | Long random string used to sign session cookies. Required in production. |
| `ADMIN_EMAIL` | Email address of the admin (mission lead) account. |
| `ADMIN_PASSWORD` | Password of the admin account. Set it from your password manager, never in source code. |
| `RESEND_API_KEY` | Resend API key for verification emails. Verification is on only when this and `MAIL_FROM` are both set. |
| `MAIL_FROM` | Sender address for verification emails, on a domain verified in Resend. |
| `APP_URL` | Public address of the app, used in emailed links. On Vercel it defaults to the production domain. |

Without `DATABASE_URL`, sign-up is closed on the hosted site and only the admin account from `ADMIN_EMAIL` and `ADMIN_PASSWORD` can sign in. Once `DATABASE_URL` is set, the mission lead approves new accounts.

Sign-in is the front page, `/`. Accounts are approved by the mission lead. With email verification on, a sign-up is stored only after the emailed link (valid 24 hours) is opened.

## Mission state

The pilot, operator and crew consoles share one mission. Rules come from `notify/matrix.json` via `lib/engine.js`: priorities, recipients, timers, expiry policy and first-actor-wins. A crew emergency (E33) reaches the pilot and operator with a server-timed 0:20 countdown. `lib/store.js` keeps mission state in memory unless `BLOB_READ_WRITE_TOKEN` is set, in which case it uses Vercel Blob (`mission/state.json`).

## Checks on the 150 screens

Run in Figma on 2026-12-23: text under 12 px, text outside the frame, leftover scenario text, text contrast, text overlap, button size and column alignment. Results: no text under 12 px, nothing out of bounds, no leftover Gatineau/Ottawa/mph/°F text, no contrast failures on solid backgrounds (text over photos is not measured).

Reflowed on 2026-12-23: the pilot brief/map split (HF 1 to 1e) moved from x 400 to the column 4 edge (390.7); the operator event-log/step-list split (all 47 screens) moved from x 760 to the column 7 edge (728).

Known and left as is:
- Pilot HF 5b: the task menu covers part of the map labels (a pop-over, by design).
- Crew HF 2b and 2d, pilot HF 4e to 4h: text boxes touch by a few px but the text itself does not collide.
- Satellite imagery is real terrain, not a crash scene; weather and limits are assumed; the 10 s link-lost timer needs flight-operations confirmation.

## Notifications and motion

`notify/` holds the alert model (39 events, 4 priorities, per-role actions, escalation), the stress-test runner (`python notify/tests.py model2`, 0 failures) and `matrix.json`. Screens show one alert band where a P1/P2 alert applies; screens with no live alert carry none.
