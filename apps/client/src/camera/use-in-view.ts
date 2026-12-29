import type { ScreenRect } from './prompt-place';
import type { SafeInsets } from './safe-insets';

/**
 * Whether the thing Use acts on lies in the free part of the picture (#397 blind review, rule 1:
 * in a fight Use showed for a crate behind the player, off the screen or under the buttons). Its
 * drawn box's centre is inside the safe area and under no touch control and no HUD card. Whether
 * something stands in front of it is the scene's sight test (`foe-sight.ts`). Presentation only:
 * in a fight, Use is offered only while this holds.
 */
export function inFreeView(
  rect: ScreenRect | null,
  keepClear: readonly ScreenRect[],
  safe: SafeInsets,
  width: number,
  height: number,
  margin = 0,
): boolean {
  if (!rect) return false;
  const x = (rect.left + rect.right) / 2;
  const y = (rect.top + rect.bottom) / 2;
  const m = margin;
  if (
    x < safe.left + m ||
    x > width - safe.right - m ||
    y < safe.top + m ||
    y > height - safe.bottom - m
  )
    return false;
  return !keepClear.some(
    (b) => x >= b.left - m && x <= b.right + m && y >= b.top - m && y <= b.bottom + m,
  );
}

/**
 * The margin of the free-view test's hysteresis, in CSS px (the supervisor, after `ffd741f2`): in
 * a fight the camera sways, and a thing whose centre sat on a button's or card's edge switched Use
 * on and off under the thumb. To come into view its centre must be this far inside the free part;
 * to leave, this far outside it. As `RING_CLEAR_HYSTERESIS` does for the downed ring.
 */
export const USE_VIEW_MARGIN = 12;

/** How long a change of view must last before Use follows it, in ms (the sight test as well). */
export const USE_VIEW_HOLD_MS = 250;

/**
 * Whether the thing is in free view, with hysteresis: the margin by the last answer, and a change
 * held back until it has lasted `USE_VIEW_HOLD_MS`. A new thing (or the first frame) takes its
 * answer at once: there is nothing to flicker against. Things are keyed by kind and id.
 */
export class UseViewHold {
  private target: string | null | undefined = undefined;
  private shown = false;
  private changeSince: number | null = null;

  /** The margin for this frame's geometric test: stricter to come in, looser to leave. */
  margin(target: string | null): number {
    if (target !== this.target) return USE_VIEW_MARGIN;
    return this.shown ? -USE_VIEW_MARGIN : USE_VIEW_MARGIN;
  }

  /** This frame's raw answer in, the held one out. */
  update(target: string | null, raw: boolean, now: number): boolean {
    if (target !== this.target) {
      this.target = target;
      this.shown = raw;
      this.changeSince = null;
      return raw;
    }
    if (raw === this.shown) {
      this.changeSince = null;
      return raw;
    }
    if (this.changeSince === null) this.changeSince = now;
    if (now - this.changeSince >= USE_VIEW_HOLD_MS) {
      this.shown = raw;
      this.changeSince = null;
    }
    return this.shown;
  }

  /** Out of a fight: the next fight starts fresh. */
  reset(): void {
    this.target = undefined;
    this.changeSince = null;
  }
}

/**
 * Whether Use is offered (#397 blind review, rule 1): with something in reach, and in a fight
 * only while that thing is in view. A downed teammate is offered whatever: reviving is what a
 * fight is for.
 */
export function useOffered(
  prompt: boolean,
  fighting: boolean,
  outOfView: boolean,
  reviving: boolean,
): boolean {
  return prompt && !(fighting && outOfView && !reviving);
}

/** The intents that feed or light a fire: their Use stays in a fight, its thing in view or not. */
const FUEL_INTENTS: ReadonlySet<string> = new Set(['ADD_FUEL', 'RELIGHT_FIRE']);

/**
 * Whether Use's action keeps a fire going (#397 blind review, rule 1, the supervisor's answer:
 * Feed in a fight with the fire behind you is a real emergency). By the kind of action the prompt
 * sends, never by what the thing is.
 */
export function fuelAction(
  act: { intent: { type: string } } | { refuse: string } | undefined,
): boolean {
  return !!act && 'intent' in act && FUEL_INTENTS.has(act.intent.type);
}
