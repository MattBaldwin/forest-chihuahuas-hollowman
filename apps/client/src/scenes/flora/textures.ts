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

/**
 * Cells of the card atlas: 4 columns × 2 rows of tall cells (cards are longer than wide). Each
 * cell's content sits inside a transparent margin.
 */
export const CARD = { NEEDLES: 0, LEAF: 1, FROND: 2, BLADES: 3, TWIGS: 4 } as const;
export type CardCell = (typeof CARD)[keyof typeof CARD];
const ATLAS_COLS = 4;
const ATLAS_ROWS = 2;

/** UV rectangle [u0, v0, u1, v1] of an atlas cell. */
export function cardRect(cell: CardCell): [number, number, number, number] {
  const u0 = (cell % ATLAS_COLS) / ATLAS_COLS;
  const v0 = Math.floor(cell / ATLAS_COLS) / ATLAS_ROWS;
  return [u0, v0, u0 + 1 / ATLAS_COLS, v0 + 1 / ATLAS_ROWS];
}

/**
 * Generated once per page and shared: disposing a material or texture only frees GPU memory,
 * and three.js uploads the same data again if a later view uses it.
 */
function memo<T>(build: (size?: number) => T): (size?: number) => T {
  const cache = new Map<number | undefined, T>();
  return (size?: number) => {
    let v = cache.get(size);
    if (v === undefined) cache.set(size, (v = build(size)));
    return v;
  };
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
export const barkMaps = memo(buildBarkMaps);
function buildBarkMaps(size = 512): SurfaceMaps {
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
export const stoneMaps = memo(buildStoneMaps);
function buildStoneMaps(size = 256): SurfaceMaps {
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
  /** A capsule from a to b (cell coordinates 0..1), radius r (in cell widths), brightness l. */
  stroke(ax: number, ay: number, bx: number, by: number, r: number, l: number) {
    const sx = this.atlas / ATLAS_COLS;
    const sy = this.atlas / ATLAS_ROWS;
    const ox = (this.cell % ATLAS_COLS) * sx;
    const oy = Math.floor(this.cell / ATLAS_COLS) * sy;
    // In pixels. Keep a transparent margin so mip levels never bleed between cells.
    const m = 6;
    const [pax, pay, pbx, pby] = [ax * sx, ay * sy, bx * sx, by * sy];
    const rpx = Math.max(r * sx, 0.6);
    const x0 = Math.max(Math.floor(Math.min(pax, pbx) - rpx - 1), m);
    const x1 = Math.min(Math.ceil(Math.max(pax, pbx) + rpx + 1), sx - m - 1);
    const y0 = Math.max(Math.floor(Math.min(pay, pby) - rpx - 1), m);
    const y1 = Math.min(Math.ceil(Math.max(pay, pby) + rpx + 1), sy - m - 1);
    const dx = pbx - pax;
    const dy = pby - pay;
    const dd = dx * dx + dy * dy || 1e-9;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const t = Math.max(0, Math.min(1, ((px - pax) * dx + (py - pay) * dy) / dd));
        const ex = pax + dx * t - px;
        const ey = pay + dy * t - py;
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
export const cardAtlas = memo(buildCardAtlas);
function buildCardAtlas(size = 1024): Texture {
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
          0.005,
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
  const bare = new CellPainter(data, size, CARD.TWIGS);
  // Bare late-autumn twigs: a thin stem that forks two or three times into finer, slightly kinked
  // twigs. Sparse, so the sky shows through; no buds or leaves (clinging leaves are their own cards).
  const twig = (
    x: number,
    y: number,
    ang: number,
    len: number,
    r: number,
    depth: number,
    id: number,
  ) => {
    let cx = x;
    let cy = y;
    let a = ang;
    const steps = 4;
    for (let k = 0; k < steps; k++) {
      a += (hash(id, k, 61) - 0.5) * 0.35;
      const nx = cx + Math.cos(a) * (len / steps) * 2;
      const ny = cy + Math.sin(a) * (len / steps);
      const taper = 1 - (k + 1) / (steps + 1);
      bare.stroke(cx, cy, nx, ny, Math.max(0.0035, r * (0.45 + 0.55 * taper)), 0.42);
      cx = nx;
      cy = ny;
      // One fork partway along, alternating sides.
      if (depth > 0 && (k === 1 || (k === 2 && hash(id, 9, 3) < 0.5))) {
        const side = (id + k) % 2 ? 1 : -1;
        twig(
          cx,
          cy,
          a + side * (0.5 + hash(id, k, 7) * 0.3),
          len * 0.55,
          r * 0.6,
          depth - 1,
          id * 7 + k + 1,
        );
      }
    }
  };
  twig(0.5, 0.04, Math.PI / 2, 0.9, 0.012, 2, 1);
  return makeTexture(data, size, true, false);
}

export interface GroundMaps extends SurfaceMaps {
  roughnessMap: Texture;
}

/**
 * Late-autumn forest floor (tileable): dark soil under overlapping fallen leaves (lobed oak and
 * maple shapes, curled, some skeletonised), with twigs and needles. Albedo is a soft, mostly
 * neutral detail layer; the terrain's vertex colours (zone palette and leaf-litter drifts) tint
 * it. Height from leaf layering drives the normal map; leaves are a little glossier than soil.
 */
export const groundMaps = memo(buildGroundMaps);
function buildGroundMaps(size = 1024): GroundMaps {
  const n = size * size;
  const height = new Float32Array(n);
  const rough = new Float32Array(n).fill(1);
  const col = new Float32Array(n * 3);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      const soil = fbm(u, v, 16, 16, 71, 4);
      const i = y * size + x;
      height[i] = soil * 0.25;
      const l = 0.34 + soil * 0.12;
      col[i * 3] = l;
      col[i * 3 + 1] = l * 0.9;
      col[i * 3 + 2] = l * 0.82;
    }
  }
  // Leaf hues: tan, russet, grey-brown and a few darker, wet ones (before the vertex tint).
  // Damp umber and brown, desaturated; only a few leaves catch a paler highlight.
  const hues: [number, number, number][] = [
    [0.62, 0.5, 0.4],
    [0.58, 0.44, 0.34],
    [0.5, 0.44, 0.38],
    [0.66, 0.5, 0.38],
    [0.42, 0.36, 0.3],
  ];
  const leaves = Math.round((size * size) / 300);
  for (let k = 0; k < leaves; k++) {
    const cx = hash(k, 1, 83) * size;
    const cy = hash(k, 2, 83) * size;
    // Leaves drift into clumps with bare soil and needles between.
    if (fbm(cx / size, cy / size, 4, 4, 97, 2) < 0.18 + hash(k, 10, 83) * 0.12) continue;
    const len = size * (0.01 + Math.pow(hash(k, 3, 83), 1.5) * 0.03);
    const wid = len * (0.28 + hash(k, 4, 83) * 0.24);
    const ang = hash(k, 5, 83) * Math.PI * 2;
    const lobes = 2 + Math.floor(hash(k, 6, 83) * 3);
    const hue = hues[Math.floor(hash(k, 7, 83) * hues.length)]!;
    const bright = hash(k, 8, 83) < 0.04 ? 1.05 : 0.66 + hash(k, 8, 83) * 0.18;
    // Leaves lie nearly flat on one another: small steps, so edges don't read as cracks.
    const layer = 0.12 + (k / leaves) * 0.12;
    const tint = [
      0.85 + hash(k, 15, 83) * 0.3,
      0.85 + hash(k, 16, 83) * 0.3,
      0.9 + hash(k, 17, 83) * 0.2,
    ];
    const curl = hash(k, 9, 83) * 0.08;
    const ca = Math.cos(ang);
    const sa = Math.sin(ang);
    const reach = Math.ceil(len) + 1;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        // Leaf space: along (0..1 from stem to tip) and across (−1..1).
        const lx = (dx * ca + dy * sa) / len + 0.5;
        const ly = (-dx * sa + dy * ca) / wid;
        if (lx < 0 || lx > 1) continue;
        // Pointed at the tip, lobed along the sides.
        const outline =
          Math.pow(Math.sin(lx * Math.PI), 0.8) *
          (1 - lx * 0.35) *
          (0.7 + 0.3 * Math.abs(Math.sin(lx * Math.PI * lobes)));
        const edge = outline - Math.abs(ly);
        if (edge <= 0) continue;
        const cover = Math.min(1, edge * wid * 0.6);
        const px = (((Math.round(cx) + dx) % size) + size) % size;
        const py = (((Math.round(cy) + dy) % size) + size) % size;
        const i = py * size + px;
        const vein = Math.abs(ly) < 0.06 ? 0.75 : 1;
        // Darker at the stem and the rim, paler towards the tip, mottled across the blade.
        const mottle = 0.85 + 0.3 * hash(px >> 2, py >> 2, k & 15);
        const shadeL =
          bright *
          vein *
          mottle *
          (0.78 + 0.3 * lx) *
          (0.7 + 0.3 * Math.min(1, edge * 5)) *
          (0.85 + 0.15 * (1 - Math.abs(ly)));
        for (let c = 0; c < 3; c++)
          col[i * 3 + c] = col[i * 3 + c]! * (1 - cover) + hue[c]! * tint[c]! * shadeL * cover;
        const h = layer + curl * Math.abs(ly) + (1 - Math.abs(ly)) * 0.03;
        height[i] = height[i]! * (1 - cover) + h * cover;
        rough[i] = rough[i]! * (1 - cover) + 0.78 * cover;
      }
    }
  }
  // Twigs and fallen needles on top.
  for (let k = 0; k < leaves / 6; k++) {
    const x0 = hash(k, 11, 89) * size;
    const y0 = hash(k, 12, 89) * size;
    const ang = hash(k, 13, 89) * Math.PI * 2;
    const len = size * (0.01 + hash(k, 14, 89) * 0.05);
    const steps = Math.ceil(len);
    for (let s = 0; s <= steps; s++) {
      const px = ((Math.round(x0 + Math.cos(ang) * s) % size) + size) % size;
      const py = ((Math.round(y0 + Math.sin(ang) * s) % size) + size) % size;
      const i = py * size + px;
      col[i * 3] = 0.3;
      col[i * 3 + 1] = 0.25;
      col[i * 3 + 2] = 0.2;
      height[i] = 1;
    }
  }
  const albedo = new Uint8Array(n * 4);
  const roughness = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) albedo[i * 4 + c] = Math.min(255, col[i * 3 + c]! * 1.15 * 255);
    albedo[i * 4 + 3] = 255;
    // three.js reads roughness from the green channel.
    roughness[i * 4 + 1] = rough[i]! * 255;
    roughness[i * 4 + 3] = 255;
  }
  return {
    map: makeTexture(albedo, size, true, true),
    normalMap: makeTexture(normalsFrom(height, size, 1.6), size, false, true),
    roughnessMap: makeTexture(roughness, size, false, true),
  };
}
