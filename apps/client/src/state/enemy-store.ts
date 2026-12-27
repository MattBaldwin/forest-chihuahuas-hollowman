/**
 * Which enemy each enemy entity is (#49), from the authority's `ENEMIES` events. Snapshots only
 * say an entity is an enemy; this tells the client which, so each type can have its own sounds
 * (a Rattler's rattle) before it has a model. Display only: it decides nothing.
 */
import type { EntityId, SimEvent } from '@fch/protocol';
import { onGameEvents } from './game-store';

let known = new Map<EntityId, string>();
let version = 0;

/** Bumped whenever what is known changes, so readers can tell without comparing. */
export function enemyStoreVersion(): number {
  return version;
}

/** The content ID of enemy `entity`, once the authority has said. */
export function enemyIdOf(entity: EntityId): string | undefined {
  return known.get(entity);
}

/** Apply the authority's events (exported for tests; installed on the game store below). */
export function receiveEnemyEvents(events: readonly SimEvent[]): void {
  for (const e of events) {
    if (e.type !== 'ENEMIES') continue;
    if (e.full) known = new Map();
    for (const { entity, enemyId } of e.enemies) known.set(entity, enemyId);
    version++;
  }
}

/** Forget every enemy (leaving a game). */
export function resetEnemyState(): void {
  known = new Map();
  version++;
}

onGameEvents(receiveEnemyEvents);
