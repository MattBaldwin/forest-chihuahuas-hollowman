import {
  type AnimationAction,
  AnimationClip,
  AnimationMixer,
  Euler,
  type KeyframeTrack,
  Matrix3,
  Matrix4,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
  type Object3D,
} from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from './ik';

/**
 * A pose offset layered on top of a clip: move bones and rotate others. Bone names may be given
 * as authored (`UpperLeg.L`) or as three.js sanitizes them (`UpperLegL`).
 */
export interface PoseOffset {
  /** Bone name → translation added to its local position. */
  translate?: Readonly<Record<string, { x: number; y: number; z: number }>>;
  /**
   * Bone name → metres to lower it in world space at the model's rest pose, converted to its
   * parent's space (so it works whatever the armature's scale or axes). A listed bone that hangs
   * from another listed bone is skipped: it already moves with its ancestor.
   */
  lower?: Readonly<Record<string, number>>;
  /** Bone name → Euler offset (radians, XYZ) post-multiplied onto its local rotation. */
  rotate?: Readonly<Record<string, { x: number; y: number; z: number }>>;
  /**
   * Bone name → Euler rotation (radians, XYZ) about the model's own axes (x: side to side, so
   * an x bend swings a limb forward or back), whatever the bone's local axes. Bends accumulate
   * down a chain: a shin's bend adds to its thigh's.
   */
  bend?: Readonly<Record<string, { x: number; y: number; z: number }>>;
  /**
   * Bone name → how much of the clip's own swing it keeps (0..1): each key is drawn towards the
   * bone's average rotation over the clip, before the other offsets. A sneaking step swings the
   * arms less than a walk.
   */
  swing?: Readonly<Record<string, number>>;
  /**
   * Legs (`[thigh, shin, foot]` bone names) whose feet stay planted where the source clip puts
   * them: after the offset is layered on (a lowered hip), each leg is re-solved with two-bone IK
   * so the foot reaches its original position and keeps its original rotation, the knee bending
   * forward. This is what keeps a derived crouch on the ground on any skeleton (#198): fixed
   * joint angles only land the feet on the ground for the leg lengths they were tuned on.
   */
  plant?: readonly (readonly [string, string, string])[];
  /**
   * With `plant`: scale each planted foot's offset from the hips along the ground (1 = the source
   * stride). A crouching step is shorter than a standing one.
   */
  stride?: number;
}

function trackTarget(name: string): { node: string; property: string } {
  const dot = name.lastIndexOf('.');
  return { node: name.slice(0, dot), property: name.slice(dot + 1) };
}

/**
 * Derive a new clip from `clip` with `offset` applied to every keyframe, e.g. a
 * crouch-walk from a walk. Bones the clip does not animate get a constant track
 * from their rest pose in `root`. Used when a placeholder rig lacks a clip.
 */
