import type { Components } from '../components';
import type { EventBus } from '../events';
import type { InteractionProvider } from '../interaction/interaction';
import type { InventoryActions } from '../inventory/actions';

export interface WorldItemPickupDeps {
  readonly c: Components;
  readonly events: EventBus;
  readonly tick: () => number;
  readonly inventory: InventoryActions;
  /** Seconds to pick something up. */
  readonly seconds: number;
}

/** How big an item on the ground is, for reach. */
export const WORLD_ITEM_RADIUS = 0.25;

/**
 * Items lying in the world (drops, gathering overflow) as an interaction provider (#34): a short
 * channel, then as much as fits goes into the inventory.
 */
export function createWorldItemPickup(deps: WorldItemPickupDeps): InteractionProvider {
  const { c, inventory } = deps;
  return {
    kind: 'WORLD_ITEM',
    locate(id) {
      if (!inventory.isWorldItem(id)) return null;
      return {
        x: c.Transform.x[id] ?? 0,
        y: c.Transform.y[id] ?? 0,
        z: c.Transform.z[id] ?? 0,
        radius: WORLD_ITEM_RADIUS,
      };
    },
    begin(eid, id) {
      const itemId = c.WorldItem.itemId[id] as string;
      if (inventory.roomFor(eid, itemId) <= 0) return { ok: false, reason: 'INVENTORY_FULL' };
      return { ok: true, seconds: deps.seconds };
    },
    blocked(id) {
      return inventory.isWorldItem(id) ? null : 'NO_TARGET';
    },
    complete(eid, id) {
      const itemId = c.WorldItem.itemId[id] as string;
      const count = inventory.pickUp(eid, id);
      if (count <= 0) return;
      deps.events.emit({
        type: 'ITEM_PICKED_UP',
        tick: deps.tick(),
        entityId: eid,
        worldItemId: id,
        itemId,
        count,
      });
    },
  };
}
