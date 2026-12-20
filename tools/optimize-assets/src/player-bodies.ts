/**
 * Player body composition (issue #136): male and female base meshes that share one skeleton and
 * one animation set, with every hairstyle on either body.
 *
 * Inputs are CC0 Quaternius characters (see ASSETS.md). Each body keeps its own skinned meshes
 * (body, legs, feet, a head with its hair removed). Hair and facial hair are cut out of other
 * Quaternius heads, turned into rigid meshes in the space of their head bone, and normalized to a
 * unit "head box" (the source head's skin bounds). Each body gets a `HeadMount` node under its
 * `Head` bone that maps the unit box onto that body's own head, and every hair and facial-hair
 * mesh is placed under it. So there is one list of hair meshes, the same for both bodies, and the
 * per-body fit is a single transform (the mount).
 *
 * Bone names are made identical across the two packs (the women's finger bones are numbered from
 * 1, the men's from 2), so the shared animation clips drive both bodies.
 */
import { type Accessor, type Document, type Material, type Node } from '@gltf-transform/core';

export type Vec3 = [number, number, number];

/** A triangle soup in some local space: positions and normals per vertex, indexed. */
export interface Piece {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

/** Axis-aligned bounds. */
export interface Box {
  min: Vec3;
  max: Vec3;
}

export interface HeadBox {
  center: Vec3;
  size: Vec3;
}

/** Name of the node under the `Head` bone that hair and facial hair attach to. */
export const HEAD_MOUNT = 'HeadMount';
/** The head bone, the same name in both skeletons. */
export const HEAD_BONE = 'Head';

/** Women's finger bones (…1, …2, …3) renamed to the men's numbering (…2, …3, …4). */
export function fingerShift(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const finger of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) {
    for (const side of ['L', 'R']) {
      for (const n of [1, 2, 3]) out[`${finger}${n}.${side}`] = `${finger}${n + 1}.${side}`;
    }
  }
  return out;
}

function transformPoint(m: ArrayLike<number>, p: Vec3): Vec3 {
  const [x, y, z] = p;
  return [
    m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
    m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
    m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
  ];
}

function transformDirection(m: ArrayLike<number>, d: Vec3): Vec3 {
  const [x, y, z] = d;
  const v: Vec3 = [
    m[0]! * x + m[4]! * y + m[8]! * z,
    m[1]! * x + m[5]! * y + m[9]! * z,
    m[2]! * x + m[6]! * y + m[10]! * z,
  ];
  const len = Math.hypot(...v) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

export function boundsOf(positions: Float32Array): Box {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const v = positions[i + a]!;
      if (v < min[a]!) min[a] = v;
      if (v > max[a]!) max[a] = v;
    }
  }
  return { min, max };
}

export function unionBox(boxes: readonly Box[]): Box {
  return {
    min: [0, 1, 2].map((a) => Math.min(...boxes.map((b) => b.min[a]!))) as Vec3,
    max: [0, 1, 2].map((a) => Math.max(...boxes.map((b) => b.max[a]!))) as Vec3,
  };
}

/**
 * The head box of a skull, from the bounds of its skin (y up, z forward). The lower edge of the
 * skin is the neck, whose length varies from model to model, so it is ignored: the box hangs
 * from the crown and is as tall as the skull is deep.
 */
export function headBox(skin: Box): HeadBox {
  const depth = skin.max[2] - skin.min[2];
  return {
    center: [
      (skin.min[0] + skin.max[0]) / 2,
      skin.max[1] - depth / 2,
      (skin.min[2] + skin.max[2]) / 2,
    ],
    size: [skin.max[0] - skin.min[0], depth, depth],
  };
}

/** Map a piece into the unit head box: `(p - center) / size` per axis. Normals follow. */
export function normalizePiece(piece: Piece, box: HeadBox): Piece {
  const positions = new Float32Array(piece.positions.length);
  const normals = new Float32Array(piece.normals.length);
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      positions[i + a] = (piece.positions[i + a]! - box.center[a]!) / box.size[a]!;
    }
    // Non-uniform scale: normals transform by the inverse transpose (here, multiply by size).
    const n: Vec3 = [
      piece.normals[i]! * box.size[0],
      piece.normals[i + 1]! * box.size[1],
      piece.normals[i + 2]! * box.size[2],
    ];
    const len = Math.hypot(...n) || 1;
    normals.set([n[0] / len, n[1] / len, n[2] / len], i);
  }
  return { positions, normals, indices: piece.indices.slice() };
}

/**
 * Split a piece into connected parts (triangles that share a vertex position) and keep the parts
 * whose centroid passes `keep`. Used to cut a beard away from the scalp hair it was modelled with.
 */
