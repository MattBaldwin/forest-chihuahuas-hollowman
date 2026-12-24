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
import type { Accessor, Document, Node, Skin } from '@gltf-transform/core';
import {
  autoSmooth,
  decimate,
  DEFAULT_REFINE,
  groupOf,
  refine,
  type RefineMesh,
  type RefineOptions,
  type Vec3,
  smoothGroupBorders,
  taubin,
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
  /** Triangles in the detail region, when one was given. */
  detail?: number;
}

/**
 * A part of a skinned mesh with its own triangle budget and an extra smoothing pass (issue
 * #211): the hands, which the close-up camera sees at a few centimetres per hundred pixels.
 * Vertices belong to it by their skin weight on the matching joints.
 */
export interface DetailRegion {
  /** Joints (by name) whose weights put a vertex in the region. */
  joints: RegExp;
  /** The region's triangles, out of the node's total (both sides together). */
  triangles: number;
  /** Masked Taubin iterations on the region before decimating: rounds boxy source planes. */
  relax: number;
  /**
   * Darken the folds across the region's joints (knuckles, finger creases) by up to this much, as
   * vertex colour (`creaseField`; 0 or absent for none).
   */
  crease?: number;
  /** How dark the grooves between digits are, relative to `crease` (`digitSides`; 0 for none). */
  grooves?: number;
}

/** A skin joint's bind-pose position (mesh space) and its parent's index in the skin (−1). */
export interface JointFrame {
  position: Vec3;
  parent: number;
}

/** Bind-pose joint positions from a skin's inverse bind matrices (each joint's origin). */
export function jointFrames(skin: Skin): JointFrame[] {
  const joints = skin.listJoints();
  const ibm = skin.getInverseBindMatrices();
  const m: number[] = [];
  return joints.map((j, i) => {
    ibm!.getElement(i, m);
    // Column-major M: solve M·p + t = 0 for the origin p (Cramer's rule on the 3×3 part).
    const [a, b, c] = [
      [m[0]!, m[4]!, m[8]!],
      [m[1]!, m[5]!, m[9]!],
      [m[2]!, m[6]!, m[10]!],
    ] as const;
    const r: Vec3 = [-m[12]!, -m[13]!, -m[14]!];
    const det3 = (x: Vec3, y: Vec3, z: Vec3) =>
      x[0] * (y[1] * z[2] - y[2] * z[1]) -
      x[1] * (y[0] * z[2] - y[2] * z[0]) +
      x[2] * (y[0] * z[1] - y[1] * z[0]);
    const col = (k: number): Vec3 => [a[k]!, b[k]!, c[k]!];
    const rows = (cols: Vec3[]): [Vec3, Vec3, Vec3] => [
      [cols[0]![0], cols[1]![0], cols[2]![0]],
      [cols[0]![1], cols[1]![1], cols[2]![1]],
      [cols[0]![2], cols[1]![2], cols[2]![2]],
    ];
    const d = det3(...rows([col(0), col(1), col(2)])) || 1;
    const position: Vec3 = [
      det3(...rows([r, col(1), col(2)])) / d,
      det3(...rows([col(0), r, col(2)])) / d,
      det3(...rows([col(0), col(1), r])) / d,
    ];
    const p = j.getParentNode();
    return { position, parent: p ? joints.indexOf(p) : -1 };
  });
}

/**
 * Crease strength per vertex (0–1): skin folds across each joint of the region whose parent is
 * also in the region (knuckles and finger joints). The fold is the plane through the joint,
 * across its bone; a vertex is creased by a Gaussian of its distance from that plane (`width`, a
 * fraction of the bone's length), if it belongs to that bone or the one before it.
 */
export function creaseField(
  mesh: RefineMesh,
  frames: readonly JointFrame[],
  inRegion: readonly boolean[],
  width = 0.1,
): Float32Array {
  const n = mesh.positions.length / 3;
  const out = new Float32Array(n);
  const folds = frames.map((f, j) => {
    if (!inRegion[j] || f.parent < 0 || !inRegion[f.parent]) return null;
    const p = frames[f.parent]!.position;
    const axis: Vec3 = [f.position[0] - p[0], f.position[1] - p[1], f.position[2] - p[2]];
    const len = Math.hypot(...axis) || 1;
    return { axis: axis.map((x) => x / len) as Vec3, sigma: width * len };
  });
  for (let v = 0; v < n; v++) {
    let c = 0;
    for (let k = 0; k < 4; k++) {
      const j = mesh.joints![v * 4 + k]!;
      const fold = folds[j];
      if (!fold || mesh.weights![v * 4 + k]! < 0.1) continue;
      // Vertices of this bone and the one before it: weight on both counts.
      let w = 0;
      for (let q = 0; q < 4; q++) {
        const jq = mesh.joints![v * 4 + q]!;
        if (jq === j || jq === frames[j]!.parent) w += mesh.weights![v * 4 + q]!;
      }
      if (w < 0.6) continue;
      const o = frames[j]!.position;
      const d =
        (mesh.positions[v * 3]! - o[0]) * fold.axis[0] +
        (mesh.positions[v * 3 + 1]! - o[1]) * fold.axis[1] +
        (mesh.positions[v * 3 + 2]! - o[2]) * fold.axis[2];
      c = Math.max(c, Math.exp(-((d / fold.sigma) ** 2)));
    }
    out[v] = c;
  }
  return out;
}

