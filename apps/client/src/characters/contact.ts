/**
 * Where a drawn weapon touches a body (#310). The sim decides that a blow lands; this says how a
 * swing must be drawn so the weapon is on the target's body, not short of it or through it, at
 * that moment. Plain geometry in the attacker's space: forward is +Z, its left +X, metres.
 */

/** A standing body as a viewer sees it: much slimmer than its hit capsule (0.35 m). */
export const DRAWN_BODY = {
  torso: { from: 0.95, to: 1.34, radius: 0.16 },
  head: { y: 1.6, radius: 0.115 },
} as const;

/** A weapon at one moment: the middle of the grip, and the unit direction it points. */
export interface WeaponPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
}

/** Half the thickness of a stick or club (m). */
export const WEAPON_RADIUS = 0.025;

/**
 * The gap between the weapon (from the fist out to `length`) and a body standing `ahead` and
 * `left` of the attacker (m); below 0 the weapon is inside it.
 */
export function weaponGap(w: WeaponPose, length: number, ahead: number, left = 0): number {
  const { torso, head } = DRAWN_BODY;
  let least = Number.POSITIVE_INFINITY;
  // The weapon is short and straight: points every couple of centimetres along it are plenty.
  const points = Math.ceil(length / 0.02);
  for (let i = 0; i <= points; i++) {
    const s = (length * i) / points;
    const x = w.x + w.dx * s - left;
    const y = w.y + w.dy * s;
    const z = w.z + w.dz * s - ahead;
    const flat = x * x + z * z;
    const ty = y < torso.from ? torso.from - y : y > torso.to ? y - torso.to : 0;
    least = Math.min(
      least,
      Math.sqrt(flat + ty * ty) - torso.radius,
      Math.sqrt(flat + (y - head.y) ** 2) - head.radius,
    );
  }
  return least - WEAPON_RADIUS;
}

/** How far ahead a body must stand for the weapon to just touch it (m); 0 when it never does. */
export function touchDistance(w: WeaponPose, length: number): number {
  let out = 0;
  for (let d = 2.6; d > 0; d -= 0.04)
    if (weaponGap(w, length, d) <= 0) {
      out = d;
      break;
    }
  if (out === 0) return 0;
  let far = out + 0.04;
  for (let i = 0; i < 6; i++) {
    const mid = (out + far) / 2;
    if (weaponGap(w, length, mid) <= 0) out = mid;
    else far = mid;
  }
  return out;
}

/** Where the body bends at contact (m, attacker's space): what a swing at another height turns on. */
export interface BendPoints {
  readonly waist: { readonly y: number; readonly z: number };
  readonly shoulder: { readonly y: number; readonly z: number };
}

/** The arm turns this share more than the waist does. */
export const ARM_SHARE = 0.6;
/** The most the waist bends (rad): folded down to something at the feet, arched up to a ledge. */
const DEEPEST = 1.05;
const HIGHEST = 0.5;
/** The part of the weapon that lands, from the fist (a share of its length). */
const LANDS = 0.9;

const landing = { y: 0, z: 0 };
/** Where that part of the weapon is with the waist bent by `bend` (rad, forward and down is +). */
function landsAt(w: WeaponPose, at: BendPoints, length: number, bend: number): typeof landing {
  const { waist, shoulder } = at;
  const s = length * LANDS;
  const c1 = Math.cos(bend);
  const s1 = Math.sin(bend);
  const c2 = Math.cos(bend * (1 + ARM_SHARE));
  const s2 = Math.sin(bend * (1 + ARM_SHARE));
  const sy = shoulder.y - waist.y;
  const sz = shoulder.z - waist.z;
  const wy = w.y + w.dy * s - shoulder.y;
  const wz = w.z + w.dz * s - shoulder.z;
  landing.y = waist.y + sy * c1 - sz * s1 + wy * c2 - wz * s2;
  landing.z = waist.z + sy * s1 + sz * c1 + wy * s2 + wz * c2;
  return landing;
}

/** How far the waist bends for the weapon to land at height `y` (rad; + is down). */
export function bendTo(w: WeaponPose, at: BendPoints, length: number, y: number): number {
  let low = -HIGHEST;
  let high = DEEPEST;
  for (let i = 0; i < 12; i++) {
    const mid = (low + high) / 2;
    if (landsAt(w, at, length, mid).y > y) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

/** How far ahead a body of `radius`, struck at the height the waist is bent for, just touches (m). */
export function bentTouch(
  w: WeaponPose,
  at: BendPoints,
  length: number,
  bend: number,
  radius: number,
): number {
  return landsAt(w, at, length, bend).z + radius + WEAPON_RADIUS;
}

/** The share of a hit capsule's radius that a viewer sees as body. */
export const DRAWN_SHARE = DRAWN_BODY.torso.radius / 0.35;

/**
 * How far to blend from a swing's close version to its lunging one (0..1) to touch at `distance`,
 * from the distances each step of the blend touches at (evenly spaced, rising).
 */
export function reachFor(touches: ArrayLike<number>, distance: number): number {
  const last = touches.length - 1;
  if (distance <= touches[0]!) return 0;
  for (let i = 1; i <= last; i++) {
    const b = touches[i]!;
    if (distance > b) continue;
    const a = touches[i - 1]!;
    return (i - 1 + (distance - a) / Math.max(1e-6, b - a)) / last;
  }
  return 1;
}
