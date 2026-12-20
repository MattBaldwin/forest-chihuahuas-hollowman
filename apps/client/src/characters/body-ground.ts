import {
  AnimationClip,
  AnimationMixer,
  LoopOnce,
  Matrix4,
  type Object3D,
  PropertyBinding,
  type SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from 'three';

/**
 * Whole-body ground contact for clips that leave the feet (#40): a roll and a death fall. Foot
 * contact (`ground-contact.ts`) settles the lowest sole on the ground, which is right for a gait
 * but wrong once the body is tumbling or lying: mid-roll the soles are over the head, so the body
 * floated up to 0.7 m, and a falling body sank 0.3 m into the ground.
 *
 * Instead, such a clip is fitted once at load, on the model it plays on: each key, the clip is
 * posed, the model is skinned on the CPU, and the hip (and any bone riding on it) is moved up or
 * down so the lowest point of the body rests on the ground (y = 0, where the model stands). While
 * the clip plays, foot contact stands aside (`CharacterView`). Nothing runs per frame.
 */

/** Every `VERTEX_STRIDE`th vertex is read: a few hundred points, well under a centimetre apart. */
const VERTEX_STRIDE = 3;

function findNode(root: Object3D, name: string): Object3D | undefined {
  return root.getObjectByName(name) ?? root.getObjectByName(PropertyBinding.sanitizeNodeName(name));
}

/** The lowest skinned vertex of `model` as posed now (scene units, model space). */
export function lowestPoint(model: Object3D, meshes: readonly SkinnedMesh[]): number {
  model.updateMatrixWorld(true);
  const v = new Vector3();
  let low = Number.POSITIVE_INFINITY;
  for (const mesh of meshes) {
    mesh.skeleton.update();
    const count = mesh.geometry.getAttribute('position').count;
    for (let i = 0; i < count; i += VERTEX_STRIDE) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      if (v.y < low) low = v.y;
    }
  }
  return low;
}

/**
 * A copy of `clip` whose position tracks are lifted or lowered so the body's lowest point is on
 * the ground at every key. `model` is the loaded model the clip plays on (its pose is restored).
 */
export function groundToBody(model: Object3D, clip: AnimationClip): AnimationClip {
  const meshes: SkinnedMesh[] = [];
  model.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.visible) meshes.push(mesh);
  });
  const moved = clip.tracks.filter(
    (t): t is VectorKeyframeTrack =>
      t instanceof VectorKeyframeTrack && t.name.endsWith('.position'),
  );
  if (meshes.length === 0 || moved.length === 0) return clip;
  const nodes = moved.map((t) => findNode(model, t.name.slice(0, -'.position'.length)));

  // Keep the rest pose: the model is cloned for every character after this.
  const bones: Object3D[] = [];
  model.traverse((o) => bones.push(o));
  const rest = bones.map(
    (b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const,
  );

  const mixer = new AnimationMixer(model);
  // Played once and held: a looping action wraps `setTime(duration)` back to the first frame,
  // which made the last key of every play-once clip the standing pose (#40).
  const sampled = mixer.clipAction(clip);
  sampled.setLoop(LoopOnce, 1);
  sampled.clampWhenFinished = true;
  sampled.play();
  const toParent = new Matrix4();
  const lift = new Vector3();
  const tracks = clip.tracks.map((track) => {
    const i = moved.indexOf(track as VectorKeyframeTrack);
    return i < 0 ? track : track.clone();
  });
  const times = moved[0]!.times;
  for (let f = 0; f < times.length; f++) {
    mixer.setTime(times[f]!);
    const low = lowestPoint(model, meshes);
    if (!Number.isFinite(low)) continue;
    moved.forEach((track, i) => {
      const node = nodes[i];
      if (!node?.parent || track.times.length !== times.length) return;
      // The world lift in the bone's parent space (a direction: no translation).
      toParent.copy(node.parent.matrixWorld).invert().setPosition(0, 0, 0);
      lift.set(0, -low, 0).applyMatrix4(toParent);
      const values = tracks[clip.tracks.indexOf(track)]!.values;
      values[f * 3] = values[f * 3]! + lift.x;
      values[f * 3 + 1] = values[f * 3 + 1]! + lift.y;
      values[f * 3 + 2] = values[f * 3 + 2]! + lift.z;
    });
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  bones.forEach((b, i) => {
    const [p, q, s] = rest[i]!;
    b.position.copy(p);
    b.quaternion.copy(q);
    b.scale.copy(s);
  });
  model.updateMatrixWorld(true);
  return new AnimationClip(clip.name, clip.duration, tracks);
}
