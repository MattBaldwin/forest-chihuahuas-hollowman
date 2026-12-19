import {
  AnimationClip,
  Euler,
  type KeyframeTrack,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
  type Object3D,
} from 'three';

/** A pose offset layered on top of a clip: lower a bone and rotate others (local space). */
export interface PoseOffset {
  /** Bone name → translation added to its local position. */
  translate?: Readonly<Record<string, { x: number; y: number; z: number }>>;
  /** Bone name → Euler offset (radians, XYZ) post-multiplied onto its local rotation. */
  rotate?: Readonly<Record<string, { x: number; y: number; z: number }>>;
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

  for (const track of clip.tracks) {
    const { node, property } = trackTarget(track.name);
    const t = track.clone();
    // KeyframeTrack.clone() can share the typed arrays; never mutate the source clip.
    t.values = t.values.slice();
    t.times = t.times.slice();
    const rot = offset.rotate?.[node];
    const move = offset.translate?.[node];
    if (property === 'quaternion' && rot) {
      euler(rot);
      for (let i = 0; i < t.values.length; i += 4) {
        q.fromArray(t.values, i).multiply(off).toArray(t.values, i);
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

  for (const [bone, rot] of Object.entries(offset.rotate ?? {})) {
    if (done.has(`${bone}.quaternion`)) continue;
    const obj = root.getObjectByName(bone);
    if (!obj) continue;
    euler(rot);
    const v = obj.quaternion.clone().multiply(off).toArray();
    tracks.push(new QuaternionKeyframeTrack(`${bone}.quaternion`, [0], v));
  }
  for (const [bone, move] of Object.entries(offset.translate ?? {})) {
    if (done.has(`${bone}.position`)) continue;
    const obj = root.getObjectByName(bone);
    if (!obj) continue;
    const v = obj.position
      .clone()
      .add(new Vector3(move.x, move.y, move.z))
      .toArray();
    tracks.push(new VectorKeyframeTrack(`${bone}.position`, [0], v));
  }
  return new AnimationClip(name, clip.duration, tracks);
}
