# EyesInSky

Design showcase of the v2 ops UI for a helicopter search-and-rescue mission with a scout drone: 150 screens across three roles (helicopter pilot tablet, drone operator desktop, ground crew mobile) and seven mission steps. Static site in `public/`; `SPEC.md` is the build spec.

The Neelum Valley setting, coordinates, weather values and operating limits are assumed and must be confirmed by a flight-operations lead before real use. Aerial terrain imagery: DVIDS "Landslide, Neelum River, Pakistan" (public domain).

## Demo sign-in

The site opens on a sign-in page. Four made-up accounts are listed on it:

| Role | Username | Password |
|---|---|---|
| Helicopter pilot | `pilot` | `demo-pilot` |
| Drone operator | `operator` | `demo-operator` |
| Ground crew | `crew` | `demo-crew` |
| Mission lead (all roles) | `lead` | `demo-lead` |

This is not security. The check runs in the browser, the passwords are in the page source, and the screen images are public files. The accounts only choose which role's screens are shown.

## Checks on the 150 screens

Run in Figma on 2026-12-23: text under 12 px, text outside the frame, leftover scenario text, text contrast, text overlap, button size and column alignment. Results: no text under 12 px, nothing out of bounds, no leftover Gatineau/Ottawa/mph/°F text, no contrast failures on solid backgrounds (text over photos is not measured).

Reflowed on 2026-12-23: the pilot brief/map split (HF 1 to 1e) moved from x 400 to the column 4 edge (390.7); the operator event-log/step-list split (all 47 screens) moved from x 760 to the column 7 edge (728).

Known and left as is:
- Pilot HF 5b: the task menu covers part of the map labels (a pop-over, by design).
- Crew HF 2b and 2d, pilot HF 4e to 4h: text boxes touch by a few px but the text itself does not collide.
- Satellite imagery is real terrain, not a crash scene; weather and limits are assumed; the 10 s link-lost timer needs flight-operations confirmation.

## Notifications and motion

`notify/` holds the alert model (39 events, 4 priorities, per-role actions, escalation), the stress-test runner (`python notify/tests.py model2`, 0 failures) and `matrix.json`. Screens show one alert band where a P1/P2 alert applies; screens with no live alert carry none.

## Live demo

`/app/` is a working front-end on mock data. Pilot, operator and crew consoles share one mission held in Vercel Blob (`mission/state.json`). Rules come from `notify/matrix.json` via `lib/engine.js`: priorities, recipients, timers, expiry policy, first-actor-wins. A crew emergency (E33) reaches the pilot and operator with a server-timed 0:20 countdown. Run `npm test` for the engine tests. Without `BLOB_READ_WRITE_TOKEN` the API keeps state in memory. Demo sign-in is not secure.
