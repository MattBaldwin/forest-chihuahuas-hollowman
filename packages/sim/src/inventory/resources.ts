import type { RestorableResource } from '@fch/content';
import type { Components } from '../components';

/**
 * A refillable pool on an entity (stamina, health, light charge). Used items restore pools
 * through this interface, so item effects stay data: a new pool is one entry here, never a
 * branch on an item ID.
 */
export interface ResourcePool {
  /** Whether the entity has this pool at all. */
  has(eid: number): boolean;
  current(eid: number): number;
  max(eid: number): number;
  set(eid: number, value: number): void;
}

export type ResourcePools = Partial<Record<RestorableResource, ResourcePool>>;

/**
 * The pools the sim has today. Issues that add a pool (health with combat) add an entry here;
 * until then, effects on that pool do nothing. `LIGHT_CHARGE` comes from the light model (#32,
 * `LightActions.chargePool`), which announces each refill, so the sim adds it alongside these.
 */
export function createResourcePools(c: Components): ResourcePools {
  const { Stamina } = c;
  return {
    STAMINA: {
      has: (eid) => Stamina.max[eid] !== undefined,
      current: (eid) => Stamina.current[eid] ?? 0,
      max: (eid) => Stamina.max[eid] ?? 0,
      set: (eid, value) => {
        Stamina.current[eid] = value;
      },
    },
  };
}

/**
 * Add `amount` to a pool, clamped to its max. Returns how much was actually added
 * (0 if the entity has no such pool or it is already full).
 */
export function restore(pool: ResourcePool | undefined, eid: number, amount: number): number {
  if (!pool?.has(eid)) return 0;
  const current = pool.current(eid);
  const added = Math.max(0, Math.min(amount, pool.max(eid) - current));
  if (added > 0) pool.set(eid, current + added);
  return added;
}
