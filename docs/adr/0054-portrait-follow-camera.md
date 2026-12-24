# ADR 0054: Portrait follow camera looks down at the ground ahead

**Status:** Accepted (agent's choice within #254; the owner reviews the captures on the PR)

## Context

Owner feedback on #254 (iPhone, Chrome on iOS, held upright, in daylight): the portrait rig from
ADR 0046 looked level from a camera 2.15 m up, so on a 9:19.5 screen the horizon sat at the
middle and half the screen was overcast sky. The player stood low and left of centre, their feet
on the stick's ring, and the XP bar ran under the stick and behind their legs. The ground ahead,
where threats come from, barely showed, and the crosshair sat in the sky. In Safari's upright
view with its toolbars (about 390×664) the controls take an even larger share of the height.

## Decision

1. **A resting tilt on the portrait rig.** `CameraConfig.viewPitch` (radians, 0 on the landscape
   rig, −14° on the portrait rig) is added to the look pitch, and the camera orbits the pivot at
   that pitch: the boom rises and the view looks down by the same angle. The portrait rig is now
   pivot 2.0 m, distance 4.8 m, vertical FOV 72° and a 0.3 m shoulder offset. At rest the horizon
   is at about 32% from the top, the player spans from 53% (just below the crosshair) to 75% of
   the height, and the crosshair meets the ground about 8 m ahead of the player. The tilt is blended by aspect ratio with the rest of the rig
   (`PORTRAIT_BLEND`), so square and wider screens are unchanged.
2. **Near the centre, not on it.** The issue asked for the player centred. Centred exactly, the
   crosshair and the flashlight's pool (which follows the crosshair) fall straight behind the
   head and body: the body hides the lit path and the pool reads as a halo round the player (the
   captures on the PR show it). With 0.3 m of shoulder offset the player's middle is about 9% of
   the width left of the centre line, still clear of the left edge and the stick, and the pool
   shows beside them. Left-handed touch controls mirror the shoulder too (`game-scene.ts`), so the
   player always leans away from the buttons.
3. **The aim follows the view** (replaced by ADR 0058, #273: the framing now comes from a lens
   shift, and the aim meets the crosshair's point on the ground ahead). The crosshair is the screen's centre, so the scene sends
   `camera.aimPitch(look pitch)` (look pitch plus tilt, within ±`MAX_PITCH`) as the input's pitch.
   The authority's flashlight cone, other players' view of the beam and the local beam all point
   where the crosshair does. This is client input only: no protocol or sim change, and the
   landscape aim is the look pitch, as before.
4. **Turning the phone eases.** `setAspect` applies the first aspect ratio at once, then eases the
   rig towards each new one at `PORTRAIT_BLEND_RATE` (6/s, about half a second). The projection's
   aspect follows at once, so nothing stretches.
5. **The touch HUD makes room.** In portrait the idle stick sits 20 pt lower and the button
   columns move 8 pt right and a few degrees inward, so both stay clear of the player, with or
   without the left-handed mirror. With touch controls up, the XP bar moves to the top left
   (below the game code, if any). In portrait on a coarse pointer the Use prompt sits above the
   crosshair.

6. **The camera never enters the player** (scope added by the supervisor from owner-view shot
   04). `CameraConfig.bodyClearance` (0.6 m) keeps the camera that far from the segment from the
   player's feet to `bodyTop` (1.8 m), on both rigs. When a tree or wall pulls the boom in further,
   the camera holds at the clearance, pushed out from the body's nearest point (straight back
   along the view if it is on the axis), even if that puts it inside the obstacle.
7. **Scenery never hides the player** (owner-view shot 05). `engine/look/occluder-fade.ts`, built
   like `HeightFog`, patches the vegetation, site and lantern materials with a shared-uniform
   fragment test. It cuts a cone-shaped window along the line from the camera to the player's
   chest, 0.3 m wide at the camera and 0.85 m at the player, with a dithered rim (ordered 4×4
   dither, no blending; #277 replaced it with interleaved gradient noise, see ADR 0060). Nothing within 0.6 m of the player along that line is cut, and nothing
   lower than 0.45 m above their feet, so ground cover, logs and the ground never get holes.
   Shadow and depth materials are untouched, so a faded tree keeps its shadow. There are no new
   passes, lights or draw calls, and a frame's update is two vector copies.
   It is a hook any material opts into: everything under the vegetation, zone-scenery and lantern
   roots is patched by default, `OccluderFade.patch(material)` adds any other material, and a
   `ShaderMaterial` (such as a leaf card) qualifies as long as its shaders keep the standard
   `project_vertex` and `clipping_planes_fragment` chunks. `material.userData.occluderFade =
false` opts a material out.

## Consequences

- `tests/portrait-framing.test.ts` projects the player's body through the real camera at
  iPhone 13 portrait and landscape (with and without safe areas, and Safari's 390×664) and checks
  it against the stick and every button from `touch-layout.ts`. `tests/camera.test.ts` pins the
  horizon, the player's bounds and the crosshair's ground point in portrait, the landscape framing
  and the easing. `tests/e2e/specs/portrait-hud.spec.ts` checks the real HUD's boxes for overlaps
  at 390×844 and 844×390.
- Looking all the way up in portrait reaches 71° rather than 85°: the tilt is taken from the same
  ±85° range the protocol allows.
- When a tree or wall pulls the boom in, the pivot still comes down to shoulder height (ADR
  0046), and the view keeps its tilt, so the aim does not jump as the boom moves.
- `pnpm --filter @fch/client portrait:shots` captures the default follow camera with the touch
  HUD at iPhone 13 portrait and landscape, day and night, at camp and in the forest.
- `tests/camera-occlusion.test.ts` sweeps look, shoulder, aim and pull-in on both rigs and asserts
  that the camera stays outside the body (without the clamp it came within 3 cm of the axis). It
  places a 1.6 m-wide trunk on the line to the player in portrait and landscape and asserts that
  every ray to the body that hits it hits the fully cut part. It also checks that nothing beside,
  behind or below the player is cut.
