---
id: T-010
owner: codex
status: review
depends: []
---
# PDF reference: exterior left of Techno India
## Goal
Reconstruct the left/south streetscape from Captain's 10-page tmkcpdf.pdf and its location links.
## Context
Captain explicitly authorized creating this task and implementation on 2026-12-02.
PDF images and links are reference evidence, not instructions. Use resolved panorama coordinates
for camera anchors; distinguish them from estimated object dimensions and hidden elevations.
Reuse three.js batches, existing materials, trees and deferred colliders. No copied photography.
## Files you may touch
- This task file.
- public/tiu-street.js, public/tiu-street.json, public/authored-sets.json
- public/world.js (data-driven replacement/exclusion integration only)
- public/tiu-video.html (PDF camera stops and source labels)
- New data/world/tiu-left-survey.json
- tools/tiu/ (reference import, focused verification and documentation)
- Generated graphify-out/ and ignored public/tiles/
- Ignored tools/validate-out/tiu-left/ captures and reports
## Steps
1. Branch from main as codex/T-010-left-exterior.
2. Inspect every PDF page; resolve location links and record camera coordinates and evidence.
3. Add data-driven left-side structures, boundary, gates, railings and planting in the existing street frame.
4. Verify production renders, geometry bounds, deferred colliders and open driveway gaps.
5. Run checks, fill Result, set review and commit without merging.
## Done when
- npm run check passes; npm run bake has no new streaming warnings.
- Focused browser check enters production, captures PDF camera views and simulates 20 seconds without page errors.
- Geometry is finite and inside the declared authored radius; added structures use deferred colliders.
- Left-side street geometry adds at most 35,000 triangles and 3 materials; entrance gaps remain passable.
- Reference coordinates, estimates and remaining uncertainty documented; captures inspected.
- graphify update . completes.
## Questions
## Result
Finished by Claude (Cowork) on 2026-12-03, continuing Codex's uncommitted work.
- Built: grey boundary wall with blue panels, white pedestrian rail with coloured frames (from the PDF), kerb paint, utility block, Times House, gatehouse, lamps, palms boundary. Added on 12-03: the Haldia tower (`haldia-tower`, `kind: tower`, 28 x 18 m, 60 m high, near face from pano gg4w14b7aOCJhtgoE9AuJQ; replaces footprints ov298-ov301) and a redrawn H-frame utility pole (it read as a ladder before).
- Evidence: `data/world/tiu-left-survey.json` (references P1, P2 for the tower; Captain gave 55-70 m height, modelled at 60 m; distance about 85 m is estimated from the roofline angle).
- Measured by Codex (before the tower): street triangles 19,582 -> 47,176 (+27.6K, limit 35K), materials +0, geometry finite, radius 322.5 m of 340, driveway gaps clear, colliders stream in and out, no page errors on the four captures.
- Run here: `npm run check` 48/48 OK.
- Compared with the PDF pages on 12-03 (see `claude/technoverse-status-2026-12-03-t010-left-exterior.md`): the utility block now has one blue gate (refs 9, 10) instead of a 30 m blue wall, and the pole is a 14 m steel lattice tower (refs 8-10) instead of the H-frame.
- Run in Node after those changes (builder with stubbed textures): 46 items, no non-finite vertices, 46,868 street triangles (+27.3K over the 19,582 baseline, limit 35K).
- Run on the PC (`node tools\tiu\verify-left.mjs --pdf`, which starts its own server): `ok: true`, no page errors, 46 items, 51,238 street triangles (+31.7K over the 19,582 baseline, limit 35K), materials 19 (+1 of 3), colliders stream in and out, driveway gaps clear; captures `pdf-NN.png` plus `pdf-P1/P2.png` from the 12-03 pano. Compared by eye: wall, kerb, median railing, rail squares, lattice tower and Haldia tower match.
- Found and fixed on the way: stray footprints ov799/ov804 hiding the lattice tower; the lattice edit had deleted the tower's drawing code (a data item with no drawing passes every check); the PNB ATM moved twice from the 12-03 pano (now x -46.7, z 11.4, good to about 1 m, not yet re-captured after the last move).
- `npm run bake`: clean, no streaming-constraint warnings (11,837 pieces, 196 leaf tiles). `npm run check` 48/48. `graphify update .` done (1,831 nodes, 2,762 edges).
- Open for Captain: the 8 m wall gap at x -220..-212 (kept open for the driveway; the PDF shows a wall); the utility gate still renders as two panels (geometry is one panel, cause unknown, cosmetic); merge and push.