export function filterParts(piece: Piece, keep: (centroid: Vec3) => boolean): Piece {
  const vertexCount = piece.positions.length / 3;
  // Weld by position so seams (split normals) don't break a part in two.
  const key = (i: number) =>
    [0, 1, 2].map((a) => Math.round(piece.positions[i * 3 + a]! * 1e4)).join(',');
  const canonical = new Map<string, number>();
  const parent = new Int32Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) {
    const k = key(i);
    const c = canonical.get(k);
    parent[i] = c ?? i;
    if (c === undefined) canonical.set(k, i);
  }
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };
  for (let t = 0; t < piece.indices.length; t += 3) {
    union(piece.indices[t]!, piece.indices[t + 1]!);
    union(piece.indices[t]!, piece.indices[t + 2]!);
  }
  const sums = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < vertexCount; i++) {
    const r = find(i);
    const s = sums.get(r) ?? [0, 0, 0, 0];
    s[0] += piece.positions[i * 3]!;
    s[1] += piece.positions[i * 3 + 1]!;
    s[2] += piece.positions[i * 3 + 2]!;
    s[3] += 1;
    sums.set(r, s);
  }
  const kept = new Set<number>();
  for (const [r, s] of sums) if (keep([s[0] / s[3], s[1] / s[3], s[2] / s[3]])) kept.add(r);
  const indices: number[] = [];
  for (let t = 0; t < piece.indices.length; t += 3) {
    if (kept.has(find(piece.indices[t]!))) {
      indices.push(piece.indices[t]!, piece.indices[t + 1]!, piece.indices[t + 2]!);
    }
  }
  return compact({ ...piece, indices: Uint32Array.from(indices) });
}

/** Drop vertices no triangle uses. */
export function compact(piece: Piece): Piece {
  const remap = new Map<number, number>();
  const positions: number[] = [];
  const normals: number[] = [];
  const indices = new Uint32Array(piece.indices.length);
  piece.indices.forEach((v, i) => {
    let n = remap.get(v);
    if (n === undefined) {
      n = remap.size;
      remap.set(v, n);
      positions.push(...piece.positions.subarray(v * 3, v * 3 + 3));
      normals.push(...piece.normals.subarray(v * 3, v * 3 + 3));
    }
    indices[i] = n;
  });
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices };
}

export function mergePieces(pieces: readonly Piece[]): Piece {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  for (const p of pieces) {
    const base = positions.length / 3;
    positions.push(...p.positions);
    normals.push(...p.normals);
    for (const i of p.indices) indices.push(i + base);
  }
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from(indices),
  };
}

// --- glTF access -----------------------------------------------------------------------------

function readVec3(accessor: Accessor): Float32Array {
  const out = new Float32Array(accessor.getCount() * 3);
  const el: number[] = [];
  for (let i = 0; i < accessor.getCount(); i++)
    out.set(accessor.getElement(i, el).slice(0, 3), i * 3);
  return out;
}

function readIndices(accessor: Accessor | null, count: number): Uint32Array {
  if (!accessor) return Uint32Array.from({ length: count }, (_, i) => i);
  return Uint32Array.from(accessor.getArray() as ArrayLike<number>);
}

/** The skinned mesh node whose name ends with `suffix` (`_Head`). */
export function findMeshNode(doc: Document, suffix: string): Node {
  const node = doc
    .getRoot()
    .listNodes()
    .find((n) => n.getMesh() && n.getSkin() && n.getName().endsWith(suffix));
  if (!node) throw new Error(`No skinned mesh node named *${suffix}`);
  return node;
}

/** The inverse bind matrix of `joint` in `node`'s skin: mesh space → joint space. */
export function inverseBindOf(node: Node, joint: string): number[] {
  const skin = node.getSkin();
  if (!skin) throw new Error(`${node.getName()} is not skinned`);
  const index = skin.listJoints().findIndex((j) => j.getName() === joint);
  const ibm = skin.getInverseBindMatrices();
  if (index < 0 || !ibm) throw new Error(`${node.getName()} has no joint ${joint}`);
  return ibm.getElement(index, []);
}

/**
 * The primitives of a skinned mesh node that use one of `materials`, as a piece in the space of
 * the `Head` bone (rigid: bind-pose positions mapped by the head's inverse bind matrix).
 */
export function extractHeadSpace(node: Node, materials: readonly string[]): Piece {
  const ibm = inverseBindOf(node, HEAD_BONE);
  const pieces: Piece[] = [];
  for (const prim of node.getMesh()!.listPrimitives()) {
    if (!materials.includes(prim.getMaterial()?.getName() ?? '')) continue;
    const pos = prim.getAttribute('POSITION');
    const nor = prim.getAttribute('NORMAL');
    if (!pos || !nor) throw new Error(`${node.getName()}: primitive without positions or normals`);
    const p = readVec3(pos);
    const n = readVec3(nor);
    for (let i = 0; i < p.length; i += 3) {
      p.set(transformPoint(ibm, [p[i]!, p[i + 1]!, p[i + 2]!]), i);
      n.set(transformDirection(ibm, [n[i]!, n[i + 1]!, n[i + 2]!]), i);
    }
    pieces.push({
      positions: p,
      normals: n,
      indices: readIndices(prim.getIndices(), pos.getCount()),
    });
  }
  if (pieces.length === 0) {
    throw new Error(`${node.getName()} has no primitive with material ${materials.join('/')}`);
  }
  return mergePieces(pieces);
}

