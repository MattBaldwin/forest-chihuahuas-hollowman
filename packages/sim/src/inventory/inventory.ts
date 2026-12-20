/**
 * Inventory rules, as pure functions over `InventoryState` (the same shape clients receive).
 * The sim keeps one `InventoryState` per entity in the `Inventory` component and changes it
 * only through these functions, so every rule here is tested without a world.
 *
 * A stack never holds more than its item's `stackSize`, never holds zero, and keeps its
 * `instanceId` for as long as it exists (merging keeps the target's id; splitting makes a new one).
 */
import type { InventoryRefusal, InventoryState, ItemStackState } from '@fch/protocol';

/** What the rules need to know about an item definition. */
export interface ItemRules {
  readonly stackSize: number;
  /** Kilograms per unit. */
  readonly weight: number;
}

/** Looks up an item's rules by content ID; `undefined` for an unknown item. */
export type ItemLookup = (itemId: string) => ItemRules | undefined;

/** Hands out stack instance ids, unique within one sim. */
export type InstanceIdAllocator = () => number;

export type InventoryResult = { ok: true } | { ok: false; reason: InventoryRefusal };

const OK: InventoryResult = { ok: true };
export const refuse = (reason: InventoryRefusal): InventoryResult => ({ ok: false, reason });

export function createInventory(capacity: number): InventoryState {
  if (!Number.isInteger(capacity) || capacity < 0) {
    throw new RangeError(`Inventory capacity must be a whole number >= 0, got ${capacity}`);
  }
  return { capacity, slots: Array.from({ length: capacity }, () => null) };
}

/** A deep copy, safe to hand to events and callers. */
export function cloneInventory(inv: InventoryState): InventoryState {
  return { capacity: inv.capacity, slots: inv.slots.map((s) => (s ? { ...s } : null)) };
}

/** Slot index of the stack with `instanceId`, or -1. */
export function findStack(inv: InventoryState, instanceId: number): number {
  return inv.slots.findIndex((s) => s?.instanceId === instanceId);
}

export function stackAt(inv: InventoryState, slot: number): ItemStackState | null {
  return inv.slots[slot] ?? null;
}

/** Total units of `itemId` across all stacks. */
export function countItem(inv: InventoryState, itemId: string): number {
  let n = 0;
  for (const s of inv.slots) if (s?.itemId === itemId) n += s.count;
  return n;
}

/** Total carried weight in kilograms. Unknown items weigh nothing. */
export function totalWeight(inv: InventoryState, lookup: ItemLookup): number {
  let kg = 0;
  for (const s of inv.slots) if (s) kg += (lookup(s.itemId)?.weight ?? 0) * s.count;
  return kg;
}

function rulesOrThrow(lookup: ItemLookup, itemId: string): ItemRules {
  const rules = lookup(itemId);
  if (!rules) throw new Error(`Unknown item "${itemId}"`);
  return rules;
}

/** How many units of `itemId` would fit (topping up existing stacks, then empty slots). */
export function roomFor(inv: InventoryState, itemId: string, lookup: ItemLookup): number {
  const { stackSize } = rulesOrThrow(lookup, itemId);
  let room = 0;
  for (const s of inv.slots) {
    if (s === null) room += stackSize;
    else if (s.itemId === itemId) room += Math.max(0, stackSize - s.count);
  }
  return room;
}

/**
 * Add up to `count` units of `itemId`: top up existing stacks in slot order, then fill empty
 * slots in order. Returns the units that did not fit (0 when everything fit).
 * Throws for an unknown item or a non-positive count (caller bugs, not player mistakes).
 */
export function addItem(
  inv: InventoryState,
  itemId: string,
  count: number,
  lookup: ItemLookup,
  nextId: InstanceIdAllocator,
): number {
  if (!Number.isInteger(count) || count < 1) throw new RangeError(`Bad item count ${count}`);
  const { stackSize } = rulesOrThrow(lookup, itemId);
  let left = count;
  for (const s of inv.slots) {
    if (left === 0) break;
    if (s?.itemId !== itemId || s.count >= stackSize) continue;
    const n = Math.min(left, stackSize - s.count);
    s.count += n;
    left -= n;
  }
  for (let i = 0; i < inv.slots.length && left > 0; i++) {
    if (inv.slots[i] !== null) continue;
    const n = Math.min(left, stackSize);
    inv.slots[i] = { instanceId: nextId(), itemId, count: n };
    left -= n;
  }
  return left;
}

