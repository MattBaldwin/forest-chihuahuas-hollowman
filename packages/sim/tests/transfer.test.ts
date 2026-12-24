import { describe, expect, it } from 'vitest';
import { addItem, createInventory, type ItemLookup } from '../src/inventory/inventory';
import { transferStack } from '../src/inventory/transfer';

const RULES: Record<string, { stackSize: number; weight: number }> = {
  'item.wood': { stackSize: 20, weight: 1 },
  'item.stone': { stackSize: 10, weight: 1.5 },
};
const lookup: ItemLookup = (id) => RULES[id];

function setup(fromSlots = 4, toSlots = 3) {
  let next = 1;
  const nextId = () => next++;
  const from = createInventory(fromSlots);
  const to = createInventory(toSlots);
  const move = (instanceId: number, count: number, toSlot?: number) =>
    transferStack(from, instanceId, count, to, toSlot, lookup, nextId, 'STASH_FULL');
  return { from, to, nextId, move };
}

const counts = (inv: { slots: ({ itemId: string; count: number } | null)[] }) =>
  inv.slots.map((s) => (s ? `${s.itemId.slice(5)}:${s.count}` : '-'));

describe('transferStack (all-or-nothing moves between two inventories)', () => {
  it('moves a whole stack, keeping its instance id when it lands in an empty slot', () => {
    const { from, to, nextId, move } = setup();
    addItem(from, 'item.wood', 12, lookup, nextId);
    const id = from.slots[0]!.instanceId;
    expect(move(id, 12, 2)).toEqual({ ok: true, itemId: 'item.wood', count: 12 });
    expect(from.slots[0]).toBeNull();
    expect(to.slots[2]).toEqual({ instanceId: id, itemId: 'item.wood', count: 12 });
  });

  it('moves part of a stack as a new stack, or tops up the same item in the target slot', () => {
    const { from, to, nextId, move } = setup();
    addItem(from, 'item.wood', 12, lookup, nextId);
    const id = from.slots[0]!.instanceId;
    expect(move(id, 5, 1).ok).toBe(true);
    expect(to.slots[1]!.instanceId).not.toBe(id);
    expect(move(id, 4, 1).ok).toBe(true);
    expect(counts(from)).toEqual(['wood:3', '-', '-', '-']);
    expect(counts(to)).toEqual(['-', 'wood:9', '-']);
  });

  it('without a slot (or onto a slot that cannot take it all) tops up, then fills empty slots', () => {
    const { from, to, nextId, move } = setup();
    addItem(to, 'item.wood', 18, lookup, nextId);
    addItem(to, 'item.stone', 1, lookup, nextId);
    addItem(from, 'item.wood', 15, lookup, nextId);
    const id = from.slots[0]!.instanceId;
    expect(move(id, 15, 1).ok).toBe(true); // slot 1 holds stone: placed wherever it fits
    expect(counts(to)).toEqual(['wood:20', 'stone:1', 'wood:13']);
  });

  it('refuses without changing either side when the target is short of room', () => {
    const { from, to, nextId, move } = setup(4, 1);
    addItem(to, 'item.wood', 15, lookup, nextId);
    addItem(from, 'item.wood', 10, lookup, nextId);
    const before = [counts(from), counts(to)];
    expect(move(from.slots[0]!.instanceId, 6)).toEqual({ ok: false, reason: 'STASH_FULL' });
    expect([counts(from), counts(to)]).toEqual(before);
    expect(move(from.slots[0]!.instanceId, 5).ok).toBe(true); // exactly fits
    expect(counts(to)).toEqual(['wood:20']);
  });

  it('refuses unknown stacks, bad counts and bad slots', () => {
    const { from, nextId, move } = setup();
    addItem(from, 'item.stone', 3, lookup, nextId);
    const id = from.slots[0]!.instanceId;
    expect(move(999, 1)).toEqual({ ok: false, reason: 'NO_SUCH_ITEM' });
    expect(move(id, 0)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(move(id, 4)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(move(id, 1.5)).toEqual({ ok: false, reason: 'INVALID_COUNT' });
    expect(move(id, 1, 3)).toEqual({ ok: false, reason: 'INVALID_SLOT' });
    expect(move(id, 1, -1)).toEqual({ ok: false, reason: 'INVALID_SLOT' });
    expect(counts(from)[0]).toBe('stone:3');
  });
});
