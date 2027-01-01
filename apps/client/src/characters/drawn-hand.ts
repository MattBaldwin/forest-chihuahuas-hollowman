/**
 * Where the surface of a hand is, as it is drawn (#440). Claws were kept out of a body by the finger
 * bones of the game's skeleton; a sculpt whose hand hangs on the wrist as one piece has fingers of its
 * own, longer and elsewhere, and those went up to 9 cm into whoever they struck.
 */
import { Matrix4, type Object3D, type SkinnedMesh, Vector3 } from 'three';

/** So many places on it stand for the hand: the furthest from each other. */
const PLACES = 20;

/**
 * Places on the skin that goes with `hand` alone, in that bone's frame; empty if its fingers are bones
 * of their own in what is drawn. Called once per body.
 */
export function drawnHand(root: Object3D, hand: Object3D): readonly Vector3[] {
  const all: Vector3[] = [];
  let jointed = false;
  const fingers = new Set<Object3D>();
  hand.traverse((o) => o !== hand && fingers.add(o));
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    if (!position || !skinIndex || !skinWeight) return;
    const { bones, boneInverses } = mesh.skeleton;
    const into = new Matrix4();
    for (let v = 0; v < position.count; v++) {
      let most = 0;
      for (let k = 1; k < 4; k++)
        if (skinWeight.getComponent(v, k) > skinWeight.getComponent(v, most)) most = k;
      const joint = skinIndex.getComponent(v, most);
      if (bones[joint] && fingers.has(bones[joint])) jointed = true;
      if (bones[joint] !== hand) continue;
      into.multiplyMatrices(boneInverses[joint]!, mesh.bindMatrix);
      all.push(new Vector3().fromBufferAttribute(position, v).applyMatrix4(into));
    }
  });
  return jointed ? [] : spread(all, PLACES);
}

/** `most` of `all` that are furthest from each other, from the one furthest out on. */
export function spread(all: readonly Vector3[], most: number): readonly Vector3[] {
  const out: Vector3[] = [];
  const apart = all.map(() => Infinity);
  let next = all.reduce((best, v, i) => (v.lengthSq() > all[best]!.lengthSq() ? i : best), 0);
  while (out.length < Math.min(most, all.length)) {
    const at = all[next]!;
    out.push(at);
    next = 0;
    for (let i = 0; i < all.length; i++) {
      apart[i] = Math.min(apart[i]!, all[i]!.distanceToSquared(at));
      if (apart[i]! > apart[next]!) next = i;
    }
  }
  return out;
}