/**
 * Groove strength per vertex (0–1) on the sides of the region's digits (#211): where a finger
 * presses against the next one, little light reaches, and that dark groove is what makes curled
 * fingers read as separate fingers rather than one band. A digit is a region joint whose parent
 * is in the region too; its side is across its bone, in the plane of the palm (the plane through
 * the root region joint and its two most divergent children, e.g. the index and little-finger
 * roots). The palm itself (the root joint) gets none.
 */
export function digitSides(
  mesh: RefineMesh,
  frames: readonly JointFrame[],
  inRegion: readonly boolean[],
): Float32Array {
  const n = mesh.positions.length / 3;
  const out = new Float32Array(n);
  const sub3 = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const unit = (a: Vec3): Vec3 => {
    const l = Math.hypot(...a) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const crossV = (a: Vec3, b: Vec3): Vec3 => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const children = frames.map((_, j) => frames.flatMap((f, c) => (f.parent === j ? [c] : [])));
  const root = (j: number): number => {
    let r = j;
    while (frames[r]!.parent >= 0 && inRegion[frames[r]!.parent]) r = frames[r]!.parent;
    return r;
  };
  const palm = frames.map((f, j) => {
    if (!inRegion[j]) return null;
    const kids = children[j]!.filter((c) => inRegion[c]).map((c) =>
      unit(sub3(frames[c]!.position, f.position)),
    );
    let best: Vec3 | null = null;
    let least = 2;
    for (let a = 0; a < kids.length; a++) {
      for (let b = a + 1; b < kids.length; b++) {
        const d = kids[a]![0] * kids[b]![0] + kids[a]![1] * kids[b]![1] + kids[a]![2] * kids[b]![2];
        if (d < least) {
          least = d;
          best = unit(crossV(kids[a]!, kids[b]!));
        }
      }
    }
    return best;
  });
  // Each digit bone: origin, axis along its own segment, and its side direction.
  const digits = frames.map((f, j) => {
    if (!inRegion[j] || f.parent < 0 || !inRegion[f.parent]) return null;
    const normal = palm[root(j)];
    if (!normal) return null;
    const child = children[j]!.find((c) => inRegion[c]);
    const axis = unit(
      child !== undefined
        ? sub3(frames[child]!.position, f.position)
        : sub3(f.position, frames[f.parent]!.position),
    );
    return { origin: f.position, axis, side: unit(crossV(axis, normal)) };
  });
  for (let v = 0; v < n; v++) {
    // The digit this vertex mostly belongs to.
    let j = -1;
    let w = 0;
    for (let k = 0; k < 4; k++) {
      const jj = mesh.joints![v * 4 + k]!;
      if (digits[jj] && mesh.weights![v * 4 + k]! > w) {
        w = mesh.weights![v * 4 + k]!;
        j = jj;
      }
    }
    const digit = j >= 0 ? digits[j]! : null;
    if (!digit || w < 0.5) continue;
    const p: Vec3 = [
      mesh.positions[v * 3]!,
      mesh.positions[v * 3 + 1]!,
      mesh.positions[v * 3 + 2]!,
    ];
    const r = sub3(p, digit.origin);
    const along = r[0] * digit.axis[0] + r[1] * digit.axis[1] + r[2] * digit.axis[2];
    const radial = unit([
      r[0] - along * digit.axis[0],
      r[1] - along * digit.axis[1],
      r[2] - along * digit.axis[2],
    ]);
    const across =
      radial[0] * digit.side[0] + radial[1] * digit.side[1] + radial[2] * digit.side[2];
    out[v] = Math.min(1, (w - 0.5) * 2) * across ** 2;
  }
  return out;
}

/** Hands and fingers (the source rigs' `Hand`, `Thumb2`, `Index3`… joints, both sides). */
export const HAND_JOINTS = /^(Hand|Thumb|Index|Middle|Ring|Pinky)/;

/** Each vertex's total skin weight on the joints `joints` matches (0–1). */
export function regionWeights(
  mesh: RefineMesh,
  jointNames: readonly string[],
  joints: RegExp,
): Float32Array {
  const n = mesh.positions.length / 3;
  const out = new Float32Array(n);
  const hit = jointNames.map((name) => joints.test(name));
  for (let v = 0; v < n; v++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (hit[mesh.joints![v * 4 + k]!]) w += mesh.weights![v * 4 + k]!;
    out[v] = Math.min(1, w);
  }
  return out;
}

/**
 * Refine, then reduce to `target` triangles, with the region's triangles budgeted on their own.
 * Region triangles are tagged as their own groups while decimating (group × 2 + 1), so the
 * simplifier locks the border between the region and the rest: the wrist seam stays watertight.
 */
async function refineWithRegion(
  source: RefineMesh,
  opts: RefineOptions,
  target: number,
  maxError: number,
  jointNames: readonly string[],
  frames: readonly JointFrame[],
  region: DetailRegion | undefined,
): Promise<{ mesh: RefineMesh; detail?: number }> {
  if (!region) return { mesh: await decimate(refine(source, opts), target, maxError) };
  let refined = refine(source, opts);
  // Smooth only inside the region, fading out over the wrist (by weight), so the forearm stays.
  const weight = regionWeights(refined, jointNames, region.joints);
  const mask = weight.map((w) => Math.min(1, Math.max(0, (w - 0.5) * 2)));
  refined = taubin(refined, region.relax, 0.5, -0.53, mask);
  const tagged = new Uint16Array(refined.groups.length);
  const targets = new Map<number, number>();
  const inRegion = new Map<number, number>();
  for (let t = 0; t < tagged.length; t++) {
    let w = 0;
    for (let k = 0; k < 3; k++) w += weight[refined.indices[t * 3 + k]!]!;
    const hand = w / 3 > 0.5 ? 1 : 0;
    tagged[t] = refined.groups[t]! * 2 + hand;
    if (hand) inRegion.set(tagged[t]!, (inRegion.get(tagged[t]!) ?? 0) + 1);
  }
  const regionTotal = [...inRegion.values()].reduce((a, b) => a + b, 0);
  for (const [g, n] of inRegion) targets.set(g, Math.round((region.triangles * n) / regionTotal));
  // Keep the vertices that carry a crease, so the fold stays a line after reducing.
  const extra = region.crease
    ? {
        data: creaseField(
          refined,
          frames,
          jointNames.map((name) => region.joints.test(name)),
        ),
        weight: 1,
      }
    : null;
  const reduced = await decimate(
    { ...refined, groups: tagged },
    target,
    maxError,
    null,
    targets,
    extra,
  );
  let detail = 0;
  const groups = reduced.groups.map((g) => {
    if (g & 1) detail++;
    return g >> 1;
  });
  return { mesh: { ...reduced, groups }, detail };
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
  region?: DetailRegion,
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
  const skinJoints = node.getSkin()!.listJoints();
  const jointNames = skinJoints.map((j) => j.getName());
  const frames = jointFrames(node.getSkin()!);
  const inRegion = jointNames.map((name) => (region ? region.joints.test(name) : false));
  const { mesh: refined, detail } = await refineWithRegion(
    source,
    opts,
    Math.round(before * growth),
    maxError,
    jointNames,
    frames,
    region,
  );
  // Material borders (necklines, cuffs, hems) as smooth curves, not the source's zigzag.
  const shaded = autoSmooth(smoothGroupBorders(refined), opts.creaseAngle);
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (type: 'VEC3' | 'VEC4' | 'SCALAR', array: Float32Array | Uint16Array | Uint32Array) =>
    doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  let after = 0;
  prims.forEach((prim, g) => {
    const part = groupOf(shaded, g);
    after += part.indices.length / 3;
    let crease = region?.crease ? creaseField(part, frames, inRegion) : null;
    if (crease && region?.grooves) {
      const sides = digitSides(part, frames, inRegion);
      crease = crease.map((c, v) => Math.max(c, sides[v]! * region.grooves!));
    }
    const next = doc
      .createPrimitive()
      .setAttribute('POSITION', acc('VEC3', part.positions))
      .setAttribute('NORMAL', acc('VEC3', part.normals))
      .setAttribute('JOINTS_0', acc('VEC4', part.joints!))
      .setAttribute('WEIGHTS_0', acc('VEC4', part.weights!))
      .setIndices(acc('SCALAR', part.indices))
      .setMaterial(prim.getMaterial());
    if (crease && crease.some((c) => c > 0.05)) {
      // Folded skin: darker, and a little warmer (less light reaches into a crease).
      const k = region!.crease!;
      const tint = new Float32Array(crease.length * 3);
      crease.forEach((c, v) => tint.set([1 - 0.85 * k * c, 1 - k * c, 1 - k * c], v * 3));
      next.setAttribute('COLOR_0', acc('VEC3', tint));
    }
    mesh.addPrimitive(next);
    prim.dispose();
  });
  return { node: node.getName(), before, after, ...(detail !== undefined ? { detail } : {}) };
}

/** A mesh node's triangles (non-indexed primitives count their vertices). */
export function sourceTriangles(node: Node): number {
  return (node.getMesh()?.listPrimitives() ?? []).reduce((sum, p) => {
    const idx = p.getIndices();
    return sum + (idx ? idx.getCount() : (p.getAttribute('POSITION')?.getCount() ?? 0)) / 3;
  }, 0);
}

/** Every skinned mesh node of a document. */
export function skinnedMeshNodes(doc: Document): Node[] {
  return doc
    .getRoot()
    .listNodes()
    .filter((n) => n.getMesh() && n.getSkin());
}
