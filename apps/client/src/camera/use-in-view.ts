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
): boolean {
  if (!rect) return false;
  const x = (rect.left + rect.right) / 2;
  const y = (rect.top + rect.bottom) / 2;
  if (x < safe.left || x > width - safe.right || y < safe.top || y > height - safe.bottom)
    return false;
  return !keepClear.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom);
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
