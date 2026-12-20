# ADR 0022: Performance budgets per preset, measured in game and gated in CI

- Status: accepted
- Issue: #156

## Context

Bible Non-Negotiables 9–11 set the targets: 60 fps at 1080p on Medium on an M1 / Iris Xe laptop,
30 fps on Low with 10 players, 40 chihuahuas and enemies, a 20 Hz tick under 40 kbps per client,
and under 20 MB before the first playable moment. The graphics are about to scale up, and we had
no numbers: the stats overlay read `renderer.info` after the last of the post stack's passes
(so it under-reported), and nothing measured GPU time, sim ticks, memory, network or bytes.

CI renders on SwiftShader, a software GPU. Frame and GPU times there say nothing about a player's
machine, but draw calls, triangles, shader programs, GPU memory, download bytes, snapshot bytes
and the Node sim's tick time are the same on any machine (or, for the tick, scale with the CPU).

## Decision

1. **One budget table, in code.** `apps/client/src/engine/perf/budgets.ts` holds `FRAME_BUDGETS`
   per preset and `GLOBAL_BUDGETS` (server tick, network, first-playable bytes), with no Three.js
   import so the CI tool reads the same file. `QUALITY_PRESETS` is untouched. The numbers are the
   issue's proposal (agent's choice to tune), copied into `docs/performance.md`:

   |                                   | Low     | Medium    | High      | Ultra     |
   | --------------------------------- | ------- | --------- | --------- | --------- |
   | Frame                             | 33.3    | 16.7      | 16.7      | 16.7 ms   |
   | Draw calls                        | 300     | 600       | 1000      | 1500      |
   | Triangles                         | 300k    | 800k      | 1.5M      | 3M        |
   | GPU memory (textures + buffers)   | 128 MB  | 256 MB    | 512 MB    | 1 GB      |
   | Shader programs                   | 40      | 60        | 80        | 100       |
   | CPU ms: sim / scene / render / UI | 1/3/3/1 | 1/2/3/1   | 1/2/4/1   | 1/3/4/1   |
   | Shadow-casting lights             | 0       | 1 + local | 2 + local | 3 + local |

   Server: ≤ 5 ms per room per tick. Network: ≤ 4 KB/s down (40 kbps less headroom), ≤ 2 KB/s up.
   Load: < 20 MB gzipped before first playable. The issue's "render" CPU budget is split into
   `scene` (updates, animation, camera) and `render` (Three.js render calls) so the overlay can
   tell them apart. The two halves sum to the issue's number for every preset (Low 3 + 3 = 6,
   Medium 2 + 3 = 5, High 2 + 4 = 6, Ultra 3 + 4 = 7), and a test holds them to it.

2. **Measure in the game, only while someone is looking.** `PerfMonitor` is off until the
   overlay is shown or the benchmark runs; off, it wraps nothing, issues no GPU queries, reads no
   clocks and builds no sample, and the network meter and the worker's tick timing are off too.
   On, it turns `renderer.info.autoReset` off and
   resets once per frame, so counters cover every pass (shadow maps and post included). CPU time
   is split by subtraction: render is the time inside `WebGLRenderer.render` (wrapped), sim is
   what the scene brackets with `framePhases`, scene is the rest of the scene's frame, UI is the
   rest of the frame. GPU time uses `EXT_disjoint_timer_query_webgl2` ("n/a" without it). GPU
   memory is counted by wrapping the WebGL2 calls that allocate texture and render-buffer storage,
   so render targets, MSAA buffers and shadow maps are included, in format bytes (deterministic).
   The tracker must exist before the first upload, so it is installed only on a page opened to
   measure (`?stats=1`, `?bench=`); its per-frame wrappers (`bindTexture`, `activeTexture`)
   allocate nothing, and a lost context resets it. The shadow-light walk and the memory total
   refresh at 4 Hz (every frame for the CI views). The network meter serialises one message in 8
   per channel and counts the rest at that size.
3. **The sim's timing hook is optional and observational.** `createSim({ profiler })` takes a
   `SimProfiler` (`now`, `system`, `tick`). Without it `tickOnce()` is unchanged; with it the same
   runners run in the same order with a clock read between them. The system order, RNG streams and
   `snapshot()` shape are untouched (a test checks this on a generated world with six players
   over 220 ticks). A profiler can be switched off (`enabled = false`), and then the sim runs its
   plain loop. The single-player worker reports a summary each second (new
   `PERF` worker message); each server room logs one line per minute (`component: sim`, `warn`
   when its p95 is over 5 ms).
4. **A hands-free benchmark inside the real game.** `?bench=1` boots single player (fixed seed,
   the local player and 9 bots) and registers a `SceneDirector` that the game scene calls at
   load, per frame and at unload (a few additive lines in `game-scene.ts`). The director flies a
   scripted path from world data and adds 40 chihuahua stand-ins and the Hollowman stand-in (the
   projected load; neither creature is in the sim yet). It ends on a phone-readable results card.
   It waits behind the 18+ warning like the rest of the game on a browser's first visit.
   Using the real scene, not a copy, means the benchmark measures whatever the game draws as
   lighting, characters and scenery land.
5. **CI gates only deterministic numbers.** `pnpm perf:check` (`tools/perf`, CI job `perf`):
   - per preset, at 1920×1080 and DPR 1, `?bench=views` holds the camp and a forest spot in each
     of rings 1–3: draw calls, triangles, programs, GPU memory, shadow-casting lights;
   - first-playable bytes: every response until the game's first frame, gzipped as served;
   - Node: the sim tick for a 10-player room over 60 s of ticks (mean ≤ 2.5 ms, half the server
     budget; p95 ≤ 5 ms) and the msgpack snapshot size × 20 Hz against the network budget;
   - the 60 s path is archived (CPU-side numbers only) as the `perf-results` artifact.
6. **Debt is recorded, never hidden.** Anything over budget today is listed in
   `tools/perf/known-debt.json` with the issue that will fix it and a cap of the measured value
   plus 10%. The gate passes while it stays under its cap, fails if it grows, and reminds us to
   delete the entry once it is under budget. Budgets are never raised to make CI pass.

## Consequences

- Every PR sees the counters; a regression in draw calls, triangles, programs, GPU memory, bytes
  or tick time fails CI unless it is reviewed into the debt file against an issue.
- Frame-rate claims still need real hardware: the benchmark on the owner's phone, and the
  reference laptop for the bible's sign-off. The overlay's GPU line is "n/a" on Safari and most
  phones (no timer extension), and heap is Chromium-only.
- The overlay's network rates are JSON sizes of the protocol messages (close to the wire size,
  and the same in single player); the CI gate uses the real msgpack size.
- When chihuahuas and enemies get sim entities, `tools/perf/src/sim-bench.ts` should add them to
  its room, and the benchmark should drive them instead of stand-ins.
