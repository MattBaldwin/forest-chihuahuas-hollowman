/**
 * Drag-to-look on touch (#219): a finger's movement in CSS px turns the camera, through the same
 * look angles the mouse moves (`PlayerInput.state.look`), with the shared Invert Y and the aim
 * scale. Changes the angles in place so a drag allocates nothing per event.
 */
import { MAX_PITCH } from '@fch/protocol';
import { LOOK_UP_MAX } from '../look';
import { clamp, wrapAngle } from '@fch/shared';
import type { LookAngles } from '../look';

/**
 * Radians of camera turn per CSS px of drag at sensitivity 1. Agent's choice: a drag across a
 * portrait iPhone's width (390 pt) turns about 170°, and a third of it (a comfortable thumb
 * stroke) about 55°.
 */
export const TOUCH_LOOK_RADIANS_PER_PT = 0.0075;

/**
 * Reticle friction for aimed ranged attacks (#41 hook): a multiplier on look speed, below 1 while
 * the reticle is over a target so the thumb slows on it. Returns 1 (no friction) until a ranged
 * system installs a source; melee uses `meleeAssistYaw` instead.
 */
export type ReticleFriction = () => number;

let friction: ReticleFriction = () => 1;

/** Install (or with null, remove) the reticle friction source. */
export function setReticleFriction(source: ReticleFriction | null): void {
  friction = source ?? (() => 1);
}

export function reticleFriction(): number {
  const f = friction();
  return Number.isFinite(f) ? clamp(f, 0, 1) : 1;
}

/**
 * Turn `look` by a drag of (dx, dy) CSS px. Dragging right turns right and dragging up looks up
 * (like the mouse), unless `invertY`.
 */
export function applyTouchLook(
  look: LookAngles,
  dx: number,
  dy: number,
  radiansPerPt: number,
  invertY: boolean,
): void {
  const ySign = invertY ? 1 : -1;
  look.yaw = wrapAngle(look.yaw - dx * radiansPerPt);
  look.pitch = clamp(look.pitch + dy * radiansPerPt * ySign, -MAX_PITCH, LOOK_UP_MAX);
}
