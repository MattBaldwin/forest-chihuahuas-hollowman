# ADR 0016: Atmosphere as zone content, and quality presets that toggle effects

- Status: accepted
- Issue: #27

## Context

The night look (fog, moonlight, sky, post-processing) was tuned in the look-dev scene (#108) and
signed off. The game scene still used placeholder lights and linear fog. The art direction asks
for fog that gets denser and changes colour per ring, moonlight shadows that read strongest away
from the fire, dusk and dawn skies, and four quality presets.

## Decision

1. **Zone atmosphere is content.** `ZoneType` gains a required `atmosphere` object (fog hue,
   density, height falloff, relative brightness, cloud cover, relative moonlight), validated by
   zod, with a rule that fog never thins outwards. The renderer never branches on a zone ID: it
   samples whatever zones the content defines by ring radius and blends across boundaries.
2. **One `Atmosphere` class** in `apps/client/src/engine/look/` composes the look-dev modules
   (`HeightFog`, `Moonlight`, `NightSky`, `PostPipeline`) for a quality preset and resolves the
   look each frame from the signed-off defaults + zone air + time of night. Pure helpers
   (`zone-atmosphere.ts`) hold the maths so it is unit tested without WebGL. Fire position and
   strength come in through `setFire`, so the lighting work (#28) owns the fire.
3. **Fog hue and brightness are separate.** A zone's swatch contributes only its hue, normalised
   to the palette fog token's luminance; `fogBrightness` (1 = the camp) sets brightness. This
   keeps ring 1 identical to the signed-off look while each ring keeps its own colour.
4. **Quality presets toggle effects, not just resolution.** `QualityPreset` gains
   `moonShadowExtent`, `bloom`, `bloomResolutionScale`, `chromaticAberration`, `msaaSamples`,
   `smaa` and `minRenderScale` (additive fields). `PostPipeline` takes them and builds only the
   passes it needs. To meet the visual quality bar, Medium and up render at native pixel ratio
   (cap 2) with composer MSAA, and a `DynamicResolution` controller drops the render scale only
   while frames miss the budget; Low uses SMAA at a fixed 0.75 scale. Fog, grade,
   grain and vignette stay on at every level because they are the look. Values and reasons are in
   `docs/quality-presets.md`.
5. **Time of night is presentation.** `DUSK`, `NIGHT` and `DAWN` sky looks are client data in
   `zone-atmosphere.ts`; the game scene shows `NIGHT` until the sim runs the day-night loop, at
   which point the scene maps the snapshot's phase onto `Atmosphere.setPhase`.

## Consequences

- Adding or retuning a ring's air is a content change only.
- `LookSettings` gains `fog.color` and `sky.twilight*` (all numbers, so look-dev JSON exports keep
  merging). Existing exports without them still load.
- The moonlight's shadow strength near the fire is one value per frame (from the player's
  distance), not per pixel; near the camp the fire overpowers the moon anyway.
- What `DAY` looks like is not decided here; it belongs with the day-night loop.
