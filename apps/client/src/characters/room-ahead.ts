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
/** Half a shin's thickness (m). */
const SHIN = 0.072;
/** Faster than this it walks (m/s). */
const WALKS = 0.5;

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
    if (neck.y < low.y) {
      // Knee-high ones strike at legs, and stop at the nearer shin. (Someone walking off takes it
      // along: stopped there, the claws would fall short.)
      if (!other.legs || (other.speed ?? 0) > WALKS) continue;
      for (let k = 0; k < other.legs.length; k++) {
        other.legs[k]![1].getWorldPosition(low);
        other.legs[k]![2].getWorldPosition(high);
        low.lerp(high, Math.min(1, Math.max(0, (low.y - neck.y) / Math.max(1e-3, low.y - high.y))));
        room = roomTo(APART * size + SHIN, room);
      }
      continue;
    }
    low.lerp(high, Math.min(1, (neck.y - low.y) / Math.max(1e-3, high.y - low.y)));
    room = roomTo(APART * size, room);
  }
  return room;
}

/** `room`, or less: how far the neck can go before it is `apart` from the upright line at `low`. */
function roomTo(apart: number, room: number): number {
  const x = low.x - neck.x;
  const z = low.z - neck.z;
  const ahead = x * front.x + z * front.z;
  const aside = x * front.z - z * front.x;
  if (ahead <= 0 || Math.abs(aside) >= apart) return room;
  return Math.min(room, ahead - Math.sqrt(apart * apart - aside * aside));
}
