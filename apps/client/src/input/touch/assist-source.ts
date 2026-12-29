/**
 * The game-state side of touch melee aim assist (#219): the local player's position and reach
 * and the hostiles around them, as the authority last sent them.
 */
import { gameStore } from '../../state/game-store';
import { DEFAULT_ASSIST, foeAtHandYaw, meleeAssistYaw } from './aim-assist';

/**
 * The yaw a touch melee attack should take from where the local player stands, or NaN. `stepIn`:
 * how far the attack may step in (m), so what it can close in on counts too (#310). `stickYaw`: the
 * way the stick is pushed, NaN at rest. `blowYaw`: the way the blow it follows on goes, or NaN.
 */
export function touchMeleeAssist(
  lookYaw: number,
  stepIn = 0,
  stickYaw = Number.NaN,
  blowYaw = Number.NaN,
): number {
  const { localEntityId, entities, stats } = gameStore.getState();
  if (localEntityId === null) return Number.NaN;
  const me = entities[localEntityId]?.transform;
  if (!me) return Number.NaN;
  const atHand = foeAtHandYaw(me.x, me.z, lookYaw, stickYaw, entities, localEntityId, blowYaw);
  if (Number.isFinite(atHand)) return atHand;
  const reach = stats?.REACH ?? DEFAULT_ASSIST.defaultReach;
  return meleeAssistYaw(me.x, me.z, lookYaw, entities, localEntityId, reach + stepIn);
}
