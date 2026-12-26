import type { EntityId, EntityState } from '@fch/protocol';
import { groundDistance } from '../../../comms/ping-aim';
import { secondsLeft, timeLeft } from '../../../scenes/downed/status-markers';

/** At most this many rows at the top (#296 round 10); the most urgent first. */
export const MAX_DOWNED_ROWS = 3;

/** One downed teammate's row at the top of the screen (#296 round 10). */
export interface DownedRow {
  entityId: EntityId;
  name: string;
  /** Whole seconds left before they bleed out. */
  seconds: number;
  /** What is left of their time, 1 to 0, as their marker's ring shows it. */
  left: number;
  /** Metres from the local player along the ground, or null before the local player appears. */
  metres: number | null;
}

/**
 * The rows for every downed teammate (not the local player, who has their own card): who, how
 * long and how far, the least time left first, at most `MAX_DOWNED_ROWS`. The marker on each body
 * carries no words: these do.
 */
export function downedRows(
  entities: Readonly<Record<EntityId, EntityState>>,
  localEntityId: EntityId | null,
  tick: number,
): DownedRow[] {
  const me = localEntityId === null ? undefined : entities[localEntityId]?.transform;
  const rows: DownedRow[] = [];
  for (const [key, e] of Object.entries(entities)) {
    const id = Number(key);
    const down = e.player?.downed;
    if (!down || id === localEntityId) continue;
    rows.push({
      entityId: id,
      name: e.player!.displayName,
      seconds: secondsLeft(down.bleedOutEndsTick, tick),
      left: timeLeft(down, tick),
      metres: me && e.transform ? Math.round(groundDistance(me, e.transform)) : null,
    });
  }
  rows.sort((a, b) => a.seconds - b.seconds || a.entityId - b.entityId);
  return rows.slice(0, MAX_DOWNED_ROWS);
}
