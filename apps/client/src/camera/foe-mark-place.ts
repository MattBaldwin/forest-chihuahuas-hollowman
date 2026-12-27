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
