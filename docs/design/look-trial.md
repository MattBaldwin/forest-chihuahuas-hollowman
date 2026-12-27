# The look trial (#315)

A stylized look for one real scene, behind `?look=trial` or **New look (trial)** in the main menu, in dev, end-to-end and `VITE_TEST_KIT=on` review builds (`&stats=1` adds the frame-rate overlay: one line on a phone, tap for the rest). Ordinary builds contain none of it. This is the working recipe: what the picture is made of, how to run it, what was dropped, and what is left.

**Status:** five blind reviews failed (the latest, 0ed8abc8: lowest 6.5, median 7.5; the bar is 7 and 8). The code has been reworked since and has not been reviewed again. Every picture and film in `docs/screenshots/look-trial-315/` is from 90e0a37c, with two new seeds chosen before any picture was seen (8821 and 3046).

## The picture

From the camp, a honey-coloured trail winds between two big oaks to a lookout tower on a knoll. It passes an abandoned campsite whose four chairs all face a dark gap in the trees. At night one window in the tower is lit. By day it is lush late summer; the dread comes from the dark places and the things that are slightly wrong.

- Player spawns at (2, 0, 0) facing −Z. Fire at (0, 0). Tower at (−0.6, −78). Campsite at (7.6, −18.5).
- The light comes from ahead and to the left, so the view is backlit. By day it is a low, late sun (`SUN_DIRECTION` in `uniforms.ts`); at night, the game's moon. Shadows fall towards the player.
- Colours are planned in one table, `SCRIPT` in `uniforms.ts`, with one value per knob for day and night.

## How each thing is made

All in `apps/client/src/scenes/look-trial/`.

