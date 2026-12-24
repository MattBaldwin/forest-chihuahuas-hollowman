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
3. **The aim follows the view.** The crosshair is the screen's centre, so the scene sends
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
