# ADR 0070: One generated chihuahua body; types are data

- Status: accepted
- Date: 2026-12-25
- Issue: #63

## Context

Every chihuahua type shares one body (art direction). It must be real size (20 to 25 cm at the
shoulder), fierce through eyes, ears and posture, within 3–5k triangles, four to a player and up to
forty on screen, and LOW has no shader programs to spare. The owner asked for motion that is "fluid
and not choppy".

## Decision

- **The body is built by a script** (`pnpm assets:chihuahua`, `tools/optimize-assets/src/chihuahua`):
  soft blended volumes are meshed, simplified and skinned; feet are placed on the ground and the legs
  solved to them, then baked to clips. No outside source, so no licence to track.
- **Vertex colours are masks** (light points, dark points, bare skin, openness to the sky). The client
  mixes a type's four coat colours through them into one small attribute. A type is its optional
  `look` in `packages/content`: coat and eye colour. Everything else is shared.
- **No new shader program.** Coat, trim and eyes all use the players' `skin` surface with vertex
  colours. The eyes glow through the emissive colour every standard material already has.
  `SurfaceSpec.wrap` (a uniform) turns off skin's red falloff, which made the fur look bald.
- **Three gaits were not enough.** Feet only match the ground if a clip's stride fits the speed, so
  there are four (walk, trot, run, sprint), played at `speed / clip speed` on one shared stride phase.
- **Blending owns its weights** (`blend.ts`). They always sum to one, so an interrupted blend cannot
  snap, as three's `fadeOut` does. One-shots have two copies, so a second bark blends from the first.
- **Two layers**: legs and trunk, and neck up plus tail. A bark or bite on the move keeps the step.
- **Ears and tail are springs** on top of the clips (`follow-through.ts`), so every transition carries
  through without being authored.

## Consequences

- A new type needs only a `look`. Features beyond colour (the mohawk's crest, collar glow, sparks)
  need geometry or effects that later work in #63 adds behind more `look` fields.
- `chihuahuas.test.ts` steps the view at 960 Hz while interrupting everything with everything, and
  fails if a joint jumps; another test bounds how far a planted foot slides.
- **Size is a type's `size`**, and stride, detail distance and collision (`chihuahuaBody()`) follow
  it. A roster check holds shipped types to the bible's 20–25 cm, so a bigger dog needs the owner to
  change the bible first.
- **Three levels by distance**: NEAR; MID (2,052 triangles instead of 5,006, no springs); FAR (also no
  collar, nose or shadow, and animated every other frame). Forty dogs at camp distances cost 141 draws
  and 119k triangles on Medium, 80 and 60k on Low, and no shader programs.
