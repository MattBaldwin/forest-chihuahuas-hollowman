/**
 * Asset optimization pipeline.
 *
 * Source files live in `assets-src/<bundle>/<path>` at the repo root and are
 * written to `apps/client/public/assets/<bundle>/<path>`:
 *
 * - `.glb` / `.gltf`: dedup, prune, weld, then textures → KTX2 (Basis ETC1S for
 *   colour, UASTC for normal maps), then Meshopt geometry compression
 *   (EXT_meshopt_compression). Output is always `.glb`.
 * - `.png` / `.jpg`: → `.ktx2` (ETC1S with mipmaps). Packed data maps named `*-detail.png`
 *   (normal, roughness and albedo detail in one, see `character-textures.ts`) → linear UASTC
 *   with Zstandard supercompression, so the normals survive compression.
 * - Anything else (audio `.ogg`/`.m4a`, `.json`, fonts): copied unchanged.
 */
import { mkdir, readdir, readFile, stat, writeFile, copyFile } from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';
import { NodeIO, type Document, type Transform } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, weld } from '@gltf-transform/functions';
import jpeg from 'jpeg-js';
import { ktx2 } from 'ktx2-encoder/gltf-transform';
import { encodeToKTX2 } from 'ktx2-encoder';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { PNG } from 'pngjs';
import { textureBudget } from './texture-budget';

export interface DecodedImage {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Largest texture edge written by the pipeline (art-direction asset budgets). */
export const DEFAULT_MAX_TEXTURE_SIZE = 1024;

/** Halve an RGBA image with a 2×2 box filter. Odd edges clamp. */
export function halveImage(img: DecodedImage): DecodedImage {
  const width = Math.max(1, img.width >> 1);
  const height = Math.max(1, img.height >> 1);
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const x0 = Math.min(img.width - 1, x * 2);
      const x1 = Math.min(img.width - 1, x * 2 + 1);
      const y0 = Math.min(img.height - 1, y * 2);
      const y1 = Math.min(img.height - 1, y * 2 + 1);
      for (let c = 0; c < 4; c++) {
        const sum =
          (img.data[(y0 * img.width + x0) * 4 + c] as number) +
          (img.data[(y0 * img.width + x1) * 4 + c] as number) +
          (img.data[(y1 * img.width + x0) * 4 + c] as number) +
          (img.data[(y1 * img.width + x1) * 4 + c] as number);
        data[(y * width + x) * 4 + c] = (sum + 2) >> 2;
      }
    }
  }
  return { data, width, height };
}

/** Downscale by halving until both edges fit `maxSize`. */
export function fitImage(img: DecodedImage, maxSize: number): DecodedImage {
  let out = img;
  while (out.width > maxSize || out.height > maxSize) out = halveImage(out);
  return out;
}

let maxTextureSize = DEFAULT_MAX_TEXTURE_SIZE;
export function setMaxTextureSize(size: number): void {
  maxTextureSize = size;
}

/** Decode, then fit to the max texture size. Used by the KTX2 encoder. */
export async function decodeImage(buffer: Uint8Array): Promise<DecodedImage> {
  return fitImage(await decodeRaw(buffer), maxTextureSize);
}

/** Pure-JS PNG/JPEG decoder (no native dependencies), RGBA output. */
export async function decodeRaw(buffer: Uint8Array): Promise<DecodedImage> {
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  if (isPng) {
    const png = PNG.sync.read(Buffer.from(buffer));
    return { data: new Uint8Array(png.data), width: png.width, height: png.height };
  }
  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
  if (isJpeg) {
    const img = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: true });
    return { data: img.data, width: img.width, height: img.height };
  }
  throw new Error('Unsupported image format (expected PNG or JPEG)');
}

export async function createIO(): Promise<NodeIO> {
  await MeshoptDecoder.ready;
  await MeshoptEncoder.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });
}

export interface ModelOptions {
  /** Skip KTX2 texture compression (faster iteration). */
  skipTextures?: boolean;
}

