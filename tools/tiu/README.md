# TIU exterior review

T-009 refines the existing production model from Captain's Street View screen recording.
The evidence ledger is `data/world/tiu-exterior-survey.json`. It distinguishes observed
appearance from estimated dimensions and records the hidden areas that are not verified.
The video is not committed or required to run the game.

## Review

Run `npm start`, then open `/tiu-exterior.html` on the printed local server URL. The three
buttons show the actual `buildTIU` model in consistent lighting without trees or traffic
covering it. The normal campus page uses the same model automatically.

## Checks

From the repository root:

```sh
node tools/tiu/verify.mjs --baseline
node tools/tiu/verify.mjs
npm run check
npm run bake
graphify update .
```

The baseline command serves `main:public/tiu.js` through a Playwright route without editing
the checkout. Run it before the after check; once this task is merged, `main` will represent
the new baseline. Both runs use the same review page, lighting and camera positions.

The tool starts and stops its own local server and browser. It uses installed Chrome or
Edge on Windows, otherwise Playwright's browser; `SMOKE_CHROME` can select an executable.
It checks the review page's module syntax, finite/nonempty geometry, the authored radius,
fence and closed-gate collisions, a 2 m-wide clear entrance approach, transformed collider
placement, three renders, and a 10% draw-call/triangle budget. The after run also enters
the production campus, captures the entrance and advances 20 seconds of street simulation.
It fails on browser errors or unsuccessful HTTP responses.

Reports and before/after PNGs go to the existing ignored directory
`tools/validate-out/tiu-exterior/`. The review model's counts include its back and roof;
the preview scene's counts also include the ground plane and shadow rendering. The world
hook's `renderInfo()` reflects the game's final render pass, not an isolated scene budget.

The lattice is a procedural recessed surface, not holes cut through the wall. Pavement
and rail positions are estimates fitted to existing access. Full survey accuracy, hidden
elevations, and exact material matching under the recorded lighting are outside this pass.

PDF side-by-side: with the server not running, `node tools/tiu/verify-left.mjs --pdf` also writes `tools/validate-out/tiu-left/pdf-NN.png` from each Street View camera in `data/world/tiu-left-survey.json` (NN = PDF reference number; refs without a resolved camera are skipped).
