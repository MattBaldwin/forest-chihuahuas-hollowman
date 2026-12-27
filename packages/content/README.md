# @fch/content

All game content (chihuahuas, items, recipes, enemies, zones, camp tiers, twists, structures,
scares, dialogue, loot tables, appearance presets, ...) is typed data in this package, validated
with [zod](https://zod.dev). Systems in `@fch/sim` read content through a `ContentRegistry`; they
never branch on a content ID (bible Non-Negotiable #4).

## Concepts

| Thing           | Where                      | What it is                                                       |
| --------------- | -------------------------- | ---------------------------------------------------------------- |
| Primitives      | `src/schema/primitives.ts` | `ContentId`, `Rarity`, `LocalizableText`, `AssetRef`             |
| References      | `src/schema/refs.ts`       | `ref('item')`: a validated cross-reference to another definition |
| Content type    | `src/types/<name>.ts`      | `defineContentType(name, schema)`; one file per type             |
| Definition      | `src/defs/<type>/<id>.ts`  | A plain object for one piece of content; one file per definition |
| Registry        | `src/registry.ts`          | `addTypes`, `register`, `validate`, `get`, `require`, `all`      |
| Generated index | `src/generated/`           | Imports every type and definition. Never edit by hand            |

IDs are namespaced kebab-case, and the namespace is the content type: `item.crossbow-rusty`,
`chihuahua.mohawk`, `appearance-preset.camp-counselor`.

## Add a content type

1. Create `src/types/<name>.ts`. The name is one kebab-case word or phrase (`item`, `loot-table`).
   Do not declare `id`; it is added for you and must start with `<name>.`.

   ```ts
   import { z } from 'zod';
   import { defineContentType, type ContentOf } from '../registry';
   import { AssetRef, LocalizableText, Rarity } from '../schema/primitives';
   import { ref } from '../schema/refs';

   const RecipeType = defineContentType(
     'recipe',
     z.object({
       name: LocalizableText,
       output: ref('item'), // validated: must be an existing item ID
       inputs: z.array(z.object({ item: ref('item'), count: z.number().int().positive() })),
     }),
   );
   export default RecipeType;
   export type RecipeDef = ContentOf<typeof RecipeType>;
   ```

2. Run `pnpm content:index` to regenerate `src/generated/content-index.ts`.

## Add a definition

1. Create `src/defs/<type>/<name>.ts` that default-exports the definition (or an array of them).
   Wrap it in `<Type>.define(...)` to get type checking while you write it:

   ```ts
   import RecipeType from '../../types/recipe';
   export default RecipeType.define({
     id: 'recipe.torch',
     name: 'Torch',
     output: 'item.torch',
     inputs: [{ item: 'item.stick', count: 1 }],
   });
   ```

2. Run `pnpm content:index`, then `pnpm content:validate`.

## Validation

- `register()` checks each definition against its schema and rejects duplicate IDs and
  unknown types. It reports every problem in a batch, not just the first.
- `validate()` checks every `ref()` once all content is registered and reports dangling
  references with the path to the field (for example `recipe.torch at inputs.1.item`).
- A content type can declare a **collection rule**: `defineContentType(name, schema, { check })`.
  `check` receives every definition of the type and returns violations, for invariants no single
  definition can check. For example, `gore-policy` requires exactly one policy per age band, and
  keeps the `TEEN` policy non-graphic (bible Non-Negotiable #8). `validate()` reports violations
  as `RULE` issues.
- `pnpm content:validate` (also at the repo root) runs all of these over this package's content, checks
  the generated index is current, and exits non-zero on any problem. The same checks run inside
  `pnpm test`, so CI fails on bad content.

## Player appearance and gore policy

- `appearance-preset`: ready-made player looks. The `Appearance` schema (age band, body type,
  height, skin tone, face, hair, facial hair, clothing, colours) mirrors the `Appearance` type in
  `@fch/protocol`, which carries a look over the network. A compile-time check keeps the two the
  same.
- `gore-policy`: one per age band (`bloodLevel`, `allowDismemberment`, `deathTreatment`,
  `downedTreatment`). Presentation code calls `gorePolicyFor(content, ageBand)` and follows the
  result. It never branches on the age band itself.

## Items

`item` (`src/types/item.ts`) is everything players find, craft, carry and equip. Each definition
has a name, description, `rarity`, `category`, optional gear `tier` (`IMPROVISED` → `RELIC`),
`stackSize`, `weight` (kg per unit), `usableBy` (`PLAYER`, `CHIHUAHUA` or `BOTH`), optional
`equipSlot`, `stats` (a partial record over `ITEM_STATS`), optional `use` (a list of effects,
such as `{ kind: 'RESTORE', resource: 'STAMINA', amount: 35 }`) and an `asset`.

```ts
import ItemType from '../../types/item';
export default ItemType.define({
  id: 'item.stick',
  name: 'Stick',
  description: 'A stout branch. Better than bare hands, barely.',
  rarity: 'NORMAL',
  category: 'WEAPON',
  tier: 'IMPROVISED',
  stackSize: 10,
  weight: 0.4,
  usableBy: 'PLAYER',
  equipSlot: 'MAIN_HAND',
  stats: { DAMAGE: 5, ATTACK_SPEED: 1.2, REACH: 1.4 },
  moveset: 'moveset.club',
  asset: 'models/items/stick',
  // Its inventory icon: SVG path data on a 24×24 grid, stroked by the UI at one line weight.
  icon: { paths: ['M4 20 16 8', 'M16 8l3-4.5', 'M11 13 8.5 9'] },
});
```

Every item needs an `icon` of its own (ADR 0042): validation rejects an item without one, and a
content test fails if two items share one. Draw it as 1–16 stroked paths on the 24×24 grid, no
fill, so it matches the rest of the HUD.

The `item` collection rule checks that equippable categories (`WEAPON`, `ARMOR`, `TRINKET`,
`LIGHT`, `CHIHUAHUA_GEAR`) name a slot allowed by `CATEGORY_EQUIP_SLOTS`, that the slot belongs
to the wearer in `usableBy`, and that every `CONSUMABLE` has a `use`. Inventory rules live in
`@fch/sim` (see `docs/adr/0014-items-and-inventory.md`).

Gear can also set `twoHanded: true` (main-hand items only: it takes the off hand too) and
`modifiers`, a list of `{ stat, op, value }` changes to the wearer's stats while equipped
(`op` is `ADD`, or `MULTIPLY` with 1.1 meaning +10%):

```ts
modifiers: [{ stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 1.05 }],
```

How each item `stats` value reaches the wearer (summed like `ARMOR`, the highest like
`LIGHT_RADIUS`, or from the main hand like `DAMAGE`) is a rule in `@fch/sim`, so new gear is data
only (see `docs/adr/0017-equipment-and-stats.md`).

## Movesets

`moveset` (`src/types/moveset.ts`) says how a melee weapon attacks: its `damageType`
(`PHYSICAL`, `FIRE`, `LIGHT`), `hitRadius` (metres), and a `light` and a `heavy` move, each with
`windupMs`, `activeMs` (at least one 50 ms tick), `recoveryMs`, `damageMultiplier` (of the
wielder's `DAMAGE`), `staminaCost`, `arcDegrees` (the strike's sweep) and `hitStaggerMs`. A
main-hand item points at one with `moveset`; several items can share one. Timings are authored at
the item's own `ATTACK_SPEED`. Fists use `moveset.unarmed` (named in the sim's combat config), and
so does a main-hand item without a moveset. See `docs/adr/0031-combat-core.md`.

## Chihuahuas

`chihuahua` (`src/types/chihuahua.ts`) is one definition per type, in
`src/defs/chihuahua/<name>.ts` (see `docs/adr/0032-chihuahua-content.md`). Each has a name,
description, `rarity`, `role` (`GUARDIAN`, `STRIKER`, `WARDEN`, `SCOUT`, `KEEPER`), `baseStats`,
a `passive` (a name and a list of item-style `StatModifier`s applied to the owner), an `ability`,
a `campJob`, `craftingUnlocks`, `equipmentSlots` (1–3, by rarity), `spawn` rules (zone, weight,
phases, conditions, optional flag), `recruitment` methods (`OFFERING`, `TRIAL`, `PURIFY`),
grouped `dialogue` and a `model`.

- Dialogue lines must be ALL CAPS and at most 48 characters, in every translation; anything
  else fails validation.
- `ability`, `campJob` and `craftingUnlocks` are pending references: format-checked IDs of
  types later issues add (`ability`, `camp-job`, `recipe`). Once a type exists, every ID the
  roster names must be defined (`danglingPendingRefs`, checked in tests).
- The collection rule needs at least two types per rarity and per role.
- After adding or changing a chihuahua, run `pnpm content:index` and `pnpm content:docs`, which
  regenerates `docs/design/chihuahuas.md` (tests fail while it is stale).

## Zones and enemy tables

- `zone`: one per concentric ring around the camp (`ring` 1..N, `innerRadius`..`outerRadius`
  in metres). Each carries `difficulty`, `lootTier`, `chihuahuaRarityWeights`, `enemyTables`
  (refs to `enemy-table`), `ambience` (audio asset refs), a render `palette`, and a `terrain`
  recipe that `@fch/worldgen` reads: relief, roughness, scattered `featureDensity` per km², the
  `featureMix` weights of `STREAM`, `GULLY`, `RIDGE`, `OUTCROP`, `BOG` and `DEADFALL`, and water,
  gully, ridge and outcrop sizes. The collection rule keeps rings contiguous from the camp,
  difficulty rising, loot never dropping, and every feature type weighted in every ring. Shallow
  water must stay below 0.9 m and deep water above it (`DEEP_WATER_DEPTH` in `@fch/worldgen`).
- `enemy-table`: weighted `entries` of `enemy` refs, each optionally limited to some `phases`
  (every phase if absent). Each enemy issue adds its entries, and the sim's spawner (#44) picks
  from the tables of the zone a spawn lands in. The Hollowed (#46) are in rings 1–3 in every
  phase and in rings 4–5 only at night.
- `session-preset` → `enemySpawns` (#46): whether the spawner runs at all (`enabled`; off in every
  shipped preset until the creatures have their models; test builds turn it on with Test starts
  → Creatures or `?creatures=on`), how far round the camp nothing spawns outside NIGHT
  (`campClearRadius`, 80 m), and a new game's quiet start (`graceSeconds`, 120 s, on Day 1 only).
- `enemy` (#44): one enemy kind, everything the AI framework needs, with no code per enemy:
  - `name`, `model`, `faction` (`HOLLOW` by default), `healthMax`, `staminaMax`, `stats`, `armor`,
    `resist` and an optional `moveset` (unarmed if absent), like any fighter;
  - its `body` capsule (`radius`, `height`), `walkSpeed`/`runSpeed` and an `xpTier` (1–10);
  - `goreProfile` (fallback profile if absent);
  - `perception`: sight range and half-angle, a near-sense radius, how far it sees in the dark
    (`darkSightFactor`), hearing, and how fast awareness rises, decays and is remembered;
  - `ai`: `temperament` (`HUNTER` chases what it is sure of, `WARY` only goes to look),
    `patrolRadius` and `leashRadius` round its home, `fleeBelowHealth`, an optional
    `attackRange` (its weapon's reach if absent), `heavyAttackShare`, `attackCooldownMs`,
    `movesOnlyWhenUnseen` (a stalker), `maxWadeDepth`, `alertRadius` (#46: on starting a chase it
    calls the others of its faction this near, who chase the same target; called ones call no
    further; 0, the default, calls no one), and how fast it turns: `turnRateDegrees`
    a second (300 by default) and `attackTurnRateDegrees` during an attack's wind-up (120; it
    does not turn from the strike until the attack ends);
  - `light`: `NONE`, `AVOID` (never steps into source light over `threshold`, and flees it),
    `STUNNED_BY` (held for `stunMs`, then immune for `cooldownMs`) or `VULNERABLE_ONLY_IN` (takes
    no damage outside light). Light behind a trunk or rock does not count, and the flashlight
    lights only its widest drawn beam (38°).

  `enemy.practice-hollowed` is the plain test enemy: in no table, so it never spawns on its own.
  `enemy.hollowed` (#46) is the first real one: it shambles at 1 m/s, sprints at 5.6 m/s (faster
  than a walk, slower than a sprint), calls the pack within 14 m, and a flashlight in its face
  holds it for 1.5 s.
  `loot` names a `loot-table` (its ID is checked for form and type until #37 adds the type);
  `xpTier` is the hook for kill XP. Rules: `runSpeed` ≥ `walkSpeed` and `leashRadius` >
  `patrolRadius`.

## Loot tables

- `loot-table` (#37): `rolls` weighted picks from `entries` plus every `guaranteed` drop. An entry
  has a `kind`: `ITEM` (an `item` with a `count`), `TABLE` (a nested table, rolled once) or
  `NOTHING`, and a `weight` and an optional `minRing`. Nested tables must not loop.
- Common loot left on the ground rots after five minutes. Rare-or-better items and `guaranteed`
  drops stay.
- Tables never mention zones. The sim scales each item entry's weight by its item's `rarity`
  against the ring's `lootTier`. Rarer items weigh more further out, and more again at night
  outside firelight (ADR 0070). To make loot deeper in the forest rarer, give the items the right
  `rarity`; there is no need for a table per ring.
- Enemies roll a table where they fall when spawned with `lootTable`. Crafting and rewards use
  `sim.rollLoot`.

## Vegetation, points of interest and landmarks

- `zone.vegetation`: tree, rock and foliage densities (per hectare), weighted `trees` (species
  refs) and `groundCover` (cover refs), and leaf litter amount and colour. `zone.poiDensity` is
  points of interest per km².
- `tree-species`: `kind` (`CONIFER`, `HARDWOOD`, `SNAG`), crown `form` (it sets the silhouette),
  height, trunk radius, colours, `leafRetention` (late autumn: hardwoods hold at most 35%),
  `wetland` weighting and `perches` (positions as fractions of the tree, with tags such as
  `crow`). The collection needs at least three conifers, three hardwoods and one snag.
- `ground-cover`: rocks and undergrowth (`STONE`, `BOULDER`, `FERN`, `GRASS`, `SHRUB`,
  `LEAF_PILE`, `BRANCH`); a `blocker` makes it collide.
- `poi`: a point of interest kind: eligible zones, weight, `minPerRing`, footprint `radius`,
  `minSpacing` between sites of the same kind, setting (`DRY` or `WATERSIDE`), and `parts`: the
  part group and how many parts per slot (`SHELTER`, `BELONGINGS`, `OCCUPANT`, `LORE`, `LOOT`,
  `SCARE`). `uniqueVariants` stops a world repeating the same assembly (hollowed campsites).
- `poi-part`: one modular part in one or more `groups`, for one slot, with optional ring limits,
  a placeholder (primitive shapes) or `model`, a `blocker`, `hooks`, lore `text` and loot rolls.
- `container` (#37): something lootable at a point of interest (`CRATE`, `BACKPACK`, `COOLER`):
  the `poi-part`s it stands on (a part holds at most one container), its `loot-table`, its
  prompt `verb` and `searchSeconds`. It is searched once per world, rolling its table once per
  loot roll of its part.
  Containers are **off** in every `session-preset` (`containers: false`) until their art passes
  review: a normal game places none. Test-kit, dev and test builds turn them on.
- `landmark`: a one-off set-piece in a radial `band` of its zone's ring, with a placeholder or
  `setPiece` model. `worldContent(registry)` gathers everything `@fch/worldgen` needs.
