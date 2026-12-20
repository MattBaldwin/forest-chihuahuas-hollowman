# ADR 0012: Stop-motion movement and presence effects are content, stepped in the sim

- Status: accepted
- Date: 2026-12-20
- Issue: #137

## Context

The owner asked for a more menacing Hollowman (bible → Lore and cast): perfectly still between
sharp stop-motion jerks, a jerk that can land closer than expected, a head that tilts toward the
nearest player, eyes that track, flexing fingers, and a presence that thickens the fog, silences
the insects and makes the fire gutter. The Scare Director (#76) and night stalking (#81) must
reuse the same timing, and nothing may branch on a content ID (Non-Negotiable #4).

## Decision

- **Two content types in `@fch/content`.**
  - `stop-motion`: hold and snap timing per channel (travel, head tracking, finger flex), step
    distance, the skip-ahead chance and factor, head and eye ranges, and an optional snap sound.
  - `presence`: radius and inner radius, extra fog density and radius, how much ambient life goes
    quiet, light guttering (depth, rate, band around the light's edge), and an optional loop
    sound.
    The Hollowman's definitions are `stop-motion.hollowman` and `presence.hollowman`. Any other
    creature can use these types; a future `enemy` type references them.
- **The rules live in `@fch/sim` (`src/stalking/`), as pure seeded functions.** A generic
  `stepJerk` channel holds a value exactly still, then snaps it (front-loaded, so the first
  frame covers most of the distance). `createStalker`/`stepStalker` combine three channels with
  nearest-player tracking. `presenceStrength`, `ambientVolume` and `lightGutter` turn a distance
  into effect strengths. The sim declares structural `StopMotionConfig` and `PresenceConfig`
  interfaces rather than depending on `@fch/content`; passing a content definition to them in
  the client is the compile-time check that the shapes agree.
- **Guttering never moves the safe radius.** It dips the fire's light output only, so the light
  on screen still matches the gameplay safe radius (art direction → Lighting).
- **Presentation applies the strengths.** The client's height fog gains an additive presence
  sphere (`HeightFog.setPresence`), `PresenceMist` adds low mist sprites, and the look-dev
  `HollowmanPuppet` poses a jointed rig from the stalker state.

## Consequences

- Not yet an ECS system: no enemy entities exist. When #76/#81 add them, a system calls
  `stepStalker` per entity from the entity's content and puts the result in the snapshot. That is
  an additive change to the system order.
- The stalker state holds its own seeded RNG streams (forked per channel), so adding a draw to
  one channel never changes another channel's jerks.
