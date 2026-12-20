# ADR 0018: Scenery — vegetation, points of interest, landmarks and trails

- Status: accepted
- Issue: #26

## Context

The rings from ADR 0015 need a forest: a mixed North American late-autumn forest (bible → Zone
rings, "Forest composition"), points of interest and landmark set-pieces that vary run to run
(bible → Exploration variety, Non-Negotiable #16), a collision-free camp clearing and trails out
to every ring. Trees collide, so the sim, the client's prediction and the renderer must agree on
every trunk, and the world is still never sent over the network.

## Decision

1. **Everything placed is content.** New types in `@fch/content`, one file per definition:
   `tree-species` (kind `CONIFER` / `HARDWOOD` / `SNAG`, crown form, height, colours,
   `leafRetention`, `perches`), `ground-cover` (rocks and undergrowth, optional `blocker`),
   `poi` (zones, weight, `minPerRing`, spacing, `parts` slots, `uniqueVariants`), `poi-part`
   (modular parts by group and slot; hollowed campsites are assembled from them) and `landmark`
   (one-off set-pieces in a radial band of their ring). Each `zone` gains an additive
   `vegetation` block (tree, rock and foliage densities, species and cover weights, leaf litter)
   and `poiDensity`. Collection rules enforce the forest composition: at least three conifers,
   three hardwoods and one snag species; late autumn (hardwoods hold at most 35% of their leaves,
   conifers have foliage, hardwoods and snags none); perches inside the crown.
2. **Placement is part of `generateWorld`** (still pure, seeded, IEEE-exact; `WORLDGEN_VERSION`
   2). Order: trails (4, from the camp clearing out to the last ring, through each ring's stream
   at a shallow section and around deep water) → landmarks → POIs → trees → ground cover. Later
   steps avoid earlier ones (clearing, trails, site footprints, deep water). Deadfall logs that
   would block a trail are dropped.
3. **Vegetation** uses variable-spacing Poisson-disc sampling (Bridson) at each zone's density,
   with per-species stand noise so species clump into stands, and wetland weighting near water.
   Output is structure-of-arrays (`TreeSet`, `CoverSet`) so 20k trees stay cheap to clone and
   draw.
4. **Variety rules are code with thresholds in config** (`POI_VARIETY`): each ring is split
   into bearing sectors; one POI per sector, kinds owed by `minPerRing` first, then weighted
   picks damped by how often a kind was used and by its neighbours, never the kind nearest on
   the same bearing in the previous ring, and no kind above `maxShareInRing`. Hollowed
   campsites never repeat a variant within a world. A test over 50 seeds checks the share and
   route-repeat thresholds.
5. **Colliders and queries.** `worldColliders` adds a trunk cylinder per tree (the lower half of
   the tree) and each blocker (boulders, site parts, landmarks), so the sim's Rapier world, the
   client's prediction and the worker all collide with the same trunks. Rapier's `step()` costs
   time per collider, even for static ones (about 3 ms a tick for ~23k trunks), so the sim's
   physics world groups static primitives into one compound collider per 128 m square
   (`STATIC_CHUNK`). Each part keeps its exact shape and absolute position, so collisions are
   unchanged, and a tick with the whole forest costs about 0.2 ms. Perches are data:
   `perchesNear(world, x, z, r, tag?)` returns world-space perch points for creatures to use.
   `onTrail`, `trailDistance`, `siteAt` and `poisNear` answer other placement questions.
6. **Rendering** (client only): procedural placeholder models built from content (conifers are
   whorls of alpha-tested needle-spray cards on a textured trunk; hardwoods are bare branching
   tubes ending in alpha-tested twig-spray cards, with a few dead-leaf cards; snags are broken
   trunks), PBR materials with procedural bark, stone, forest-floor (leaf litter: albedo, normal,
   roughness) and card-atlas textures generated once at start-up (no download), instanced per species in
   three detail levels (near with shadows, mid, baked billboard impostors to the draw distance),
   refilled from a 32 m grid as the camera moves. Undergrowth draws to 70 m, rocks to the draw
   distance.

## Consequences

- A world now generates in about 0.6 s on a desktop CPU; the server and single-player worker do
  it once per room. Cross-engine tests compare scenery fingerprints in Node, a page and a worker.
- Changing placement, content that feeds it or `WORLDGEN_VERSION` changes every seed's forest;
  the golden fingerprint test catches accidental changes.
- Real art can replace the placeholders without touching placement: `poi-part.model`,
  `landmark.setPiece` and species models are asset refs or renderer-only code.
