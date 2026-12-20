import type { ItemStat, StatModifier } from '@fch/content';
import type { EquipmentState, InventoryState } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  createEquipment,
  equipItem,
  parseSlot,
  unequipItem,
  type GearLookup,
  type GearRules,
} from '../src/equipment/equipment';
import { DEFAULT_STAT_RULES, aggregateStats, type StatItemLookup } from '../src/equipment/stats';
import { addItem, createInventory } from '../src/inventory/inventory';

type Def = GearRules & {
  stats: Partial<Record<ItemStat, number>>;
  modifiers: StatModifier[];
};
const gear = (over: Partial<Def>): Def => ({
  stackSize: 1,
  weight: 1,
  usableBy: 'PLAYER',
  twoHanded: false,
  stats: {},
  modifiers: [],
  ...over,
});

const DEFS: Record<string, Def> = {
  stick: gear({ stackSize: 10, equipSlot: 'MAIN_HAND', stats: { DAMAGE: 5, REACH: 1.4 } }),
  maul: gear({ equipSlot: 'MAIN_HAND', twoHanded: true, stats: { DAMAGE: 14 } }),
  torch: gear({ stackSize: 5, equipSlot: 'OFF_HAND', stats: { LIGHT_RADIUS: 8, DAMAGE: 4 } }),
  lantern: gear({ equipSlot: 'TRINKET', stats: { LIGHT_RADIUS: 5 } }),
  jacket: gear({ equipSlot: 'BODY', stats: { ARMOR: 2 } }),
  gloves: gear({ equipSlot: 'HANDS', stats: { ARMOR: 1 } }),
  boots: gear({
    equipSlot: 'FEET',
    stats: { ARMOR: 1 },
    modifiers: [{ stat: 'MOVE_SPEED', op: 'MULTIPLY', value: 1.1 }],
  }),
  acorn: gear({
    equipSlot: 'TRINKET',
    modifiers: [
      { stat: 'STAMINA_MAX', op: 'ADD', value: 10 },
      { stat: 'STAMINA_MAX', op: 'MULTIPLY', value: 1.5 },
    ],
  }),
  collar: gear({ equipSlot: 'COLLAR', usableBy: 'CHIHUAHUA' }),
  wood: gear({ stackSize: 20 }),
};
const lookup: GearLookup & StatItemLookup = (id) => DEFS[id];

function setup(capacity = 4) {
  const inv: InventoryState = createInventory(capacity);
  const eq: EquipmentState = createEquipment();
  let next = 100;
  const nextId = () => next++;
  const give = (id: string, n = 1) => addItem(inv, id, n, lookup, nextId);
  const idOf = (itemId: string) => inv.slots.find((s) => s?.itemId === itemId)!.instanceId;
  const equip = (itemId: string, slot: Parameters<typeof equipItem>[3]) =>
    equipItem(inv, eq, idOf(itemId), slot, lookup, nextId);
  return { inv, eq, give, idOf, equip, nextId };
}

