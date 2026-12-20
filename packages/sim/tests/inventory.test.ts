import type { InventoryState } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  addItem,
  cloneInventory,
  countItem,
  createInventory,
  findStack,
  moveStack,
  removeItem,
  roomFor,
  splitStack,
  takeFromStack,
  totalWeight,
  type ItemLookup,
} from '../src/inventory/inventory';

const RULES: Record<string, { stackSize: number; weight: number }> = {
  'item.wood': { stackSize: 20, weight: 1 },
  'item.stone': { stackSize: 10, weight: 1.5 },
  'item.torch': { stackSize: 1, weight: 0.6 },
};
const lookup: ItemLookup = (id) => RULES[id];

function setup(capacity = 4) {
  let next = 1;
  const nextId = () => next++;
  const inv = createInventory(capacity);
  const add = (itemId: string, count: number) => addItem(inv, itemId, count, lookup, nextId);
  return { inv, nextId, add };
}

/** `itemId x count` per slot, `-` for empty: compact and readable in assertions. */
const view = (inv: InventoryState) =>
  inv.slots.map((s) => (s ? `${s.itemId.slice(5)} x${s.count}` : '-'));

describe('createInventory', () => {
  it('has capacity empty slots', () => {
    expect(createInventory(3)).toEqual({ capacity: 3, slots: [null, null, null] });
    expect(() => createInventory(-1)).toThrow(RangeError);
    expect(() => createInventory(1.5)).toThrow(RangeError);
  });
});

describe('stacking', () => {
  it('tops up existing stacks before using empty slots', () => {
    const { inv, add } = setup();
    expect(add('item.wood', 15)).toBe(0);
    expect(add('item.stone', 3)).toBe(0);
    expect(add('item.wood', 10)).toBe(0);
    expect(view(inv)).toEqual(['wood x20', 'stone x3', 'wood x5', '-']);
    expect(countItem(inv, 'item.wood')).toBe(25);
  });

  it('splits a large grant across several stacks of at most stackSize', () => {
    const { inv, add } = setup();
    expect(add('item.stone', 25)).toBe(0);
    expect(view(inv)).toEqual(['stone x10', 'stone x10', 'stone x5', '-']);
  });

  it('never stacks items with a stack size of 1', () => {
    const { inv, add } = setup();
    add('item.torch', 2);
    expect(view(inv)).toEqual(['torch x1', 'torch x1', '-', '-']);
  });

  it('gives every new stack a unique instance id', () => {
    const { inv, add } = setup();
    add('item.stone', 25);
    const ids = inv.slots.flatMap((s) => (s ? [s.instanceId] : []));
    expect(new Set(ids).size).toBe(3);
  });

  it('rejects unknown items and bad counts (caller bugs)', () => {
    const { add } = setup();
    expect(() => add('item.nope', 1)).toThrow(/Unknown item/);
    expect(() => add('item.wood', 0)).toThrow(RangeError);
    expect(() => add('item.wood', 1.5)).toThrow(RangeError);
  });
});

describe('capacity', () => {
  it('returns what does not fit and keeps what does', () => {
    const { inv, add } = setup(2);
    expect(roomFor(inv, 'item.stone', lookup)).toBe(20);
    expect(add('item.stone', 25)).toBe(5);
    expect(view(inv)).toEqual(['stone x10', 'stone x10']);
    expect(add('item.wood', 1)).toBe(1);
    expect(roomFor(inv, 'item.wood', lookup)).toBe(0);
  });

  it('still tops up a partial stack when every slot is taken', () => {
    const { inv, add } = setup(1);
    add('item.wood', 5);
    expect(roomFor(inv, 'item.wood', lookup)).toBe(15);
    expect(add('item.wood', 20)).toBe(5);
    expect(view(inv)).toEqual(['wood x20']);
  });

  it('a zero-capacity inventory holds nothing', () => {
    const { add } = setup(0);
    expect(add('item.wood', 3)).toBe(3);
  });

  it('totals weight per unit', () => {
    const { inv, add } = setup();
    add('item.wood', 3);
    add('item.stone', 2);
    expect(totalWeight(inv, lookup)).toBeCloseTo(6);
  });
});

