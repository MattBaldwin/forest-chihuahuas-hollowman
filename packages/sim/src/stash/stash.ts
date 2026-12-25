/**
 * The shared camp stash (#38): one container at camp that every player in the room uses.
 *
 * It is an entity with a `Transform` and an `Inventory`, like a player's pack, so sim systems
 * can find and query it (Snot Meat will steal from it later). It has no `Kind`, so it is not in
 * snapshots: clients learn where it is and what it holds from the public `STASH_CHANGED` event.
 *
 * Rules:
 * - Opening it is a short interaction channel (kind `STASH`), so it shares reach, facing and
 *   interruptions with every other interaction. Completing it sends the player `STASH_OPENED`.
 * - Depositing, withdrawing and rearranging are intents, each checked against the stash's reach
 *   (with the channel's slack) and applied whole or not at all (`transferStack`). Intents apply
 *   one at a time on the one authority, and address stacks by instance id, so two players acting
 *   at once can never both take the same stack: the second finds it gone (`NO_SUCH_ITEM`).
 * - Every change is announced to everyone with the stash's full contents, and the acting
 *   player's pack change is announced to them, in the same tick.
 */
import type { InventoryState, SimEvent, StashChangeReason, StashPosition } from '@fch/protocol';
import { addComponent, addEntity } from 'bitecs';
import type { Components } from '../components';
import type { EventBus } from '../events';
import type { InteractionProvider } from '../interaction/interaction';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { InventoryActions } from '../inventory/actions';
import {
  addItem,
  cloneInventory,
  countItem,
  createInventory,
  moveStack,
  removeItem,
  type InstanceIdAllocator,
  type ItemLookup,
} from '../inventory/inventory';
import { transferStack } from '../inventory/transfer';
import type { SimWorld } from '../systems/types';
import type { StashConfig } from './config';

export interface StashDeps {
  readonly world: SimWorld;
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  readonly items: ItemLookup;
  readonly nextInstanceId: InstanceIdAllocator;
  readonly inventory: InventoryActions;
  readonly config: StashConfig;
  /** How far past the stash's edge a player may stand to use it (reach plus slack, metres). */
  readonly reach: number;
  /** Ground height at (x, z), for where the stash stands. */
  readonly groundAt: (x: number, z: number) => number;
}

export interface CampStash {
  /** The stash's entity id (also its interaction target id). */
  readonly id: number;
  readonly position: StashPosition;
  /** A copy of what it holds. */
  get(): InventoryState;
  /** Units of `itemId` in it (for systems: thieves, crafting from storage). */
  count(itemId: string): number;
  /**
   * Take exactly `count` units of `itemId` out (a sim system, not a player: a thief). All or
   * nothing; returns whether it took them. Announced as `REMOVED`.
   */
  take(itemId: string, count: number): boolean;
  /**
   * Put `count` units of `itemId` in (a sim action, not a player: a test start or a loaded save),
   * stacked as a deposit would be. Returns the units that did not fit. Announced as `ADDED`.
   */
  put(itemId: string, count: number): number;
  /** The whole stash as a `STASH_CHANGED` `SYNC` event (join, reconnect, reload), not emitted. */
  sync(): SimEvent;
  readonly provider: InteractionProvider;
  readonly intents: IntentHandlers;
}

const refuse = (reason: string): IntentOutcome => ({ ok: false, reason });
const isIndex = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 1;