describe('equipment rules', () => {
  it('starts with the 8 player slots, all empty', () => {
    expect(createEquipment()).toEqual({
      HEAD: null,
      BODY: null,
      HANDS: null,
      FEET: null,
      MAIN_HAND: null,
      OFF_HAND: null,
      TRINKET_1: null,
      TRINKET_2: null,
    });
  });

  it('resolves slot names from own keys only', () => {
    expect(parseSlot('TRINKET_2')).toBe('TRINKET_2');
    for (const bad of ['TRINKET', 'COLLAR', '__proto__', 'toString', 'constructor', 'head', 3]) {
      expect(parseSlot(bad)).toBeUndefined();
    }
  });

  it('moves the last unit of a stack into the slot, keeping its id', () => {
    const { inv, eq, give, idOf, equip } = setup();
    give('jacket');
    const id = idOf('jacket');
    expect(equip('jacket', 'BODY')).toEqual({ ok: true });
    expect(eq.BODY).toEqual({ instanceId: id, itemId: 'jacket', count: 1 });
    expect(inv.slots).toEqual([null, null, null, null]);
  });

  it('takes one unit from a bigger stack, as a new instance', () => {
    const { inv, eq, give, equip } = setup();
    give('stick', 3);
    expect(equip('stick', 'MAIN_HAND')).toEqual({ ok: true });
    expect(eq.MAIN_HAND).toMatchObject({ itemId: 'stick', count: 1 });
    expect(eq.MAIN_HAND!.instanceId).not.toBe(inv.slots[0]!.instanceId);
    expect(inv.slots[0]!.count).toBe(2);
  });

  it('puts either trinket slot to use', () => {
    const { eq, give, equip } = setup();
    give('lantern');
    give('acorn');
    expect(equip('lantern', 'TRINKET_1')).toEqual({ ok: true });
    expect(equip('acorn', 'TRINKET_2')).toEqual({ ok: true });
    expect([eq.TRINKET_1?.itemId, eq.TRINKET_2?.itemId]).toEqual(['lantern', 'acorn']);
  });

  it('refuses the wrong slot, non-gear, chihuahua gear and items not owned', () => {
    const { inv, eq, give, equip, nextId } = setup();
    give('jacket');
    give('wood');
    give('collar');
    expect(equip('jacket', 'HEAD')).toEqual({ ok: false, reason: 'WRONG_SLOT' });
    expect(equip('jacket', 'TRINKET_1')).toEqual({ ok: false, reason: 'WRONG_SLOT' });
    expect(equip('wood', 'MAIN_HAND')).toEqual({ ok: false, reason: 'NOT_EQUIPPABLE' });
    expect(equip('collar', 'HEAD')).toEqual({ ok: false, reason: 'WRONG_USER' });
    expect(equipItem(inv, eq, 9999, 'BODY', lookup, nextId)).toEqual({
      ok: false,
      reason: 'NO_SUCH_ITEM',
    });
    inv.slots[3] = { instanceId: 55, itemId: 'deleted', count: 1 };
    expect(equipItem(inv, eq, 55, 'BODY', lookup, nextId)).toEqual({
      ok: false,
      reason: 'UNKNOWN_ITEM',
    });
    expect(eq).toEqual(createEquipment());
  });

  it('swaps with the equipped item, even when the inventory is full', () => {
    const { inv, eq, give, equip } = setup(2);
    give('jacket');
    equip('jacket', 'BODY');
    give('jacket');
    give('wood');
    const second = inv.slots[0]!.instanceId;
    const first = eq.BODY!.instanceId;
    expect(equip('jacket', 'BODY')).toEqual({ ok: true });
    expect(eq.BODY!.instanceId).toBe(second);
    // The old jacket took the freed slot, with its own id.
    expect(inv.slots[0]).toEqual({ instanceId: first, itemId: 'jacket', count: 1 });
  });

  it('refuses a swap from a bigger stack when the old item has no room, changing nothing', () => {
    const { inv, eq, give, equip } = setup(2);
    give('maul');
    equip('maul', 'MAIN_HAND');
    give('stick', 3);
    give('wood', 20);
    const before = structuredClone({ inv, eq });
    // One stick leaves a stack of 2, so no slot frees up for the maul.
    expect(equip('stick', 'MAIN_HAND')).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
    expect({ inv, eq }).toEqual(before);
  });

  it('merges the old item back into a matching stack when the inventory is full', () => {
    const { inv, eq, give, equip } = setup(2);
    give('torch', 2);
    equip('torch', 'OFF_HAND'); // stack 2 -> 1
    give('wood', 20);
    expect(equip('torch', 'OFF_HAND')).toEqual({ ok: true });
    expect(inv.slots[0]).toMatchObject({ itemId: 'torch', count: 1 });
    expect(eq.OFF_HAND?.itemId).toBe('torch');
  });

  it('refuses a two-handed item when both hands cannot go back, changing nothing', () => {
    const { inv, eq, give, equip } = setup(2);
    give('stick');
    give('torch');
    equip('stick', 'MAIN_HAND');
    equip('torch', 'OFF_HAND');
    give('maul');
    give('wood', 20);
    const before = structuredClone({ inv, eq });
    // The maul's slot takes the stick back; the torch has nowhere to go.
    expect(equip('maul', 'MAIN_HAND')).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
    expect({ inv, eq }).toEqual(before);
  });

  it('clears the off hand for a two-handed item, and the maul for an off-hand item', () => {
    const { inv, eq, give, equip } = setup(4);
    give('stick');
    give('torch');
    equip('stick', 'MAIN_HAND');
    equip('torch', 'OFF_HAND');
    give('maul');
    expect(equip('maul', 'MAIN_HAND')).toEqual({ ok: true });
    expect([eq.MAIN_HAND?.itemId, eq.OFF_HAND]).toEqual(['maul', null]);
    expect(inv.slots.map((s) => s?.itemId ?? null).sort()).toEqual([null, null, 'stick', 'torch']);
    expect(equip('torch', 'OFF_HAND')).toEqual({ ok: true });
    expect([eq.MAIN_HAND, eq.OFF_HAND?.itemId]).toEqual([null, 'torch']);
    expect(inv.slots.some((s) => s?.itemId === 'maul')).toBe(true);
  });

  it('unequips into the inventory, merging with a matching stack', () => {
    const { inv, eq, give, equip } = setup(2);
    give('stick', 3);
    equip('stick', 'MAIN_HAND');
    expect(unequipItem(inv, eq, 'MAIN_HAND', lookup)).toEqual({ ok: true });
    expect(eq.MAIN_HAND).toBeNull();
    expect(inv.slots[0]!.count).toBe(3);
    expect(unequipItem(inv, eq, 'MAIN_HAND', lookup)).toEqual({ ok: false, reason: 'SLOT_EMPTY' });
  });

  it('keeps the item equipped when the inventory is full', () => {
    const { inv, eq, give, equip } = setup(1);
    give('jacket');
    equip('jacket', 'BODY');
    give('wood', 20);
    expect(unequipItem(inv, eq, 'BODY', lookup)).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
    expect(eq.BODY?.itemId).toBe('jacket');
    expect(inv.slots[0]).toMatchObject({ itemId: 'wood', count: 20 });
  });
});

