/**
 * Rushes (#482). A creature that starts to run at someone screams as it goes: this public event
 * lets clients play its `rush` sound (content: the enemy's `sounds.rush`) from where it starts.
 * The first of a pack screams at once, the rest answer a moment later; a creature screams at most
 * once in a while, however often it takes up the chase. A client stops a creature's scream when
 * it is defeated or staggered (`ENTITY_DEFEATED`, `ENTITY_STAGGERED`).
 *
 * Extending: add fields; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /**
     * Enemy `entityId` (an `enemyId`) started to rush `targetId` from `position`. `answer`: it
     * answers another that rushed just before it (a pack), rather than leading.
     */
    RUSH_STARTED: {
      entityId: EntityId;
      enemyId: string;
      position: { x: number; z: number };
      answer: boolean;
      targetId: EntityId | null;
    };
    /**
     * `entityId` stepped out of the firelight, and the night is about to come for them: the
     * forest falls quiet for `seconds` before the first of them runs (#482). Once a step-out, and
     * not again for a while.
     */
    RUSH_HUSHED: { entityId: EntityId; seconds: number };
  }
}
