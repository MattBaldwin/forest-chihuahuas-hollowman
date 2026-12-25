import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { ref } from '../schema/refs';

/** Whole numbers `[min, max]`, min ≤ max. */
const CountRange = z
  .tuple([z.number().int().nonnegative(), z.number().int().nonnegative()])
  .refine(([min, max]) => min <= max, 'Range must be [min, max] with min ≤ max');

/** An item that is always given, whatever the weighted picks land on. */
export const GuaranteedDrop = z.object({
  item: ref('item'),
  count: CountRange.default([1, 1]),
});
export type GuaranteedDrop = z.infer<typeof GuaranteedDrop>;

/**
 * One weighted line of a loot table. Exactly one of:
 * - `item`: that many of an item. The sim scales its weight by the item's rarity for where and
 *   when it is rolled (rarer deeper in, and at night outside firelight).
 * - `table`: roll another loot table once (its guaranteed drops and its own picks).
 * - `nothing`: an empty pick, so a table can come up short.
 * `minRing` keeps a line out of rings nearer the camp.
 */
export const LootEntry = z
  .object({
    item: ref('item').optional(),
    table: ref('loot-table').optional(),
    nothing: z.literal(true).optional(),
    count: CountRange.default([1, 1]),
    weight: z.number().positive(),
    minRing: z.number().int().min(1).default(1),
  })
  .refine((e) => [e.item, e.table, e.nothing].filter((v) => v !== undefined).length === 1, {
    message: 'A loot entry is exactly one of `item`, `table` or `nothing`',
  });
export type LootEntry = z.infer<typeof LootEntry>;

type LootTableFields = { id: string; entries: readonly { table?: string | undefined }[] };

/** Nested tables must not loop back on themselves (a table can never be rolled forever). */
export function checkLootTables(defs: readonly LootTableFields[]): RuleViolation[] {
  const children = new Map(
    defs.map((d) => [d.id, d.entries.flatMap((e) => (e.table ? [e.table] : []))]),
  );
  const out: RuleViolation[] = [];
  for (const def of defs) {
    const seen = new Set<string>();
    const stack = [...(children.get(def.id) ?? [])];
    while (stack.length) {
      const next = stack.pop()!;
      if (next === def.id) {
        out.push({ id: def.id, path: ['entries'], message: 'Nested loot tables loop back here' });
        break;
      }
      if (seen.has(next)) continue;
      seen.add(next);
      stack.push(...(children.get(next) ?? []));
    }
  }
  return out;
}

/**
 * What a container, an enemy or anything else gives when looted (bible → Zone rings: loot rises
 * with distance from camp). Each roll makes `rolls` weighted picks from `entries` and gives every
 * `guaranteed` drop once. The sim rolls it with the seeded RNG and a loot context (ring, phase,
 * firelight, Mark); tables never mention zones themselves.
 */
const LootTableType = defineContentType(
  'loot-table',
  z.object({
    /** Weighted picks per roll. */
    rolls: CountRange.default([1, 1]),
    guaranteed: z.array(GuaranteedDrop).default([]),
    entries: z.array(LootEntry).min(1),
  }),
  { check: checkLootTables },
);
export default LootTableType;
export type LootTableDef = ContentOf<typeof LootTableType>;
