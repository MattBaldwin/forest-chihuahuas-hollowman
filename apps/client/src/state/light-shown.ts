/**
 * Whether the local player's flashlight is drawn lit (#296 round 11), published by the game scene
 * each frame from `FlashlightSwitch` (the sim's state, a press shown at once), so the Light button
 * can show the same thing. By day the beam is hard to see, and the button is the only sign.
 *
 * Listeners hear each change (#397): the button used to read this only when the touch overlay
 * redrew, which is on a touch, just before the sim switches, so it showed the light one press
 * behind (tap: still unlit while the beam was on).
 */
let shown = false;
const listeners = new Set<() => void>();

/** The game scene, each frame. An unchanged value costs nothing. */
export function setLightShown(on: boolean): void {
  if (on === shown) return;
  shown = on;
  for (const l of listeners) l();
}

export function lightShown(): boolean {
  return shown;
}

/** Called on each change; returns the unsubscribe. */
export function onLightShown(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
