# Performance

How we keep the game inside bible Non-Negotiables 9–11 as the graphics scale up (#156, ADR 0022):
the budget per quality preset, how to read the stats overlay, the hands-free benchmark, and what CI
gates. The budget numbers live in `apps/client/src/engine/perf/budgets.ts`; keep this page in step.

## Budgets

Per preset, at 1080p. Counters cover the whole frame: every pass, shadow maps and post included.

|                                        | Low     | Medium             | High               | Ultra              |
| -------------------------------------- | ------- | ------------------ | ------------------ | ------------------ |
| Frame time                             | 33.3 ms | 16.7 ms            | 16.7 ms            | 16.7 ms            |
| Draw calls                             | 300     | 600                | 1000               | 1500               |
| Triangles                              | 300k    | 800k               | 1.5M               | 3M                 |
| GPU memory (textures, buffers, canvas) | 128 MB  | 256 MB             | 512 MB             | 1 GB               |
| Shader programs                        | 40      | 60                 | 80                 | 100                |
| CPU ms: sim / scene / render / UI      | 1/3/3/1 | 1/2/3/1            | 1/2/4/1            | 1/3/4/1            |
| Shadow-casting lights                  | 0       | 1 + own flashlight | 2 + own flashlight | 3 + own flashlight |

Whatever the preset:

| Budget                          | Value                                  | Why                                     |
| ------------------------------- | -------------------------------------- | --------------------------------------- |
| Server sim per room per tick    | ≤ 5 ms                                 | 20 Hz leaves 50 ms; most is the network |
| CI sim tick (10 players), mean  | ≤ 2.5 ms                               | 2× margin for a slower production host  |
| Downstream per client           | ≤ 4 KB/s average                       | Bible: under 40 kbps (5 KB/s)           |
| Upstream per client             | ≤ 2 KB/s average                       | Inputs at 20 Hz                         |
| Before the first playable frame | < 20 MB (gzipped JS + required assets) | Bible Non-Negotiable 11                 |

Never raise a budget to make a gate pass. If a change is over budget, fix it or record it as known
debt against the issue that will fix it (see **CI gates**).

### Where a frame's time should go

At 60 fps a frame has 16.7 ms. The CPU and the GPU work in parallel, so each gets most of it, but
the browser also needs a slice (compositing, input, garbage collection):

- **sim (≤ 1 ms):** sending input and client-side prediction of the local player. The authority's
  own tick runs in the sim worker (single player) or on the server, not in the frame.
- **scene (≤ 2 ms at Medium):** everything the game scene does before drawing: interpolating and animating
  characters, the camera (and its collision), vegetation streaming, atmosphere updates.
- **render (≤ 3 ms at Medium):** the CPU side of Three.js drawing: culling, state changes and one call per
  draw, for every pass. Draw calls are what drive it, which is why they have a budget.
- **UI (≤ 1 ms):** the rest of the frame: the overlay and store updates. React renders on its own
  schedule and is not in this number.
- **GPU (≤ the frame):** the shading cost, mostly fill rate: resolution, MSAA, shadow maps, bloom
  and full-screen passes. Dynamic resolution trades pixels for GPU time on Medium and up.

At Medium that is 7 ms of the CPU's 16.7 ms (the issue's sim / render / UI of 1 / 5 / 1, with
render split into scene 2 + render 3). The rest is left unbudgeted on purpose: for the browser,
and for headroom on slower CPUs than the budget assumes.

## The stats overlay

Press **F3** in game (or open with `?stats=1`). Values are green within budget, amber above 85% of
it and red over it, against the active preset's budget.

Measuring costs nothing while the overlay is hidden and no benchmark runs: the monitor does not
wrap `render`, issues no GPU timer queries, reads no clocks around the sim, does not count network
messages and builds no per-frame sample, and the sim worker does not time its ticks. While it is
on, the shadow-light count and the GPU-memory total refresh four times a second. **GPU memory**
needs the page opened with `?stats=1` (or `?bench=`): its tracker wraps the WebGL calls that
allocate storage and must be in place before the first upload, so F3 on a page opened without it
shows "GPU mem: open with ?stats=1".

