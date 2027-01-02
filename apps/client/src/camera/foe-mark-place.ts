import { type Camera, Vector3 } from 'three';

/**
 * When the target look's diamond is drawn (#296 round 12 final review). It sits just over the
 * chosen foe's head whenever that head shows on screen beside or above the local player. When the
 * player stands in front of the head (the foe straight behind them), no world mark is drawn at
 * all: the lit crosshair and the Attack button already say a blow lands.
 *
 * "In front of the head" is judged against the player's drawn shape, not their bounds box (which
 * is as wide as their reach and hid heads plainly beside theirs): a disc round their head, and a
 * shoulder-wide column from their neck down to their feet.
 */

/** The local player's drawn shape on screen, CSS px. */
export interface PlayerShape {
  readonly head: { readonly x: number; readonly y: number; readonly r: number };
  readonly body: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  };
}

/** A head's radius round its bone, metres (with the hair). */
export const HEAD_RADIUS = 0.14;
/** Half the shoulders' width, metres. */
export const SHOULDER_HALF = 0.21;
/** How far under the head bone the neck (the column's top) is, metres. */
export const NECK_DROP = 0.14;

const at = new Vector3();
const side = new Vector3();

function toScreen(p: Vector3, camera: Camera, width: number, height: number) {
  at.copy(p).project(camera);
  return { x: ((at.x + 1) / 2) * width, y: ((1 - at.y) / 2) * height, behind: at.z > 1 };
}

