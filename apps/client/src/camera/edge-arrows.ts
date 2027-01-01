/**
 * Where the arrows to enemies out of the picture stand (#484). Each keeps its enemy, its side and its
 * height: with two of them running up behind the player, arrows that went with the heads hopped through
 * four places in 0.7 s. A change, when there has to be one, is a fade out and a fade in, never a jump.
 */
import type { EntityId } from '@fch/protocol';

/** One side is given up for the other only this far past straight behind (rad), ... */
const PAST = (20 * Math.PI) / 180;
/** ... once they have been there for so long, and so long after the last change (ms). */
const STAYS = 200;
const AGAIN = 500;
/** How long an arrow takes to fade (ms): the CSS's `.foeArrow` says the same. */
export const ARROW_FADE = 250;

export type Side = -1 | 1;

/**
 * The height for an arrow on `side`: `at` if that is still clear (NaN: it has none yet), else another;
 * NaN for nowhere.
 */
export type Height = (place: number, side: Side, at: number) => number;

interface Place {
  id: EntityId | null;
  side: Side;
  y: number;
  /** When it last changed sides, and since when they are over there (ms; -1: they are not). */
  changed: number;
  over: number;
  /** Where it was drawn last, whether it still is, and when it began to fade (ms). */
  drawnSide: Side;
  drawnY: number;
  drawn: boolean;
  hidden: number;
}

const fresh = (): Place => ({
  id: null,
  side: 1,
  y: Number.NaN,
  changed: -1e6,
  over: -1,
  drawnSide: 1,
  drawnY: Number.NaN,
  drawn: false,
  hidden: -1e6,
});

export class EdgeArrows {
  private readonly places: readonly Place[];

  constructor(places: number) {
    this.places = Array.from({ length: places }, fresh);
  }

  /** The side and the height this one has or is about to have, or null: no other may stand there. */
  kept(place: number): Readonly<{ side: Side; y: number }> | null {
    const p = this.places[place];
    return p && p.id !== null && !Number.isNaN(p.y) ? p : null;
  }

  /**
   * This picture, at `now` (ms). `id`: whom the arrow is for, or null; `aside`: how far to the right of
   * the look they are (rad, to the left negative). Returns the side and height to draw it at, or null.
   */
  step(
    place: number,
    id: EntityId | null,
    aside: number,
    now: number,
    height: Height,
  ): Readonly<{ side: Side; y: number }> | null {
    const p = this.places[place]!;
    if (id === null) {
      p.id = null;
      this.hide(p, now);
      return null;
    }
    const side: Side = aside < 0 ? -1 : 1;
    if (id !== p.id) {
      p.id = id;
      p.side = side;
      p.y = Number.NaN;
      p.over = -1;
      p.changed = now;
    } else if (side === p.side || Math.abs(aside) > Math.PI - PAST) p.over = -1;
    else {
      if (p.over < 0) p.over = now;
      if (now - p.over >= STAYS && now - p.changed >= AGAIN) {
        p.side = side;
        p.y = Number.NaN;
        p.over = -1;
        p.changed = now;
      }
    }
    p.y = height(place, p.side, p.y);
    if (Number.isNaN(p.y)) {
      this.hide(p, now);
      return null;
    }
    if (p.side !== p.drawnSide || p.y !== p.drawnY) {
      this.hide(p, now);
      if (now - p.hidden < ARROW_FADE) return null;
      p.drawnSide = p.side;
      p.drawnY = p.y;
    }
    p.drawn = true;
    return p;
  }

  private hide(p: Place, now: number): void {
    if (p.drawn) p.hidden = now;
    p.drawn = false;
  }
}
