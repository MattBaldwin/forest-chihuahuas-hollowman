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
