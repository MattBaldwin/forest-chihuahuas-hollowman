/**
 * How far a body that lunges can still be carried before its chest is in someone else's (#310).
 * Both may lunge at once: each is aimed at where the other stands, and they lean well ahead of that.
 *
 * On the skeleton, as posed so far this frame. Allocates nothing per frame.
 */
import { type Object3D, Vector3 } from 'three';
import type { Trunk } from './arm-stop';

/** Between the necks of two people, chest to chest (m), and hips to head. */
const APART = 0.36;
const PERSON = 0.66;

const neck = new Vector3();
const hips = new Vector3();
const low = new Vector3();
const high = new Vector3();
const front = new Vector3();

/** How far `trunk` can go the way `root` faces (m); `Infinity` with nobody in its way. */
export function roomAhead(
  root: Object3D,
  trunk: Trunk,
  bodies: readonly { readonly trunk?: Trunk | null }[],
): number {
  trunk.head.getWorldPosition(neck);
  trunk.hips.getWorldPosition(hips);
  const size = Math.min(1.2, neck.distanceTo(hips) / PERSON);
  // (A character faces its root's -Z.)
  root.getWorldDirection(front).negate().setY(0).normalize();
  let room = Infinity;
  for (let i = 0; i < bodies.length; i++) {
    const other = bodies[i]!.trunk;
    if (!other || other === trunk) continue;
    other.hips.getWorldPosition(low);
    other.head.getWorldPosition(high);
    // Knee-high ones strike at legs: they go under.
    if (neck.y < low.y) continue;
    low.lerp(high, Math.min(1, (neck.y - low.y) / Math.max(1e-3, high.y - low.y)));
    const x = low.x - neck.x;
    const z = low.z - neck.z;
    const ahead = x * front.x + z * front.z;
    const aside = x * front.z - z * front.x;
    const apart = APART * size;
    if (ahead <= 0 || Math.abs(aside) >= apart) continue;
    room = Math.min(room, ahead - Math.sqrt(apart * apart - aside * aside));
  }
  return room;
}