| Thing                 | Recipe                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | File                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| Surface shader        | Patches on three's Lambert and Standard materials, so shadows, the light pool and the flashlight still work. Adds leaf translucency, detail texture, moss, haze by distance, dark places, and colour loss by moonlight                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `material.ts`                   |
| Broadleaf trees       | 9–11 rounded masses, two smaller ones on each to break the outline, a solid core with leaves painted on it (`HEART`; plain, it showed as a blurred ball), then leaf clusters that take the mass's normal. **The vertex shader turns every cluster to the camera** (`aCard`), so none is seen edge-on, and folds away those behind the mass. Crowns take only 55% of the shadow cast on them, or leaves shade each other in black blots                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `plants.ts`                     |
| Conifers              | Three shapes (full, old with gaps, young). A list of boughs at uneven heights and lengths; each is a tapering branch out of the trunk with small sprays, two triangles each, that turn about their own length to face the camera. All three distance models use the same boughs, so the outline holds. Short growth crosses the trunk, so it is never a bare pole                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `plants.ts`                     |
| Dappled shade         | The crowns' shadow material cuts noise gaps that line up along the light through the whole crown, so sun and moon land in pools. **This did more for the picture than any other single step**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `dappledDepth` in `material.ts` |
| Shadow edges          | three turns its shadow samples by per-pixel noise, which showed as a grid of dots on ground and cloth. `SMOOTH_SHADOWS` replaces it with a fixed 5 × 5 tent from nine samples (three used five)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `material.ts`                   |
| What is wrong here    | Broad trunks near the trail have a chest-high hollow turned to whoever comes from the camp; four pale chairs in a perfect row face the dark; the tower window is empty by day and lit at night. The hollows are placed by rule, so a generated forest can use the same rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `hollow` in `plants.ts`         |
| Grass and undergrowth | Curved blades thick in drifts and along the trail's lip; ferns, hostas, shrubs, foxgloves and fallen leaves each in groups of their own                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `look-trial.ts`                 |
| Ground                | Sculpted grid with banks beside the trail; three painted floors (earth, litter, turf) blended by their height                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `ground.ts`, `layout.ts`        |
| Contact shadow        | The soft blob under the feet was level, and the sculpted banks cut it along one ground triangle: a hard wedge on the path. In the trial it lies on the slope and clears the ground round its rim (`ContactShadows.slopeOf`), and feet stand on the triangles as drawn (`drawnHeight`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `ground.ts`                     |
| Sky                   | Gradient, clouds from blended round puffs on flat feet, stars, moon                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `sky.ts`                        |
| Textures              | Painted at load on canvases or from noise; nothing is downloaded                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `textures.ts`                   |
| Light on people       | Sky light on the upper edges plus a camera-side fill (warm by day, cool at night), because the player's back faces the camera and the sun is ahead                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `EDGE` in `material.ts`         |
| Light at night        | The flashlight falls off so steeply that near grass burned out before a figure showed. `LtDirect` compresses anything above a level, by kind of surface. The beam aims 7 m ahead of the player and 0.4 m up (`aimBeam`), or upright it hits the ground at the threat's feet. Upright it is 25° wide, so the ground round the target is lit too                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `material.ts`, `look-trial.ts`  |
| Leaves near you       | A conifer's sprays fold away one by one from 3.3 m to 1.7 m, and boughs across the line from the camera to the player fold back. Trees are kept out of the way by the camera (see below). What people left goes **over time, not distance** (`Openings`): 1.9 m from the box round a post or a chair, 0.5 m from a tent, a dissolve of 0.24 s starts and always finishes; coming back takes 25 cm more, so nothing flickers on the line. Measured by distance, a tree vanished between two frames of a walk, and whoever stopped half way stood before a ghost. A lantern's light goes with its lantern (`glowMaterial`). The dissolve is by multisample coverage, so there is no dot pattern; Low has no samples and uses the noise of `OccluderFade`. A prop darkens as it goes, or a pale candle outlasts the rest; broad leaves shrink away inside 2.7 m, and the solid heart of a crown or shrub goes before the leaves in front of it. `&fade=off` turns the melting off | `material.ts`                   |
| Firelight             | 2550 K, intensity 14 at night and 4 by day. Moon shadows are at 62%, or they show as rust-red stains by the fire                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `tune` in `look-trial.ts`       |

## What makes it uneasy

A reviewer liked the speed test but asked whether it was a horror game. The daylight stays rich; the unease comes from what is in it:

- **Two of the Hollowed**, former campers. One sits among the four chairs with its back to the trail. One stands at the bend, facing the camp, with a hole through its chest. They are still studies and do nothing.
- **Drag marks**: two heels' worth of furrow from the camp up the trail (`DRAG_LINE`, `aDrag` in `ground.ts`). They also break up the bare foreground.
- **Someone in the tower window**, and trunks that have opened towards the trail.
- **One guardian** by the log at the fire, watching the way ahead. Its eyes glow only at night.

`scripts/look-trial/build-figures.ts` sculpts them with the player's tools (`figures.ts` draws them): Hollowed 5.8 k and 5.9 k triangles (112 and 115 KB), guardian 4.6 k (87 KB). None has a skeleton. They are placed by hand and are not part of the simulation.

## What people left

`traces.ts`, placed by rule, seeded, with no hand placement except the chopping block and boot at the camp. One material for all of it.

- **Twelve traces**: lantern post, washing (one shirt with its chest torn out), three tents, tarp shelter, roofed cabin with a lit window, cabin corner, stick effigy with an empty ring for a chest, torn pack, a lone chair turned to the trees, a scratched-out sign.
- **A lure from anywhere** (`lures.ts`): `leaveTraces` first places lures (lamps, tents, roofs, the shelter, washing, a chair), each where it gives the most seeded viewpoints something they lack, with trees counted as hiding what is behind them. Then it fills in small finds. The rule is tested from 400 other seeded spots: every spot has a lure round it, at least 85% within an eighth of a turn either way, and at least half in an upright phone's own narrow view. Everything is 5.4 m apart or more, off the trail and clear of trees; undergrowth and stones keep clear of it.
- **Something wrong in sight** (`wrong`): a black doorway, a watcher, an effigy, a chair with its back to you. Tested the same way: at least 85% of spots have one round them.
- **Every five seconds of the walk**: something wrong stands beside the trail about every 13 m (`STRIDE`): a row of boots walking into the trees, a cairn with a figure on it, an effigy, a chair facing a trunk. Tested. Nothing is left within 2.6 m of the standing Hollowed, or 4 m on the side people come from, so nothing hides it.
- **Season**: lush late summer (owner's choice, `bible.md`): varied greens, moss and grass underfoot. One broadleaf or shrub in fifteen has turned yellow, and a few leaves are down.
- **Shade by day** is a cool, readable green with light thrown up from the ground. Black is kept for hollows and doorways.
- **Things hung from boughs**, in a few places only: twig figures over the trail 24 m apart, and stick figures or red rags round the dark places. `tie` (`hang.ts`) starts from the branches the tree models really have, so no rope ends in the air. Each hangs by a loop from a bough of its own, a metre from the trunk, and stays clear of everything else people made over its whole height (`hangings`, tested over many seeds).
- **The standing Hollowed** (`stalker.ts`) is deep in the trees by day, half behind an oak, and gone when someone comes near. At night it stands where the trail bends. It only ever moves while nobody looks.
- **A watcher** at the edge of every dark place, half behind the nearest trunk, and never within 13 m. At night it is a tall black shape with two pale eyes. By day a solid one read as a cardboard cut-out, so there it is a soft-edged shade without eyes that comes and goes, about twenty seconds in each minute (`lurks`).
- **Lanterns** light the ground round them at any distance, from the surface shader. `lamp-map.ts` bakes a small map once: for each square metre, up to three lanterns that reach it. There is one lookup a pixel however many lanterns there are, no lights in the pool and no hand-over. Lit grass turns amber, not green: `ltAmber` moves part of a leaf's green to amber under a warm light, and near a lantern the blue that moonlight lays over everything turns amber too instead of being lifted, which used to uncover plain green grass. Lamplight only adds: the colour of a surface goes from moonlight to amber by the lamp's share of the light on it (`ltFlame`), and ground facing a lamp above it takes more. Tinted by distance alone, grass under a lamp was darker than with the lamp out.

**Figures of branches** (`sticks.ts`). `branch` is a crooked limb that thins, swells at its knots and forks; `binding` is cord round a joint; `scrap` is a torn strip of cloth. A `Builder(true)` makes the same figure in a fifth of the triangles, for far away and for shadows. It draws the same numbers from the seeded generator, so no limb moves when the models change; a test compares their outlines. Without it one place of 64 drew 757 k of 715 k.

## The trail

It is at its widest in the camp and closes in on the way out (`closing` in `layout.ts`), with darker, damper earth, litter, roots across it by rule (`roots`) and puddles where the ground is level (`aWet`).

## Cloth

Canvas has no texture. `material.ts` works out folds, dirt and threads from where a point is on the sheet. Tension folds fan out in straight lines from each peg and from the ridge; an earlier version drew them where a noise crossed a level, and those lines close into whorls. The threads show only from close up, because any finer on the screen they turn into dots. Props share one material with timber, so a vertex is marked by its uv: `CLOTH_UV` for plain cloth, `PEG_UV` for a sheet with pegs, `ROOM_UV` for a tent's inside (no moonlight; the wall the sun is on glows, and a little of the fire's warmth gets in at night).

Tents and tarps follow the ground where they stand (`settle`), or the slope comes up through the floor. Beyond 14 m, and for their shadows, they are a cheaper model without furniture.

## Stones

One slanted plane rules a boulder; two or three smaller blocks make its shoulders and ledges. Moss and lichen are noise in space: a flat picture is drawn out into streaks on a steep face. Slopes for lighting are taken over blocks of 2 × 2 pixels, so the finest noise is kept out of them. Everything scattered stands on the ground as drawn (`drawnHeight`); on the smooth ground small stones hung up to 26 cm in the air on the tower's hill.

## The horizon

Two far lines of trees are painted in the sky shader, for no triangles. On Low they stand in for every tree past 63 m, which is where most of its saving comes from.

## Walking in it

- `steer.ts` bends the player's own input round trunks, tents, huts, logs, big rocks, chairs and the standing figure, and back from the forest's edge, which ends in front of the tower. The simulation still decides where the player is, and knows nothing of these trees: this is a stand-in for real collision, for the trial only.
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

The worst of 65 places on 7968e041: the start of the game, 60 random places and headings, and four with people in view. Shadows and the full light pool a phone uses are included:

|                          | Medium                    | Limit  | Low          | Limit  |
| ------------------------ | ------------------------- | ------ | ------------ | ------ |
| Triangles                | 698 k                     | 715 k  | 259 k        | 290 k  |
| Draws                    | 253                       | 600    | 123          | 300    |
| Shader programs, solo    | 44                        | 60     | 37           | 40     |
| GPU memory (older frame) | 86 MB (before the traces) | 256 MB | not measured | 128 MB |

Programs are counted after the loading-screen warm-up a phone runs, in single player. They were 85 (Low 73): `compileAsync` compiles everything in the scene graph, drawn or not, so the old body under the player, the old sky and the old fire ring were all built. The warm-up now leaves out a mesh on no layer (`layers.disableAll()`), and in the trial's single player it skips the stand-ins for players who join, fall or are cut, because nobody else exists there. Co-op keeps them, so it is still over. The ordinary game is unchanged at 75 (Low 66), over its limits. Memory comes from the overlay in an older frame. Low draws no shadows. Overdraw in the upper part of the portrait day frame, after the depth test, was 2.9 layers on average. **Frame rate on a real phone is not measured.** To time the melting there, open a review build with `?look=trial&stats=1`, then again with `&fade=off`, standing in the same place among trees.

How it got there, all in `scatter.ts` and `plants.ts`:

- Plants are kept in small cells. Each frame the camera moves, only cells in view are drawn, with one of up to three models by distance. Each tree is its own cell.
- `Scatter` has a limit for everything drawn (695 k on Medium, 275 k on Low), and counts the ground, the props too big to scatter and all bodies towards it. Where the dearest direction would go over it, simpler models take over sooner. How far things are drawn does not change. Plants and trees give way first: what people made keeps its finest model out to 12 m on Medium and 6 m on Low (`keep`), because its simple model has no ropes, ties or patches. A test walks a grid of places with the limit squeezing hard and runs up to the tent from eight sides. The cost is taken for the dearest direction and not the current one, and finer models only come back 10 m further on, because the follow camera circles the player: otherwise models would switch to and fro as someone turns on the spot. A change takes seconds, so a bank of plants does not switch at once. Near things count twice in shadow, for the flashlight has a map of its own. Without the limit a random viewpoint took up to 805 k, although 21 places along the trail never took more than 714 k: measure at random places, not only on the way. The shares of the distance it may try go down to 0.2; when they stopped at 0.45, one place of 64 went over the hard cap.
- The solid balls inside the crowns were two thirds of every tree, hidden behind leaves. They are now 20 or 80 triangles instead of 180. Far crowns use fewer, larger leaf cards.
- Pebbles 2–6 cm wide had 1,280 triangles each. They have at most 180 now.
- Shadows come from stand-ins: a crown's masses without cards, five ragged skirts for a conifer (a level hem drew a level line across the trunk), coarse trunks, and simple ferns only near the camera. The stand-ins have no instances except while a shadow map is drawn. The gap pattern in `dappledDepth` still makes the pools of light.
- The flashlight draws a shadow map of its own, so it only gets casters within 14 m. A capture without `&stats=1` or `WARM=1` misses this cost.

**Edge light** (`ltBroad`) fades out on anything narrower than about 28 pixels across and is gone under 9, measured from how fast the surface turns, so it covers small near things as well as far ones. Without it a far figure's outline at night broke into bright steps. It made no difference to the logs' edges, which are the case below.

**One way to draw a set piece.** Tower, tent and chairs go through `Scatter` as well, single as they are. An instanced and a plain mesh with the same material need a shader program each, so mixing them costs two on Low, which has three to spare.

**Dark feet in a beam.** A blade's foot is painted so dark that a flashlight hardly shows on it and the blue of the moon wins: the blade looks cut in two. In warm light at night leaves and grass therefore have a least colour (`fill` in `material.ts`), which stands for what the blades round them scatter.

**Antialiasing** is on: the phone's preset (Medium) draws the scene into a half-float target with 4 samples a pixel, and turning it off is plainly worse. The steps still seen on hard edges come from only 4 samples, averaged before tone mapping, and from a picture drawn at 2 pixels a point and stretched to the iPhone's 3. The samples take about 63 MB on an iPhone-sized screen (1688 × 780 × 4 samples × 12 bytes of colour and depth). SMAA on top of it softens edges a little more, but the presets are shared with the normal game. What either costs in time is not measured.

**Changing models without a jump.** When a plant or tree goes from one model to the next, both are drawn for 0.4 s and each pixel shows exactly one of them, by complementary dots (`TURN`). A share of each in every pixel would let what is behind them through. Drawing both costs triangles, so there is a hard cap above the ordinary limit (711 k on Medium, 286 k on Low): when it is reached the next change waits, and only if waiting would break the cap does a model change at once.

**Nothing solid comes between the camera and the player.** `BlockCollider` (`boom.ts`) wraps the game's own camera collider and shortens the boom before a trunk, tent, hut or rock is in the way. How far is a function of where everything stands, not of time, so the picture is the same however fast you turn. Around each block the allowed distance is a cone in the _logarithm_ of distance: the player's size on screen goes as 1/distance, so an even slope in the logarithm is an even change of size. Cones that overlap merge. It also keeps the camera above the sculpted ground when looking up.

Measured limits, player's size from frame to frame at 30 a second: walking straight at most 4%, running 7%, turning 5% per degree. Two cases exceed that: walking sideways past a trunk right behind the player (up to about 12% a frame), and turning faster than about 45 to 60° a second (over 7%). A trunk 1.6 m or more to the side leaves at least 55% of the usual distance, one at 1 m about 35%, one at 0.5 m about 20%. Young spruces are too thin to count; their boughs and tops fold aside instead.

**Other things in the camera's way** dissolve with one value for the whole tree: trunk, branches, needles and the shadow on the ground. A tree takes 0.13 s, anything else 0.24 s. With 4 samples a pixel there are only five shades, and a whole tree going through them together goes in visible steps; `SPREAD` shifts each pixel by up to half a shade, so they cross over in their own time.

**Shadows of trees** are chosen by where they fall, not by how far off the tree is: a tree casts if its shadow, from foot to the tip along the sun, crosses the picture and comes within 40 m of the camera (`scatter.ts`). The shadow then fades by the distance of the ground it lies on, and at the rim of the shadow map (`SMOOTH_SHADOWS`). Chosen by the tree's distance, whole shadows thinned away on ground in plain view: too slowly for the comparison of neighbouring frames, plain to the eye. Low plants and a lamp's casters still thin out over their last 5 m, and leaves within 1.7 m of the lamp thin too, or one leaf at the lens puts out most of the beam. A test walks and turns through two forests and fails if a visible shadow starts or drops.

**The beam's glow** is drawn on the outside of its cone, so from inside there is none. It fades over the last metre before the camera gets in (`glowSeen`).

The films play at 30 frames a second. They are drawn one frame at a time on a stepped clock, so they show what changes between frames and nothing about the speed of a phone. To look for jumps, compare each frame with its neighbours **tile by tile**: the change of the picture as a whole hides a single tree. Slow changes escape that too, so step through the ground by eye at every lantern and every change of model. `PLAY` in `shot.ts` films real touch control with the follow camera, the simulation's clock in step.

## Tried and dropped

- Cracks and painted pebbles in the earth texture: read as paving and bubbles. Now dabs of tone with small stones.
- Crowns of few, separate masses: read as topiary balls.
- Heavy moss on stones: neon patches.
- Noise-threshold clouds: blurry overcast.
- Bark, rock cracks and plates drawn where a noise crosses zero: the lines close into loops and read as map contours, paving or giraffe skin. `furrows` runs a set number of lines up the trunk and lets each open and close.
- Full leaf translucency at night: neon leaves in moonlight. Now 40%.
- Puddles that mirror the sky: they read as pale holes. Now dark, and only where it is level.
- Eye sockets and mouth carved as geometry: harsh and jagged. The mouth is now a shallow line drawn on the surface.
- Multiplying the look's fire intensity each frame: it compounds to zero. Set it outright.

## What is left

Done since stage 1: the triangle budget, the grown-up player, the dot grid, the leaf edges, and a first pass at unease by day.

1. **Frame rate on a real phone.**
2. **Motion:** models switching with distance and leaf clusters turning as the camera moves, at a real frame rate.
3. **Real collision** in the simulation, in place of `steer.ts`. The Hollowed and the guardian need skeletons and clips.
4. The beam shows from behind as a faint volume past the shoulder (`beam.ts`): one extra shader that adds up the light along each line of sight in eight steps. On Low, which has no program to spare, it is still the game's own cone, which cannot be seen from behind. The target's shadow falls straight behind it, so it hardly shows. Two gaps: a teammate's beam has no glow on Medium (switched off along with the game's cone, an oversight), and the cone on Low has not been checked for vanishing from inside. Looking straight down, the beam snaps from long to short, because it follows the game's crosshair point (#273).
5. Grass still ends in a hard edge at the trail. Shadows on Low.

