import {
  type AnimationClip,
  AnimationMixer,
  type Bone,
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from 'three';
import { solveTwoBone } from '../../characters/ik';

/** A hand on guard, in the model's own space (metres; it faces +z, its left is +x). */
interface Guard {
  readonly hand: Vector3;
  /** Where the elbow points, and the knuckles, and what the fist holds. */
  readonly elbow: Vector3;
  readonly knuckles: Vector3;
  readonly holds: Vector3;
}

/** The weapon slants across the chest and the face; the other fist stays behind it. */
const GUARD: Readonly<Record<'L' | 'R', Guard>> = {
  R: {
    hand: new Vector3(-0.17, 1.2, 0.4),
    elbow: new Vector3(-0.8, -0.6, 0),
    knuckles: new Vector3(0.45, 0.25, 0.85),
    holds: new Vector3(0.6, 0.78, 0.1),
  },
  L: {
    hand: new Vector3(0.17, 1.16, 0.3),
    elbow: new Vector3(0.7, -0.7, 0),
    knuckles: new Vector3(-0.3, 0.35, 0.9),
    holds: new Vector3(0, 0.35, 0.95),
  },
};

/**
 * The game's block with both arms up (#326). Its own is made of turns about the bones' axes, on a
 * stance that has since changed: they no longer lift the hands above the belt.
 */
export function onGuard(source: Object3D, block: AnimationClip): AnimationClip {
  const bone = (name: string) =>
    source.getObjectByName(PropertyBinding.sanitizeNodeName(name)) as Bone;
  const rest: (readonly [Object3D, Vector3, Quaternion])[] = [];
  source.traverse((o) => rest.push([o, o.position.clone(), o.quaternion.clone()]));
  const mixer = new AnimationMixer(source);
  mixer.clipAction(block).play();
  mixer.setTime(0);
  source.updateMatrixWorld(true);

  const clip = block.clone();
  const at = (o: Object3D) => new Vector3().setFromMatrixPosition(o.matrixWorld);
  const model = source.matrixWorld;
  const hold = (b: Bone, world: Quaternion) => {
    b.quaternion.copy(b.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(world));
    b.updateMatrixWorld(true);
    const name = `${b.name}.quaternion`;
    clip.tracks = clip.tracks.filter((t) => t.name !== name);
    const q = b.quaternion.toArray();
    clip.tracks.push(new QuaternionKeyframeTrack(name, [0, block.duration], [...q, ...q]));
  };
  /** Turns a bone so that what now points from it to `from` points to `to`. */
  const aim = (b: Bone, from: Vector3, to: Vector3) => {
    const own = at(b);
    const turn = new Quaternion().setFromUnitVectors(
      from.sub(own).normalize(),
      to.clone().sub(own).normalize(),
    );
    hold(b, b.getWorldQuaternion(new Quaternion()).premultiply(turn));
  };
  const frame = (along: Vector3, across: Vector3) => {
    const y = along.clone().normalize();
    const z = across.clone().addScaledVector(y, -across.dot(y)).normalize();
    const m = new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z);
    return new Quaternion().setFromRotationMatrix(m);
  };
  for (const side of ['L', 'R'] as const) {
    const [upper, fore, hand] = [
      bone(`UpperArm.${side}`),
      bone(`LowerArm.${side}`),
      bone(`Hand.${side}`),
    ];
    const guard = GUARD[side];
    const [shoulder, elbow, wrist] = [at(upper), at(fore), at(hand)];
    const goal = guard.hand.clone().applyMatrix4(model);
    const pole = guard.elbow.clone().transformDirection(model);
    const [elbowTo, wristTo] = [new Vector3(), new Vector3()];
    solveTwoBone(
      shoulder,
      shoulder.distanceTo(elbow),
      elbow.distanceTo(wrist),
      goal,
      pole,
      elbowTo,
      wristTo,
    );
    aim(upper, at(fore), elbowTo);
    aim(fore, at(hand), wristTo);
    const [first, last, middle] = ['Index2', 'Pinky2', 'Middle2'].map((n) =>
      at(bone(`${n}.${side}`)),
    ) as [Vector3, Vector3, Vector3];
    const now = frame(first.sub(last), middle.sub(at(hand)));
    const then = frame(
      guard.holds.clone().transformDirection(model),
      guard.knuckles.clone().transformDirection(model),
    );
    hold(
      hand,
      hand.getWorldQuaternion(new Quaternion()).premultiply(now.invert()).premultiply(then),
    );
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(source);
  for (const [o, p, q] of rest) {
    o.position.copy(p);
    o.quaternion.copy(q);
  }
  source.updateMatrixWorld(true);
  return clip;
}
