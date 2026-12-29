import { writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createRequire } from 'node:module';
import { Vector3 } from 'three';

const { MeshoptSimplifier } = await import(
  createRequire(new URL('../../../../tools/optimize-assets/package.json', import.meta.url)).resolve(
    'meshoptimizer',
  )
);
await MeshoptSimplifier.ready;

const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));

export interface Raw {
  position: number[];
  normal: number[];
  uv: number[];
  joints: number[];
  weights: number[];
  index: number[];
  /** Triangles that only a severed part shows. */
  under?: number[];
}

/** Normals, with those a fold cancelled out taken from a face beside them: a zero one shades as NaN. */
function sound({ position, normal, index }: Raw): number[] {
  const n = [...normal];
  const p = (i: number) => new Vector3().fromArray(position, i * 3);
  for (let i = 0; i < n.length; i += 3) {
    if (Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) > 0.9) continue;
    const best = new Vector3(0, 0, 0);
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t]!, index[t + 1]!, index[t + 2]!];
      if (a !== i / 3 && b !== i / 3 && c !== i / 3) continue;
      const face = p(b)
        .sub(p(a))
        .cross(p(c).sub(p(a)));
      if (face.lengthSq() > best.lengthSq()) best.copy(face);
    }
    if (!best.lengthSq()) best.set(0, 1, 0);
    best.normalize().toArray(n, i);
  }
  return n;
}

/**
 * Writes `src/scenes/look-trial/<name>.bin`, read by `body.ts`: quantized blocks, the full index,
 * a lighter one to draw from a distance, for some a third one for a small picture, and a coarse one
 * for shadow maps, where only the outline shows. All use the same vertices. Returns every triangle
 * that is ever drawn with its paint.
 */
export function writeBody(
  out: Raw,
  names: readonly string[],
  name: string,
  triangles: { far: number; shadow: number; least?: number },
  /** Vertices that cast nothing worth drawing: hair lies on a head that already does. */
  thin: (vertex: number) => boolean,
  /** Vertices the distant copy leaves out. */
  near: (vertex: number) => boolean,
  eyes: readonly number[][],
  /** Joints that move without the game's skeleton: the parent of each (-1: none) and where it sits. */
  rest: readonly number[][] = [],
  /** The sculpt's parts, in the order of their vertices, and how many each has. */
  parts: readonly (readonly [string, number])[] = [],
): number[] {
  const count = out.position.length / 3;
  if (count > 65535) throw new Error('too many vertices for 16-bit indices');
  // Shadows have no seams, so the copy is welded where the textures split it.
  const first = new Map<string, number>();
  const welded = Array.from({ length: count }, (_, i) => {
    const key = out.position.slice(i * 3, i * 3 + 3).join();
    if (!first.has(key)) first.set(key, i);
    return first.get(key)!;
  });
  // "Sloppy" ignores how the clothes' open edges connect, which is what stops the careful one.
  const [coarse] = MeshoptSimplifier.simplifySloppy(
    Uint32Array.from(
      out.index.filter((_, k) => !thin(out.index[k - (k % 3)]!)),
      (i) => welded[i]!,
    ),
    Float32Array.from(out.position),
    3,
    null,
    triangles.shadow * 3,
    0.05,
  ) as [Uint32Array];
  const light = (much: number) =>
    MeshoptSimplifier.simplifyWithAttributes(
      Uint32Array.from(out.index.filter((_, k) => !near(out.index[k - (k % 3)]!))),
      Float32Array.from(out.position),
      3,
      Float32Array.from(out.uv),
      2,
      [0.4, 0.4],
      null,
      much * 3,
      0.1,
      ['Prune', 'Permissive'],
    )[0] as Uint32Array;
  const far = light(triangles.far);
  const least = triangles.least ? light(triangles.least) : [];
  const full = out.index.length;
  const index = [...out.index, ...far, ...least, ...coarse];
  const under = out.under ?? [];
  const json = JSON.stringify({
    vertices: count,
    indices: index.length,
    full,
    far: far.length,
    ...(least.length && { least: least.length }),
    joints: names,
    eyes,
    rest,
    parts,
    ...(under.length && { under: under.length }),
  });
  const head = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const buf = new ArrayBuffer(4 + head.length + count * 24 + (index.length + under.length) * 2 + 8);
  const view = new DataView(buf);
  view.setUint32(0, head.length, true);
  new Uint8Array(buf, 4).set(head);
  let o = 4 + head.length;
  const i16 = (v: number) => {
    view.setInt16(o, Math.round(clamp(v, -1, 1) * 32767), true);
    o += 2;
  };
  for (const v of out.position) i16(v / 2);
  for (const v of sound(out)) i16(v);
  for (const v of out.uv) {
    view.setUint16(o, Math.round(clamp(v) * 65535), true);
    o += 2;
  }
  for (const v of out.joints) view.setUint8(o++, v);
  for (const v of out.weights) view.setUint8(o++, Math.round(v * 255));
  for (const v of [...index, ...under]) {
    view.setUint16(o, v, true);
    o += 2;
  }
  const file = new URL(`../../src/scenes/look-trial/${name}.bin`, import.meta.url);
  writeFileSync(file, gzipSync(new Uint8Array(buf, 0, o), { level: 9 }));
  console.log(
    `${name}: ${count} vertices, ${full / 3} triangles (${far.length / 3} from afar, ${least.length / 3} from further, ${coarse.length / 3} in shadows), ${(o / 1024).toFixed(0)} KB`,
  );
  return [...out.index, ...far, ...least, ...under];
}
