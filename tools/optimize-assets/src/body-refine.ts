/**
 * Smooth the skinned body meshes of a player document in place (issue #151): every skinned mesh
 * node (body, legs, feet, head) is welded across its materials, refined with curved edges and
 * given auto-smoothed normals (`smooth-mesh.ts`). Joints, weights, skeleton and material layout
 * are kept, so the shared animation set still drives both bodies.
 *
 * The sources' texture coordinates and vertex colours are dropped: they index the Quaternius
 * colour palette, which the client never used (it tints by material), and the client maps
 * surface detail in bind-pose object space instead (`apps/client/src/characters/surfaces.ts`).
 */
import type { Accessor, Document, Node } from '@gltf-transform/core';
import {
  autoSmooth,
  decimate,
  DEFAULT_REFINE,
  groupOf,
  refine,
  type RefineMesh,
  type RefineOptions,
  smoothGroupBorders,
} from './smooth-mesh';

function attribute(accessor: Accessor | null, size: number, count: number): Float32Array {
  const out = new Float32Array(count * size);
  if (!accessor) return out;
  const el: number[] = [];
  for (let i = 0; i < count; i++) out.set(accessor.getElement(i, el).slice(0, size), i * size);
  return out;
}

/** Triangles per skinned node after refinement, for the budget log. */
export interface RefineReport {
  node: string;
  before: number;
  after: number;
}

/**
 * Smooth one skinned mesh node in place, ending with at most `growth` times its source triangle
 * count (the art direction's per-character budget).
 */
export async function refineSkinnedNode(
  doc: Document,
  node: Node,
  growth: number,
  opts: RefineOptions = DEFAULT_REFINE,
  maxError = 0.012,
): Promise<RefineReport> {
  const mesh = node.getMesh();
  if (!mesh || !node.getSkin()) throw new Error(`${node.getName()} is not a skinned mesh`);
  const prims = mesh.listPrimitives();
  const positions: number[] = [];
  const joints: number[] = [];
  const weights: number[] = [];
  const indices: number[] = [];
  const groups: number[] = [];
  let before = 0;
  prims.forEach((prim, g) => {
    const pos = prim.getAttribute('POSITION')!;
    const count = pos.getCount();
    const base = positions.length / 3;
    positions.push(...attribute(pos, 3, count));
    joints.push(...attribute(prim.getAttribute('JOINTS_0'), 4, count));
    weights.push(...attribute(prim.getAttribute('WEIGHTS_0'), 4, count));
    const idx = prim.getIndices();
    const list = idx ? Array.from(idx.getArray() as ArrayLike<number>) : [...Array(count).keys()];
    for (const i of list) indices.push(i + base);
    for (let t = 0; t < list.length / 3; t++) groups.push(g);
    before += list.length / 3;
  });
  const source: RefineMesh = {
    positions: Float32Array.from(positions),
    indices: Uint32Array.from(indices),
    groups: Uint16Array.from(groups),
    joints: Uint16Array.from(joints),
    weights: Float32Array.from(weights),
  };
  const refined = await decimate(refine(source, opts), Math.round(before * growth), maxError);
  // Material borders (necklines, cuffs, hems) as smooth curves, not the source's zigzag.
  const shaded = autoSmooth(smoothGroupBorders(refined), opts.creaseAngle);
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (type: 'VEC3' | 'VEC4' | 'SCALAR', array: Float32Array | Uint16Array | Uint32Array) =>
    doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  let after = 0;
  prims.forEach((prim, g) => {
    const part = groupOf(shaded, g);
    after += part.indices.length / 3;
    const next = doc
      .createPrimitive()
      .setAttribute('POSITION', acc('VEC3', part.positions))
      .setAttribute('NORMAL', acc('VEC3', part.normals))
      .setAttribute('JOINTS_0', acc('VEC4', part.joints!))
      .setAttribute('WEIGHTS_0', acc('VEC4', part.weights!))
      .setIndices(acc('SCALAR', part.indices))
      .setMaterial(prim.getMaterial());
    mesh.addPrimitive(next);
    prim.dispose();
  });
  return { node: node.getName(), before, after };
}

/** Every skinned mesh node of a document. */
export function skinnedMeshNodes(doc: Document): Node[] {
  return doc
    .getRoot()
    .listNodes()
    .filter((n) => n.getMesh() && n.getSkin());
}
