# ADR 0093: Something to walk towards along every trail

- Status: accepted
- Issue: #442

## Context

Points of interest are placed one to a sector of each ring (ADR 0018), so they sit wherever the
sector puts them, often far from the trails. Measured on `test-scene`, the nearest site to a
point on a generated trail was 65 m away in ring 1 (worst 136 m) and 69 m in ring 2 (worst
178 m). The visual quality bar asks for something in the distance worth walking towards in every
view. Exploring is one of the three things the owner wants to test.

## Decision

- **Trailside finds are points of interest with `placement: 'TRAILSIDE'`.** The `poi` content
  type gains `placement` (`SECTOR` by default, as before). A trailside kind is assembled from parts
  like any site (a group, slots and counts), so new kinds are content only. The sector placer
  skips them.
- **Placement.** After landmarks and sectors are placed, worldgen walks each trail out from camp
  (`placeTrailside`). A find goes where all of these hold:
  - the trail has gone 20–27 m (drawn each time) since the last thing worth walking to;
  - "the last thing worth walking to" means the point where the trail passes closest to a site
    whose edge is within 14 m of it;
  - a trailside kind of that ring fits there.
- **Ford rule.** A find is put early when the trail is about to enter water, so a ford is not a
  long gap.
- **Fitting a find.**
  - It stands 0.8–3 m off the trail's clear width, on either side, facing the path.
  - It is clear of the camp, logs, water, steep ground and other sites (3 m gap).
  - Its kind's `minSpacing` holds.
- **Finds go in `world.pois` with `trailside: true`.** Rendering, colliders, containers, the
  stamp and every other reader of `pois` take them unchanged, and ids stay list positions. The
  ring variety rules (`poiVariety`, `poiRoutes`) skip them: finds are not a ring's sites.
- **Sight lanes.** A segment runs from the trail's nearest point to every site whose edge is
  within 90 m of a trail, finds included. No trunk, rock that blocks or cover over 1 m across
  stands within 2 m of a lane. The way to a find and the view of a site from the path are both
  clear.
- **Trodden ground.** The small undergrowth (the carpet) thins over a find's whole footprint and
  0.6 m round it, as it already does inside bigger sites. Without it, a find stood in more ferns
  than the forest round it (1.3 times as many a square metre) and its low parts (a cold fire pit,
  a teddy bear) were lost from the path.
- **Kinds (agent's choice).**
  - `poi.trail-sign`: a marker post, sometimes with a note or a carved warning.
  - `poi.dropped-camp`: a cold fire pit, a chair and a lantern, sometimes a pack or tin to search.
  - `poi.wrong-thing`: toys set out in a row, or a face in a trunk; these carry scare hooks.
  - All three appear in rings 1–3.
- **Off until a world asks for them (supervisor's review of #449).** `generateWorld` places the
  finds only with `trailsideFinds: true`. Nothing in the game passes it yet. The finds wait for
  models that read from the path (#450) and for the new look's larger map (#345), which switches
  them on; then a blind review. Everything else above applies either way: the trail walk and its
  tests, the sight lanes to every site near a trail, the spacing and the trodden ground. So `main`
  gets no invisible colliders and no art that is not yet good enough.
- `WORLDGEN_VERSION` is 6.

## Consequences

With the finds on (`trailsideFinds: true`; all the figures below except the last two points):

- Over 20 seeds, rings 1–2, the nearest destination from a point on a trail is 6 m (median) and
  20 m (worst). A test holds it to 25 m and 45 m.
- Walking outwards, the next destination ahead is 15 m (median) and 47 m (worst, one point, on the
  far side of a wide ford).
- `test-scene` gains 77 finds (21, 28 and 28 in rings 1–3; 50 signs, 15 dropped camps, 12 wrong
  things), 128 parts in all, each an existing part.
- Dropped camps can hold a pack (a container), so there is a little more loot near the trails:
  `test-scene` goes from 35 containers to 39.
- Wrong things add scare hooks near the trails. The Scare Director's pacing is unchanged, so this
  gives it more places, not more scares.
- Generation takes 3–6% longer (about 1.08 s to 1.10–1.16 s a world, median of five, on three
  seeds), mostly from trees and cover checking more sites.
- Trees and cover give way to lanes, so a world's trees move: anything that picked a tree by index
  must pick it by what it needs.
- With the finds off, as in the game today, a world has the same trails, landmarks and sector sites
  as with them on, and no finds. The nearest destination from a trail stays what it was before
  #442. Only the sight lanes change the world: trees and cover give way to them.
