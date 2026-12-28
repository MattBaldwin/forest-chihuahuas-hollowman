/**
 * Whether the local player's flashlight is drawn lit (#296 round 11), published by the game scene
 * each frame from `FlashlightSwitch` (the sim's state, a press shown at once), so the Light button
 * can show the same thing. By day the beam is hard to see, and the button is the only sign.
 *
 * Only a change reaches listeners (#421 review): the button redraws when the light switches, not
 * on every frame. A quick tap ends before the light has switched, so the switch itself has to
 * redraw it.
 */
let shown = false;
const listeners = new Set<(on: boolean) => void>();

export function setLightShown(on: boolean): void {
  if (shown === on) return;
  shown = on;
  for (const listener of listeners) listener(on);
}

export function lightShown(): boolean {
  return shown;
}

/** Called each time the light is shown switched on or off; returns the unsubscribe. */
export function onLightShown(listener: (on: boolean) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
