# The look trial (#315)

A stylized look for one real scene, behind `?look=trial` or **New look (trial)** in the main menu, in dev, end-to-end and `VITE_TEST_KIT=on` review builds (`&stats=1` adds the frame-rate overlay: one line on a phone, tap for the rest). Ordinary builds contain none of it. This is the working recipe: what the picture is made of, how to run it, what was dropped, and what is left.

**Status:** a fresh blind review of 31 frames at 49815bf failed: median 6, lowest 5. It asked for light on the threat at night, smaller and less repetitive leaves, a subject in every place, and more dread by day. The frames now in `docs/screenshots/look-trial-315/` answer that and wait for the next review. People and creatures are reworked under #326.

## The picture

From the camp, a honey-coloured trail winds between two big oaks to a lookout tower on a knoll. It passes an abandoned campsite whose four chairs all face a dark gap in the trees. At night one window in the tower is lit. By day it is lush late summer; the dread comes from the dark places and the things that are slightly wrong.

- Player spawns at (2, 0, 0) facing −Z. Fire at (0, 0). Tower at (−0.6, −78). Campsite at (7.6, −18.5).
- The light comes from ahead and to the left, so the view is backlit. By day it is a low, late sun (`SUN_DIRECTION` in `uniforms.ts`); at night, the game's moon. Shadows fall towards the player.
- Colours are planned in one table, `SCRIPT` in `uniforms.ts`, with one value per knob for day and night.

## How each thing is made

All in `apps/client/src/scenes/look-trial/`.

| Thing                 | Recipe                                                                                                                                                                                                                                                                                                                                                              | File                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Surface shader        | Patches on three's Lambert and Standard materials, so shadows, the light pool and the flashlight still work. Adds leaf translucency, detail texture, moss, haze by distance, dark places, and colour loss by moonlight                                                                                                                                              | `material.ts`                   |
| Broadleaf trees       | 9–11 rounded masses, two smaller ones on each to break the outline, a solid dark core, then leaf clusters that take the mass's normal. **The vertex shader turns every cluster to the camera** (`aCard`), so none is seen edge-on, and folds away those behind the mass. Crowns take only 55% of the shadow cast on them, or leaves shade each other in black blots | `plants.ts`                     |
| Conifers              | Three shapes (full, old with gaps, young). A list of boughs at uneven heights and lengths; each is a tapering branch out of the trunk with small sprays, two triangles each, that turn about their own length to face the camera. All three distance models use the same boughs, so the outline holds. Short growth crosses the trunk, so it is never a bare pole   | `plants.ts`                     |
| Dappled shade         | The crowns' shadow material cuts noise gaps that line up along the light through the whole crown, so sun and moon land in pools. **This did more for the picture than any other single step**                                                                                                                                                                       | `dappledDepth` in `material.ts` |
| Shadow edges          | three turns its shadow samples by per-pixel noise, which showed as a grid of dots on ground and cloth. `SMOOTH_SHADOWS` replaces it with a fixed 5 × 5 tent from nine samples (three used five)                                                                                                                                                                     | `material.ts`                   |
| What is wrong here    | Broad trunks near the trail have a chest-high hollow turned to whoever comes from the camp; four pale chairs in a perfect row face the dark; the tower window is empty by day and lit at night. The hollows are placed by rule, so a generated forest can use the same rule                                                                                         | `hollow` in `plants.ts`         |
| Grass and undergrowth | Curved blades thick in drifts and along the trail's lip; ferns, hostas, shrubs, foxgloves and fallen leaves each in groups of their own                                                                                                                                                                                                                             | `look-trial.ts`                 |
| Ground                | Sculpted grid with banks beside the trail; three painted floors (earth, litter, turf) blended by their height                                                                                                                                                                                                                                                       | `ground.ts`, `layout.ts`        |
| Sky                   | Gradient, clouds from blended round puffs on flat feet, stars, moon                                                                                                                                                                                                                                                                                                 | `sky.ts`                        |
| Textures              | Painted at load on canvases or from noise; nothing is downloaded                                                                                                                                                                                                                                                                                                    | `textures.ts`                   |
| Light on people       | Sky light on the upper edges plus a camera-side fill (warm by day, cool at night), because the player's back faces the camera and the sun is ahead                                                                                                                                                                                                                  | `EDGE` in `material.ts`         |
| Light at night        | The flashlight falls off so steeply that near grass burned out before a figure showed. `LtDirect` compresses anything above a level, by kind of surface. The beam aims 7 m ahead of the player and 0.4 m up (`aimBeam`), or upright it hits the ground at the threat's feet                                                                                         | `material.ts`, `look-trial.ts`  |
| Leaves near you       | A conifer's sprays fold away one by one from 3.3 m to 1.7 m. A whole tree melts when the camera is 3.7 m to 2.1 m from its trunk: by multisample coverage, so there is no dot pattern; Low has no samples and uses the noise of `OccluderFade`                                                                                                                      | `material.ts`                   |
| Firelight             | 2550 K, intensity 14 at night and 4 by day. Moon shadows are at 62%, or they show as rust-red stains by the fire                                                                                                                                                                                                                                                    | `tune` in `look-trial.ts`       |

