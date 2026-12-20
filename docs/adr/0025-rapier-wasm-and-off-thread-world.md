# ADR 0025: Rapier as one cached WASM file; the world built off the main thread

- Status: accepted (agent's choice, within #161)
- Issue: #161
- Related: ADR 0018 (scenery and vegetation), ADR 0020 (Pages preview), ADR 0022 (performance
  budgets), bible Non-Negotiables 9–11

## Context

Before #161, `@dimforge/rapier3d-compat` shipped its physics engine as a base64 string inside its
JavaScript. Vite bundled that string twice: once in the page's sim chunk and once in the sim
worker (about 1.7 MB gzipped each). Every load downloaded the engine twice, decoded it from base64
twice and compiled it twice. Nothing about it could be cached separately from the JS around it.

After Play, single player also did all of its world work on the main thread. The page generated
the world (about 0.7 s), sent it to the sim worker by structured clone, then built the terrain
mesh (1.2 s) and the vegetation, whose procedural textures held about 15 MB of pixels in the JS
heap after upload. Long tasks of 0.6–1.5 s froze the loading screen.

## Decision

1. **Rapier's WASM is a separate, hashed file.** A build plugin (`rapierExternalWasm` in
   `apps/client/vite.config.ts`, also applied to worker bundles) rewrites the package's minified
   `init()` so it takes a compiled `WebAssembly.Module` instead of decoding its embedded base64.
   The plugin fails the build unless it finds exactly one match, so a Rapier upgrade that changes
   the code cannot silently bring the inline copy back. The `.wasm` is imported with `?url`, so
   Vite emits it as `assets/rapier_wasm3d_bg-<hash>.wasm` under `BASE_URL`.
2. **The page compiles it once and shares the module.** `physics/rapier-wasm.ts` fetches the file
   and compiles it with `WebAssembly.compileStreaming` (falling back to `WebAssembly.compile` when
   the server does not send `application/wasm`). The page passes the module to
   `initSim({ wasm })`, and the sim worker pool posts the same module to each worker in an `INIT`
   message. `@fch/sim` only gains an optional `wasm` option (`InitPhysicsOptions`); in Node (the
   server, tests) Rapier's own loader runs unchanged.
3. **CI checks the packaging.** `apps/client/scripts/check-bundle.mjs` runs at the end of the
   client build. It fails if the `.wasm` is missing or duplicated, if any JS file contains the
   Rapier binary's base64, if any JS file contains a WASM base64 run larger than 64 KB, or if
   Draco or `.map` files reach `dist`.
4. **The world is built off the main thread, from the seed.**
   - The sim worker generates the world itself from the seed in `START`. World data never
     crosses `postMessage`.
   - The page starts two module workers when single player is chosen:
     - `world.worker` runs worldgen and builds the terrain's mesh buffers
       (`scenes/terrain-data.ts`).
     - `textures.worker` generates the procedural bark, stone, card-atlas and ground pixels
       (`scenes/flora/texture-pixels.ts`).
   - They run in parallel, because each takes 0.7–0.9 s.
   - Each worker replies with one `ArrayBuffer` in the transfer list. `world-worker/transfer.ts`
     packs the data as JSON with typed arrays as 8-byte-aligned slices of the same buffer, and the
     page unpacks it as zero-copy views (about 20 ms for 39 MB).
   - Worldgen is deterministic, so the page and the sim worker get the same world from the same
     seed.
5. **Textures are freed after upload, and rebuilt after a lost context.**
   - Each procedural `DataTexture` drops its pixel array in `onUpdate`. The shared texture cache
     drops an entry when its texture is disposed.
   - Once the views are built, the game scene drops any provided pixels no texture took, because
     each set is a view onto the worker's whole transferred buffer.
   - After a WebGL context restore, three.js uploads every texture again from `image.data`. The
     game scene listens for `webglcontextrestored` and calls `restoreTextures`. It asks the texture
     worker for a fresh set of pixels, regenerates on the main thread anything the worker cannot
     serve, and marks each texture for upload. The textures draw black until the pixels arrive.
     The e2e spec `context-restore.spec.ts` checks this with `WEBGL_lose_context`.
6. **Scenery is built in steps.** The terrain view wraps the ready-made buffers. The vegetation is
   built by a generator (`vegetationSteps`): tree models, then three impostor bakes at a time,
   then the ground cover. The game scene yields to the browser between steps.
