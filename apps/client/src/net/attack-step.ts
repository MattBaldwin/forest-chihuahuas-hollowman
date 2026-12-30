/**
 * How far the local player's attack asks to step in (#310, `InputCommand.step`). A wish, like the
 * stick: the sim caps it and carries it out, in prediction and on the authority alike.
 */
import { INPUT_BUTTON, type InputCommand } from '@fch/protocol';
import {
  DEFAULT_CHARACTER,
  DEFAULT_CRAFTING,
  DEFAULT_STASH,
  landsWithin,
  stepInWanted,
} from '@fch/sim';
import type { LocalPrediction } from './local-prediction';

const ATTACKS = INPUT_BUTTON.ATTACK_LIGHT | INPUT_BUTTON.ATTACK_HEAVY;
/** Cosine of how far off the aim a target still counts as aimed at (25°). */
const AIMED = Math.cos((25 * Math.PI) / 180);

/** A stick pushed further than this is walking (0..1). */
const PUSHED = 0.3;

/** Someone to step in towards: where they are drawn, and how wide they are (a player's: absent). */
export interface Foe {
  readonly x: number;
  readonly z: number;
  readonly radius?: number | undefined;
  /** They reel from a blow, bent well out over their feet. */
  readonly reeling?: boolean;
}

/** Something that stands there and stops nobody in the sim. */
export interface Thing {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
}

/** What stands at camp and is not solid in the sim: the fire, burning or not, and the stash. */
export const AT_CAMP: readonly Thing[] = [DEFAULT_CRAFTING.campfire, DEFAULT_STASH];

/** The ground a burning fire's light keeps safe (`CampfireState`). */
export interface Safe {
  readonly x: number;
  readonly z: number;
  readonly safeRadius: number;
}

/**
 * How far this tick the attack `cmd` starts or continues should step in towards the nearest of
 * `foes` it is aimed at. With none in reach it is the move's own short step, unless the player is
 * walking: the stick then says how far. It never carries them out of the light of a burning `fire`,
 * unless they push that way themselves, nor into one of `things`: the sim lets a body through those.
 */
export function attackStep(
  prediction: Pick<LocalPrediction, 'state' | 'swingAhead' | 'previewAttack'>,
  cmd: InputCommand,
  foes: Iterable<Foe>,
  fire: Safe | null = null,
  things: readonly Thing[] = [],
): number {
  const { combat, x, z } = prediction.state;
  const winding = combat.attack && combat.elapsed + 1 < combat.attack.windup;
  if (!winding && !(cmd.buttons & ATTACKS) && !prediction.swingAhead) return 0;
  const attack = winding ? combat.attack : prediction.previewAttack(cmd.buttons);
  if (!attack?.stepIn) return 0;
  const fx = -Math.sin(cmd.yaw);
  const fz = -Math.cos(cmd.yaw);
  let near = Infinity;
  let radius: number | undefined;
  for (const f of foes) {
    const dx = f.x - x;
    const dz = f.z - z;
    const d = Math.hypot(dx, dz);
    if (d < near && dx * fx + dz * fz > d * AIMED) {
      near = d;
      radius = f.radius;
    }
  }
  const pushed = Math.hypot(cmd.moveX, cmd.moveY) > PUSHED;
  if (near === Infinity && pushed) return 0;
  let step = stepInWanted(attack, winding ? combat.elapsed + 1 : 0, near, radius);
  for (const t of things) step = Math.min(step, roomBefore(t, x, z, fx, fz));
  if (step === 0 || !fire || (pushed && pushesOut(cmd, x - fire.x, z - fire.z))) return step;
  return Math.min(step, leftInside(x - fire.x, z - fire.z, fx, fz, fire.safeRadius));
}

/**
 * How far off (m, between centres) the next light attack still lands, its step in included. While
 * one is on its way and the next cannot start yet, that one's.
 */
export function strikesWithin(
  prediction: Pick<LocalPrediction, 'state' | 'previewAttack'> | null | undefined,
): number {
  const next =
    prediction?.previewAttack(INPUT_BUTTON.ATTACK_LIGHT) ?? prediction?.state.combat?.attack;
  return next ? landsWithin(next) : Infinity;
}

/** How far (m) one can go along (fx, fz) from (x, z) before the body touches `thing`. */
function roomBefore(thing: Thing, x: number, z: number, fx: number, fz: number): number {
  const dx = thing.x - x;
  const dz = thing.z - z;
  const along = dx * fx + dz * fz;
  if (along <= 0) return Infinity;
  const r = thing.radius + DEFAULT_CHARACTER.radius;
  const half = r * r - (dx * dx + dz * dz - along * along);
  return half <= 0 ? Infinity : Math.max(0, along - Math.sqrt(half));
}

/** Whether the stick is pushed away from the fire, `(x, z)` from it. */
function pushesOut({ moveX, moveY, yaw }: InputCommand, x: number, z: number): boolean {
  const wx = -Math.sin(yaw) * moveY + Math.cos(yaw) * moveX;
  const wz = -Math.cos(yaw) * moveY - Math.sin(yaw) * moveX;
  return wx * x + wz * z > 0;
}

/**
 * How far (m) one can go along (fx, fz) from (x, z) with all of the body still in a circle of
 * `radius` round the origin; as far as they like from outside it.
 */
function leftInside(x: number, z: number, fx: number, fz: number, radius: number): number {
  const far = Math.hypot(x, z);
  if (far > radius) return Infinity;
  const r = radius - DEFAULT_CHARACTER.radius;
  const along = x * fx + z * fz;
  // Already at its edge: inwards only.
  if (far >= r) return along < 0 ? Infinity : 0;
  return -along + Math.sqrt(along * along + r * r - far * far);
}