## What makes it uneasy

A reviewer liked the speed test but asked whether it was a horror game. The daylight stays rich; the unease comes from what is in it:

- **Two of the Hollowed**, former campers. One sits among the four chairs with its back to the trail. One stands at the bend, facing the camp, with a hole through its chest. They are still studies and do nothing.
- **Drag marks**: two heels' worth of furrow from the camp up the trail (`DRAG_LINE`, `aDrag` in `ground.ts`). They also break up the bare foreground.
- **Someone in the tower window**, and trunks that have opened towards the trail.
- **One guardian** by the log at the fire, watching the way ahead. Its eyes glow only at night.

`scripts/look-trial/build-figures.ts` sculpts them with the player's tools (`figures.ts` draws them): Hollowed 5.8 k and 5.9 k triangles (112 and 115 KB), guardian 4.6 k (87 KB). None has a skeleton. They are placed by hand and are not part of the simulation.

## What people left

`traces.ts`, placed by rule, seeded, with no hand placement except the chopping block and boot at the camp. One material for all of it.

- **Eight traces**: lantern post, washing (one shirt with its chest worn through), stick effigy with an empty ring for a chest, cabin corner, tarp shelter, torn pack, a lone chair facing a tree, a scratched-out sign. `leaveTraces` keeps them 7.6 m apart, off the trail, clear of trees, and picks the kind whose nearest twin is farthest away. Dark places get only the effigy, chair and lantern. Undergrowth keeps clear of them.
- **Season**: lush late summer (owner's choice, `bible.md`): varied greens, moss and grass underfoot. One broadleaf or shrub in fifteen has turned yellow, and a few leaves are down.
- **Shade by day** is a cool, readable green with light thrown up from the ground. Black is kept for hollows and doorways.
- **Things hung from boughs**: twig figures over the trail, and stick figures or red rags in the woods, more of them the further you stray. Nothing hangs within 2.6 m of the camera. This is what gives dense conifers a subject: nothing larger fits between them.
- **A watcher** at the edge of every dark place: a tall black shape with two pale eyes, not drawn within 13 m.
- **Lanterns** light the three nearest at night from the surface shader (`ltLamps`), with no shadows and no extra lights in the pool.

## Walking in it

- `steer.ts` bends the player's own input round trunks, tent, chairs and the standing figure, and back from the forest's edge, which ends in front of the tower. The simulation still decides where the player is, and knows nothing of these trees: this is a stand-in for real collision, for the trial only.
- `ltClear` in `material.ts` folds leaves right in front of the camera, and a trunk the camera is up against disappears whole (`opens`), so nothing hides the player. `ltClear` only touches what stands more than about a metre above the plant's foot; an earlier rule by camera height removed the grass from close-ups.
- The ambience of the campground's edge suits the scene. The game's only footstep recording is leaf litter, so bare dirt sounds leafy.

## The player

`scripts/look-trial/build-body.ts` sculpts the figure from distance functions (`sdf.ts`), simplifies it, bakes shading into vertex colours, and copies skin weights from `player-female.glb`. It writes `body.bin`, and the same input gives the same file. `player.ts` binds it to the game's own skeleton; the old body stays in the model undrawn, because foot contact and arm clearance read it.

- Head shapes are drawn at life size, then scaled by `HEAD_SCALE` (0.955). At 1.13 the player read as a child of 10 to 13.
- Every cut edge of the shirt gets a rolled bead. A bare thin shell comes out torn.
- Meshes can be coarse, since normals come from the distance field; only the outline shows it. A 5,000-triangle copy follows in the index for shadow maps (`BodyMesh`).
- A shell must follow its own folds (`shirtOuter`), or folds tear holes in it.
- A flat spot in a distance field gives a zero normal, which shades as NaN and blooms into white specks. `sdf.ts` guards it and a test checks it.
- Plaid is drawn in the shader in the bind pose; the `kind` attribute picks the cloth.

Triangles by part (30.0 k in all, one draw, 560 KB):

| Kind      | Parts                                                                             | Triangles |
| --------- | --------------------------------------------------------------------------------- | --------- |
| Hairstyle | hair                                                                              | 5.3 k     |
| Garments  | flannel, collar, cuffs 7.2 k; tee 1.4 k; trousers, belt 2.6 k; boots, socks 3.8 k | 15.0 k    |
| Gear      | pack, straps, bedroll                                                             | 3.5 k     |
| Body      | head, brows, hands, eyes                                                          | 6.2 k     |

To support customization, each part has to be written as its own mesh with tintable colours. Today they are merged with baked colours, only the feminine body is replaced, and appearance choices do nothing.

## Running it

From `apps/client`:

```sh
npx tsx scripts/look-trial/build-body.ts      # after changing the player; about 15 s
npx tsx scripts/look-trial/build-figures.ts   # the Hollowed and the guardian
VITE_DEBUG_HANDLES=true npx vite build --outDir dist-e2e
npx vite preview --outDir dist-e2e --port 5373
npx tsx scripts/look-trial/shot.ts out.png portrait NIGHT look=trial 1.2
```

- `shot.ts` also prints draws and triangles for the frame. Pixel ratio 1.2 is enough while iterating; use 3 for finals.
- Run at most two captures at once on four cores.
- **Stop the preview server before `perf:check` or `e2e`.** Its lock stops both from starting.
- The software renderer uses one point light and no real flashlight beam unless `&stats=1` or `WARM=1`. Check both ways: the beam burned the pale trail white, and only the full pool showed it.
- `TOUCH` walks and looks with real touches. `UNTIL_Z=-14` draws nothing until the player is that far up the trail, then holds the game still, because at a few frames a second they overshoot (the steering too: check the forest's edge with `UNTIL_Z=-999`). `CAMS` takes free cameras; `TOP=1` lists the dearest draws.
- `OVERDRAW=1` with `"look=trial&debug=gl&nopost"` draws how often each pixel is painted (5/255 a layer).
- `perf:check` measures the game without the flag. It says nothing about the trial.

## Cost

Medium, at the start of the game, with the full light pool a phone uses (`&stats=1`):

|                             | Stage 1                      | Now                       | Budget |
| --------------------------- | ---------------------------- | ------------------------- | ------ |
| Triangles, portrait         | 6.18 M (one shadow light)    | 501 k                     | 800 k  |
| Triangles, landscape        | 6.18 M (one shadow light)    | 642 k                     | 800 k  |
| Draws, portrait / landscape | 115 / 118 (one shadow light) | 211 / 222                 | 600    |
| Shader programs             | not measured                 | 40 (before the traces)    | 60     |
| GPU memory                  | not measured                 | 86 MB (before the traces) | 256 MB |

Programs and memory come from the overlay in one portrait day frame shortly before the last fixes. Low drew 330 k triangles in 101 draws, without shadows (landscape day). Overdraw in the upper part of the portrait day frame, after the depth test, was 2.9 layers on average. **Frame rate on a real phone is not measured.**

How it got there, all in `scatter.ts` and `plants.ts`:

- Plants are kept in small cells. Each frame the camera moves, only cells in view are drawn, with one of up to three models by distance. Each tree is its own cell.
- The solid balls inside the crowns were two thirds of every tree, hidden behind leaves. They are now 20 or 80 triangles instead of 180. Far crowns use fewer, larger leaf cards.
- Pebbles 2–6 cm wide had 1,280 triangles each. They have at most 180 now.
- Shadows come from stand-ins: a crown's masses without cards, five ragged skirts for a conifer (a level hem drew a level line across the trunk), coarse trunks, and simple ferns only near the camera. The stand-ins have no instances except while a shadow map is drawn. The gap pattern in `dappledDepth` still makes the pools of light.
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

## What is left

Done since stage 1: the triangle budget, the grown-up player, the dot grid, the leaf edges, and a first pass at unease by day.

1. **Frame rate on a real phone.**
2. **Motion:** models switching with distance and leaf clusters turning as the camera moves, at a real frame rate.
3. **Real collision** in the simulation, in place of `steer.ts`. The Hollowed and the guardian need skeletons and clips.
4. The camera can end up inside a chair or other left-behind thing. Some places off the trail still have no subject. The creature's shadow in the beam is short.
5. Grass still ends in a hard edge at the trail. Shadows on Low.

It must work for a generated forest, so no fixing the look by placing things by hand. The 16 framing trees in `forest()` are hand-placed today.

## Known problems outside the trial

- PR #322 conflicts with `main` through #270 (`contact-shadows.ts`, `terrain-view.ts`, their test and the generated content index), to be settled on #270's branch.
- `drawn-ground.test.ts` takes about 4.2 s against a 5 s limit and timed out in two full local runs.
- `inventory.spec.ts:106` hits its 60 s limit locally, on the base commit as well.
