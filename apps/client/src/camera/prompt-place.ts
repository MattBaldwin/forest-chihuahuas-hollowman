/**
 * Where the interact prompt goes so it never covers what it names (#296).
 *
 * The prompt used to sit at a fixed distance from the crosshair. On a short landscape phone that
 * is exactly where anything a step ahead is drawn, so "Open Camp stash" covered the stash. Now the
 * game scene projects the target's bounds to the screen each frame, and the prompt is anchored
 * just above them, never over them (the owner's review: "Search Backpack" covered the backpack).
 * Only when the target reaches too high for that (it then fills the top of the view) does this
 * module pick another spot clear of the target, the crosshair and the HUD's corners. The spot goes
 * to CSS as `--prompt-bottom` (the prompt's bottom edge, in px from the top), as `--crosshair-y`
 * does. Without a target on screen the stylesheet's own default applies.
 */
import { Vector3, type Camera } from 'three';

/** A rectangle on screen, CSS px from the top left. */
export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PromptLayout {
  /** Viewport size, CSS px. */
  width: number;
  height: number;
  /** The crosshair's height, CSS px from the top. */
  crosshairY: number;
  /** Upright with a coarse pointer (the stylesheet's upright rule, `InteractPrompt.module.css`). */
  portrait: boolean;
  /** Touch controls are on screen. */
  touch: boolean;
  /**
   * The touch buttons' boxes, shown or not (#296): the band stops above any under the prompt's
   * width, so the prompt never covers a button, Use included (it shows with the prompt).
   */
  keepClear?: readonly ScreenRect[];
}

/** Where the prompt went: which rule, and its bottom edge (CSS px from the top). */
export interface PromptSpot {
  kind: SpotKind;
  bottom: number;
}

export type SpotKind = 'DEFAULT' | 'ABOVE_TARGET' | 'BELOW_TARGET' | 'ABOVE_AIM' | 'BELOW_AIM';

/** Tallest the prompt gets (the channel button with its ring), px. */
export const PROMPT_HEIGHT = 56;
/** Widest the prompt is planned for (it is centred), px. */
export const PROMPT_WIDTH = 300;
/** Kept clear around the target's drawn bounds, px. */
const TARGET_GAP = 10;
/** Kept clear above a touch button, px. */
const CONTROL_GAP = 8;
/** Kept clear above and below the crosshair's centre, px. */
const AIM_CLEAR = 20;

/**
 * The band the prompt may use, top and bottom (px). It stays under the top corners' HUD (the
 * phase clock and buttons reach the middle on an upright phone) and above the touch controls
 * (upright they start about two thirds down; sideways they sit in the bottom corners, with the
 * XP bar bottom left), so it stays within a thumb's reach of the Use button.
 */
export function promptBand(l: PromptLayout): { top: number; bottom: number } {
  const band =
    l.portrait && l.touch
      ? { top: 136, bottom: Math.round(l.height * 0.68) }
      : l.touch
        ? { top: 40, bottom: l.height - 60 }
        : { top: 64, bottom: l.height - 96 };
  const { left, right } = promptSpan(l);
  for (const c of l.keepClear ?? []) {
    if (c.right <= left || c.left >= right) continue;
    band.bottom = Math.min(band.bottom, Math.floor(c.top - CONTROL_GAP));
  }
  return band;
}

/** The prompt's left and right edges (it is centred), px. */
function promptSpan(l: PromptLayout): { left: number; right: number } {
  const half = Math.min(PROMPT_WIDTH, l.width - 32) / 2;
  return { left: l.width / 2 - half, right: l.width / 2 + half };
}

/** The spot the stylesheet would use on its own, as a bottom edge. */
export function defaultBottom(l: PromptLayout): number {
  // Matches InteractPrompt.module.css: upright on a touch screen, in the sky band above the
  // horizon; otherwise 72px under the crosshair.
  if (l.portrait) return l.crosshairY - 0.095 * l.height - 12;
  return l.crosshairY + 72 + 44;
}

