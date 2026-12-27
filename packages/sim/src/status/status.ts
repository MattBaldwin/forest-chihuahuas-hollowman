import type { StatusEffect } from '@fch/protocol';
import type { Components } from '../components';

/**
 * Status effects (#48): timed states on an entity, by name (`@fch/protocol` STATUS_EFFECTS).
 * Systems read a status, never who set it or why; content says which statuses matter to it (an
 * enemy's `ai.heldBy`, its `disguise.droppedBy`). Applying a status that is already on extends it
 * to the later end; it lapses by itself, on the tick its time runs out.
 */
export interface Statuses {
  /** Put `status` on `eid` for `seconds` from now (keeps a later end if one is set). */
  apply(eid: number, status: StatusEffect, seconds: number): void;
  /** Whether `eid` has `status` this tick. */
  has(eid: number, status: StatusEffect): boolean;
  /** Whether `eid` has any of `statuses` this tick. */
  any(eid: number, statuses: readonly StatusEffect[]): boolean;
  /** Take every status off (the entity left the sim). */
  clear(eid: number): void;
}

export function createStatuses(c: Components, tick: () => number, dt: number): Statuses {
  const until = c.Statuses.until;
  const has = (eid: number, status: StatusEffect) => (until[eid]?.get(status) ?? -1) > tick();
  return {
    apply(eid, status, seconds) {
      const end = tick() + Math.max(1, Math.round(seconds / dt));
      const map = (until[eid] ??= new Map());
      map.set(status, Math.max(end, map.get(status) ?? -1));
    },
    has,
    any: (eid, statuses) => statuses.some((s) => has(eid, s)),
    clear(eid) {
      until[eid] = undefined;
    },
  };
}