/** Remove the primitives of a mesh node that use one of `materials` (a head's own hair). */
export function dropPrimitives(node: Node, materials: readonly string[]): void {
  for (const prim of node.getMesh()!.listPrimitives()) {
    if (materials.includes(prim.getMaterial()?.getName() ?? '')) prim.dispose();
  }
}

export function renameMaterials(doc: Document, names: Readonly<Record<string, string>>): void {
  for (const m of doc.getRoot().listMaterials()) {
    const next = names[m.getName()];
    if (next) m.setName(next);
  }
}

export function renameNodes(doc: Document, names: Readonly<Record<string, string>>): void {
  for (const n of doc.getRoot().listNodes()) {
    const next = names[n.getName()];
    if (next) n.setName(next);
  }
}

/** Add `HeadMount` under the `Head` bone, mapping the unit head box onto `box`. */
export function addHeadMount(doc: Document, box: HeadBox): Node {
  const head = doc
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === HEAD_BONE && !n.getMesh());
  if (!head) throw new Error('No Head bone');
  const mount = doc.createNode(HEAD_MOUNT).setTranslation(box.center).setScale(box.size);
  head.addChild(mount);
  return mount;
}

/** Add a piece as a rigid mesh node under `parent`. */
export function addPiece(
  doc: Document,
  parent: Node,
  name: string,
  piece: Piece,
  material: Material,
): Node {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const prim = doc
    .createPrimitive()
    .setAttribute(
      'POSITION',
      doc.createAccessor().setType('VEC3').setArray(piece.positions).setBuffer(buffer),
    )
    .setAttribute(
      'NORMAL',
      doc.createAccessor().setType('VEC3').setArray(piece.normals).setBuffer(buffer),
    )
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(piece.indices).setBuffer(buffer))
    .setMaterial(material);
  const node = doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(prim));
  parent.addChild(node);
  return node;
}

/**
 * A matte material named for its colour slot (the client tints it per player). Below full
 * `alpha` it blends over what is under it (stubble over skin).
 */
export function slotMaterial(doc: Document, name: string, color: Vec3, alpha = 1): Material {
  const existing = doc
    .getRoot()
    .listMaterials()
    .find((m) => m.getName() === name);
  if (existing) return existing;
  const material = doc
    .createMaterial(name)
    .setBaseColorFactor([...color, alpha])
    .setRoughnessFactor(0.9)
    .setMetallicFactor(0)
    .setDoubleSided(true);
  return alpha < 1 ? material.setAlphaMode('BLEND') : material;
}

/**
 * Keep the triangles whose three vertices all pass `keep`, pushed out along their normals by
 * `offset` (unit head-box space). Cut from a bald scalp, this makes a close crop.
 */
export function shell(piece: Piece, keep: (p: Vec3) => boolean, offset: number): Piece {
  const at = (i: number): Vec3 => [
    piece.positions[i * 3]!,
    piece.positions[i * 3 + 1]!,
    piece.positions[i * 3 + 2]!,
  ];
  const indices: number[] = [];
  for (let t = 0; t < piece.indices.length; t += 3) {
    const tri = [piece.indices[t]!, piece.indices[t + 1]!, piece.indices[t + 2]!];
    if (tri.every((i) => keep(at(i)))) indices.push(...tri);
  }
  // Push along the normal averaged over coincident vertices, so split edges don't open cracks.
  const key = (i: number) =>
    at(i)
      .map((v) => Math.round(v * 1e4))
      .join(',');
  const sums = new Map<string, Vec3>();
  for (let i = 0; i < piece.positions.length / 3; i++) {
    const s = sums.get(key(i)) ?? [0, 0, 0];
    for (let a = 0; a < 3; a++) s[a] = s[a]! + piece.normals[i * 3 + a]!;
    sums.set(key(i), s);
  }
  const positions = piece.positions.slice();
  for (let i = 0; i < positions.length / 3; i++) {
    const n = sums.get(key(i))!;
    const len = Math.hypot(...n) || 1;
    for (let a = 0; a < 3; a++)
      positions[i * 3 + a] = positions[i * 3 + a]! + (n[a]! / len) * offset;
  }
  return compact({ positions, normals: piece.normals, indices: Uint32Array.from(indices) });
}