export function modelTransforms(options: ModelOptions = {}): Transform[] {
  // Keep vertex attributes no texture refers to: hair carries hair-flow coordinates (and shells
  // their layer) that the client's own shaders read (issue #151).
  const transforms: Transform[] = [dedup(), prune({ keepAttributes: true }), weld()];
  if (!options.skipTextures) {
    transforms.push(
      ktx2({
        isUASTC: true,
        isNormalMap: true,
        generateMipmap: true,
        slots: /^normalTexture$/,
        imageDecoder: decodeImage,
      }),
      ktx2({
        isUASTC: false,
        qualityLevel: 160,
        generateMipmap: true,
        slots: /^(?!normalTexture$).*/,
        imageDecoder: decodeImage,
      }),
    );
  }
  transforms.push(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  return transforms;
}

export async function optimizeModel(
  io: NodeIO,
  input: Uint8Array,
  options?: ModelOptions,
): Promise<Uint8Array> {
  const doc: Document = await io.readBinary(input);
  await doc.transform(...modelTransforms(options));
  return io.writeBinary(doc);
}

/** Packed linear data maps (`*-detail.png`): UASTC, not sRGB, for normal-map precision. */
export const isDataTexture = (path: string) => /-detail\.png$/i.test(path);

/**
 * How a standalone texture is encoded, from its file name. Normal maps (`_nor`, `_normal`) hold
 * vectors, not colours: they are linear and UASTC (RDO and Zstandard), as in models, because
 * ETC1S blocks them.
 * Roughness, AO and packed ARM maps (`_rough`, `_ao`, `_arm`) are linear data in ETC1S. Every
 * other texture is an sRGB colour map in ETC1S. Packed detail maps (`*-detail.png`) are
 * handled by `optimizeTexture` before this.
 */
export function textureEncoding(path: string): { uastc: boolean; srgb: boolean } {
  const name = path.replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
  if (/[_-](nor|normal)([_.-]|$)/.test(name)) return { uastc: true, srgb: false };
  if (/[_-](rough|roughness|ao|arm)([_.-]|$)/.test(name)) return { uastc: false, srgb: false };
  return { uastc: false, srgb: true };
}

export async function optimizeTexture(input: Uint8Array, path = ''): Promise<Uint8Array> {
  if (isDataTexture(path)) {
    return encodeToKTX2(input, {
      isUASTC: true,
      generateMipmap: true,
      isSetKTX2SRGBTransferFunc: false,
      isPerceptual: false,
      needSupercompression: true,
      enableRDO: true,
      rdoQualityLevel: 1,
      imageDecoder: decodeImage,
    });
  }
  const { uastc, srgb } = textureEncoding(path);
  return encodeToKTX2(input, {
    isUASTC: uastc,
    // Zstandard over UASTC, with RDO so the blocks compress: three's KTX2Loader decodes it.
    needSupercompression: uastc,
    enableRDO: uastc,
    rdoQualityLevel: 1.5,
    qualityLevel: 160,
    generateMipmap: true,
    isSetKTX2SRGBTransferFunc: srgb,
    imageDecoder: decodeImage,
  });
}

export type OutputKind = 'model' | 'texture' | 'copy';

/** Files at the root of `assets-src/` that describe the sources and are never shipped. */
export const SOURCE_METADATA_FILES: readonly string[] = ['README.md', 'sources.json'];

export function classify(path: string): { kind: OutputKind; outExt: string } {
  const ext = extname(path).toLowerCase();
  if (ext === '.glb' || ext === '.gltf') return { kind: 'model', outExt: '.glb' };
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg')
    return { kind: 'texture', outExt: '.ktx2' };
  return { kind: 'copy', outExt: ext };
}

async function* walk(dir: string): AsyncGenerator<string> {
  for (const entry of (await readdir(dir)).sort()) {
    const full = join(dir, entry);
    if ((await stat(full)).isDirectory()) yield* walk(full);
    else yield full;
  }
}

export interface OptimizeResult {
  source: string;
  output: string;
  inBytes: number;
  outBytes: number;
}

export async function optimizeAll(
  srcRoot: string,
  outRoot: string,
  options: ModelOptions & { filter?: (path: string) => boolean } = {},
): Promise<OptimizeResult[]> {
  const io = await createIO();
  const results: OptimizeResult[] = [];
  for await (const file of walk(srcRoot)) {
    const rel = relative(srcRoot, file);
    if (rel.split(/[\\/]/).some((part) => part.startsWith('.'))) continue;
    if (SOURCE_METADATA_FILES.includes(rel)) continue;
    if (options.filter && !options.filter(rel)) continue;
    const { kind, outExt } = classify(file);
    // .gltf files reference sibling .bin/images; NodeIO.read resolves them.
    if (kind === 'copy' && ['.bin'].includes(outExt)) continue;
    const output = join(outRoot, rel.slice(0, rel.length - extname(rel).length) + outExt);
    await mkdir(dirname(output), { recursive: true });
    const input = new Uint8Array(await readFile(file));
    // Fit each texture to its asset's budget (props are smaller on screen than characters).
    setMaxTextureSize(Math.min(DEFAULT_MAX_TEXTURE_SIZE, textureBudget(rel).maxEdge));
    let out: Uint8Array;
    if (kind === 'model') {
      const doc =
        extname(file).toLowerCase() === '.gltf' ? await io.read(file) : await io.readBinary(input);
      await doc.transform(...modelTransforms(options));
      out = await io.writeBinary(doc);
    } else if (kind === 'texture') {
      out = await optimizeTexture(input, rel);
    } else {
      await copyFile(file, output);
      out = input;
    }
    if (kind !== 'copy') await writeFile(output, out);
    results.push({
      source: rel,
      output: relative(outRoot, output),
      inBytes: input.byteLength,
      outBytes: out.byteLength,
    });
  }
  setMaxTextureSize(DEFAULT_MAX_TEXTURE_SIZE);
  return results;
}
