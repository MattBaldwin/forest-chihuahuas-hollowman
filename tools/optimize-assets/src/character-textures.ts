/**
 * pnpm assets:character-textures — the surface detail maps for player characters (issue #151).
 *
 * Each map is one tileable RGBA image that packs everything a surface needs into one texture
 * fetch (the client samples it triplanar for skin and clothing, along hair flow for hair):
 *
 *   R, G  tangent-space normal x, y (OpenGL convention; z is rebuilt in the shader)
 *   B     roughness
 *   A     albedo detail: 0.5 is neutral, the shader multiplies the tinted colour by 2·A
 *         (for hair, A is strand height: the shells alpha-test against it)
 *
 * Fabric comes from CC0 Poly Haven scans (`pnpm assets:fetch`); skin and hair are generated here
 * from a fixed seed (our own, CC0). Output: `assets-src/core/textures/*-detail.png`, which
 * `pnpm assets:optimize` compresses to linear UASTC KTX2 with mipmaps.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { type DecodedImage, fitImage } from './optimize';

const root = fileURLToPath(new URL('../../../assets-src/', import.meta.url));
const POLYHAVEN = join(root, '.sources/polyhaven');
const OUT = join(root, 'core/textures');

/** Where the client reads the hair cards' coverage scales (see `coverageScales`). */
export const HAIR_CARD_COVERAGE = fileURLToPath(
  new URL('../../../apps/client/src/characters/hair-card-coverage.generated.json', import.meta.url),
);

/** The coverage scales of a hair-card map, as the client reads them. */
export function hairCardCoverage(img: DecodedImage, cutoff = 0.5) {
  const alpha = new Float32Array(img.width * img.height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = img.data[i * 4 + 3]! / 255;
  return { cutoff, scales: coverageScales(alpha, img.width, cutoff) };
}

/** Edge of every detail map (agent's choice: sharp at close-up, small to download). */
export const DETAIL_SIZE = 512;

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

/** A seeded PRNG (mulberry32), so the generated maps are the same on every build. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function readPng(path: string): Promise<DecodedImage> {
  const png = PNG.sync.read(await readFile(path));
  // Some scans are one row taller than wide: keep the square top.
  const size = Math.min(png.width, png.height);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    data.set(png.data.subarray(y * png.width * 4, y * png.width * 4 + size * 4), y * size * 4);
  }
  return { data, width: size, height: size };
}

/** Box blur of a square, tileable field (wraps at the edges), separable. */
export function tileBlur(src: Float32Array, size: number, radius: number): Float32Array {
  const pass = (input: Float32Array, horizontal: boolean) => {
    const out = new Float32Array(input.length);
    const span = radius * 2 + 1;
    for (let line = 0; line < size; line++) {
      const at = (k: number) => {
        const j = ((k % size) + size) % size;
        return horizontal ? input[line * size + j]! : input[j * size + line]!;
      };
      let sum = 0;
      for (let k = -radius; k <= radius; k++) sum += at(k);
      for (let k = 0; k < size; k++) {
        out[horizontal ? line * size + k : k * size + line] = sum / span;
        sum += at(k + radius + 1) - at(k - radius);
      }
    }
    return out;
  };
  return pass(pass(src, true), false);
}

/** Pack a Poly Haven scan (albedo, OpenGL normal, roughness) into one detail map. */
export function packScan(
  albedo: DecodedImage,
  normal: DecodedImage,
  rough: DecodedImage,
): DecodedImage {
  const { width, height } = albedo;
  const n = width * height;
  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const [r, g, b] = [0, 1, 2].map((c) => toLinear(albedo.data[i * 4 + c]! / 255));
    lum[i] = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  }
  // High-pass: divide by the local mean, so only the weave remains. Large, soft light and dark
  // patches in a scan would repeat with every tile and show the tiling as a grid.
  const local = tileBlur(lum, width, Math.max(2, Math.round(width / 16)));
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    data[i * 4] = normal.data[i * 4]!;
    data[i * 4 + 1] = normal.data[i * 4 + 1]!;
    data[i * 4 + 2] = rough.data[i * 4]!;
    data[i * 4 + 3] = Math.round(Math.min(1, (0.5 * lum[i]!) / (local[i] || 1)) * 255);
  }
  return { data, width, height };
}

