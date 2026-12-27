/**
 * The guard (#310): the weapon held across the body in front, right hand low on its own side, the
 * tip up past the left shoulder, the left palm behind it. Worked out from where the hands belong,
 * on this body's own bones: turning the joints by fixed angles left the arms hanging as soon as the
 * stance under them changed. Done once, as the clips are made; nothing runs per frame.
 */
import {
  type AnimationClip,
  type KeyframeTrack,
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from 'three';
import { gripFrame } from './grip';
import { aimBone, setWorldRotation, solveTwoBone } from './ik';

/** In front of the middle between the shoulders, metres: x to the body's right, z ahead. */
const RIGHT_FIST = { x: 0.2, y: -0.2, z: 0.31 };
/** The way the weapon points out of that fist. */
const WEAPON = { x: -0.86, y: 0.5, z: 0.1 };
/** The left palm: so far along the weapon, and behind it, metres. */
const BRACE_AT = 0.36;
const BEHIND = 0.055;
/** Where the elbows go: down, and out to their own side. */
const ELBOW = { out: 0.75, down: 1, back: 0.1 };
/** The forearm takes this share of a turn of the hand; the wrist the rest. */
const FOREARM_SHARE = 0.6;

interface Arm {
  readonly bones: readonly [Object3D, Object3D, Object3D];
  readonly lengths: readonly [number, number];
  /** 1: the right one. */
  readonly side: 1 | -1;
}

const basis = (a: Vector3, b: Vector3): Quaternion => {
  // `a` exactly, `b` as near as it can be.
  const x = a.clone().normalize();
  const y = b.clone().addScaledVector(x, -b.dot(x)).normalize();
  return new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)),
  );
};

/** The rotation that takes local (`a`, `b`) to world (`toA`, `toB`): `a` exactly, `b` nearly. */
const taking = (a: Vector3, b: Vector3, toA: Vector3, toB: Vector3): Quaternion =>
  basis(toA, toB).multiply(basis(a, b).invert());

/** Turn the hand to `world`, the forearm taking its share of the roll about its own length. */
function turnHand(fore: Object3D, hand: Object3D, world: Quaternion): void {
  const along = hand.getWorldPosition(new Vector3()).sub(fore.getWorldPosition(new Vector3()));
  along.normalize();
  const by = world.clone().multiply(hand.getWorldQuaternion(new Quaternion()).invert());
  if (by.w < 0) by.set(-by.x, -by.y, -by.z, -by.w);
  const roll = 2 * Math.atan2(by.x * along.x + by.y * along.y + by.z * along.z, by.w);
  const share = new Quaternion().setFromAxisAngle(along, roll * FOREARM_SHARE);
  setWorldRotation(fore, share.multiply(fore.getWorldQuaternion(new Quaternion())));
  fore.updateMatrixWorld(true);
  setWorldRotation(hand, world);
  hand.updateMatrixWorld(true);
}

/**
 * `clip` with both arms on guard. `body`: the model the clip is for; `facing`: the yaw that turns
 * it to face −Z. A body without these bones keeps the clip as it is.
 */
