/**
 * Living bodies feel solid (#331): a soft push apart instead of a wall. Pure functions, run by the
 * `soft-bodies` system on the authority and in a client's prediction alike.
 */
import { type EntityKind, QUANTA } from '@fch/protocol';
import { forwardFromYaw } from '../movement';
import { DEFAULT_CHARACTER } from '../physics/physics-world';
import { strikingDistance } from './step-in';
import type { CombatMotion } from './combat';

/** A body that takes up room: its feet, its size, how it is moving (m, m/s). */
export interface Body {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly height: number;
  readonly vx: number;
  readonly vz: number;
}

export const PLAYER_RADIUS = DEFAULT_CHARACTER.radius;
export const PLAYER_HEIGHT = 2 * (DEFAULT_CHARACTER.halfHeight + DEFAULT_CHARACTER.radius);

/** How far two bodies may press into each other before they are eased apart (m). */
const SOFT = 0.1;
/** The last of the way in is taken over about this long, so nobody stops dead (s). */
const EASE = 0.1;
/** The fastest two bodies are eased apart (m/s): well under a walk. */
const APART = 1.2;
/** An attacker heading for someone within this of its aim stops at striking distance (cos 60°). */
const FACED = 0.5;
/** Passes over the bodies around: enough for a corner between a few of them. */
const PASSES = 4;
/** The most a pushed body gives way (m/s). */
const GIVE = 1.5;
/**
 * How much of a push a body of weight 1 takes, and what even the heaviest does: a player ringed in,
 * or pinned in a corner, can always shoulder a way out.
 */
const SHARE = 0.2;
const LEAST_SHARE = 0.08;
/** How much of the speed a body in the way takes off a walk goes into walking round it (#310). */
const ROUND = 0.8;

/** Beyond this much more than the two bodies' radii nothing here has a say (m). */
const AROUND = 1.5;

/**
 * Whether two bodies are certainly too far apart to matter: a cheap look before the exact one, for
 * every pair in the forest is asked about every tick.
 */
export function farApart(dx: number, dz: number, radius: number): boolean {
  const far = radius + PLAYER_RADIUS + AROUND + 0.01;
  return dx * dx + dz * dz > far * far;
}

/**
 * The slowest `a` may be moving away from `b`, `distance` off (m/s; below 0: how fast it may still
 * close in). It nears `stop` ever slower, and closer than that it is eased back out.
 */
function awayAtLeast(distance: number, stop: number): number {
  return Math.min(APART, (stop - distance) / EASE);
}

/** Whether two bodies are at the same height at all (one on a ledge above is not in the way). */
function level(ay: number, aHeight: number, b: Body): boolean {
  return ay < b.y + b.height && b.y < ay + aHeight;
}

/** Whether a fighter takes up room now: not while down, nor in a dodge, which slips through. */
export function takesRoom(c: Pick<CombatMotion, 'action'> | null | undefined): boolean {
  return c?.action !== 'DEFEATED' && c?.action !== 'DODGE';
}

/**
 * Whether players walk through this kind of entity for good: a chihuahua is nobody's obstacle. One
 * that ran ahead in its trial stopped its player and turned them off its own track (#310).
 */
export function passableKind(kind: EntityKind): boolean {
  return kind === 'CHIHUAHUA';
}

const order = (a: { d: number; b: Body }, b: { d: number; b: Body }) =>
  b.d - a.d || a.b.x - b.b.x || a.b.z - b.b.z;

/**
 * The velocity a player wanting (`vx`, `vz`) gets among `bodies`. It never cancels a move away from
 * a body or along it. Whoever is attacking stops at striking distance from who it faces, unless the
 * attack's own step (`stepping`) carries it, which measures its way itself.
 *
 * Bodies are taken where the wire says they are, so a client that knows a standing body predicts
 * this exactly.
 */
