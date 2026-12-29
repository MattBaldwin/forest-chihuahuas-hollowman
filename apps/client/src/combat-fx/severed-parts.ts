/**
 * Severed parts (#40). A part that comes off is cut from the character's own model: the
 * triangles skinned to the severed bone and the bones below it, baked into that bone's space in
 * the bind pose, plus whatever hangs from those bones (hair, a beard). It keeps the character's
 * own materials, so it looks like what it was. The character collapses that bone
 * (`CharacterView.sever`), and the piece flies off and lands.
 *
 * The baked skinned geometry is cached per source geometry and bone, so cutting the same part off
 * a second character of the same rig costs no extraction. Pieces of skinned meshes stay skinned
 * (to one still bone), so a cut needs no shader program the body does not have already (#353).
 */
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  DetachedBindMode,
  Group,
  type Material,
  Matrix3,
  Matrix4,
  Mesh,
  type Object3D,
  PropertyBinding,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three';

const cache = new WeakMap<BufferGeometry, Map<string, BufferGeometry | null>>();

/**
 * One bone that never moves (never in a scene, so its world matrix stays the identity), shared by
 * every piece. A piece cut from skinned meshes is drawn skinned to it, detached, so it is placed
 * by its own matrix alone, yet drawn by the very programs its body is drawn by: a cut links no
 * program of its own in play (#353). Shared, it needs one bone texture in all, never freed.
 */
const STILL = new Skeleton([new Bone()], [new Matrix4()]);

/** A baked piece of a skinned mesh, drawn skinned to `STILL` with the body's own material. */
function stillSkinned(geometry: BufferGeometry, material: Material | Material[]): SkinnedMesh {
  const mesh = new SkinnedMesh(geometry, material);
  mesh.bindMode = DetachedBindMode;
  mesh.bind(STILL, new Matrix4());
  return mesh;
}

function boneSubtree(root: Bone): Set<Object3D> {
  const set = new Set<Object3D>();
  root.traverse((o) => {
    if ((o as Bone).isBone) set.add(o);
  });
  return set;
}

/** The triangles of `mesh` skinned to `bone` or below, in `bone`'s bind space; null if none. */
export function bakeSkinnedPart(mesh: SkinnedMesh, bone: Bone): BufferGeometry | null {
  const source = mesh.geometry;
  let byBone = cache.get(source);
  if (!byBone) cache.set(source, (byBone = new Map()));
  if (byBone.has(bone.name)) return byBone.get(bone.name)!;
  const bones = mesh.skeleton.bones;
  const k = bones.indexOf(bone);
  const sub = boneSubtree(bone);
  const inSub = bones.map((b) => sub.has(b));
  const skinIndex = source.getAttribute('skinIndex');
  const skinWeight = source.getAttribute('skinWeight');
  const position = source.getAttribute('position');
  let result: BufferGeometry | null = null;
  if (k >= 0 && skinIndex && skinWeight && position) {
    const owned = new Uint8Array(position.count);
    for (let v = 0; v < position.count; v++) {
      let best = -1;
      let bestW = -1;
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(v, j);
        if (w > bestW) {
          bestW = w;
          best = skinIndex.getComponent(v, j);
        }
      }
      owned[v] = best >= 0 && inSub[best] ? 1 : 0;
    }
    const index = source.getIndex();
    const tri: number[] = [];
    // A sculpt keeps lighter copies of itself behind its full model (#326): only that one is cut.
    const full = source.userData.full as number | undefined;
    const n = full ?? (index ? index.count : position.count);
    for (let t = 0; t + 2 < n; t += 3) {
      const a = index ? index.getX(t) : t;
      const b = index ? index.getX(t + 1) : t + 1;
      const c = index ? index.getX(t + 2) : t + 2;
      if (owned[a] && owned[b] && owned[c]) tri.push(a, b, c);
    }
    // And its skin under the clothes, which is not drawn on a whole body.
    const under = (source.userData.under ?? []) as ArrayLike<number>;
    for (let t = 0; t + 2 < under.length; t += 3) {
      const [a, b, c] = [under[t]!, under[t + 1]!, under[t + 2]!];
      if (owned[a] && owned[b] && owned[c]) tri.push(a, b, c);
    }
    if (tri.length > 0) {
      // Mesh bind space → the bone's bind space.
      const toBone = new Matrix4().multiplyMatrices(
        mesh.skeleton.boneInverses[k]!,
        mesh.bindMatrix,
      );
      const normalMatrix = new Matrix3().getNormalMatrix(toBone);
      const remap = new Map<number, number>();
      const order: number[] = [];
      const indices = tri.map((v) => {
        let r = remap.get(v);
        if (r === undefined) {
          r = order.length;
          remap.set(v, r);
          order.push(v);
        }
        return r;
      });
      const geometry = new BufferGeometry();
      const p = new Vector3();
      for (const name of Object.keys(source.attributes)) {
        if (name === 'skinIndex' || name === 'skinWeight') continue;
        const attr = source.getAttribute(name) as BufferAttribute;
        const size = attr.itemSize;
        const out = new Float32Array(order.length * size);
        order.forEach((v, i) => {
          for (let c = 0; c < size; c++) out[i * size + c] = attr.getComponent(v, c);
          if (name === 'position') {
            p.fromArray(out, i * 3)
              .applyMatrix4(toBone)
              .toArray(out, i * 3);
          } else if (name === 'normal') {
            p.fromArray(out, i * 3)
              .applyMatrix3(normalMatrix)
              .normalize()
              .toArray(out, i * 3);
          }
        });
        geometry.setAttribute(name, new BufferAttribute(out, size, attr.normalized));
      }
      // Every vertex on the one still bone, fully: drawn skinned, it stays where it was baked.
      const weights = new Float32Array(order.length * 4);
      for (let i = 0; i < order.length; i++) weights[i * 4] = 1;
      geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(order.length * 4), 4));
      geometry.setAttribute('skinWeight', new BufferAttribute(weights, 4));
      geometry.setIndex(indices);
      // The source's material groups, as they apply to the kept triangles.
      for (const group of source.groups) {
        let start = -1;
        let count = 0;
        // Triangles kept in group order: a group covers a contiguous run of `tri`.
        for (let t = 0, kept = 0; t + 2 < n; t += 3) {
          const a = index ? index.getX(t) : t;
          const b = index ? index.getX(t + 1) : t + 1;
          const c = index ? index.getX(t + 2) : t + 2;
          const keep = owned[a] && owned[b] && owned[c];
          if (keep && t >= group.start && t < group.start + group.count) {
            if (start < 0) start = kept * 3;
            count += 3;
          }
          if (keep) kept++;
        }
        if (count > 0) geometry.addGroup(start, count, group.materialIndex ?? 0);
      }
      geometry.computeBoundingSphere();
      result = geometry;
    }
  }
  byBone.set(bone.name, result);
  return result;
}