/** Tileable value noise at integer `period` cells across the tile (`periodY` down it). */
function valueNoise(
  size: number,
  period: number,
  random: () => number,
  periodY = period,
): Float32Array {
  const grid = Float32Array.from({ length: period * periodY }, () => random());
  const out = new Float32Array(size * size);
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * period;
      const gy = (y / size) * periodY;
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const tx = smooth(gx - x0);
      const ty = smooth(gy - y0);
      const at = (i: number, j: number) => grid[(j % periodY) * period + (i % period)]!;
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      out[y * size + x] = a + (b - a) * ty;
    }
  }
  return out;
}

/** Normal map (OpenGL, +y up) from a tileable height field. */
function heightToNormal(h: Float32Array, size: number, strength: number): Float32Array {
  const out = new Float32Array(size * size * 2);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)]!;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      // Image rows run down; OpenGL normal maps have +y up.
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      out[(y * size + x) * 2] = -dx / len;
      out[(y * size + x) * 2 + 1] = -dy / len;
    }
  }
  return out;
}

const byte = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);

function pack(
  size: number,
  normal: Float32Array,
  rough: (i: number) => number,
  albedo: (i: number) => number,
) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = byte(normal[i * 2]! * 0.5 + 0.5);
    data[i * 4 + 1] = byte(normal[i * 2 + 1]! * 0.5 + 0.5);
    data[i * 4 + 2] = byte(rough(i));
    data[i * 4 + 3] = byte(albedo(i));
  }
  return { data, width: size, height: size };
}

/**
 * Skin: fine pores and creases in the normal, slightly oily/dry roughness patches, and soft
 * blotches in the albedo (a neutral detail the client tints with any skin tone). One tile covers
 * about 8 cm of skin.
 */
export function skinDetail(size = DETAIL_SIZE): DecodedImage {
  const random = rng(151);
  const fine = valueNoise(size, 96, random);
  const mid = valueNoise(size, 24, random);
  const blotch = valueNoise(size, 6, random);
  const blotch2 = valueNoise(size, 12, random);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) height[i] = fine[i]! * 0.6 + mid[i]! * 0.4;
  // Pores: small round pits.
  for (let p = 0; p < size * 2.2; p++) {
    const cx = random() * size;
    const cy = random() * size;
    const r = 0.8 + random() * 1.3;
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) {
      for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        if (d >= 1) continue;
        const i = ((y + size) % size) * size + ((x + size) % size);
        height[i] = height[i]! - 0.35 * (1 - d * d);
      }
    }
  }
  const normal = heightToNormal(height, size, 1.4);
  return pack(
    size,
    normal,
    (i) => 0.5 + (mid[i]! - 0.5) * 0.2 + (blotch2[i]! - 0.5) * 0.25,
    (i) => 0.5 + (blotch[i]! - 0.5) * 0.12 + (blotch2[i]! - 0.5) * 0.06 + (height[i]! - 0.5) * 0.05,
  );
}

/**
 * Hair: strands running along v (the hair-flow direction), each with its own width, brightness
 * and length, so shells cut against A break into separate tips. Grooves between strands come
 * through in the normal, and roughness is lower along the strands than in the gaps.
 */
export function hairDetail(size = DETAIL_SIZE): DecodedImage {
  const random = rng(1511);
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size).fill(0.35);
  // A few wide strands (agent's choice, issue #151): ~460 one-to-two-texel strands tiled six
  // times around the head were far above the pixel frequency and aliased into a barcode.
  const strands = Math.round(size * 0.28);
  for (let s = 0; s < strands; s++) {
    const cx = random() * size;
    const width = 2.5 + random() * 3;
    const start = random() * size;
    const length = size * (0.35 + random() * 0.65);
    const peak = 0.55 + random() * 0.45;
    const bright = 0.4 + random() * 0.25;
    const sway = (random() - 0.5) * 6;
    for (let t = 0; t < length; t++) {
      const y = Math.floor(start + t) % size;
      const along = t / length;
      // Full height at the root, tapering to the tip.
      const taper = Math.min(1, (1 - along) * 3) * peak;
      const x0 = cx + sway * Math.sin(along * Math.PI);
      for (let dx = -Math.ceil(width) - 1; dx <= Math.ceil(width) + 1; dx++) {
        const x = Math.floor(x0) + dx;
        const d = Math.abs(x + 0.5 - x0) / width;
        if (d >= 1) continue;
        const h = taper * Math.sqrt(1 - d * d);
        const i = y * size + ((x + size) % size);
        if (h > height[i]!) {
          height[i] = h;
          tone[i] = bright;
        }
      }
    }
  }
  const normal = heightToNormal(height, size, 2.2);
  return pack(
    size,
    normal,
    (i) => 0.62 - height[i]! * 0.2,
    // Hair's A is strand height (shells alpha-test it); the shader shades gaps darker from it.
    (i) => Math.max(height[i]!, 0) * 0.85 + tone[i]! * 0.15 * (height[i]! > 0 ? 1 : 0),
  );
}

