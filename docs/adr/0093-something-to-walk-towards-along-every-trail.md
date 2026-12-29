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
- **Kinds (agent's choice).**
  - `poi.trail-sign`: a marker post, sometimes with a note or a carved warning.
  - `poi.dropped-camp`: a cold fire pit, a chair and a lantern, sometimes a pack or tin to search.
  - `poi.wrong-thing`: toys set out in a row, or a face in a trunk; these carry scare hooks.
  - All three appear in rings 1–3.
- `WORLDGEN_VERSION` is 6.

## Consequences

- Over 20 seeds, rings 1–2, the nearest destination from a point on a trail is 6 m (median) and
  21 m (worst). A test holds it to 25 m and 45 m.
- Walking outwards, the next destination ahead is 15 m (median) and 47 m (worst, one point, on the
  far side of a wide ford).
- `test-scene` gains about 75 finds in rings 1–3. Each is one to three existing parts.
- Dropped camps can hold a pack (a container), so there is a little more loot near the trails.
- Wrong things add scare hooks near the trails. The Scare Director's pacing is unchanged, so this
  gives it more places, not more scares.
- Generation does a little more work per trail. Trees and cover give way to lanes, so a world's
  trees move: anything that picked a tree by index must pick it by what it needs.