/** How many CSS px `metres` across the screen spans at `p` (along the camera's right). */
function across(p: Vector3, metres: number, camera: Camera, width: number, height: number): number {
  const a = toScreen(p, camera, width, height);
  side.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(metres).add(p);
  const b = toScreen(side, camera, width, height);
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * The player's shape from their head bone and feet (world), or null when behind the camera.
 */
export function playerShape(
  headBone: Vector3,
  feet: Vector3,
  camera: Camera,
  width: number,
  height: number,
): PlayerShape | null {
  const head = toScreen(headBone, camera, width, height);
  const foot = toScreen(feet, camera, width, height);
  if (head.behind || foot.behind) return null;
  const r = across(headBone, HEAD_RADIUS, camera, width, height);
  const neck = new Vector3(headBone.x, headBone.y - NECK_DROP, headBone.z);
  const neckAt = toScreen(neck, camera, width, height);
  const half = Math.max(
    across(neck, SHOULDER_HALF, camera, width, height),
    across(feet, SHOULDER_HALF, camera, width, height),
  );
  const cx = (neckAt.x + foot.x) / 2;
  return {
    head: { x: head.x, y: head.y, r },
    body: {
      left: cx - half,
      right: cx + half,
      top: Math.min(neckAt.y, foot.y),
      bottom: Math.max(neckAt.y, foot.y),
    },
  };
}

/** Whether the player's drawn shape covers the foe's head (its bone's point on screen). */
export function foeHeadCovered(
  head: { x: number; y: number },
  player: PlayerShape | null,
): boolean {
  if (!player) return false;
  const h = player.head;
  if (Math.hypot(head.x - h.x, head.y - h.y) <= h.r) return true;
  const b = player.body;
  return head.x >= b.left && head.x <= b.right && head.y >= b.top && head.y <= b.bottom;
}

/** The diamond's drawn half-height, px (14 px turned 45 degrees and scaled 1.3: `.foeMark`). */
export const DIAMOND_TIP = 13;
/**
 * How far over the player's outline a lifted diamond's tip stands, px. No stem fills the gap (#397
 * blind review of 6b8eaa8b, point 5: no stem may end on the player).
 */
export const LIFT_CLEAR = 14;
/** Hysteresis: a lifted diamond comes down only once the head is this far clear, px. */
export const LIFT_EXIT = 8;
/** The lift eases to its new height over about this long, s (no hop). */
export const LIFT_EASE_S = 0.15;

/** The top of the player's drawn outline at screen x (hair included), or null if x misses it. */
export function outlineTopAt(x: number, player: PlayerShape): number | null {
  const h = player.head;
  const dx = Math.abs(x - h.x);
  const tops: number[] = [];
  if (dx < h.r) tops.push(h.y - Math.sqrt(h.r * h.r - dx * dx));
  if (x >= player.body.left && x <= player.body.right) tops.push(player.body.top);
  return tops.length > 0 ? Math.min(...tops) : null;
}

/** Whether the head lies within the player's shape grown by `pad` px. */
function within(head: { x: number; y: number }, p: PlayerShape, pad: number): boolean {
  const h = p.head;
  if (Math.hypot(head.x - h.x, head.y - h.y) <= h.r + pad) return true;
  const b = p.body;
  return (
    head.x >= b.left - pad &&
    head.x <= b.right + pad &&
    head.y >= b.top - pad &&
    head.y <= b.bottom + pad
  );
}

/**
 * #397 G (the supervisor): with the foe's head covered by the player's own figure (sideways, the
 * foe straight behind them), the diamond stays at the foe's own x and is lifted only until its tip
 * clears the player's outline by `LIFT_CLEAR`, so it never reads as a mark on the player. No stem
 * (blind review of 6b8eaa8b, point 5: a stem down from it ended on the player). Not covered: as before (no lift). `wasLifted` gives hysteresis:
 * once lifted, it stays so until the head is `LIFT_EXIT` px clear of the outline.
 * Returns the lift wanted, px upward from the mark's own place (0: none).
 */
export function coveredLift(
  head: { x: number; y: number },
  markY: number,
  player: PlayerShape | null,
  wasLifted: boolean,
): { lifted: boolean; lift: number } {
  if (!player) return { lifted: false, lift: 0 };
  const lifted = wasLifted ? within(head, player, LIFT_EXIT) : foeHeadCovered(head, player);
  if (!lifted) return { lifted: false, lift: 0 };
  const top = outlineTopAt(head.x, player) ?? player.head.y - player.head.r;
  const y = top - LIFT_CLEAR - DIAMOND_TIP;
  return { lifted: true, lift: Math.max(0, markY - y) };
}

/** One frame of the lift's ease toward `target` (an exponential reaching ~95 % in `LIFT_EASE_S`). */
export function easeLift(current: number, target: number, dtS: number): number {
  const k = 1 - Math.exp((-3 * Math.max(0, dtS)) / LIFT_EASE_S);
  const next = current + (target - current) * k;
  return Math.abs(next - target) < 0.25 ? target : next;
}

/** How high over the player's head the column a diamond keeps out of reaches, px. */
export const OVER_HEAD = 60;

/** The column over the player a diamond keeps out of: their outline, and up to `OVER_HEAD`. */
export function overColumn(player: PlayerShape) {
  return {
    left: Math.min(player.body.left, player.head.x - player.head.r),
    right: Math.max(player.body.right, player.head.x + player.head.r),
    top: player.head.y - player.head.r - OVER_HEAD,
    bottom: player.body.bottom,
  };
}

/**
 * #397 follow-up 2: whether a diamond at `spot` stands on or over the player (meets their column,
 * grown by `pad` px, for hysteresis). Over the player it reads as their own mark, whether the
 * foe's head is hidden or just peeks beside or over theirs.
 */
export function overPlayer(spot: { x: number; y: number }, player: PlayerShape, pad = 0): boolean {
  const c = overColumn(player);
  return (
    spot.x + DIAMOND_TIP > c.left - pad &&
    spot.x - DIAMOND_TIP < c.right + pad &&
    spot.y + DIAMOND_TIP > c.top - pad &&
    spot.y - DIAMOND_TIP < c.bottom + pad
  );
}

/** How far a side-placed diamond's edge stands off the player's outline, px. */
export const SIDE_CLEAR = 6;

/**
 * #397 follow-up 2 (the supervisor: "foe behind the player: move the diamond sideways to the
 * visible part of the foe"; the lift above still sat over the player's own head, 10 and 20
 * sideways). With the foe's head covered by the player's figure: the diamond goes just over the
 * highest part of the foe that shows beside the player (`parts`: its bones on screen, CSS px),
 * moved out until it clears the player's outline. Null when no part shows: then no diamond (the
 * lit crosshair and Attack say a blow lands).
 */
export function sideSpot(
  parts: readonly { readonly x: number; readonly y: number }[],
  player: PlayerShape,
): { x: number; y: number } | null {
  const shown = parts.filter((p) => !within(p, player, 2));
  if (shown.length === 0) return null;
  const top = shown.reduce((a, b) => (b.y < a.y ? b : a));
  const { left, right } = overColumn(player);
  const mid = (left + right) / 2;
  const reach = DIAMOND_TIP + SIDE_CLEAR;
  let x = top.x;
  if (x > left - reach && x < right + reach) x = x < mid ? left - reach : right + reach;
  return { x, y: top.y - DIAMOND_TIP - SIDE_CLEAR };
}

/**
 * #397 follow-up 2 (the supervisor's gate, frame 581): on a side change the diamond eases across
 * to its new side, and the keep-out was judged on the place it eases to, not the place drawn; one
 * frame stood 1.1 px inside the player's column. This is the keep-out on the drawn place:
 * `at` (this frame's eased place) meeting the player's column while `target` (where it eases to)
 * stands clear is moved the least way that clears it on `target`'s side: out to the left or
 * right edge, or up over the column. `at` is returned as is otherwise.
 */
export function clearOfPlayer(
  at: { x: number; y: number },
  target: { x: number; y: number },
  player: PlayerShape | null,
): { x: number; y: number } {
  if (!player || !overPlayer(at, player) || overPlayer(target, player)) return at;
  const c = overColumn(player);
  const edge = DIAMOND_TIP + 0.5;
  const ways: { x: number; y: number }[] = [];
  if (target.x + DIAMOND_TIP <= c.left) ways.push({ x: Math.min(at.x, c.left - edge), y: at.y });
  if (target.x - DIAMOND_TIP >= c.right) ways.push({ x: Math.max(at.x, c.right + edge), y: at.y });
  if (target.y + DIAMOND_TIP <= c.top) ways.push({ x: at.x, y: Math.min(at.y, c.top - edge) });
  if (target.y - DIAMOND_TIP >= c.bottom)
    ways.push({ x: at.x, y: Math.max(at.y, c.bottom + edge) });
  if (ways.length === 0) return at;
  const moved = (w: { x: number; y: number }) => Math.hypot(w.x - at.x, w.y - at.y);
  return ways.reduce((a, b) => (moved(b) < moved(a) ? b : a));
}
