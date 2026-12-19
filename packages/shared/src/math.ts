/** Shared math helpers used by sim, worldgen and client. Pure functions, no allocation in hot paths unless noted. */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export const TAU = Math.PI * 2;

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Frame-rate independent exponential smoothing from `current` towards `target`.
 * `lambda` is the decay rate per second (higher is snappier); `dt` is in seconds.
 */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/** Hermite smoothstep: 0 at or below edge0, 1 at or above edge1. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Wrap an angle in radians into (-PI, PI]. */
export function wrapAngle(angle: number): number {
  let a = (angle + Math.PI) % TAU;
  if (a <= 0) a += TAU;
  return a - Math.PI;
}

/** Shortest signed difference `to - from` between two angles, in (-PI, PI]. */
export function angleDelta(from: number, to: number): number {
  return wrapAngle(to - from);
}

export function distance2D(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function distance3D(a: Vec3, b: Vec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function dot2(a: Vec2, b: Vec2): number {
  return a.x * b.x + a.y * b.y;
}

export function dot3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function length3(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

/**
 * Forward-cone visibility test: is `target` within `halfAngle` radians of the
 * `forward` direction as seen from `origin`, and no further than `maxDist`?
 *
 * `forward` does not need to be normalized. A zero `forward` sees nothing.
 * A target exactly at the origin counts as seen. Occlusion is not considered;
 * callers that need line of sight raycast separately.
 *
 * Used by Snot Meat (freeze while watched), Bark Skins and the Scare Director.
 */
export function isInViewCone(
  origin: Vec3,
  forward: Vec3,
  target: Vec3,
  halfAngle: number,
  maxDist: number,
): boolean {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const dz = target.z - origin.z;
  const distSq = dx * dx + dy * dy + dz * dz;
  if (distSq > maxDist * maxDist) return false;
  const fLen = length3(forward);
  if (fLen === 0) return false;
  if (distSq === 0) return true;
  if (halfAngle >= Math.PI) return true;
  if (halfAngle < 0) return false;
  const cos = (dx * forward.x + dy * forward.y + dz * forward.z) / (Math.sqrt(distSq) * fLen);
  return cos >= Math.cos(halfAngle);
}
