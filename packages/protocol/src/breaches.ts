/**
 * The strong kind in the firelight (#482). A creature whose kind carries `entersFirelight` may,
 * rarely, break the campfire rule: this public event tells clients each step of it, with where it
 * stands, so a client can cue it (sound, an arrow at the screen's edge) even with its back to the
 * player's view.
 *
 * Extending: add fields; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

export const FIRELIGHT_BREACH_STAGES = ['ANNOUNCED', 'ENTERED', 'LEFT'] as const;
export type FirelightBreachStage = (typeof FIRELIGHT_BREACH_STAGES)[number];

declare module './messages' {
  interface SimEventPayloads {
    /**
     * Enemy `entityId` (an `enemyId`), at `position`:
     * - `ANNOUNCED`: it stands at the edge of the light facing `targetId`, and comes in after
     *   `inMs`;
     * - `ENTERED`: it is in the light now;
     * - `LEFT`: it is out again (or was stopped: defeated, the fire out, dawn).
     */
    FIRELIGHT_BREACH: {
      entityId: EntityId;
      enemyId: string;
      stage: FirelightBreachStage;
      position: { x: number; z: number };
      targetId: EntityId | null;
      inMs?: number;
    };
  }
}
