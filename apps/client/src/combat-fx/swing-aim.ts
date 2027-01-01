/**
 * What a drawn swing is about to hit (#310): asks the sim's own strike test, so the weapon is drawn
 * onto a target exactly when, and only when, the sim is going to land the blow. Presentation only:
 * the authority still decides.
 */
import { TICK_MS } from '@fch/protocol';
import {
  DEFAULT_CHARACTER,
  DEFAULT_COMBAT,
  strikeHeight,
  sweepStrike,
  type ResolvedAttack,
} from '@fch/sim';
import { Vector3 } from 'three';
import type { Trunk } from '../characters/arm-stop';
import type { Strike, SwingTarget } from '../characters/swing-layer';

/** A fighter as the aim sees it: where it is drawn, and its drawn facing (0 looks down +Z). */
export interface AimBody {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A fighter it could hit; without a size it is a player's. */
export interface AimTarget extends AimBody {
  readonly radius?: number | undefined;
  readonly height?: number | undefined;
  /** An entity id, handed on to who swings. */
  readonly id?: number;
  /** They reel from a blow (`Foe`). */
  readonly reeling?: boolean;
  /**
   * Where the authority has them, when they are drawn elsewhere: the local player is drawn ahead of
   * it by the connection, a third of a metre at a run. Or, for the player's own blow, where they will be
   * by then (`runsIn`).
   */
  readonly truth?: { readonly x: number; readonly z: number } | null;
  /** How it moves over the ground (m/s). */
  readonly velocity?: { readonly x: number; readonly z: number } | undefined;
  /** It is drawn after who swings: this is still where the last picture had it. */
  readonly behind?: boolean;
  /** Its trunk as last drawn: bent forward, it is met that much sooner. */
  readonly trunk?: Trunk | null;
}

const RADIUS = DEFAULT_CHARACTER.radius;
/** A player's hit capsule, head to foot (m). */
export const PLAYER_HEIGHT = 2 * (DEFAULT_CHARACTER.halfHeight + RADIUS);
const HEIGHT = PLAYER_HEIGHT;
const TICK_S = TICK_MS / 1000;
/** Further than any strike: not worth asking about (m). */
const FAR = 5;
/** How fast a drawn weapon goes round into its target (rad/s), and what it leaves of the strike (s). */
const ROUND = 17;
const ROUND_LEAVES = 0.035;
/** The steps a gap that may still close is tried in. */
const CLOSING_STEPS = 4;
/** Whoever the sim hits a tick later comes after all it hits in this one (rad). */
const PAST_ANYONE = 2 * Math.PI;
/** A blow this wide goes across (rad); a narrower one comes down. */
const SWEEPS = 1.2;

/** So much further round to each side whoever it is on its way to may stand (rad). */
const HOLDS_ON = 0.35;

/** Who bends towards the attacker by more than this is met no nearer (m). */
const BENDS_MOST = 0.5;
const hips = new Vector3();
const head = new Vector3();

/**
 * How much nearer to `from` than the place it stands on its chest is drawn (m): one who strikes bends
 * half a metre forward. Drawn at the place alone, a lunge ended chest to chest (#372).
 */
function bendsNearer(t: AimTarget, dx: number, dz: number, distance: number): number {
  if (!t.trunk || distance < 1e-3) return 0;
  hips.setFromMatrixPosition(t.trunk.hips.matrixWorld);
  head.setFromMatrixPosition(t.trunk.head.matrixWorld);
  const x = (hips.x + head.x) / 2 - t.x;
  const z = (hips.z + head.z) / 2 - t.z;
  return Math.min(BENDS_MOST, Math.max(0, -(x * dx + z * dz) / distance));
}

/**
 * A straight blow or one from above goes to the nearest; but whom it is on its way to is let go only for
 * one nearer by more than this (m). Between two side by side it changed its mind as it came down, and
 * the stick was at the other in one picture (#310).
 */
const STAYS_WITH = 0.3;

const wider = { arc: 0 };

/** The authority judges the player's blow this much after the newest it has told of the others (s), once it is
 * due: two ticks for the way of the command, and some of one that the newest is old by then. */
const LEADS = 0.115;

/**
 * Where one the local player strikes at will be as the authority judges the blow, into `out`; null when
 * they do not come nearer. One who ran into the end of a blow was hit by it and drawn at by nobody: the
 * blood came two or three pictures after the fist, wherever that was by then (#310). `due`: how long the
 * blow still winds up (s). Without it they were seen coming with the blow already on its way.
 */
export function runsIn(
  from: { readonly x: number; readonly z: number },
  at: { readonly x: number; readonly z: number } | undefined,
  velocity: { readonly x: number; readonly z: number } | undefined,
  out: { x: number; z: number },
  due = 0,
): { readonly x: number; readonly z: number } | null {
  if (!at || !velocity) return null;
  if ((at.x - from.x) * velocity.x + (at.z - from.z) * velocity.z >= 0) return null;
  out.x = at.x + velocity.x * (LEADS + due);
  out.z = at.z + velocity.z * (LEADS + due);
  return out;
}

const found: SwingTarget = {
  distance: 0,
  bearing: 0,
  after: 0,
  height: undefined,
  radius: undefined,
  id: undefined,
  late: 0,
  onward: undefined,
  runs: 0,
  behind: false,
};

/**
 * The nearest of `targets` a strike from `from`, facing `simYaw` (0 faces -Z, + turns left), will
 * land on; null when it will hit nothing. The result is reused by the next call.
 *
 * `closing`: the attacker may still come this much nearer before the blow lands (m); one that needs
 * some of it to hit gets the distance it will have then.
 *
 * `keep`: whom the swing is on its way to already. One who walks to the edge of it stays its target a
 * little past that: the sim may still hit them, and a swing that let go would have passed them by.
 */
export function aimStrike(
  strike: Strike,
  from: AimBody,
  simYaw: number,
  targets: Iterable<AimTarget>,
  height = HEIGHT,
  closing = 0,
  keep?: number,
): SwingTarget | null {
  let best: SwingTarget | null = null;
  let least = Infinity;
  let near = Infinity;
  /** How far round stands the last it goes through, and how many it does. */
  let last = Infinity;
  let struck = 0;
  /** How far round to the side it comes from another stands whom it goes through first (rad). */
  let first = -Infinity;
  const side = strike.sweep ?? 1;
  const across = strike.sweep !== undefined && strike.arc >= SWEEPS;
  const shoulderY = from.y + height * DEFAULT_COMBAT.strikeHeightFraction;
  const origin = { x: from.x, y: shoulderY, z: from.z };
  const { reach, hitRadius } = strike as ResolvedAttack;
  for (const t of targets) {
    const dx = t.x - from.x;
    const dz = t.z - from.z;
    const distance = Math.hypot(dx, dz);
    if (distance > FAR) continue;
    const box = {
      x: t.x,
      y: t.y,
      z: t.z,
      radius: t.radius ?? RADIUS,
      height: t.height ?? HEIGHT,
    };
    origin.y = strikeHeight({ feetY: from.y, shoulderY, reach, hitRadius }, box);
    const { x, z } = t.truth ?? t;
    const gap = Math.hypot(x - from.x, z - from.z) || 1;
    const steps = closing > 0 ? CLOSING_STEPS : 0;
    let after = -1;
    let nearer = 0;
    for (let k = 0; k <= steps && after < 0; k++) {
      nearer = steps > 0 ? Math.min(gap, (closing * k) / steps) : 0;
      box.x = x - ((x - from.x) / gap) * nearer;
      box.z = z - ((z - from.z) / gap) * nearer;
      for (let i = 0; i < strike.active && after < 0; i++)
        if (sweepStrike(origin, strike as ResolvedAttack, simYaw, i, box, DEFAULT_COMBAT))
          after = i;
    }
    if (after < 0 && across && t.id !== undefined && t.id === keep) {
      Object.assign(wider, strike).arc = strike.arc + 2 * HOLDS_ON;
      box.x = x;
      box.z = z;
      if (sweepStrike(origin, wider as ResolvedAttack, simYaw, 0, box, DEFAULT_COMBAT)) after = 0;
    }
    if (after < 0) continue;
    const bearing = Math.atan2(-dx, -dz) - simYaw;
    const round = Math.atan2(Math.sin(bearing), Math.cos(bearing));
    if (after === 0 && nearer === 0) first = Math.max(first, round * side);
    // Of several it is drawn at the first in its way: the others come after, and it goes on to them.
    struck++;
    last = Math.min(last, round * side);
    const way = after * PAST_ANYONE - round * side;
    const far = distance - (!across && t.id !== undefined && t.id === keep ? STAYS_WITH : 0);
    if (best && (across ? way >= least : far >= near)) continue;
    least = way;
    near = far - nearer;
    found.distance = Math.max(0, distance - nearer - bendsNearer(t, dx, dz, distance));
    found.bearing = round;
    found.after = after * TICK_S;
    found.height = origin.y === shoulderY ? undefined : origin.y - from.y;
    found.radius = t.radius;
    found.id = t.id;
    found.behind = t.behind === true;
    const { velocity: v } = t;
    found.runs = v && distance > 1e-3 ? Math.max(0, -(dx * v.x + dz * v.z) / distance) : 0;
    found.late = 0;
    best = found;
  }
  // The sim is through the first of them as it lands; the weapon drawn is only there a moment before
  // it gets to the nearest. It gets there that much later, and each is hit as it is touched.
  if (best) {
    found.onward = across && struck > 1 ? last * side : undefined;
    const before = (first - best.bearing * side) / ROUND;
    // (Within the strike: a blow drawn after it would skip its own follow-through.)
    const latest = strike.active * TICK_S - ROUND_LEAVES;
    if (before > 0.01) found.late = Math.max(0, Math.min(latest - found.after, before));
  }
  return best;
}
