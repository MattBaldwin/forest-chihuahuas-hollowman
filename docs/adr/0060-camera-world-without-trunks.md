# ADR 0060: The follow camera collides with its own world, without tree trunks

**Status:** Accepted (agent's choice within #277, option A approved by the supervisor)

## Context

The follow camera swept the local predictor's Rapier world, which holds every static collider
the authority uses: the terrain heightfield, fallen logs, boulders, site and landmark parts, and
every tree trunk. A trunk behind the player pulled the boom in until the back of the head filled
the screen: 0.8% of random ring 1 poses on `main`, 1.7% to 2.3% with #259's denser forest (#270).
#264 already cuts a see-through window in scenery between the camera and the player, so thin
scenery does not need to block the boom as well. #277 asks that trunks and other thin colliders
stop pulling the camera in, while terrain, buildings and large rocks still block it.

## Decision

1. **Thin is decided by shape and size, never by content.** A static part is thin when it is an
   upright `CYLINDER` or `CAPSULE` (its axis within 30° of vertical) with a radius of at most
   0.6 m (`THIN_RADIUS`, `isThinPrimitive` in `apps/client/src/camera/camera-world.ts`). Trunks
   are at most about 0.5 m; boulders, site parts and landmarks are 0.8 m to 5 m; logs lie down.
   A slim totem or post is thin too, which is what the fade is for.
2. **The camera has a world of its own, on the client.** `CameraWorld` is a Rapier
   `PhysicsWorld` built from the same `worldColliders()` data as the predictor, minus the thin
   parts: the heightfield and about 300 compound colliders. It answers the camera's sphere sweeps
   and rays (`StaticQueries`), and the thin parts go into a 2 m grid (`ThinIndex`). The game
   scene builds it right after the world data, behind the loading screen (about 11 ms to 22 ms
   and 3 MB for the whole forest), and frees it in `unload()`. Ten build-and-free cycles leave
   Rapier's memory where it was; without the free they grow it by 9.6 MB, and a test checks this.
3. **The camera eases in front of a trunk it would otherwise sit inside.** Trunks never pull
   the boom in. Only when the camera point, at the distance the solid scenery allows, falls inside
   a trunk widened by 0.5 m (`THIN_MARGIN`) does a separate cap move it to where the boom enters
   that widened trunk. The cap eases at 6/s both ways (`THIN_EASE_RATE`), not the 30/s snap of a
   solid pull-in. Because the margin is wider than the bark, the easing starts before a trunk
   reaches the camera. Walking past a row of trunks set 1.5 m apart on the camera's line, the
   camera's largest step relative to the player is 0.029 m per frame, against 0.30 m before, and
   it is never inside bark.
4. **The sim is unchanged.** Movement, projectiles, line of sight and enemy queries use the same
   world as before.

## Why the shared world was not split

The first attempt split each 128 m chunk's compound collider into a solid compound and a thin
compound in the sim's own world, so the camera could filter the thin one by collision group.
Queries and collisions were the same shapes, but Rapier's kinematic character controller
resolves contacts in the order it finds them, and the split changed that order. In a seeded run
of 14,400 moves, 688 came out different, the first at tick 217, by up to 0.31 m. A build
compared with itself, single or split, gave 0 differences. Prediction, replays and the
determinism tests depend on bit-identical movement, so the split was reverted. A separate
client world costs a few megabytes and changes nothing in the game.

## What reaches the camera world, and the tripwire

Today every fixed collider in the sim comes from `worldColliders()` when the sim is created, and
nothing is added, moved or removed during play. Camp props (fire, lantern post, tent) have no
colliders, and there is no door or building system yet. So the camera world, built from the same
data, blocks on everything the camera blocked on before except the thin parts. A test
(`camera-world.test.ts`, "tripwire") checks that the predictor's fixed colliders match a world
built from the static data, before and after movement. When a later issue adds colliders at
runtime (built camp structures, doors), that test fails first. That issue must then feed the
same changes to `CameraWorld` (for example `addPrimitive` and a removal by handle), so built
walls still block the camera.

## Cost

- The camera update with the camera world is about 0.03 ms per frame on the forest test seed
  (the #157 budget is 0.3 ms). The thin grid lookup reads at most nine cells and allocates
  nothing. The frame-allocation test's heap growth is the same as on `main`.
- A seeded test of 4,000 random ring 1 poses (`camera-forest-poses.test.ts`) puts the camera
  closer than 1.5 m to the player in 0.05% of them on the committed generator (0.75% when it
  collides with trunks, as on `main`), and in 0.05% on #270's forest through a local merge
  (2.27% with trunks). The test asserts under 0.3%.

## Two related fixes (found by the #257 lane)

- **The see-through window at a short boom.** The fade left the last 0.6 m before the player
  uncut, whatever the boom length. With the camera 0.6 m to 1.2 m from the chest, that kept a
  straight-edged slab of a trunk over the face and chest. The uncut part is now at most a quarter
  of the camera-to-chest segment (`marginFraction`), so the default boom keeps its 0.6 m. A test
  at 0.6 m, 0.9 m, 1.2 m and 1.5 m fails with the old rule at the first three.
- **The ground ray from inside a solid.** The camera keeps clear of the ground with a ray cast
  down from pivot height. When that ray started inside a collider, Rapier reported a hit at 0 and
  the camera jumped to pivot height over the player's head (1.8 m in the test). The camera world no
  longer holds trunks, and a hit at 0 is now ignored in favour of a short ray from the camera
  itself.

## Clearing the view ahead

With trunks no longer pulling the camera in, the camera can stand behind a conifer. The first
captures showed the window open around the player and black needles everywhere around the
crosshair, so the player could not see where they were going (the supervisor's review). The
occluder fade gained two cuts. Both are uniforms and shader body only: every patched material keeps
the same source, so no shader program is added (Low stays at 39 of 40).

- **A window along the crosshair.** It runs from the camera along the look direction (`ocFwd`)
  out to the player's depth, less the uncut margin. Its radius grows from `nearRadius` to
  `viewRadius` (0.9 m).
- **Vegetation near the camera.** Leaves, branches and trunks within `nearFade` (2.5 m) of the
  camera are cut, easing back in over the last `nearSoft` (0.9 m), and never nearer the player
  than the margin. A per-material uniform (`ocNearOn`) limits it to the vegetation root, so rocks,
  site parts and the lantern near the camera stay solid. three.js keeps uniform values per material,
  so this costs no program.

Measured by raycasting the real tree geometry into a square box around the crosshair, 30% of the
screen's width (`camera-view-ahead.test.ts`; leaf cards count as solid, which overstates coverage
alike before and after):

- The widest conifer and hardwood in the world placed 1.2 m to 3.8 m behind the player: at most
  100% and 94% of the box covered before (portrait, #270's merge), at most 6% and 10% after
  (landscape, the tree 1.2 m from the player, within the margin).
- 3,000 seeded ring 1 poses on #270's forest, the poses with a tree in front of the camera:
  portrait 24.8% → 0.0% (15 poses), landscape 15.3% → 6.9% (31 poses). No pose keeps more than
  half the box covered (2 did before).

### The rim's dither

The cut's soft rim was dithered against an ordered 4×4 matrix. At native resolution its edge read
as a regular dot grid, close to the owner's oldest complaint ("pixelated"). The threshold is now
interleaved gradient noise (Jimenez 2014) on the integer pixel: still a single `discard`, no
blending and no new uniform. It has no repeating grid and no time term, so a still camera sees a
still edge. The rim was widened from 0.3 to 0.45 of the radius, and the near fade's soft edge from
0.7 m to 0.9 m, so a trunk thins away instead of showing a punched hole.

### No dither (#293)

Both dithers read as a grid of dots at native resolution: on a phone the noise repeats every few
pixels, and a bush at the edge of the picture sat in it while the player stood still. Nothing is
dithered now. How a surface gives way depends on what it is:

- **Small plants** sink into their root whole in the vertex shader, and **trunks** narrow to
  nothing about their axis up to 4.5 m, coming back to full width by 8 m. The size follows from the
  room between the plant's own upright axis and the camera, the line to the player and the
  crosshair line (`roomScale`), so it eases with distance and is solid at every size. Cutting a
  window through a trunk cleanly was tried first: it left splinters over a jagged stump.
- **Leaf cards** thin out along a blurred copy of their own alpha, so the edge follows the leaves.
  They thin out from 5.5 m to 4 m from the camera (`leafFade`), where a texel reaches 3 pixels on a
  phone, and are gone nearer than that. This no longer stops at the player's
  distance, which had left conifer branches a metre from the camera, smeared across the picture.
- **Everything else** is cut cleanly at half.

`material.userData.occluderFade = plant(…)` or `trunk()` picks the first two through uniforms, so
all patched materials still share their source and no program is added. Shadows are untouched.
`tests/e2e/specs/no-dot-grid.spec.ts` measures rendered frames for a repeating grid: the noise
dither scored 0.60 to 0.75 in five of its six views, the current build 0.28 at most (limit 0.5).

## Portrait still boxes one number a frame

The camera's rotation takes the look pitch plus `aimTilt`. Since #273 that is a separate double
from the boom's pitch, and V8 boxes it on the heap every frame (about 16 B). On the landscape rig
the two tilts are equal, so the camera reuses the boom's pitch; the frame-allocation harness
(landscape) dropped from 62.7 KB to 53.1 KB per 600 frames. On the upright rig the tilts differ
(−8° against −14°), so portrait still pays the 16 B a frame. The supervisor accepted this for
#277.

## Consequences

- The camera can stand inside a slim post or trunk for a moment while it eases out. The fade
  cuts a window through it, and the row-of-trunks test bounds how long.
- Two Rapier worlds exist on the client. They share no state, and only the camera's is freed by
  the scene; the predictor's is freed with the predictor, as before.
