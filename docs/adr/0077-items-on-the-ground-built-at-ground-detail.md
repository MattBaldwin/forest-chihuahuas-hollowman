# 0077: Items on the ground are built at ground detail, one a frame

- Status: accepted
- Issue: #341 (the page froze after searching a backpack)
- Building at runtime (decision 4) is replaced by baking at build time: ADR 0079 (#352)

## Context

Items on the ground are drawn as their own models (#37). Those are the icon studio's models
(ADR 0047): built at runtime, in code, at icon resolution. They are 7k to 148k triangles each,
and each is built in one block on the main thread the first time a drop of it is seen. This is
how they were measured on `main`.

**Triangles.** Three finds took the camp scene from 440k to 1.10M triangles. The Medium budget
is 800k. Every frame then draws them in the main view and in two shadow maps.

**Main thread.** The longest uninterrupted build was:

| Model          | Desktop | 4× CPU throttle |
| -------------- | ------- | --------------- |
| splitting maul | 2.0 s   | 10 s            |
| camp jacket    | 1.1 s   | 8.7 s           |
| most others    |         | 0.3 to 0.9 s    |

A phone stalls for seconds at the moment it finds loot. In the software-rendered e2e run, the
extra triangles made frames take 3 to 6 s. That is the "freeze" that failed
`loot-containers.spec.ts`. No shader program was involved: there were 62 before the search and
62 after.

## Decision

1. **`ItemModelKit.detail`.** The icon studio builds at 1. Items on the ground build at
   `GROUND_DETAIL` (0.3, in `world-item-models.ts`).
   - **Procedural models** scale their segment counts with `kit.segments(n, min)` and their
     tessellation edges with `kit.edge(length)`. `min` keeps the shape: the maul's knob, the
     boot's collar ring and the acorn cap's scales.
   - **Detail too fine to see on the ground** is skipped below detail 1. The maul's 0.3 mm
     hammer marks are an example.
   - **At detail 1, every count is what it was.** All 16 icons render pixel-identical to
     `main`. The atlas was re-rendered only to update its input hashes.
2. **Scans** are cut to about `detail²` of their triangles with meshoptimizer, which LOW
   characters already load lazily (#151). This runs after the model has reshaped them
   (`reduceScans`): a relax over an already-reduced mesh pulls spikes out of it. Each mesh's
   open border is locked.
3. **Parts that share a material are merged** into one mesh. A cloth's 18 threads become one
   draw call instead of 18.
4. **Builds are queued:** one model at a time, a frame apart, with its ground copy made the
   frame after. Several new finds cost several short stalls, not one long one.

**Results**, with the 16 models at ground detail:

|                                   | Before         | After          |
| --------------------------------- | -------------- | -------------- |
| Triangles per model               | 7k to 148k     | 0.6k to 15.6k  |
| Scene after the e2e search        | 1.10M          | 442k           |
| Longest desktop slice: maul       | 2.0 s          | 0.3 s          |
| Longest desktop slice: jacket     | 1.1 s          | 0.26 s         |
| Longest desktop slice: all others |                | under 0.11 s   |
| At 4× throttle: maul and jacket   | 10 s and 8.7 s | about 1 s each |
| At 4× throttle: all others        |                | under 0.4 s    |

Seen from a phone, the finds look the same as before. The captures are in
`docs/screenshots/loot-finds-341/`.

## Also in #341

- **A find within reach.** A searched container leaves its first find within the searcher's
  pickup reach (`LootDeps.pickupReach`, at 85% of it). Before, a player who searched from the
  edge of reach could have every find land beyond it.
- **`?loot=<seed>`** (test-kit builds only) pins single player's loot seed. The e2e test uses
  it, so it spills the same finds every run.

## Consequences

- **A new procedural model** should scale its counts with `kit.segments` or `kit.edge`.
  Otherwise it costs icon-resolution triangles on the ground.
- **The maul and the jacket** are still the dearest: about 1 s at 4× throttle. If phones show
  that hitch, the next step is to bake ground models at build time, as the icons are.
