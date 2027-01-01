/**
 * The camera while the local player is down (the playable build, #393): it looks down on their
 * body and the ground round it, never up at the sky. A fight's framing (close and low, toward the
 * foe), the crouch framing (a body on the ground counts as low) and a look tilted up from the
 * fight are dropped; the player may still look round, and further down. Presentation only.
 */

/**
 * The highest the boom may tilt while down, radians (negative: down): the camera stays about as high as in
 * the fight and looks at the body at 40° at the most, whoever stands round it in the picture. (At 0.7 it
 * rose by 1.5 m upright and looked down at 63°, #484.)
 */
export const DOWNED_MAX_PITCH = (-18 * Math.PI) / 180;

/** How high the body lying on the ground is, at its middle, m: what the camera looks at. */
export const DOWNED_BODY_HEIGHT = 0.25;

/** The camera inputs a down changes (the fight's are optional: not every build has them). */
export interface DownedViewInput {
  pitch: number;
  aiming: boolean;
  crouched?: boolean;
  low?: number;
  fighting?: boolean;
  foe?: unknown;
  other?: unknown;
  striking?: boolean;
  sprinting?: boolean;
  past?: 1 | -1 | 0;
}

/** Adjust `input` in place for a downed player. `viewPitch`: how far the rig itself tilts the boom. */
export function downedView(input: DownedViewInput, viewPitch = 0): void {
  input.aiming = false;
  input.pitch = Math.min(input.pitch, DOWNED_MAX_PITCH - viewPitch);
  if ('crouched' in input) input.crouched = false;
  if ('low' in input) input.low = 0;
  if ('fighting' in input) input.fighting = false;
  if ('foe' in input) input.foe = null;
  if ('other' in input) input.other = null;
  if ('striking' in input) input.striking = false;
  if ('sprinting' in input) input.sprinting = false;
  if ('past' in input) input.past = 0;
}