/** A spot's bottom edge in whole pixels, rounded away from what it keeps clear of. */
function spotBottom(kind: SpotKind, l: PromptLayout, t: ScreenRect): number {
  switch (kind) {
    case 'DEFAULT':
      return Math.round(defaultBottom(l));
    case 'ABOVE_TARGET':
      return Math.floor(t.top - TARGET_GAP);
    case 'BELOW_TARGET':
      return Math.ceil(t.bottom + TARGET_GAP + PROMPT_HEIGHT);
    case 'ABOVE_AIM':
      return Math.floor(l.crosshairY - AIM_CLEAR - 4);
    case 'BELOW_AIM':
      return Math.ceil(l.crosshairY + AIM_CLEAR + 4 + PROMPT_HEIGHT);
  }
}

/** How much of the prompt's box at `bottom` overlaps the target (px², 0 when clear). */
export function overlapWithTarget(bottom: number, l: PromptLayout, t: ScreenRect): number {
  const { left, right } = promptSpan(l);
  const top = bottom - PROMPT_HEIGHT;
  const w = Math.min(right, t.right + TARGET_GAP) - Math.max(left, t.left - TARGET_GAP);
  const h = Math.min(bottom, t.bottom + TARGET_GAP) - Math.max(top, t.top - TARGET_GAP);
  return w > 0 && h > 0 ? w * h : 0;
}

function inBand(bottom: number, l: PromptLayout): boolean {
  const band = promptBand(l);
  return bottom - PROMPT_HEIGHT >= band.top && bottom <= band.bottom;
}

function clearOfAim(bottom: number, l: PromptLayout): boolean {
  return bottom <= l.crosshairY - AIM_CLEAR || bottom - PROMPT_HEIGHT >= l.crosshairY + AIM_CLEAR;
}

/**
 * Spots that can put the prompt above the target, best first. Upright on a touch screen the
 * usual spot is in the sky above the horizon (#273), so it comes first whenever it is above the
 * target; otherwise right above the target does.
 */
function aboveFirst(l: PromptLayout): readonly SpotKind[] {
  return l.portrait && l.touch
    ? ['DEFAULT', 'ABOVE_TARGET', 'ABOVE_AIM']
    : ['ABOVE_TARGET', 'DEFAULT', 'ABOVE_AIM'];
}

/**
 * The order spots are tried in when the prompt can't sit above the target (it reaches the top of
 * the band). Sideways the thumbs are low, so below comes first; upright the path ahead is below
 * the crosshair, so above does.
 */
function fallbacks(l: PromptLayout): readonly SpotKind[] {
  return l.portrait && l.touch
    ? ['DEFAULT', 'ABOVE_TARGET', 'ABOVE_AIM', 'BELOW_TARGET', 'BELOW_AIM']
    : ['DEFAULT', 'BELOW_TARGET', 'ABOVE_TARGET', 'BELOW_AIM', 'ABOVE_AIM'];
}

/**
 * The spot for a target drawn at `target`, or null to keep the stylesheet's default (no target,
 * or one entirely off screen). Above the target whenever there is room: right above it, else the
 * usual spot or just above the crosshair if those are above it (a target straddling the crosshair
 * leaves no room right above it); upright on a touch screen, the usual spot in the sky first. Only a target reaching the top of the band gets another clear
 * spot. `previous` is kept while it is still clear (and above, if anything is), so the prompt does
 * not hop between spots as the camera sways.
 */