export function onGuardClip(body: Object3D, clip: AnimationClip, facing: number): AnimationClip {
  const find = (name: string) =>
    body.getObjectByName(PropertyBinding.sanitizeNodeName(name)) ?? body.getObjectByName(name);
  const arm = (s: 'L' | 'R'): Arm | null => {
    const bones = ['UpperArm', 'LowerArm', 'Hand'].map((n) => find(`${n}.${s}`));
    if (bones.some((b) => !b)) return null;
    const [upper, fore, hand] = bones as Object3D[];
    const at = [upper!, fore!, hand!].map((b) => b.getWorldPosition(new Vector3()));
    return {
      bones: [upper!, fore!, hand!],
      lengths: [at[0]!.distanceTo(at[1]!), at[1]!.distanceTo(at[2]!)],
      side: s === 'R' ? 1 : -1,
    };
  };
  body.updateMatrixWorld(true);
  const right = arm('R');
  const left = arm('L');
  const grip = gripFrame(body, 'R');
  const palmGrip = gripFrame(body, 'L');
  const thumb = find('Thumb2.L');
  if (!right || !left || !grip || !palmGrip || !thumb) return clip;
  const palm = new Vector3().crossVectors(palmGrip.along, palmGrip.axis).normalize();
  if (palm.dot(thumb.position) < 0) palm.negate();

  // The pose the clip gives the body, at each of its keys; the model itself is left as it was.
  const nodes: Object3D[] = [];
  body.traverse((o) => nodes.push(o));
  const before = nodes.map((o) => ({ p: o.position.clone(), q: o.quaternion.clone() }));
  const bound = clip.tracks.flatMap((track) => {
    const dot = track.name.lastIndexOf('.');
    const node = body.getObjectByName(track.name.slice(0, dot));
    const what = track.name.slice(dot + 1);
    if (!node || (what !== 'position' && what !== 'quaternion')) return [];
    return [{ node, what, sample: samplerOf(track) } as const];
  });
  const arms = [...right.bones, ...left.bones];
  const longest = clip.tracks.reduce<ArrayLike<number>>(
    (a, t) => (t.times.length > a.length ? t.times : a),
    [0],
  );
  const times = Array.from(longest);
  const values = arms.map(() => [] as number[]);

  // The body's own directions in the world as the model stands: x to its right, z ahead.
  const turn = body.getWorldQuaternion(new Quaternion());
  turn.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -facing));
  const way = (v: { x: number; y: number; z: number }) =>
    new Vector3(v.x, v.y, -v.z).applyQuaternion(turn);
  const weapon = way(WEAPON).normalize();
  const place = (a: Arm, wrist: Vector3) => {
    const [upper, fore, hand] = a.bones;
    const from = upper.getWorldPosition(new Vector3());
    const pole = way({ x: a.side * ELBOW.out, y: -ELBOW.down, z: -ELBOW.back });
    const elbow = new Vector3();
    const end = new Vector3();
    solveTwoBone(from, a.lengths[0], a.lengths[1], wrist, pole, elbow, end);
    aimBone(upper, from, fore.getWorldPosition(new Vector3()), elbow);
    aimBone(fore, fore.getWorldPosition(new Vector3()), hand.getWorldPosition(new Vector3()), end);
  };

  for (const t of times) {
    for (const b of bound) b.sample(t, b.node[b.what]);
    body.updateMatrixWorld(true);
    const middle = right.bones[0]
      .getWorldPosition(new Vector3())
      .add(left.bones[0].getWorldPosition(new Vector3()))
      .multiplyScalar(0.5);
    const fist = middle.clone().add(way(RIGHT_FIST));
    const braced = fist
      .clone()
      .addScaledVector(weapon, BRACE_AT)
      .add(way({ x: 0, y: 0, z: -BEHIND }));
    // The hand hangs off the wrist by as much as it is turned, so place it, turn it, place it again.
    for (const [a, point, turned] of [
      [right, grip.point, (d: Vector3) => taking(grip.axis, grip.along, weapon, d)],
      [
        left,
        palmGrip.point,
        () =>
          taking(palm, palmGrip.along, way({ x: 0.1, y: 0, z: 1 }), way({ x: 0.35, y: 1, z: 0 })),
      ],
    ] as const) {
      const at = a === right ? fist : braced;
      const [, fore, hand] = a.bones;
      const wrist = at.clone();
      for (let k = 0; k < 4; k++) {
        place(a, wrist);
        const d = hand.getWorldPosition(new Vector3()).sub(fore.getWorldPosition(new Vector3()));
        turnHand(fore, hand, turned(d.normalize()));
        wrist.add(at).sub(hand.localToWorld(point.clone()));
      }
    }
    arms.forEach((b, i) => {
      const q = b.quaternion.clone();
      const v = values[i]!;
      const n = v.length;
      // The same way round as the key before.
      if (n && q.x * v[n - 4]! + q.y * v[n - 3]! + q.z * v[n - 2]! + q.w * v[n - 1]! < 0)
        q.set(-q.x, -q.y, -q.z, -q.w);
      v.push(q.x, q.y, q.z, q.w);
    });
  }
  nodes.forEach((o, i) => {
    o.position.copy(before[i]!.p);
    o.quaternion.copy(before[i]!.q);
  });
  body.updateMatrixWorld(true);

  const out = clip.clone();
  const names = new Set(arms.map((b) => `${b.name}.quaternion`));
  out.tracks = [
    ...out.tracks.filter((t) => !names.has(t.name)),
    ...arms.map((b, i) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, values[i]!)),
  ];
  return out;
}

/** Reads a track at a time, into a vector or a quaternion. */
function samplerOf(track: KeyframeTrack): (t: number, out: Vector3 | Quaternion) => void {
  // Its own interpolation, made for one reader (three.js types leave the factory out).
  const reader = (
    track as unknown as { createInterpolant(): { evaluate(t: number): ArrayLike<number> } }
  ).createInterpolant();
  return (t, out) => void out.fromArray(Array.from(reader.evaluate(t)));
}
