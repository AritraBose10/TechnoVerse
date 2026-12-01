# TASK: Character realism upgrade (player body)

Reference: docs/character-realism-ref.png (before = current, after = target).
Follow AGENTS.md: graphify first, ponytail full, no .before-* copies (use git), `npm run check` must pass, `npm run smoke` for visual/perf.

## Goal
Make the main player character look like the "After" panel: natural layered hair, smaller natural eyes, better nose/cheek/jaw depth, real skin texture. Keep identity, skeleton, bone names, animation clips, multiplayer snapshot format and the face morphs (smile, blink, jaw open) working.

## Step 0 - inspect (report in 10 lines max before changing anything)
- Which body is the default player (Rocketbox + polo, `?avatar=1` = Blender avatar_tiu/sof.glb) and which file builds its head, hair, eyes, skin materials (character.js, hb-hair.js, public/creator/*).
- Current triangle count of the head/hair and each material's maps.
- Decide the target body. Default: the one players get without flags.

## Do in this order, one commit each, stop if a step fails the checks
1. Hair: replace the helmet mesh with layered hair cards (alpha-tested, 2-3 layers, hairline fringe, volume on top), tinted from a generated strand texture (script it, no downloads). Reuse hb-hair.js / existing spring bones if the body has them.
2. Skin: MeshPhysicalMaterial. Generated tileable pore/micro normal map (+ roughness variation 0.45-0.6, subtle sheen, no transmission on low tier). Keep albedo identity. No texture above 2048.
3. Eyes: scale iris/sclera sphere down ~10-15%, add corneal bulge + wet specular + soft limbal ring, check gaze stays aligned with the head bone.
4. Face shape (only if the body has morph targets or a parametric head): small deltas only - narrower jaw angle, softer chin, a little cheek volume, nose bridge depth. If it needs real sculpting, STOP and say so; do not fake it with large vertex pushes.
5. Lighting check: neutral expression, 3 angles (front, 3/4, side), morning and dusk presets.

## Budget and constraints
- Whole character <= 80K tris (prefer <= 50K). Test machines: ThinkPad Intel UHD, Ryzen 5700G iGPU. Remote players use the same body, so no heavy per-player shaders; gate extras behind the existing quality tiers.
- No new npm deps. No changes to server.js snapshot format.
- Do not touch crowd/NPC bodies in this task.

## Done when
- `npm run check` passes; `npm run smoke` stays within the 750 calls / 1.5M tris budget.
- Before/after screenshots at 3 angles saved to tools/smoke-out/latest/ (gitignored).
- Final reply: what changed per step, and one line on what was NOT checked (real GPU frame time, multiplayer, animations in motion).
