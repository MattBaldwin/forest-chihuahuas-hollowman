import {
  AnimationClip,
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

/**
 * A pose offset layered on top of a clip: move bones and rotate others. Bone names may be given
 * as authored (`UpperLeg.L`) or as three.js sanitizes them (`UpperLegL`).
 */
export interface PoseOffset {
  /** Bone name → translation added to its local position. */
  translate?: Readonly<Record<string, { x: number; y: number; z: number }>>;
  /**
   * Bone name → metres to lower it in world space at the model's rest pose, converted to its
   * parent's space (so it works whatever the armature's scale or axes).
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
  for (const [bone, metres] of Object.entries(offset.lower ?? {})) {
    const obj = root.getObjectByName(PropertyBinding.sanitizeNodeName(bone));
    if (!obj?.parent) continue;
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

  for (const track of clip.tracks) {
    const { node, property } = trackTarget(track.name);
    const t = track.clone();
    // KeyframeTrack.clone() can share the typed arrays; never mutate the source clip.
    t.values = t.values.slice();
    t.times = t.times.slice();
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
  return new AnimationClip(name, clip.duration, tracks);
}
