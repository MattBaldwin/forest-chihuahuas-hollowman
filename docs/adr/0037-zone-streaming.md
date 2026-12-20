# ADR 0037: Stream zone assets by distance

- Status: accepted
- Issue: #31

## Context

Bible Non-Negotiable 11: under 20 MB before the first playable moment, zone assets streamed after
that. The asset pipeline (#8) already groups files into bundles by folder (`core`, `audio`,
`zone-<ring>`) and the `AssetManager` reference-counts every asset, but nothing loaded or released
bundles by position. The owner plays on an iPhone, where memory is the tightest budget (ADR 0034).

Today the zone rings have almost no downloaded art: the forest is procedural (ADR 0018), and its
largest per-ring cost is on the GPU. The terrain's 100 chunk meshes hold about 34 MB of vertex and
index buffers (ring 1 about 0.4 MB, ring 5 about 17 MB). Three.js uploads a mesh the first time it
is drawn and never frees it, so a walk to the edge of the world left the whole forest's terrain on
the GPU. Every point of interest and landmark was one instanced mesh per part kind across the
whole world, drawn from anywhere (its bounding sphere spans the world).

## Decision

1. **A pure `ZoneStreamer`** (`apps/client/src/assets/zone-streamer.ts`, no Three.js) decides which
   rings are resident from the camera's distance from the camp. The camera sees radii
   `[r − view, r + view]` (its far plane is the preset's draw distance). A ring is acquired when that
   band, widened by `STREAM_PREFETCH_M` (60 m), overlaps the ring padded by `BOUNDARY_WOBBLE`, and
   released when the band widened by `STREAM_RELEASE_M` (120 m) no longer does. So nothing within
   the far plane is ever missing (a test walks the world on every preset's draw distance and checks
   it at every metre), loading starts at least 60 m before a ring can be seen, and there are 60 m of
   hysteresis against loading and dropping a ring while pacing along a boundary. It acquires before
   it releases, so something two rings share is never dropped and rebuilt in one step. Margins are
   agent's choice.
2. **Resources plug in per ring** (`ZoneResource`: `acquire(ring)`, `release(ring)`). The game
   registers three (`scenes/zone-scenery.ts`):
   - **Zone bundles** (`zone-<ring>`, `assets/zone-bundles.ts`): one `AssetManager` reference per
     asset while the ring is resident, so the last ring (or creature) to let go of an asset frees
     it. Bundles come from the folder layout, so there is no list to edit.
   - **Terrain chunks**: hidden, and their geometry disposed (GL buffers freed), when no resident
     ring overlaps the chunk's span of distances from the camp. The typed arrays stay, so drawing
     a chunk again re-uploads it; that is also what a context restore does (ADR 0029).
   - **Sites** (points of interest and landmarks): one `SitesView` per ring, built when the ring is
     acquired and disposed when it is released. Every site draws with the vegetation's shared
     stone material, and ring 1 always has one (hollowed campsites have `minPerRing: 1`), so the
     shader warm-up at the camp has already compiled what later rings' sites use.
     A generic `radialResource` shows a group while any resident ring overlaps its `[lo, hi]` span
     (reference counted), so a chunk across a boundary stays up while either ring is resident.
3. **Only `core` and the spawn ring before the first frame.** The game scene awaits
   `scenery.ready(cameraPosition)`: the camera's ring (ring 1 at the camp) must be loaded. Other
   rings in view (ring 2 from the camp on High and Ultra) are built at once, since their terrain
   and sites are local, but their bundles' downloads wait for the first frame (`openDownloads`).
   The boot keeps `zone-1` resident with the game scene's assets, so single player still works
   with the network gone; a later ring that fails to download is logged and tried again when it is
   next acquired. A zone asset is decoration, never a rule.
4. **Presentation only.** The sim's colliders for the whole world are built once at load (the
   physics never streams), and nothing here reads or changes sim state.
5. **Measured.** The GPU memory tracker also counts vertex and index buffers (`bufferBytes`, kept
   out of the gated texture total, so no budget changes meaning). The benchmark's results carry
   `bufferMB` and a `streaming` summary: rings acquired and released and the longest main-thread
   streaming step. CI's Chromium runs with precise `performance.memory`.

## Consequences

- GPU buffers now follow the camera: at the camp, ring 1's chunks (plus ring 2's on the presets
  that see or prefetch it) instead of whatever was ever drawn. `README.md` → Assets and the PR for
  #31 have the before and after numbers.
- Vegetation is not streamed per ring: every ring uses most tree species (ring 1 uses 8 of 9), and
  the instances are already refilled from a 32 m grid around the camera (ADR 0018).
- New zone art goes under `assets-src/zone-<ring>/` and streams with no code change. A creature or
  item that must exist anywhere belongs in `core`.
- Streaming a ring costs a few milliseconds on the main thread (building one ring's site meshes);
  the benchmark reports the worst step so a regression shows.
