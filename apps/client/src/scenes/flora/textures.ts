import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  UnsignedByteType,
} from 'three';

/**
 * Procedural textures for vegetation and placeholder props: bark and stone (albedo + normal
 * maps, tileable) and an alpha-tested card atlas (needle sprays, dead leaves, fern fronds, grass
 * blades). They are generated in code at start-up, so they add nothing to the download budget
 * and need no third-party licence (ASSETS.md). Albedo is near-white detail that the content's
 * vertex colours tint, so species keep their own colours.
 *
 * Generation is deterministic (a hash, not `Math.random`) so every client sees the same forest.
 */

/** Cells of the card atlas (2 × 2). Each cell's content sits inside a transparent margin. */
export const CARD = { NEEDLES: 0, LEAF: 1, FROND: 2, BLADES: 3 } as const;
export type CardCell = (typeof CARD)[keyof typeof CARD];

/** UV rectangle [u0, v0, u1, v1] of an atlas cell. */
export function cardRect(cell: CardCell): [number, number, number, number] {
  const u0 = (cell % 2) * 0.5;
  const v0 = Math.floor(cell / 2) * 0.5;
  return [u0, v0, u0 + 0.5, v0 + 0.5];
}

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Tileable value noise with `period` cells across the texture (0..1 coordinates). */
function noise(u: number, v: number, px: number, py: number, seed: number): number {
  const x = u * px;
  const y = v * py;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const w = (i: number, j: number) =>
    hash((((x0 + i) % px) + px) % px, (((y0 + j) % py) + py) % py, seed);
  const a = w(0, 0) + (w(1, 0) - w(0, 0)) * sx;
  const b = w(0, 1) + (w(1, 1) - w(0, 1)) * sx;
  return a + (b - a) * sy;
}

function fbm(u: number, v: number, px: number, py: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += noise(u, v, px << o, py << o, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function makeTexture(data: Uint8Array, size: number, color: boolean, repeat: boolean): Texture {
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** A height field → tangent-space normal map (tileable). */
function normalsFrom(height: Float32Array, size: number, strength: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  const h = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x + 1, y) - h(x - 1, y)) * strength;
      const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
      const len = Math.sqrt(dx * dx + dy * dy + 1);
      const i = (y * size + x) * 4;
      out[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      out[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      out[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

export interface SurfaceMaps {
  map: Texture;
  normalMap: Texture;
}

/** Furrowed bark: vertical ridges broken into plates (u around the trunk, v up it). */
export function barkMaps(size = 512): SurfaceMaps {
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const warp = fbm(u, v, 4, 4, 11, 3) * 0.35;
      const ridges = 1 - Math.abs(fbm(u + warp, v * 0.25, 10, 2, 3, 3) * 2 - 1);
      const plates = fbm(u, v, 6, 10, 7, 3);
      const fine = fbm(u, v, 32, 32, 5, 2);
      const hgt = ridges * 0.7 + plates * 0.2 + fine * 0.1;
      height[y * size + x] = hgt;
      const l = 0.55 + hgt * 0.5 + (fine - 0.5) * 0.1;
      const i = (y * size + x) * 4;
      // Slightly warmer in the crests, cooler in the furrows.
      albedo[i] = Math.min(255, l * 238);
      albedo[i + 1] = Math.min(255, l * 232);
      albedo[i + 2] = Math.min(255, l * 226);
      albedo[i + 3] = 255;
    }
  }
  return {
    map: makeTexture(albedo, size, true, true),
    normalMap: makeTexture(normalsFrom(height, size, 6), size, false, true),
  };
}

/** Weathered stone: lumpy, pitted, lichen-flecked. */
export function stoneMaps(size = 256): SurfaceMaps {
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const lump = fbm(u, v, 4, 4, 21, 4);
      const crack = Math.abs(fbm(u, v, 3, 3, 31, 3) * 2 - 1);
      const hgt = lump * 0.8 + Math.min(1, crack * 8) * 0.2;
      height[y * size + x] = hgt;
      const lichen = fbm(u, v, 8, 8, 41, 2) > 0.62 ? 0.12 : 0;
      const l = 0.62 + (lump - 0.5) * 0.45 - (crack < 0.04 ? 0.2 : 0);
      const i = (y * size + x) * 4;
      albedo[i] = Math.min(255, (l + lichen * 0.6) * 240);
      albedo[i + 1] = Math.min(255, (l + lichen) * 240);
      albedo[i + 2] = Math.min(255, (l + lichen * 0.3) * 236);
      albedo[i + 3] = 255;
    }
  }
  return {
    map: makeTexture(albedo, size, true, true),
    normalMap: makeTexture(normalsFrom(height, size, 3), size, false, true),
  };
}

/** Paints soft-edged strokes into one atlas cell (coordinates 0..1 within the cell). */
class CellPainter {
  private readonly data: Uint8Array;
  private readonly atlas: number;
  private readonly cell: CardCell;
  constructor(data: Uint8Array, atlas: number, cell: CardCell) {
    this.data = data;
    this.atlas = atlas;
    this.cell = cell;
  }
  private get size() {
    return this.atlas / 2;
  }
  /** A capsule from a to b, radius r (cell units), with brightness l. */
  stroke(ax: number, ay: number, bx: number, by: number, r: number, l: number) {
    const s = this.size;
    const ox = (this.cell % 2) * s;
    const oy = Math.floor(this.cell / 2) * s;
    // Keep a transparent margin so mip levels never bleed between cells.
    const lo = 6 / s;
    const hi = 1 - 6 / s;
    const x0 = Math.max(Math.floor((Math.min(ax, bx) - r) * s), Math.ceil(lo * s));
    const x1 = Math.min(Math.ceil((Math.max(ax, bx) + r) * s), Math.floor(hi * s));
    const y0 = Math.max(Math.floor((Math.min(ay, by) - r) * s), Math.ceil(lo * s));
    const y1 = Math.min(Math.ceil((Math.max(ay, by) + r) * s), Math.floor(hi * s));
    const dx = bx - ax;
    const dy = by - ay;
    const dd = dx * dx + dy * dy || 1e-9;
    const rpx = Math.max(r * s, 0.6);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = (x + 0.5) / s;
        const py = (y + 0.5) / s;
        const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / dd));
        const ex = (ax + dx * t - px) * s;
        const ey = (ay + dy * t - py) * s;
        const d = Math.sqrt(ex * ex + ey * ey);
        const cover = Math.max(0, Math.min(1, rpx + 0.5 - d));
        if (cover <= 0) continue;
        const i = ((oy + y) * this.atlas + ox + x) * 4;
        const a = this.data[i + 3]! / 255;
        const na = a + cover * (1 - a);
        const c = l * 255;
        for (let k = 0; k < 3; k++)
          this.data[i + k] = (this.data[i + k]! * a * (1 - cover) + c * cover) / Math.max(na, 1e-6);
        this.data[i + 3] = na * 255;
      }
    }
  }
}

