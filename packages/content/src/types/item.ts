import { z } from 'zod';
import { defineContentType, type ContentOf, type RuleViolation } from '../registry';
import { AssetRef, LocalizableText, Rarity } from '../schema/primitives';

/*
 * Items: everything players find, craft, carry and equip (bible → Gear progression).
 *
 * Every enum below is part of the shared content contract. Later issues (equipment, combat,
 * crafting, the chihuahua roster) extend them by appending values; never rename or remove one.
 */

/** What kind of thing an item is. Drives UI grouping and which equip slots it may use. */
export const ITEM_CATEGORIES = [
  'RESOURCE',
  'WEAPON',
  'ARMOR',
  'TRINKET',
  'CONSUMABLE',
  'CHIHUAHUA_GEAR',
  'LIGHT',
  'KEY',
] as const;
export const ItemCategory = z.enum(ITEM_CATEGORIES);
export type ItemCategory = z.infer<typeof ItemCategory>;

/** Who can equip or use the item. Anyone can carry anything. */
export const USABLE_BY = ['PLAYER', 'CHIHUAHUA', 'BOTH'] as const;
export const UsableBy = z.enum(USABLE_BY);
export type UsableBy = z.infer<typeof UsableBy>;

/**
 * Equipment slot kinds (bible → Players, Chihuahuas). A kind can have several physical slots
 * on a wearer (players have two `TRINKET` slots; a chihuahua's slot count scales with rarity).
 */
export const PLAYER_EQUIP_SLOTS = [
  'HEAD',
  'BODY',
  'HANDS',
  'FEET',
  'MAIN_HAND',
  'OFF_HAND',
  'TRINKET',
] as const;
export const CHIHUAHUA_EQUIP_SLOTS = ['COLLAR', 'HARNESS', 'CHARM'] as const;
export const EQUIP_SLOTS = [...PLAYER_EQUIP_SLOTS, ...CHIHUAHUA_EQUIP_SLOTS] as const;
export const EquipSlot = z.enum(EQUIP_SLOTS);
export type EquipSlot = z.infer<typeof EquipSlot>;
export type PlayerEquipSlot = (typeof PLAYER_EQUIP_SLOTS)[number];
export type ChihuahuaEquipSlot = (typeof CHIHUAHUA_EQUIP_SLOTS)[number];

export function isPlayerEquipSlot(slot: EquipSlot): slot is PlayerEquipSlot {
  return (PLAYER_EQUIP_SLOTS as readonly string[]).includes(slot);
}

/** Which slots each equippable category may declare. Categories not listed are never equipped. */
export const CATEGORY_EQUIP_SLOTS: Readonly<Partial<Record<ItemCategory, readonly EquipSlot[]>>> = {
  WEAPON: ['MAIN_HAND', 'OFF_HAND'],
  ARMOR: ['HEAD', 'BODY', 'HANDS', 'FEET'],
  TRINKET: ['TRINKET'],
  LIGHT: ['MAIN_HAND', 'OFF_HAND'],
  CHIHUAHUA_GEAR: CHIHUAHUA_EQUIP_SLOTS,
};

/** Gear progression (bible): improvised → crafted → forged → relic, each in any rarity. */
export const GEAR_TIERS = ['IMPROVISED', 'CRAFTED', 'FORGED', 'RELIC'] as const;
export const GearTier = z.enum(GEAR_TIERS);
export type GearTier = z.infer<typeof GearTier>;

/**
 * Numeric item stats. Systems read the ones they understand and ignore the rest, so adding a
 * stat never breaks an older system. Units are in the comments.
 */
export const ITEM_STATS = [
  /** Hit points per hit. */
  'DAMAGE',
  /** Attacks per second. */
  'ATTACK_SPEED',
  /** Melee reach, metres. */
  'REACH',
  /** Throw distance, metres. */
  'THROW_RANGE',
  /** Flat damage reduction. */
  'ARMOR',
  /** Radius lit around the holder, metres. */
  'LIGHT_RADIUS',
  /** How long one full charge or one item burns, seconds. */
  'LIGHT_DURATION',
] as const;
export const ItemStat = z.enum(ITEM_STATS);
export type ItemStat = z.infer<typeof ItemStat>;

/** Pools a used item can refill. The sim applies a pool only to wearers that have it. */
export const RESTORABLE_RESOURCES = ['HEALTH', 'STAMINA', 'LIGHT_CHARGE'] as const;
export const RestorableResource = z.enum(RESTORABLE_RESOURCES);
export type RestorableResource = z.infer<typeof RestorableResource>;

/** One thing that happens when an item is used. Extend by adding union members. */
export const UseEffect = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('RESTORE'),
    resource: RestorableResource,
    amount: z.number().positive(),
  }),
]);
export type UseEffect = z.infer<typeof UseEffect>;

/** What using the item does. */
export const ItemUse = z.object({
  /** Whether one unit is used up. */
  consumed: z.boolean().default(true),
  effects: z.array(UseEffect).min(1),
});
export type ItemUse = z.infer<typeof ItemUse>;

type ItemRuleFields = {
  id: string;
  category: ItemCategory;
  usableBy: UsableBy;
  equipSlot?: EquipSlot | undefined;
  use?: unknown;
};

/** Rules linking category, wearer and slot, so an item can always be equipped where it says. */
export function checkItems(defs: readonly ItemRuleFields[]): RuleViolation[] {
  const out: RuleViolation[] = [];
  for (const def of defs) {
    const allowed = CATEGORY_EQUIP_SLOTS[def.category];
    if (def.equipSlot === undefined) {
      if (allowed) {
        out.push({
          id: def.id,
          path: ['equipSlot'],
          message: `${def.category} needs an equipSlot`,
        });
      }
    } else {
      if (!allowed?.includes(def.equipSlot)) {
        out.push({
          id: def.id,
          path: ['equipSlot'],
          message: `${def.category} cannot go in ${def.equipSlot} (allowed: ${
            allowed?.join(', ') ?? 'none'
          })`,
        });
      }
      const wearer = isPlayerEquipSlot(def.equipSlot) ? 'PLAYER' : 'CHIHUAHUA';
      if (def.usableBy !== wearer) {
        out.push({
          id: def.id,
          path: ['usableBy'],
          message: `${def.equipSlot} is a ${wearer} slot, so usableBy must be ${wearer}`,
        });
      }
    }
    if (def.category === 'CONSUMABLE' && def.use === undefined) {
      out.push({ id: def.id, path: ['use'], message: 'A CONSUMABLE needs a use' });
    }
  }
  return out;
}

const ItemType = defineContentType(
  'item',
  z.object({
    name: LocalizableText,
    description: LocalizableText,
    rarity: Rarity,
    category: ItemCategory,
    /** Gear progression tier; omit for things that are not gear (resources, keys). */
    tier: GearTier.optional(),
    /** Most units one inventory slot holds (1 = does not stack). */
    stackSize: z.number().int().min(1).max(999),
    /** Kilograms per unit. */
    weight: z.number().min(0).max(100),
    usableBy: UsableBy,
    /** The slot kind the item is equipped in; omit if it is never equipped. */
    equipSlot: EquipSlot.optional(),
    stats: z.partialRecord(ItemStat, z.number().finite()).default({}),
    /** What using it does; omit if it cannot be used. */
    use: ItemUse.optional(),
    /** World model / icon, from the asset manifest. */
    asset: AssetRef,
  }),
  { check: checkItems },
);
export default ItemType;
export type ItemDef = ContentOf<typeof ItemType>;
