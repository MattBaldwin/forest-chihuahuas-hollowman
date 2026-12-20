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
  over 5 ms), with mean, p95, max and per-system means.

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
   against its budget. **Copy results** puts a text summary and the full JSON on the clipboard;
   **Download JSON** saves it.

The first second is not recorded (first-use shader compiles and uploads). Dynamic resolution stays
on, as players get it; add `&dynres=0` for native resolution throughout. Other parameters:
`&quality=low|medium|high|ultra`, `&standins=0` (no chihuahua or Hollowman stand-ins),
`?bench=views` (the CI viewpoints instead of the path). The chihuahuas and the Hollowman are
render-only stand-ins until they exist in the sim: they project the draw and shadow cost of the
bible's "10 players + 40 chihuahuas" load, not their AI.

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
  10-byte Colyseus header) × 20 Hz, plus roster changes, against the downstream budget. The same
  run with chihuahuas orbiting smoothly (the benchmark path's stand-ins, easy for delta
  prediction) is reported alongside as `netOrbit`.
  `tools/perf/tests/net-budget.test.ts` also checks #159's acceptance numbers in `pnpm test`:
  every snapshot ≤ 1.5 KB with 10 players moving, and ≤ 32 kbps average with 10 + 40.

It also runs the 60 s benchmark path at Medium and archives its CPU-side numbers (frame and GPU
times are dropped; they are meaningless on SwiftShader). Results are in the `perf-results`
artifact (`results.json`, `report.md`, `bench-path.json`) and in the job's summary.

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

| Measurement                    | Today    | Budget | Issue | Cause                                                                                                                                  |
| ------------------------------ | -------- | ------ | ----- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Medium GPU memory (every view) | 335.5 MB | 256 MB | #160  | Two full-resolution 4× MSAA half-float targets with depth (≈ 199 MB): the post composer's output buffer is multisampled like its input |

## Baseline

Measured on `main` @ ea43aee (after the forest, #26) by `pnpm perf:check --write-baseline`, stored
in `tools/perf/baseline.json`. Fixed views at 1920×1080, DPR 1, no stand-ins:

| Preset | View  | Draw calls | Triangles | Programs | GPU memory | Shadow lights |
| ------ | ----- | ---------: | --------: | -------: | ---------: | ------------: |
| Low    | camp  |        172 |   209,870 |       16 |   101.6 MB |             0 |
| Low    | ring1 |         97 |   179,261 |       16 |   101.6 MB |             0 |
| Low    | ring2 |        105 |   185,444 |       16 |   101.6 MB |             0 |
| Low    | ring3 |         82 |   143,391 |       16 |   101.6 MB |             0 |
| Medium | camp  |        364 |   435,085 |       24 |   335.5 MB |             1 |
| Medium | ring1 |        175 |   361,904 |       24 |   335.5 MB |             1 |
| Medium | ring2 |        187 |   401,647 |       24 |   335.5 MB |             1 |
| Medium | ring3 |        167 |   305,401 |       24 |   335.5 MB |             1 |
| High   | camp  |        377 |   588,126 |       24 |   359.5 MB |             1 |
| High   | ring1 |        184 |   510,944 |       24 |   359.5 MB |             1 |
| High   | ring2 |        187 |   592,640 |       24 |   359.5 MB |             1 |
| High   | ring3 |        173 |   383,651 |       24 |   359.5 MB |             1 |
| Ultra  | camp  |        382 |   789,197 |       22 |   455.5 MB |             1 |
| Ultra  | ring1 |        190 |   748,267 |       22 |   455.5 MB |             1 |
| Ultra  | ring2 |        191 |   885,616 |       22 |   455.5 MB |             1 |
| Ultra  | ring3 |        180 |   535,059 |       22 |   455.5 MB |             1 |

- **First playable:** 6.6 MB gzipped (13.5 MB raw); the largest are the sim worker (1.71 MB) and
  the main sim chunk (1.66 MB), each with its own copy of the Rapier wasm (#161), and the lantern
  model (1.07 MB).
- **Sim tick (Node, 10 players):** mean 0.46 ms, p95 0.77 ms, max 2.0 ms; `character-motor` is
  0.38 ms of it. Worldgen for the seed: 0.7 s.
- **Snapshot:** 5,070 B per client per tick, 99 KB/s, recorded as #159's debt. After #159
  (ADR 0027), with 40 wandering chihuahuas at 150 ms: 193.3 B mean (p95 255 B, max 761 B),
  3.8 KB/s (30.9 kbps), no debt; orbiting, 27.3 kbps. A join costs a 725 B keyframe plus a 3.4 KB
  roster, once. The benchmark
  path's F3 net ↓ in single player went from 135.1 KB/s to 1.3 KB/s.
- **Benchmark path at Medium with the stand-ins (CI, CPU side):** draw calls p50 159, max 823 at
  the camp, where the 40 chihuahua stand-ins and their shadows add about 460: over the Medium
  budget of 600 once chihuahuas exist unless characters get cheaper (#160). Triangles max 505k,
  25 programs.