It must work for a generated forest, so no fixing the look by placing things by hand. The 16 framing trees in `forest()` are hand-placed today.

## Proposal for #344: a real dusk

**Not decided. The owner sees pictures before anything changes.**

Today the trial has two lights, day and night. `DUSK` lasts 90 to 150 s, depending on the session preset, and the ordinary game gives it a twilight: an orange glow low in the sky and a third of the stars (`zone-atmosphere.ts`). It has no daylight, though, and the trial reads only daylight, so 8 s after dusk begins the trial shows full night.

- **How long:** as long as the phase, with no change to any rule or timer. The light keeps moving through the whole of it, where today it stops after 8 s.
- **What light:** a third script next to `day` and `night` in `uniforms.ts`. First third: the sun low and amber through the trunks, long shadows across the trail, warm tips on dark blue-green grass. Middle: the sun gone, a rust-coloured band behind the tower, the forest floor already in shade while the crowns still hold light. Last third: blue, lanterns lit one by one, the first eyes.
- **Why:** it is the player's warning to go home, and dread that comes from light leaving, without fog or bare trees.
- **Cost:** colours and one sun direction, so no new shader programs. Longer shadows from a low sun need a look at the shadow map's reach.
- **Dawn** would be the same script backwards, colder; it lasts 30 to 45 s.
- **To settle:** whether the sun may move at all during a phase (shadows crawl), and how dark the last third may get before a flashlight is needed.

## Known problems outside the trial

- PR #322 conflicts with `main` through #270 (`contact-shadows.ts`, `terrain-view.ts`, their test and the generated content index), to be settled on #270's branch.
- `drawn-ground.test.ts` takes about 4.2 s against a 5 s limit and timed out in two full local runs.
- `inventory.spec.ts:106` fails 8 of 8 local runs on this branch and on #270's forest without the trial (01cbaa97), against 0 of 8 on `main`: it needs 53 to 60 s of its 60 s there. The forest of #270 costs it about 5 s; which part is not known yet.
