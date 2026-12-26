# 0080: Thieves raid caches

Status: accepted (#50)

## Context

Snot Meat (#50) steals from camp: fuel, marshmallows and stored loot. He takes one item a visit,
then runs for the dark. A player who touches him makes him drop it and flee. He moves only while
no player looks at him (Lore #15), using the shared observation system (#45, ADR 0072). He speaks
in short lines, and a theft plays a stab of sound.

The rules belong in `packages/sim`, and the AI must stay generic. The camp's campfire is not a sim
entity yet and has no fuel, so "camp fuel" means the fuel items in the stash (#38): wood and
sticks.

## Decision

- **Content:** a thief is any enemy with an optional `ai.thief` block. The block holds:
  - `prefers`: item refs, in order;
  - `reach` and `contactRadius`;
  - `escapeDistance`, `raidCooldownSeconds` and `sneakLineSeconds`;
  - `lines`: `sneak`, `steal` and `caught`, as localizable text.

  No system checks a content ID.

- **Caches:** the AI runtime takes an optional `caches` dependency (list, contents, take, drop).
  The sim wires it to the camp stash, and to `inventory.spawnAt` for dropped items. A later cache,
  such as the tier 3 supply cache, joins by adding itself to `list()`.
- **Two new AI states, added to the end of `AI_STATES`:**
  - `STEAL`: walk to the nearest non-empty cache and take one item. That is the first `prefers`
    item the cache holds, or else its first item.
  - `ESCAPE`: run to the darkest walkable spot at least `escapeDistance` beyond the cache. On
    arrival the sim despawns him, with the item. With no such spot he runs straight on away
    from the cache. He is gone only once he is at least `escapeDistance` from where he robbed
    (`robbedAt`), never beside it.

  The calm states' shared `noticed()` check sends a thief who carries something back to
  `ESCAPE`, whatever the cache still holds. Light, a fright or a stun can turn him aside, but he
  never keeps an item. It sends a thief with empty hands to `STEAL` whenever a cache holds
  something and his cooldown is over. If he cannot get there (light he avoids, or no path), he
  gives up until the cooldown passes.

- **Caught:** the check runs before the hold for being watched, so a frozen thief can still be
  caught. A hostile body within `contactRadius` of his edge, or any loss of health, makes him drop
  the item at his feet as a world item and flee from whoever caught him. It also restarts his
  cooldown.
- **No item ever vanishes.** An item leaves a thief in only two ways: dropped at his feet
  (`ENEMY_DROPPED_LOOT`) or gone with him in an announced escape (`ENEMY_ESCAPED`, which clears
  what he carries).
  - He drops it when caught.
  - He drops it when defeated, on the first tick, so a killing blow does not destroy it.
  - He drops it when taken out of the world any other way. The runtime's `forget`, which every
    despawn path calls (dawn, out of sight, `despawnCombatant`), drops it.
  - A seeded long-run test checks that stash + ground + carried + escaped stays constant.
- **Firelight:** his `light.kind` is `AVOID`, so a lit fire guards a cache. This is the minions'
  campfire rule.
- **Events:** the public events are `ENEMY_SPOKE`, `ENEMY_STOLE`, `ENEMY_DROPPED_LOOT` and
  `ENEMY_ESCAPED`, all additive.
  - The sim picks a line's text with the seeded RNG.
  - A `SNEAK` line plays when he moves on after being watched, at most once per
    `sneakLineSeconds`.
  - The client shows `ENEMY_SPOKE` as a pooled HTML bubble, like the ping markers.
  - The client plays `sound.theft-stab` on `ENEMY_STOLE`, unpanned. It reuses the scraped
    stinger recording, so no asset is new.

## Consequences

- The freeze is already complete in the sim: a held body has no velocity, so the client's walk
  cycle has nothing to drive. Freezing his own animation waits for his model (#346).
- The tier 3 camp-raid twist can build on this: raid the supply cache once the fire burns low.
- Spawning: he joins Campground Edge (ring 1) at dusk and at night, with weight 2. Creatures are
  still off by default on the client (`?creatures=on`).
