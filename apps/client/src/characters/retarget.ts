import {
  AnimationClip,
  AnimationMixer,
  LoopOnce,
  type Bone,
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  QuaternionKeyframeTrack,
  type SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from 'three';

/** The first skinned mesh under `root`. */
export function findSkinnedMesh(root: Object3D): SkinnedMesh {
  let mesh: SkinnedMesh | undefined;
  root.traverse((node) => {
    if (!mesh && (node as SkinnedMesh).isSkinnedMesh) mesh = node as SkinnedMesh;
  });
  if (!mesh) throw new Error('No skinned mesh to retarget');
  return mesh;
}

/** Bones in parent-before-child order. */
function hierarchyOrder(bones: readonly Bone[]): Bone[] {
  const set = new Set(bones);
  const ordered: Bone[] = [];
  const visit = (bone: Bone) => {
    if (ordered.includes(bone)) return;
    if (set.has(bone.parent as Bone)) visit(bone.parent as Bone);
    ordered.push(bone);
  };
  for (const bone of bones) visit(bone);
  return ordered;
}

/**
 * World rotations of every bone (by name) in the bind pose, as glTF defines it:
 * bindWorld = meshWorld × inverseBindMatrix⁻¹. Only the rotation is used: optimized meshes carry
 * a dequantization transform that makes this position unreliable, and `Skeleton.pose()` is not
 * used because it ignores transforms on the armature above the root bone (a centimetre scale).
 */
function bindRotations(root: Object3D, mesh: SkinnedMesh): Map<string, Quaternion> {
  root.updateMatrixWorld(true);
  const world = new Map<string, Quaternion>();
  const bind = new Matrix4();
  const inverse = new Matrix4();
  const position = new Vector3();
  const scale = new Vector3();
  mesh.skeleton.bones.forEach((bone, i) => {
    inverse.copy(mesh.skeleton.boneInverses[i]!).invert();
    const rotation = new Quaternion();
    bind.copy(mesh.matrixWorld).multiply(inverse).decompose(position, rotation, scale);
    world.set(bone.name, rotation);
  });
  return world;
}

/** World rotations of every bone (by name) as the model stands now (its rest node pose). */
function restRotations(root: Object3D, mesh: SkinnedMesh): Map<string, Quaternion> {
  root.updateMatrixWorld(true);
  return new Map(mesh.skeleton.bones.map((b) => [b.name, b.getWorldQuaternion(new Quaternion())]));
}

/** The hip's world position at the start of `clip` (the standing reference for hip motion). */
export function hipAtStart(source: Object3D, clip: AnimationClip, hip: string): Vector3 {
  const mixer = new AnimationMixer(source);
  // Played once and held: a looping action wraps `setTime(duration)` back to the first frame,
  // which made the last key of every play-once clip the standing pose (#40).
  const sampled = mixer.clipAction(clip);
  sampled.setLoop(LoopOnce, 1);
  sampled.clampWhenFinished = true;
  sampled.play();
  mixer.setTime(0);
  source.updateMatrixWorld(true);
  const bone = source.getObjectByName(hip);
  if (!bone) throw new Error(`No hip bone "${hip}"`);
  const position = bone.getWorldPosition(new Vector3());
  mixer.stopAllAction();
  mixer.uncacheRoot(source);
  return position;
}

export interface RetargetOptions {
  /** Hip bone name (the same in both skeletons); its motion is carried over, scaled by height. */
  hip: string;
  /** Samples per second (default 30). */
  fps?: number;
  /**
   * Bones that ride on the hip's translation. One the target hangs from elsewhere than the hip
   * gets the same world motion as a position track of its own (see `CharacterRig.animations`).
   */
  withHip?: readonly string[];
  /**
   * Drop the hip's translation (for clips whose motion the sim already moves, e.g. a jump), or
   * only its horizontal part (`'HORIZONTAL'`: a roll or a lunge keeps its dip, #40).
   */
  inPlace?: boolean | 'HORIZONTAL';
  /**
   * The source hip's world position when standing (e.g. `hipAtStart` of its idle clip). Hip
   * motion is measured from here and scaled by the ratio of standing hip heights.
   */
  sourceHipRest: Vector3;
}

/**
 * Bake `clip`, authored for `source`'s skeleton, into a clip for `target`'s skeleton. Bones are
 * matched by name. The target must stand in its bind pose (its rest node pose is its bind pose).
 * Each matched target bone gets the source bone's rotation *relative to its bind pose*, applied
 * to the target's bind pose:
 *
 *   targetWorld = sourceWorld × sourceBind⁻¹ × targetBind
 *
 * so differences in bone roll and proportion between the rigs cancel out, as long as both are
 * bound in the same pose (both T-pose). Unmatched target bones keep their current (rest) local
 * rotation. The hip's translation is scaled by the ratio of hip heights. Both roots should sit
 * at the origin unrotated. The target is not modified; the source is left posed.
 */
export function retargetClip(
  target: Object3D,
  source: Object3D,
  clip: AnimationClip,
  options: RetargetOptions,
): AnimationClip {
  const fps = options.fps ?? 30;
  const tMesh = findSkinnedMesh(target);
  const sMesh = findSkinnedMesh(source);
  const tSkel = tMesh.skeleton;
  const sSkel = sMesh.skeleton;
  const tBind = restRotations(target, tMesh);
  const sBind = bindRotations(source, sMesh);
  const tHipBone = tSkel.bones.find((b) => b.name === options.hip);
  if (!tHipBone) throw new Error(`No hip bone "${options.hip}"`);
  const tHipRest = tHipBone.getWorldPosition(new Vector3());
  const sHipRest = options.sourceHipRest;
  const sBones = new Map(sSkel.bones.map((b) => [b.name, b]));
  const ordered = hierarchyOrder(tSkel.bones);
  const bindLocal = new Map(ordered.map((b) => [b, b.quaternion.clone()]));
  const hipBone = ordered.find((b) => b.name === options.hip)!;
  const hipScale = sHipRest.y > 0 ? tHipRest.y / sHipRest.y : 1;
  const hipParentInverse = new Matrix4();
  if (hipBone.parent) hipParentInverse.copy(hipBone.parent.matrixWorld).invert();

  // Bones that must follow the hip's motion but do not hang from it in the target.
  const isUnder = (bone: Bone, ancestor: Bone) => {
    for (let p = bone.parent; p; p = p.parent) if (p === ancestor) return true;
    return false;
  };
  const riders = (options.withHip ?? [])
    .map((name) => {
      const sanitized = PropertyBinding.sanitizeNodeName(name);
      return ordered.find((b) => b.name === name || b.name === sanitized);
    })
    .filter((b): b is Bone => b !== undefined && b !== hipBone && !isUnder(b, hipBone))
    .map((bone) => ({
      bone,
      rest: bone.getWorldPosition(new Vector3()),
      parentInverse: new Matrix4().copy(bone.parent!.matrixWorld).invert(),
    }));

  const frames = Math.max(2, Math.round(clip.duration * fps) + 1);
  const times = new Float32Array(frames);
  const rotations = new Map(ordered.map((b) => [b, new Float32Array(frames * 4)]));
  const hipPositions = new Float32Array(frames * 3);
  const riderPositions = riders.map(() => new Float32Array(frames * 3));
  const motion = new Vector3();
  const riderPos = new Vector3();

  const mixer = new AnimationMixer(source);
  // Played once and held: a looping action wraps `setTime(duration)` back to the first frame,
  // which made the last key of every play-once clip the standing pose (#40).
  const sampled = mixer.clipAction(clip);
  sampled.setLoop(LoopOnce, 1);
  sampled.clampWhenFinished = true;
  sampled.play();
  const world = new Map<Bone, Quaternion>();
  const delta = new Quaternion();
  const desired = new Quaternion();
  const local = new Quaternion();
  const parentWorld = new Quaternion();
  const hipPos = new Vector3();

  for (let f = 0; f < frames; f++) {
    const t = Math.min(clip.duration, (f / (frames - 1)) * clip.duration);
    times[f] = t;
    mixer.setTime(t);
    source.updateMatrixWorld(true);
    world.clear();
    for (const bone of ordered) {
      const parent = bone.parent as Bone | null;
      if (parent && world.has(parent)) parentWorld.copy(world.get(parent)!);
      else if (parent) parent.getWorldQuaternion(parentWorld);
      else parentWorld.identity();

      const sBone = sBones.get(bone.name);
      const sBindWorld = sBind.get(bone.name);
      const tBindWorld = tBind.get(bone.name)!;
      if (sBone && sBindWorld) {
        sBone.getWorldQuaternion(delta).multiply(local.copy(sBindWorld).invert());
        desired.copy(delta).multiply(tBindWorld);
        local.copy(parentWorld).invert().multiply(desired);
      } else {
        local.copy(bindLocal.get(bone)!);
        desired.copy(parentWorld).multiply(local);
      }
      world.set(bone, desired.clone());
      local.toArray(rotations.get(bone)!, f * 4);
    }
    const sHip = sBones.get(options.hip);
    if (sHip && options.inPlace !== true) {
      sHip.getWorldPosition(hipPos).sub(sHipRest).multiplyScalar(hipScale).add(tHipRest);
      if (options.inPlace === 'HORIZONTAL') {
        hipPos.x = tHipRest.x;
        hipPos.z = tHipRest.z;
      }
      hipPos.applyMatrix4(hipParentInverse).toArray(hipPositions, f * 3);
    } else {
      hipPos.copy(tHipRest);
      hipPos.applyMatrix4(hipParentInverse).toArray(hipPositions, f * 3);
    }
    // The hip's world motion this frame (hipPos is in its parent's space by now).
    motion.copy(hipPos);
    if (hipBone.parent) motion.applyMatrix4(hipBone.parent.matrixWorld);
    motion.sub(tHipRest);
    riders.forEach((r, i) =>
      riderPos
        .copy(r.rest)
        .add(motion)
        .applyMatrix4(r.parentInverse)
        .toArray(riderPositions[i]!, f * 3),
    );
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(source);

  const tracks = [
    ...ordered.map(
      (b) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, rotations.get(b)!),
    ),
    new VectorKeyframeTrack(`${options.hip}.position`, times, hipPositions),
    ...riders.map(
      (r, i) => new VectorKeyframeTrack(`${r.bone.name}.position`, times, riderPositions[i]!),
    ),
  ];
  return new AnimationClip(clip.name, clip.duration, tracks);
}