/** The bone named `name` (as authored, or as three.js sanitizes it) in `model`. */
export function findBone(model: Object3D, name: string): Bone | null {
  const found =
    model.getObjectByName(PropertyBinding.sanitizeNodeName(name)) ?? model.getObjectByName(name);
  return found && (found as Bone).isBone ? (found as Bone) : null;
}

/**
 * Build the piece that comes off when `bone` is severed from `model` (a character's own clone),
 * posed where the bone is now. Its meshes share the character's materials and the baked (or
 * source) geometry; dispose the group's own objects only.
 */
export function buildSeveredPiece(model: Object3D, bone: Bone): Group | null {
  model.updateMatrixWorld(true);
  const piece = new Group();
  piece.name = `severed-${bone.name}`;
  const boneWorld = bone.matrixWorld;
  const toBone = new Matrix4().copy(boneWorld).invert();
  model.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isMesh || !mesh.visible) return;
    // A body's helper copies (`CharacterView`: a faded body's depth twins, the outline's hulls)
    // are not part of it: a piece cut from a faded or outlined body must not copy them (their
    // own unskinned programs would compile mid-fight, and the hull would draw a pink slab).
    if (mesh.userData.fchDepthTwin === true) return;
    if (mesh.isSkinnedMesh) {
      const geometry = bakeSkinnedPart(mesh, bone);
      if (!geometry) return;
      // The skinned bind space is scaled by the bone's world scale at bind; the piece is placed
      // by the bone's current world matrix, which carries the character's scale.
      piece.add(stillSkinned(geometry, mesh.material as Material | Material[]));
      return;
    }
    // Rigid meshes hanging from a bone of the part (hair, facial hair).
    let parent: Object3D | null = mesh.parent;
    let under = false;
    while (parent) {
      if (parent === bone) {
        under = true;
        break;
      }
      parent = parent.parent;
    }
    if (!under) return;
    const copy = new Mesh(mesh.geometry, mesh.material as Material | Material[]);
    copy.name = mesh.name;
    copy.matrixAutoUpdate = false;
    copy.matrix.multiplyMatrices(toBone, mesh.matrixWorld);
    piece.add(copy);
  });
  if (piece.children.length === 0) return null;
  // Skinned pieces are in bone bind space: place them by the bone's current world matrix.
  boneWorld.decompose(piece.position, piece.quaternion, piece.scale);
  return piece;
}
