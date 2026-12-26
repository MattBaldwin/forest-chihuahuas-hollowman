/**
 * Stamina (#337): the event that tells a player they are too tired to act. Stamina itself
 * travels in the snapshot (`PlayerState.stamina`); being exhausted (run dry: no sprinting,
 * blocking, attacking or dodging until it refills) is the sim's own bookkeeping, which only the
 * rare exact `MOTION` carried, so the HUD hears of it here the moment it changes.
 *
 * Extending: add fields and events; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

declare module './messages' {
  interface SimEventPayloads {
    /** `entityId`'s player became too tired, or recovered. Private: `audience` is the player. */
    EXHAUSTION_CHANGED: { entityId: EntityId; exhausted: boolean };
  }
}