export function deriveClip(
  clip: AnimationClip,
  name: string,
  offset: PoseOffset,
  root: Object3D,
): AnimationClip {
  const tracks: KeyframeTrack[] = [];
  const done = new Set<string>();
  const q = new Quaternion();
  const off = new Quaternion();
  const e3 = new Euler();
  const euler = (e: { x: number; y: number; z: number }) =>
    off.setFromEuler(e3.set(e.x, e.y, e.z, 'XYZ'));

  // Match keys however the names are written.
  const sanitized = <T>(map: Readonly<Record<string, T>> | undefined): Record<string, T> =>
    Object.fromEntries(
      Object.entries(map ?? {}).map(([k, v]) => [PropertyBinding.sanitizeNodeName(k), v]),
    );
  const rotate = { ...sanitized(offset.rotate), ...(offset.rotate ?? {}) };
  const rootInverse = new Quaternion();
  root.updateMatrixWorld(true);
  root.getWorldQuaternion(rootInverse).invert();
  const bends: Record<string, Quaternion> = {};
  for (const [bone, e] of Object.entries(offset.bend ?? {})) {
    const obj = root.getObjectByName(PropertyBinding.sanitizeNodeName(bone));
    if (!obj) continue;
    // The bone's rest rotation relative to the model: off = W⁻¹ · R · W.
    const w = obj.getWorldQuaternion(new Quaternion()).premultiply(rootInverse);
    const r = new Quaternion().setFromEuler(new Euler(e.x, e.y, e.z, 'XYZ'));
    bends[obj.name] = w.clone().invert().multiply(r).multiply(w);
  }
  const translate = { ...sanitized(offset.translate), ...(offset.translate ?? {}) };
  const lowered = Object.keys(offset.lower ?? {})
    .map((bone) => root.getObjectByName(PropertyBinding.sanitizeNodeName(bone)))
    .filter((o): o is Object3D => o !== undefined);
  // A bone that already hangs from another lowered bone moves with it: lowering it as well would
  // drop it twice. (Skeletons differ: one body's thighs hang from the hips, the other's from the
  // root, so the data lists both and this keeps whichever is needed.)
  const underLowered = (obj: Object3D) => {
    for (let p = obj.parent; p; p = p.parent) if (lowered.includes(p)) return true;
    return false;
  };
  for (const [bone, metres] of Object.entries(offset.lower ?? {})) {
    const obj = root.getObjectByName(PropertyBinding.sanitizeNodeName(bone));
    if (!obj?.parent || underLowered(obj)) continue;
    const toParent = new Matrix3().setFromMatrix4(
      new Matrix4().copy(obj.parent.matrixWorld).invert(),
    );
    const v = new Vector3(0, -metres, 0).applyMatrix3(toParent);
    const prev = translate[obj.name];
    translate[obj.name] = prev ? { x: prev.x + v.x, y: prev.y + v.y, z: prev.z + v.z } : v;
  }

  /** The local post-multiplied offset for a node: its `rotate` then its `bend`. */
  const offsetFor = (node: string): Quaternion | null => {
    const rot = rotate[node];
    const bend = bends[node];
    if (!rot && !bend) return null;
    const q = rot ? euler(rot).clone() : new Quaternion();
    return bend ? q.multiply(bend) : q;
  };

  const swing = { ...sanitized(offset.swing), ...(offset.swing ?? {}) };
  const mean = new Quaternion();
  for (const track of clip.tracks) {
    const { node, property } = trackTarget(track.name);
    const t = track.clone();
    // KeyframeTrack.clone() can share the typed arrays; never mutate the source clip.
    t.values = t.values.slice();
    t.times = t.times.slice();
    const keep = property === 'quaternion' ? swing[node] : undefined;
    if (keep !== undefined && t.values.length >= 8) {
      // The average rotation (keys aligned to the first's hemisphere), then each key towards it.
      let x = 0;
      let y = 0;
      let z = 0;
      let w = 0;
      for (let i = 0; i < t.values.length; i += 4) {
        const sign = i > 0 && q.fromArray(t.values, 0).dot(off.fromArray(t.values, i)) < 0 ? -1 : 1;
        x += sign * t.values[i]!;
        y += sign * t.values[i + 1]!;
        z += sign * t.values[i + 2]!;
        w += sign * t.values[i + 3]!;
      }
      mean.set(x, y, z, w).normalize();
      for (let i = 0; i < t.values.length; i += 4)
        q.fromArray(t.values, i)
          .slerp(mean, 1 - keep)
          .toArray(t.values, i);
    }
    const rot = property === 'quaternion' ? offsetFor(node) : null;
    const move = translate[node];
    if (rot) {
      for (let i = 0; i < t.values.length; i += 4) {
        q.fromArray(t.values, i).multiply(rot).toArray(t.values, i);
      }
      done.add(track.name);
    } else if (property === 'position' && move) {
      for (let i = 0; i < t.values.length; i += 3) {
        t.values[i]! += move.x;
        t.values[i + 1]! += move.y;
        t.values[i + 2]! += move.z;
      }
      done.add(track.name);
    }
    tracks.push(t);
  }

  const added = new Set<string>();
  for (const bone of [...Object.keys(rotate), ...Object.keys(bends)]) {
    const obj = root.getObjectByName(bone);
    if (!obj || done.has(`${obj.name}.quaternion`) || added.has(`${obj.name}.quaternion`)) continue;
    added.add(`${obj.name}.quaternion`);
    const v = obj.quaternion.clone().multiply(offsetFor(obj.name)!).toArray();
    tracks.push(new QuaternionKeyframeTrack(`${obj.name}.quaternion`, [0], v));
  }
  for (const [bone, move] of Object.entries(translate)) {
    const obj = root.getObjectByName(bone);
    if (!obj || done.has(`${obj.name}.position`) || added.has(`${obj.name}.position`)) continue;
    added.add(`${obj.name}.position`);
    const v = obj.position
      .clone()
      .add(new Vector3(move.x, move.y, move.z))
      .toArray();
    tracks.push(new VectorKeyframeTrack(`${obj.name}.position`, [0], v));
  }
  const derived = new AnimationClip(name, clip.duration, tracks);
  return offset.plant?.length
    ? plantFeet(clip, derived, offset.plant, offset.stride ?? 1, root)
    : derived;
}

