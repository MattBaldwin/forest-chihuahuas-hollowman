/**
 * Whether the camera may go over the other shoulder for a trunk (#412, #421): not in a fight (the
 * fight room has its own camera) and not while aiming, when it looks from the player's own side.
 */
export function shoulderCalm(now: { fighting: boolean; aiming: boolean }): boolean {
  return !now.fighting && !now.aiming;
}
