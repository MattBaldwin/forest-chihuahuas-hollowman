/**
 * Hair with a strand look (issue #151): the Quaternius hair is a solid, faceted volume. Each hair
 * and facial-hair piece is smoothed (`smooth-mesh.ts`), given hair-flow texture coordinates, and
 * wrapped in a few offset **shells**. The client draws the solid base with a strand texture and
 * alpha-tests each shell against strand height, so the outer layers break into individual
 * strands at the silhouette and over the surface (shell texturing, an alpha-tested equivalent of
 * hair cards). Everything stays in unit head-box space, so the same pieces fit both bodies.
 */
import type { Document, Material, Node } from '@gltf-transform/core';
import type { Piece, Vec3 } from './player-bodies';
import {
  autoSmooth,
  decimate,
  DEFAULT_REFINE,
  hairFlowUVs,
  refine,
  type RefineOptions,
} from './smooth-mesh';

/**
 * Smooth a rigid piece: weld, refine with curved edges, reduce to at most `maxTriangles` (flat
 * areas first), auto-smooth normals.
 */
export async function smoothPiece(
  piece: Piece,
  maxTriangles: number,
  opts: RefineOptions = DEFAULT_REFINE,
  maxError = 0.06,
): Promise<Piece> {
  const refined = refine(
    {
      positions: piece.positions,
      indices: piece.indices,
      groups: new Uint16Array(piece.indices.length / 3),
    },
    opts,
  );
  const shaded = autoSmooth(await decimate(refined, maxTriangles, maxError), opts.creaseAngle);
  return { positions: shaded.positions, normals: shaded.normals, indices: shaded.indices };
}

/** A piece with texture coordinates. */
export interface TexturedPiece extends Piece {
  uvs: Float32Array;
}

/** A shell layer stack: the layer (0..1, outermost 1) of each vertex rides in `layers`. */
export interface ShellStack extends TexturedPiece {
  layers: Float32Array;
}

export interface HairOptions {
  /** Strand texture repeats around the head. */
  repeat: number;
  /** Shell layers over the base (0 for none). */
  layers: number;
  /** Distance from the base to the outermost shell (unit head box). */
  thickness: number;
}

/** Agent's choice (issue #151), tuned on the turntable. */
export const HAIR_OPTIONS: HairOptions = { repeat: 6, layers: 1, thickness: 0.02 };

/** Where hair flow radiates from: a little below the crown, the middle of the skull. */
const FLOW_CENTER: Vec3 = [0, -0.05, 0];

/**
 * Give a piece hair-flow coordinates. Triangles that straddle the azimuth wrap (behind the head)
 * get their own copies of the low-side vertices, shifted by one turn, so no triangle smears the
 * whole texture across itself.
 */
export function withHairFlow(piece: Piece, repeat: number): TexturedPiece {
  const base = hairFlowUVs(piece.positions, FLOW_CENTER, repeat);
  const positions = Array.from(piece.positions);
  const normals = Array.from(piece.normals);
  const uvs = Array.from(base);
  const indices = Array.from(piece.indices);
  const shifted = new Map<number, number>();
  for (let t = 0; t < indices.length; t += 3) {
    const tri = [indices[t]!, indices[t + 1]!, indices[t + 2]!];
    const us = tri.map((v) => uvs[v * 2]!);
    if (Math.max(...us) - Math.min(...us) <= repeat / 2) continue;
    tri.forEach((v, k) => {
      if (uvs[v * 2]! >= repeat / 2) return;
      let copy = shifted.get(v);
      if (copy === undefined) {
        copy = positions.length / 3;
        shifted.set(v, copy);
        positions.push(...piece.positions.subarray(v * 3, v * 3 + 3));
        normals.push(...piece.normals.subarray(v * 3, v * 3 + 3));
        uvs.push(uvs[v * 2]! + repeat, uvs[v * 2 + 1]!);
      }
      indices[t + k] = copy;
    });
  }
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    uvs: Float32Array.from(uvs),
    indices: Uint32Array.from(indices),
  };
}

/**
 * Offset copies of a piece along its normals, `layers` of them up to `thickness`. Normals are
 * averaged over coincident vertices first, so split normals don't open cracks between shells.
 */
export function shellStack(piece: TexturedPiece, layers: number, thickness: number): ShellStack {
  const count = piece.positions.length / 3;
  const key = (i: number) =>
    [0, 1, 2].map((a) => Math.round(piece.positions[i * 3 + a]! * 1e4)).join(',');
  const sums = new Map<string, Vec3>();
  for (let i = 0; i < count; i++) {
    const s = sums.get(key(i)) ?? [0, 0, 0];
    for (let a = 0; a < 3; a++) s[a] = s[a]! + piece.normals[i * 3 + a]!;
    sums.set(key(i), s);
  }
  const positions = new Float32Array(count * 3 * layers);
  const normals = new Float32Array(count * 3 * layers);
  const uvs = new Float32Array(count * 2 * layers);
  const layer = new Float32Array(count * layers);
  const indices = new Uint32Array(piece.indices.length * layers);
  for (let l = 0; l < layers; l++) {
    const f = (l + 1) / layers;
    for (let i = 0; i < count; i++) {
      const n = sums.get(key(i))!;
      const len = Math.hypot(...n) || 1;
      const o = l * count + i;
      for (let a = 0; a < 3; a++) {
        positions[o * 3 + a] = piece.positions[i * 3 + a]! + (n[a]! / len) * thickness * f;
      }
      normals.set(piece.normals.subarray(i * 3, i * 3 + 3), o * 3);
      uvs.set(piece.uvs.subarray(i * 2, i * 2 + 2), o * 2);
      layer[o] = f;
    }
    for (let k = 0; k < piece.indices.length; k++) {
      indices[l * piece.indices.length + k] = piece.indices[k]! + l * count;
    }
  }
  return { positions, normals, uvs, layers: layer, indices };
}

function primitive(doc: Document, piece: TexturedPiece, material: Material, layers?: Float32Array) {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (type: 'VEC2' | 'VEC3' | 'SCALAR', array: Float32Array | Uint32Array) =>
    doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', acc('VEC3', piece.positions))
    .setAttribute('NORMAL', acc('VEC3', piece.normals))
    .setAttribute('TEXCOORD_0', acc('VEC2', piece.uvs))
    .setIndices(acc('SCALAR', piece.indices))
    .setMaterial(material);
  if (layers) {
    // The shell layer rides in the second UV set's u (v unused).
    const uv1 = new Float32Array(layers.length * 2);
    layers.forEach((l, i) => (uv1[i * 2] = l));
    prim.setAttribute('TEXCOORD_1', acc('VEC2', uv1));
  }
  return prim;
}

/**
 * Add a textured piece as a rigid mesh node under `parent`, with its shells (if any) as a second
 * primitive using `shellMaterial`.
 */
export function addTexturedPiece(
  doc: Document,
  parent: Node,
  name: string,
  piece: TexturedPiece,
  material: Material,
  shells?: { stack: ShellStack; material: Material },
): Node {
  const mesh = doc.createMesh(name).addPrimitive(primitive(doc, piece, material));
  if (shells) mesh.addPrimitive(primitive(doc, shells.stack, shells.material, shells.stack.layers));
  const node = doc.createNode(name).setMesh(mesh);
  parent.addChild(node);
  return node;
}
