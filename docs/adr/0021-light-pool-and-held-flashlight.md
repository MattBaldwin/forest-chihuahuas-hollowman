# ADR 0021: A fixed light pool under a per-preset budget, and a held flashlight

- Status: accepted
- Issue: #28

## Context

Light is safety and a weapon, so the campfire, flashlights, torches and lanterns must look central.
They must also fit the performance budgets (bible Non-Negotiable 9). The supervisor's audit (#156,
#160) found that every flashlight cast shadows, that the fire was a shadowed point light (six cube
faces), and that each change in light count compiled a new shader variant. three.js bakes the
number of lights of each type, the shadowed ones and the spot-light maps into every lit program,
and it leaves invisible lights out of that count. The owner's feedback on the #132 demo asked for
two things: the player visibly holds the flashlight (on both body frames and on remote players),
and the beam has no "dancing lights".

## Decision

1. **One fixed light pool per scene** (`engine/lighting/scene-lighting.ts`). `LIGHT_BUDGETS`
   (`engine/lighting/light-budget.ts`, keyed by preset, with `QUALITY_PRESETS` left untouched) sets
   the number of shadowed and plain spot and point lights. They are created once and stay
   visible. Unused slots get zero intensity, and an unused shadowed slot sets
   `shadow.autoUpdate = false`, so it stops re-rendering its map. Every spot keeps the same cookie
   map. The light count, the shadowed count and the spot-map count never change in play, so no
   program compiles when a player joins or switches a flashlight.
2. **A budget planner gives the slots out by distance** (pure, allocation-free, unit tested). Each
   source is ranked by its distance from the camera to the edge of its light. The local flashlight
   is pinned first, and a holder keeps its slot unless another source is closer by 3 m or more.
   Only the local flashlight may take a shadowed spot slot. Point sources that allow shadows take
   the shadowed point slots: the fire on High, plus the nearest torch or lantern on Ultra.
   Point-light shadows draw only `POINT_SHADOW_LAYER`. A cube shadow renders six times, and the
   forest's instanced vegetation (#162) is never frustum-culled, so drawing everything cost the
   whole forest six times per shadowed point light (High went from 355 to 896 draw calls).
   Players, the Hollowman and other objects opt in with `castPointShadows`. The local flashlight's
   single spot shadow still draws everything, so trees shadow the beam.

   |                                        | Low | Medium | High | Ultra |
   | -------------------------------------- | --- | ------ | ---- | ----- |
   | Shadowed spot (local flashlight)       | 0   | 1      | 1    | 1     |
   | Plain spots (remote flashlights)       | 3   | 3      | 4    | 6     |
   | Shadowed points (fire, then a torch)   | 0   | 0      | 1    | 2     |
   | Plain points (fire, torches, lanterns) | 2   | 3      | 3    | 4     |

   **No GPU, one light.** On a software rasterizer (SwiftShader, llvmpipe; the check #157 uses
   to skip its warm-up) `SOFTWARE_LIGHT_BUDGET` replaces the preset's: one plain point light for
   the nearest fire or lamp, and every flashlight is a fake. three.js unrolls each pooled light
   into every lit shader, and there the shaders compile on the CPU. With Medium's full pool, the
   host's first frame in the two-browser smoke test took 1.5 to 2 times as long as on `main`
   (61 s against a 45 s limit on the CI runner). With one light it is back to `main`'s time. Runs
   that stand in for a GPU keep the preset's pool: the benchmark and the stats overlay (`?bench`,
   `?stats=1`, so #156's perf gate and the captures measure what a GPU runs) and the end-to-end
   shader test (`__FCH_FORCE_WARMUP__`).

   **No GPU, lighter fakes.** The same check also picks the software tier of the effects. There
   every pixel is shaded on the CPU too, so the cost of an effect is roughly its area on screen.
   On SwiftShader, at the camp's spawn view, the full campfire cost about 9.5 ms of a 180 ms main
   pass, ten fake beam cones 4 ms and eleven held flashlights 1 ms. CI's end-to-end run was
   10–15% slower than `main`, enough to push it past its time limit. On the software tier:
   - the campfire is built `LITE` (`CampfireDetail`): coarser logs, stones and coals, no normal
     maps (their per-pixel tangent frame was the costliest part), no smoke column and no moon
     shadows from its small parts. The flames, embers, coals' glow and charred logs stay;
   - `SOFTWARE_LIGHT_BUDGET.beams` lets only the two nearest flashlights (the local one first)
     draw their beam cone. Every flashlight keeps its ground pool;
   - held flashlight models have 12 lathe segments instead of 32.

   That brings the campfire to about 4 ms and the beams to about 1.5 ms. A GPU draws the full
   versions at every preset.

   Players usually arrive after the loading screen, so `SceneLighting` also keeps a hidden spare
   beam and flashlight model. The warm-up shows them, with every beam and pool, so their shaders
   compile behind the loading screen and stay cached for the players' own copies. A held
   flashlight is attached before the height fog patches the player, so it shares the fogged
   program.

