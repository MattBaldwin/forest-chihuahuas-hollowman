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
  type Texture,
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
  /** Albedo (near white, darker where the blood is thick) with the splat's shape in alpha. */
  readonly map: Texture;
  /** Tangent-space normals of the splat's wet relief (a raised, rounded edge). */
  readonly normalMap: Texture;
}

/**
 * A blood splat seen from above: a ragged central pool, satellite drops thrown outwards and a
 * slight meniscus at the rim, so moonlight and the flashlight catch it as wet.
 */
export function splatTextures(size = 256, seed = 40): SplatTextures {
  const rand = lcg(seed);
  const edge = valueNoise(size, 9, rand);
  const fine = valueNoise(size, 31, rand);
  // Satellite drops thrown outwards: streaks stretched along their flight, not round beads.
  const drops: { x: number; y: number; r: number; cx: number; cy: number; len: number }[] = [];
  for (let k = 0; k < 5; k++) {
    const angle = rand() * Math.PI * 2;
    const dist = 0.24 + rand() * 0.16;
    drops.push({
      x: 0.5 + Math.cos(angle) * dist,
      y: 0.5 + Math.sin(angle) * dist,
      r: 0.008 + rand() * 0.016,
      cx: Math.cos(angle),
      cy: Math.sin(angle),
      len: 1.4 + rand() * 1.2,
    });
  }
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const dx = u - 0.5;
      const dy = v - 0.5;
      const r = Math.sqrt(dx * dx + dy * dy);
      // A pool whose edge wanders with the noise, lobed rather than round.
      const lobes = 0.035 * Math.sin(Math.atan2(dy, dx) * 5 + edge(x, y) * 4);
      const rim = 0.19 + 0.1 * (edge(x, y) - 0.5) * 2 + lobes + 0.02 * (fine(x, y) - 0.5);
      let h = 1 - smooth(rim - 0.05, rim, r);
      for (const d of drops) {
        // Distance in the drop's own frame: along its flight (stretched) and across it.
        const ox = u - d.x;
        const oy = v - d.y;
        const along = (ox * d.cx + oy * d.cy) / d.len;
        const across = -ox * d.cy + oy * d.cx;
        h = Math.max(h, 0.8 * (1 - smooth(d.r * 0.4, d.r, Math.hypot(along, across))));
      }
      // Thicker in the middle, with fine ripples; fades to nothing at the outer edge of the tile.
      height[y * size + x] = h * (0.55 + 0.45 * (1 - smooth(0, rim, r))) * smooth(0.5, 0.44, r);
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
      const shade = Math.round((0.6 + 0.25 * (1 - h)) * 255);
      albedo[i] = albedo[i + 1] = albedo[i + 2] = shade;
      albedo[i + 3] = Math.round(smooth(0.02, 0.2, h) * 255);
      // Normals from the height's slope: a meniscus at the rim, flat on top.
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
