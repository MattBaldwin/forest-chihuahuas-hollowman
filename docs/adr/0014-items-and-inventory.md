# ADR 0014: Items are content; inventories are sim state changed only by intents

- Status: accepted
- Date: 2026-12-20
- Issue: #33

## Context

Everything players find, craft and equip is an item (bible → Gear progression). Inventory is one
of the things the server must decide (Non-Negotiable #3), and adding an item must need only a
content definition (Non-Negotiable #4). Equipment (#35), combat (#39), crafting and the chihuahua
roster (#62) all build on this, so the shapes must extend without renames.

## Decision

- **`item` content type** (`packages/content/src/types/item.ts`): name, description, rarity
  (shared `Rarity` primitive), category, optional gear `tier`, `stackSize`, `weight` (kg per
  unit), `usableBy` (`PLAYER` | `CHIHUAHUA` | `BOTH`), optional `equipSlot`, `stats`, optional
  `use`, and `asset`.
  - Enum values are `SCREAMING_SNAKE_CASE` (bible naming), so the issue's `chihuahua-gear` is
    `CHIHUAHUA_GEAR`.
  - `equipSlot` is a slot _kind_. Players have `HEAD`, `BODY`, `HANDS`, `FEET`, `MAIN_HAND`,
    `OFF_HAND` and `TRINKET` (two physical trinket slots); chihuahuas have `COLLAR`, `HARNESS` and
    `CHARM`. How many physical slots a wearer has is the equipment issue's call.
  - `stats` is a partial record over `ITEM_STATS`. Systems read the stats they know.
  - `use` is a list of data effects (today `RESTORE` a resource pool), so a new consumable is
    data only.
  - A collection rule (`checkItems`) keeps category, slot and wearer consistent: equippable
    categories need a slot from `CATEGORY_EQUIP_SLOTS`, the slot must belong to the wearer named
    by `usableBy` (so an equippable item is never `BOTH`), and consumables need a `use`.
- **Inventory is a component holding `InventoryState`** (the protocol shape: `capacity` plus
  `slots`, each `null` or `{ instanceId, itemId, count }`). Rules are pure functions in
  `packages/sim/src/inventory/inventory.ts`; nothing else mutates an inventory. Stack instance
  ids come from a per-sim counter, so they are deterministic.
- **Intents go through the sim.** `Sim.handleIntent(playerId, intent)` dispatches to per-feature
  `IntentHandlers` and returns the outcome, or `null` when no feature handles that intent. The
  Colyseus room and the single-player host try the lobby first, then the sim, and answer every
  intent. Payloads are untrusted, so handlers check every field.
- **Changes are events.** Every change emits `INVENTORY_CHANGED` with the whole new inventory
  (at most a few hundred bytes, only on change, and it self-heals a client that missed one).
  `ITEM_USED` and `ITEM_DROPPED` are there for effects and audio. Inventories are **not** in
  snapshots: they would be resent at 20 Hz for every player, against the 40 kbps budget.
- **Drops become world items.** `DROP_ITEM` spawns an `ITEM` entity (snapshot field `item`) at the
  player's position, so dropped items are not destroyed. Picking them up belongs to a later issue.
- **Used items restore pools through `ResourcePools`.** Only `STAMINA` exists today; health and
  light charge get their pool when combat and the flashlight arrive. Using an item that would
  restore nothing is refused with `NO_EFFECT`, and the item is kept.
- **The sim depends on `@fch/content`.** `SimOptions.content` defaults to the game's content,
  loaded and validated once per process.

## Consequences

- New intents (equip, craft, feed a chihuahua) are new entries in a feature's own
  `IntentHandlers` object, plus one spread in `createSim`.
- A client that joins or reconnects mid-game needs its inventory sent once. The room can use
  `Sim.getInventory` for that when the reconnect flow needs it.
- Capacity is a slot count (`DEFAULT_INVENTORY.playerSlots`, 20). Weight is carried in content
  and `totalWeight()` sums it, but no limit is enforced yet. Encumbrance can add one later.
