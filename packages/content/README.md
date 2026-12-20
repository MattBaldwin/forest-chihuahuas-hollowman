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

## Zones and enemy tables

- `zone`: one per concentric ring around the camp (`ring` 1..N, `innerRadius`..`outerRadius`
  in metres). Each carries `difficulty`, `lootTier`, `chihuahuaRarityWeights`, `enemyTables`
  (refs to `enemy-table`), `ambience` (audio asset refs), a render `palette`, and a `terrain`
  recipe that `@fch/worldgen` reads: relief, roughness, scattered `featureDensity` per km², the
  `featureMix` weights of `STREAM`, `GULLY`, `RIDGE`, `OUTCROP`, `BOG` and `DEADFALL`, and water,
  gully, ridge and outcrop sizes. The collection rule keeps rings contiguous from the camp,
  difficulty rising, loot never dropping, and every feature type weighted in every ring. Shallow
  water must stay below 0.9 m and deep water above it (`DEEP_WATER_DEPTH` in `@fch/worldgen`).
- `enemy-table`: weighted `entries` of `enemy` refs. The zone tables start empty; each enemy
  issue adds its entries.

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
- `landmark`: a one-off set-piece in a radial `band` of its zone's ring, with a placeholder or
  `setPiece` model. `worldContent(registry)` gathers everything `@fch/worldgen` needs.
