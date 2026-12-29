/**
 * An empty hand closed to a fist (#310): every finger rolled in from how the body stands, solved
 * once from the hand's own bones, so it fits every body on the skeleton.
 */
import { type Object3D, PropertyBinding, Quaternion, Vector3 } from 'three';
import type { GripFrame } from './grip';

const FINGERS = ['Index', 'Middle', 'Ring', 'Pinky'];
/** How far each joint bends, knuckle first; and the thumb's, across the fingers (rad). */
const BENDS = [1.15, 1.6, 1.1];
const THUMB = [0.25, 0.55, 0.7];

export class ClosedFist {
  private readonly joints: { bone: Object3D; closed: Quaternion }[] = [];

  /** `body` as it stands; `hand` its right one. */
  constructor(body: Object3D, hand: Object3D, grip: GripFrame) {
    body.updateWorldMatrix(true, true);
    const find = (n: string) => body.getObjectByName(PropertyBinding.sanitizeNodeName(n));
    const along = grip.along.clone().transformDirection(hand.matrixWorld);
    const spots = ['Index2', 'Pinky2', 'Thumb2'].map((n) =>
      find(`${n}.R`)?.getWorldPosition(new Vector3()),
    );
    const [index, pinky, thumb] = spots;
    if (!index || !pinky || !thumb) return;
    const across = index.clone().sub(pinky);
    across.addScaledVector(along, -across.dot(along)).normalize();
    const palm = new Vector3().crossVectors(along, across).normalize();
    if (palm.dot(thumb.clone().sub(hand.getWorldPosition(new Vector3()))) < 0) palm.negate();
    const kept: [Object3D, Quaternion][] = [];
    const roll = (name: string, axis: Vector3, bends: readonly number[]) => {
      bends.forEach((by, j) => {
        const bone = find(`${name}${j + 2}.R`);
        if (!bone) return;
        kept.push([bone, bone.quaternion.clone()]);
        const own = bone.getWorldQuaternion(new Quaternion());
        const parent = bone.parent!.getWorldQuaternion(new Quaternion()).invert();
        const turn = new Quaternion().setFromAxisAngle(axis, by);
        bone.quaternion.copy(parent.multiply(turn).multiply(own));
        bone.updateMatrixWorld(true);
        this.joints.push({ bone, closed: bone.quaternion.clone() });
      });
    };
    const inward = new Vector3().crossVectors(along, palm).normalize();
    for (const f of FINGERS) roll(f, inward, BENDS);
    // The thumb goes over the fingers, away from its own side.
    const over = new Vector3().crossVectors(along, across).normalize();
    roll('Thumb', over.multiplyScalar(-1), THUMB);
    for (const [bone, was] of kept) bone.quaternion.copy(was);
    body.updateWorldMatrix(true, true);
  }

  /** After whatever posed the body: closed by this `share` (0..1). */
  close(share: number): void {
    for (let i = 0; i < this.joints.length; i++) {
      const { bone, closed } = this.joints[i]!;
      if (share < 1) bone.quaternion.slerp(closed, share);
      else bone.quaternion.copy(closed);
    }
  }
}