export function placePrompt(
  target: ScreenRect | null,
  l: PromptLayout,
  previous: SpotKind | null = null,
): PromptSpot | null {
  if (
    !target ||
    target.right < 0 ||
    target.left > l.width ||
    target.bottom < 0 ||
    target.top > l.height
  )
    return null;
  const fits = (kind: SpotKind): number | null => {
    const bottom = spotBottom(kind, l, target);
    return inBand(bottom, l) && clearOfAim(bottom, l) && overlapWithTarget(bottom, l, target) === 0
      ? bottom
      : null;
  };
  const above = (kind: SpotKind): number | null => {
    const bottom = fits(kind);
    return bottom !== null && bottom <= target.top - TARGET_GAP ? bottom : null;
  };
  for (const kind of previous ? [previous, ...aboveFirst(l)] : aboveFirst(l)) {
    const bottom = above(kind);
    if (bottom !== null) return { kind, bottom };
  }
  for (const kind of previous ? [previous, ...fallbacks(l)] : fallbacks(l)) {
    const bottom = fits(kind);
    if (bottom !== null) return { kind, bottom };
  }
  // Nothing fully clear (a target filling the screen): the in-band spot that covers the least.
  let best: PromptSpot | null = null;
  let least = Infinity;
  for (const kind of fallbacks(l)) {
    const bottom = spotBottom(kind, l, target);
    if (!inBand(bottom, l) || !clearOfAim(bottom, l)) continue;
    const covered = overlapWithTarget(bottom, l, target);
    if (covered < least) {
      least = covered;
      best = { kind, bottom };
    }
  }
  return best;
}

/** A cylinder standing on the ground, as the picker reports a target (`TargetBounds`). */
export interface StandingBounds {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  /** Its model's drawn outline points, turned by `yaw` and scaled by `scale` (#296 round 3). */
  shape?: { readonly points: Float32Array } | undefined;
  yaw?: number;
  scale?: number;
}

const corner = new Vector3();

/**
 * The screen rectangle (CSS px) around a target drawn by `camera` in a `width` × `height`
 * viewport: its drawn outline's points projected, or without one its bounding box's corners. Null when any corner is behind the
 * camera (the box then has no sensible rectangle; the target is beside or behind the player).
 * Writes `out` and returns it.
 */
export function projectBounds(
  b: StandingBounds,
  camera: Camera,
  width: number,
  height: number,
  out: ScreenRect,
  tops?: number[],
): ScreenRect | null {
  if (tops) tops.length = 0;
  out.left = Infinity;
  out.top = Infinity;
  out.right = -Infinity;
  out.bottom = -Infinity;
  const pts = b.shape?.points;
  const n = pts ? pts.length / 3 : 8;
  const s = b.scale ?? 1;
  const cos = Math.cos(b.yaw ?? 0);
  const sin = Math.sin(b.yaw ?? 0);
  for (let i = 0; i < n; i++) {
    if (pts) {
      // The drawn outline (three.js turns +x towards -z for a positive yaw about +y).
      const px = pts[i * 3]! * s;
      const pz = pts[i * 3 + 2]! * s;
      corner.set(b.x + px * cos + pz * sin, b.y + pts[i * 3 + 1]! * s, b.z - px * sin + pz * cos);
    } else {
      corner.set(
        b.x + (i & 1 ? b.radius : -b.radius),
        b.y + (i & 2 ? b.height : 0),
        b.z + (i & 4 ? b.radius : -b.radius),
      );
    }
    corner.project(camera);
    if (corner.z > 1 || corner.z < -1) return null;
    const x = ((corner.x + 1) / 2) * width;
    const y = ((1 - corner.y) / 2) * height;
    // The outline's top points (all but its four ground corners, `DrawnShape`), for `tops`.
    if (tops && pts && i < n - 4) tops.push(x, y);
    if (x < out.left) out.left = x;
    if (x > out.right) out.right = x;
    if (y < out.top) out.top = y;
    if (y > out.bottom) out.bottom = y;
  }
  return out;
}

let current: number | null = null;

/** The game scene: publish the prompt's spot (null: the stylesheet's default). */
export function setPromptBottom(bottom: number | null): void {
  if (bottom === current) return;
  current = bottom;
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (bottom === null) {
    root.style.removeProperty('--prompt-bottom');
    delete root.dataset.promptPlaced;
  } else {
    root.style.setProperty('--prompt-bottom', `${bottom}px`);
    root.dataset.promptPlaced = 'true';
  }
}
