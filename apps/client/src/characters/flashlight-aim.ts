import type { Vector3 } from 'three';
import { aimFromYawPitch } from './player-flashlight';

/** A downed player's light points this far up (rad): over the ground it lies on, not along it. */
const LYING_PITCH = 0.3;
/** What the light is aimed at is at least this far beyond the hand that holds it (m). */
const BEYOND = 0.4;

/**
 * Where the local flashlight points: from its lens at `point`, which the crosshair is on (#273).
 * The hand goes where the light does, so a point nearer than the hand would turn the light round,
 * and the next frame back: it flashed, every frame, for as long as the player was down (#326).
 * So the point is kept beyond the hand, and `lying` the light goes the way the body faces.
 * `at`: where the player stands. Not a direction (NaN) when there is no lens yet.
 */
export function aimLight(
  point: Vector3,
  lens: Vector3,
  at: { x: number; z: number },
  yaw: number,
  lying: boolean,
  out: Vector3,
): Vector3 {
  if (lying) return aimFromYawPitch(yaw, LYING_PITCH, out);
  out.copy(point);
  const least = Math.hypot(lens.x - at.x, lens.z - at.z) + BEYOND;
  const far = Math.hypot(point.x - at.x, point.z - at.z);
  if (far < least) {
    // (Straight down there is no way to go by but the body's.)
    const [x, z] = far > 0.05 ? [point.x - at.x, point.z - at.z] : [-Math.sin(yaw), -Math.cos(yaw)];
    const k = least / Math.hypot(x, z);
    out.x = at.x + x * k;
    out.z = at.z + z * k;
  }
  return out.sub(lens).normalize();
}
