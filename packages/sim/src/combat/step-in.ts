/**
 * The step an attack takes towards its target during the wind-up (#310). The command asks for a
 * distance (`InputCommand.step`), the move caps it (`AttackMove.stepIn`).
 */
import type { InputCommand } from '@fch/protocol';
import { forwardFromYaw, rightFromYaw } from '../movement';
import { DEFAULT_CHARACTER } from '../physics/physics-world';
import type { CombatMotion, ResolvedAttack } from './combat';

/** A stick pushed further than this has a say (0..1). */
const PUSHED = 0.3;
/** How far inside its furthest reach a blow likes its target (m): solid, not at the tip. */
const INSIDE = 0.5;
/** The gap always left between the two bodies (m). */
const CLEAR = 0.3;
/** A target the full step would only just bring to the tip is out of range (m). */
const SURE = 0.05;
/** Nearer than this to where it wants to be, it stands (m). */
const NEAR = 0.03;

/**
 * The speed (m/s) an attacker steps in at this tick, or null when the step has no say: the attack
 * has none, nobody asked, it is past the wind-up, or the stick pulls another way. 0 on the tick the
 * strike lands: a step ends with the blow, it does not slide through it.
 */
export function stepInSpeed(
  c: CombatMotion,
  cmd: Pick<InputCommand, 'step' | 'moveX' | 'moveY'>,
  dt: number,
): number | null {
  const a = c.attack;
  if (!a?.stepIn || a.windup < 1 || c.elapsed > a.windup) return null;
  const pushed = Math.hypot(cmd.moveX, cmd.moveY) > PUSHED;
  if (c.elapsed === a.windup) return pushed ? null : 0;
  if (!cmd.step || (pushed && cmd.moveY < Math.abs(cmd.moveX))) return null;
  return Math.min(cmd.step, a.stepIn / a.windup) / dt;
}

/** The furthest off (between centres) an attack touches a target `radius` wide. */
function furthest(a: ResolvedAttack, radius: number): number {
  return a.reach + a.hitRadius + radius;
}

/** Where an attacker wants its target (m, between centres): solidly in reach, not on top of it. */
export function strikingDistance(a: ResolvedAttack, radius: number): number {
  return Math.max(furthest(a, radius) - INSIDE, radius + DEFAULT_CHARACTER.radius + CLEAR);
}

/** The furthest off (between centres) an attack lands on a target `radius` wide, its step included. */
export function landsWithin(a: ResolvedAttack, radius: number = DEFAULT_CHARACTER.radius): number {
  return furthest(a, radius) + (a.stepIn ? a.stepIn - SURE : 0);
}

/**
 * How far an attack should step this tick to strike a target `distance` away (between centres),
 * `radius` wide; 0 when it is near enough. With nobody there (`Infinity`), or too far for the step
 * to reach, it is the short step the move makes on its own (`AttackMove.stepAlone`). The way is
 * spread evenly over what is left of the wind-up (`elapsed`: ticks of it already gone), so it is one
 * steady stride that ends as the blow lands. What a client puts in `InputCommand.step`.
 */
export function stepInWanted(
  a: ResolvedAttack,
  elapsed: number,
  distance: number,
  radius: number = DEFAULT_CHARACTER.radius,
): number {
  if (!a.stepIn || elapsed >= a.windup) return 0;
  const edge = furthest(a, radius);
  const left = (a.stepIn * (a.windup - elapsed)) / a.windup;
  if (distance - left > edge - SURE) return (a.stepAlone ?? 0) / a.windup;
  const gap = distance - strikingDistance(a, radius);
  return gap > NEAR ? gap / (a.windup - elapsed) : 0;
}

/** Turn a stick push read at `from` into the same push in the world read at `to` (radians). */
export function rebasePush(
  push: { moveX: number; moveY: number },
  from: number,
  to: number,
): { moveX: number; moveY: number } {
  const f = forwardFromYaw(from);
  const r = rightFromYaw(from);
  const x = f.x * push.moveY + r.x * push.moveX;
  const z = f.z * push.moveY + r.z * push.moveX;
  const tf = forwardFromYaw(to);
  const tr = rightFromYaw(to);
  return { moveX: tr.x * x + tr.z * z, moveY: tf.x * x + tf.z * z };
}
