# ADR 0067: Loot is rolled from content tables against a loot context; containers come from the world

- Status: accepted
- Date: 2026-12-25
- Issue: #37
- Related: ADR 0014 (items and inventory), ADR 0040 (interaction channel), ADR 0063 (camp stash)

## Context

Loot must rise with distance from camp (bible → Zone rings: Normal in ring 1 to Legendary in
ring 5). Fighting outside the firelight at night must give rarer loot, and Mark will modify
rolls later. Containers belong at points of interest. Enemies (#46) and crafting (#307) need to
roll the same tables. Rolls must be seeded and reproducible, and no system may know a table, a
container or an item by id.

## Decision

- **Two content types.**
  - `loot-table`: `rolls`, `guaranteed` drops, and weighted `entries`. Each entry is exactly one
    of an `item` (with a `count`), a nested `table`, or `nothing`, with an optional `minRing`.
    Nested tables may not loop; a collection rule checks this.
  - `container`: a `form` (`CRATE`, `BACKPACK`, `COOLER`), a `table`, and the `poi-part`s it
    occupies. Worldgen already places those parts and rolls their `lootRolls`, so neither
    worldgen nor `poi-part` changes.
- **Rarity is a rule in the sim, from the zone's existing `lootTier`.** An item entry's weight is
  multiplied by a factor that depends on its item's rarity.
  - The factor is `aboveTier^(steps above the ring's tier)` or `belowTier^(steps below)`.
  - At night outside light, it is further multiplied by `nightDark` for every rarity above
    `NORMAL`.
  - With Mark, it is further multiplied by `1 + perMark × mark`. `perMark` is 0 until #51.
  - The numbers are `DEFAULT_LOOT` (sim config). Zones gained no field, so the world-content hash
    is unchanged. Nested tables and `nothing` entries are not scaled.
- **Every roll takes a `LootContext`** (`ring`, `zone`, `phase`, `inLight`, `mark`). Later
  modifiers change the context, not the tables. `sim.lootContextAt(position)` builds it from
  the world: the ring at the spot, the phase, and the light level against `litThreshold`.
  Daylight counts as light.
- **Containers are derived, not spawned.** `containerSites(world.pois, content)` lists every
  part a container claims, in a stable order. Its index is the container's id on the wire, as
  for resource nodes. The sim's server and every client derive the same list.
  - Searching is a `CONTAINER` interaction channel. The table is rolled once per part's loot
    roll, with a stream forked from `container:<poi>:<part>`. A container therefore holds the
    same loot in the same world, whoever opens it and whenever.
  - The finds spill out around the container as world items. `CONTAINERS_CHANGED` is public, with
    a `full` sync on join. `CONTAINER_SEARCHED` is private to the searcher.
  - `containerSites` lives in `@fch/sim/loot-sites`, so the client's renderer imports it without
    loading the simulation.
- **Loot left on the ground rots away.** World items gained an optional `despawnTick`. Loot from
  containers and bodies rots after `despawnSeconds` (300). Player drops and gathering overflow
  never rot.
- **Enemy drops are a hook, not an enemy feature.** `spawnCombatant({ lootTable })` stores the
  table on the fighter. On `ENTITY_DEFEATED` its table is rolled where it fell, the items spill,
  and a public `LOOT_DROPPED` event is emitted.
  - The event handler only queues. The roll happens in the loot provider's `update`, in the same
    tick, because event handlers must not change sim state.
  - `sim.rollLoot` and `sim.dropLoot` serve other features.

## Consequences

- New loot is content only: a table, a container on a part, or a `lootTable` on an enemy.
- Higher-rarity gear joins `loot-table.gear` (or new tables) as it is made (#307, #74). The ring
  bias then applies to it with no code change.
- Clients draw containers from world data and learn only which are searched, so the snapshot does
  not grow with the world's container count.
- The client draws containers procedurally with the scenery's own materials. Moulded and woven
  surfaces sample one measured, neutral patch of the stone maps, so they add no shader program.
