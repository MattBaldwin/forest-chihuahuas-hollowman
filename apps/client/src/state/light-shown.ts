/**
 * Whether the local player's flashlight is drawn lit (#296 round 11), published by the game scene
 * each frame from `FlashlightSwitch` (the sim's state, a press shown at once), so the Light button
 * can show the same thing. By day the beam is hard to see, and the button is the only sign.
 */
let shown = false;

export function setLightShown(on: boolean): void {
  shown = on;
}

export function lightShown(): boolean {
  return shown;
}
