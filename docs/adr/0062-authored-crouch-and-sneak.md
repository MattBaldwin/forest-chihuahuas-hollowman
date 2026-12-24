# ADR 0062: An authored crouch and sneak

- Status: accepted
- Date: 2026-12-24
- Issue: #262
- Related: ADR 0038 (procedural pose layers), ADR 0053 (authored gaits), ADR 0059 (adult proportions)
- Replaces: the derived crouch of ADR 0038

## Context

The crouch lowered the standing pose and the stock walk by a fixed amount and re-solved the legs. It
met its numbers (knees at 110°, feet planted) and still looked wrong in the play camera. From behind,
with both feet level and close together, the thighs point at the camera and vanish, which leaves an
upright torso on short shins with the arms hanging. The sneak also bobbed 8 to 11 cm.

A knee angle alone therefore can't tell a good crouch from a bad one.

## Decision

1. **The crouch and the sneak are authored like the other gaits**: `CROUCH_STANCE` and `GAITS.sneak`
   in `gait.ts`, built at load on each body. One foot stands well ahead of the other, the back leans
   about 31° over the knees with the head level, the feet keep a narrow track, and the free hand is
   carried in front of the thigh. `StanceSpec` and `GaitSpec` gained optional fields for this
   (`kneesOut`, `pelvisLean`, `headLean`, `forearmIn`, and the stance's `lean`, `armCarry`, `elbow`).
2. **A gait can say where it starts over a standing pose** (`ClipSource.enterAt`). The sneak starts at
   the left heel strike, where its feet stand like the crouch's.
3. **Blends out of a crouch or a sneak are slower** (`crouchOutRate`, 8/s instead of 12/s). The hips
   rise a third of a metre, and at 12/s they moved up to 10.7 cm in one frame.
4. **The body comes up faster while a sole is below the ground** (`GROUND_RISE_RATE`, 60/s instead of
   30/s). It settles down as before. This applies to every character and gait.
5. **While crouched still, each foot reaches the ground on its own** (`ClipSource.plantFeet`,
   `GroundContact.plantFeet`). The body rests on one foot, and with the other 40 cm ahead or behind,
   that one hung 6 cm in the air on a 15% grade. One spot in ten is steeper than that.
6. **Feet are fitted to the ground as drawn** (`TerrainView.surfaceAt`). They used the height smoothed
   across each 4 m cell, but the mesh is flat triangles. Within 300 m of the camp the two differ by
   over 6 cm on 1 spot in 20 and by about 19 cm on 1 in 100, so shoes sank into hills or floated.
7. The code that derived the old crouch (`lower`, `swing`, `plant` and `stride` in `crouch-clip.ts`) is
   removed. Nothing else used it.

## Consequences

- `crouch.test.ts` holds the whole shape: knees, stagger, lean, stance width, sideways foot travel,
  hip bob, flashlight clearance, every blend at 30 and 60 fps, and the play camera's framing.
- Worst sole dip and largest hip step in one frame at 60 fps, over ten start moments and both bodies:

  | Blend           | Sole before | Sole now | Hips before | Hips now |
  | --------------- | ----------- | -------- | ----------- | -------- |
  | Idle to crouch  | 3.2 cm      | 1.8 cm   | 5.0 cm      | 3.5 cm   |
  | Crouch to idle  | 3.0 cm      | 1.1 cm   | 8.7 cm      | 6.3 cm   |
  | Crouch to sneak | 1.0 cm      | 0.3 cm   | 2.5 cm      | 1.0 cm   |
  | Sneak to run    | 7.3 cm      | 2.5 cm   | 9.8 cm      | 7.5 cm   |
  | Crouch to run   | 5.0 cm      | 2.8 cm   | 8.7 cm      | 8.1 cm   |
  | Run to sneak    | 5.9 cm      | 2.9 cm   | 7.1 cm      | 5.7 cm   |

- Feet stay level on a slope, as before: they do not tilt with the ground.
- The sim's collider, speeds and the flashlight's aim are unchanged.
- The sneak is a gait cycle now, so `CharacterView.planted` is false in the few frames between one
  foot's stance and the next, as in a walk.
