/**
 * A dodge straight at someone goes round their shoulder instead of through them (#310). It bends the
 * stick of the command that sets the dodge off, as aim assist turns its look: the sim then carries
 * out an ordinary dodge, in prediction and on the authority alike.
 */
import type { InputCommand } from '@fch/protocol';
import { DEFAULT_CHARACTER, DEFAULT_COMBAT } from '@fch/sim';
import type { Foe } from './attack-step';
import type { LocalPrediction } from './local-prediction';

/** The gap it leaves between the two bodies as it passes (m). */
const ROOM = 0.15;
/** …and more for one who reels: they lean out over their feet (m). */
const REELS = 0.25;
/** Passing them by this much more than it needs still leaves them at its back (m). */
const CLOSE = 0.8;
/** It never turns further than this from where the stick points (rad): that is another dodge. */
const MOST = (70 * Math.PI) / 180;
/** A stick this far off them (rad) is steered to a side, and is left as it is. */
const ASIDE = (45 * Math.PI) / 180;
const METRES = (DEFAULT_COMBAT.dodgeSpeed * DEFAULT_COMBAT.dodgeMs) / 1000;

/** Where the dodge of `cmd` goes, clockwise from -Z (rad); with the stick at rest it steps back. */
const wayOf = ({ moveX, moveY, yaw }: Readonly<InputCommand>): number =>
  (moveX === 0 && moveY === 0 ? Math.PI : Math.atan2(moveX, moveY)) - yaw;

/** Whether a dodge going `way` comes by `foe`, with no more than `more` metres to spare. */
function met(way: number, x: number, z: number, foe: Foe, more: number): boolean {
  const dx = foe.x - x;
  const dz = foe.z - z;
  const ahead = dx * Math.sin(way) - dz * Math.cos(way);
  const right = dx * Math.cos(way) + dz * Math.sin(way);
  return ahead > 0.1 && ahead <= METRES && Math.abs(right) < room(foe) + more;
}

/** How far apart two bodies pass (m, between centres). */
const room = (foe: Foe): number =>
  (foe.radius ?? DEFAULT_CHARACTER.radius) +
  DEFAULT_CHARACTER.radius +
  ROOM +
  (foe.reeling ? REELS : 0);

/** How far to turn (rad, positive to the right) to pass `foe`; 0: it is not in the way. */
function around(
  way: number,
  x: number,
  z: number,
  foe: Foe,
  side: 1 | -1,
  must: 1 | -1 | 0,
): number {
  const dx = foe.x - x;
  const dz = foe.z - z;
  const far = Math.hypot(dx, dz);
  // How far to the right of the way they stand (rad).
  let off = Math.atan2(dx, -dz) - way;
  off = Math.atan2(Math.sin(off), Math.cos(off));
  if (Math.abs(off) > ASIDE || !met(way, x, z, foe, 0)) return 0;
  // On the side the stick already leans to; dead on, on `side`.
  const round = must || (Math.abs(off) > 0.02 ? (off > 0 ? -1 : 1) : side);
  // Nor further than that from where they stand: nearer than the gap itself, a stick a little aside
  // would else fling the player straight off sideways, too far to strike back from.
  const wide = Math.min(MOST, Math.asin(Math.min(1, room(foe) / Math.max(far, 1e-6))));
  const turn = off + round * wide;
  return Math.max(-MOST, Math.min(MOST, turn));
}

/**
 * Bend the stick of `cmd` past the nearest of `foes` in the way of the dodge it is about to start.
 * How far it bends (rad, to the right positive) when it goes by someone, or null. `pressed`: the button went down with this command; held,
 * it starts nothing. `side`: the way round when nothing else decides it (1: to the player's right,
 * where the camera is).
 */
export function dodgePast(
  prediction: Pick<LocalPrediction, 'state'>,
  cmd: InputCommand,
  pressed: boolean,
  foes: readonly Foe[],
  side: 1 | -1,
): number | null {
  const { combat, x, z } = prediction.state;
  if (!(pressed || combat.buffered === 'DODGE') || combat.action === 'DODGE') return null;
  const still = cmd.moveX === 0 && cmd.moveY === 0;
  const push = still ? 1 : Math.hypot(cmd.moveX, cmd.moveY);
  // With the stick at rest it steps back. Clockwise from -Z, seen from above.
  const stick = still ? Math.PI : Math.atan2(cmd.moveX, cmd.moveY);
  const way = stick - cmd.yaw;
  let near = Infinity;
  let turn = 0;
  let foe: Foe | null = null;
  for (const f of foes) {
    const by = around(way, x, z, f, side, 0);
    const far = Math.hypot(f.x - x, f.z - z);
    if (by === 0 || far >= near) continue;
    near = far;
    turn = by;
    foe = f;
  }
  if (!foe) return foes.some((f) => met(way, x, z, f, CLOSE)) ? 0 : null;
  // Someone else stands on that side: the other shoulder, if that is free.
  const blocked = (by: number) =>
    foes.some((f) => f !== foe && around(way + by, x, z, f, side, 0) !== 0);
  if (blocked(turn)) {
    const other = around(way, x, z, foe, side, turn > 0 ? -1 : 1);
    if (!blocked(other)) turn = other;
  }
  cmd.moveX = Math.sin(stick + turn) * push;
  cmd.moveY = Math.cos(stick + turn) * push;
  return turn;
}

/** Whom the dodge of `cmd` goes round: the nearest in its way, or null. */
export function passedBy<F extends Foe>(
  at: { readonly x: number; readonly z: number },
  cmd: Readonly<InputCommand>,
  foes: readonly F[],
): F | null {
  const way = wayOf(cmd);
  let near = Infinity;
  let by: F | null = null;
  for (const f of foes) {
    const far = (f.x - at.x) ** 2 + (f.z - at.z) ** 2;
    if (far >= near || !met(way, at.x, at.z, f, CLOSE)) continue;
    near = far;
    by = f;
  }
  return by;
}

/**
 * Which way the view comes round to whom the dodge in `cmd` goes by, from how it looks now: 1 to
 * the left, where they will be then, or -1. A dodge ahead leaves them behind the player, a step
 * back leaves them in front.
 */
export function passedOn(
  at: { readonly x: number; readonly z: number },
  cmd: Readonly<InputCommand>,
  foes: readonly Foe[],
): 1 | -1 {
  const f = passedBy(at, cmd, foes);
  if (!f) return 1;
  const way = wayOf(cmd);
  const dx = f.x - at.x - Math.sin(way) * METRES;
  const dz = f.z - at.z + Math.cos(way) * METRES;
  return dx * Math.cos(cmd.yaw) - dz * Math.sin(cmd.yaw) < 0 ? 1 : -1;
}
