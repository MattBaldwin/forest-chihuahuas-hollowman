/**
 * Where teammates standing on their feet are drawn on screen this frame, CSS px (#397 blind review
 * of 6b8eaa8b, point 46: a teammate stood under LIGHT, USE and JUMP, hidden by them). Written by the
 * game scene each frame, read by the touch controls each frame: a control lying on one fades to
 * half while nobody touches it. Not the local player, not the downed, not the Hollowed (a control
 * never fades over a foe in a fight). A plain module, no React and no three, so the HUD may read it.
 */
export interface MateBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

let boxes: readonly MateBox[] = [];

export function setMatesOnScreen(next: readonly MateBox[]): void {
  boxes = next;
}

export function matesOnScreen(): readonly MateBox[] {
  return boxes;
}
