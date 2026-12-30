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
 * `lands`: how far off the attack still lands (m). It turns to nobody it cannot reach: he was
 * turned to them at every tap, and struck the air.
 */
export function touchMeleeAssist(
  lookYaw: number,
  stepIn = 0,
  stickYaw = Number.NaN,
  blowYaw = Number.NaN,
  lands = Infinity,
): number {
  const { localEntityId, entities, stats } = gameStore.getState();
  if (localEntityId === null) return Number.NaN;
  const me = entities[localEntityId]?.transform;
  if (!me) return Number.NaN;
  const at = (within?: number) =>
    foeAtHandYaw(me.x, me.z, lookYaw, stickYaw, entities, localEntityId, blowYaw, within);
  const atHand = at(lands);
  if (Number.isFinite(atHand)) return atHand;
  // In a chain it goes on after the one before, though they are out of reach by now.
  if (Number.isFinite(blowYaw) && Number.isFinite(at())) return blowYaw;
  const reach = stats?.REACH ?? DEFAULT_ASSIST.defaultReach;
  // (It adds its own margin.)
  const far = Math.min(reach + stepIn, lands - DEFAULT_ASSIST.reachMargin);
  return meleeAssistYaw(me.x, me.z, lookYaw, entities, localEntityId, far);
}
