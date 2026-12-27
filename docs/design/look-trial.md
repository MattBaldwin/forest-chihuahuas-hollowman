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

They are made like the player (see below) and drawn by `figures.ts`. They are placed by hand and are not part of the simulation. The standing one and the dog have joints (`rig.py`) and can walk, but only when a recording asks for it; nothing moves them in play.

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

## The people and the dog

They are sculpted by code in `scripts/look-trial/sculpt/`, with Blender as a Python module (#326). Each is made twice: a dense sculpt nobody ships, and a light mesh that wears the dense one's detail as two textures (colour with soft shading in it, and relief).

| Script                                    | What it does                                                                              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------- |
| `kit.py`, `figure.py`, `people.py`        | Shared tools; posing and cloth; faces, eyes and hair                                      |
| `hands.py`                                | Hands: finger length, knuckles, tendons, nails, creases                                   |
| `strips.py`                               | Ropes, laces and sinews: ribbons that share one painted band at the bottom of the texture |
| `bake.py`                                 | Cuts the light mesh, bakes the dense one onto it, renders the turnarounds                 |
| `hollowed.py`, `player.py`, `guardian.py` | The models                                                                                |
| `rig.py`                                  | Gives the standing Hollowed and the dog joints and skin weights, after they are baked     |

The people start from MakeHuman's CC0 base mesh; the dog is a distance field. Clothes are cut from the body's own surface and dropped on it by Blender's cloth simulation. `pack.ts` writes the `.bin` that `body.ts` reads, with two lighter copies in the index: one drawn from beyond 7 m and one for shadow maps (`showDetail`). `painted.ts` is their material: one shader for all four, and two textures each. The textures are KTX2, so they stay compressed on the graphics card. Eyes only glow at night.

What went wrong, so it doesn't again:

- **Drape and bake the player with the arms held clear of the body** (`EASE`). Against the body they crush the shirt between them, and the bake's rays take sleeve for shirt.
- **The whole face follows the head bone.** Lips that share weight with the neck crumple when the head nods.
- **What hangs on the pack is one stiff piece** on the chest bone, or it bends with the hips.
- **Cut the texture on a smoothed copy of the mesh.** Otherwise every wrinkle becomes its own scrap, and scraps bleed into each other at a distance.
- **What the game measures, it measures on every skin, drawn or not.** The hidden old body's shoes held the new boots above the ground, and its fingers opened the flashlight grip. `dropEnds` moves both out of the way; `GRIP` sets the barrel for these hands.
- **Paint a thin shell by its middle plane, not by its normals.** Smoothed normals turn round at an ear's rim, and the pink inside leaked on to the back.
- **Thin a sculpt evenly first, then by weight.** Blender's Decimate all but keeps every point weighted under 1, so lids and nose held thousands of triangles and the body had none left.
- **No slits or thin shells near the surface.** A shut mouth modelled as a hair-thin gap baked as dark flecks on the chin, and an eyeball under too thin a lid showed through it as a brown patch.
- **Encode films at the rate they were recorded** (`-framerate 30 … -r 30`). ffmpeg's own 25 repeated every fifth frame of a 20-a-second recording, which looks like stutter.
- **Drop faces that lie behind the eyes and lips before baking.** Unwrapped, they land on top of the cheek as dark marks.
- **No strand thinner than a pixel at game distance**, and no loose fur along a back the sun skims: both show as crawling specks.
- **Detail has to fade before it is smaller than a pixel.** Relief, highlights and edge light all fade from 4 to 10 m (`ltNear` in `painted.ts`), and sooner on the dog, whose forms are smaller. Before that, every figure had a dotted white outline at night.
- **Take away before adding.** Loose cards, shards and strips read as mistakes at 3 m. What stayed is painted into the coat or cut from the body's own surface: the Hollowed's hair cap and the hollow of its head are both pieces of its own skin, pushed out and in.
- **Fur and hair are masses, not cards.** The dog's hundred modelled locks read as plates, and the player's hair ribbons as slabs. The dog's fur is now paint, with a few tufts only where they break the outline (`TUFTS`). The player's hair is one solid: a cap and about 160 fat locks melted together by voxels, then combed and painted along each lock, and baked like everything else.
- **Copy the PNGs, not only the webp files, when packing by hand.** `build-figures.ts` reads the PNGs. A new mesh with the old picture looks like a bad unwrap.
- **A seam across a face shows.** `bake(whole=…)` lays chosen faces of a part out in one piece; the player's face is one island.
- **Two poses that both stand on the ground can float in between.** Joints blend one by one, so between standing and crouching the feet hung 3 to 4 cm up. At rest the body now goes down until a foot stands, and a test holds it to 15 mm.
- **To smooth skin between two fixed edges, repeat small steps weighted by a mask.** Smoothing the whole head and blending that in only moved the bags under the eyes.
- **Cloth that swings must not leave its shade behind.** `bake(swings=…)` leaves the shirt out while the trousers' shade is baked. With it in, the thighs were black wherever the hem lifted.
- **Lay colour in few large areas with ragged edges.** A straight cut between two coats reads as a costume, and small patches break a small animal up against the ground.
- **Pin cloth at every torn edge.** A shirt with a hole in it slides down out of the hole.
- **Paint folds and dirt in steps with an edge.** Smooth noise reads as blur beside the forest's cut-out shapes.
- **Blender draws both sides of a face and the game draws one.** Check ribbons in the game, not only in the turnarounds.

`player.ts` binds the sculpt to the game's own skeleton: bones and rest pose are untouched. The trial builds its own idle, walk, jog, sprint and crouch-walk from the game's gaits with other numbers (`BEARING`): more counter-turn in the shoulders, a lean into the run, a lower and steadier crouch. In the crouch the top of the default player's head (1.75 m tall) is 1.11 m above the soles standing still and 1.24 to 1.31 m on the move, 1.29 on average, with both knees 20 cm or more off the ground. `gait.ts` is not changed.

`carriage.ts` gives that body weight, for the picture only: where the player is, which way they face and how fast they go stay the rules', in the same frame. A foot on the ground is held where it was set until it lifts; one left too far behind peels up onto its ball and then steps. The hips follow a start, a stop or a turn on a spring, a little late and a little past; the chest goes before them and the head first. Standing, the player breathes, and faster after a run. It runs before the flashlight's hold solves the arm, and `tests/look-trial-player.test.ts` holds it to feet that don't slide.

Three joints of its own hang from the game's: `Pack` on the chest, and `Hem.L` and `Hem.R` on the thighs (`LOOSE_ENDS`). The pack lifts and settles late; the shirt's hem turns late and flares as the hips drop, only ever outwards, so no thigh comes through it. The rig's bones measure in centimetres, so anything given to them in metres has to be divided by their world scale.

The rules turn the player 24 degrees in a thirtieth of a second. In a crouch the body takes about 11 such frames for half a turn, against 8 standing: its limit on lagging behind is a soft one there, because a hard one drags it round at the rules' own speed. The free forearm is turned in, so that its palm no longer faces up, and at a run its hand half closes.

The hand on the flashlight is a pose made by hand for this prop (`FIST`), not solved, so another handle needs its own.

Seen from behind, a forearm held straight ahead is hidden by the player's own ribs, so with the light on the arm seemed to be missing. `GRIP.forearm.inward` leans it out from the elbow: the wrist is 20 cm outside its shoulder where it was 13. The hold still turns the lamp itself onto the aim, so the beam stays where it was. The torch points away from the camera, so only its tail shows in the fist.

A hard turn is made in quick steps (`scurry.ts`), and it can take over a second until both feet are back on their clip. The longest were filmed at the game's camera and at boot level (`hand-backs.mp4`, half speed) and stepped through: the quick steps are over in about half a second, and what follows are ordinary steps a few centimetres off the clip, with no slide and no crossing. A second burst of quick steps comes when a boulder pushes the player round again in the middle of a turn. So they were left as they are.

The game's flashlight hold replaces the clip's right arm with constants, so the arm froze at a run. `GRIP.upper.forward` in `player.ts` is a getter instead: it reads the clip's own arm swing, just before the hold overwrites it, and adds it back larger, because the game's own arms stay low at a run. It follows one player, the last one dressed; that must be fixed before multiplayer (see What is left). The free hand is the same fist, mirrored and a little looser.

`stride.ts` walks the Hollowed and the dog. It works the skin out on the processor and only while one of them walks, so a standing figure costs what it did. A real enemy should use the game's own animation instead. `jerk` and `hitch` make the Hollowed's walk uneven: the boot hangs before it drops, the body falls on to it, and the head snaps after. One arm hangs dead.

**Every planted foot has its own dark patch** on the characters' contact-shadow program: `figures.ts` for the creatures, `Soles` in `player.ts` for the player. It fades as the foot lifts. Anything that stands uses `drawnHeight`, the ground as drawn: it differs from the smooth `groundHeight` by a few centimetres, and paws set on the smooth one sank. A foot also stands on the highest point under any part of it (`footing`). `tests/look-trial-figures.test.ts` holds a planted paw to 5 mm through a start, a turn and a stop. `Soles` puts its own material back each frame, because each character is given copies of its materials and a copy loses its shader changes.

**A lantern lights one side of a figure** and leaves the other to the moon; one behind somebody draws their outline (`painted.ts` swaps that line of the shared shader, so no extra program). **A Hollowed far off at night** keeps a wide cold rim (`painted.ts`), and its eye is never drawn smaller than a pixel or two (`figures.ts`).

The old body stays in the model undrawn, because foot contact and arm clearance read it. Only the feminine body is replaced, and appearance choices do nothing; to support them, each garment needs its own mesh and texture.

## Running it

From `apps/client`:

```sh
pnpm -w assets:fetch                             # the base mesh, once
python3 -m venv ~/bl && ~/bl/bin/pip install bpy==5.3.1 scipy pillow scikit-image
cd scripts/look-trial/sculpt                     # each takes minutes; REUSE=1 keeps finished cloth
~/bl/bin/python player.py /tmp/sculpt
~/bl/bin/python hollowed.py /tmp/sculpt standing # and sitting
~/bl/bin/python guardian.py /tmp/sculpt          # GRAIN=0.0018 for a quick draft
cd ../../..
~/bl/bin/python scripts/look-trial/sculpt/rig.py /tmp/sculpt
npx tsx scripts/look-trial/build-figures.ts /tmp/sculpt
VITE_DEBUG_HANDLES=true npx vite build --outDir dist-e2e
npx vite preview --outDir dist-e2e --port 5373
npx tsx scripts/look-trial/shot.ts out.png portrait NIGHT look=trial 1.2
```

- `shot.ts` also prints draws and triangles for the frame. Pixel ratio 1.2 is enough while iterating; use 3 for finals.
- Run at most two captures at once on four cores.
- **Stop the preview server before `perf:check` or `e2e`.** Its lock stops both from starting.
- The software renderer uses one point light, a flashlight with 12 sides instead of 32, and no real beam unless `&stats=1` or `WARM=1`. Check both ways: the beam burned the pale trail white, and only the full pool showed it.
- `TOUCH` walks and looks with real touches. `UNTIL_Z=-14` draws nothing until the player is that far up the trail, then holds the game still, because at a few frames a second they overshoot (the steering too: check the forest's edge with `UNTIL_Z=-999`). `CAMS` takes free cameras; `TOP=1` lists the dearest draws.
- `OVERDRAW=1` with `"look=trial&debug=gl&nopost"` draws how often each pixel is painted (5/255 a layer).
- **To record motion, put the page and the simulation worker on one stepped clock.** At a few frames a second the worker otherwise runs in real time and everyone jumps. In debug builds `window.__FCH_WALKERS__ = { standing: [x, z, yaw, strides] }` (or `guardian`) walks a figure.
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

The figures' share, from their files (not measured in game):

|                   | Full   | Past 7 m | Shadow | Art direction |
| ----------------- | ------ | -------- | ------ | ------------- |
| Player            | 23,611 | 11,497   | 3,259  | over          |
| Guardian          | 7,980  | 3,800    | 1,249  | over          |
| Standing Hollowed | 7,997  | 2,900    | 1,197  | within 8 k    |
| Seated Hollowed   | 7,995  | 2,900    | 1,476  | within 8 k    |

On Low the lighter copies take over at 2.5 m instead of 7 (`setDetailDistance`).

Their textures take about 14 MB with mipmaps, calculated at one byte a texel for BC7 or ASTC 4x4.

The guardian is 1.4 times a real chihuahua, 32 cm at the shoulder. That is said once, as `GUARDIAN_SIZE` in `figures.ts`; the scene passes no size of its own. Its trunk is a run of cross-sections (`TRUNK` in `guardian.py`: back, belly and width at each step), so the outline is drawn on purpose: withers, a slight arch over the loin, a round croup, a deep chest and a tuck. Judge changes to it as a black silhouette first, from the side and from behind.

Its eyeshine is part of the painted surface (`EyeShine` in `painted.ts`), a lit iris round a dark pupil, brightest along its lower rim, and no mesh or program of its own. So is its blink, a lid that comes down in the shader. It also flicks its ears and looks aside (`idle` in `stride.ts`); its skin is worked out again only while one of those moves.

It walks by footholds (`Stride.follow`): a paw on the ground stays where it was set in the world, and one in the air heads for where the body will need it as it lands. That is what lets it start, stop and turn without sliding. The caller gives a place and a count of strides; after a stop, let the count run on for one more so the feet step in under it. The scene also says how much time passed, and springs on speed and heading give the weight: a dip before the first step, the head into a turn first and the tail against it, a glance up after a stop.

The figures' three: the player (a skeleton), one surface for both Hollowed and the guardian, and their foot shadows. The player's foot shadows use the game's own program.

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
3. **Real collision** in the simulation, in place of `steer.ts`. The Hollowed and the guardian have joints, but need clips the game's own animation can play.
4. The beam shows from behind as a faint volume past the shoulder (`beam.ts`): one extra shader that adds up the light along each line of sight in eight steps. On Low, which has no program to spare, it is still the game's own cone, which cannot be seen from behind. The target's shadow falls straight behind it, so it hardly shows. Two gaps: a teammate's beam has no glow on Medium (switched off along with the game's cone, an oversight), and the cone on Low has not been checked for vanishing from inside. Looking straight down, the beam snaps from long to short, because it follows the game's crosshair point (#273).
5. Grass still ends in a hard edge at the trail. Shadows on Low.
6. **Before multiplayer:** the flashlight arm swings with the last player dressed (`holder` in `player.ts`), so with two players both arms would follow one of them. The hold should read the swing of the character it poses, which is a change in `flashlight-hold.ts`.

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
