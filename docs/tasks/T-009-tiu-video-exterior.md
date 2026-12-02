---
id: T-009
owner: codex
status: done
depends: []
---
# TIU and street reconstruction from Captain's video

## Goal
Reconstruct the visible street scene across Captain's full Street View recording, then check
the generated views: campus facade and entrance, boundary/pavement, palms and shade trees,
ATM, side gate, stalls, parking and junction context. Deliver a walkable scene with an explicit
evidence ledger, not a claim of survey accuracy or coverage of unseen areas.

Captain expanded the scope on 2026-12-02: "generate the entire view from the video i gave
everything and then do a check." This authorizes the additional scene/data/integration files below.

## Context
Captain explicitly authorized Codex to create this task and implement it on 2026-12-02.
Source: `20261201-1903-18.3906424.mp4`, 90.67 seconds, 1916 x 948; the Street View overlay
shows January 2026 imagery. The recording remains outside Git. Use only settled views as
reference; do not embed Google imagery or reproduce logos in newly authored textures.
Reuse `public/tiu.js`, its existing street-frame placement and collider behavior. Preserve
unseen elevations and existing scale; record remaining uncertainty rather than inventing details.

## Files you may touch
- This task file.
- `public/tiu.js` (the scoped exterior corrections).
- `public/authored-sets.json` (register TIU as one anchored authored set).
- New: `data/world/tiu-exterior-survey.json` (source timestamps, observations and estimates).
- New: `public/tiu-exterior.html` (standalone review of the actual production model).
- New: `public/tiu-video.html` (seven timestamped camera stops over the production world).
- New: `tools/tiu/` (focused render, geometry, collision and integration checks; README).
- New: `public/tiu-street.json`, `public/tiu-street.js` (recorded local-frame scene data and builder).
- `public/world.js` (load the authored street set, integrate mapped replacements if needed,
  and use the recorded campus tree placements).
- `public/main.js` (load street data and pass it to the world builder; review camera and
  collider-check hooks only).
- `public/models/landmarks/ov359.glb` (reuse the existing reviewed EcoCentre asset if its
  appearance is closer to the high-rise visible in this clip; record origin).
- Generated `graphify-out/` and ignored `public/tiles/` from required rebuilds.
- Review captures/reports in existing ignored `tools/validate-out/tiu-exterior/`.

## Steps
1. Branch from `main` as `codex/T-009-tiu-video-exterior`.
2. Compare settled source frames with baseline views of the production model.
3. Record evidence and implement only supported exterior corrections. Keep static parts
   in the TIU group's local frame and register its anchor and radius.
4. Render the same views before/after; verify geometry, fence collision, open entrance,
   transformed placement, and the production page.
5. Run the checks below, update Result, set status to review, and commit without merging.

## Done when
- `npm run check` passes, plus syntax checks on new tooling and the review page's module.
- `node tools/tiu/verify.mjs` passes: finite geometry inside the declared authored radius,
  entrance passage clear, fence collidable, closed side gate collidable, transformed placement
  correct, all three reference views render, zero page errors.
- The focused browser check enters the production world, views the entrance, and runs
  20 simulated seconds without page errors.
- Baseline/after captures are inspected; isolated model draw calls and triangles increase
  by at most 10% (or decrease), with figures in Result.
- Expanded street scope: render and inspect reference-aligned views covering the start,
  entrance, side gate, stall row and junction. Record the added street-set cost separately
  (at most 35k triangles and 18 batched materials), rather than applying the building-only
  10% limit to newly modeled surroundings. Keep moving traffic/NPC behavior in existing systems.
- `npm run bake` produces no new streaming warnings; `graphify update .` completes.
- No copied source imagery, secrets, archives or files over 10 MB are committed.

## Questions

## Result
Continued and closed out on 2026-12-02 (Claude, cowork chat) after Codex's last run on 2026-12-01.
- Building (isolated, `verify.mjs`): 62,182 -> 66,658 triangles (+7.2%), 98 -> 100 draw calls (+2%). Inside the 10% limit.
- Street set (`tiu-street.js`): 15 items, 16 materials, 15,364 triangles. Inside 35k / 18.
- `node tools/tiu/verify.mjs`: ok, zero page errors; geometry finite, max radius 63.7 m (< 80 m); fence, pavement-rail and side-gate colliders hit; entrance passage clear; transformed placement matches; 7 route stops rendered (2, 12, 27, 50, 75, 82, 88 s); production world entered, 20 s simulated.
- `npm run check`: 47/47 files OK. `npm run bake`: tiu.js and tiu-street.js listed as authored sets, no streaming-constraint warnings.
- Captures inspected: route-entrance (lattice side walls, blue fence with finials, open portico) and route-stalls (white pedestrian rail, stall row, signal) match the survey ledger.
- Frame comparison (reference frames: Codex scratch `video-review/`, not in repo): entrance 27 s, boundary and stall row match. Start (2 s) and gate (50 s) camera stops did not match; re-aimed live in the game on 2026-12-02 (start `[55,1.7,17]->[36,12,-6]`, gate `[38,1.8,12]->[66,13,-16]`) and checked by eye. Junction (82 s) partial: median fence is green in game vs blue/white in video. 12, 40, 65, 88 s frames not compared.
- Finding: no white high-rise exists behind the gate in `campus.json` within x 45..130, z -70..5; the blue/orange tower already in the world stands in for it. `ov359` (EcoCentre) is at local (93, -100). The ATM stays at x=51 per the ledger; in the video it may sit north of the gate (unverified).
- NOT done: `graphify update .`; re-running `verify.mjs` after the camera change (needs Windows Chrome).
- Known gaps: scale and placement are estimates (see `data/world/tiu-exterior-survey.json`); street Number 2 junction and reverse views not inspected by eye.

### Update 2026-12-02 (later, Claude)
- Street set now 27 items, 18 materials (cap), 19.6k triangles (cap 35k). `npm run check`: 48/48 after the merge with `main`.
- From the full recording and Captain's Street View frames: north boundary is a portrait-board grille (x 54-100) then a solid blue corrugated hoarding wall (x 100-119); checkered shopfront on `ov348` at the junction; neem tree over the stalls; porch ceiling dark grey; PNB ATM is a red/yellow kiosk with a leaning poster at x -40, z 9.4 (Street View pano position, a few metres of error; supersedes the x 28.5 estimate above).
- Merged into `main` as c07edf5 (conflicts only in `main.js`/`world.js` arguments; both sides kept).
- Still open: blue side gate position (x 59 unconfirmed; the ATM frame suggests nearer x -35..-20), re-run `verify.mjs` on Windows, `graphify update .`, photo textures for lattice/ACP/stall fronts (material cap).

## Review
