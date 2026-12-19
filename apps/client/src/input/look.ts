import { MAX_PITCH } from '@fch/protocol';
import { clamp, wrapAngle } from '@fch/shared';

export interface LookSettings {
  /** Radians per pixel × 1000 (see `Settings.mouseSensitivity`). */
  mouseSensitivity: number;
  invertY: boolean;
}

export interface LookAngles {
  yaw: number;
  pitch: number;
}

/** Fraction of normal sensitivity while aiming (tighter FOV needs finer control). */
export const AIM_SENSITIVITY_SCALE = 0.6;

/**
 * Apply a mouse delta (pixels) to look angles. Moving the mouse right turns right
 * (yaw decreases, since positive yaw turns left); moving it up looks up unless
 * invert-Y is on. Pitch is clamped to the protocol's ±MAX_PITCH.
 */
export function applyMouseDelta(
  look: LookAngles,
  dx: number,
  dy: number,
  settings: LookSettings,
  scale = 1,
): LookAngles {
  const k = (settings.mouseSensitivity / 1000) * scale;
  const ySign = settings.invertY ? 1 : -1;
  return {
    yaw: wrapAngle(look.yaw - dx * k),
    pitch: clamp(look.pitch + dy * k * ySign, -MAX_PITCH, MAX_PITCH),
  };
}
