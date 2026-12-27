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

/** What every line of a loot table has: its weight among the picks, and the nearest ring it can
 * come up in (it stays out of rings nearer the camp). */
const EntryBase = {
  weight: z.number().positive(),
  minRing: z.number().int().min(1).default(1),
};

/** That many of an item. The sim scales its weight by the item's rarity for where and when it is
 * rolled (rarer deeper in, and at night outside firelight). */
export const ItemEntry = z.object({
  kind: z.literal('ITEM'),
  item: ref('item'),
  count: CountRange.default([1, 1]),
  ...EntryBase,
});
/** Roll another loot table once: its guaranteed drops and its own picks. */
export const TableEntry = z.object({
  kind: z.literal('TABLE'),
  table: ref('loot-table'),
  ...EntryBase,
});
/** An empty pick, so a table can come up short. */
export const NothingEntry = z.object({ kind: z.literal('NOTHING'), ...EntryBase });

/**
 * One weighted line of a loot table, told apart by `kind`. New kinds (a recipe note for crafting,
 * #307) are added here as another member; the sim's roller switches on `kind` exhaustively, so the
 * type checker points at the one place that has to learn the new kind.
 */
export const LootEntry = z.discriminatedUnion('kind', [ItemEntry, TableEntry, NothingEntry]);
export type LootEntry = z.infer<typeof LootEntry>;
/** The kinds of loot entry there are. */
export type LootEntryKind = LootEntry['kind'];

type LootTableFields = { id: string; entries: readonly LootEntry[] };

/** Nested tables must not loop back on themselves (a table can never be rolled forever). */
export function checkLootTables(defs: readonly LootTableFields[]): RuleViolation[] {
  const children = new Map(
    defs.map((d) => [d.id, d.entries.flatMap((e) => (e.kind === 'TABLE' ? [e.table] : []))]),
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
