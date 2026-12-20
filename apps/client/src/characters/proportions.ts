/**
 * Body proportions (#198): small corrections to a model's skeleton, as data per rig, applied
 * once to the loaded model before its clips are retargeted and before any character is cloned
 * from it.
 *
 * The stock bodies read slightly off at game distance: the head small against the shoulders, a
 * long neck and torso, a short upper arm and big hands. Changing a bone's rest transform moves
 * and scales every vertex skinned to it (the bind matrices stay as exported), so these change the
 * mesh without re-exporting it. The clips only carry rotations (and the hip's position), so they
 * play unchanged on the adjusted skeleton.
 */
import { type Object3D, PropertyBinding } from 'three';

export interface Proportions {
  /** Uniform scale of a bone and everything it carries (the head, a hand), about its joint. */
  size?: Readonly<Record<string, number>>;
  /**
   * Scale of a bone's offset from its parent: the length of the segment that ends at this bone
   * (`Head` shortens the neck, `LowerArm.L` the upper arm). Everything below moves with it.
   */
  length?: Readonly<Record<string, number>>;
}

const applied = new WeakSet<Object3D>();

/** Find a bone by its name in the source, or as GLTFLoader sanitised it ('Hand.R' → 'HandR'). */
export function findBone(model: Object3D, name: string): Object3D | undefined {
  return (
    model.getObjectByName(name) ?? model.getObjectByName(PropertyBinding.sanitizeNodeName(name))
  );
}

/** Apply `proportions` to a loaded model's skeleton. Idempotent per model. */
export function applyProportions(model: Object3D, proportions: Proportions | undefined): void {
  if (!proportions || applied.has(model)) return;
  applied.add(model);
  for (const [name, k] of Object.entries(proportions.length ?? {})) {
    const bone = findBone(model, name);
    if (!bone) throw new Error(`No bone "${name}" to lengthen`);
    bone.position.multiplyScalar(k);
  }
  for (const [name, k] of Object.entries(proportions.size ?? {})) {
    const bone = findBone(model, name);
    if (!bone) throw new Error(`No bone "${name}" to resize`);
    bone.scale.multiplyScalar(k);
  }
  model.updateMatrixWorld(true);
}
