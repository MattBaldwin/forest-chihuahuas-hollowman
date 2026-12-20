# Quality presets and atmosphere

Graphics quality presets for the bible's performance budgets (Non-Negotiable #9), and the night
atmosphere they control (#27). The presets live in `apps/client/src/engine/quality.ts`; keep this
table in step with it. Players pick a preset in **Settings → Graphics quality** on the main menu,
or with `?quality=low|medium|high|ultra`.

## Per-preset settings

| Setting                             | Low      | Medium (default) | High    | Ultra    |
| ----------------------------------- | -------- | ---------------- | ------- | -------- |
| Pixel ratio cap × render scale      | 1 × 0.75 | 1 × 1            | 1.5 × 1 | 2 × 1    |
| Draw distance (far plane)           | 120 m    | 180 m            | 260 m   | 350 m    |
| Shadows                             | off      | on               | on      | on       |
| Shadow map size (moon)              | –        | 1024             | 2048    | 4096     |
| Moon shadow box (half-width)        | –        | 30 m             | 40 m    | 50 m     |
| MSAA on the scene render target     | 0        | 0                | 4       | 4        |
| Bloom (flames, embers, eyes)        | off      | on, ½ resolution | on, ½   | on, full |
| Chromatic aberration (scares)       | off      | on               | on      | on       |
| Height fog, LUT grade, AgX          | on       | on               | on      | on       |
| Film grain, vignette                | on       | on               | on      | on       |
| Sky (gradient, clouds, moon, stars) | on       | on               | on      | on       |

Point-light (fire, torch) and flashlight shadow sizes are derived from the shadow map size by the
lighting code (#28): half the moon's size.

### Why these choices

- **Fog, grade, grain and vignette are on everywhere.** They are the look (art direction: "film
  grain and vignette always on at a low level"; fog is how the rings read), and they cost little:
  the fog is a few instructions in each material's fog chunk, and tone mapping, LUT, vignette and
  grain are merged by `postprocessing` into one full-screen pass.
- **Low drops what costs fill rate or a pass**: shadow maps (one extra depth render of the scene
  per shadowed light per frame), bloom (a mip chain of downsample and upsample passes) and the
  separate chromatic-aberration pass (Low merges grain into the main effect pass instead), and
  renders at 0.75 scale. That is the headroom the bible's "30 fps on Low with 10 players, 40
  chihuahuas and enemies" needs, where the CPU and draw calls are the pressure.
- **Medium renders at 1× and keeps the full look** (moon shadows, bloom at half resolution, no
  MSAA) so that 1080p on M1 / Iris Xe class integrated GPUs fits 60 fps: the frame is one scene
  render, one 1024² shadow render over a 60 m box around the player, a half-resolution bloom chain
  and two full-screen effect passes.
- **High and Ultra** spend on sharpness: higher pixel ratio on HiDPI screens, MSAA (the post stack
  renders into its own target, so canvas antialiasing does nothing in game), bigger and sharper
  moon shadow boxes, and full-resolution bloom on Ultra.

### Measuring

These numbers have not yet been measured on the reference hardware (an M1 or Iris Xe laptop). The
headless CI browser renders with SwiftShader on the CPU, so its frame times say nothing about a
GPU. Use the stats overlay (`?stats=1` or **F3**) in the game or in `/lookdev?quality=…` on the
reference laptop; the documented perf test (bible → Success criteria) is where the budget gets
signed off.

## Atmosphere

`apps/client/src/engine/look/atmosphere.ts` sets up the night for a scene and retunes it each
frame:

- **Height fog per zone.** Each zone's `atmosphere` in `packages/content` sets its fog hue (the
  art direction's ring swatch), density, height falloff, brightness (relative to the camp's
  signed-off look-dev fog), cloud cover and moonlight. The renderer samples the zone at the
  player's ring radius and blends neighbouring rings over 40 m either side of a boundary, so the
  fog thickens and shifts hue as you walk out without a seam. Content validation rejects fog that
  thins outwards. Ring 1 at night is exactly the #108 look-dev look.
- **Moonlight** (8000 K, from the moon's direction in the sky) casts shadows in a box that follows
  the player. Its shadows are faint (30%) inside the fire's light, where warm light dominates,
  and firm up to full strength by 2.5 × the light radius, out in the trees. A cloud over the moon
  dims it by up to 65%.
- **Sky.** A dark gradient whose band above the treeline is the zone's fog colour, a drifting
  cloud layer lit at its edges and near the moon, and the moon and stars through the gaps. Dusk
  adds a muted ember glow low in the west, dawn a cold pale one in the east (both fade the stars);
  the glow peaks far below the bloom threshold, so the sky stays darker than anything the fire
  lights. `Atmosphere.setPhase('DUSK' | 'NIGHT' | 'DAWN')` eases between them over 8 s; the
  day-night loop drives it once the sim runs one.
- **Post-processing** (pmndrs `postprocessing`): bloom above an HDR threshold (only emissive
  sources pass), AgX tone mapping, a 32³ LUT grade, vignette, film grain, and chromatic
  aberration that only bursts on a scare (`post.triggerScare()`).

The campfire light and the amber fog inside its radius are driven through `Atmosphere.setFire`
by the lighting work (#28); until there is a campfire in the game the fog has no amber.

## Screenshots

`docs/screenshots/atmosphere/`, captured with `pnpm --filter @fch/client atmosphere:shots`
against a running dev server: `preset-*.jpg` (each preset, same framing), `zone-*.jpg` (the camp
dressed in each ring's air), `phase-*.jpg` (dusk, night and dawn horizons) and `game-camp-*.jpg`
(the in-game camp in single player). The look-dev scene takes `?zone=<zone>`,
`?phase=dusk|night|dawn` and `?camera=x,y,z,tx,ty,tz` for these.
