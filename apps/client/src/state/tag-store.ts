/**
 * Where the interact name tag is drawn (#296 round 3): the game scene places it each frame from
 * the target's drawn outline (`camera/tag-place.ts`) and publishes it here; the HUD draws it.
 * Display only.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { TagSpot } from '../camera/tag-place';

export interface TagState {
  spot: TagSpot | null;
}

export const tagStore = createStore<TagState>()(() => ({ spot: null }));

const same = (a: TagSpot | null, b: TagSpot | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.kind === b.kind &&
    a.pointer === b.pointer &&
    Math.round(a.left) === Math.round(b.left) &&
    Math.round(a.top) === Math.round(b.top) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.aimX) === Math.round(b.aimX) &&
    Math.round(a.aimY) === Math.round(b.aimY));

/** The game scene: publish the tag's spot (null: no target on screen). Unchanged spots cost nothing. */
export function setTagSpot(spot: TagSpot | null): void {
  if (same(tagStore.getState().spot, spot)) return;
  tagStore.setState({ spot });
}

export function useTagSpot(): TagSpot | null {
  return useStore(tagStore, (s) => s.spot);
}

/** The tag's size as last drawn (the HUD measures it; the scene places it with it). */
let size = { width: 120, height: 28 };

export function setTagSize(width: number, height: number): void {
  if (width > 0 && height > 0) size = { width, height };
}

export function tagSize(): { width: number; height: number } {
  return size;
}
