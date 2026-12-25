import { ItemType, type ContentRegistry } from '@fch/content';
import type { InventoryChangeReason, InventoryState, ItemCount, SimEvent } from '@fch/protocol';
import { addComponent, addEntity, hasComponent, removeEntity } from 'bitecs';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { SimWorld } from '../systems/types';
import {
  addItem,
  cloneInventory,
  countItem,
  removeItem,
  roomFor,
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
  /**
   * Take every unit of `items` out of the inventory at once, or nothing if any is short
   * (crafting, #307). Announced with one `reason` event. Returns whether it took them.
   */
  take(eid: number, items: readonly ItemCount[], reason: InventoryChangeReason): boolean;
  /** Emit `INVENTORY_CHANGED` for a change another feature made (equipping, crafting). */
  announce(eid: number, reason: InventoryChangeReason): void;
  /** A `SYNC` event with the entity's full inventory, not emitted (for join and reconnect). */
  sync(eid: number): SimEvent | undefined;
  /**
   * Server-side grant of several items at once (gathering, #34), announced with one `ADDED`
   * event. Whatever does not fit is dropped on the ground at the entity's feet as world items.
   */
  grant(eid: number, items: readonly ItemCount[]): GrantResult;
  /** How many units of `itemId` fit in the entity's inventory now. */
  roomFor(eid: number, itemId: string): number;
  /**
   * Move up to all of world item `worldItem` into the entity's inventory (#34); the world item
   * shrinks, or is removed once empty. Returns the units taken (0 if none fit).
   */
  pickUp(eid: number, worldItem: number): number;
  /** Whether `eid` is an item lying in the world. */
  isWorldItem(eid: number): boolean;
  /**
   * Take everything out of the entity's inventory (a player who bled out, #42), announced with
   * one event of `reason`. Returns what it held.
   */
  empty(eid: number, reason: InventoryChangeReason): ItemCount[];
  /**
   * Put `count` of `itemId` on the ground at `at` (loot, #37), rotting away on `despawnTick` if
   * given. Returns the world item's entity id.
   */
  spawnAt(at: WorldSpot, itemId: string, count: number, despawnTick?: number): number;
  /** Remove a world item (it rotted away). No-op for anything else. */
  despawn(worldItem: number): void;
  readonly intents: IntentHandlers;
}

/** A place on the ground, metres, facing `yaw`. */
export interface WorldSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** What a grant put in the inventory and what it had to drop. */
export interface GrantResult {
  added: ItemCount[];
  dropped: ItemCount[];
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
    const { Transform } = c;
    return spawnItemAt(
      {
        x: Transform.x[at] ?? 0,
        y: Transform.y[at] ?? 0,
        z: Transform.z[at] ?? 0,
        yaw: Transform.yaw[at] ?? 0,
      },
      itemId,
      count,
    );
  }

  function spawnItemAt(at: WorldSpot, itemId: string, count: number, despawnTick?: number) {
    const { Kind, Transform, WorldItem } = c;
    const eid = addEntity(deps.world);
    addComponent(deps.world, eid, Kind);
    addComponent(deps.world, eid, Transform);
    addComponent(deps.world, eid, WorldItem);
    Kind.value[eid] = 'ITEM';
    Transform.x[eid] = at.x;
    Transform.y[eid] = at.y;
    Transform.z[eid] = at.z;
    Transform.yaw[eid] = at.yaw;
    WorldItem.itemId[eid] = itemId;
    WorldItem.count[eid] = count;
    WorldItem.despawnTick[eid] = despawnTick;
    return eid;
  }

  function despawnWorldItem(eid: number): void {
    const { Kind, Transform, WorldItem } = c;
    for (const store of [Kind, Transform, WorldItem]) {
      for (const field of Object.values(store) as unknown[][]) field[eid] = undefined;
    }
    removeEntity(deps.world, eid);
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
    take(eid, wanted, reason) {
      const inv = inventoryOf(eid);
      if (!inv) return false;
      const need = new Map<string, number>();
      for (const { itemId, count } of wanted) need.set(itemId, (need.get(itemId) ?? 0) + count);
      for (const [itemId, count] of need) if (countItem(inv, itemId) < count) return false;
      for (const [itemId, count] of need) {
        if (!removeItem(inv, itemId, count).ok)
          throw new Error(`take: ${itemId} vanished mid-take`);
      }
      if (need.size > 0) changed(eid, reason);
      return true;
    },
    announce(eid, reason) {
      if (inventoryOf(eid)) changed(eid, reason);
    },
    sync(eid) {
      return inventoryOf(eid) ? inventoryEvent(eid, 'SYNC') : undefined;
    },
    grant(eid, list) {
      const inv = inventoryOf(eid);
      if (!inv) throw new Error(`Entity ${eid} has no inventory`);
      const added: ItemCount[] = [];
      const dropped: ItemCount[] = [];
      for (const { itemId, count } of list) {
        if (!(count > 0)) continue;
        const left = addItem(inv, itemId, count, items, deps.nextInstanceId);
        if (left < count) added.push({ itemId, count: count - left });
        if (left > 0) {
          const worldItemId = spawnWorldItem(eid, itemId, left);
          dropped.push({ itemId, count: left });
          events.emit({
            type: 'ITEM_DROPPED',
            tick: deps.tick(),
            entityId: eid,
            itemId,
            count: left,
            worldItemId,
          });
        }
      }
      if (added.length > 0) changed(eid, 'ADDED');
      return { added, dropped };
    },
    roomFor(eid, itemId) {
      const inv = inventoryOf(eid);
      return inv ? roomFor(inv, itemId, items) : 0;
    },
    pickUp(eid, worldItem) {
      const inv = inventoryOf(eid);
      const { WorldItem } = c;
      if (!inv || !hasComponent(deps.world, worldItem, WorldItem)) return 0;
      const itemId = WorldItem.itemId[worldItem] as string;
      const count = WorldItem.count[worldItem] as number;
      const left = addItem(inv, itemId, count, items, deps.nextInstanceId);
      const taken = count - left;
      if (taken <= 0) return 0;
      if (left > 0) WorldItem.count[worldItem] = left;
      else despawnWorldItem(worldItem);
      changed(eid, 'ADDED');
      return taken;
    },
    isWorldItem: (eid) => hasComponent(deps.world, eid, c.WorldItem),
    empty(eid, reason) {
      const inv = inventoryOf(eid);
      if (!inv) return [];
      const out: ItemCount[] = [];
      inv.slots.forEach((stack, i) => {
        if (!stack) return;
        out.push({ itemId: stack.itemId, count: stack.count });
        inv.slots[i] = null;
      });
      if (out.length > 0) changed(eid, reason);
      return out;
    },
    spawnAt: spawnItemAt,
    despawn(eid) {
      if (hasComponent(deps.world, eid, c.WorldItem)) despawnWorldItem(eid);
    },
    intents,
  };
}