/**
 * Re-solve `legs` in `derived` so each foot is where `base` puts it (see `PoseOffset.plant`).
 * Samples both clips on `root` at `derived`'s own key times and bakes the legs' rotations back
 * into it. `root` is left exactly as it was.
 */
function plantFeet(
  base: AnimationClip,
  derived: AnimationClip,
  legs: readonly (readonly [string, string, string])[],
  stride: number,
  root: Object3D,
): AnimationClip {
  const find = (n: string) =>
    root.getObjectByName(n) ?? root.getObjectByName(PropertyBinding.sanitizeNodeName(n));
  const chains = legs
    .map((names) => names.map(find))
    .filter((c): c is Object3D[] => c.every((b) => b !== undefined));
  if (!chains.length) return derived;
  // Every node the clips may move, to put back afterwards.
  const saved: [Object3D, Quaternion, Vector3][] = [];
  root.traverse((o) => saved.push([o, o.quaternion.clone(), o.position.clone()]));
  const times = Float32Array.from(
    [...new Set(derived.tracks.flatMap((t) => Array.from(t.times)))].sort((a, b) => a - b),
  );
  const mixer = new AnimationMixer(root);
  const baseAction = mixer.clipAction(base);
  const derivedAction = mixer.clipAction(derived);
  const feet = chains.map(() => ({ pos: new Vector3(), rot: new Quaternion() }));
  const out = chains.map((c) => c.map(() => new Float32Array(times.length * 4)));
  const s = new Vector3();
  const e = new Vector3();
  const w = new Vector3();
  const e2 = new Vector3();
  const w2 = new Vector3();
  const pole = new Vector3();
  const forward = new Vector3();
  const rootRot = new Quaternion();
  const hip = new Vector3();
  const hips = chains[0]![0]!.parent;
  const play = (action: AnimationAction, t: number) => {
    mixer.stopAllAction();
    action.reset().play();
    mixer.setTime(t);
    root.updateMatrixWorld(true);
  };
  times.forEach((t, k) => {
    play(baseAction, t);
    hips?.getWorldPosition(hip);
    chains.forEach((c, i) => {
      const p = c[2]!.getWorldPosition(feet[i]!.pos);
      // A shorter step: the foot comes in towards the hips along the ground.
      p.x = hip.x + (p.x - hip.x) * stride;
      p.z = hip.z + (p.z - hip.z) * stride;
      c[2]!.getWorldQuaternion(feet[i]!.rot);
    });
    play(derivedAction, t);
    // Knees bend forward. Forward comes from the skeleton itself: up × (left hip → right hip).
    if (chains.length >= 2) {
      chains[0]![0]!.getWorldPosition(s);
      chains[1]![0]!.getWorldPosition(e);
      forward.set(0, 1, 0).cross(e.sub(s)).normalize();
    } else {
      root.getWorldQuaternion(rootRot);
      forward.set(0, 0, 1).applyQuaternion(rootRot);
    }
    chains.forEach((c, i) => {
      const [thigh, shin, foot] = c as [Object3D, Object3D, Object3D];
      thigh.getWorldPosition(s);
      shin.getWorldPosition(e);
      foot.getWorldPosition(w);
      const l1 = s.distanceTo(e);
      const l2 = e.distanceTo(w);
      pole.copy(forward);
      solveTwoBone(s, l1, l2, feet[i]!.pos, pole, e2, w2);
      aimBone(thigh, s, e, e2);
      shin.getWorldPosition(e);
      foot.getWorldPosition(w);
      aimBone(shin, e, w, w2);
      setWorldRotation(foot, feet[i]!.rot);
      foot.updateMatrixWorld(true);
      c.forEach((bone, j) => bone.quaternion.toArray(out[i]![j]!, k * 4));
    });
  });
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  for (const [o, q, p] of saved) {
    o.quaternion.copy(q);
    o.position.copy(p);
  }
  root.updateMatrixWorld(true);

  const planted = new Map<string, Float32Array>();
  chains.forEach((c, i) =>
    c.forEach((bone, j) => planted.set(`${bone.name}.quaternion`, out[i]![j]!)),
  );
  const tracks = derived.tracks.filter((t) => !planted.has(t.name));
  for (const [trackName, values] of planted)
    tracks.push(new QuaternionKeyframeTrack(trackName, Array.from(times), Array.from(values)));
  return new AnimationClip(derived.name, derived.duration, tracks);
}