/** The inverse of an affine 4×4 matrix (column-major, as glTF stores them). */
export function invertAffine(m: ArrayLike<number>): number[] {
  const [a, b, c, d, e, f, g, h, i] = [
    m[0]!,
    m[4]!,
    m[8]!,
    m[1]!,
    m[5]!,
    m[9]!,
    m[2]!,
    m[6]!,
    m[10]!,
  ];
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  if (Math.abs(det) < 1e-12) throw new Error('invertAffine: singular matrix');
  // Rows of the inverse 3×3.
  const r = [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
  const t = [m[12]!, m[13]!, m[14]!];
  const out = new Array<number>(16).fill(0);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) out[col * 4 + row] = r[row]![col]!;
    out[12 + row] = -(r[row]![0]! * t[0]! + r[row]![1]! * t[1]! + r[row]![2]! * t[2]!);
  }
  out[15] = 1;
  return out;
}

/**
 * The head-to-body neck join (agent's choice, issue #151), as fractions of the neck's radius: the
 * seam's height above the bottom of the head's neck, how far each surface is pulled in on its
 * hidden side, and the height of the body's blend band above the seam.
 */
export const NECK_TUCK = { seam: 0.35, depth: 0.12, above: 0.25 };

const smooth01 = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/** Move the positions of `node`'s primitives that use `materials`, in the `Head` bone's space. */
function moveInHeadSpace(
  node: Node,
  materials: readonly string[],
  move: (q: Vec3) => Vec3 | null,
): number {
  const ibm = inverseBindOf(node, HEAD_BONE);
  const bind = invertAffine(ibm);
  let moved = 0;
  for (const prim of node.getMesh()!.listPrimitives()) {
    if (!materials.includes(prim.getMaterial()?.getName() ?? '')) continue;
    const pos = prim.getAttribute('POSITION')!;
    const el: number[] = [];
    for (let v = 0; v < pos.getCount(); v++) {
      pos.getElement(v, el);
      const q = move(transformPoint(ibm, [el[0]!, el[1]!, el[2]!]));
      if (!q) continue;
      pos.setElement(v, transformPoint(bind, q));
      moved++;
    }
  }
  return moved;
}

/**
 * Join the head's neck to the body's (issue #151). The two are fitted separately, so the body's
 * skin poked out through the head's in places, and the head's trimmed bottom edge showed as a
 * torn line where the body's neck carried on below it. Now the two cross at one seam, a little
 * above the bottom of the head's neck: above it the body's skin is pulled in toward the neck's
 * axis (blending in over a short band), below it the head's neck is pulled in under the body's,
 * so the trimmed edge is hidden and the visible join is a smooth crossing of two surfaces with
 * nearly the same shape and shading. A body with no neck skin of its own (a collared shirt)
 * leaves the head as it is. Returns how many body and head vertices moved.
 */
export function tuckUnderHead(
  body: Node,
  head: Node,
  bodyMaterials: readonly string[],
  headMaterials: readonly string[],
  tuck = NECK_TUCK,
): { body: number; head: number } {
  const headSkin = extractHeadSpace(head, headMaterials).positions;
  let bottom = Infinity;
  let top = -Infinity;
  for (let i = 1; i < headSkin.length; i += 3) {
    bottom = Math.min(bottom, headSkin[i]!);
    top = Math.max(top, headSkin[i]!);
  }
  // The neck's axis and radius: the head's lowest band of vertices.
  const band = bottom + (top - bottom) * 0.05;
  let cx = 0;
  let cz = 0;
  let n = 0;
  for (let i = 0; i < headSkin.length; i += 3) {
    if (headSkin[i + 1]! > band) continue;
    cx += headSkin[i]!;
    cz += headSkin[i + 2]!;
    n++;
  }
  cx /= n;
  cz /= n;
  let radius = 0;
  for (let i = 0; i < headSkin.length; i += 3) {
    if (headSkin[i + 1]! > band) continue;
    radius += Math.hypot(headSkin[i]! - cx, headSkin[i + 2]! - cz) / n;
  }
  const seam = bottom + tuck.seam * radius;
  const pull = (q: Vec3, t: number): Vec3 => {
    const s = 1 - tuck.depth * smooth01(t);
    return [cx + (q[0] - cx) * s, q[1], cz + (q[2] - cz) * s];
  };
  const bodyMoved = moveInHeadSpace(body, bodyMaterials, (q) =>
    q[1] <= seam || Math.hypot(q[0] - cx, q[2] - cz) > radius * 1.6
      ? null
      : pull(q, (q[1] - seam) / (tuck.above * radius)),
  );
  const headMoved =
    bodyMoved === 0
      ? 0
      : moveInHeadSpace(head, headMaterials, (q) =>
          q[1] >= seam ? null : pull(q, (seam - q[1]) / (seam - bottom)),
        );
  return { body: bodyMoved, head: headMoved };
}
