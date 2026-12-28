/**
 * The loading screen's picture (#353): one still for an upright phone and one for a sideways
 * phone (`scripts/loading-picture.ts` makes them). Only the one for the way the phone is held is
 * fetched, while a screen a game can start from is up, so it is there at the tap. A picture that
 * isn't there yet is never waited for: the loading screen shows its plain dark night instead,
 * and the picture fades in if it arrives.
 */
import { useEffect, useSyncExternalStore } from 'react';
import landscape from './forest-landscape.webp';
import portrait from './forest-portrait.webp';

export type Orientation = 'portrait' | 'landscape';

const PICTURES: Record<Orientation, string> = { portrait, landscape };
const ready = new Set<string>();
const asked = new Set<string>();
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};

/** The picture for `orientation`. */
export function loadingPictureUrl(orientation: Orientation): string {
  return PICTURES[orientation];
}

/** True once the picture has been fetched and decoded, so it shows on the next frame. */
export function loadingPictureReady(orientation: Orientation): boolean {
  return ready.has(PICTURES[orientation]);
}

/** Fetches and decodes the picture for `orientation`, once. Never throws: a failure only means no picture. */
export function prefetchLoadingPicture(orientation: Orientation): void {
  const url = PICTURES[orientation];
  if (asked.has(url) || typeof Image === 'undefined') return;
  asked.add(url);
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  image
    .decode()
    .then(() => {
      ready.add(url);
      tell();
    })
    .catch(() => asked.delete(url));
}

const portraitQuery = () =>
  typeof matchMedia === 'function' ? matchMedia('(orientation: portrait)') : null;

/** How the phone is held now. */
export function currentOrientation(): Orientation {
  const query = portraitQuery();
  if (query) return query.matches ? 'portrait' : 'landscape';
  return typeof innerHeight === 'number' && innerHeight < innerWidth ? 'landscape' : 'portrait';
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const query = portraitQuery();
  query?.addEventListener('change', listener);
  return () => {
    listeners.delete(listener);
    query?.removeEventListener('change', listener);
  };
}

/**
 * The way the phone is held, and whether its picture is ready, kept current as either changes
 * (turning the phone while a game loads included).
 */
export function useLoadingPicture(): { orientation: Orientation; url: string; ready: boolean } {
  const orientation = useSyncExternalStore(
    subscribe,
    currentOrientation,
    () => 'portrait' as const,
  );
  const isReady = useSyncExternalStore(
    subscribe,
    () => loadingPictureReady(orientation),
    () => false,
  );
  return { orientation, url: PICTURES[orientation], ready: isReady };
}

/**
 * While `active` (a screen a game can start from is up): fetch the picture for the way the phone
 * is held, and the other one only if the phone is turned meanwhile.
 */
export function usePrefetchLoadingPicture(active: boolean): void {
  const { orientation } = useLoadingPicture();
  useEffect(() => {
    if (active) prefetchLoadingPicture(orientation);
  }, [active, orientation]);
}
