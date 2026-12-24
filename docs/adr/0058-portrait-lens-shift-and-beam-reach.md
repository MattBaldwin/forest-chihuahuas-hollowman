# ADR 0058: Portrait framing from a lens shift; the beam reaches ahead

**Status:** Accepted (agent's choice within #273; supersedes decision 3 of ADR 0054)

## Context

ADR 0054 framed the upright view by tilting the camera 14° down, and the aim followed the view
so that the crosshair, the beam and the authority agreed. That put the crosshair's line on the
ground about 8 m ahead of the camera, and the flashlight, aimed along it from the hand, landed
about 3 m past the player (owner-view `portrait-night-03`, `-06`). On a phone turned sideways the
beam is level and lights the ground out to its 18 m radius. At night, upright, the player saw
the ground at their feet and nothing further out, which hurt both the fear and the fairness of
the game. #273 asks for the beam to reach about as far as it does sideways, while the
crosshair, the beam and the aim sent to the authority still meet at one point (no half tilt that
separates them), and while #254's framing and the landscape view stay as they are.

## Decision

1. **The framing comes from the boom and a lens shift, not from where the camera points.** The
   boom still orbits the pivot at the look pitch plus `viewPitch` (−14°), so the eye is where
   #254 put it, 3.2 m up. The camera itself only dips by `aimTilt` (−8°, a new rig value, 0 on
   the landscape rig). A vertical view offset (`PerspectiveCamera.setViewOffset`, kept by three.js
   through every `updateProjectionMatrix` and in the inverse used by rays) moves the optical centre
   up the screen by `tan(aimTilt − viewPitch) / tan(fov / 2)` in normalized device coordinates.
   That keeps the pivot at the middle of the screen and the horizon where the tilted camera put
   it. `setViewOffset` also sets the camera's `aspect` to `fullWidth / fullHeight`, so the full
   size is given with the real aspect ratio (2·aspect by 2) and re-applied whenever the aspect
   changes. The first checkpoint passed 2 by 2, which squashed the upright picture to less than
   half its width (the supervisor's review of #276). A test now checks that 1 m across and 1 m up
   are the same length on screen at 390×844, 390×664 and 844×390, and after turning the phone. Unlike a tilt, a shift keeps verticals vertical and stretches the bottom of the frame a
   little, so the portrait field of view is 74° (was 72°). At rest: the horizon is at 33% from the
   top, the player from 53% to 76% of the height, as before, and the crosshair at about 42%.
2. **The crosshair sits at the optical centre**, a little below the horizon. The camera publishes
   its height (`crosshairNdcY`, `camera/crosshair.ts`). The HUD draws the reticle and the ping
   picker from the `--crosshair-y` custom property, and pings aim at it by default. Upright, the
   Use prompt goes in the band of sky just above the horizon (`--crosshair-y` less 9.5% of the
   height), not on the path ahead, where the beam lands and threats appear, nor on the player.
   Rays cast through it with `Raycaster.setFromCamera`, `Vector3.project` and frustum culling all
   use the projection matrix, so they follow the shift without changes. Touch aim assist works in
   world yaw only. The one centred-camera assumption left was the review captures' posed camera,
   which now drops the shift for its shot.
3. **The crosshair, the beam and the aim meet at one point.** `crosshairPoint` is where the
   crosshair's line meets the ground under the player. At rest upright, from the raised eye
   dipped 8°, that is about 18 m ahead, the flashlight's radius. Looking up past the ground, the
   point stays 30 m out along the line. The local beam is aimed from the lens at that point. The
   pitch sent to the authority is the pitch from the light's origin (the player's position plus
   the carried light's `height` from content, found by the id the roster gives) to the same point.
   So the authority's cone and the local beam both rise or fall to the crosshair's point. Across,
   the authority's beam still runs along the player's yaw and passes the point by the camera's
   shoulder offset (0.3 m upright), as it always has sideways (0.6 m). Steering the sent yaw
   would also turn the player.
4. **The upright beam reaches further.** Aimed only about 4° down, the beam grazes the ground: the
   bright pool is the near edge of the cone, 3–6 m out, while a figure at 10–12 m reads faintly
   through the night fog. The viewer's own spot light blends, by `portraitAmount`, to
   `LookSettings.flashlight.upright`: decay 1.2 (1.6 otherwise), 1100 cd (2000) and a 19° half
   cone (16°). That is about 40% more light on a figure at 10 m with the near pool about as bright,
   and a little spill nearer the feet. Other players' beams, and every beam in landscape, keep the
   look's values.
5. **Landscape is unchanged.** `aimTilt` and `viewPitch` are 0, there is no shift, the point is
   20 m along the view as before, and the sent pitch is the look pitch exactly. Between the two
   orientations everything is blended by `portraitAmount`, the eased share of the portrait rig.

## Consequences

- At rest upright the beam is aimed about 4° down from 1.3 m and its axis meets the ground about
  18 m ahead, where #254's met it about 5 m ahead. It lights the path and the trees ahead.
- Looking up or down moves the crosshair's point along its line, and the aim follows it. The
  look pitch itself is unchanged, so turning sensitivity and the protocol's limits are as they were.
- Tests: `apps/client/tests/portrait-beam-reach.test.ts` checks, at 390×844 and 844×390, that
  the crosshair point lies on the reticle and on the ray through it, that the authority's pitch
  meets it, and the beam's reach against the light's radius (and against #254's 5 m).
  `camera.test.ts` keeps #254's framing bounds and adds the shift, the reticle above the head
  and the crosshair holding still while aiming.
- ADR 0054 decision 3 ("the aim follows the view", the tilted view) is replaced by decision 3
  here; its other decisions stand.
