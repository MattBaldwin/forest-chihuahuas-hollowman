# ADR 0071: Loot is rolled from content tables against a loot context; containers come from the world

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
  - `loot-table`: `rolls`, `guaranteed` drops, and weighted `entries`. An entry is a union told
    apart by `kind`: `ITEM` (with an `item` and a `count`), `TABLE` (a nested table) or
    `NOTHING`, each with a `weight` and an optional `minRing`. A new kind (a recipe note for
    crafting, #307) is one more member; the roller switches on `kind` exhaustively, so the type
    checker points at the one place that must learn it. Nested tables may not loop; a collection
    rule checks this.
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
- **Each game has its own loot seed.** Loot never forks from the world seed: the sim takes a
  `lootSeed` (`SimOptions.lootSeed`, kept as `sim.lootSeed` for saves) and forks every loot
  stream from it. The server and the single-player host make a fresh one per game, so a new game
  in the same fixed world holds different loot, and the same game holds the same loot. Without
  one (tests, tools) it is the world seed. The loot seed is never sent: clients know the world
  seed and every container's id, so loot forked from those could be read off a modified client.
- **Containers are derived, not spawned.** `containerSites(world.pois, content)` lists every
  part a container claims, in a stable order. Its index is the container's id on the wire, as
  for resource nodes. The sim's server and every client derive the same list.
  - Searching is a `CONTAINER` interaction channel. The table is rolled once per part's loot
    roll, with a stream forked from `container:<poi>:<part>` of the loot seed. A container
    therefore holds the same loot in a game, whoever opens it and whenever.
  - **Contents stay on the authority until the search ends.** The table is rolled at the moment
    the search completes; before that, clients know only which containers exist (from the world)
    and which are searched.
  - **One searcher at a time.** While a player is channelling a container, another who tries is
    refused with `IN_USE` (a new, appended refusal). The search stops like any channel: when the
    player is hurt, moves or leaves reach; the container is then free again.
  - The finds spill out around the container as world items. `CONTAINERS_CHANGED` is public, with
    a `full` sync on join. `CONTAINER_SEARCHED` is private to the searcher.
  - `containerSites` lives in `@fch/sim/loot-sites`, so the client's renderer imports it without
    loading the simulation.
- **Only common loot rots.** World items gained an optional `despawnTick`; rotting is per drop
  and opt-in. Loot from containers and bodies rots after `despawnSeconds` (300) unless it is of
  `keepFrom` rarity (`RARE`) or rarer, or came from a table's `guaranteed` line. Player drops,
  gathering overflow and the death pack (#42) never get a timer. Rolls report which units were
  guaranteed (`LootDrop.guaranteed`) so the spill can tell.
  - Players see it coming: the snapshot carries the rot tick (`WorldItemState.rotsAtTick`,
    on the wire as one more `ITEM` field, `ITEM_ROTS_AT`, appended after the existing ones; 0
    means never), and the client blinks the drop over its last 20 s, slowly at first and quickly
    at the end. It is a blink, not a fade: a fading material would be transparent, which is
    another shader program.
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
- Items on the ground are drawn as their own models (#194), loaded from the `items` bundle the
  first time each item lies in view; the sack stands in until then. Every part is re-made as the
  same kind of `MeshStandardMaterial` as the sack's (colour and normal maps, vertex colours,
  scalar roughness), so all items share one program. Small items are enlarged to at least
  26 cm across (at most 4×) so they read on the forest floor from a phone.
  A flat thing modelled upright for its icon (a cloth scrap) is laid down; double-sided parts get
  their back faces as geometry (double-sided would be another program). Each part glows faintly
  with its own mean colour (12%), so a find still reads at night outside the flashlight's beam.
- A container's finds land beside it, alternating between its two sides as its searcher sees them:
  100° ± 15° off the line from the container to the searcher, 0.55–0.7 m out
  (`LootConfig.containerSpill`). Off that line they land neither between the two (under a
  third-person camera, behind the player's legs) nor behind it; a little beyond its centre, so
  on a phone they show above its base, clear of the touch buttons (at 70° the right-hand ones
  landed under Use). The sim can't know the camera; this avoids most of it, upright and sideways. A body's drops still
  fall all the way round.
- **Containers are off until their art passes review.** Session presets gained
  `containers` (default `false`; every multiplayer preset must agree, since the lobby picks one
  after the world exists). Off, the sim places no container and none can be searched; the full
  `CONTAINERS_CHANGED` sync says how many a game has (`count`, 0 when off), and the client draws
  and offers only those. Test-kit, dev and test builds turn them on (`SimOptions.containersOn`:
  `TEST_KIT` in the single-player host, `LOOT_CONTAINERS=on` on a server); ids are the same
  either way. The loot provider stays registered when off, with no sites: its update also rots
  drops and drops fighters' loot.
