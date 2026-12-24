# ADR 0066: Modelled boots, and hems that follow them

- Status: accepted
- Date: 2026-12-24
- Issue: #262
- Related: ADR 0019 (character triangle budget), ADR 0059 (adult proportions), ADR 0061 (garment fit)

## Context

The source shoes were a rounded lump: no sole on the feminine body, no laces on either. The feminine
trousers ended 4 cm above the shoe, so a bare ankle showed even standing still. The shoes took the
outfit's accent colour, gold by default and close to skin, so from behind they read as bare feet.

Two things limit a fix. The masculine body with its heaviest hair was about 20 triangles under the 14k
budget. And the rig's foot bone turns about a point at the height of the sole, not at the ankle, so a
stiff shoe swings out from under the trousers when the foot points.

## Decision

1. **The asset build models a hiking boot** (`tools/optimize-assets/src/shoes.ts`). It has a sole cut
   away under the arch, a stepped heel, a leather upper lofted from the outline of the foot to the
   collar, a toe cap, a heel counter, a tongue and laces. One description fits both bodies, from six
   measurements each. A worn trainer and a canvas high-top were compared in the game; the light soles
   showed as pale flecks behind the heels, and the hem hid the high-top's height.
2. **The trousers get a new end.** They are cut at a clean ring of vertices below the knee and rebuilt
   down over the collar, with a turned-in hem.
3. **The collar and the hem share one weighting** (`footShare`). The sole and the top of the foot
   follow the foot; the collar and hem share its motion with the shin. They bend together, so the
   overlap holds in any pose.
4. **The leather is a fixed dark brown and the accent colours the laces**, at a quarter of its
   strength: at full strength they glowed in a flashlight. This also fixes outfits
   players have already saved, which a change to the presets would not. The boot is darker than all but
   the darkest skin tones; there the black rubber and the laces set it apart.
5. **Ground contact uses both ends of the flat sole** (`findSoles`). It took the lowest vertex in the
   front half, and on a flat sole compression noise decided which one that was.
6. **The solid things are drawn in this order: props, ground, contact shadows, characters.** The shadow
   was drawn last of all, 1.5 cm up, and painted over the soles. Now the boots cover it. It can also
   count as 35 cm nearer the camera in the depth test, because a flat blob on creased ground was cut
   with a hard edge wherever the ground rose beside the feet. It leans with the slope as well. The
   ground still comes after the props, which saves drawing what they hide.
7. **A garment's grazing sheen is capped at what the cloth itself reflects.** Its strength was fixed,
   so on dark trousers it outweighed the cloth: a raised thigh turned grey-white.

## Consequences

- A body is 10,034 triangles (masculine, was 10,028) or 9,652 (feminine, was 9,551).
- Each character draws one more mesh, the laces. There is no new texture or shader program.
- The hem covers the collar in every gait; `shoes.test.ts` holds 5 mm.
- The outfit's accent now shows only in the laces.
- A plant or prop within 35 cm in front of a contact shadow is darkened by it.
- The boot doesn't bend at the toes: the rig has no toe joint.
