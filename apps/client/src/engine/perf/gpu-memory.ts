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

/** Bytes per texel for an internal format (4 when unknown: the common case). */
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
  /** Everything above: the number the texture-memory budget is checked against. */
  totalBytes: number;
}

type AnyGl = WebGL2RenderingContext & Record<string, unknown>;

/**
 * Wraps a WebGL2 context's allocation calls. Install once, as soon as the context exists and
 * before anything uploads textures (in `main.ts`, right after the renderer is created).
 */
export class GpuMemoryTracker {
  private readonly gl: WebGL2RenderingContext;
  private readonly textures = new Map<WebGLTexture, Map<string, number>>();
  private readonly renderbuffers = new Map<WebGLRenderbuffer, number>();
  private unit = 0;
  /** Bound textures per unit, keyed by bind target. */
  private readonly bound = new Map<number, Map<number, WebGLTexture | null>>();
  private boundRenderbuffer: WebGLRenderbuffer | null = null;
  private readonly restore: (() => void)[] = [];

  constructor(gl: WebGL2RenderingContext) {
    this.gl = gl;
    this.install();
  }

  private bindingFor(target: number): WebGLTexture | null {
    const bindTarget =
      target >= CUBE_FACE_FIRST && target <= CUBE_FACE_LAST ? TEXTURE_CUBE_MAP : target;
    return this.bound.get(this.unit)?.get(bindTarget) ?? null;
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

  private wrap<K extends keyof WebGL2RenderingContext>(
    name: K,
    after: (...args: unknown[]) => void,
  ): void {
    const gl = this.gl as AnyGl;
    const original = gl[name] as (...args: unknown[]) => unknown;
    if (typeof original !== 'function') return;
    const wrapped = function (this: unknown, ...args: unknown[]) {
      const result = original.apply(gl, args);
      after(...args);
      return result;
    };
    gl[name] = wrapped as never;
    this.restore.push(() => {
      gl[name] = original as never;
    });
  }

  private install(): void {
    const n = (v: unknown) => Number(v);
    this.wrap('activeTexture', (unit) => {
      this.unit = n(unit) - TEXTURE0;
    });
    this.wrap('bindTexture', (target, tex) => {
      let unit = this.bound.get(this.unit);
      if (!unit) {
        unit = new Map();
        this.bound.set(this.unit, unit);
      }
      unit.set(n(target), (tex as WebGLTexture | null) ?? null);
    });
    this.wrap('deleteTexture', (tex) => {
      if (tex) this.textures.delete(tex as WebGLTexture);
    });
    this.wrap('texStorage2D', (target, levels, format, w, h) => {
      const faces = n(target) === TEXTURE_CUBE_MAP ? 6 : 1;
      const bytes = mipChainBytes(n(w), n(h), 1, n(levels), bytesPerTexel(n(format))) * faces;
      this.setLevel(n(target), 'storage', bytes);
    });
    this.wrap('texStorage3D', (target, levels, format, w, h, d) => {
      // 2D arrays keep their depth at every level; 3D textures halve it.
      const is3d = n(target) === 0x806f;
      const bpp = bytesPerTexel(n(format));
      const bytes = is3d
        ? mipChainBytes(n(w), n(h), n(d), n(levels), bpp)
        : mipChainBytes(n(w), n(h), 1, n(levels), bpp) * n(d);
      this.setLevel(n(target), 'storage', bytes);
    });
    this.wrap('texImage2D', (...args) => {
      const [target, level, format] = args.map(n);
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
      this.setLevel(
        target as number,
        `${target}:${level}`,
        w * h * bytesPerTexel(format as number),
      );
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
    this.wrap('bindRenderbuffer', (_target, rb) => {
      this.boundRenderbuffer = (rb as WebGLRenderbuffer | null) ?? null;
    });
    this.wrap('deleteRenderbuffer', (rb) => {
      if (rb) this.renderbuffers.delete(rb as WebGLRenderbuffer);
    });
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
    return {
      textureBytes,
      renderbufferBytes,
      canvasBytes,
      textures: this.textures.size,
      renderbuffers: this.renderbuffers.size,
      totalBytes: textureBytes + renderbufferBytes + canvasBytes,
    };
  }

  /** Put the original GL functions back (tests). */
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
