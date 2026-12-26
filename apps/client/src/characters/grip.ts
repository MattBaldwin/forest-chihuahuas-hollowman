/**
 * How a closed right hand holds a handle (#310): measured from the hand's own bones, so it fits
 * every body on the skeleton. The swings turn the fist by it and the held weapon hangs from it.
 */
import { type Object3D, PropertyBinding, Vector3 } from 'three';

export interface GripFrame {
  /** Hand-local: along the handle, out past the thumb. */
  readonly axis: Vector3;
  /** Hand-local: from the wrist to the knuckles. */
  readonly along: Vector3;
  /** Hand-local: the middle of the handle in the fist. */
  readonly point: Vector3;
}

/** The handle lies across the palm, tipped this far towards the fingers (radians). */
const TILT = 0.55;
/** Where it sits, in hand lengths from the knuckles: into the palm, and back to the wrist. */
const DEPTH = 0.34;
const BACK = 0.02;

export function gripFrame(body: Object3D, side: 'L' | 'R' = 'R'): GripFrame | null {
  const find = (n: string) =>
    body.getObjectByName(PropertyBinding.sanitizeNodeName(`${n}.${side}`));
  const [index, middle, pinky, thumb] = ['Index2', 'Middle2', 'Pinky2', 'Thumb2'].map(find);
  if (!index || !middle || !pinky || !thumb) return null;
  const along = middle.position.clone().normalize();
  const across = index.position.clone().sub(pinky.position);
  across.addScaledVector(along, -across.dot(along)).normalize();
  const palm = new Vector3().crossVectors(along, across).normalize();
  if (palm.dot(thumb.position) < 0) palm.negate();
  const length = middle.position.length();
  const point = index.position
    .clone()
    .add(middle.position)
    .add(pinky.position)
    .multiplyScalar(1 / 3)
    .addScaledVector(palm, length * DEPTH)
    .addScaledVector(along, -length * BACK);
  const axis = across
    .multiplyScalar(Math.cos(TILT))
    .addScaledVector(along, Math.sin(TILT))
    .normalize();
  return { axis, along, point };
}
