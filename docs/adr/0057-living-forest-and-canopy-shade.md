# ADR 0057: A living forest, with dread from canopy shade instead of fog

- Status: proposed (accepted when the owner signs off the look in #259)
- Date: 2026-12-24
- Issue: #259
- Related: ADR 0018 (rendering look), #29 (day look), #258 (bible amendment)

## Context

The owner rejected the fog and skeletal trees. The amended bible asks for a lush late-summer
forest by day, clear air, dread from dark places, and decay with distance from camp. Night is
unchanged. The hard limit is a phone: Medium allows 600 draws and 800k triangles.

## Decision

1. **Vitality is zone data.** `zone.vegetation.vitality` (1 alive, 0 dead) decides per tree, from
   its position, whether it is drawn in leaf or withered, and which undergrowth grows. No system
   knows a zone or species by name.
2. **Trees are branching meshes with leaf cards.** Each species is built at two details (near,
   mid) and as a baked impostor beyond. Living and withered versions share the same limbs, so
   perches stay valid.
3. **Dark places are worldgen data.** `WorldData.thickets` are seeded dense stands beside trails.
   They change tree placement, so `WORLDGEN_VERSION` is 5.
4. **Small undergrowth is a carpet, not world data.** It has no collision and no rule reads it, so
   the client grows it from the seed in cells around the player. The server and saves never carry it.
5. **Shade is a map, not shadows.** A low-resolution texture holds canopy closure and ground
   height. Materials dim sun and sky light by it, more with distance from the eye. It costs one
   vertex texture read and works at every shadow quality. It fades out with daylight.
   In a thicket it climbs the trees, so from afar the stand reads as a dark gap in the treeline.
6. **Daytime distance is haze by depth**, tinted toward the sun. Height fog drops to local mist.
7. **Moonlight filters through.** Night keeps its fog, colour and light, but a full canopy blocks far
   more of the moon than bare trees did. Moon shadows are half strength and leaves lose their green.
8. **Cull by view wedge.** Only instances the camera faces are submitted. Shadow casters are
   separate meshes gathered all round the player, so a tree behind the camera still casts.

## Consequences

- Turning the camera refills instance lists, which costs CPU on fast turns.
- The ground is the most expensive surface per pixel. It uses plain texture lookups (explicit
  gradients cost several times as much), draws after everything standing on it, and on Low takes one
  lookup per scan with no bumps.
- Alpha-tested leaves cost fill rate. Draws and triangles are measured in CI; frame time on a real
  phone is not, and must be checked on the owner's device before rings 2, 3 and 5 are built out.
- Shade is per vertex, so its edge on large, coarse meshes is soft.
- Textures add about 2.8 MB to the first load, which stays well under the 20 MB budget.
