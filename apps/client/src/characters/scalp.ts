/**
 * The soft hairline (issue #151): the skin shader shades the skin under and just beyond the scalp
 * hair's border (`SCALP_LINE` in `surfaces.ts`). The border is the hair mesh's own open edge,
 * where the asset build clips it at the skin: found once per hair mesh, carried into each skin
 * mesh's bind-pose position units through the bone the hair is mounted on, resampled into a few
 * evenly spaced points, and handed to that skin's material as uniforms. Which mesh is scalp hair
 * is data on the rig (`SurfaceSpec.scalp`), never a content ID.
 */
import {
  type BufferGeometry,
  Bone,
  Color,
  Matrix4,
  Mesh,
  type Object3D,
  SkinnedMesh,
  Vector3,
} from 'three';
import { type DetailMaterial, SCALP_LINE } from './surfaces';

const isDetail = (m: unknown): m is DetailMaterial =>
  Boolean((m as Partial<DetailMaterial> | null)?.isDetailMaterial);

/**
 * A mesh's open border as loops of points in its own position units: edges used by one
 * triangle, with vertices welded by position first (seams duplicate them). Loops shorter than
 * `minLength` are dropped.
 */
export function borderLoops(geometry: BufferGeometry, minLength = 0): Vector3[][] {
  const pos = geometry.getAttribute('position');
  if (!pos) return [];
  const weld = new Map<string, number>();
  const ids = new Int32Array(pos.count);
  const points: Vector3[] = [];
  for (let i = 0; i < pos.count; i++) {
    const p = new Vector3().fromBufferAttribute(pos, i);
    const key = `${p.x.toFixed(5)},${p.y.toFixed(5)},${p.z.toFixed(5)}`;
    let id = weld.get(key);
    if (id === undefined) {
      id = points.length;
      weld.set(key, id);
      points.push(p);
    }
    ids[i] = id;
  }
  const index = geometry.getIndex();
  const triangles = index ? index.count / 3 : pos.count / 3;
  const corner = (t: number, k: number) => ids[index ? index.getX(t * 3 + k) : t * 3 + k]!;
  const edges = new Map<string, [number, number, number]>();
  for (let t = 0; t < triangles; t++) {
    for (let k = 0; k < 3; k++) {
      const a = corner(t, k);
      const b = corner(t, (k + 1) % 3);
      if (a === b) continue;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const e = edges.get(key);
      if (e) e[2]++;
      else edges.set(key, [a, b, 1]);
    }
  }
  const next = new Map<number, number[]>();
  for (const [a, b, uses] of edges.values()) {
    if (uses !== 1) continue;
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const loops: Vector3[][] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop: number[] = [start];
    seen.add(start);
    let prev = -1;
    let at = start;
    for (;;) {
      const options = (next.get(at) ?? []).filter((v) => v !== prev && !seen.has(v));
      const step = options[0];
      if (step === undefined) break;
      seen.add(step);
      loop.push(step);
      prev = at;
      at = step;
    }
    // Closed when the walk ends next to where it started.
    if ((next.get(at) ?? []).includes(start) && loop.length > 2) loop.push(start);
    const line = loop.map((v) => points[v]!.clone());
    if (length(line) >= minLength) loops.push(line);
  }
  return loops;
}

const length = (line: readonly Vector3[]) =>
  line.reduce((sum, p, i) => (i === 0 ? 0 : sum + p.distanceTo(line[i - 1]!)), 0);

/** `count` points evenly spaced along a polyline, its ends included. */
export function resample(line: readonly Vector3[], count: number): Vector3[] {
  const total = length(line);
  if (line.length < 2 || total === 0) return line.slice(0, 1).map((p) => p.clone());
  const out: Vector3[] = [];
  let seg = 1;
  let walked = 0;
  for (let i = 0; i < count; i++) {
    const target = (total * i) / (count - 1);
    while (seg < line.length - 1 && walked + line[seg]!.distanceTo(line[seg - 1]!) < target) {
      walked += line[seg]!.distanceTo(line[seg - 1]!);
      seg++;
    }
    const a = line[seg - 1]!;
    const b = line[seg]!;
    const d = a.distanceTo(b);
    out.push(a.clone().lerp(b, d > 0 ? Math.min(1, (target - walked) / d) : 0));
  }
  return out;
}

/**
 * Pack loops into the shader's points: each loop gets a share of `capacity` by its length (at
 * least 4), its first point marked as a loop start (w = 0). Returns the points (xyzw) and how
 * many are used.
 */
