# ADR 0032: Chihuahua types are content; abilities, jobs and recipes are pending references

- Status: accepted
- Date: 2026-12-20
- Issue: #62

## Context

Chihuahuas are the heart of the game (bible → Chihuahuas). Encounters (#64), the party and
passives (#65), abilities (#67), Pack Bond (#68), gear (#69), camp jobs (#72), crafting (#73)
and the ending (#85) all read a chihuahua type, so its shape must be settled before them. Three
of the things a type points at (`ability`, `camp-job`, `recipe`) are content types that those
later issues create, so the roster has to name them before they exist.

## Decision

- **`chihuahua` content type** (`packages/content/src/types/chihuahua.ts`), one file per type in
  `src/defs/chihuahua/`, discovered by the generated content index. Fields: name, description,
  `rarity`, `role` (`GUARDIAN | STRIKER | WARDEN | SCOUT | KEEPER`), `baseStats`, `passive`,
  `ability`, `campJob`, `craftingUnlocks`, `equipmentSlots`, `spawn`, `recruitment`, `dialogue`
  and `model`. A recruited chihuahua's player-given name, level and bond are sim state, not
  content.
- **Passives reuse the item `StatModifier` shape** (`{ stat, op, value }` over `ITEM_STATS`), so
  #65 feeds them into the existing equipment stat aggregation as extra modifiers. No new stats
  were added; a passive that needs one (for example Dread resistance) appends it to
  `ITEM_STATS` with its rule in the sim.
- **Pending references.** `ability`, `campJob` and `craftingUnlocks` use `pendingRef(type)`: a
  content ID checked for format and namespace only, because the target type does not exist yet.
  `danglingPendingRefs(registry)` reports every pending ID that is missing **once its type is
  registered**, and a content test requires it to be empty. So when #67 adds `ability`, the test
  fails until every roster ability is defined; nothing is silently left pointing at nothing.
  The issue that adds a type may also switch the field to `ref(type)`.
- **Spawn rules** name a `zone`, a weight among types of the same rarity, phases, environmental
  `conditions` (`RAIN`, `FOG`, `NEW_MOON`, `WIND`, all required) and an optional story flag. The
  zone's `chihuahuaRarityWeights` still applies; a test requires every spawn zone to allow the
  type's rarity, and Legendary types to spawn only beyond ring 3.
- **Recruitment** is a list of methods, any one of which works: `OFFERING` (items and counts),
  `TRIAL` (`DUEL`, `DEFEND`, `ENDURE_DARK`, `FOLLOW`, optional duration) and `PURIFY`.
- **Equipment slots** scale with rarity (`EQUIPMENT_SLOTS_BY_RARITY`: Normal 1, Uncommon 1–2,
  Rare 2, Epic 2–3, Legendary 3), enforced by the type's collection rule along with at least two
  types per rarity and per role.
- **Voice lint.** Every dialogue line, in every translation, must be ALL CAPS and at most 48
  characters (`ChihuahuaLine`), so a bad line fails schema validation, not review. Dialogue is
  grouped by when it is said: `greeting`, `recruited`, `idle`, `danger` and `farewell` are
  required; `combat`, `hurt` and `dusk` are optional.
- **Generated design doc.** `docs/design/chihuahuas.md` is generated from content by
  `pnpm content:docs`. `pnpm test` and `pnpm content:validate` fail while it is stale. Prettier
  ignores it, as it does the generated content index.

## Consequences

- Adding a chihuahua is one definition file plus `pnpm content:index` and `pnpm content:docs`.
- #67, #72 and #73 must define every ID the roster names (or rename it in the roster) when they
  add their content types.
- Enum values here are part of the shared content contract: extend by appending, never rename.
