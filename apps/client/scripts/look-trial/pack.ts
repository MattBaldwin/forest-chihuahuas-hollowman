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

/** How much longer on the texture than on the body, against the usual, makes a triangle a stray. */
const STRAY = 4;

/**
 * Simplified across the texture's seams, a triangle can have corners on two pieces of the texture
 * and shows a strip of all that lies between. At a seam each corner has twins, one per piece: this
 * takes those that lie closest together, if they face the same way.
 */
export function onOnePiece(
  { position, uv, normal }: Pick<Raw, 'position' | 'uv' | 'normal'>,
  index: ArrayLike<number>,
): number[] {
  const apart = (a: number, b: number) =>
    Math.hypot(...[0, 1, 2].map((k) => position[a * 3 + k]! - position[b * 3 + k]!));
  const painted = (a: number, b: number) =>
    Math.hypot(uv[a * 2]! - uv[b * 2]!, uv[a * 2 + 1]! - uv[b * 2 + 1]!);
  const round = (by: typeof apart, [a, b, c]: readonly number[]) =>
    by(a!, b!) + by(b!, c!) + by(c!, a!);
  const spot = (v: number) => position.slice(v * 3, v * 3 + 3).join();
  const at = new Map<string, number[]>();
  for (let v = 0; v < position.length / 3; v++) at.set(spot(v), [...(at.get(spot(v)) ?? []), v]);
  const twins = (a: number) =>
    at
      .get(spot(a))!
      .filter(
        (b) => [0, 1, 2].reduce((d, k) => d + normal[a * 3 + k]! * normal[b * 3 + k]!, 0) > 0.5,
      );
  const triangles = Array.from({ length: index.length / 3 }, (_, t) =>
    [0, 1, 2].map((k) => index[t * 3 + k]!),
  );
  const stretch = (t: readonly number[]) => round(painted, t) / Math.max(1e-4, round(apart, t));
  const usual = triangles.map(stretch).sort((a, b) => a - b)[triangles.length >> 1]!;
  return triangles.flatMap((own) => {
    let best = own;
    if (stretch(own) > STRAY * usual)
      for (const a of twins(own[0]!))
        for (const b of twins(own[1]!))
          for (const c of twins(own[2]!))
            if (round(painted, [a, b, c]) < round(painted, best)) best = [a, b, c];
    return best;
  });
}

/**
 * A point's weights as bytes that add up to 255 again. Rounded each for itself they are off by one or
 * two, and that much too large or too small the point is drawn about the figure's origin: 4 mm at a
 * hand, another way than its neighbours, which makes teeth of every smooth outline.
 */
export function inBytes(weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const exact = weights.map((v) => (v / sum) * 255);
  const out = exact.map(Math.floor);
  const rest = exact.map((v, i) => [v - out[i]!, i] as const).sort((a, b) => b[0] - a[0]);
  for (let left = 255 - out.reduce((a, b) => a + b, 0), i = 0; left > 0; left--, i++)
    out[rest[i]![1]]!++;
  return out;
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
    onOnePiece(
      out,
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
      )[0] as Uint32Array,
    );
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
  for (let i = 0; i < out.weights.length; i += 4)
    for (const v of inBytes(out.weights.slice(i, i + 4))) view.setUint8(o++, v);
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