export function packLoops(
  loops: readonly (readonly Vector3[])[],
  capacity: number,
): { points: Float32Array; count: number } {
  const MIN = 4;
  const points = new Float32Array(capacity * 4);
  // The longest loops that fit at least MIN points each (the hairline itself always does), each
  // given MIN, then the rest shared by length.
  const order = loops
    .map((loop, i) => ({ i, length: length(loop) }))
    .sort((a, b) => b.length - a.length)
    .slice(0, Math.floor(capacity / MIN));
  const total = order.reduce((sum, l) => sum + l.length, 0);
  const spare = capacity - MIN * order.length;
  let count = 0;
  for (const { i, length: l } of order) {
    const n = MIN + Math.floor((spare * l) / (total || 1));
    resample(loops[i]!, n).forEach((p, k) =>
      points.set([p.x, p.y, p.z, k === 0 ? 0 : 1], (count + k) * 4),
    );
    count += n;
  }
  return { points, count };
}

/** The bone a mesh is mounted on: its nearest ancestor bone. */
function mountBone(node: Object3D): Bone | null {
  for (let p = node.parent; p; p = p.parent) if (p instanceof Bone) return p;
  return null;
}

/**
 * The matrix from a mounted mesh's position units into a skinned mesh's bind-pose position
 * units, through the bone both follow: pose-independent for skin weighted to that bone.
 */
function mountToSkin(mounted: Mesh, skin: SkinnedMesh, bone: Bone): Matrix4 | null {
  const i = skin.skeleton.bones.indexOf(bone);
  if (i < 0) return null;
  // As three skins it: world = (bone.matrixWorld · boneInverse) · bindMatrix · p when the skin is
  // attached (its bindMatrixInverse is its current world inverse), else the skin's world ·
  // bindMatrixInverse comes first.
  const boneMatrix = new Matrix4().multiplyMatrices(
    bone.matrixWorld,
    skin.skeleton.boneInverses[i]!,
  );
  const toWorld =
    skin.bindMode === 'attached'
      ? boneMatrix.multiply(skin.bindMatrix)
      : new Matrix4()
          .multiplyMatrices(skin.matrixWorld, skin.bindMatrixInverse)
          .multiply(boneMatrix)
          .multiply(skin.bindMatrix);
  return toWorld.invert().multiply(mounted.matrixWorld);
}

/** Border loops per hair geometry (its own units), shared by every clone of a rig. */
const loopsByGeometry = new WeakMap<BufferGeometry, Vector3[][]>();

function hairLoops(hair: Mesh): Vector3[][] {
  let loops = loopsByGeometry.get(hair.geometry);
  if (!loops) {
    loops = borderLoops(hair.geometry);
    loopsByGeometry.set(hair.geometry, loops);
  }
  return loops;
}

function shownInTree(node: Object3D): boolean {
  for (let n: Object3D | null = node; n; n = n.parent) if (!n.visible) return false;
  return true;
}

/** Loops shorter than this (metres) are specks, not a hairline. */
const MIN_LOOP = 0.02;

/**
 * Hand each skin material of a character model the hairline of the scalp hair it shows now (or
 * none). Call after the appearance has chosen which hair is visible and tinted it.
 */
export function setScalpLine(model: Object3D): void {
  model.updateWorldMatrix(true, true);
  const hair: Mesh[] = [];
  const skins: SkinnedMesh[] = [];
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    if (
      node instanceof SkinnedMesh &&
      materials.some((m) => isDetail(m) && m.surface.kind === 'skin')
    ) {
      skins.push(node);
    } else if (materials.some((m) => isDetail(m) && m.surface.scalp) && shownInTree(node)) {
      hair.push(node);
    }
  });
  for (const skin of skins) {
    const loops: Vector3[][] = [];
    const color = new Color();
    for (const h of hair) {
      const bone = mountBone(h);
      const toSkin = bone && mountToSkin(h, skin, bone);
      if (!toSkin) continue;
      for (const loop of hairLoops(h)) loops.push(loop.map((p) => p.clone().applyMatrix4(toSkin)));
      const m = (Array.isArray(h.material) ? h.material : [h.material]).find(isDetail);
      if (m) color.copy(m.color);
    }
    const materials = Array.isArray(skin.material) ? skin.material : [skin.material];
    for (const m of materials) {
      if (!isDetail(m) || m.surface.kind !== 'skin') continue;
      const min = MIN_LOOP / (m.unitScale || 1);
      const kept = loops.filter((l) => length(l) >= min);
      const { points, count } = packLoops(kept, SCALP_LINE.points);
      m.scalp.points.value.set(points);
      m.scalp.count.value = count;
      m.scalp.color.value.copy(color);
      const centre = new Vector3();
      for (let i = 0; i < count; i++) centre.add(new Vector3().fromArray(points, i * 4));
      if (count > 0) centre.divideScalar(count);
      let radius = 0;
      for (let i = 0; i < count; i++) {
        radius = Math.max(radius, centre.distanceTo(new Vector3().fromArray(points, i * 4)));
      }
      m.scalp.bounds.value.set(
        centre.x,
        centre.y,
        centre.z,
        radius + (SCALP_LINE.width * 1.5) / (m.unitScale || 1),
      );
    }
  }
}
