/**
 * Where the interact name tag is drawn (#296 round 3): the game scene places it each frame from
 * the target's drawn outline (`camera/tag-place.ts`) and publishes it here; the HUD draws it.
 * Display only.
 */
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import type { OffView } from '../camera/off-view-words';
import type { TagSpot } from '../camera/tag-place';

export interface TagState {
  spot: TagSpot | null;
  /** The Use button carries the target's name (no tag, held steady: `camera/tag-hold.ts`). */
  nameOnUse: boolean;
  /**
   * In a fight, the thing Use acts on is out of the free part of the picture (off it, under a
   * control or card, or hidden behind something): Use is not offered (#397 blind review, rule 1).
   */
  useOutOfView: boolean;
  /**
   * With the name on Use, which way its thing lies when it is out of the picture (#397 blind
   * review of 2ec8df25, must 8: "Camp fire" with no fire in view). Null in view, or facing it.
   */
  useWhere: OffView | null;
  /**
   * In a fight (the supervisor, 02:30Z): no tag anywhere, not by its thing and not at the
   * default spot. A "Cooler" tag stood at the top of the screen over the vitals while Use was
   * dark; the quiet ring alone marks the thing, and Use names it only as the last resort.
   */
  fightQuiet: boolean;
}

export const tagStore = createStore<TagState>()(() => ({
  spot: null,
  nameOnUse: false,
  useOutOfView: false,
  useWhere: null,
  fightQuiet: false,
}));

/** The game scene: whether the prompt is in a fight's quiet (no tag anywhere). */
export function setFightQuiet(quiet: boolean): void {
  if (tagStore.getState().fightQuiet !== quiet) tagStore.setState({ fightQuiet: quiet });
}

export function useFightQuiet(): boolean {
  return useStore(tagStore, (s) => s.fightQuiet);
}

/** The game scene: which way Use's thing lies, out of the picture (must 8). */
export function setUseWhere(where: OffView | null): void {
  if (tagStore.getState().useWhere !== where) tagStore.setState({ useWhere: where });
}

export function useUseWhere(): OffView | null {
  return useStore(tagStore, (s) => s.useWhere);
}

/** The game scene: whether, in a fight, Use's thing is out of view (rule 1). */
export function setUseOutOfView(out: boolean): void {
  if (tagStore.getState().useOutOfView !== out) tagStore.setState({ useOutOfView: out });
}

const same = (a: TagSpot | null, b: TagSpot | null): boolean =>
  a === b ||
  (!!a &&
    !!b &&
    a.kind === b.kind &&
    a.pointer === b.pointer &&
    Math.round(a.left) === Math.round(b.left) &&
    Math.round(a.top) === Math.round(b.top) &&
    Math.round(a.width) === Math.round(b.width) &&
    Math.round(a.height) === Math.round(b.height) &&
    Math.round(a.aimX) === Math.round(b.aimX) &&
    Math.round(a.aimY) === Math.round(b.aimY));

/**
 * The game scene: publish the tag's spot (null: no tag) and whether Use carries the name
 * (default: whenever there is no tag). Unchanged values cost nothing.
 */
export function setTagSpot(spot: TagSpot | null, nameOnUse: boolean = spot === null): void {
  if (pinned) return;
  const s = tagStore.getState();
  if (same(s.spot, spot) && s.nameOnUse === nameOnUse) return;
  tagStore.setState({ spot, nameOnUse });
}

/** Set by `pinTagSpot`: the scene's spots are ignored while a check holds the tag in place. */
let pinned = false;

/**
 * Debug handle only (`__FCH__.tag`): hold the tag at `spot`, ignoring the scene, so a check can
 * look at its drawn card at every side and edge; `null` hands it back to the scene. `onUse`
 * (with a null spot): hold the name beside Use instead, as when no tag fits by its object.
 */
export function pinTagSpot(spot: TagSpot | null, onUse = false): void {
  pinned = spot !== null || onUse;
  tagStore.setState({ spot, nameOnUse: spot === null && onUse });
}

export function useNameOnUse(): boolean {
  return useStore(tagStore, (s) => s.nameOnUse);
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

/**
 * The local player's drawn box on screen this frame (null: not drawn), as the scene placed the
 * tag with it (#296 round 11): other notes keep off the player too. Read each frame; no renders.
 */
let player: { left: number; top: number; right: number; bottom: number } | null = null;

/** Set by `pinPlayerBox`: the scene's player box is ignored while a check holds one. */
let playerPinned = false;

/**
 * Debug handle only (`__FCH__.tag.pinPlayer`): hold the player's box on screen at `box`, so a
 * check can stand the player where a fight camera puts them (#393: level with Use); `null` hands
 * it back to the scene.
 */
export function pinPlayerBox(
  box: { left: number; top: number; right: number; bottom: number } | null,
): void {
  playerPinned = false;
  setPlayerBox(box);
  playerPinned = box !== null;
}

export function setPlayerBox(
  box: { left: number; top: number; right: number; bottom: number } | null,
): void {
  if (playerPinned) return;
  player = box ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom } : null;
}

export function playerBox(): { left: number; top: number; right: number; bottom: number } | null {
  return player;
}

/**
 * The screen box of the ring round the thing Use names, while it is drawn (#397 review F, 11
 * upright: "Your pack" lay on the ring, and the stick's resting ring across the pack). The name
 * beside Use keeps off it, and the resting stick ring fades where it lies on it. Per frame.
 */
let namedRing: { left: number; top: number; right: number; bottom: number } | null = null;

export function setNamedRingBox(
  box: { left: number; top: number; right: number; bottom: number } | null,
): void {
  namedRing = box ? { left: box.left, top: box.top, right: box.right, bottom: box.bottom } : null;
}

export function namedRingBox(): {
  left: number;
  top: number;
  right: number;
  bottom: number;
} | null {
  return namedRing;
}

/** Whether a circle (centre, radius) touches a box. */
export function circleOnBox(
  c: { x: number; y: number; r: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  const x = Math.max(b.left, Math.min(c.x, b.right));
  const y = Math.max(b.top, Math.min(c.y, b.bottom));
  return Math.hypot(c.x - x, c.y - y) < c.r;
}