```
58 fps · 17.2 ms / 16.7          frame time (smoothed) against the frame budget
CPU sim 0.41 · scene 3.10 · …    CPU ms per part of the frame (above)
GPU 6.20 ms                      GPU frame time; "n/a" without EXT_disjoint_timer_query_webgl2
364 draws / 600 · 435k tris / 800k
24 programs / 60 · 1 shadow lights
30 textures · 52 geometries · 336 MB / 256 MB GPU
heap 85 MB · net ↓ 1.2 ↑ 0.4 KB/s
tick 0.58 ms p95 0.70 · character-motor 0.38 · …   the sim's tick (single player)
MEDIUM · GAME
```

- **GPU** is "n/a" on Safari, Firefox and most phones: they do not expose the timer extension.
- **GPU memory** counts every texture level, render target, MSAA buffer and the canvas, in the
  bytes their formats need (what a driver adds for alignment is not included).
- **heap** is Chromium only (`performance.memory`).
- **net** is the size of the protocol messages the client sends and receives. Snapshots are
  binary (ADR 0027) and count at their exact wire size plus Colyseus's 10-byte header, in single
  player too, so it shows what the same game would cost in multiplayer. Other messages count as
  JSON (close to the msgpack wire size); to keep that off the main thread's budget, one message in
  8 per channel (events, roster, inputs, …) is serialised to measure it and the others count at
  that size.
- **tick** is the authority's sim tick when it runs in this page (single player), with the three
  slowest systems. In multiplayer each room logs it instead: one line per room per minute with
  `component: "sim"` (`"room tick time"`, or `"room tick over budget"` at `warn` when its p95 is
  over 5 ms), with mean, p95, max and per-system means. Each room also logs `"room created"` once,
  with `worldgenMs` and `createMs` (wall time; both mostly spent waiting on the worldgen worker,
  ADR 0033).
- **Room creation (server).** Hosting a game must not stall the other rooms on the process.
  `apps/server/scripts/room-create-bench.ts` hosts rooms one after another while a 20 Hz timer
  records its gaps. Before #149: the worst gap was 1.17 s (worldgen 0.66–0.99 s on the room thread).
  After: under 70 ms for 5 rooms (p95 59 ms, no gap over 75 ms), and at most one gap of 77–95 ms
  (garbage collection) when hosting 8 in a row.

## The benchmark

Open the game with `?bench=1`, or **Settings → Run benchmark** on the main menu (it uses the
graphics quality chosen there). It needs no input, works on touch screens and with no game
server, and works under any base path (the GitHub Pages preview). Like every page of the game, it
shows the 18+ content warning first on a browser that has not confirmed it (bible NN8); one tap
and the benchmark starts. A browser that has confirmed before goes straight in. It:

1. starts single player on the fixed seed with 10 players (you and 9 scripted bots) and 40
   chihuahua stand-ins trotting around them (4 each), and the Hollowman stand-in in ring 3;
2. flies a 60 s path: an orbit of the camp (10 s), the first trail at head height out through
   rings 1, 2 and 3 as the fog thickens (40 s), then a push-in on the Hollowman (10 s);
