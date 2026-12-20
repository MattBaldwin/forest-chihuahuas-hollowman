import { ItemType, type ContentRegistry } from '@fch/content';
import type { InventoryChangeReason, InventoryState, SimEvent } from '@fch/protocol';
import { addComponent, addEntity } from 'bitecs';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { SimWorld } from '../systems/types';
import {
  addItem,
  cloneInventory,
  findStack,
  moveStack,
  refuse,
  splitStack,
  stackAt,
  takeFromStack,
  type InstanceIdAllocator,
  type InventoryResult,
  type ItemLookup,
} from './inventory';
import { restore, type ResourcePools } from './resources';

export interface InventoryDeps {
  readonly world: SimWorld;
  readonly c: Components;
  readonly events: EventBus;
  /** The current sim tick (for event stamps). */
  readonly tick: () => number;
  readonly content: ContentRegistry;
  readonly items: ItemLookup;
  readonly pools: ResourcePools;
  readonly nextInstanceId: InstanceIdAllocator;
}

export interface InventoryActions {
  /** Server-side grant (loot, crafting, tests). Returns the units that did not fit. */
  give(eid: number, itemId: string, count: number): number;
  /** A copy of the entity's inventory, or undefined if it has none. */
  get(eid: number): InventoryState | undefined;
  /** Emit `INVENTORY_CHANGED` for a change another feature made (equipping, crafting). */
  announce(eid: number, reason: InventoryChangeReason): void;
  /** A `SYNC` event with the entity's full inventory, not emitted (for join and reconnect). */
  sync(eid: number): SimEvent | undefined;
  readonly intents: IntentHandlers;
}

const isIndex = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1;

/**
 * The authoritative inventory: every change goes through here and is announced with an
 * `INVENTORY_CHANGED` event carrying the full new inventory.
 */
export function createInventoryActions(deps: InventoryDeps): InventoryActions {
  const { c, events, items } = deps;
  const { Inventory } = c;

  /** The event announcing an entity's inventory, addressed to its owning player only. */
  const inventoryEvent = (
    eid: number,
    reason: InventoryChangeReason,
  ): Extract<SimEvent, { type: 'INVENTORY_CHANGED' }> => {
    const owner = c.Player.playerId[eid];
    return {
      type: 'INVENTORY_CHANGED',
      tick: deps.tick(),
      ...(owner === undefined ? {} : { audience: owner }),
      entityId: eid,
      reason,
      inventory: cloneInventory(Inventory.state[eid] as InventoryState),
    };
  };

  const changed = (eid: number, reason: InventoryChangeReason): void => {
    events.emit(inventoryEvent(eid, reason));
  };

  const done = (eid: number, result: InventoryResult, reason: InventoryChangeReason) => {
    if (result.ok) changed(eid, reason);
    return result;
  };

  const inventoryOf = (eid: number): InventoryState | undefined => Inventory.state[eid];

  function spawnWorldItem(at: number, itemId: string, count: number): number {
    const { Kind, Transform, WorldItem } = c;
    const eid = addEntity(deps.world);
    addComponent(deps.world, eid, Kind);
    addComponent(deps.world, eid, Transform);
    addComponent(deps.world, eid, WorldItem);
    Kind.value[eid] = 'ITEM';
    Transform.x[eid] = Transform.x[at] ?? 0;
    Transform.y[eid] = Transform.y[at] ?? 0;
    Transform.z[eid] = Transform.z[at] ?? 0;
    Transform.yaw[eid] = Transform.yaw[at] ?? 0;
    WorldItem.itemId[eid] = itemId;
    WorldItem.count[eid] = count;
    return eid;
  }

  function use(eid: number, inv: InventoryState, instanceId: number): IntentOutcome {
    const stack = stackAt(inv, findStack(inv, instanceId));
    if (!stack) return refuse('NO_SUCH_ITEM');
    const def = deps.content.get(ItemType, stack.itemId);
    if (!def?.use) return refuse('NOT_USABLE');
    // Only players send intents; feeding chihuahuas is a separate intent when it exists.
    if (def.usableBy === 'CHIHUAHUA') return refuse('WRONG_USER');
    let applied = 0;
    for (const effect of def.use.effects) {
      if (effect.kind === 'RESTORE') {
        applied += restore(deps.pools[effect.resource], eid, effect.amount);
      }
    }
    if (applied === 0) return refuse('NO_EFFECT');
    const itemId = stack.itemId;
    if (def.use.consumed) takeFromStack(inv, instanceId, 1);
    events.emit({
      type: 'ITEM_USED',
      tick: deps.tick(),
      entityId: eid,
      itemId,
      consumed: def.use.consumed,
    });
    if (def.use.consumed) changed(eid, 'USED');
    return { ok: true };
  }

  const withInventory =
    <A extends unknown[]>(fn: (eid: number, inv: InventoryState, ...args: A) => IntentOutcome) =>
    (eid: number, ...args: A): IntentOutcome => {
      const inv = inventoryOf(eid);
      return inv ? fn(eid, inv, ...args) : refuse('NOT_IN_GAME');
    };

  const intents: IntentHandlers = {
    MOVE_ITEM: withInventory((eid, inv, intent) => {
      const { itemInstanceId, toSlot } = intent;
      if (!isIndex(itemInstanceId) || !isIndex(toSlot)) return refuse('INVALID_INTENT');
      return done(eid, moveStack(inv, itemInstanceId, toSlot, items), 'MOVED');
    }),

    SPLIT_STACK: withInventory((eid, inv, intent) => {
      const { itemInstanceId, count, toSlot } = intent;
      if (!isIndex(itemInstanceId) || !isCount(count)) return refuse('INVALID_INTENT');
      if (toSlot !== undefined && !isIndex(toSlot)) return refuse('INVALID_INTENT');
      const result = splitStack(inv, itemInstanceId, count, toSlot, deps.nextInstanceId);
      return done(eid, result, 'SPLIT');
    }),

    DROP_ITEM: withInventory((eid, inv, intent) => {
      const { itemInstanceId, count } = intent;
      if (!isIndex(itemInstanceId) || !isCount(count)) return refuse('INVALID_INTENT');
      const taken = takeFromStack(inv, itemInstanceId, count);
      if (!taken.ok) return taken;
      const worldItemId = spawnWorldItem(eid, taken.itemId, taken.count);
      changed(eid, 'DROPPED');
      events.emit({
        type: 'ITEM_DROPPED',
        tick: deps.tick(),
        entityId: eid,
        itemId: taken.itemId,
        count: taken.count,
        worldItemId,
      });
      return { ok: true };
    }),

    USE_ITEM: withInventory((eid, inv, intent) => {
      if (!isIndex(intent.itemInstanceId)) return refuse('INVALID_INTENT');
      return use(eid, inv, intent.itemInstanceId);
    }),
  };

  return {
    give(eid, itemId, count) {
      const inv = inventoryOf(eid);
      if (!inv) throw new Error(`Entity ${eid} has no inventory`);
      const left = addItem(inv, itemId, count, items, deps.nextInstanceId);
      if (left < count) changed(eid, 'ADDED');
      return left;
    },
    get(eid) {
      const inv = inventoryOf(eid);
      return inv && cloneInventory(inv);
    },
    announce(eid, reason) {
      if (inventoryOf(eid)) changed(eid, reason);
    },
    sync(eid) {
      return inventoryOf(eid) ? inventoryEvent(eid, 'SYNC') : undefined;
    },
    intents,
  };
}
