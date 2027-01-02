import { useSyncExternalStore } from 'react';

/**
 * Whether the "You woke at camp" card is up (#393, the supervisor: "the guide steps aside while it
 * shows"). The downed screen sets it; the guide line reads it. Presentation only.
 */
let shown = false;
const listeners = new Set<() => void>();

export function setWokeShown(next: boolean): void {
  if (shown === next) return;
  shown = next;
  for (const l of listeners) l();
}

export function wokeShown(): boolean {
  return shown;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useWokeShown(): boolean {
  return useSyncExternalStore(subscribe, wokeShown, wokeShown);
}

/**
 * When the card after waking at camp goes (#397). Upright: once the player has walked
 * `WOKE_WALK_M` from where they woke. Sideways it sits low between the stick and the buttons and
 * goes sooner (the supervisor's decision on the woke-card proposal: across the top it cost a
 * quarter of the markers' labels): once they have walked `WOKE_WALK_SIDEWAYS_M` and it has been
 * up `WOKE_MIN_SIDEWAYS_MS`. Either way, after `WOKE_MS` at most.
 */
export const WOKE_WALK_M = 2;
export const WOKE_WALK_SIDEWAYS_M = 0.5;
export const WOKE_MIN_SIDEWAYS_MS = 3000;
export const WOKE_MS = 20_000;

export function wokeGoes(walkedM: number, shownMs: number, sideways: boolean): boolean {
  if (shownMs >= WOKE_MS) return true;
  if (!sideways) return walkedM > WOKE_WALK_M;
  return walkedM > WOKE_WALK_SIDEWAYS_M && shownMs >= WOKE_MIN_SIDEWAYS_MS;
}

/** A phone held sideways, as the HUD's CSS tells it (landscape, at most 500 px high). */
export const SIDEWAYS_QUERY = '(orientation: landscape) and (max-height: 500px)';

function subscribeSideways(l: () => void): () => void {
  if (typeof matchMedia !== 'function') return () => {};
  const q = matchMedia(SIDEWAYS_QUERY);
  q.addEventListener('change', l);
  return () => q.removeEventListener('change', l);
}

function sidewaysNow(): boolean {
  return typeof matchMedia === 'function' && matchMedia(SIDEWAYS_QUERY).matches;
}

export function useSideways(): boolean {
  return useSyncExternalStore(subscribeSideways, sidewaysNow, () => false);
}