3. shows a results card: the GPU's name, preset, frame time p50/p95/p99 and worst hitch, GPU ms
   where supported, CPU split, draw calls, triangles, programs, GPU memory and heap, each
   against its budget, and the load: the longest main-thread task between Play and the first
   frame (budget 100 ms, #161; "n/a" on browsers without the Long Tasks API) and when the first
   frame came. **Copy results** puts a text summary and the full JSON (with `load`: each
   `fch:game:*` phase in ms from Play, `longestTaskMs`, `tasksOver100`) on the clipboard;
   **Download JSON** saves it.

The first second is not recorded (first-use shader compiles and uploads). Dynamic resolution stays
on, as players get it; add `&dynres=0` for native resolution throughout. Other parameters:
`&quality=low|medium|high|ultra`, `&standins=0` (no chihuahua or Hollowman stand-ins),
`?bench=views` (the CI viewpoints instead of the path), `&benchAt=<s>` (hold the camera at that
moment of the path, for same-view captures; the run then never ends), `&benchStep=<s>` (move on by
a fixed step per frame instead of by the clock: `perf:check` does, so its worst frame's uploads
don't depend on the machine, #439; it counts the flight, and the worst frame of the circle round the camp apart). The JSON also has
`bufferMB` (peak vertex and index buffers, not part of GPU memory's budget) and `streaming`
(rings loaded and released, and the longest streaming step on the main thread, #31). The
chihuahuas and the Hollowman are render-only stand-ins until they exist in the sim: they project
the draw and shadow cost of the bible's "10 players + 40 chihuahuas" load, not their AI.

The results are also on `window.__FCH_BENCH__` (`{ state, result }`) and logged to the console as
`[bench] {...}`.

## CI gates

`pnpm perf:check` (`tools/perf`) runs in the `perf` CI job and fails the build when a measurement
is over budget and is not recorded debt. CI renders on SwiftShader (a GPU in software), so it
gates only numbers that do not depend on the GPU's speed, and never frame rate:

- **Render counters per preset.** A production build in headless Chromium at 1920×1080, DPR 1,
  `?bench=views&dynres=0` with no stand-ins: the camp and a trail viewpoint in each of rings 1–3.
  Draw calls, triangles, shader programs, GPU memory and shadow-casting lights.
- **First-playable bytes.** Every response the page loads until the game's first frame (menu,
  single player, the sim worker and its physics, models, fonts), gzipped as a static host serves
  it (already-compressed formats as they are).
- **Sim tick (Node).** A room of 10 players with the bots' scripted inputs on the single-player
  world, 60 s of ticks after a warm-up: mean ≤ 2.5 ms and p95 ≤ 5 ms. Chihuahuas join the room
  when they get sim entities.
- **Downstream per client (`tools/perf/src/net-bench.ts`, #159).** The same room plus 4
  chihuahuas per player (snapshot entities until chihuahuas have sim entities) that wander: a
  seeded random walk on a leash around their owner that stops, starts, changes gait and heading
  every 0.3–2 s and hops, with acceleration limited like the movement code. 60 s, every client with its own delta stream at a 150 ms round trip (its acks arrive
  that late, so its deltas are as large as they would be). Mean snapshot message (payload + the
  10-byte Colyseus header) × 20 Hz, plus roster changes and one exact-motion `MOTION` per client
  per second (the most the server sends), against the downstream budget. The same
  run with chihuahuas orbiting smoothly (the benchmark path's stand-ins, easy for delta
  prediction) is reported alongside as `netOrbit`.
  `tools/perf/tests/net-budget.test.ts` also checks #159's acceptance numbers in `pnpm test`:
  every snapshot ≤ 1.5 KB with 10 players moving, and ≤ 32 kbps average with 10 + 40.

It also runs the 60 s benchmark path at Medium and archives its CPU-side numbers (frame and GPU
times are dropped; they are meaningless on SwiftShader). Its uploads are gated (#412, #439, #444),
and the path is flown twice for them:

- **As the software renderer it is.** On SwiftShader the game skips its shader warm-up
  (`isSoftwareRenderer`), so what the warm-up would hand over up front arrives in the frames that
  first see it. These rows (`path.uploads.*`, `path.uploadsAtCamp.*`) keep their recorded debt.
- **With a phone's GPU name** (`Apple GPU`, as WebGL's `getParameter` reports it; drawing is still
  SwiftShader's). The game takes every phone's path and runs the warm-up. These rows
  (`pathPhone.*`) gate against the same budgets, with no debt.

Neither run loosens the other: each fails on its own.
Results are in the `perf-results` artifact (`results.json`, `report.md`, `bench-path.json`,
`bench-path-phone.json`) and in the job's summary.

Locally: `pnpm perf:check` (about 4 minutes; `--skip-build` reuses `apps/client/dist-perf`,
`--skip-render` runs only the Node part, `--levels=low,medium`, `--no-path`). The browser part
does not record Playwright traces.

### Known debt

`tools/perf/known-debt.json` lists what is over budget today, each with the issue that will bring
it under and a cap (the measured value + 10%). While a value stays under its cap the gate passes
and the report shows it as debt; if it grows past the cap the gate fails; once it is under budget
the report asks for the entry to be deleted. Add an entry only for a reviewed, ticketed overrun
(`--record-debt` writes entries for everything over budget, so check what it wrote).

Recorded with this page (#156); #159 cleared the snapshot entry (ADR 0027):

| Measurement                         | Today    | Budget  | Issue | Cause                                                                                                                                  |
| ----------------------------------- | -------- | ------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Medium GPU memory (every view)      | 319.5 MB | 256 MB  | #160  | Two full-resolution 4× MSAA half-float targets with depth (≈ 199 MB): the post composer's output buffer is multisampled like its input |
| Uploads round the camp, worst frame | 4.0 MB   | 3.15 MB | #444  | Merged meshes handed over in the frame they first come into view; seen since `perf:check` flies in fixed steps (#439)                  |

#268 corrected the meter, which had counted compressed textures at 4 bytes per texel (BC7, ASTC 4×4
and ETC2 RGBA8 take 1). Main read 16.2 MB too high on every preset. The Medium caps were lowered by
the same 17,038,884 bytes (351.4 → 335.2 MB), so the headroom stayed the same. The tables here were
recorded before that.

## Baseline

Measured on `main` @ 37dee7b (after #168) plus the load and bundle work of #161 by `pnpm perf:check --write-baseline`, stored
in `tools/perf/baseline.json`. Fixed views at 1920×1080, DPR 1, no stand-ins:

| Preset | View  | Draw calls | Triangles | Programs | GPU memory | Shadow lights |
| ------ | ----- | ---------: | --------: | -------: | ---------: | ------------: |
| Low    | camp  |        174 |   210,422 |       16 |    85.7 MB |             0 |
| Low    | ring1 |         97 |   179,261 |       16 |    85.7 MB |             0 |
| Low    | ring2 |        105 |   185,444 |       16 |    85.7 MB |             0 |
| Low    | ring3 |         82 |   143,391 |       16 |    85.7 MB |             0 |
| Medium | camp  |        358 |   430,829 |       24 |   319.5 MB |             1 |
| Medium | ring1 |        175 |   361,904 |       24 |   319.5 MB |             1 |
| Medium | ring2 |        187 |   401,647 |       24 |   319.5 MB |             1 |
| Medium | ring3 |        167 |   305,401 |       24 |   319.5 MB |             1 |
| High   | camp  |        370 |   583,482 |       24 |   343.5 MB |             1 |
| High   | ring1 |        184 |   510,944 |       24 |   343.5 MB |             1 |
| High   | ring2 |        187 |   592,640 |       24 |   343.5 MB |             1 |
| High   | ring3 |        173 |   383,651 |       24 |   343.5 MB |             1 |
| Ultra  | camp  |        386 |   794,703 |       24 |   439.5 MB |             1 |
| Ultra  | ring1 |        190 |   748,267 |       24 |   439.5 MB |             1 |
| Ultra  | ring2 |        191 |   885,616 |       24 |   439.5 MB |             1 |
| Ultra  | ring3 |        180 |   535,059 |       24 |   439.5 MB |             1 |

- **Changes from the #156 baseline:**
  - **GPU memory:** 16.8 MB lower at every view (the lantern's maps).
  - **Camp draw calls and triangles:** within a few of before, both up and down (Low +2, Ultra
    +4, Medium −6, High −7). The camp view has the bots in it, and where they stand depends on
    timing: the same `main` build measured 364 and then 367 at Medium.
  - **Ultra shader programs:** 22 → 24. Two shadow-depth programs are counted twice, with
    different light-count keys (see ADR 0025: three.js draws a scene's first shadow maps before
    it sets up that render's lights). Both builds compile the same 84 shaders.
- **First playable:** 4.0 MB gzipped (8.0 MB raw), down from 6.6 MB (13.5 MB raw) before #161.
  The largest are the Rapier wasm (1.18 MB, fetched once and shared with the sim worker), the
  player animations (0.56 MB), the lantern model (0.39 MB, was 1.07 MB) and the menu chunk
  (0.33 MB). See **Load time** below.
- **Sim tick (Node, 10 players):** mean 0.43 ms, p95 0.72 ms, max 1.2 ms; `character-motor` is
  0.36 ms of it. Worldgen for the seed: 0.7 s.
- **Sim tick at night (Node, 10 players, 37 creatures with a full wave, 10 wild chihuahuas):**
  mean 2.24 ms before #381, 1.94 ms after (median of 6 runs each; worst 2.30 and 2.06). Bodies at
  rest now skip the character controller (ADR 0089), and `character-motor` went from 1.44 ms to
  1.14 ms. The night plays out identically either way.
- **First spawn tick (Node):** in the night room (10 players, creatures, wave, wild chihuahuas)
  39–40 ms before #377, 7.3 ms after; in single player about 8 ms before, 3–4 ms after. Loading
  now builds the AI's grid around camp (40 chunks, 110–140 ms; ADR 0090), so that tick builds
  none.
- **Snapshot:** 5,070 B per client per tick, 99 KB/s, before #159. After #159
  (ADR 0027), with 40 wandering chihuahuas at 150 ms: 193.3 B mean (p95 255 B, max 761 B);
  with a `MOTION` resync every second (a client that always mispredicts) 3.95 KB/s (31.6 kbps),
  no debt; orbiting, 27.9 kbps. A join costs a 725 B keyframe, a 3.4 KB roster and an 86 B
  `MOTION`, once. The benchmark path's F3 net ↓ in single player went from 135.1 KB/s to
  1.3 KB/s.
- **Benchmark path at Medium with the stand-ins (CI, CPU side):** draw calls p50 160, max 823 at
  the camp, where the 40 chihuahua stand-ins and their shadows add about 460: over the Medium
  budget of 600 once chihuahuas exist unless characters get cheaper (#160). Triangles max 505k,
  25 programs.

## Load time

What happens between the menu and the first frame of single player (#161, ADR 0025):

- **Rapier is one `.wasm` file** (`assets/rapier_wasm3d_bg-<hash>.wasm`), not a base64 string
  inside a JS chunk. The page compiles it once with `WebAssembly.compileStreaming` and posts the
  compiled module to the sim worker, so it is downloaded and compiled once and is HTTP-cached by
  its hashed name. `pnpm build` runs `apps/client/scripts/check-bundle.mjs`, which fails if the
  file is missing or duplicated, if any JS file carries an inlined copy, or if Draco files or
  `.map` files reach `dist`.
- **The world is built off the main thread.** The sim worker generates the world from the seed
  itself. Two page workers run at the same time: `world.worker` generates the world and the
  terrain's mesh buffers, and `textures.worker` generates the procedural bark, stone, card-atlas
  and ground pixels. Each sends one `ArrayBuffer` back as a transfer (JSON plus aligned typed
  arrays, `world-worker/transfer.ts`), so nothing is structured-cloned. The pixels are freed from
  the JS heap once each texture is uploaded to the GPU.
- **Scenery is built in steps.** The terrain view wraps the ready-made buffers; the vegetation is
  built in steps (tree models, three impostor bakes at a time, ground cover) with a yield to the
  browser between them.
- **The menu chunk stays small.** The game, lobby and builder scenes are separate chunks, fetched
  while the menu is open once the player picks single player.

Measured with a production build served locally in headless Chromium (SwiftShader), 1280×720,
over 2–3 runs each, using the `fch:game:*` user-timing marks and the Long Tasks API. The page
starts preloading single player (`prepareSinglePlayer`) right after boot, so the bytes requested by
the time the menu is interactive include that preload; the menu chunk is what the menu itself needs:

| Measurement                                    | Before #161                | After #161                                     |
| ---------------------------------------------- | -------------------------- | ---------------------------------------------- |
| Menu chunk (`index-*.js`, gzipped)             | 447 KB                     | 332 KB                                         |
| Gzipped bytes requested by menu-interactive    | 5.9 MB                     | 3.4 MB                                         |
| Gzipped bytes to first playable (`perf:check`) | 6.6 MB                     | 4.0 MB                                         |
| Menu interactive                               | 0.79–0.97 s                | 0.65–1.22 s (noisy here; no consistent change) |
| Longest main-thread task, Play → `loaded`      | 1.42–1.48 s (terrain view) | 97 ms (most runs under 75 ms)                  |
| Longest main-thread task, first render         | 1.1–1.3 s                  | 1.5–1.7 s on SwiftShader (shader compile)      |
| Click → `fch:game:first-frame`                 | 2.76–2.87 s                | 2.63–2.99 s                                    |
| `dist` size                                    | 38 MB (with maps)          | 13 MB (maps go to `dist-sourcemaps/`)          |

On SwiftShader the first frame is still one long task, but the game's code is not most of it.
`frame()`, including the render call, returns about 12 ms into the task, and the rest is native
work in the browser after the callback returns (a CPU profile shows no JS hot spot).

Forcing the shader warm-up on does not change this:

- `compileAsync` takes about 45 ms.
- Each texture upload is its own task of about 5 ms.
- The warm frame takes 260–450 ms.
- The first frame is still 1.5–1.8 s.

Before #161 the same one-time cost was split over two frames: about 1.25 s with the shader
compiles inside the render call, then about 0.75 s. Now it lands in one frame, and the frames
after it take about 0.5 s each. The total is about the same.

A real GPU has neither the software rasterizer's cost nor its timing. The `?bench=1` results card
reports the longest task between Play and the first frame, so a run on a device measures this
criterion. That check is on #160.
