/**
 * Pure third-person camera math (no Three.js), so it is unit-testable.
 *
 * Conventions match the sim: yaw 0 looks along -Z, positive yaw turns left;
 * positive pitch looks up.
 */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface RigParams {
  /** Distance from the pivot to the camera. */
  distance: number;
  /** Sideways offset of the camera from the pivot (+ = right shoulder). */
  shoulder: number;
}

/** Unit vector the camera looks along for a yaw and pitch. */
export function lookDirection(yaw: number, pitch: number): Vec3 {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
}

/** Horizontal right vector for a yaw. */
export function rightVector(yaw: number): Vec3 {
  return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
}

/** Where the shoulder point sits: pivot shifted sideways. */
export function shoulderPoint(pivot: Vec3, yaw: number, shoulder: number): Vec3 {
  const r = rightVector(yaw);
  return { x: pivot.x + r.x * shoulder, y: pivot.y, z: pivot.z + r.z * shoulder };
}

/** Desired (unobstructed) camera position: behind the shoulder point along the look direction. */
export function desiredCameraPosition(
  pivot: Vec3,
  yaw: number,
  pitch: number,
  rig: RigParams,
): Vec3 {
  const s = shoulderPoint(pivot, yaw, rig.shoulder);
  const d = lookDirection(yaw, pitch);
  return { x: s.x - d.x * rig.distance, y: s.y - d.y * rig.distance, z: s.z - d.z * rig.distance };
}

/**
 * Casts from `from` towards `to` and returns how far along (0..length) the camera
 * may sit: the nearest hit minus `radius`, clamped to [minDistance, length].
 * `castRay(origin, dir, maxDist)` returns the nearest hit distance or null.
 * `probeOffsets` are extra parallel rays (a cheap sphere-cast); pass [] for one ray.
 */
export function collideDistance(
  from: Vec3,
  to: Vec3,
  castRay: (origin: Vec3, dir: Vec3, maxDist: number) => number | null,
  radius: number,
  minDistance: number,
  probeOffsets: readonly Vec3[] = [],
): number {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const length = Math.hypot(dx, dy, dz);
  if (length < 1e-6) return 0;
  const dir = { x: dx / length, y: dy / length, z: dz / length };
  let nearest = length + radius;
  for (const offset of [{ x: 0, y: 0, z: 0 }, ...probeOffsets]) {
    const origin = { x: from.x + offset.x, y: from.y + offset.y, z: from.z + offset.z };
    const hit = castRay(origin, dir, length + radius);
    if (hit !== null && hit < nearest) nearest = hit;
  }
  return Math.min(length, Math.max(minDistance, nearest - radius));
}

/** Offsets perpendicular to `dir` forming a ring of `radius` (for a ray-bundle sphere-cast). */
export function probeRing(dir: Vec3, radius: number): Vec3[] {
  // Any vector not parallel to dir.
  const up = Math.abs(dir.y) < 0.99 ? { x: 0, y: 1, z: 0 } : { x: 1, y: 0, z: 0 };
  const a = normalize(cross(dir, up));
  const b = normalize(cross(dir, a));
  return [a, b, scale(a, -1), scale(b, -1)].map((v) => scale(v, radius));
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
function scale(v: Vec3, s: number): Vec3 {
  return { x: v.x * s, y: v.y * s, z: v.z * s };
}

/**
 * Smooth a value towards a target with different rates in and out: the camera
 * pulls in instantly-ish when blocked, and eases back out when clear.
 */
export function smoothDistance(
  current: number,
  target: number,
  dt: number,
  inRate: number,
  outRate: number,
): number {
  const rate = target < current ? inRate : outRate;
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}
