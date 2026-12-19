# ADR 0002: Character rigs, locomotion animation and render interpolation

- Status: accepted
- Date: 2026-12-19
- Issue: #13

## Context

Players must be visible in third person and to each other. The bible prefers one shared skeleton,
so presets and builder variations can reuse every animation clip. The sim ticks at 20 Hz and the
renderer runs at display rate. Animation is presentation only and must never decide gameplay.

## Decision

- **One GLB per rig** (`CharacterRig` in `apps/client/src/characters/rigs.ts`) holds a mesh
  skinned to the shared skeleton and its clips. Each locomotion state maps to a clip by name.
  States the rig lacks are derived at load by layering a pose offset onto an existing clip
  (`deriveClip`). The CC0 placeholder uses this for its crouch clips.
- **Clips are resolved once per rig and shared**: every character is a `SkeletonUtils` clone with
  its own `AnimationMixer`, and clips bind by bone name.
- **The locomotion state machine is pure** (`locomotion.ts`). It takes the replicated movement
  mode and velocity from snapshots, picks target weights (idle → walk → run → sprint blended by
  speed; crouch idle ↔ crouch walk; jump while rising, fall otherwise), cross-fades towards them,
  and sets playback rates so strides match ground speed.
- **Render interpolation** (`InterpolationBuffer`): the renderer draws entities one tick in the
  past, between the two buffered sim states that bracket the render time. It never extrapolates.
  The same buffer serves snapshots from the network later.
- The in-process test scene loads `@fch/sim` with a dynamic import, so Rapier's WASM never lands
  in the menu bundle.

## Consequences

- Swapping the placeholder for the final character means a new GLB on the same skeleton and a
  new `CharacterRig` entry, with no code changes.
- Rendering stays one tick (50 ms) behind the newest state, which is the usual
  snapshot-interpolation trade. Client prediction for the local player will remove that delay
  for the local character.
