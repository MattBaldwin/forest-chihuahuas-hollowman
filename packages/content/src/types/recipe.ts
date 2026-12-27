import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { CONTENT_ID_PATTERN, LocalizableText, contentTypeOf } from '../schema/primitives';
import { ref } from '../schema/refs';
import { ChihuahuaRole } from './chihuahua';

/** That many of one item, as a recipe takes or makes it. */
export const RecipeItem = z.object({
  item: ref('item'),
  count: z.number().int().min(1).max(99),
});
export type RecipeItem = z.infer<typeof RecipeItem>;

/**
 * Where a recipe can be made. `NONE`: anywhere, by hand. `CAMPFIRE`: within reach of the camp's
 * fire. Extend by appending values (a workbench, #73), with the place the sim measures from.
 */
export const CRAFTING_STATIONS = ['NONE', 'CAMPFIRE'] as const;
export const CraftingStation = z.enum(CRAFTING_STATIONS);
export type CraftingStation = z.infer<typeof CraftingStation>;

/**
 * How a player comes to know a recipe (#307). Unknown recipes are only hinted at.
 * - `START`: every player knows it from the start.
 * - `MATERIALS`: learnt the first time the player has held every one of `items` (default: the
 *   recipe's inputs), not necessarily at once.
 * - `NOTE`: learnt by picking up the `note` item (a page found in the world).
 * - `CHIHUAHUA`: taught by a chihuahua that lists it in `craftingUnlocks` (#73).
 */
export const RecipeUnlock = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('START') }),
  z.object({ kind: z.literal('MATERIALS'), items: z.array(ref('item')).min(1).optional() }),
  z.object({ kind: z.literal('NOTE'), note: ref('item') }),
  z.object({ kind: z.literal('CHIHUAHUA') }),
]);
export type RecipeUnlock = z.infer<typeof RecipeUnlock>;

/**
 * A camp structure, by content id (`structure.*`). No structure type exists yet (#51–#59), so the
 * id is checked for format and namespace only; the sim treats any requirement it cannot meet as
 * unmet.
 */
const StructureId = z.string().superRefine((id, ctx) => {
  if (!CONTENT_ID_PATTERN.test(id) || contentTypeOf(id) !== 'structure') {
    ctx.addIssue({ code: 'custom', message: `"${id}" must be a "structure" content id` });
  }
});

/** A chihuahua the player must have in the party: a given type, or any of a role. */
export const ChihuahuaRequirement = z
  .object({ chihuahua: ref('chihuahua').optional(), role: ChihuahuaRole.optional() })
  .refine((r) => r.chihuahua !== undefined || r.role !== undefined, 'Name a chihuahua or a role');
export type ChihuahuaRequirement = z.infer<typeof ChihuahuaRequirement>;

type RecipeFields = {
  id: string;
  inputs: readonly { item: string; count: number }[];
  outputs: readonly { item: string; count: number }[];
};

/**
 * A recipe never makes one of its own inputs (no loops that turn something into more of itself),
 * and lists each item at most once on each side.
 */
export function checkRecipes(defs: readonly RecipeFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const def of defs) {
    for (const side of ['inputs', 'outputs'] as const) {
      const seen = new Set<string>();
      def[side].forEach((line, i) => {
        if (seen.has(line.item)) {
          out.push({ id: def.id, path: [side, i], message: `${line.item} is listed twice` });
        }
        seen.add(line.item);
      });
    }
    const inputs = new Set(def.inputs.map((l) => l.item));
    def.outputs.forEach((line, i) => {
      if (inputs.has(line.item)) {
        out.push({ id: def.id, path: ['outputs', i], message: `${line.item} is also an input` });
      }
    });
  }
  return out;
}

/**
 * Something a player can make (#307): it takes `inputs` and gives `outputs` after a channel of
 * `seconds`, at its `station`. Inputs come from the player's pack, and at camp from the shared
 * stash too. The optional requirements (a camp structure, a chihuahua in the party) are
 * enforced generically by the sim.
 */
const RecipeType = defineContentType(
  'recipe',
  z.object({
    /** Shown in the crafting list; default the first output's name. */
    name: LocalizableText.optional(),
    inputs: z.array(RecipeItem).min(1).max(6),
    outputs: z.array(RecipeItem).min(1).max(3),
    seconds: z.number().positive().max(60),
    station: CraftingStation.default('NONE'),
    unlock: RecipeUnlock,
    requiresStructure: StructureId.optional(),
    requiresChihuahua: ChihuahuaRequirement.optional(),
  }),
  { check: checkRecipes },
);
export default RecipeType;
export type RecipeDef = ContentOf<typeof RecipeType>;

/** The items that teach a `MATERIALS` recipe: its own list, or its inputs. */
export function unlockMaterials(def: RecipeDef): readonly string[] {
  if (def.unlock.kind !== 'MATERIALS') return [];
  return def.unlock.items ?? def.inputs.map((l) => l.item);
}
