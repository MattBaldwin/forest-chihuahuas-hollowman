/**
 * The game-state side of touch melee aim assist (#219): the local player's position and reach
 * and the hostiles around them, as the authority last sent them.
 */
import { gameStore } from '../../state/game-store';
import { DEFAULT_ASSIST, meleeAssistYaw } from './aim-assist';

/**
 * The yaw a touch melee attack should take from where the local player stands, or NaN. `stepIn`:
 * how far the attack may step in (m), so what it can close in on counts too (#310).
 */
export function touchMeleeAssist(lookYaw: number, stepIn = 0): number {
  const { localEntityId, entities, stats } = gameStore.getState();
  if (localEntityId === null) return Number.NaN;
  const me = entities[localEntityId]?.transform;
  if (!me) return Number.NaN;
  const reach = stats?.REACH ?? DEFAULT_ASSIST.defaultReach;
  return meleeAssistYaw(me.x, me.z, lookYaw, entities, localEntityId, reach + stepIn);
}
