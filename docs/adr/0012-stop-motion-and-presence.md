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
  sphere (`HeightFog.setPresence`). Its density falls smoothly to zero at the rim
  (`15/8 (1 - r²/R²)²`, integrated along each view ray in closed form, `presenceFogDepth`), so the
  sphere never shows a silhouette. A uniform sphere drew a hard, curved edge where view rays
  grazed it (supervisor review). `PresenceMist` adds low mist sprites, and the look-dev
  `HollowmanPuppet` poses one skinned rig from the stalker state.

- **The look-dev body is one procedural skinned mesh (owner review, pass 2).**
  `buildHollowmanBody(seed)` models him as a signed distance field (round cones, ellipsoids,
  smooth unions and subtractions for the chest hollow, eye sockets and the split in the mask),
  meshes it with surface nets on a grid that is finer around the head and chest, and simplifies
  it with quadric edge collapse to the 12.5k-triangle body budget (the whole figure, with twig
  fingers, trailing roots and the leaves in his chest, stays inside 12–18k). Skin weights come
  from a softmin over each primitive's distance, so joints bend smoothly. Everything is seeded and
  deterministic, with no third-party asset. The surface is PBR (`createBarkMaterial`): CC0 bark
  albedo, normal and roughness maps (Poly Haven, in `ASSETS.md`) projected triplanar in
  bind-pose space, since the generated mesh has no UVs. The bark therefore sticks to the body as
  it bends, and each fragment's normal is carried to view space by its skinning matrix. The
  albedo map is applied as detail around the vertex-colour tint (normalised by the map's average),
  so he stays as dark as art direction asks.
- **Look-dev captures are native 2x.** The clip tool shoots at Playwright `deviceScaleFactor` 2
  (pixel ratio 2, the presets' MSAA from #27): stills are 3200×1800 on Medium and High, plus one
  on an iPhone 13 viewport on Medium, and the clip is 1920×1080 on High, never upscaled. The
  placeholder stand-ins are hidden (`standins=0`).
- **Guttering dims the fire's output only.** The look-dev sets the fire source's `strength`
  (main's `SceneLighting`, #28) to the sim's `lightGutter`. Its `radius`, the safe radius, is
  never touched.
- **The whole body snaps, on the sim's timing.** On each travel jerk `HollowmanPuppet` picks the
  next pose from a small library (seeded), or a looming pose when the jerk lands within 3.5 m of
  the tracked player, and blends to it with the same `snapEase` over `travel.snapSeconds`. The
  split in the mask opens on the snap and holds for 1.1 s. Head yaw, pitch and tilt from the
  stalker are spread down the neck bones. This is presentation only: the sim's state and rules
  are unchanged; `stop-motion.hollowman` only widens its head ranges past a human neck.

## Consequences

- Not yet an ECS system: no enemy entities exist. When #76/#81 add them, a system calls
  `stepStalker` per entity from the entity's content and puts the result in the snapshot. That is
  an additive change to the system order.
- The stalker state holds its own seeded RNG streams (forked per channel), so adding a draw to
  one channel never changes another channel's jerks.
