/**
 * Where revivable downed teammates lie on screen this frame, CSS px (#397 and playable 13, the
 * reviewer: in 15 upright CROUCH stayed solid on the downed teammate's hand while only LIGHT and
 * JUMP faded). Written by the marker layer each frame, read by the touch controls each frame:
 * every control lying on such a body gives way while REVIVE is lit. A plain module, no React and
 * no three, so the HUD may read it.
 */
export interface BodyBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

let boxes: readonly BodyBox[] = [];

export function setReviveBodies(next: readonly BodyBox[]): void {
  boxes = next;
}

export function reviveBodies(): readonly BodyBox[] {
  return boxes;
}

/** Whether a control's box lies on any of `bodies` (touching counts). */
export function onABody(control: BodyBox, bodies: readonly BodyBox[]): boolean {
  return bodies.some(
    (b) =>
      control.left < b.right &&
      control.right > b.left &&
      control.top < b.bottom &&
      control.bottom > b.top,
  );
}