describe('moveStack', () => {
  it('moves into an empty slot', () => {
    const { inv, add } = setup();
    add('item.wood', 4);
    const id = inv.slots[0]!.instanceId;
    expect(moveStack(inv, id, 3, lookup)).toEqual({ ok: true });
    expect(view(inv)).toEqual(['-', '-', '-', 'wood x4']);
    expect(findStack(inv, id)).toBe(3);
  });

  it('swaps with a different item', () => {
    const { inv, add } = setup();
    add('item.wood', 4);
    add('item.stone', 2);
    expect(moveStack(inv, inv.slots[0]!.instanceId, 1, lookup).ok).toBe(true);
    expect(view(inv)).toEqual(['stone x2', 'wood x4', '-', '-']);
  });

  it('merges into the same item up to the stack size, keeping the target id', () => {
    const { inv, add, nextId } = setup();
    add('item.stone', 10);
    splitStack(inv, inv.slots[0]!.instanceId, 4, 2, nextId); // stone x6, -, stone x4
    add('item.stone', 2); // tops up slot 0 to x8
    const target = inv.slots[2]!.instanceId;
    expect(moveStack(inv, inv.slots[0]!.instanceId, 2, lookup).ok).toBe(true);
    expect(view(inv)).toEqual(['stone x2', '-', 'stone x10', '-']);
    expect(inv.slots[2]!.instanceId).toBe(target);
    expect(moveStack(inv, inv.slots[0]!.instanceId, 2, lookup).ok).toBe(true); // full: swap
    expect(view(inv)).toEqual(['stone x10', '-', 'stone x2', '-']);
  });

  it('merging a whole stack empties its slot', () => {
    const { inv, add, nextId } = setup();
    add('item.wood', 6);
    splitStack(inv, inv.slots[0]!.instanceId, 2, undefined, nextId);
    expect(moveStack(inv, inv.slots[1]!.instanceId, 0, lookup).ok).toBe(true);
    expect(view(inv)).toEqual(['wood x6', '-', '-', '-']);
  });

  it('refuses to merge a stack whose item definition is gone, instead of throwing', () => {
    const { inv, add, nextId } = setup();
    add('item.wood', 4);
    splitStack(inv, inv.slots[0]!.instanceId, 2, undefined, nextId);
    const before = cloneInventory(inv);
    const noWood: ItemLookup = (id) => (id === 'item.wood' ? undefined : lookup(id));
    expect(moveStack(inv, inv.slots[1]!.instanceId, 0, noWood)).toEqual({
      ok: false,
      reason: 'UNKNOWN_ITEM',
    });
    expect(inv).toEqual(before);
  });

  it('moving onto its own slot is a no-op', () => {
    const { inv, add } = setup();
    add('item.wood', 1);
    expect(moveStack(inv, inv.slots[0]!.instanceId, 0, lookup).ok).toBe(true);
    expect(view(inv)).toEqual(['wood x1', '-', '-', '-']);
  });

  it('refuses unknown stacks and out-of-range slots without changing anything', () => {
    const { inv, add } = setup();
    add('item.wood', 1);
    const before = cloneInventory(inv);
    const id = inv.slots[0]!.instanceId;
    expect(moveStack(inv, 999, 1, lookup)).toEqual({ ok: false, reason: 'NO_SUCH_ITEM' });
    expect(moveStack(inv, id, 4, lookup)).toEqual({ ok: false, reason: 'INVALID_SLOT' });
    expect(moveStack(inv, id, -1, lookup)).toEqual({ ok: false, reason: 'INVALID_SLOT' });
    expect(moveStack(inv, id, 0.5, lookup)).toEqual({ ok: false, reason: 'INVALID_SLOT' });
    expect(inv).toEqual(before);
  });
});

describe('splitStack', () => {
  it('splits into the first empty slot or a chosen one, with a new id', () => {
    const { inv, add, nextId } = setup();
    add('item.wood', 10);
    const id = inv.slots[0]!.instanceId;
    expect(splitStack(inv, id, 3, undefined, nextId).ok).toBe(true);
    expect(splitStack(inv, id, 2, 3, nextId).ok).toBe(true);
    expect(view(inv)).toEqual(['wood x5', 'wood x3', '-', 'wood x2']);
    expect(inv.slots[1]!.instanceId).not.toBe(id);
  });

  it('refuses bad counts, a full inventory and an occupied or invalid target', () => {
    const { inv, add, nextId } = setup(2);
    add('item.wood', 5);
    add('item.stone', 1);
    const before = cloneInventory(inv);
    const id = inv.slots[0]!.instanceId;
    const split = (count: number, to?: number) => splitStack(inv, id, count, to, nextId);
    expect(split(0)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(split(5)).toEqual({ ok: false, reason: 'INVALID_COUNT' }); // must leave one behind
    expect(split(2.5)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(split(2)).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
    expect(split(2, 1)).toEqual({ ok: false, reason: 'INVENTORY_FULL' });
    expect(split(2, 7)).toEqual({ ok: false, reason: 'INVALID_SLOT' });
    expect(splitStack(inv, 999, 1, undefined, nextId)).toEqual({
      ok: false,
      reason: 'NO_SUCH_ITEM',
    });
    expect(inv).toEqual(before);
  });
});

describe('taking and removing', () => {
  it('takes part or all of a stack', () => {
    const { inv, add } = setup();
    add('item.wood', 5);
    const id = inv.slots[0]!.instanceId;
    expect(takeFromStack(inv, id, 2)).toEqual({ ok: true, itemId: 'item.wood', count: 2 });
    expect(takeFromStack(inv, id, 4)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(takeFromStack(inv, id, 0)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(takeFromStack(inv, id, 3).ok).toBe(true);
    expect(view(inv)).toEqual(['-', '-', '-', '-']);
    expect(takeFromStack(inv, id, 1)).toEqual({ ok: false, reason: 'NO_SUCH_ITEM' });
  });

  it('removes across stacks from the back, all or nothing', () => {
    const { inv, add } = setup();
    add('item.stone', 15);
    expect(removeItem(inv, 'item.stone', 16)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(removeItem(inv, 'item.stone', 0)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(view(inv)).toEqual(['stone x10', 'stone x5', '-', '-']);
    expect(removeItem(inv, 'item.stone', 7).ok).toBe(true);
    expect(view(inv)).toEqual(['stone x8', '-', '-', '-']);
  });
});