/**
 * Hair-card clumps (issue #151): the card texture, separate from the strand map that shells
 * and the under-layer tile. A card is drawn across one of `HAIR_CARD_CLUMPS` columns (u) and
 * from root (v = 0) to tip (v = 1), so every card shows one whole clump:
 *
 * - 17 to 21 overlapping strands per clump, each 9 to 15 texels wide with a soft round profile, so a
 *   strand stays several pixels wide on screen and never aliases into a comb (the first cards
 *   tiled ~460 one-to-two-texel strands over the same width: strand detail far above the pixel
 *   frequency, which read as a barcode);
 * - strands run side by side and gather toward the tip, each ending at its own length with an
 *   alpha falloff, so a card ends in soft, irregular points, never a cut edge;
 * - thinner toward the clump's edges, so neighbouring cards blend instead of butting.
 *
 * Channels: RG the strands' round normal, B a per-strand tone (0.5 neutral; cards take their
 * roughness from the material), A coverage. The client alpha-tests A with alpha-to-coverage, its
 * mip levels scaled by `coverageScales` so clumps keep their coverage when minified.
 */
export const HAIR_CARD_CLUMPS = 4;

export function hairCardDetail(size = DETAIL_SIZE): DecodedImage {
  const random = rng(15112);
  const column = size / HAIR_CARD_CLUMPS;
  const coverage = new Float32Array(size * size);
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size).fill(0.5);
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let c = 0; c < HAIR_CARD_CLUMPS; c++) {
    const left = c * column;
    const mid = left + column / 2;
    const strands = 17 + Math.floor(random() * 5);
    for (let s = 0; s < strands; s++) {
      // Roots spread over the middle 80% of the column (the clump's edges are the outer strands).
      const root = left + column * (0.1 + 0.8 * ((s + 0.25 + random() * 0.5) / strands));
      const tip = mid + (root - mid) * (0.3 + random() * 0.25) + (random() - 0.5) * column * 0.08;
      const length = size * (0.62 + random() * 0.36);
      const halfWidth = 4.5 + random() * 3;
      const sway = (random() - 0.5) * column * 0.06;
      const shade = 0.5 + (random() - 0.5) * 0.45;
      // Outer strands are a little thinner: the clump thins toward its edges.
      const edge = Math.abs(root - mid) / (column * 0.4);
      const peak = 1 - 0.35 * smooth(0.5, 1, edge);
      for (let y = 0; y < length; y++) {
        const along = y / length;
        const x0 = root + (tip - root) * along ** 2.2 + sway * Math.sin(along * Math.PI);
        const w = halfWidth * (1 - 0.6 * along ** 1.5);
        // Each strand fades out over the last quarter of its own length.
        const fade = peak * (1 - smooth(0.72, 1, along));
        for (let x = Math.floor(x0 - w - 1); x <= Math.ceil(x0 + w + 1); x++) {
          if (x < left || x >= left + column) continue;
          const d = Math.abs(x + 0.5 - x0) / w;
          if (d >= 1) continue;
          const profile = Math.cos((d * Math.PI) / 2) ** 2;
          const i = y * size + x;
          const a = profile * fade;
          coverage[i] = 1 - (1 - coverage[i]!) * (1 - a);
          const h = Math.sqrt(1 - d * d) * fade;
          if (h > height[i]!) {
            height[i] = h;
            tone[i] = shade;
          }
        }
      }
    }
  }
  // The clump's body is solid: strands separate only toward its edges and its tips (alpha
  // gaps between every strand read as stripes). Strand definition inside it is shading: the
  // strands' normals and tones.
  for (let c = 0; c < HAIR_CARD_CLUMPS; c++) {
    const mid = c * column + column / 2;
    for (let y = 0; y < size; y++) {
      const along = y / size;
      const halfWidth = column * 0.36 * (1 - 0.55 * along ** 1.6);
      const body = 0.95 * (1 - smooth(0.45, 0.8, along));
      for (let x = c * column; x < (c + 1) * column; x++) {
        const d = Math.abs(x + 0.5 - mid) / halfWidth;
        const fill = body * (1 - smooth(0.55, 1, d));
        const i = y * size + x;
        coverage[i] = Math.max(coverage[i]!, fill);
      }
    }
  }
  const normal = heightToNormal(height, size, 1.6);
  return pack(
    size,
    normal,
    (i) => tone[i]!,
    (i) => coverage[i]!,
  );
}

