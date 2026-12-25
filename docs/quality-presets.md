# Quality presets and atmosphere

Graphics quality presets for the bible's performance budgets (Non-Negotiable #9), and the night
atmosphere they control (#27). The presets live in `apps/client/src/engine/quality.ts`; keep this
table in step with it. Players pick a preset in **Settings → Graphics quality** on the main menu,
or with `?quality=low|medium|high|ultra`.

A browser with no GPU acceleration (a software rasterizer: SwiftShader, llvmpipe or softpipe)
starts on **Low** instead of Medium and says so on the main menu, until the player picks a preset
themselves (#178, ADR 0030). A picked preset and `?quality=` always win; `?bench` and `?stats=1`
pages keep the default.

## Per-preset settings

| Setting                             | Low              | Medium (default) | High           | Ultra          |
| ----------------------------------- | ---------------- | ---------------- | -------------- | -------------- |
| Pixel ratio                         | 1 × 0.75         | native (cap 2)   | native (cap 2) | native (cap 2) |
| Dynamic resolution floor            | off (fixed 0.75) | 0.6              | 0.75           | 0.85           |
| Antialiasing                        | SMAA (high)      | MSAA ×4          | MSAA ×4        | MSAA ×8        |
| Draw distance (far plane)           | 120 m            | 180 m            | 260 m          | 350 m          |
| Small undergrowth drawn within      | 22 m             | 38 m             | 48 m           | 60 m           |
| Shadows                             | off              | on               | on             | on             |
| Shadow map size (moon)              | –                | 1024             | 2048           | 4096           |
| Moon shadow box (half-width)        | –                | 30 m             | 40 m           | 50 m           |
| Bloom (flames, embers, eyes)        | off              | on (mipmap blur) | on             | on             |
| Chromatic aberration (scares)       | off              | on               | on             | on             |
| Height fog, LUT grade, AgX          | on               | on               | on             | on             |
| Film grain, vignette                | on               | on               | on             | on             |
| Sky (gradient, clouds, moon, stars) | on               | on               | on             | on             |

### Local lights (#28)

The campfire, flashlights, torches and lanterns are drawn through a fixed pool of lights sized per
preset (`apps/client/src/engine/lighting/light-budget.ts`; see ADR 0021). The pool never changes
during play, so no shader variant compiles when players join or switch a flashlight on. Sources
beyond the pool show only their fakes: the beam cone, a soft ground pool, and the flames.

| Light pool                               | Low | Medium | High | Ultra |
| ---------------------------------------- | --- | ------ | ---- | ----- |
| Local flashlight casts shadows           | no  | yes    | yes  | yes   |
| Remote flashlights with a real spot      | 3   | 3      | 4    | 6     |
| Campfire casts shadows                   | no  | no     | yes  | yes   |
| Nearest torch or lantern casts shadows   | no  | no     | no   | yes   |
| Plain point lights (fire, torches, etc.) | 2   | 3      | 3    | 4     |

Remote flashlights never cast shadows. Spot and point shadow maps are half the moon's size, and at
least 256. Fire, torch and lantern shadows draw only objects opted in with `castPointShadows`
(people and the Hollowman), not the forest. These budgets stay within the frame budgets in
`engine/perf/budgets.ts` (#156), and a test enforces this.

With no usable GPU (a software rasterizer such as SwiftShader), the pool shrinks to one plain point
light for the nearest fire or lamp, whatever the preset, and every flashlight is drawn with its
fakes. There each pooled light makes every shader slower to compile on the CPU (ADR 0021). Every
pixel is shaded on the CPU too, so the effects also use their software tier there: a lighter
campfire (coarser, no normal maps, smoke column or moon shadows from its parts), beam cones for the
two nearest flashlights only (every flashlight keeps its ground pool), and coarser held
flashlights. The benchmark and the stats overlay keep the preset's pool and the full effects, so
their numbers describe a GPU.

### Why these choices

- **The visual quality bar** (`docs/design/visual-quality-bar.md`) sets the floor: from Medium up,
  rendering is native on HiDPI screens and antialiased. The post stack renders the scene into its
  own half-float target, so the canvas's `antialias` flag does nothing in game; antialiasing is
  MSAA on that target (`EffectComposer` multisampling) from Medium up, and SMAA on the final image
  on Low. The canvas is created with `antialias: false` on every preset (#157): a multisampled
  default framebuffer at device pixel ratio 2 is memory spent on nothing in play. The menu,
  lobby, builder and ending scenes, which have no post stack, draw through `AntialiasedPath`: the
  same MSAA or SMAA as the game, without tone mapping or grade, so every scene is antialiased on
  every preset (before #157 they were aliased on Low and Medium).
- **Dynamic resolution** keeps native resolution inside the budget. `DynamicResolution` smooths
  the frame time and, while it misses the budget by 20%, steps the render scale down by 0.1 (at most
  every 1.5 s) to the preset's floor; after 5 s back on budget it steps up by 0.05. The budget is
  60 fps, or the display's refresh interval when that is longer (#157): the render loop measures
  it as the lowest sustained frame time (a vsync-locked 50 Hz panel shows 20 ms frames, which are
  on budget there). Refresh rates under 45 Hz are not trusted as a budget. Steps are coarse
  because each one resizes the render targets. `?dynres=0` pins native resolution (for captures).
- **Fog, grade, grain and vignette are on everywhere.** They are the look (art direction: "film
  grain and vignette always on at a low level"; fog is how the rings read), and they cost little:
  the fog is a few instructions in each material's fog chunk, and tone mapping, LUT, vignette and
  grain are merged by `postprocessing` into one full-screen pass.
- **Low drops what costs fill rate or a pass**: shadow maps (one extra depth render of the scene
  per shadowed light per frame), bloom (a mip chain of downsample and upsample passes), MSAA and
  the chromatic-aberration pass, and renders at 0.75 scale with SMAA. That is the headroom the
  bible's "30 fps on Low with 10 players, 40 chihuahuas and enemies" needs, where the CPU and draw
  calls are the pressure. (The bar lets Low give up native resolution but not antialiasing.)
- **Medium keeps the full look**: moon shadows over a 60 m box, bloom and MSAA ×4. At 1080p (the
  budget's resolution) the frame is one multisampled scene render, one 1024² shadow render, the
  bloom's mip chain and two full-screen effect passes; on a HiDPI laptop
  panel, dynamic resolution trades pixels for frame time down to 0.6.
- **High and Ultra** spend on sharpness: bigger and sharper moon shadow boxes, a higher dynamic
  resolution floor and MSAA ×8 on Ultra. (Bloom uses `postprocessing`'s mipmap blur on every
  preset, which works from the full-resolution input down its own mip chain; the old per-preset
  bloom resolution scale only sized a render target nothing read, and was removed in #157.)

### Measuring

These numbers have not yet been measured on the reference hardware (an M1 or Iris Xe laptop). The
headless CI browser renders with SwiftShader on the CPU, so its frame times say nothing about a
GPU. Use the stats overlay (`?stats=1` or **F3**) in the game or in `/lookdev?quality=…` on the
reference laptop; the documented perf test (bible → Success criteria) is where the budget gets
signed off. The per-preset budgets, the overlay's colours, the hands-free benchmark (`?bench=1`)
and the CI gates are in [`performance.md`](performance.md).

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
against a running dev server, at 1600×900 and deviceScaleFactor 2: `preset-*.jpg` (each preset, same framing), `zone-*.jpg` (the camp
dressed in each ring's air), `phase-*.jpg` (dusk, night and dawn horizons) and `game-camp-*.jpg`
(the in-game camp in single player). The look-dev scene takes `?zone=<zone>`,
`?phase=dusk|night|dawn` and `?camera=x,y,z,tx,ty,tz` for these.
