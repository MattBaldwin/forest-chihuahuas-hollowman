/**
 * Which enemy each enemy entity is (#49), so a client can give each its own sounds (a Rattler's
 * rattle) before it has a model. Sent whole (`full`) to a joining client, then one entry per
 * spawn. Public: what a creature is shows anyway.
 *
 * Extending: add fields; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /** Enemy entities and their content IDs; `full` replaces what the client knew. */
    ENEMIES: { full: boolean; enemies: { entity: EntityId; enemyId: string }[] };
  }
}
