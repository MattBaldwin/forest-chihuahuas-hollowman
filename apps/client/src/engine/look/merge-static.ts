import { type BufferGeometry, Group, type Material, Matrix4, Mesh, type Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Merge the static meshes under `root` into one mesh per material (draw-call
 * budget: every shadowed light renders casters again, six times for a point
 * light). Meshes in `keep` (animated parts) are left as they are. Returns a new
 * group with the merged meshes plus the kept ones, positioned like `root`.
 */
export function mergeStatic(root: Object3D, keep: ReadonlySet<Object3D> = new Set()): Group {
  root.updateMatrixWorld(true);
  const inverse = new Matrix4().copy(root.matrixWorld).invert();
  const byMaterial = new Map<Material, BufferGeometry[]>();
  const kept: Object3D[] = [];
  let cast = false;
  let receive = false;
  root.traverse((o) => {
    const m = o as Mesh;
    if (keep.has(o)) {
      kept.push(o);
      return;
    }
    if (
      !m.isMesh ||
      Array.isArray(m.material) ||
      (m as { isInstancedMesh?: boolean }).isInstancedMesh
    )
      return;
    let ancestorKept = false;
    o.traverseAncestors((a) => {
      if (keep.has(a)) ancestorKept = true;
    });
    if (ancestorKept) return;
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
    for (const name of Object.keys(g.attributes))
      if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.deleteAttribute('uv');
    g.applyMatrix4(new Matrix4().multiplyMatrices(inverse, m.matrixWorld));
    const list = byMaterial.get(m.material) ?? [];
    list.push(g);
    byMaterial.set(m.material, list);
    cast ||= m.castShadow;
    receive ||= m.receiveShadow;
  });
  const out = new Group();
  out.position.copy(root.position);
  out.quaternion.copy(root.quaternion);
  out.scale.copy(root.scale);
  for (const [material, geos] of byMaterial) {
    // Attribute sets must match to merge: drop uv/color where any geometry lacks them.
    for (const attr of ['uv', 'color']) {
      if (!geos.every((g) => g.attributes[attr])) for (const g of geos) g.deleteAttribute(attr);
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new Mesh(merged, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    out.add(mesh);
  }
  for (const k of kept) {
    k.updateMatrixWorld(true);
    const local = new Matrix4().multiplyMatrices(inverse, k.matrixWorld);
    k.removeFromParent();
    local.decompose(k.position, k.quaternion, k.scale);
    out.add(k);
  }
  return out;
}
