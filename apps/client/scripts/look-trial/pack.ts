import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { clamp } from './sdf';

const { MeshoptSimplifier } = await import(
  createRequire(new URL('../../../../tools/optimize-assets/package.json', import.meta.url)).resolve(
    'meshoptimizer',
  )
);
await MeshoptSimplifier.ready;

export interface Raw {
  position: number[];
  normal: number[];
  color: number[];
  kind: number[];
  joints: number[];
  weights: number[];
  index: number[];
}

/**
 * Writes `src/scenes/look-trial/<name>.bin`, read by `body.ts`: quantized blocks, the full index
 * and then a coarse one of `shadow` indices for shadow maps, where only the outline shows.
 */
export function writeBody(out: Raw, names: readonly string[], name: string, shadow: number): void {
  const count = out.position.length / 3;
  if (count > 65535) throw new Error('too many vertices for 16-bit indices');
  const [coarse] = MeshoptSimplifier.simplify(
    Uint32Array.from(out.index),
    Float32Array.from(out.position),
    3,
    shadow,
    0.02,
    [],
  ) as [Uint32Array];
  const full = out.index.length;
  const index = [...out.index, ...coarse];
  const json = JSON.stringify({ vertices: count, indices: index.length, full, joints: names });
  const head = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const buf = new ArrayBuffer(4 + head.length + count * 24 + index.length * 2 + 8);
  const view = new DataView(buf);
  view.setUint32(0, head.length, true);
  new Uint8Array(buf, 4).set(head);
  let o = 4 + head.length;
  const i16 = (v: number) => {
    view.setInt16(o, Math.round(clamp(v, -1, 1) * 32767), true);
    o += 2;
  };
  for (const v of out.position) i16(v / 2);
  for (const v of out.normal) i16(v);
  for (const v of out.color) view.setUint8(o++, Math.round(Math.sqrt(clamp(v / 2.2)) * 255));
  for (const v of out.kind) view.setUint8(o++, v);
  for (const v of out.joints) view.setUint8(o++, v);
  for (const v of out.weights) view.setUint8(o++, Math.round(v * 255));
  for (const v of index) {
    view.setUint16(o, v, true);
    o += 2;
  }
  const file = new URL(`../../src/scenes/look-trial/${name}.bin`, import.meta.url);
  writeFileSync(file, new Uint8Array(buf, 0, o));
  console.log(
    `${name}: ${count} vertices, ${full / 3} triangles (${coarse.length / 3} in shadows), ${(o / 1024).toFixed(0)} KB`,
  );
}
