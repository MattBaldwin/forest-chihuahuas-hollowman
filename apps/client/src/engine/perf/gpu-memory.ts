/**
 * Counts the bytes the page has allocated in GPU textures and render buffers (#156).
 *
 * `renderer.info.memory` only counts textures, not bytes, and misses render targets' depth and
 * MSAA buffers. Instead we wrap the WebGL2 calls that allocate storage (`texStorage*`,
 * `texImage*`, `compressedTexImage*`, `renderbufferStorage*`) and the ones that free it, and keep
 * a size per texture and render buffer. Every allocation goes through these calls, so shadow
 * maps, the post stack's targets, MSAA buffers and KTX2 textures are all counted. The sizes are
 * what the formats need (with full mip chains), not what a driver adds for alignment, so they
 * are deterministic on any GPU, SwiftShader included, which is what CI gates on.
 */

// Bytes per texel of sized (and the common unsized) internal formats.
const BYTES_PER_TEXEL: Readonly<Record<number, number>> = {
  0x1903: 1, // RED
  0x1906: 1, // ALPHA
  0x1909: 1, // LUMINANCE
  0x190a: 2, // LUMINANCE_ALPHA
  0x1907: 4, // RGB (drivers pad to 4)
  0x1908: 4, // RGBA
  0x8229: 1, // R8
  0x822b: 2, // RG8
  0x8051: 4, // RGB8 (padded)
  0x8058: 4, // RGBA8
  0x8c41: 4, // SRGB8 (padded)
  0x8c43: 4, // SRGB8_ALPHA8
  0x822d: 2, // R16F
  0x822f: 4, // RG16F
  0x881b: 8, // RGB16F (padded)
  0x881a: 8, // RGBA16F
  0x822e: 4, // R32F
  0x8230: 8, // RG32F
  0x8815: 16, // RGB32F (padded)
  0x8814: 16, // RGBA32F
  0x8c3a: 4, // R11F_G11F_B10F
  0x8c3d: 4, // RGB9_E5
  0x8059: 4, // RGB10_A2
  0x8d62: 2, // RGB565
  0x8056: 2, // RGBA4
  0x8057: 2, // RGB5_A1
  0x8232: 1, // R8UI
  0x8234: 2, // R16UI
  0x8236: 4, // R32UI
  0x8d7c: 4, // RGBA8UI
  0x81a5: 2, // DEPTH_COMPONENT16
  0x81a6: 4, // DEPTH_COMPONENT24 (padded)
  0x8cac: 4, // DEPTH_COMPONENT32F
  0x88f0: 4, // DEPTH24_STENCIL8
  0x8cad: 8, // DEPTH32F_STENCIL8 (padded)
  0x1902: 4, // DEPTH_COMPONENT (unsized)
  0x84f9: 4, // DEPTH_STENCIL (unsized)
  0x8d48: 1, // STENCIL_INDEX8
};

/** A block-compressed format: each block of `w` x `h` texels takes `bytes`. */
interface TexelBlock {
  w: number;
  h: number;
  bytes: number;
}

const block = (bytes: number, w = 4, h = 4): TexelBlock => ({ w, h, bytes });

// ASTC blocks are always 16 bytes; the footprints are in enum order from 0x93b0 (linear) and
// 0x93d0 (sRGB).
const ASTC_FOOTPRINTS = [
  [4, 4],
  [5, 4],
  [5, 5],
  [6, 5],
  [6, 6],
  [8, 5],
  [8, 6],
  [8, 8],
  [10, 5],
  [10, 6],
  [10, 8],
  [10, 10],
  [12, 10],
  [12, 12],
] as const;

// The compressed formats KTX2 textures are transcoded to, one family per kind of GPU. Three.js
// allocates them with `texStorage*`, which names a format but no byte count.
const COMPRESSED_BLOCKS: ReadonlyMap<number, TexelBlock> = new Map<number, TexelBlock>([
  // S3TC (BC1-BC3), linear and sRGB
  [0x83f0, block(8)],
  [0x83f1, block(8)],
  [0x83f2, block(16)],
  [0x83f3, block(16)],
  [0x8c4c, block(8)],
  [0x8c4d, block(8)],
  [0x8c4e, block(16)],
  [0x8c4f, block(16)],
  // RGTC (BC4, BC5)
  [0x8dbb, block(8)],
  [0x8dbc, block(8)],
  [0x8dbd, block(16)],
  [0x8dbe, block(16)],
  // BPTC (BC7, BC6H)
  [0x8e8c, block(16)],
  [0x8e8d, block(16)],
  [0x8e8e, block(16)],
  [0x8e8f, block(16)],
  // EAC (R11, RG11) and ETC2 (RGB8, RGB8 with 1-bit alpha, RGBA8), linear and sRGB
  [0x9270, block(8)],
  [0x9271, block(8)],
  [0x9272, block(16)],
  [0x9273, block(16)],
  [0x9274, block(8)],
  [0x9275, block(8)],
  [0x9276, block(8)],
  [0x9277, block(8)],
  [0x9278, block(16)],
  [0x9279, block(16)],
  // ETC1
  [0x8d64, block(8)],
  // PVRTC (4 and 2 bits per texel, RGB and RGBA)
  [0x8c00, block(8)],
  [0x8c01, block(8, 8, 4)],
  [0x8c02, block(8)],
  [0x8c03, block(8, 8, 4)],
  ...ASTC_FOOTPRINTS.flatMap(([w, h], i): [number, TexelBlock][] => [
    [0x93b0 + i, block(16, w, h)],
    [0x93d0 + i, block(16, w, h)],
  ]),
]);

