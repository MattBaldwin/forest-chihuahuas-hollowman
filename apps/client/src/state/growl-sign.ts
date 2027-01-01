import type { Figure } from '../ui/screens/chihuahuas/growl-sign';

/**
 * A crew growl's sign this picture (#465): the game scene measures it each frame (where the player's
 * figure is, which way the threat lies in the view, whether it is on the screen) and publishes it
 * here; `CrewGrowlSign` draws it without a React render. Display only.
 */
export interface GrowlSignFrame {
  /** The growl it is for. */
  id: number;
  name: string;
  /** The threat's way in the view, radians clockwise from straight ahead. */
  angle: number;
  /** The view's heading, radians (for the words' sector hold). */
  heading: number;
  /** The threat is on the screen: its own marker and body say where; no arrow. */
  inView: boolean;
  /** An edge arrow points at the threat already (#482): the words only, no arrow of the growl's own. */
  edgeArrow?: boolean;
  figure: Figure;
  /** Seconds since the growl: the sign fades over its last moments. */
  age: number;
}

let frame: GrowlSignFrame | null = null;
const listeners = new Set<(f: GrowlSignFrame | null) => void>();

/** The game scene: this picture's sign, or null for none. */
export function setGrowlSign(f: GrowlSignFrame | null): void {
  if (f === null && frame === null) return;
  frame = f;
  for (const l of listeners) l(frame);
}

export const growlSign = (): GrowlSignFrame | null => frame;

/** Called with each frame's sign (and at once with the current one); returns the unsubscribe. */
export function onGrowlSign(fn: (f: GrowlSignFrame | null) => void): () => void {
  listeners.add(fn);
  fn(frame);
  return () => listeners.delete(fn);
}
