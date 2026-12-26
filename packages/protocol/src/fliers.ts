/**
 * Fliers (#47: Needle Crows). Public: a crow dropping out of the canopy is seen by everyone near.
 *
 * Extending: add fields; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /**
     * Flier `entityId` dropped from (`x`, `y`, `z`) at `targetId`. Scare-eligible (`scare`): the
     * Scare Director (#76) may play a stinger or count it towards the target's tension.
     */
    ENEMY_DIVED: {
      entityId: EntityId;
      targetId: EntityId;
      x: number;
      y: number;
      z: number;
      scare: true;
    };
  }
}