/** Box-filter a square single-channel image to half its size (one mip level). */
function halve(src: Float32Array, size: number): Float32Array {
  const half = size / 2;
  const out = new Float32Array(half * half);
  for (let y = 0; y < half; y++) {
    for (let x = 0; x < half; x++) {
      const i = y * 2 * size + x * 2;
      out[y * half + x] = (src[i]! + src[i + 1]! + src[i + size]! + src[i + size + 1]!) / 4;
    }
  }
  return out;
}

/**
 * Coverage-preserving alpha scales per mip level (Castaño, "Computing alpha mipmaps"): averaging
 * thin strands lowers their alpha, so an alpha test at `cutoff` thins them out level by level
 * until distant hair turns see-through. For each level, the scale that makes the same fraction of
 * texels pass the test as at level 0 (binary search). The client multiplies alpha by the scale of
 * the level it samples, since the KTX2 encoder builds the mip chain itself.
 */
export function coverageScales(alpha: Float32Array, size: number, cutoff = 0.5): number[] {
  const covered = (a: Float32Array, s: number) => {
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i]! * s >= cutoff) n++;
    return n / a.length;
  };
  const target = covered(alpha, 1);
  const scales = [1];
  let level = alpha;
  for (let n = size; n > 1; n /= 2) {
    level = halve(level, n);
    let lo = 1;
    let hi = 16;
    for (let it = 0; it < 30; it++) {
      const m = (lo + hi) / 2;
      if (covered(level, m) < target) lo = m;
      else hi = m;
    }
    scales.push(Math.round(hi * 1000) / 1000);
  }
  return scales;
}

/**
 * Cloth folds: soft, elongated creases and puckers at garment scale (one tile ≈ 45 cm), layered
 * over the fabric scans so clothing reads as cloth at a distance where the weave is too fine to
 * see. Roughness is neutral; A darkens the crease bottoms slightly.
 */
export function foldDetail(size = DETAIL_SIZE): DecodedImage {
  const random = rng(15111);
  // Elongated across the tile: folds run in drapes, not blobs.
  const a = valueNoise(size, 3, random, 8);
  const b = valueNoise(size, 5, random, 14);
  const c = valueNoise(size, 11, random);
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    // Softened ridges: rounded folds with gentle valleys between them.
    const ridge = (n: number) => (1 - Math.abs(n * 2 - 1)) ** 2;
    height[i] = ridge(a[i]!) * 0.6 + ridge(b[i]!) * 0.3 + c[i]! * 0.1;
  }
  const normal = heightToNormal(height, size, 6);
  return pack(
    size,
    normal,
    () => 0.5,
    (i) => 0.5 + (height[i]! - 0.6) * 0.07,
  );
}

/**
 * The eye (colour, sRGB): the eyeball's front-view coordinates put its front pole at the centre,
 * and the sphere's silhouette at the edge (radius 0.5). A warm off-white sclera with faint
 * veins toward the corners, a hazel iris with radial fibres and a dark limbal ring, and a black
 * pupil. The catchlight is the light's own reflection: the eye material is glossy.
 */