describe('stat aggregation', () => {
  const equipped = (items: Partial<Record<keyof EquipmentState, string>>): EquipmentState => {
    const eq = createEquipment();
    let id = 1;
    for (const [slot, itemId] of Object.entries(items)) {
      eq[slot as keyof EquipmentState] = { instanceId: id++, itemId, count: 1 };
    }
    return eq;
  };

  it('is the rule base values with nothing equipped', () => {
    const stats = aggregateStats(createEquipment(), lookup);
    for (const [stat, rule] of Object.entries(DEFAULT_STAT_RULES)) {
      expect(stats[stat as ItemStat]).toBe(rule.base);
    }
  });

  it('sums armour, takes the brightest light, and weapon stats from the main hand only', () => {
    const stats = aggregateStats(
      equipped({
        BODY: 'jacket',
        HANDS: 'gloves',
        FEET: 'boots',
        MAIN_HAND: 'stick',
        OFF_HAND: 'torch',
        TRINKET_1: 'lantern',
      }),
      lookup,
    );
    expect(stats.ARMOR).toBe(4);
    expect(stats.LIGHT_RADIUS).toBe(8);
    expect(stats.DAMAGE).toBe(5); // the torch's 4 does not add
    expect(stats.REACH).toBe(1.4);
    expect(stats.ATTACK_SPEED).toBe(DEFAULT_STAT_RULES.ATTACK_SPEED.base); // stick sets none
    expect(stats.MOVE_SPEED).toBeCloseTo(1.1);
  });

  it('applies ADD modifiers before MULTIPLY ones, including extra sources', () => {
    const passive: StatModifier[] = [{ stat: 'ARMOR', op: 'ADD', value: 3 }];
    const stats = aggregateStats(
      equipped({ TRINKET_2: 'acorn', BODY: 'jacket' }),
      lookup,
      undefined,
      passive,
    );
    expect(stats.STAMINA_MAX).toBe((100 + 10) * 1.5);
    expect(stats.ARMOR).toBe(5);
  });

  it('ignores items whose definition is gone', () => {
    const stats = aggregateStats(equipped({ BODY: 'deleted' }), lookup);
    expect(stats.ARMOR).toBe(0);
  });

  it('follows custom rules', () => {
    const rules = { ...DEFAULT_STAT_RULES, DAMAGE: { base: 0, source: 'SUM' as const } };
    const stats = aggregateStats(
      equipped({ MAIN_HAND: 'stick', OFF_HAND: 'torch' }),
      lookup,
      rules,
    );
    expect(stats.DAMAGE).toBe(9);
  });
});