/**
 * The card atlas. NEEDLES: a conifer spray, base at v = 0 and tip at v = 1, needles fanning off
 * a twig. LEAF: a curled, lobed dead leaf, stem at v = 0. FROND: a frost-killed fern frond.
 * BLADES: a tuft of dead grass or reeds.
 */
export function cardAtlas(size = 1024): Texture {
  // Transparent pixels carry a mid grey so filtering never pulls dark fringes into the cards.
  const data = new Uint8Array(size * size * 4).map((_, i) => (i % 4 === 3 ? 0 : 150));
  const r = (i: number, k: number) => hash(i, k, 97);

  const needles = new CellPainter(data, size, CARD.NEEDLES);
  // Side twigs first, then needles on every twig, so the spray reads as a branchlet.
  const twigs: [number, number, number, number][] = [[0.5, 0.06, 0.5, 0.94]];
  for (let i = 0; i < 9; i++) {
    const t = 0.18 + i * 0.08;
    const side = i % 2 ? 1 : -1;
    const len = 0.34 * (1 - t * 0.6);
    twigs.push([0.5, t, 0.5 + side * len, t + len * 0.55]);
  }
  let n = 0;
  for (const [ax, ay, bx, by] of twigs) {
    needles.stroke(ax, ay, bx, by, 0.006, 0.45);
    const len = Math.hypot(bx - ax, by - ay);
    const count = Math.round(len * 140);
    for (let k = 0; k < count; k++) {
      const t = k / count;
      const px = ax + (bx - ax) * t;
      const py = ay + (by - ay) * t;
      for (const side of [-1, 1]) {
        const ang = Math.atan2(by - ay, bx - ax) + side * (0.7 + r(n, 1) * 0.5);
        const nl = (0.045 + r(n, 2) * 0.03) * (1 - t * 0.35);
        needles.stroke(
          px,
          py,
          px + Math.cos(ang) * nl,
          py + Math.sin(ang) * nl,
          0.0035,
          0.72 + r(n, 3) * 0.28,
        );
        n++;
      }
    }
  }

  const leaf = new CellPainter(data, size, CARD.LEAF);
  // A lobed outline filled with veins radiating from the midrib.
  for (let i = 0; i < 260; i++) {
    const t = i / 260;
    const y = 0.12 + t * 0.78;
    const lobes = Math.abs(Math.sin(t * Math.PI * 3.5));
    const w = Math.sin(t * Math.PI) * (0.18 + lobes * 0.14) * (0.92 + r(i, 4) * 0.08);
    const curl = Math.sin(t * 2.3) * 0.04;
    leaf.stroke(0.5 + curl - w, y, 0.5 + curl + w, y, 0.006, 0.7 + r(i, 5) * 0.25);
  }
  leaf.stroke(0.5, 0.06, 0.5, 0.88, 0.007, 0.42);
  for (let i = 0; i < 7; i++) {
    const y = 0.2 + i * 0.1;
    leaf.stroke(0.5, y, 0.3, y + 0.08, 0.003, 0.5);
    leaf.stroke(0.5, y, 0.7, y + 0.08, 0.003, 0.5);
  }

  const frond = new CellPainter(data, size, CARD.FROND);
  frond.stroke(0.5, 0.04, 0.5, 0.95, 0.008, 0.5);
  for (let i = 0; i < 22; i++) {
    const t = 0.1 + i * 0.039;
    const len = 0.34 * Math.sin(Math.min(1, t * 1.15) * Math.PI) + 0.02;
    for (const side of [-1, 1]) {
      // Pinnae curl down, some broken short.
      const broken = r(i, side + 9) < 0.18 ? 0.5 : 1;
      frond.stroke(0.5, t, 0.5 + side * len * broken, t + len * 0.25, 0.011, 0.6 + r(i, 6) * 0.3);
    }
  }

  const blades = new CellPainter(data, size, CARD.BLADES);
  for (let i = 0; i < 26; i++) {
    const x = 0.2 + r(i, 7) * 0.6;
    const h = 0.45 + r(i, 8) * 0.45;
    const lean = (r(i, 9) - 0.5) * 0.35;
    // Two segments: up, then bent over (dead stems).
    const mx = x + lean * 0.4;
    const my = 0.06 + h * 0.6;
    blades.stroke(x, 0.06, mx, my, 0.007, 0.55 + r(i, 10) * 0.3);
    blades.stroke(mx, my, mx + lean * 0.8, 0.06 + h, 0.004, 0.6 + r(i, 11) * 0.3);
  }
  return makeTexture(data, size, true, false);
}
