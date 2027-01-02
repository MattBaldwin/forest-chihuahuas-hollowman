/**
 * A button that has just been hidden fades where it stood (#397, the supervisor's night fight
 * film on playable 12, upright: as the enemy died, BLOCK jumped from its slot between JUMP and
 * ATTACK to a place above JUMP, stood there fully drawn for a frame, half faded the next, then
 * went). With no threat, Use steps next to Attack and Block takes Use's place (`gatherBeside`),
 * and Block was moved at once while its fade ran.
 *
 * So: while a button shows, it goes where the layout puts it. Once hidden, it keeps the place it
 * last showed at until its fade (`BUTTON_FADE_MS`) is over; only then may it move. Presentation
 * only, for every button alike.
 */

/** The buttons' fade, ms: `.button`'s opacity transition in `TouchControls.module.css`. */
export const BUTTON_FADE_MS = 160;

interface Kept {
  x: number;
  y: number;
  shown: boolean;
  /** When it was last hidden, ms (-Infinity: not since it was first seen). */
  hiddenAt: number;
}

export class FadePlaces {
  private readonly kept = new Map<string, Kept>();

  /** Where button `id` is drawn now: the layout's (x, y), or, while fading out, its last place. */
  place(id: string, shown: boolean, x: number, y: number, now: number): { x: number; y: number } {
    const k = this.kept.get(id);
    if (shown || !k) {
      this.kept.set(id, { x, y, shown, hiddenAt: -Infinity });
      return { x, y };
    }
    if (k.shown) {
      k.shown = false;
      k.hiddenAt = now;
    }
    if (now - k.hiddenAt < BUTTON_FADE_MS) return { x: k.x, y: k.y };
    k.x = x;
    k.y = y;
    return { x, y };
  }

  /** When the last running fade ends, ms (null: none runs), for one more draw then. */
  fadeEnds(now: number): number | null {
    let end: number | null = null;
    for (const k of this.kept.values()) {
      const e = k.hiddenAt + BUTTON_FADE_MS;
      if (!k.shown && e > now) end = Math.max(end ?? e, e);
    }
    return end;
  }
}
