# ADR 0056: Water sounds from where it is, reads as water, and reacts to waders

- Status: accepted
- Date: 2026-12-24
- Issue: #242
- Related: ADR 0045 (spatial audio), ADR 0021 (light budget), `docs/design/visual-quality-bar.md`

## Context

The owner played on an iPhone and heard running water everywhere in the Drowned Hollow without
seeing any, and nothing happened when walking through a stream. Three causes: the creek was a
zone-wide, non-positional ambience bed; the water surface was a static, flat, dark sheet; and
nothing presented a player standing in water.

The sim does not model wading yet: there is no wading speed and no deep-water blocking, and no
sim event for a foot entering water. Those rules are out of scope here (#242). The world data the
sim and every client share already knows where water is (`TerrainQueries.waterAt`: depth, surface
height, current, deep or shallow, from the worldgen water features and their `WaterSection`s).

## Decision

1. **Water emitters are content** (additive to ADR 0045's `sound-emitter`): a new anchor type
   `WATER` (`features`, `maxVoices`, `stretchLength`, `deepGainDb`). The client cuts every
   watercourse into stretches: its shallow and deep sections (`waterSections`, the same split
   worldgen uses), each split into pieces of at most `stretchLength` metres. Every 0.25 s it finds
   the `maxVoices` stretches nearest the listener within the emitter's reach; each voice sits at
   its stretch's point nearest the listener, so the sound walks with you along a bank instead of
   jumping between fixed points. A voice whose stretch drops out of the nearest set fades out
   before taking another (`StretchSlots`), so nothing jumps while audible, and never more than
   `maxVoices` water voices play per emitter. Attenuation, HRTF panning and the occlusion
   approximation are ADR 0045's. `sound-emitter.stream` uses 3 voices, full level to 30 m and
   silent by 42 m (agent's choice), deep pools 5 dB quieter than riffles.
   It sounds streams only: bogs are still water and stay quiet (a still-water sound would be a
   second emitter with `features: ['BOG']`).
2. **The creek is no longer a bed.** `sound.creek` is now positional (mono), and the Drowned
   Hollow soundscape is the late-autumn bed alone.
3. **Footsteps know wet feet.** Entity anchors gain an optional `surface: 'DRY' | 'WATER'`. The
   client decides which from the shared world (`waterDepthAt` at the entity, > 4 cm), at the tick
   rate. The three leaf-litter footstep emitters are `DRY`; three new emitters play a recorded
   wading loop (`sound.footsteps-wade`, CC0) in water.
4. **The water surface is a shader extension of `MeshStandardMaterial`** (`water/water-surface.ts`),
   so it keeps three's lights, shadows, the height-fog patch and the shader warm-up:
   a client-made tileable ripple normal map, scrolled downstream by two-phase flow mapping from a
   per-vertex current (and a slow wind ripple on still water); Schlick fresnel towards a reflection
   gradient (the live sky colours from `NightSky.reflectionColours()` above, a dark treeline near
   the horizon, and a reflected canopy that breaks up the pale band where the reflected ray climbs
   into the trees). Because the portrait follow camera looks down steeply, where reflection is
   weak, the water also carries itself: a body colour from the zone's water colour that darkens
   towards near-black teal with depth, a Fresnel floor high enough that the broken reflection of
   sky and canopy shows from above, and darker, stirred water round a wader's legs. Subtle by
   design: flow lines are many thin (2-8 cm), short, wavering streaks in hashed lanes, a faint
   sky-tinted lift only in faster, deeper mid-channel water. Foam is a mask (rings, legs, fast
   current against the bank) broken into hashed specks and short dashes along the flow, so it
   never draws a line or a closed loop, and never on the see-through edge. The ripple normal
   blends the tile with a rotated copy at an unrelated scale (alone, its plane waves interfere
   into fingerprint-like rings), and the lights and the reflection see a partly calmed normal.
   Fine detail fades with the pixel's footprint in metres. At night (judged from the sky's
   brightness, as the glint ceiling is) the Fresnel floor rises from 0.15 to 0.32, so a soft
   reflection of the night sky outlines the stream by moonlight, just lighter than the bank; the
   body keeps less diffuse colour and turns see-through where you look down into it, and the
   specular lobe widens a little (a flashlight held near the eye mirrors back off almost no
   ripple), so the beam shows as a broken sheen and the bed below, not a flat disc. Foam specks
   each take their own angle and length. The sheet fades out as its depth above
   the terrain (interpolated on the same triangles as the ground) reaches 0, so where it meets a
   rising bank there is no straight cut. A character's contact shadow (drawn on the ground, which
   in a stream is the bed) fades out with the water depth (`water/water-contact.ts`). Specular is
   widened where the normals vary faster than a pixel, so the moon's and the flashlight's glints
   never crawl. The direct specular is soft-clipped below a ceiling set by the sky's brightness, so
   by day a glint is a sheen that never clips to white, whatever the weather, and at night the
   dark sky leaves glints free to sparkle. No depth texture or render-to-texture pass: on a phone
   the water costs a handful of texture reads and a short loop per water pixel.
5. **The water meets the bank on the water's own edge, not the terrain grid.** The grid is 4 m
   and a stream is a few metres wide between straight-segment edges, so a sheet that stops on grid
   cells reads as a slab with square ends. `water/shore-field.ts` samples, at each grid vertex near
   water, the signed distance to the nearest stream or bog footprint (mirroring the feature
   index's geometry: round caps at open ends, discs for single-point bogs), limited by where the
   bank rises out of the water (depth × 4). A signed distance to a straight edge interpolates
   exactly across a triangle, so the shader cuts the sheet along the real edge, moves it up to
   ±1.2 m with world-space noise so the line is irregular, fades it in over about a metre, and
   draws nothing past it. Every cell the edge can reach gets water, and the same field darkens a
   wet margin on the bank up to 3 m out.
6. **Wading is presentation driven by sim state.** `WadingFx` reads each drawn player's position and
   movement mode (from the snapshot, or the local prediction) and the water depth there. Foot plants
   are paced by distance travelled (a stride per mode), not by the animation, so local and remote
   players get the same rings, and the character and gait code is untouched. Each plant starts an
   expanding ring that bends the water's own normals (up to 12 at once, drifting with the current);
   a running step or a landing in water also throws lit, motion-stretched droplets (one instanced
   draw, nothing drawn when none fly). Up to 4 players standing in water get a soft foam collar
   where the surface meets their legs. A figure seen several metres on after a slow frame is
   followed along its path in half-metre steps, so a ford crossed between two frames still rings and
   splashes; only a jump of over 20 m (a respawn) counts as a teleport. Standing still in water
   leaves a faint ring now and then.
7. **Test launches** can start at a stream: `?kit=1&spawn=water.bank` or `water.ford`, gated like
   `?spawn=<resource-node>`, for captures and end-to-end checks.

## Consequences

- Any new watercourse feature, zone or water sound is content: a `sound-emitter` with a `WATER`
  anchor, or different falloff numbers.
- When the sim models wading (speed, deep water), it can publish a wading flag or step events;
  `WadingFx` and the footstep surface switch can read them instead of the world query, behind the
  same presentation.
- Footstep timing of the rings is approximate (stride by distance). A later issue that emits step
  events from the animation can drive the rings and the footsteps from the same plants.
