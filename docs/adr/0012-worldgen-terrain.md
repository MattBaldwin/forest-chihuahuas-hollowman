# ADR 0012: Seeded terrain, zone rings and terrain features

- Status: accepted
- Issue: #25

## Context

The forest is five concentric zone rings around the camp (bible → Zone rings), generated from
one seed shared by everyone in a room (bible → World). Every ring needs varied terrain to cross
(streams and rivers, gullies and ravines, ridges, outcrops, bogs, deadfall), and generation must
put "a mix of feature types along any route out of camp" (bible → Exploration variety,
Non-Negotiable #16). The server, the single-player worker and every browser must agree on the
ground: the physics collider, the client's predicted player and the rendered terrain all come
from it.

## Decision

1. **Zones are content.** `zone` definitions in `@fch/content` carry the ring index, radius band,
   difficulty, loot tier, chihuahua rarity weights, enemy table refs (a new `enemy-table` type,
   empty until enemies exist), ambience asset refs, a render palette, and the terrain recipe:
   relief, roughness, feature density, feature mix weights, water widths and depths, gully
   depths, ridge and outcrop heights. A collection rule keeps rings 1..N contiguous from the
   camp, difficulty rising, loot never dropping, and every feature type weighted in every ring.
2. **Worldgen is a pure function** `generateWorld({ seed, zones })` in `@fch/worldgen` that
   returns plain, structured-cloneable `WorldData`: a 4 m heightmap (±1.26 km), the features as
   centre-line polylines with per-vertex width, depth or height and water level, and the
   deadfall logs. It imports only types from `@fch/content`, so the sim does not pull in zod.
3. **The world is never sent over the network.** The server sends the seed in `WELCOME`; the
   client generates the same world. This needs bit-identical results on every engine, so
   worldgen uses only IEEE-exact operations (`+ - * /`, `sqrt`, `floor`, `imul`) and its own
   polynomial sine and cosine, never `Math.sin`, `cos`, `exp`, `pow`, `atan2` or `hypot`. A test
   compares a fingerprint of every heightmap sample, feature and log in Node, a Chromium page and
   a Chromium Web Worker; a golden fingerprint catches accidental changes (bump
   `WORLDGEN_VERSION` when generation changes on purpose).
4. **Two belts per ring make the chokepoints.** Each ring gets a closed, meandering watercourse
   loop around the camp (flowing downhill from its highest point both ways to a sink bog, with
   shallow fords between deep stretches) and a closed loop of rough ground split into segments
   of the zone's other feature types (ridges with low saddles, gullies and ravines, outcrops,
   bogs, deadfall). Any route outwards must cross both, so it crosses water and at least one other
   type. Scattered features (downhill brooks, gullies, ridges, outcrops, bogs, deadfall) fill each
   ring by the zone's density and mix, with one of every type per ring and same-type spacing of
   70 m (anti-repetition). The base terrain is flattened along each watercourse's valley so water
   can flow without cutting gorges.
5. **The guarantee is tested on the real data.** `routeVariety()` rasterizes feature coverage
   at 4 m and floods out from the camp through cells covered by no feature, then by each single
   type; reaching a ring that way would be a route crossing fewer than two types. Tested over 50
   seeds. For ring 1, which contains the camp, "reaching the ring" means reaching 60% of its outer
   radius; for rings 2–5 it means crossing into the ring.
6. **The sim owns the queries.** `createSim({ world })` builds the Rapier heightfield and a
   capsule per log from the world, and exposes `sim.zoneAt(position)` and `sim.terrain`
   (`TerrainQueries`: `heightAt`, `slopeAt`, `zoneAt`, `ringAt`, `waterAt`, `waterDepthAt`,
   `flowAt`, `gullyAt`, `featuresAt`). The same class serves worldgen placement, traversal (#106)
   and ambush placement (#107). Water deeper than `DEEP_WATER_DEPTH` (0.9 m) cannot be waded; zone
   content keeps shallow water below it and deep water above it.
7. **The client draws the same data.** `createTerrainView()` builds 63×63-cell chunk meshes (so
   the draw distance culls them) with vertex colours blended between the zones' palettes across
   ring boundaries, rock on steep ground and dark wet earth by water, plus water surfaces and
   instanced logs.

## Consequences

- Generation takes about 0.2 s in Node (measured; similar in Chromium); a room does it once in `onCreate`, the
  client once per game (single player shares one generation between the worker and the scene).
  The heightmap is about 1.6 MB per world.
- Changing a zone's terrain numbers changes every world; saves (#88) should record
  `WORLDGEN_VERSION` with the seed.
- Hand-authored landmarks, vegetation and points of interest (#26), crossings such as stepping
  stones and log bridges (#106), and streaming by distance (#31) build on `WorldData` and
  `TerrainQueries` without changing this contract.
