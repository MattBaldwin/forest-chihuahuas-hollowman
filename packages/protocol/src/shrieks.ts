/**
 * Shrieks (#49: Rattlers). The sim decides who hears one; this public event lets clients play it
 * and, once the Dread meter exists (bible → Dread), raise each listed player's Dread by `dread`.
 *
 * Extending: add fields; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /**
     * Enemy `entityId` shrieked at `targetId` from (`x`, `y`, `z`). Every calm enemy of its
     * faction within `radius` (`alerted`) gives chase, and each player in `heardBy` (within
     * `radius`) is frightened by `dread` (0–1, the Dread meter's hook).
     */
    ENEMY_SHRIEKED: {
      entityId: EntityId;
      targetId: EntityId;
      x: number;
      y: number;
      z: number;
      radius: number;
      dread: number;
      alerted: EntityId[];
      heardBy: EntityId[];
    };
  }
}
