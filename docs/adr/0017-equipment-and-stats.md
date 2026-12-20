# ADR 0017: Equipment is sim state; stats are aggregated from data

- Status: accepted
- Date: 2026-12-20
- Issue: #35

## Context

Players wear and hold gear in eight slots (bible → Players: head, body, hands, feet, main hand,
off hand, trinket ×2), and gear progression is a core pillar. What is equipped, and what it does
to the wearer, is an outcome the server decides (Non-Negotiable #3), and new gear must need only
a content definition (#4). Combat (#39), light, movement and chihuahua passives all read the
wearer's stats, so the aggregation must be generic. ADR 0014 set the patterns this builds on.

## Decision

- **Eight physical slots** (`PLAYER_EQUIPMENT_SLOTS` in `@fch/protocol`): `HEAD`, `BODY`, `HANDS`,
  `FEET`, `MAIN_HAND`, `OFF_HAND`, `TRINKET_1`, `TRINKET_2`. Each maps to an item `equipSlot` kind
  (`PLAYER_SLOT_KINDS` in the sim); both trinket slots take `TRINKET`. These names are the `slot`
  values of the existing `EQUIP` / `UNEQUIP` intents, resolved with `Object.hasOwn` so `__proto__`,
  `toString` and other prototype keys are `INVALID_SLOT`.
- **Equipment is a component** (`Equipment.state`, an `EquipmentState` record of slot → stack or
  `null`) next to `Inventory`. Rules are pure functions in `packages/sim/src/equipment/`.
  - Equipping takes one unit out of an inventory stack (the last unit keeps its instance id; a
    unit split off a bigger stack gets a new one). Whatever the slot held goes back to the
    inventory, onto a matching stack with room or into an empty slot (keeping its id).
  - The change is all or nothing: it is tried on a copy of the inventory, and refused with
    `INVENTORY_FULL` if a displaced item does not fit. Taking the last unit frees its slot first,
    so a plain swap always works.
  - Checks, in order: the stack is in the player's own inventory (`NO_SUCH_ITEM`), its definition
    exists (`UNKNOWN_ITEM`), it has an `equipSlot` (`NOT_EQUIPPABLE`), it is player gear
    (`WRONG_USER`), the slot kind matches (`WRONG_SLOT`).
  - **Two-handed** gear is a content flag, `twoHanded` (main-hand items only, checked by the
    `item` collection rule). It sits in `MAIN_HAND` and clears `OFF_HAND`; equipping the off hand
    while a two-handed item is held takes that item off.
- **Stats are aggregated from data** (`aggregateStats` in `equipment/stats.ts`). Every item stat
  has a `StatRule` (sim config, agent's choice): a base value with nothing equipped and a source:
  `SUM` (armour, stamina, speed), `MAX` (light radius and duration: the brightest light wins) or
  `MAIN_HAND` (damage, attack speed, reach, throw range: the main-hand item's value replaces the
  unarmed base; an off-hand torch does not add its damage). Then every `ADD` modifier is added and
  every `MULTIPLY` modifier is applied.
- **Modifiers are a generic list** `{ stat, op, value }` (`StatModifier` in `@fch/content`). Items
  carry `modifiers`; other sources (chihuahua passives) plug in as `ModifierSource`s and call
  `refreshStats` when they change. Nothing branches on an item id.
- **Stats are recomputed on every change** and stored in `Equipment.stats`, where systems read
  them. `ITEM_STATS` gains `STAMINA_MAX` and `MOVE_SPEED` (appended), whose bases are the movement
  config's `staminaMax` and 1.
- **Private events, like the inventory.** Each change emits `EQUIPMENT_CHANGED` with the whole
  equipment and the stats, addressed to the owner (`audience`), plus `INVENTORY_CHANGED` with the
  new reasons `EQUIPPED` / `UNEQUIPPED`. On welcome (join, reconnect, reload) the adapters send
  `Sim.equipmentSync()` in the same `EVENTS` message as the inventory sync.
- **Others see only what is visible.** `PlayerState.equipment` in the snapshot holds the item id of
  each filled visible slot (not trinkets), and is left out when nothing visible is equipped. A
  fully geared player adds about 150 bytes per snapshot; stats and instance ids never enter it.

## Consequences

- Combat (#39) reads `DAMAGE`, `ATTACK_SPEED`, `REACH`, `ARMOR` from `Equipment.stats`; the light
  reads `LIGHT_RADIUS`.
- `MOVE_SPEED` and `STAMINA_MAX` are aggregated but movement does not use them yet: movement runs
  in client prediction too, so the predictor must receive the owner's stats (they are in the
  private event) before the server's movement can depend on them. That belongs with the issue
  that first ships speed or stamina gear in play.
- Drawing equipped items on the character (attachment points) is client work that needs item
  models meeting the visual quality bar; the snapshot field above is what it will read.
- Items equipped by a player who leaves for good are destroyed with their entity, like their
  inventory.
