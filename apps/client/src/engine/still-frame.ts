/**
 * Whether the game scene draws a frame (#354). While single player is paused (the inventory or
 * another full-screen panel is open) nothing in the world moves, so the world is drawn once and
 * the canvas keeps that picture: a WebGL canvas that is not drawn to keeps showing its last frame.
 * That saves a phone the cost of redrawing an unchanged world, every frame, for as long as a
 * panel is open.
 *
 * Anything that changes what the held picture should show asks for one more frame with
 * `invalidate`: a resize or rotation, a settings change, a restored graphics context, the tab
 * shown again, a change to the game state (an item worn or dropped), or content that finished
 * loading late (`requestRedraw`). Co-op never pauses, so it always draws.
 */
export class StillFrame {
  /** Whether the held picture is up to date (only meaningful while paused). */
  private current = false;
  private drawn = 0;

  /** Something that shows changed: the next paused frame is drawn. */
  invalidate(): void {
    this.current = false;
  }

  /** Whether to draw this frame. Every frame is drawn unless `paused`. */
  shouldDraw(paused: boolean): boolean {
    if (!paused) {
      this.current = false;
      this.drawn++;
      return true;
    }
    if (this.current) return false;
    this.current = true;
    this.drawn++;
    return true;
  }

  /** Frames drawn so far (for tests). */
  get framesDrawn(): number {
    return this.drawn;
  }
}

const listeners = new Set<() => void>();

/**
 * Something drawn changed outside a frame (an asset or model finished loading, scenery shown or
 * hidden): a paused scene draws once more, so its held picture includes it.
 */
export function requestRedraw(): void {
  for (const listener of listeners) listener();
}

/** Call `listener` on every `requestRedraw`. Returns the unsubscribe. */
export function onRedrawRequest(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True when `value` is not the one seen last time (by identity); remembers it. */
export function changedSince<T>(): (value: T) => boolean {
  let last: T | typeof UNSEEN = UNSEEN;
  return (value) => {
    if (value === last) return false;
    last = value;
    return true;
  };
}
const UNSEEN: unique symbol = Symbol('unseen');
