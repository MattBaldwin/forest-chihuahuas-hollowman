import { MathUtils, type Vector3 } from 'three';
import { aimFromYawPitch } from './player-flashlight';

/** A downed player's light points this far up (rad): over the ground it lies on, not along it. */
const LYING_PITCH = 0.3;
/** What the light is aimed at is at least this far beyond the hand that holds it (m). */
const BEYOND = 0.4;
/** How high over where the player stands the light is aimed (m): it then starts a step before the feet. */
const HIGH = 0.45;
/** How far to the player's side (m). */
const ASIDE = 0.7;
/** Looking up, it goes up by this share of it. */
const RISES = 0.6;

/**
 * Brings `point`, on the crosshair's line, down before the player: the fight's camera stands over
 * four metres up and two to the side, so what it looks at 7 m ahead is over everyone's head, and the
 * light went up into the trees (#326). `eye`: the camera; `pitch`: the player's look (rad, up is more).
 */
export function lightAhead(
  point: Vector3,
  eye: { x: number; y: number; z: number },
  at: { x: number; y: number; z: number },
  pitch: number,
): void {
  const [x, z] = [point.x - eye.x, point.z - eye.z];
  const long = Math.hypot(x, z);
  if (long < 1e-3) return;
  const [rightX, rightZ] = [-z / long, x / long];
  const off = (point.x - at.x) * rightX + (point.z - at.z) * rightZ;
  const by = MathUtils.clamp(off, -ASIDE, ASIDE) - off;
  point.x += rightX * by;
  point.z += rightZ * by;
  const far = Math.hypot(point.x - at.x, point.z - at.z);
  // The fight's camera does not tilt up with the look: a light that did left the ground for treetops
  // that are not in the picture, and was gone. So no higher than the picture goes.
  const up = Math.max(0, Math.min(pitch, Math.atan2(point.y - eye.y, long)));
  point.y = Math.min(point.y, at.y + HIGH + far * Math.tan(up * RISES));
}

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