3. **Fakes beyond the cap.** Every flashlight draws a static, additive, volumetric-looking cone
   (one draw call, no texture or noise), as wide as the light and soft at its rim, along its length
   and where it meets the ground. A flashlight with no real light also draws a soft pool
   where its beam meets the ground. Every spot has a 0.5 penumbra, so the real pools also fade
   at their edges instead of ending in a ring.
   **The campfire** (`engine/lighting/campfire-view.ts`) is built from cheap parts that pulse with
   the fire light's flicker. Its flame is eight camera-facing cards: domain-warped noise tongues,
   additive, with a white-yellow core over an orange and red outer layer, scaled so the stack
   stays orange instead of clipping white. Above them sit embers and a faint, fogged smoke column.
   The logs are subdivided cylinders with a scanned pine bark (albedo, normal and roughness), and
   they char black towards the fire, with a glow in the deepest cracks. The ring stones are smooth,
   lumpy spheres with a flattened base, in three shapes, with a scanned boulder surface projected
   from above at its real scale. Both scans are Poly Haven CC0 sets, pinned in
   `assets-src/sources.json` and listed in `ASSETS.md`; `CampfireView` falls back to the forest's
   procedural bark and stone maps when they are not given (unit tests). The optimizer now encodes
   normal maps as linear UASTC with Zstandard, and roughness maps as linear ETC1S, chosen by file
   name; colour maps stay sRGB ETC1S. The coals breathe, each at its own pace, with hot patches in
   a black crust. Logs, stones, ash and coals merge into one draw each; flames, smoke and embers
   are animated on the GPU (7 draws, two cached programs of its own).
4. **A static cookie.** `cookieProfile` is a soft hotspot over a smooth falloff that never
   brightens outwards (tested), with no smudges or rings. The dust motes are removed (bible
   decision of 2026-12-20).
5. **The held flashlight is a pose layer, not a rig change**
   (`characters/flashlight-hold.ts`). After the mixer poses the skeleton, a two-bone IK raises the
   right arm towards the aim, the hand turns so the barrel points along the aim with the thumb on
   top, and the fingers close round the barrel. All of it blends over locomotion by a weight that
   eases in when the light is on and out when it is off. It finds the bones by name on the shared
   skeleton, so it works on both body frames and on any player, and it re-binds on a body-frame
   change. The flashlight model is parented to `Hand.R`, and the beam starts at its lens. The arm
   only gets the barrel close to the aim, so the flashlight turns the last few degrees in the fist
   and the lens, the cone and the light point the same way. The beam points about 7° below the
   aim (`HOLD_TUNING.droop`), as a held light does, so it lands in a bright pool a few metres ahead
   instead of grazing the ground.
   It has to read in the hand. It is a full-size camping flashlight (26 cm, 3 cm head). The fist
   closes near the tail, so the body and head stand clear of it, and the thumb lies along the
   barrel. The grip is a light grey and the bezel is bright, and the material is mostly
   dielectric: with no environment map a metal loses its diffuse response and reads black at
   night. A moonlight-tinted fresnel rim keeps its silhouette visible on the unlit side. The rim
   is a cool tint, not neutral fill, and costs one shader program shared by every flashlight.
   `characters/*` gained two new files and no edits, which keeps it clear of #151.
6. **Presentation only.** Fire radius and strength, and whether each flashlight is on, will come
   from the sim's light sources (#32). Until then the fire uses the look's tier 1 radius at full
   strength, the local F key switches the local beam on the client only, and remote flashlights
   show as on.

## Consequences

- Adding a light source never changes the shader set. Raising a preset's light budget does
  change it, but only when the scene is built.
- Each pooled light costs fill rate on every lit fragment, even when it is dark. That is why the
  plain pools are small and the fakes carry the rest.
- #160 can build on the planner (for example, baked fire shadows or a shared menu and game light
  rig) without changing who owns the slots.
- #155 (equipped items) should use `FlashlightHold`'s approach, a hand socket plus an aim pose,
  for held lights such as a torch.
