import type { WorldData } from './types';

function fnv(h: number, word: number): number {
  h ^= word & 0xff;
  h = Math.imul(h, 0x01000193);
  h ^= (word >>> 8) & 0xff;
  h = Math.imul(h, 0x01000193);
  h ^= (word >>> 16) & 0xff;
  h = Math.imul(h, 0x01000193);
  h ^= word >>> 24;
  return Math.imul(h, 0x01000193);
}

/**
 * A fingerprint of a world's terrain: every heightmap sample (as raw float bits), every
 * feature vertex and every log. Two worlds with the same fingerprint have the same ground.
 */
export function worldFingerprint(world: WorldData): string {
  let h = 0x811c9dc5;
  const bits = new Uint32Array(
    world.heightmap.heights.buffer,
    world.heightmap.heights.byteOffset,
    world.heightmap.heights.length,
  );
  for (let i = 0; i < bits.length; i++) h = fnv(h, bits[i] as number);
  const f64 = new Float64Array(1);
  const u32 = new Uint32Array(f64.buffer);
  const num = (v: number) => {
    f64[0] = v;
    h = fnv(h, u32[0] as number);
    h = fnv(h, u32[1] as number);
  };
  for (const f of world.features) {
    num(f.id);
    for (const p of f.points) {
      num(p.x);
      num(p.z);
      num(p.halfWidth);
      num(p.core);
      num(p.magnitude);
      num(p.level);
    }
    for (const s of f.flow ?? []) num(s);
  }
  for (const l of world.logs) {
    num(l.x);
    num(l.y);
    num(l.z);
    num(l.yaw);
    num(l.pitch);
    num(l.length);
    num(l.radius);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
