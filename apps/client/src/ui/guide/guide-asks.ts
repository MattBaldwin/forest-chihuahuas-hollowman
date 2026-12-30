import { useSyncExternalStore } from 'react';
import type { GuideControl } from '@fch/content';

/**
 * The control the guide's shown step asks for (#397 rule 5, "one gold thing"): while it is set,
 * that control is the brightest on screen and every other lit control is calm. Set by the guide
 * line, read by the touch controls and the pack button. Presentation only.
 */
let asks: GuideControl | null = null;
const listeners = new Set<() => void>();

export function setGuideAsks(next: GuideControl | null): void {
  if (next === asks) return;
  asks = next;
  for (const l of listeners) l();
}

export function guideAsks(): GuideControl | null {
  return asks;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useGuideAsks(): GuideControl | null {
  return useSyncExternalStore(subscribe, guideAsks, guideAsks);
}

/** The touch button a control is, or null for the stick and the pack (drawn elsewhere). */
export function askedButton(control: GuideControl | null): string | null {
  switch (control) {
    case 'USE':
      return 'interact';
    case 'LIGHT':
      return 'flashlight';
    case 'ATTACK':
      return 'attack';
    default:
      return null;
  }
}

/**
 * How a touch button is lit while the guide asks for `control` (#397 rule 5):
 * - `GUIDED`: it is what the guide asks for, and it can be used now (a grey Use is never lit).
 * - `CALM`: the guide asks for something else; the button keeps its state but not the gold.
 * - `PLAIN`: the guide asks for nothing; the usual look.
 */
export type GuideLight = 'GUIDED' | 'CALM' | 'PLAIN';

export function guideLight(
  control: GuideControl | null,
  button: string,
  usable: boolean,
): GuideLight {
  if (control === null) return 'PLAIN';
  return askedButton(control) === button && usable ? 'GUIDED' : 'CALM';
}