/** Bytes per texel for an uncompressed internal format (4 when unknown: the common case). */
export function bytesPerTexel(internalFormat: number): number {
  return BYTES_PER_TEXEL[internalFormat] ?? 4;
}

/** Bytes for a full mip chain of `levels` levels (each level halves, never below 1 texel). */
export function mipChainBytes(
  width: number,
  height: number,
  depth: number,
  levels: number,
  bpp: number,
): number {
  let total = 0;
  for (let i = 0; i < levels; i++) {
    total += Math.max(1, width >> i) * Math.max(1, height >> i) * Math.max(1, depth >> i) * bpp;
  }
  return total;
}

/**
 * Bytes `texStorage*` allocates for `levels` levels of any internal format. A compressed level is
 * whole blocks, so its smallest levels still take one block each.
 */
export function storageBytes(
  internalFormat: number,
  width: number,
  height: number,
  depth: number,
  levels: number,
): number {
  const b = COMPRESSED_BLOCKS.get(internalFormat);
  if (!b) return mipChainBytes(width, height, depth, levels, bytesPerTexel(internalFormat));
  let total = 0;
  for (let i = 0; i < levels; i++) {
    const across = Math.ceil(Math.max(1, width >> i) / b.w);
    const down = Math.ceil(Math.max(1, height >> i) / b.h);
    total += across * down * Math.max(1, depth >> i) * b.bytes;
  }
  return total;
}

const TEXTURE_CUBE_MAP = 0x8513;
const CUBE_FACE_FIRST = 0x8515; // TEXTURE_CUBE_MAP_POSITIVE_X
const CUBE_FACE_LAST = 0x851a;
const TEXTURE0 = 0x84c0;

export interface GpuMemorySnapshot {
  /** Bytes in textures (every level, every cube face). */
  textureBytes: number;
  /** Bytes in render buffers (MSAA colour, depth and stencil). */
  renderbufferBytes: number;
  /** The canvas' own colour and depth buffers (estimate: 4 + 4 bytes per pixel). */
  canvasBytes: number;
  textures: number;
  renderbuffers: number;
  /**
   * Everything above: the number the texture-memory budget is checked against. Vertex and index
   * buffers are not in it (they are `bufferBytes`, reported on their own since #31).
   */
  totalBytes: number;
  /** Bytes in vertex, index and uniform buffers (`bufferData`), not part of `totalBytes`. */
  bufferBytes: number;
  buffers: number;
}

type AnyGl = WebGL2RenderingContext & Record<string, unknown>;

/** One key per (texture unit, bind target): targets are GL enums below 0x10000. */
const bindKey = (unit: number, target: number) => unit * 0x10000 + target;

/**
 * Wraps a WebGL2 context's allocation calls. Install as soon as the context exists and before
 * anything uploads textures: it can only count what is allocated after it is installed. `main.ts`
 * installs it only when the page is opened to measure (`?stats=1` or `?bench=`), so a normal
 * session has no wrappers at all.
 *
 * The wrappers of the calls made every frame (`activeTexture`, `bindTexture`,
 * `bindRenderbuffer`) have fixed arity and allocate nothing; the allocation calls are rare
 * (uploads) and take the generic path. A lost context frees everything, so the counts reset;
 * Three.js re-uploads through the same wrapped calls once it is restored.
 */
