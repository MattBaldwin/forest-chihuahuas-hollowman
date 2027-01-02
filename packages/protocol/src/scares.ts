/**
 * Staged scares (#491). A real enemy is put where a player will come on it (`SCARE_STARTED`, sent
 * when it is put there, for tests and the Scare Director; no client shows it) and later bursts out
 * and runs at them (`SCARE_BURST`). Each scare's definition is `scare.*` content.
 *
 * Extending: add fields; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /** Scare `scareId` put enemy `entityId` at `position` to wait for player `playerId`. */
    SCARE_STARTED: {
      scareId: string;
      entityId: EntityId;
      playerId: EntityId;
      position: { x: number; z: number };
    };
    /** The enemy of scare `scareId` burst out at player `playerId`, `distance` metres away. */
    SCARE_BURST: {
      scareId: string;
      entityId: EntityId;
      playerId: EntityId;
      distance: number;
    };
  }
}

export {};
