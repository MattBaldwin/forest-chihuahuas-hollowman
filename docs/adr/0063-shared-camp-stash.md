# ADR 0063: The shared camp stash is a sim entity with an inventory, moved by atomic intents

- Status: accepted
- Date: 2026-12-24
- Issue: #38
- Related: ADR 0014 (items and inventory), ADR 0035 (inventory UI and single-player pause),
  ADR 0040 (interaction channel)

## Context

Players in one room share one camp, fire and stash (bible success criteria). The stash must be
the same in single player. Deposits and withdrawals must be atomic and conflict-free on the
server, even when two players reach for the same stack at once. Snot Meat will later steal fuel,
marshmallows and stored loot from it (the tier 3 cache), so sim systems must be able to read and
take from it. Before this issue the sim had no camp entity at all: the campfire existed only on
the client.

## Decision

- **One stash entity in the sim, with an `Inventory` like a player's pack.** `createCampStash`
  (`packages/sim/src/stash/`) adds the entity when the sim is created. It has a `Transform` (on
  the ground of the camp clearing, from `DEFAULT_STASH`) and an `Inventory` of 30 slots. Slots
  are the capacity unit, as for packs (ADR 0014). The pure inventory rules apply to it unchanged.
  It has no `Kind`, so it is not in snapshots: nothing about it changes per tick, and the
  snapshot shape stays as it is.
- **Moving items is one pure rule, checked before anything changes.** `transferStack`
  (`packages/sim/src/inventory/transfer.ts`) moves `count` units of one stack from one inventory
  to another. It goes into a named slot when that slot is empty, or holds the same item with
  room for all of them. Otherwise it tops up and fills like a pickup. It refuses (`STASH_FULL`,
  `INVENTORY_FULL`) without touching either side when the target cannot take every unit. A whole
  stack moved into an empty slot keeps its instance id.
- **Intents, applied one at a time by the authority.** `STASH_DEPOSIT`, `STASH_WITHDRAW` and
  `STASH_MOVE` address stacks by instance id. Each is checked against the stash's reach (the
  interaction reach plus its slack, from the stash's edge) and applied whole. Intents run in
  arrival order on the single authority. If two players take the same stack, the second finds
  it gone (`NO_SUCH_ITEM`), so units never appear twice or vanish.
- **Opening is an interaction.** A `STASH` interaction provider (ADR 0040) gives it the same
  reach, facing and interruptions as everything else. Its quarter-second channel ends with a
  private `STASH_OPENED`, which opens the inventory screen with the stash beside the pack. The
  server never tracks who has it open, and the intents check reach themselves.
- **Events: public stash, private pack.** Every change emits a public `STASH_CHANGED` with the
  whole stash, its position and radius, and who changed it (`by`). The acting player's pack
  change is a private `INVENTORY_CHANGED` with reason `DEPOSITED` or `WITHDRAWN`, in the same
  tick. Thirty slots are small, so sending the whole stash keeps clients simple. Both transports
  send `sim.stashSync()` in their join, reconnect and reload batch.
- **Sim systems use `sim.stash`.** It offers `count(itemId)` and an all-or-nothing
  `take(itemId, count)` (announced as `REMOVED`, with no `by`) for the thief to come, and
  `get()` for tools.
- **The client only shows it.** A `stash` slice in the game store follows `STASH_CHANGED`. The
  interaction picker offers "Open Camp stash" from that position. The inventory screen shows the
  stash grid in place of the paper doll. Drags, Store/Take quick actions (`T`, `⇧T` for one),
  the touch sheet and the keyboard path all become the stash intents. Walking out of reach
  closes the stash view. The crate in the world is the CC0 Poly Haven "Wooden Crate 01", built
  by `pnpm assets:prop-sources`.

## Consequences

- Shared contracts change only additively. The new intents, events and refusals, the `STASH`
  target kind, the `DEPOSITED` and `WITHDRAWN` change reasons, and `Sim.stash` and
  `Sim.stashSync` are additions; nothing existing is renamed or changes meaning.
- The stash entity is created before any player. Entity ids are not stable identities in tests
  or on the wire (players are found by player id), so this is safe.
- Nothing persists between sessions in either mode yet. "Single player has the same stash"
  means the same rules and screen in one session. Saving it belongs with whatever saves the
  rest of the camp.
- Camp tiers do not exist yet. When they do, the stash's capacity (and the tier 3 cache) can
  come from the tier's data instead of `DEFAULT_STASH`.