export class GpuMemoryTracker {
  private readonly gl: WebGL2RenderingContext;
  private readonly textures = new Map<WebGLTexture, Map<string, number>>();
  private readonly renderbuffers = new Map<WebGLRenderbuffer, number>();
  private unit = 0;
  /** Bound texture per `bindKey(unit, target)`. */
  private readonly bound = new Map<number, WebGLTexture>();
  private boundRenderbuffer: WebGLRenderbuffer | null = null;
  private readonly buffers = new Map<WebGLBuffer, number>();
  /** Bound buffer per bind target (array, element array, uniform, ...). */
  private readonly boundBuffers = new Map<number, WebGLBuffer>();
  private readonly restore: (() => void)[] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.install();
    const canvas = (gl as { canvas?: unknown }).canvas as EventTarget | undefined;
    if (canvas && typeof canvas.addEventListener === 'function') {
      canvas.addEventListener('webglcontextlost', this.onContextLost);
      this.restore.push(() => canvas.removeEventListener('webglcontextlost', this.onContextLost));
    }
  }

  /** Everything the context held is gone (also its bindings). */
  private readonly onContextLost = (): void => {
    this.textures.clear();
    this.renderbuffers.clear();
    this.buffers.clear();
    this.boundBuffers.clear();
    this.bound.clear();
    this.boundRenderbuffer = null;
    this.unit = 0;
  };

  private bindingFor(target: number): WebGLTexture | null {
    const bindTarget =
      target >= CUBE_FACE_FIRST && target <= CUBE_FACE_LAST ? TEXTURE_CUBE_MAP : target;
    return this.bound.get(bindKey(this.unit, bindTarget)) ?? null;
  }

  private setLevel(target: number, key: string, bytes: number): void {
    const tex = this.bindingFor(target);
    if (!tex) return;
    let levels = this.textures.get(tex);
    if (!levels) {
      levels = new Map();
      this.textures.set(tex, levels);
    }
    levels.set(key, bytes);
  }

  /** Replace `gl[name]`, remembering the original for `dispose`. */
  private replace<K extends keyof WebGL2RenderingContext>(
    name: K,
    make: (original: WebGL2RenderingContext[K]) => WebGL2RenderingContext[K],
  ): void {
    const gl = this.gl as AnyGl;
    const original = gl[name] as WebGL2RenderingContext[K];
    if (typeof original !== 'function') return;
    gl[name] = make(original) as never;
    this.restore.push(() => {
      gl[name] = original as never;
    });
  }

  /** Generic wrapper for the rare, overloaded allocation calls (uploads). */
  private wrap<K extends keyof WebGL2RenderingContext>(
    name: K,
    after: (...args: unknown[]) => void,
  ): void {
    const gl = this.gl;
    this.replace(name, (original) => {
      const fn = original as unknown as (...args: unknown[]) => unknown;
      return function (...args: unknown[]) {
        const result = fn.apply(gl, args);
        after(...args);
        return result;
      } as never;
    });
  }

  private install(): void {
    const gl = this.gl;
    const n = (v: unknown) => Number(v);
    // Hot path (many calls per frame): fixed arity, no allocation.
    this.replace('activeTexture', (original) => (unit: GLenum) => {
      original.call(gl, unit);
      this.unit = unit - TEXTURE0;
    });
    this.replace('bindTexture', (original) => (target: GLenum, tex: WebGLTexture | null) => {
      original.call(gl, target, tex);
      if (tex) this.bound.set(bindKey(this.unit, target), tex);
      else this.bound.delete(bindKey(this.unit, target));
    });
    this.replace(
      'bindRenderbuffer',
      (original) => (target: GLenum, rb: WebGLRenderbuffer | null) => {
        original.call(gl, target, rb);
        this.boundRenderbuffer = rb;
      },
    );
    this.replace('deleteTexture', (original) => (tex: WebGLTexture | null) => {
      original.call(gl, tex);
      if (!tex) return;
      this.textures.delete(tex);
      // Deleting a bound texture unbinds it (and the object must not be kept alive here).
      for (const [key, bound] of this.bound) if (bound === tex) this.bound.delete(key);
    });
    this.replace('deleteRenderbuffer', (original) => (rb: WebGLRenderbuffer | null) => {
      original.call(gl, rb);
      if (!rb) return;
      this.renderbuffers.delete(rb);
      if (this.boundRenderbuffer === rb) this.boundRenderbuffer = null;
    });
    this.replace('bindBuffer', (original) => (target: GLenum, buffer: WebGLBuffer | null) => {
      original.call(gl, target, buffer);
      if (buffer) this.boundBuffers.set(target, buffer);
      else this.boundBuffers.delete(target);
    });
    this.replace('deleteBuffer', (original) => (buffer: WebGLBuffer | null) => {
      original.call(gl, buffer);
      if (!buffer) return;
      this.buffers.delete(buffer);
      for (const [key, bound] of this.boundBuffers)
        if (bound === buffer) this.boundBuffers.delete(key);
    });
    // bufferData(target, size | data, usage, srcOffset?, length?)
    this.wrap('bufferData', (target, data, _usage, srcOffset, length) => {
      const buffer = this.boundBuffers.get(n(target));
      if (!buffer) return;
      let bytes: number;
      if (typeof data === 'number') bytes = data;
      else if (ArrayBuffer.isView(data)) {
        const view = data as ArrayBufferView & { BYTES_PER_ELEMENT?: number };
        const per = view.BYTES_PER_ELEMENT ?? 1;
        const offset = typeof srcOffset === 'number' ? srcOffset : 0;
        bytes =
          typeof length === 'number' && length > 0 ? length * per : view.byteLength - offset * per;
      } else bytes = (data as ArrayBuffer | null)?.byteLength ?? 0;
      this.buffers.set(buffer, bytes);
    });
    this.wrap('texStorage2D', (target, levels, format, w, h) => {
      const faces = n(target) === TEXTURE_CUBE_MAP ? 6 : 1;
      const bytes = storageBytes(n(format), n(w), n(h), 1, n(levels)) * faces;
      this.setLevel(n(target), 'storage', bytes);
    });
    this.wrap('texStorage3D', (target, levels, format, w, h, d) => {
      // 2D arrays keep their depth at every level; 3D textures halve it.
      const is3d = n(target) === 0x806f;
      const bytes = is3d
        ? storageBytes(n(format), n(w), n(h), n(d), n(levels))
        : storageBytes(n(format), n(w), n(h), 1, n(levels)) * n(d);
      this.setLevel(n(target), 'storage', bytes);
    });
    this.wrap('texImage2D', (...args) => {
      const target = n(args[0]);
      const level = n(args[1]);
      const format = n(args[2]);
      let w: number;
      let h: number;
      if (args.length >= 8) {
        w = n(args[3]);
        h = n(args[4]);
      } else {
        // texImage2D(target, level, internalformat, format, type, source)
        const src = args[5] as { width?: number; height?: number } | null;
        w = src?.width ?? 0;
        h = src?.height ?? 0;
      }
      this.setLevel(target, `${target}:${level}`, w * h * bytesPerTexel(format));
    });
    this.wrap('texImage3D', (target, level, format, w, h, d) => {
      this.setLevel(
        n(target),
        `${n(target)}:${n(level)}`,
        n(w) * n(h) * n(d) * bytesPerTexel(n(format)),
      );
    });
    const compressed = (target: unknown, level: unknown, data: unknown, imageSize?: unknown) => {
      const bytes =
        typeof imageSize === 'number'
          ? imageSize
          : ((data as ArrayBufferView | null)?.byteLength ?? 0);
      this.setLevel(n(target), `${n(target)}:${n(level)}`, bytes);
    };
    // compressedTexImage2D(target, level, format, w, h, border, data | imageSize, offset?)
    this.wrap('compressedTexImage2D', (target, level, _f, _w, _h, _b, data) =>
      compressed(target, level, data, typeof data === 'number' ? data : undefined),
    );
    this.wrap('compressedTexImage3D', (target, level, _f, _w, _h, _d, _b, data) =>
      compressed(target, level, data, typeof data === 'number' ? data : undefined),
    );
    this.wrap('renderbufferStorage', (_target, format, w, h) => {
      if (this.boundRenderbuffer)
        this.renderbuffers.set(this.boundRenderbuffer, n(w) * n(h) * bytesPerTexel(n(format)));
    });
    this.wrap('renderbufferStorageMultisample', (_target, samples, format, w, h) => {
      if (this.boundRenderbuffer)
        this.renderbuffers.set(
          this.boundRenderbuffer,
          n(w) * n(h) * bytesPerTexel(n(format)) * Math.max(1, n(samples)),
        );
    });
  }

  snapshot(): GpuMemorySnapshot {
    let textureBytes = 0;
    for (const levels of this.textures.values()) for (const b of levels.values()) textureBytes += b;
    let renderbufferBytes = 0;
    for (const b of this.renderbuffers.values()) renderbufferBytes += b;
    const canvasBytes = this.gl.drawingBufferWidth * this.gl.drawingBufferHeight * 8;
    let bufferBytes = 0;
    for (const b of this.buffers.values()) bufferBytes += b;
    return {
      bufferBytes,
      buffers: this.buffers.size,
      textureBytes,
      renderbufferBytes,
      canvasBytes,
      textures: this.textures.size,
      renderbuffers: this.renderbuffers.size,
      totalBytes: textureBytes + renderbufferBytes + canvasBytes,
    };
  }

  /** Put the original GL functions back and stop listening. */
  dispose(): void {
    for (const r of this.restore.reverse()) r();
    this.restore.length = 0;
  }
}

/** The context of a canvas `WebGLRenderer`, if WebGL2. */
export function trackGpuMemory(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
): GpuMemoryTracker | null {
  if (typeof WebGL2RenderingContext === 'undefined' || !(gl instanceof WebGL2RenderingContext))
    return null;
  return new GpuMemoryTracker(gl);
}
