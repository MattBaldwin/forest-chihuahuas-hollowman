/**
 * Where the thing Use acts on lies when it is out of the picture (#397 blind review of 2ec8df25,
 * must 8: "Camp fire" stood beside Use with no fire in view). The name beside Use then says which
 * way to turn: behind you, or to your left or right. In front and inside the picture (hidden
 * behind something, or under a control) it says nothing more: the player faces it.
 */
import { Vector3, type Camera, type PerspectiveCamera } from 'three';
import type { OffView } from './off-view-words';

export { OFF_VIEW_WORDS, type OffView } from './off-view-words';

/**
 * From a point in the camera's space (x right, z toward the viewer: the camera looks down -z)
 * and the tangent of half the picture's width angle: where it lies, or null when it is in front
 * within the picture's width. Up to 120° off the way the camera looks it is to that side; past
 * that, behind.
 */
export function offViewSide(cx: number, cz: number, tanHalfWidth: number): OffView | null {
  const off = Math.abs(Math.atan2(cx, -cz));
  if (off <= Math.atan(tanHalfWidth)) return null;
  if (off <= (120 * Math.PI) / 180) return cx < 0 ? 'LEFT' : 'RIGHT';
  return 'BEHIND';
}

const p = new Vector3();

/** `offViewSide` for a world point, through the scene's camera. */
export function offViewOf(
  camera: Camera,
  at: { x: number; y: number; z: number },
  aspect: number,
): OffView | null {
  p.set(at.x, at.y, at.z).applyMatrix4(camera.matrixWorldInverse);
  const fov = (camera as PerspectiveCamera).fov ?? 60;
  const tanHalfWidth = Math.tan((fov * Math.PI) / 360) * aspect;
  return offViewSide(p.x, p.z, tanHalfWidth);
}
