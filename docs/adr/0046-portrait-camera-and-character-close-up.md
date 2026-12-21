# ADR 0046: Portrait camera rig and character close-up quality

**Status:** Accepted (agent's choice within #211; owner reviews the captures on the PR)

## Context

Owner feedback on #211: Matt plays only on an iPhone held upright, and the player close-up there
"looks pretty shoddy". In the real game, in iPhone portrait emulation, at night:

- The landscape camera rig on a 9:19.5 screen leaves a horizontal field of view of about 33°. The
  player filled half the width at the left edge, and the beam's pool and the path ahead were off
  screen. With the boom pulled in by a tree, the shoulder offset pushed the head off the left
  edge.
- The flashlight was a lathed bottle with no readable parts. The fingers hung under it, because
  the in-fist aim correction pivoted about the tail cap and swung the barrel out of the fist.
- Hair showed a round, white GGX hotspot.
- The player's back, the side the camera sees all game, was about 5/255 at the campfire: the fire
  and the lantern light the far side, and the scene ambient is close to black. The shirt and
  the skin read as one shape.
- The grade's linear contrast clipped every tone under about 0.037 to black, crushing a third
  of a forest frame.

## Decision

1. **Aspect-driven camera rig** (`camera/third-person-camera.ts`). Between aspect ratios 1 and
   0.6 the camera blends from `DEFAULT_CAMERA` to `PORTRAIT_CAMERA`, with a smoothstep. The
   portrait rig sits further back and higher (distance 4.7 m, pivot 2.15 m, vertical FOV 70°) with
   a small shoulder offset. The player takes up about a quarter of the screen height, a little
   left of centre, and the beam's pool is visible ahead and to the right. As the boom is pulled in,
   the pivot comes down to `closePivotHeight` and the shoulder offset scales to
   `closeShoulderScale`, so the head stays in frame. Square and wider screens use the landscape
   rig, unchanged (their close values are the identity). Unit tests check the framing by
   projecting the body, the beam's pool and the far path.
2. **Flashlight as a modelled utility light** (`engine/lighting/flashlight-model.ts`). It is one
   lathed mesh with three zones:
   - a rubber tail cap;
   - a knurled, anodised body;
   - a finned, machined head and bezel.

   The zones are vertex colours plus per-vertex roughness and knurl, with a procedural diamond
   knurl bump. The lens has an LED and reflector texture and an emissive glow, plus a small
   additive glow sprite so the beam visibly starts at the lens. It needs no new texture assets.
   The supervisor's #211 targets set the size: a 2.5 cm tube, a head flaring to about 4 cm,
   18.9 cm long. The profile is drawn at a larger size and scaled by `FLASHLIGHT_SCALE`.

3. **Grip from the skinned hand's shape, with a neutral wrist** (`characters/flashlight-hold.ts`).
   - The hand frame and the grip point come from each finger segment's skin centroid, measured
     once at bind.
   - A power grip holds the barrel diagonally across the palm (`barrelTilt`), so the barrel
     leaves the fist at a fixed angle to the hand's line. The forearm is therefore placed at that
     angle to the aim, leaning down and less a little ulnar deviation. The hand turns about the
     aim so its line continues the forearm's. This gives a straight wrist (6–8°, measured) with
     the thumb on top.
   - Leaning the forearm inward across the chest instead turns the palm up under the barrel. An
     earlier version lifted the hand and turned the light in the fist, which cocked the wrist by
     about 55°.
   - Each finger wraps the barrel on a circle in its hinge plane (law of cosines per segment). The
     thumb lies along the top towards the head.
   - `tests/flashlight-grip.test.ts` holds the targets for idle, walk and aim: the wrist, no finger
     inside the barrel, and the fist over the barrel's middle.
4. **Character shading** (`characters/surfaces.ts`):
   - Hair keeps only 10% of the GGX lobe; its Kajiya-Kay strand highlights are its specular.
   - Cloth gets a wrapped diffuse (a soft terminator under the fire) and a fabric sheen at grazing
     angles in the garment's own hue.
   - Every character surface gets a faint, cool fill from the viewer's side, strongest where a
     surface faces the camera. It is added before ambient occlusion, and characters only, so the
     scene stays as dark.
5. **Grade contrast as a black-preserving S-curve** (`engine/look/grade.ts`). It is a power curve
   mirrored about mid-grey, with the same slope there. No tone clips.
6. **Review rule**. `docs/design/visual-quality-bar.md` rule 7: every character-facing change is
   reviewed in the real game, in phone portrait, at the closest gameplay camera distance. The
   capture scripts are `closeup:shots` and `closeup:lookdev`. The capture-only debug handle
   `__FCH_CAMERA_BOOM__` holds the boom short in review builds (`DEBUG_HANDLES` only).

## Consequences

- Portrait players see more of the world ahead and the beam's target. Landscape and desktop
  framing is unchanged.
- The character fill is a deliberate departure from pure physically based light on characters.
  It is a constant in `surfaces.ts`, faint by design; zones that want darker characters can lower
  it.
- Arm proportions (forearm against upper arm) and the head mesh come from the rig and asset
  pipeline owned by #40 and `tools/optimize-assets`. Any change there is a follow-up, not part of
  this ADR.
