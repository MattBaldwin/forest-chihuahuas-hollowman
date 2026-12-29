/**
 * Textures for combat effects (#40), drawn procedurally at load: no third-party asset, nothing to
 * stream. Plain RGBA8 with mipmaps, filterable and uploadable on every WebGL2 context (ADR 0034:
 * no capability-sensitive format, no render target). The pixels stay in memory, so three.js
 * uploads them again after a lost context (ADR 0029).
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three';

function texture(data: Uint8Array, size: number, srgb: boolean): DataTexture {
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
  t.needsUpdate = true;
  return t;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** A small deterministic generator, so every client draws the same splat. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Smooth value noise on a periodic grid (for ragged edges and surface relief). */
function valueNoise(
  size: number,
  cells: number,
  rand: () => number,
): (x: number, y: number) => number {
  const grid = Array.from({ length: cells * cells }, () => rand());
  const at = (i: number, j: number) => grid[((j + cells) % cells) * cells + ((i + cells) % cells)]!;
  return (x, y) => {
    const fx = (x / size) * cells;
    const fy = (y / size) * cells;
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const u = smooth(0, 1, fx - i);
    const v = smooth(0, 1, fy - j);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return a + (b - a) * v;
  };
}

/**
 * A round dot, white with an alpha falloff from radius `edge` (0..1) out to the rim: soft by
 * default (droplets, sparks and embers), nearly hard near 1 (a drop of adult blood, #251).
 */
export function dropTexture(size = 64, edge = 0.35): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy) * 2;
      const a = 1 - smooth(edge, 1, r);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  return texture(data, size, false);
}

/** A very soft round puff (a gaussian falloff, no edge): the mist off a wound. */
export function mistTexture(size = 32): DataTexture {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r2 = (dx * dx + dy * dy) * 4;
      const a = r2 >= 1 ? 0 : Math.exp(-4 * r2) * (1 - r2);
      const i = (y * size + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  return texture(data, size, false);
}

export interface SplatTextures {
  /** Albedo (white where thin, darker where the blood is thick) with the splat's shape in alpha. */
  readonly map: DataTexture;
  /** Tangent-space normals of the splat's wet relief (it slopes down to a thin edge). */
  readonly normalMap: DataTexture;
}

/** How far out (of the tile's side) the splat's edge lies on average, and how far it wanders. */
const SPLAT_EDGE = 0.27;
const SPLAT_WANDERS = 0.13;

/**
 * Blood on the ground seen from above: one uneven pool, thick in the middle, running out thin and
 * soft into the earth. In one piece: a drop thrown out of it, drawn into the texture, is as long as
 * an arm under a body (#310). Drops leave marks of their own.
 */
export function splatTextures(size = 256, seed = 40): SplatTextures {
  const rand = lcg(seed);
  const wide = valueNoise(size, 5, rand);
  const edge = valueNoise(size, 13, rand);
  const fine = valueNoise(size, 41, rand);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy);
      const uneven = 0.58 * wide(x, y) + 0.36 * edge(x, y) + 0.06 * fine(x, y) - 0.5;
      const rim = SPLAT_EDGE + SPLAT_WANDERS * 2 * uneven;
      height[y * size + x] = (1 - smooth(rim * 0.25, rim * 1.35, r)) * smooth(0.5, 0.44, r);
    }
  }
  const albedo = new Uint8Array(size * size * 4);
  const normals = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) =>
    height[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const h = at(x, y);
      const i = (y * size + x) * 4;
      const shade = Math.round((1 - 0.25 * h) * 255);
      albedo[i] = albedo[i + 1] = albedo[i + 2] = shade;
      albedo[i + 3] = Math.round(smooth(0, 0.7, h) * 0.94 * 255);
      const sx = (at(x + 1, y) - at(x - 1, y)) * 1.4;
      const sy = (at(x, y + 1) - at(x, y - 1)) * 1.4;
      const len = Math.sqrt(sx * sx + sy * sy + 1);
      normals[i] = Math.round((-sx / len) * 127.5 + 127.5);
      normals[i + 1] = Math.round((-sy / len) * 127.5 + 127.5);
      normals[i + 2] = Math.round((1 / len) * 127.5 + 127.5);
      normals[i + 3] = 255;
    }
  }
  return { map: texture(albedo, size, true), normalMap: texture(normals, size, false) };
}

/** Wet, lumpy flesh relief for wound caps (tileable normals). */
export function woundNormalTexture(size = 64, seed = 41): DataTexture {
  const rand = lcg(seed);
  const n = valueNoise(size, 8, rand);
  const f = valueNoise(size, 23, rand);
  const h = (x: number, y: number) =>
    n((x + size) % size, (y + size) % size) * 0.7 + f((x + size) % size, (y + size) % size) * 0.3;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sx = (h(x + 1, y) - h(x - 1, y)) * 4;
      const sy = (h(x, y + 1) - h(x, y - 1)) * 4;
      const len = Math.sqrt(sx * sx + sy * sy + 1);
      const i = (y * size + x) * 4;
      data[i] = Math.round((-sx / len) * 127.5 + 127.5);
      data[i + 1] = Math.round((-sy / len) * 127.5 + 127.5);
      data[i + 2] = Math.round((1 / len) * 127.5 + 127.5);
      data[i + 3] = 255;
    }
  }
  const t = texture(data, size, false);
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}
