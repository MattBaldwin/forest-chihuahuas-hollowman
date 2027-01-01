import {
  ItemType,
  LootTableType,
  RARITIES,
  ZoneType,
  type ContentRegistry,
  type LootEntry,
  type LootTableDef,
  type Rarity,
} from '@fch/content';
import type { ItemCount, Phase } from '@fch/protocol';
import type { Rng } from '@fch/shared';
import { DEFAULT_LOOT, type LootConfig } from './config';

/**
 * Where and when a roll happens (#37). Every roll takes one, so later modifiers (Mark, camp
 * upgrades, chihuahua passives) change the context rather than the tables.
 */
export interface LootContext {
  /** Zone ring, 1 = around camp. */
  ring: number;
  /** The `zone` content id, if known. */
  zone?: string;
  phase: Phase;
  /** Whether the spot is lit (firelight, a lamp; daylight counts). */
  inLight: boolean;
  /** Mark carried by whoever caused the roll (#51). 0 until Mark exists. */
  mark: number;
  /** The opener's Mark multiplier at night outside firelight (#51); 1 if absent. */
  markMultiplier?: number;
  /**
   * The odds exactly as the table writes them: no ring, night or Mark scaling (#485: a building's
   * chest, whose odds are published).
   */
  fixedOdds?: boolean;
}

/** An item a roll gave: `guaranteed` when a table's `guaranteed` line gave it (those never rot). */
export interface LootDrop extends ItemCount {
  guaranteed?: true;
}

/** Rolls loot tables against the game content. */
export interface LootRoller {
  /**
   * One roll of `tableId` (its guaranteed drops and weighted picks). The same item is merged,
   * guaranteed and picked units apart.
   */
  roll(tableId: string, ctx: LootContext, rng: Rng): LootDrop[];
  /** The weight factor `rarity` gets in `ctx` (1 at the ring's own tier). */
  rarityFactor(rarity: Rarity, ctx: LootContext): number;
}

/** Nested tables deeper than this stop (content forbids loops; this is a guard). */
const MAX_DEPTH = 8;

/**
 * The loot rules (#37): a table's guaranteed drops are always given; each of its `rolls` picks
 * one entry by weight. An item entry's weight is scaled by its item's rarity against the ring's
 * loot tier (rarer further out), and rarities above NORMAL weigh more at night outside firelight
 * and with Mark. Entries below their `minRing` are left out. Nothing here knows a table or an
 * item by id.
 */
export function createLootRoller(
  content: ContentRegistry,
  config: LootConfig = DEFAULT_LOOT,
): LootRoller {
  const tiers = new Map(
    content.all(ZoneType).map((z) => [z.ring, RARITIES.indexOf(z.lootTier)] as const),
  );
  const tierOf = (ring: number): number =>
    tiers.get(ring) ?? Math.min(RARITIES.length - 1, Math.max(0, Math.round(ring) - 1));
  const rarityOf = (itemId: string): number =>
    RARITIES.indexOf(content.get(ItemType, itemId)?.rarity ?? 'NORMAL');

  function factor(r: number, ctx: LootContext): number {
    if (ctx.fixedOdds) return 1;
    const tier = tierOf(ctx.ring);
    let f = r <= tier ? config.belowTier ** (tier - r) : config.aboveTier ** (r - tier);
    if (r > 0) {
      if (ctx.phase === 'NIGHT' && !ctx.inLight) f *= config.nightDark * (ctx.markMultiplier ?? 1);
      f *= 1 + config.perMark * Math.max(0, ctx.mark);
    }
    return f;
  }

  function rollInto(
    out: Map<string, LootDrop>,
    def: LootTableDef,
    ctx: LootContext,
    rng: Rng,
    depth: number,
  ): void {
    const add = (itemId: string, n: number, guaranteed: boolean) => {
      if (n <= 0) return;
      const key = guaranteed ? `${itemId}|g` : itemId;
      const had = out.get(key);
      if (had) had.count += n;
      else out.set(key, guaranteed ? { itemId, count: n, guaranteed: true } : { itemId, count: n });
    };
    for (const g of def.guaranteed) add(g.item, rng.int(g.count[0], g.count[1]), true);
    const open = def.entries.flatMap((e) => {
      if (ctx.ring < e.minRing) return [];
      const weight = e.kind === 'ITEM' ? e.weight * factor(rarityOf(e.item), ctx) : e.weight;
      return weight > 0 ? [{ value: e, weight }] : [];
    });
    if (open.length === 0) return;
    const rolls = rng.int(def.rolls[0], def.rolls[1]);
    for (let i = 0; i < rolls; i++) {
      const e: LootEntry = rng.weighted(open);
      switch (e.kind) {
        case 'ITEM':
          add(e.item, rng.int(e.count[0], e.count[1]), false);
          break;
        case 'TABLE': {
          const nested = depth < MAX_DEPTH ? content.get(LootTableType, e.table) : undefined;
          if (nested) rollInto(out, nested, ctx, rng, depth + 1);
          break;
        }
        case 'NOTHING':
          break;
        default: {
          // A new kind of entry (content's LootEntry union) must be handled above.
          const unhandled: never = e;
          throw new Error(`Unhandled loot entry ${JSON.stringify(unhandled)}`);
        }
      }
    }
  }

  return {
    roll(tableId, ctx, rng) {
      const def = content.get(LootTableType, tableId);
      if (!def) return [];
      const out = new Map<string, LootDrop>();
      rollInto(out, def, ctx, rng, 0);
      return [...out.values()];
    },
    rarityFactor: (rarity, ctx) => factor(RARITIES.indexOf(rarity), ctx),
  };
}
