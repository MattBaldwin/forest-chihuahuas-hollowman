/**
 * Whether the primary pointer is a finger (a phone or tablet), not a mouse (#198). The game is
 * made for desktop (no touch controls in v1), but the preview is opened on phones, and there it
 * should not show mouse and keyboard hints or chase a desktop frame rate.
 */
export function touchPrimary(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/**
 * Dynamic resolution's frame-rate target on a touch device (#198, ADR 0038). Chasing 60 fps
 * there dropped a phone's render scale to the preset's floor (0.6 of a 2× cap: 1.2 pixels per
 * point on a 3× screen), and thin branches and leaf cards broke into stair steps. The scene's
 * cost grows about linearly with pixels drawn, so a 30 fps target holds roughly twice the pixels
 * of the floor before stepping down.
 */
export const TOUCH_TARGET_FPS = 30;
