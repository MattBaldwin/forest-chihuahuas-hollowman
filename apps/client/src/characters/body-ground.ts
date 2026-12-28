import {
  AnimationClip,
  AnimationMixer,
  LoopOnce,
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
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

/** How far down a thigh, a shin and the toes of one lying down point (their direction's share). */
const LYING_DOWN = [0.16, 0.02, 0.2] as const;

/**
 * A copy of `clip` in which the legs lie down with the body. The death fall ends face down with
 * the toes straight into the ground, and fitted to it the whole body hung on them, hips 0.4 m up
 * and the limbs in the air. As the trunk comes down flat, the legs stretch out and the soles turn
 * back instead. `legs`: thigh, shin and foot of each.
 */
export function layLegs(
  model: Object3D,
  clip: AnimationClip,
  trunk: string,
  legs: readonly (readonly string[])[],
): AnimationClip {
  const chest = findNode(model, trunk);
  const tracks = clip.tracks.map((track) => track.clone());
  const turns = (name: string) => {
    const node = findNode(model, name);
    const track = tracks.find(
      (t): t is QuaternionKeyframeTrack =>
        t instanceof QuaternionKeyframeTrack &&
        t.name.endsWith('.quaternion') &&
        findNode(model, t.name.slice(0, -'.quaternion'.length)) === node,
    );
    return node && track ? { node, track } : null;
  };
  const found = legs.map((leg) => leg.map(turns));
  const times = found[0]?.[0]?.track.times;
  if (!chest || !times) return clip;

  const bones: Object3D[] = [];
  model.traverse((o) => bones.push(o));
  const rest = bones.map(
    (b) => [b.position.clone(), b.quaternion.clone(), b.scale.clone()] as const,
  );
  const mixer = new AnimationMixer(model);
  const sampled = mixer.clipAction(clip);
  sampled.setLoop(LoopOnce, 1);
  sampled.clampWhenFinished = true;
  sampled.play();
  const along = new Vector3();
  const flat = new Vector3();
  const way = new Vector3();
  const q = new Quaternion();
  const parent = new Quaternion();
  const part = new Quaternion();
  const turn = new Quaternion();
  const was = legs[0]!.map(() => new Quaternion());
  for (let k = 0; k < times.length; k++) {
    mixer.setTime(times[k]!);
    model.updateMatrixWorld(true);
    // 0 upright .. 1 lying.
    const upright = Math.abs(along.setFromMatrixColumn(chest.matrixWorld, 1).normalize().y);
    const u = Math.min(1, Math.max(0, 1.2 - 1.6 * upright));
    const lies = u * u * (3 - 2 * u);
    if (lies === 0) continue;
    for (const leg of found) {
      way.set(0, 0, 0);
      // Each as the clip has it, before the one above it is turned.
      leg.forEach((bone, i) => bone?.node.getWorldQuaternion(was[i]!));
      leg.forEach((bone, i) => {
        if (!bone?.node.parent || bone.track.times.length !== times.length) return;
        q.copy(was[i]!);
        bone.node.parent.getWorldQuaternion(parent);
        along.set(0, 1, 0).applyQuaternion(q);
        const down = LYING_DOWN[i] ?? 0;
        // A foot may point anywhere: it goes the way its shin does.
        if (i === 0 || along.y > -0.6) way.copy(along).setY(0);
        if (along.y < -down && way.lengthSq() > 0.01) {
          flat
            .copy(way)
            .normalize()
            .multiplyScalar(Math.sqrt(1 - down * down))
            .setY(-down);
          part.identity().slerp(turn.setFromUnitVectors(along, flat), lies);
          q.premultiply(part);
        }
        bone.node.quaternion.copy(parent.invert().multiply(q)).normalize();
        bone.node.quaternion.toArray(bone.track.values, k * 4);
        bone.node.updateMatrixWorld(true);
      });
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(model);
  bones.forEach((b, i) => {
    const [p, r, s] = rest[i]!;
    b.position.copy(p);
    b.quaternion.copy(r);
    b.scale.copy(s);
  });
  model.updateMatrixWorld(true);
  return new AnimationClip(clip.name, clip.duration, tracks);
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