export function moveAmong(
  p: { readonly x: number; readonly y: number; readonly z: number },
  vx: number,
  vz: number,
  bodies: readonly Body[],
  combat: CombatMotion | null | undefined,
  stepping: boolean,
): { vx: number; vz: number } {
  let near: { d: number; b: Body }[] | null = null;
  for (const b of bodies) {
    if (farApart(p.x - b.x, p.z - b.z, b.radius)) continue;
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    if (d < b.radius + PLAYER_RADIUS + AROUND && level(p.y, PLAYER_HEIGHT, b)) {
      near ??= [];
      near.push({ d, b });
    }
  }
  if (!near) return { vx, vz };
  // Furthest first: the nearest body has the last word.
  near.sort(order);
  const attack = stepping ? null : combat?.attack;
  const aim = attack ? forwardFromYaw(combat!.attackYaw) : null;
  if (!attack && !stepping) {
    // Walking into someone leads round them, on the side the walk already leans to.
    const { d, b } = near[near.length - 1]!;
    const nx = d > 1e-4 ? (p.x - b.x) / d : 1;
    const nz = d > 1e-4 ? (p.z - b.z) / d : 0;
    const into = -(vx * nx + vz * nz);
    const lost = Math.min(into, into + awayAtLeast(d, b.radius + PLAYER_RADIUS - SOFT));
    if (lost > 0) {
      const along = vz * nx - vx * nz;
      const more = Math.max(0, lost * ROUND - Math.abs(along)) * (along < 0 ? -1 : 1);
      vx -= nz * more;
      vz += nx * more;
    }
  }
  for (let pass = 0; pass < (near.length > 1 ? PASSES : 1); pass++) {
    for (const { d, b } of near) {
      const nx = d > 1e-4 ? (p.x - b.x) / d : 1;
      const nz = d > 1e-4 ? (p.z - b.z) / d : 0;
      const away = vx * nx + vz * nz;
      let least = awayAtLeast(d, b.radius + PLAYER_RADIUS - SOFT);
      if (attack && aim && -(nx * aim.x + nz * aim.z) > FACED) {
        // Its own travel ends here; it is not pushed back out to it.
        least = Math.max(least, Math.min(0, awayAtLeast(d, strikingDistance(attack, b.radius))));
      }
      if (away >= least) continue;
      vx += nx * (least - away);
      vz += nz * (least - away);
    }
  }
  return { vx, vz };
}

/**
 * What a player at `p`, wanting to move at (`vx`, `vz`), does to the velocity of `b`, which wants
 * (`b.vx`, `b.vz`) itself: it cannot walk into the player, and is eased out of one it overlaps, less
 * the heavier it is. It gives way to a walk only when that is `stuck`: a walk goes round (#310).
 */
export function giveWay(
  b: Body,
  weight: number,
  p: { readonly x: number; readonly y: number; readonly z: number },
  vx: number,
  vz: number,
  stuck: boolean,
): { x: number; z: number } | null {
  const reach = b.radius + PLAYER_RADIUS;
  const d = Math.hypot(b.x - p.x, b.z - p.z);
  if (d > reach + AROUND || !level(p.y, PLAYER_HEIGHT, b)) return null;
  const nx = d > 1e-4 ? (b.x - p.x) / d : -1;
  const nz = d > 1e-4 ? (b.z - p.z) / d : 0;
  const least = awayAtLeast(d, reach - SOFT);
  let away = b.vx * nx + b.vz * nz;
  const was = away;
  if (away < Math.min(0, least)) away = Math.min(0, least);
  if (d < reach) {
    // Pressed on: by what the player wants, and by the overlap itself.
    const pressed = Math.max(stuck ? vx * nx + vz * nz : 0, least, 0);
    away = Math.max(away, Math.min(GIVE, pressed * Math.max(LEAST_SHARE, SHARE / weight)));
  }
  return away === was ? null : { x: nx * (away - was), z: nz * (away - was) };
}

/** A body's position as every client sees it: rounded as the wire rounds it. */
export function asSeen(metres: number): number {
  return Math.round(metres * QUANTA.POSITION) / QUANTA.POSITION;
}
