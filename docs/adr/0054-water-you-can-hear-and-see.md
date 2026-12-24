# ADR 0054: Water sounds from where it is, reads as water, and reacts to waders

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
   the horizon); per-vertex depth (from worldgen) for the tint, the opacity and a soft edge at the bank;
   a faint, broken shoreline; specular widened where the normals vary faster than a pixel, so the
   moon's and the flashlight's glints never crawl. No depth texture or render-to-texture pass: on
   a phone the water costs three texture reads and a short loop per water pixel.
5. **Wading is presentation driven by sim state.** `WadingFx` reads each drawn player's position and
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
6. **Test launches** can start at a stream: `?kit=1&spawn=water.bank` or `water.ford`, gated like
   `?spawn=<resource-node>`, for captures and end-to-end checks.

## Consequences

- Any new watercourse feature, zone or water sound is content: a `sound-emitter` with a `WATER`
  anchor, or different falloff numbers.
- When the sim models wading (speed, deep water), it can publish a wading flag or step events;
  `WadingFx` and the footstep surface switch can read them instead of the world query, behind the
  same presentation.
- Footstep timing of the rings is approximate (stride by distance). A later issue that emits step
  events from the animation can drive the rings and the footsteps from the same plants.
