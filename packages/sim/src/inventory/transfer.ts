/**
 * Moving items between two inventories (#38: a player's pack and the camp stash), as one pure,
 * all-or-nothing rule. Both inventories are checked before either changes, so a refused
 * transfer leaves both exactly as they were.
 */
import type { InventoryRefusal, InventoryState } from '@fch/protocol';
import {
  addItem,
  findStack,
  roomFor,
  stackAt,
  type InstanceIdAllocator,
  type ItemLookup,
} from './inventory';

export type TransferResult =
  { ok: true; itemId: string; count: number } | { ok: false; reason: InventoryRefusal };

/**
 * Move `count` units of `from`'s stack `instanceId` into `to`.
 *
 * - With `toSlot`: if that slot is empty, or holds the same item with room for all `count`, the
 *   units go there. A whole stack moved into an empty slot keeps its instance id.
 * - Otherwise (no `toSlot`, or it cannot take them all): the units top up `to`'s stacks of the
 *   same item and then fill empty slots, as a pickup does.
 *
 * Refuses with `full` when `to` cannot take every unit, and changes nothing.
 */
export function transferStack(
  from: InventoryState,
  instanceId: number,
  count: number,
  to: InventoryState,
  toSlot: number | undefined,
  lookup: ItemLookup,
  nextId: InstanceIdAllocator,
  full: InventoryRefusal,
): TransferResult {
  const fromSlot = findStack(from, instanceId);
  const source = stackAt(from, fromSlot);
  if (!source) return { ok: false, reason: 'NO_SUCH_ITEM' };
  if (!Number.isInteger(count) || count < 1 || count > source.count) {
    return { ok: false, reason: 'INVALID_COUNT' };
  }
  if (toSlot !== undefined && !(Number.isInteger(toSlot) && toSlot >= 0 && toSlot < to.capacity)) {
    return { ok: false, reason: 'INVALID_SLOT' };
  }
  const rules = lookup(source.itemId);
  if (!rules) return { ok: false, reason: 'UNKNOWN_ITEM' };
  const { itemId } = source;
  const whole = count === source.count;

  const target = toSlot === undefined ? undefined : to.slots[toSlot];
  const intoSlot =
    toSlot !== undefined &&
    (target === null ||
      (target !== undefined &&
        target.itemId === itemId &&
        rules.stackSize - target.count >= count));
  if (!intoSlot && roomFor(to, itemId, lookup) < count) return { ok: false, reason: full };

  // Checked: from here on nothing can fail.
  source.count -= count;
  if (source.count === 0) from.slots[fromSlot] = null;
  if (intoSlot) {
    const slot = toSlot as number;
    const there = to.slots[slot];
    if (there) there.count += count;
    else to.slots[slot] = { instanceId: whole ? instanceId : nextId(), itemId, count };
  } else {
    addItem(to, itemId, count, lookup, nextId);
  }
  return { ok: true, itemId, count };
}