/**
 * Remove exactly `count` units of `itemId`, from the last stacks first (so the stack a player
 * is building up at the front is the last to shrink). All or nothing: refuses with
 * `INVALID_COUNT` if there are not enough. For recipes and costs.
 */
export function removeItem(inv: InventoryState, itemId: string, count: number): InventoryResult {
  if (!Number.isInteger(count) || count < 1) return refuse('INVALID_COUNT');
  if (countItem(inv, itemId) < count) return refuse('INVALID_COUNT');
  let left = count;
  for (let i = inv.slots.length - 1; i >= 0 && left > 0; i--) {
    const s = inv.slots[i];
    if (s?.itemId !== itemId) continue;
    const n = Math.min(left, s.count);
    s.count -= n;
    left -= n;
    if (s.count === 0) inv.slots[i] = null;
  }
  return OK;
}

/**
 * Take `count` units out of the stack `instanceId`. Returns what was taken, or a refusal.
 * Taking the whole stack empties its slot.
 */
export function takeFromStack(
  inv: InventoryState,
  instanceId: number,
  count: number,
): { ok: true; itemId: string; count: number } | { ok: false; reason: InventoryRefusal } {
  const slot = findStack(inv, instanceId);
  const s = stackAt(inv, slot);
  if (!s) return { ok: false, reason: 'NO_SUCH_ITEM' };
  if (!Number.isInteger(count) || count < 1 || count > s.count) {
    return { ok: false, reason: 'INVALID_COUNT' };
  }
  s.count -= count;
  if (s.count === 0) inv.slots[slot] = null;
  return { ok: true, itemId: s.itemId, count };
}

function validSlot(inv: InventoryState, slot: number): boolean {
  return Number.isInteger(slot) && slot >= 0 && slot < inv.capacity;
}

/**
 * Move the stack `instanceId` to `toSlot`:
 * - empty slot: it moves;
 * - same item: as many units as fit merge into the target (the rest stay put);
 * - different item: the two stacks swap.
 * Moving a stack onto its own slot is a successful no-op.
 */
export function moveStack(
  inv: InventoryState,
  instanceId: number,
  toSlot: number,
  lookup: ItemLookup,
): InventoryResult {
  const from = findStack(inv, instanceId);
  const source = stackAt(inv, from);
  if (!source) return refuse('NO_SUCH_ITEM');
  if (!validSlot(inv, toSlot)) return refuse('INVALID_SLOT');
  if (from === toSlot) return OK;
  const target = stackAt(inv, toSlot);
  if (target && target.itemId === source.itemId) {
    const rules = lookup(source.itemId);
    if (!rules) return refuse('UNKNOWN_ITEM');
    const n = Math.min(source.count, rules.stackSize - target.count);
    if (n <= 0) {
      // Both full: swapping identical full stacks changes nothing a player can see.
      inv.slots[from] = target;
      inv.slots[toSlot] = source;
      return OK;
    }
    target.count += n;
    source.count -= n;
    if (source.count === 0) inv.slots[from] = null;
    return OK;
  }
  inv.slots[from] = target;
  inv.slots[toSlot] = source;
  return OK;
}

/**
 * Split `count` units off the stack `instanceId` into a new stack in an empty slot: `toSlot`
 * if given (it must be empty), otherwise the first empty slot. `count` must leave at least one
 * unit behind.
 */
export function splitStack(
  inv: InventoryState,
  instanceId: number,
  count: number,
  toSlot: number | undefined,
  nextId: InstanceIdAllocator,
): InventoryResult {
  const from = findStack(inv, instanceId);
  const source = stackAt(inv, from);
  if (!source) return refuse('NO_SUCH_ITEM');
  if (!Number.isInteger(count) || count < 1 || count >= source.count) {
    return refuse('INVALID_COUNT');
  }
  let to: number;
  if (toSlot === undefined) {
    to = inv.slots.indexOf(null);
    if (to === -1) return refuse('INVENTORY_FULL');
  } else {
    if (!validSlot(inv, toSlot)) return refuse('INVALID_SLOT');
    if (inv.slots[toSlot] !== null) return refuse('INVENTORY_FULL');
    to = toSlot;
  }
  source.count -= count;
  inv.slots[to] = { instanceId: nextId(), itemId: source.itemId, count };
  return OK;
}