7. **The menu chunk loads only what the menu needs.** The game, lobby and builder scenes are lazy
   chunks: `SceneFactory` may return a promise. The page prefetches them when single player is
   being prepared.
8. **Deploy output.**
   - Production sourcemaps are `hidden` and moved to `<outDir>-sourcemaps/`, which is never
     deployed.
   - Draco is dropped: the asset pipeline uses Meshopt, and `pnpm assets:check` now rejects
     Draco-compressed GLBs.
   - The Basis transcoder is a hashed Vite asset, so the copied `public/decoders/` folder is gone.
9. **Props get a texture budget.** `pnpm assets:check` enforces a per-asset texture budget
   (`tools/optimize-assets/src/texture-budget.ts`):
   - Props: at most 512² per map.
   - Characters and creatures: at most 1024².
   - Standalone textures: at most 1024².
   - Every image must be KTX2.

   The optimizer resizes to the same budget. The lantern's maps went from 1024² to 512².

10. **Workers that fail are replaced.**
    - A sim worker whose game reported `FATAL`, or that raised an error, is terminated by its
      transport, never handed back to the pool.
    - If the Rapier download fails while a pre-warmed worker waits in the pool, the pool drops
      that worker. The next game then starts a new worker and tries the download again.
    - World and texture requests time out after 60 s (`WORLD_WORKER_TIMEOUT_MS`), so the load
      ends in the normal load-error message instead of hanging.
    - On a timeout or an error event, both page workers are terminated, and the next load
      starts a new pair.
11. **The shader warm-up runs in steps** (with #157's `warmShaders`):
    1. `compileAsync`, which uses `KHR_parallel_shader_compile` where the driver has it.
    2. A pause.
    3. Each scene texture uploaded with `renderer.initTexture`, with a pause after each.
    4. The warm frame.

    Before the warm-up, the game scene puts the camera behind the player and fills the vegetation
    around it, so the warm frame draws what the first frame will draw. It also applies the canvas
    size first, so the post targets are not reallocated on the first frame.

12. **The benchmark measures the load.** `?bench=1` records long tasks from before Play. Its result
    gains `load`: the `fch:game:*` phase times and the longest main-thread task between
    `load-start` and `first-frame`. A run on a real device checks the 100 ms criterion that
    headless CI (a software GPU, where the warm-up is skipped) cannot.
13. **zod stays in the menu chunk.** The menu validates content at boot, because the default look
    in the settings comes from a content preset. Removing zod would mean a generated zod-free
    preset snapshot in `@fch/content`. Today zod costs about 46 KB gzipped, which is not worth that
    now.

## Consequences

- **Bytes:**
  - First-playable bytes fell from 6.6 MB to 4.0 MB gzipped. The baseline is in
    `tools/perf/baseline.json`, and the details are in `docs/performance.md` under **Load time**.
  - The menu chunk fell from 447 KB to 332 KB gzipped.
  - `dist` shrank from 38 MB to 13 MB.
- **Main thread, Play to `loaded`:** no main-thread task exceeds 100 ms (the longest measured is
  97 ms).
- **Main thread, first frame on SwiftShader:** it is still one long task.
  - Our `frame()` returns about 12 ms into that task, and the rest is browser-native work after
    the callback returns. It stays the same when the warm-up is forced on.
  - Real-GPU verification of the first frame is a criterion on #160.
- **First-frame shadow programs:** in a scene's first render, three.js (0.187) draws the shadow
  maps before it sets up that render's lights. So the shadow casters in the first frame get
  depth programs keyed with no lights, and later frames add a second variant of the same shader
  with the real light counts. Which casters are in the first frame's shadow box depends on
  timing. At Ultra (a 50 m shadow box at the camp) the benchmark views count 24 programs instead
  of 22: the same 84 shaders are compiled in both builds.
- **Caching:** The Rapier `.wasm` is cached by its hashed name for a year (Caddy's `immutable`
  rule for `/assets/*-<hash>.*`). A client update that does not change Rapier downloads nothing
  for physics.
- **A Rapier upgrade must keep the plugin's pattern matching.** If the build fails with "expected
  one Rapier init", update `RAPIER_INIT_PATTERN` and the test in `tests/load-bundle.test.ts`.
- **Other build outputs:** Tests and the server use the package's own loader; only the client
  build is rewritten.
- **Content must be deterministic:** Anything new the world worker needs must come from
  deterministic content, because it is built in a worker from the seed.
