import type { Vector3 } from 'three';
import { aimFromYawPitch } from './player-flashlight';

/** A downed player's light points this far up (rad): over the ground it lies on, not along it. */
const LYING_PITCH = 0.3;
/** What the light is aimed at is at least this far beyond the hand that holds it (m). */
const BEYOND = 0.6;
/** How high over where the player stands the light is aimed (m): it then starts a step before the feet. */
const HIGH = 0.45;
/** Looking up, it goes up by this share of it. */
const RISES = 0.6;

/**
 * Brings `point`, on the crosshair's line, down before the player: the fight's camera stands over
 * four metres up, so what it looks at 7 m ahead is over everyone's head, and the light went up into
 * the trees (#326). `eye`: the camera; `pitch`: the player's look (rad, up is more).
 */
export function lightAhead(
  point: Vector3,
  eye: { x: number; y: number; z: number },
  at: { x: number; y: number; z: number },
  pitch: number,
): void {
  const long = Math.hypot(point.x - eye.x, point.z - eye.z);
  if (long < 1e-3) return;
  const far = Math.hypot(point.x - at.x, point.z - at.z);
  // The fight's camera does not tilt up with the look: a light that did left the ground for treetops
  // that are not in the picture, and was gone. So no higher than the picture goes.
  const up = Math.max(0, Math.min(pitch, Math.atan2(point.y - eye.y, long)));
  point.y = Math.min(point.y, at.y + HIGH + far * Math.tan(up * RISES));
}

/**
 * Where the local flashlight points: the way the body faces, as the rules have it (ADR 0092), and as
 * far up or down as it takes to land at the height of `point`, which the crosshair is on (#273), as
 * far off as that is. `point` goes there. Never nearer than the hand: that would turn the light
 * round, and the next frame back (#326). `lying`, it goes up a little from the ground.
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
  const [x, z] = [-Math.sin(yaw), -Math.cos(yaw)];
  const held = (lens.x - at.x) * x + (lens.z - at.z) * z;
  const goes = Math.max(BEYOND, Math.hypot(point.x - at.x, point.z - at.z) - held);
  point.set(lens.x + x * goes, point.y, lens.z + z * goes);
  return out.copy(point).sub(lens).normalize();
}