export function createCampStash(deps: StashDeps): CampStash {
  const { c, config, items } = deps;
  const id = addEntity(deps.world);
  addComponent(deps.world, id, c.Transform);
  addComponent(deps.world, id, c.Inventory);
  const position: StashPosition = {
    x: config.x,
    y: deps.groundAt(config.x, config.z),
    z: config.z,
  };
  c.Transform.x[id] = position.x;
  c.Transform.y[id] = position.y;
  c.Transform.z[id] = position.z;
  c.Transform.yaw[id] = 0;
  c.Inventory.state[id] = createInventory(config.slots);
  const stash = (): InventoryState => c.Inventory.state[id] as InventoryState;

  const changedEvent = (reason: StashChangeReason, by?: number): SimEvent => ({
    type: 'STASH_CHANGED',
    tick: deps.tick(),
    entityId: id,
    reason,
    ...(by === undefined ? {} : { by }),
    position: { ...position },
    radius: config.radius,
    inventory: cloneInventory(stash()),
  });

  /** Horizontal distance from `eid` to the stash's edge. */
  const gap = (eid: number): number =>
    Math.hypot((c.Transform.x[eid] ?? 0) - position.x, (c.Transform.z[eid] ?? 0) - position.z) -
    config.radius;

  /** Checks shared by every player action on the stash. */
  function guard(eid: number): IntentOutcome | null {
    const pack = c.Inventory.state[eid];
    if (!pack) return refuse('NOT_IN_GAME');
    if (gap(eid) > deps.reach) return refuse('OUT_OF_REACH');
    return null;
  }

  function transfer(
    eid: number,
    intent: { itemInstanceId?: unknown; count?: unknown; toSlot?: unknown },
    direction: 'DEPOSIT' | 'WITHDRAW',
  ): IntentOutcome {
    const { itemInstanceId, count, toSlot } = intent;
    if (!isIndex(itemInstanceId) || !isCount(count)) return refuse('INVALID_INTENT');
    if (toSlot !== undefined && !isIndex(toSlot)) return refuse('INVALID_INTENT');
    const blocked = guard(eid);
    if (blocked) return blocked;
    const pack = c.Inventory.state[eid] as InventoryState;
    const [from, to, full] =
      direction === 'DEPOSIT'
        ? ([pack, stash(), 'STASH_FULL'] as const)
        : ([stash(), pack, 'INVENTORY_FULL'] as const);
    const result = transferStack(
      from,
      itemInstanceId,
      count,
      to,
      toSlot,
      items,
      deps.nextInstanceId,
      full,
    );
    if (!result.ok) return result;
    deps.inventory.announce(eid, direction === 'DEPOSIT' ? 'DEPOSITED' : 'WITHDRAWN');
    deps.events.emit(changedEvent(direction === 'DEPOSIT' ? 'DEPOSITED' : 'WITHDRAWN', eid));
    return { ok: true };
  }

  const provider: InteractionProvider = {
    kind: 'STASH',
    locate: (target) => (target === id ? { ...position, radius: config.radius } : null),
    begin: () => ({ ok: true, seconds: config.openSeconds }),
    blocked: () => null,
    complete(eid) {
      const owner = c.Player.playerId[eid];
      deps.events.emit({
        type: 'STASH_OPENED',
        tick: deps.tick(),
        ...(owner === undefined ? {} : { audience: owner }),
        entityId: eid,
        stashId: id,
      });
    },
  };

  const intents: IntentHandlers = {
    STASH_DEPOSIT: (eid, intent) => transfer(eid, intent, 'DEPOSIT'),
    STASH_WITHDRAW: (eid, intent) => transfer(eid, intent, 'WITHDRAW'),
    STASH_MOVE(eid, intent) {
      const { itemInstanceId, toSlot } = intent;
      if (!isIndex(itemInstanceId) || !isIndex(toSlot)) return refuse('INVALID_INTENT');
      const blocked = guard(eid);
      if (blocked) return blocked;
      const result = moveStack(stash(), itemInstanceId, toSlot, items);
      if (!result.ok) return result;
      deps.events.emit(changedEvent('MOVED', eid));
      return { ok: true };
    },
  };

  return {
    id,
    position,
    get: () => cloneInventory(stash()),
    count: (itemId) => countItem(stash(), itemId),
    take(itemId, count) {
      if (!removeItem(stash(), itemId, count).ok) return false;
      deps.events.emit(changedEvent('REMOVED'));
      return true;
    },
    put(itemId, count) {
      const left = addItem(stash(), itemId, count, items, deps.nextInstanceId);
      if (left < count) deps.events.emit(changedEvent('ADDED'));
      return left;
    },
    sync: () => changedEvent('SYNC'),
    provider,
    intents,
  };
}
