/**
 * Melee aim assist on touch (#219): a thumb on a glass screen cannot line a swing up the way a
 * mouse can, so a touch attack turns toward the nearest hostile within reach and inside a cone
 * around the view. This only chooses the yaw the attack command carries (an input the client owns
 * anyway); the sim still decides whether anything is hit (bible Non-Negotiable #3).
 */
import type { EntityId, EntityState } from '@fch/protocol';
import { wrapAngle } from '@fch/shared';

export interface AssistTuning {
  /** Extra metres past the weapon's reach that still count (the target may step in). */
  reachMargin: number;
  /** Half-angle of the cone around the view yaw, radians. */
  halfCone: number;
  /** Reach used when the authority has not sent a `REACH` stat yet, metres. */
  defaultReach: number;
}

/** Agent's choice (#219): 0.75 m past reach, ±50° around the view. */
export const DEFAULT_ASSIST: AssistTuning = {
  reachMargin: 0.75,
  halfCone: (50 * Math.PI) / 180,
  defaultReach: 1.6,
};

/** The yaw that faces from (fromX, fromZ) toward (toX, toZ) (the sim's forward is −sin, −cos). */
export function yawToward(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(-(toX - fromX), -(toZ - fromZ));
}

/**
 * The yaw a melee swing should take: toward the best target in reach and inside the cone, or
 * `NaN` when there is none (`meleeAssistTarget`'s yaw).
 */
export function meleeAssistYaw(
  originX: number,
  originZ: number,
  lookYaw: number,
  entities: Readonly<Record<EntityId, EntityState>>,
  selfId: EntityId | null,
  reach: number,
  tuning: AssistTuning = DEFAULT_ASSIST,
): number {
  return (
    meleeAssistTarget(originX, originZ, lookYaw, entities, selfId, reach, tuning)?.yaw ?? Number.NaN
  );
}

/**
 * The target a melee swing would turn to, and the yaw that faces it: the best hostile in reach
 * and inside the cone, or null when there is none. Targets are scored by distance plus how far
 * off-centre they are, so the one under the view wins over a slightly nearer one at the cone's
 * edge. The HUD reads this to mark that foe (#296 round 12); it adds no rule of its own.
 */
export function meleeAssistTarget(
  originX: number,
  originZ: number,
  lookYaw: number,
  entities: Readonly<Record<EntityId, EntityState>>,
  selfId: EntityId | null,
  reach: number,
  tuning: AssistTuning = DEFAULT_ASSIST,
): { id: EntityId; yaw: number } | null {
  const maxDist = reach + tuning.reachMargin;
  let best: { id: EntityId; yaw: number } | null = null;
  let bestScore = Infinity;
  for (const id in entities) {
    if (Number(id) === selfId) continue;
    const e = entities[id]!;
    if (!isHostile(e) || !e.transform) continue;
    const dx = e.transform.x - originX;
    const dz = e.transform.z - originZ;
    const dist = Math.hypot(dx, dz);
    if (dist > maxDist || dist < 1e-3) continue;
    const yaw = yawToward(originX, originZ, e.transform.x, e.transform.z);
    const off = Math.abs(wrapAngle(yaw - lookYaw));
    if (off > tuning.halfCone) continue;
    const score = dist / maxDist + off / tuning.halfCone;
    if (score < bestScore) {
      bestScore = score;
      best = { id: Number(id), yaw };
    }
  }
  return best;
}

/** Whoever is this near is struck at whichever side they are on (m, between centres; #310). */
const AT_HAND = 3;
/** The stick points at someone this near its way (rad). */
const POINTED = (35 * Math.PI) / 180;
/** Straight behind counts as this much further away than straight ahead (m). */
const BEHIND = 0.6;
/** In the middle of a chain, straight behind the blow before counts as this much further away again (m). */
const TURNS_BACK = 1.1;

/**
 * The yaw of a touch swing at whoever is at hand on any side (#310): no thumb turns the view while
 * the other taps. The one the stick points at (`stickYaw`, NaN at rest), else the nearest, where of
 * two about as near the one in view wins. In a chain (`blowYaw`: the way the last blow went, else NaN)
 * the next goes rather to one on that side (#372): they span round from one to another of two about as
 * near between two blows. `NaN`: nobody is.
 */
export function foeAtHandYaw(
  x: number,
  z: number,
  lookYaw: number,
  stickYaw: number,
  entities: Readonly<Record<EntityId, EntityState>>,
  selfId: EntityId | null,
  blowYaw = Number.NaN,
): number {
  let best = Number.NaN;
  let least = Infinity;
  for (const id in entities) {
    if (Number(id) === selfId) continue;
    const e = entities[id]!;
    if (!isHostile(e) || !e.transform) continue;
    const dist = Math.hypot(e.transform.x - x, e.transform.z - z);
    if (dist > AT_HAND || dist < 1e-3) continue;
    const yaw = yawToward(x, z, e.transform.x, e.transform.z);
    let score = dist + (Math.abs(wrapAngle(yaw - lookYaw)) / Math.PI) * BEHIND;
    if (Number.isFinite(blowYaw))
      score += (Math.abs(wrapAngle(yaw - blowYaw)) / Math.PI) * TURNS_BACK;
    if (Math.abs(wrapAngle(yaw - stickYaw)) <= POINTED) score -= 2 * AT_HAND;
    if (score < least) {
      least = score;
      best = yaw;
    }
  }
  return best;
}

/** Something a player may swing at: a living enemy (co-op only, so never a player or chihuahua). */
export function isHostile(e: EntityState): boolean {
  return e.kind === 'ENEMY' && (!e.combat || e.combat.action !== 'DEFEATED');
}

/** Whether any hostile is within `range` metres of (x, z): the touch HUD's "in a fight" context. */
export function hostileWithin(
  x: number,
  z: number,
  range: number,
  entities: Readonly<Record<EntityId, EntityState>>,
): boolean {
  for (const id in entities) {
    const e = entities[id]!;
    if (!isHostile(e) || !e.transform) continue;
    if (Math.hypot(e.transform.x - x, e.transform.z - z) <= range) return true;
  }
  return false;
}
