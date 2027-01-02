import { useSyncExternalStore } from 'react';

/**
 * Whether the prompt to name a recruit is up (#397 follow-up, item 9: after recruiting, the guide
 * card lay over the name card, both at the top). The name prompt sets it while it is mounted; the
 * guide line reads it and steps aside, as it does for the card after waking. Presentation only.
 */
let shown = false;
const listeners = new Set<() => void>();

export function setNamingShown(next: boolean): void {
  if (shown === next) return;
  shown = next;
  for (const l of listeners) l();
}

export function namingShown(): boolean {
  return shown;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useNamingShown(): boolean {
  return useSyncExternalStore(subscribe, namingShown, namingShown);
}
