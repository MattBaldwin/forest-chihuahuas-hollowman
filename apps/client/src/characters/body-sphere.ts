import { type Bone, type Matrix4, type Object3D, type SkinnedMesh, Sphere, Vector3 } from 'three';

/*
 * One sphere for the whole body, for the test of what the camera and the shadows see (#310).
 *
 * three measures a skinned mesh's sphere once, in the pose of its first frame, and never again: in a
 * deep lunge at the edge of the picture the body, the arms and the clothes were each judged by where
 * they had once stood, and dropped out while the hair, a plain mesh on the head, stayed. Here every
 * skinned part has the same sphere. It follows the hips, and reaches as far as the skin can get from
 * them with every joint stretched out, so no pose leaves it.
 */

/** Room for the joints a clip or a step moves off their length at rest (share of the reach). */
const SPARE = 1.05;

/** Per model as loaded, how far its skin gets from the hips (in the model's units). */
const reaches = new WeakMap<Object3D, number>();

function skinned(model: Object3D): SkinnedMesh[] {
  const out: SkinnedMesh[] = [];
  model.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) out.push(o as SkinnedMesh);
  });
  return out;
}

/** Whether `hips` hang from `bone`. */
function above(bone: Object3D, hips: Object3D): boolean {
  for (let o = hips.parent; o; o = o.parent) if (o === bone) return true;
  return false;
}

function reachOf(model: Object3D, hips: Object3D, meshes: readonly SkinnedMesh[]): number {
  model.updateWorldMatrix(true, true);
  const a = new Vector3();
  const b = new Vector3();
  const apart = (p: Object3D, q: Object3D) =>
    a.setFromMatrixPosition(p.matrixWorld).distanceTo(b.setFromMatrixPosition(q.matrixWorld));
  /** From the hips along the joints to each bone. A leg beside the hips starts at its own hip. */
  const lengths = new Map<Object3D, number>([[hips, 0]]);
  const length = (bone: Object3D): number => {
    let to = lengths.get(bone);
    if (to === undefined) {
      const { parent } = bone;
      to =
        !parent || !(parent as Bone).isBone || above(parent, hips) || above(bone, hips)
          ? apart(bone, hips)
          : length(parent) + apart(bone, parent);
      lengths.set(bone, to);
    }
    return to;
  };
  let reach = 0;
  const v = new Vector3();
  const w = new Vector3();
  for (const mesh of meshes) {
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!position || !skinIndex || !skinWeight) continue;
    const { bones, boneInverses } = mesh.skeleton;
    const starts = bones.map(length);
    const scales = bones.map((bone) => bone.matrixWorld.getMaxScaleOnAxis());
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
      for (let k = 0; k < 4; k++) {
        if (skinWeight.getComponent(i, k) === 0) continue;
        const j = skinIndex.getComponent(i, k);
        const out = w.copy(v).applyMatrix4(boneInverses[j]!).length() * scales[j]!;
        reach = Math.max(reach, starts[j]! + out);
      }
    }
  }
  return (reach / model.matrixWorld.getMaxScaleOnAxis()) * SPARE;
}

export class BodySphere {
  private readonly spheres: Sphere[] = [];
  /** From the model's space into each mesh's. */
  private readonly into: Matrix4[] = [];
  private readonly at = new Vector3();

  private readonly model: Object3D;
  private readonly hips: Object3D;

  private constructor(
    model: Object3D,
    hips: Object3D,
    meshes: readonly SkinnedMesh[],
    radius: number,
  ) {
    this.model = model;
    this.hips = hips;
    model.updateWorldMatrix(true, true);
    const toWorld = model.matrixWorld;
    for (const mesh of meshes) {
      const into = mesh.matrixWorld.clone().invert().multiply(toWorld);
      this.into.push(into);
      this.spheres.push(new Sphere(new Vector3(), radius * into.getMaxScaleOnAxis()));
      mesh.boundingSphere = this.spheres.at(-1)!;
    }
    this.update();
  }

  /** The sphere of `model`, cloned from `source`; null for one without skin or hips. */
  static of(model: Object3D, source: Object3D): BodySphere | null {
    const meshes = skinned(model);
    const hips = model.getObjectByName('Hips');
    if (!hips || meshes.length === 0) return null;
    let radius = reaches.get(source);
    if (radius === undefined) {
      radius = reachOf(model, hips, meshes);
      reaches.set(source, radius);
    }
    return new BodySphere(model, hips, meshes, radius);
  }

  /** Follow the hips. Call once the frame's pose is final; allocates nothing. */
  update(): void {
    const { at, model } = this;
    at.copy(this.hips.position);
    for (let o = this.hips.parent; o && o !== model; o = o.parent)
      at.multiply(o.scale).applyQuaternion(o.quaternion).add(o.position);
    for (let i = 0; i < this.spheres.length; i++)
      this.spheres[i]!.center.copy(at).applyMatrix4(this.into[i]!);
  }
}
