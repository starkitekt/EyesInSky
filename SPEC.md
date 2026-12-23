# v2 · ops UI — build spec (supersedes the dark recolour)

User direction: "v2 should be absolutely like the v2 early experiments in UX, and progress over v1 in UX maturity."
So: look, density and interaction model of the early experiments; content, flow, receipts, approvals, edge cases and facts of v1 (all 149 screens, same names and order).

## Reference frames (Figma file SAR Drone UI, page "UI Iterations", section 45:8849 "v2 · early experiments")
- 46:9738  operator 3 · search (1440×900)  <- primary operator reference
- 46:10332 v3 operator 3 · search (1440×900) <- tab bar + telemetry strip + control authority + caution band
- 46:10613 pilot 3 · search (1180×820)       <- primary pilot reference
Screenshot them first (figma_screenshot id). CLONE (node.clone()) their terrain/contour map layer and reuse it for every map; do not redraw terrain.

## Targets (section 70:40882 "v2 · ops UI (rebuild)")
Pilot subsection 70:40883 · Operator 70:40884 · Crew 70:40885. Frame names identical to v1 (e.g. "HF 3 · Helicopter pilot · tablet · search"). v1 sources: section 45:7218, subsections 55:23640 pilot / 55:23641 operator / 55:23642 crew. Do NOT edit v1, wireframes, or section 68:29333.
Frame sizes: pilot 1180×908, operator 1440×956, crew 390×1040 (same as v1). Keep v1 layout grids (pilot/operator 12 col m24 g16; crew 4 col m16 g8).

## Visual language (from the experiments)
Colours: bg #0b0e11 · panel #14181d · panel-2 #1c2127 · divider #2f343c · text #f6f7f9 · text-2 #abb3bf · text-3 #8f99a8 · muted #5f6b7c
Amber #ec9a3c = caution / decision required / contacts. Blue #4c90f0 text, #215db0 primary fill (white text). Violet #bdadff = SCOUT-1. Teal #68d4cf = ORNGE-01 (helicopter). Cyan #80e0ff = SCOUT-1 track in v3. Red text/border #fa999c on dark-red fill (#2a1517) = Return / danger. Green only if needed for "safe": text #7fd9a8 (check contrast).
Fonts: IBM Plex Sans (UI text) + IBM Plex Mono (callsigns, times, numbers, labels, table values). No Plus Jakarta/Geist. Sizes 13/14/16 body; 20–24 headline; 28–40 big mono readouts on pilot. Min 12 px.
Style: flat, hairline dividers, no shadows, no gradients, no rounded cards (radius ≤2), tables instead of cards, UPPERCASE mono micro-labels, label left / value right-aligned mono. No emoji. Colour never the only signal.

## Operator frame anatomy (1440 wide)
1. Top status bar 40 px: case id (SAR-0412), place, Phase, Elapsed, Link dBm, GPS sat, Wind, role "Operator", clock.
2. Full-bleed topographic map with grid coordinates, search area, track, contact markers (amber squares + callsign/confidence), SCOUT-1 and ORNGE-01 tags, layer toggle bar bottom-left (Track Swath POA Contacts Terrain), scale + MGRS bottom-right.
3. Right panel 360 wide: decision block (title, "No action: ..." consequence, EXTEND vs CURRENT comparison table, primary + secondary buttons), then tables Assets / Contacts / Cautions.
4. Bottom: event log strip (time · source · message) + 7-step list (current step highlighted).
5. Bottom-right flight control: SCOUT-1 flight control — Hold (amber outline, one press) and Return to base (red, press and hold).
6. v3 elements allowed: step tab bar, telemetry strip, control-authority block, caution band.
## Pilot frame anatomy (1180 wide)
Top bar (case, role, phase, link, GPS, clock) · left 780 map (YOU + SCOUT-1, range line, search area) · right 400 column: alert band (amber), DRONE FROM YOU clock-position readout (big mono), NEXT: primary + secondary button (≥56 high), 3 metric rows (label left, big mono right), SCOUT-1 CONTROL press-and-hold Hold/Return. Bottom instrument strip ALT/GS/HDG/FUEL/WIND in big mono.
## Crew (mobile 390×1040)
Same language scaled down: status strip top (link/battery/time), headline + one primary action ≥72 high (bottom, thumb zone, ends by 728 px), receipts rows as mono table, hairline dividers, EMERGENCY pinned x16 w358 h64 bottom offset 80 (hold). Map crops use the same terrain clone.

## Maturity over v1 (must carry over)
Everything v1 and the critique fixes established: receipts (8 states), approvals A1–A9, edge cases E1–E10, X1–X6, wind banner on pilot 2-series, one-tap Go around, Go around visible on 6–6h, "No camera image yet" on operator 2b/5d, Alpha suspension rule, step 7 return ownership, crew headline above receipts, Hold: area clear + Undo 5 s, 14:37 timing. Link-lost timer is 10 s everywhere (returns by itself in 0:04 on the 'lost 0:06 ago' screens). Every screen states: what happened, what happens next, who acts. Controls ≥48 high (crew primary 72); HOLD one press; RETURN / End mission / emergency = press-and-hold with progress. Contrast text ≥4.5:1 (UI edges ≥3:1: use #5f6b7c or lighter for control outlines, #2f343c only for dividers).

## Shared facts (do not change)
Brief 14:00, SCOUT-1 verified 13:58, launch 14:04, search 14:12, images flagged 14:20, crash-mark 14:25:02, crash site confirmed 14:26, LZ scan 14:30 (operator scan referenced 14:37), approach 14:38, ORNGE-01 landed 14:45, on-site lead confirmed 14:48, SCOUT-1 home 14:50, mission end 14:54. 14 images, 3 flagged, key IMG-07, AI 72%. Crash site 45.4830N 75.9120W. LZ Alpha possible wire 40 ft (12 m), 60% sure; LZ Bravo slope 6°, 45×35 m, 4.5 km, ETA 11 min. SCOUT-1 BAT by step 100/98/74/70/62/49/38%. Crew Team 2 of 4. Use mission times in 24h local as in v1 (no invented Zulu values); case id SAR-0412 is allowed.
## Quality bar
Grid-strict, pixel aligned, no overlaps, no clipped text, consistent column x positions across screens of a role, no placeholder lorem, no AI-slop (no gradient cards, no glow, no emoji, no decorative icons).