export function eyeTexture(size = 256): DecodedImage {
  const random = rng(1512);
  const fibres = Array.from({ length: 96 }, () => random());
  const veins = valueNoise(size, 10, random);
  const data = new Uint8Array(size * size * 4);
  /** Sphere-surface radii (of the eyeball's 0.5): iris, pupil, limbal ring width. */
  const IRIS = 0.26;
  const PUPIL = 0.1;
  const LIMBUS = 0.03;
  const sclera = [0.93, 0.9, 0.86];
  // Light enough to read as a colour by firelight (a darker iris read as a black hole).
  const irisIn = [0.6, 0.44, 0.22];
  const irisOut = [0.36, 0.26, 0.12];
  const smooth = (a: number, b: number, x: number) => {
    const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x + 0.5) / size - 0.5;
      const v = (y + 0.5) / size - 0.5;
      const r = Math.hypot(u, v);
      const angle = Math.atan2(v, u) / (Math.PI * 2) + 0.5;
      const f = fibres[Math.floor(angle * fibres.length) % fibres.length]!;
      const t = Math.max(0, Math.min(1, (r - PUPIL) / (IRIS - PUPIL)));
      // The iris: lighter near the pupil, darker outward, with radial fibres and a dark limbus.
      const fibre = 0.82 + f * 0.36;
      const limbus = 1 - 0.65 * smooth(IRIS - LIMBUS, IRIS, r);
      const iris = irisIn.map((c, k) => (c + (irisOut[k]! - c) * t) * fibre * limbus);
      // The sclera: faint warm veins and shading toward the sphere's edge.
      const vein = Math.max(0, veins[y * size + x]! - 0.72) * smooth(0.22, 0.42, r) * 1.2;
      const edge = 1 - 0.25 * smooth(0.25, 0.5, r);
      const white = sclera.map((c, k) => c * edge * (1 - vein * [0.1, 0.5, 0.5][k]!));
      const inIris = 1 - smooth(IRIS - 0.004, IRIS + 0.004, r);
      const inPupil = 1 - smooth(PUPIL - 0.006, PUPIL + 0.002, r);
      for (let k = 0; k < 3; k++) {
        const c = (white[k]! * (1 - inIris) + iris[k]! * inIris) * (1 - inPupil) + 0.015 * inPupil;
        data[(y * size + x) * 4 + k] = byte(c);
      }
      data[(y * size + x) * 4 + 3] = 255;
    }
  }
  return { data, width: size, height: size };
}

/** The scans used for clothing (Poly Haven asset → file stems), see ASSETS.md. */
export const SCANS = {
  'cotton-jersey': ['cotton_jersey_diff_1k', 'cotton_jersey_nor_gl_1k', 'cotton_jersey_rough_1k'],
  denim: ['denim_fabric_diff_1k', 'denim_fabric_nor_gl_1k', 'denim_fabric_rough_1k'],
  leather: ['brown_leather_albedo_1k', 'brown_leather_nor_gl_1k', 'brown_leather_rough_1k'],
} as const;

function writePng(path: string, img: DecodedImage): Promise<void> {
  const png = new PNG({ width: img.width, height: img.height });
  png.data = Buffer.from(img.data);
  return writeFile(path, PNG.sync.write(png));
}

export async function buildCharacterTextures(log = console.log): Promise<void> {
  await mkdir(OUT, { recursive: true });
  for (const [name, files] of Object.entries(SCANS)) {
    const [albedo, normal, rough] = await Promise.all(
      files.map((f) => readPng(join(POLYHAVEN, `${f}.png`))),
    );
    const packed = fitImage(packScan(albedo!, normal!, rough!), DETAIL_SIZE);
    await writePng(join(OUT, `${name}-detail.png`), packed);
    log(`${name}-detail.png`);
  }
  await writePng(join(OUT, 'skin-detail.png'), skinDetail());
  await writePng(join(OUT, 'hair-detail.png'), hairDetail());
  await writePng(join(OUT, 'cloth-folds-detail.png'), foldDetail());
  await writePng(join(OUT, 'eye.png'), eyeTexture());
  const cards = hairCardDetail();
  await writePng(join(OUT, 'hair-card-detail.png'), cards);
  const coverage = hairCardCoverage(cards);
  // Written in Prettier's layout, so a rebuild never fails the format check.
  await writeFile(
    HAIR_CARD_COVERAGE,
    `{\n  "cutoff": ${coverage.cutoff},\n  "scales": [${coverage.scales.join(', ')}]\n}\n`,
  );
  log('skin-detail.png, hair-detail.png, hair-card-detail.png, cloth-folds-detail.png, eye.png');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await buildCharacterTextures();
}
