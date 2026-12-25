# ADR 0061: A light ceiling for characters, and garments fitted in the asset build

- Status: accepted
- Date: 2026-12-24
- Issue: #260
- Related: ADR 0019 (character fidelity), ADR 0059 (adult proportions)

## Context

Four artifacts showed on players, each traced by switching its suspect off:

| Artifact                                       | Cause                                                                                                                                                                                                      | Toggle that removes it               |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| Legs glow white in another player's flashlight | Overexposure: 2000 cd with decay 1.6 is hundreds of times what the night exposure can show, from arm's length to beyond 8 m. Bloom adds the halo but is not the cause: without it the legs are still white | Limiting the light on the body       |
| Shirt lit in vertical halves                   | The ordinary border between the lit and the unlit side, with the lit side blown out. It is not a shadow: it is the same with shadows off                                                                   | Limiting the light on the body       |
| Pale outline down the legs, day and night      | The cloth sheen added up to 0.45 of the light at grazing angles, without the division by π that diffuse light gets: many times the brightness of dark cloth                                                | Sheen strength 0                     |
| White line round the waist (feminine body)     | The lid that closes the trousers was 3 to 12 mm wider than the shirt's hem, a ledge facing the moon                                                                                                        | Hiding the trousers; tucking them in |
| White dash behind each knee (feminine body)    | One leftover triangle of about 0.9 cm² behind each knee, sharing no vertex with the leg, with normals facing straight up                                                                                   | Giving it the normals around it      |

## Decision

1. **Characters level off strong lights in their own material.** `CHARACTER_LIGHT` leaves a light
   alone up to a knee, then eases it towards a maximum, keeping its hue. It runs at the top of
   three's direct-light function in the `DetailMaterial` shader, so diffuse, sheen, hair highlights
   and eyes all get it. The shared lights, exposure and bloom are unchanged.
2. **Cloth sheen is a reflectance over π**, like the diffuse term.
3. **Soles use the cloth surface** (`ShoeTrim`), so no part of a player's clothing keeps the plain material.
   It is the shoes' own shader program, not a new one.
4. **The asset build fits the garments** after re-proportioning (`garment-fit.ts`): the trouser top
   goes inside the shirt and takes the shirt's skin weights, so it stays under it in motion, and leftover single triangles take the normals of their surroundings.

## Consequences

- No new shader program, texture or per-frame work: the ceiling is a few instructions per light.
- Characters no longer get brighter as a flashlight comes closer than some metres. The ground, props
  and held items still do: they use other materials.
- Only rigs with `DetailMaterial` surfaces get the ceiling. Today that is the players; an enemy rig
  gets it by declaring `surfaces`.
- `pnpm assets:proportion-players` repeats the garment fit from the composed sources.
- New bodies or garments get the same checks from `player-glbs.test.ts` (bind pose) and the
  client's `garment-fit.test.ts` (in motion).
