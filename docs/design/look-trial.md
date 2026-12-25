# The look trial (#315)

A stylized look for one real scene, behind `?look=trial` in dev, end-to-end and `VITE_TEST_KIT=on` review builds (`&stats=1` adds the frame-rate overlay). Ordinary builds contain none of it. This is the working recipe: what the picture is made of, how to run it, what was dropped, and what is left.

**Status:** stage 1 (stills) delivered in draft PR #322 at commit 5972164; the supervisor approved the direction. Stage 2 is under way: step 1 below has a first version. The owner has not seen it yet.

## The picture

From the camp, a honey-coloured trail winds between two big oaks to a lookout tower on a knoll. It passes an abandoned campsite whose four chairs all face a dark gap in the trees. At night one window in the tower is lit. By day it is lush late summer; the dread comes from the dark places and the things that are slightly wrong.

- Player spawns at (2, 0, 0) facing −Z. Fire at (0, 0). Tower at (−0.6, −78). Campsite at (7.6, −18.5).
- The sun and moon share one direction, ahead and to the left, so the view is backlit. Shadows fall towards the player.
- Colours are planned in one table, `SCRIPT` in `uniforms.ts`, with one value per knob for day and night.

## How each thing is made

All in `apps/client/src/scenes/look-trial/`.

| Thing                 | Recipe                                                                                                                                                                                                                 | File                            |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Surface shader        | Patches on three's Lambert and Standard materials, so shadows, the light pool and the flashlight still work. Adds leaf translucency, detail texture, moss, haze by distance, dark places, and colour loss by moonlight | `material.ts`                   |
| Broadleaf trees       | 9–11 rounded masses, two smaller ones on each to break the outline, a solid dark core, then leaf cards that take the mass's normal                                                                                     | `plants.ts`                     |
| Conifers              | 23–26 tiers of narrow folded boughs and a thin core. A wide core showed as a black hexagon                                                                                                                             | `plants.ts`                     |
| Dappled shade         | The crowns' shadow material cuts noise gaps that line up along the light through the whole crown, so sun and moon land in pools. **This did more for the picture than any other single step**                          | `dappledDepth` in `material.ts` |
| Grass and undergrowth | Curved blades thick in drifts and along the trail's lip; ferns, hostas, shrubs, foxgloves and fallen leaves each in groups of their own                                                                                | `look-trial.ts`                 |
| Ground                | Sculpted grid with banks beside the trail; three painted floors (earth, litter, turf) blended by their height                                                                                                          | `ground.ts`, `layout.ts`        |
| Sky                   | Gradient, clouds from blended round puffs on flat feet, stars, moon                                                                                                                                                    | `sky.ts`                        |
| Textures              | Painted at load on canvases or from noise; nothing is downloaded                                                                                                                                                       | `textures.ts`                   |
| Light on people       | Sky light on the upper edges plus a camera-side fill (warm by day, cool at night), because the player's back faces the camera and the sun is ahead                                                                     | `EDGE` in `material.ts`         |
| Firelight             | 2350 K, intensity 17 at night and 4 by day. Redder or stronger turned the frame orange                                                                                                                                 | `tune` in `look-trial.ts`       |

## The player

`scripts/look-trial/build-body.ts` sculpts the figure from distance functions (`sdf.ts`), simplifies it, bakes shading into vertex colours, and copies skin weights from `player-female.glb`. It writes `body.bin`, and the same input gives the same file. `player.ts` binds it to the game's own skeleton; the old body stays in the model undrawn, because foot contact and arm clearance read it.

- Head shapes are drawn at life size, then scaled by `HEAD_SCALE` (1.13) and lowered by `DROP`.
- A shell must follow its own folds (`shirtOuter`), or folds tear holes in it.
- A flat spot in a distance field gives a zero normal, which shades as NaN and blooms into white specks. `sdf.ts` guards it and a test checks it.
- Plaid is drawn in the shader in the bind pose; the `kind` attribute picks the cloth.

Triangles by part (42.8 k in all, one draw, 754 KB, about 455 KB gzipped):

| Kind      | Parts                                                                             | Triangles |
| --------- | --------------------------------------------------------------------------------- | --------- |
| Hairstyle | hair                                                                              | 9.7 k     |
| Garments  | flannel, collar, cuffs 9.1 k; tee 1.5 k; trousers, belt 3.8 k; boots, socks 5.9 k | 20.2 k    |
| Gear      | pack, straps, bedroll                                                             | 5.6 k     |
| Body      | head, brows, hands                                                                | 6.8 k     |

To support customization, each part has to be written as its own mesh with tintable colours. Today they are merged with baked colours, only the feminine body is replaced, and appearance choices do nothing.

## Running it

From `apps/client`:

```sh
npx tsx scripts/look-trial/build-body.ts      # after changing the player; about 15 s
VITE_DEBUG_HANDLES=true npx vite build --outDir dist-e2e
npx vite preview --outDir dist-e2e --port 5373
npx tsx scripts/look-trial/shot.ts out.png portrait NIGHT look=trial 1.2
```

- `shot.ts` also prints draws and triangles for the frame. Pixel ratio 1.2 is enough while iterating; use 3 for finals.
- Run at most two captures at once on four cores.
- **Stop the preview server before `perf:check` or `e2e`.** Its lock stops both from starting.
- The software renderer uses one point light and no real flashlight beam unless `&stats=1` or `WARM=1`. Check both ways: the beam burned the pale trail white, and only the full pool showed it.
- `OVERDRAW=1` with `"look=trial&debug=gl&nopost"` draws how often each pixel is painted (5/255 a layer).
- `perf:check` measures the game without the flag. It says nothing about the trial.

## Cost

Medium, at the start of the game, with the full light pool a phone uses (`&stats=1`):

|                             | Stage 1                      | Now       | Budget |
| --------------------------- | ---------------------------- | --------- | ------ |
| Triangles, portrait         | 6.18 M (one shadow light)    | 701 k     | 800 k  |
| Triangles, landscape        | 6.18 M (one shadow light)    | 861 k     | 800 k  |
| Draws, portrait / landscape | 115 / 118 (one shadow light) | 183 / 192 | 600    |
| Shader programs             | not measured                 | 39–42     | 60     |
| GPU memory                  | not measured                 | 105 MB    | 256 MB |

Low draws 273 k triangles in 87 draws, without shadows (portrait, one light). The player is about 43 k triangles in the picture and again in each shadow map that includes them. Overdraw in the upper part of the portrait day frame, after the depth test: 2.5 layers on average, 8 or more in the worst 1%. **Frame rate on a real phone is not measured.**

How it got there, all in `scatter.ts` and `plants.ts`:

- Plants are kept in small cells. Each frame the camera moves, only cells in view are drawn, with one of up to three models by distance. Each tree is its own cell.
- The solid balls inside the crowns were two thirds of every tree, hidden behind leaves. They are now 20 or 80 triangles instead of 180. Far crowns use fewer, larger leaf cards.
- Pebbles 2–6 cm wide had 1,280 triangles each. They have at most 180 now.
- Shadows come from stand-ins: a crown's masses without cards, coarse trunks, and simple ferns only near the camera. The stand-ins have no instances except while a shadow map is drawn. The gap pattern in `dappledDepth` still makes the pools of light.
- The flashlight draws a shadow map of its own, so it only gets casters within 14 m. A capture without `&stats=1` or `WARM=1` misses this cost.

Models change at once as you walk towards them. That pop has not been looked at in motion.

## Tried and dropped

- Cracks and painted pebbles in the earth texture: read as paving and bubbles. Now dabs of tone with small stones.
- Crowns of few, separate masses: read as topiary balls.
- Heavy moss on stones: neon patches.
- Noise-threshold clouds: blurry overcast.
- Full leaf translucency at night: neon leaves in moonlight. Now 40%.
- Eye sockets and mouth carved as geometry: harsh and jagged. The mouth is now a shallow line drawn on the surface.
- Multiplying the look's fire intensity each frame: it compounds to zero. Set it outright.

## Stage 2, in order (from the supervisor's review)

1. **Run on a phone with the same picture.** Medium is 800 k triangles including shadows; Low as well. Ideas: simpler crown masses with cards only on the silhouette and near side; three distance models, then billboards past about 35 m; low-poly shadow proxies, updated less often far away; grass near the camera only, over painted ground that matches its colour; area culling; a player of about 15 k with a normal map. Compare each step with the stage 1 frames and undo it if the picture changes. Measure overdraw. Give the supervisor a playable build early, even at twice the budget.
2. **Make the player an adult.** They read as about 12. Smaller head, longer legs and torso, broader build, stronger jaw and brow, a slightly weary face. Keep the hair, flannel, pack and boots. Fix the ragged collar and hem; darker, thinner soles.
3. **Remove the fine dot or weave pattern** in ground shadows and on cloth. Suspect shadow sampling noise; the cause is not confirmed.
4. **Walkable:** random angles, flashlight beam, idle, walk, run and crouch recordings, tree collision.
5. **Dread:** one slightly wrong thing in every view. The chairs barely read from the camp. Lift the undersides of night crowns off black.

It must work for a generated forest, so no fixing the look by placing things by hand. The 16 framing trees in `forest()` are hand-placed today.

## Known problems outside the trial

- PR #322 conflicts with `main` through #270 (`contact-shadows.ts`, `terrain-view.ts`, their test and the generated content index), to be settled on #270's branch.
- `drawn-ground.test.ts` takes about 4.2 s against a 5 s limit and timed out in two full local runs.
- `inventory.spec.ts:106` hits its 60 s limit locally, on the base commit as well.
