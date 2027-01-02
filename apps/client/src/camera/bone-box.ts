import { Vector3, type Camera, type Object3D } from 'three';
import type { ScreenRect } from './prompt-place';

const at = new Vector3();
const q = new Vector3();
const AROUND = [
  [0, 0, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
] as const;

/**
 * The screen box (CSS px) of a skinned body's bones, each padded by `pad` metres every way (#397
 * follow-up): what a body covers in any pose, lying or rising, where an upright box round its
 * feet would miss a body lying along the ground. Null when no bone is in front of the camera.
 * `head` is the world height of the bone named `Head`, if any.
 */
export function boneScreenBox(
  body: Object3D,
  camera: Camera,
  width: number,
  height: number,
  pad = 0.15,
): (ScreenRect & { head: number | null }) | null {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  let head: number | null = null;
  body.updateWorldMatrix(true, true);
  body.traverse((o) => {
    if (!(o as { isBone?: boolean }).isBone) return;
    o.getWorldPosition(at);
    if (o.name === 'Head') head = at.y;
    for (const [dx, dy, dz] of AROUND) {
      q.set(at.x + dx * pad, at.y + dy * pad, at.z + dz * pad).project(camera);
      if (q.z > 1) continue;
      const x = ((q.x + 1) / 2) * width;
      const y = ((1 - q.y) / 2) * height;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  });
  return left === Infinity ? null : { left, top, right, bottom, head };
}
