import type { EntityId, EntityState } from '@fch/protocol';
import type { ClientGameState } from '../../../state/game-store';
import { groundDistance } from '../../../comms/ping-aim';
import { secondsLeft, timeLeft } from '../../../scenes/downed/status-markers';

/** At most this many rows at the top (#296 round 10); the most urgent first. */
export const MAX_DOWNED_ROWS = 3;

/**
 * Under this many seconds a teammate's row is urgent (#296 round 12, F): its time turns a strong
 * red, larger and steady, so the player sees who to reach first; its arc and their rings too.
 */
export { URGENT_SECONDS } from '../../../scenes/downed/status-markers';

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

/** How many teammates (not the local player) are down, all of them, not only the rows shown. */
export function downedTeammates(
  entities: Readonly<Record<EntityId, EntityState>>,
  localEntityId: EntityId | null,
): number {
  let n = 0;
  for (const [key, e] of Object.entries(entities)) {
    if (e.player?.downed && Number(key) !== localEntityId) n++;
  }
  return n;
}

/** Whether anyone, the local player included, is down. */
export function anyoneDown(s: ClientGameState): boolean {
  for (const id in s.entities) if (s.entities[id]!.player?.downed) return true;
  return false;
}

const NOBODY: Readonly<Record<EntityId, EntityState>> = Object.freeze({});

/**
 * The tick and the entities, for the downed rows and card, only while someone is down; a
 * constant otherwise, so the overlay does not re-render on every snapshot (#393, React #185).
 */
export const selectDownedTick = (s: ClientGameState): number => (anyoneDown(s) ? s.tick : 0);
export const selectDownedEntities = (
  s: ClientGameState,
): Readonly<Record<EntityId, EntityState>> => (anyoneDown(s) ? s.entities : NOBODY);
