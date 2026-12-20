/**
 * Equipment rules, as pure functions over `EquipmentState` and the wearer's `InventoryState`
 * (the shapes clients receive). Equipping takes one unit out of an inventory stack; whatever it
 * displaces goes back to the inventory. Both changes happen together or not at all.
 */
import { isPlayerEquipSlot, type EquipSlot, type UsableBy } from '@fch/content';
import {
  PLAYER_EQUIPMENT_SLOTS,
  type EquipmentRefusal,
  type EquipmentState,
  type InventoryState,
  type ItemStackState,
  type PlayerEquipmentSlot,
} from '@fch/protocol';
import {
  cloneInventory,
  findStack,
  stackAt,
  takeFromStack,
  type InstanceIdAllocator,
  type ItemRules,
} from '../inventory/inventory';

/** Which item `equipSlot` kind each physical player slot takes. */
export const PLAYER_SLOT_KINDS: Readonly<Record<PlayerEquipmentSlot, EquipSlot>> = {
  HEAD: 'HEAD',
  BODY: 'BODY',
  HANDS: 'HANDS',
  FEET: 'FEET',
  MAIN_HAND: 'MAIN_HAND',
  OFF_HAND: 'OFF_HAND',
  TRINKET_1: 'TRINKET',
  TRINKET_2: 'TRINKET',
};

/** What the equipment rules need to know about an item definition. */
export interface GearRules extends ItemRules {
  readonly equipSlot?: EquipSlot | undefined;
  readonly usableBy: UsableBy;
  readonly twoHanded: boolean;
}

export type GearLookup = (itemId: string) => GearRules | undefined;

export type EquipmentResult = { ok: true } | { ok: false; reason: EquipmentRefusal };

const OK: EquipmentResult = { ok: true };
export const refuseEquip = (reason: EquipmentRefusal): EquipmentResult => ({ ok: false, reason });

export function createEquipment(): EquipmentState {
  const eq = {} as EquipmentState;
  for (const slot of PLAYER_EQUIPMENT_SLOTS) eq[slot] = null;
  return eq;
}

/** A deep copy, safe to hand to events and callers. */
export function cloneEquipment(eq: EquipmentState): EquipmentState {
  const out = {} as EquipmentState;
  for (const slot of PLAYER_EQUIPMENT_SLOTS) {
    const s = eq[slot];
    out[slot] = s ? { ...s } : null;
  }
  return out;
}

/**
 * Resolve an untrusted slot name. Own keys only, so `__proto__`, `toString` or `constructor`
 * resolve to nothing rather than a prototype member.
 */
export function parseSlot(value: unknown): PlayerEquipmentSlot | undefined {
  return typeof value === 'string' && Object.hasOwn(PLAYER_SLOT_KINDS, value)
    ? (value as PlayerEquipmentSlot)
    : undefined;
}

/**
 * Put a single-unit stack back into the inventory: onto a stack of the same item with room
 * (the returned stack's id ends), otherwise into the first empty slot keeping its id.
 * Returns false (and changes nothing) when there is no room.
 */
function returnStack(inv: InventoryState, stack: ItemStackState, lookup: GearLookup): boolean {
  const rules = lookup(stack.itemId);
  if (rules) {
    const target = inv.slots.find((s) => s?.itemId === stack.itemId && s.count < rules.stackSize);
    if (target) {
      target.count += stack.count;
      return true;
    }
  }
  const empty = inv.slots.indexOf(null);
  if (empty === -1) return false;
  inv.slots[empty] = { ...stack };
  return true;
}

/** Copy `from` into `to` in place (the component keeps its object). */
function commit(inv: InventoryState, next: InventoryState): void {
  inv.slots.splice(0, inv.slots.length, ...next.slots);
}

/**
 * Equip one unit of the inventory stack `instanceId` into `slot`.
 * - The item must be gear for players whose slot kind matches `slot`.
 * - A two-handed item also clears `OFF_HAND`; equipping `OFF_HAND` while a two-handed item is in
 *   `MAIN_HAND` takes that item off.
 * - Displaced items go back to the inventory; if they do not all fit, nothing changes
 *   (`INVENTORY_FULL`). Taking the last unit of a stack frees its slot first, so a plain swap
 *   always works.
 */
export function equipItem(
  inv: InventoryState,
  eq: EquipmentState,
  instanceId: number,
  slot: PlayerEquipmentSlot,
  lookup: GearLookup,
  nextId: InstanceIdAllocator,
): EquipmentResult {
  const stack = stackAt(inv, findStack(inv, instanceId));
  if (!stack) return refuseEquip('NO_SUCH_ITEM');
  const def = lookup(stack.itemId);
  if (!def) return refuseEquip('UNKNOWN_ITEM');
  if (def.equipSlot === undefined) return refuseEquip('NOT_EQUIPPABLE');
  if (!isPlayerEquipSlot(def.equipSlot) || def.usableBy === 'CHIHUAHUA') {
    return refuseEquip('WRONG_USER');
  }
  if (PLAYER_SLOT_KINDS[slot] !== def.equipSlot) return refuseEquip('WRONG_SLOT');

  const cleared: PlayerEquipmentSlot[] = [slot];
  if (def.twoHanded) cleared.push('OFF_HAND');
  const main = eq.MAIN_HAND;
  if (slot === 'OFF_HAND' && main && lookup(main.itemId)?.twoHanded) cleared.push('MAIN_HAND');

  const next = cloneInventory(inv);
  const whole = stack.count === 1;
  const taken = takeFromStack(next, instanceId, 1);
  if (!taken.ok) return refuseEquip('NO_SUCH_ITEM');
  for (const s of cleared) {
    const off = eq[s];
    if (off && !returnStack(next, off, lookup)) return refuseEquip('INVENTORY_FULL');
  }

  commit(inv, next);
  for (const s of cleared) eq[s] = null;
  eq[slot] = { instanceId: whole ? instanceId : nextId(), itemId: stack.itemId, count: 1 };
  return OK;
}

/** Move the item in `slot` back to the inventory. */
export function unequipItem(
  inv: InventoryState,
  eq: EquipmentState,
  slot: PlayerEquipmentSlot,
  lookup: GearLookup,
): EquipmentResult {
  const stack = eq[slot];
  if (!stack) return refuseEquip('SLOT_EMPTY');
  if (!returnStack(inv, stack, lookup)) return refuseEquip('INVENTORY_FULL');
  eq[slot] = null;
  return OK;
}
