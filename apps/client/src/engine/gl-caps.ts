import { FloatType, HalfFloatType, type TextureDataType, UnsignedByteType } from 'three';

/**
 * What the WebGL2 context can render to and filter, for the format choices the render paths make
 * (#191). iOS Safari's WebGL2 (ANGLE on Metal) differs from desktop Chrome here: it has no
 * `OES_texture_float_linear`, so a 32-bit float texture sampled with linear filtering is
 * incomplete and reads as black. Every format the game picks goes through this, with a fallback
 * that is valid on any WebGL2 context.
 */
export interface GlCaps {
  /** `EXT_color_buffer_float`: RGBA16F and RGBA32F are colour-renderable. */
  readonly colorBufferFloat: boolean;
  /** `EXT_color_buffer_half_float`: RGBA16F is colour-renderable. */
  readonly colorBufferHalfFloat: boolean;
  /** `OES_texture_float_linear`: 32-bit float textures may be sampled with linear filtering. */
  readonly floatLinear: boolean;
  /** `MAX_SAMPLES` (0 when unknown). */
  readonly maxSamples: number;
}

/** The slice of a three.js renderer `readGlCaps` needs (tests pass stand-ins). */
export interface CapsSource {
  getContext(): unknown;
  readonly extensions?: { has(name: string): boolean };
}

interface GlLike {
  readonly MAX_SAMPLES?: number;
  getParameter?(pname: number): unknown;
  getSupportedExtensions?(): string[] | null;
}

/**
 * Read the capabilities. three.js enables the extensions it knows when it creates the renderer
 * (`renderer.extensions`), and `has` enables any other one, so a capability reported here is also
 * switched on. A context that answers nothing (a test stand-in) reports no capability, which
 * selects every fallback.
 */
export function readGlCaps(source: CapsSource): GlCaps {
  const gl = (source.getContext() ?? {}) as GlLike;
  const listed = new Set(safe(() => gl.getSupportedExtensions?.() ?? [], [] as string[]));
  const has = (name: string): boolean =>
    safe(() => source.extensions?.has(name) ?? listed.has(name), false);
  const samples = safe(
    () => (gl.MAX_SAMPLES === undefined ? 0 : Number(gl.getParameter?.(gl.MAX_SAMPLES) ?? 0)),
    0,
  );
  return {
    colorBufferFloat: has('EXT_color_buffer_float'),
    colorBufferHalfFloat: has('EXT_color_buffer_half_float'),
    floatLinear: has('OES_texture_float_linear'),
    maxSamples: Number.isFinite(samples) && samples > 0 ? samples : 0,
  };
}

/**
 * The colour type of the post stacks' scene and effect targets. Half float keeps the HDR range
 * bloom needs and avoids banding (docs/design/visual-quality-bar.md, item 6), but WebGL2 can
 * render to RGBA16F only with `EXT_color_buffer_float` or `EXT_color_buffer_half_float`.
 * Without either, an 8-bit target still shows the scene; a half-float one would be incomplete
 * and draw nothing.
 */
export function frameBufferType(caps: GlCaps): TextureDataType {
  return caps.colorBufferFloat || caps.colorBufferHalfFloat ? HalfFloatType : UnsignedByteType;
}

/**
 * MSAA samples for a scene target: the preset's, capped by the context's `MAX_SAMPLES` when it
 * reports one.
 */
export function msaaSamples(requested: number, caps: GlCaps): number {
  if (requested <= 0) return 0;
  return caps.maxSamples > 0 ? Math.min(requested, caps.maxSamples) : requested;
}

/**
 * The colour-grade LUT's texel type. RGBA16F is filterable in core WebGL2, so a half-float LUT
 * samples smoothly everywhere; a 32-bit float one needs `OES_texture_float_linear`, which iOS
 * lacks, and is then black — the cause of #191. Half float on every device keeps one path (the
 * one CI exercises) and costs nothing visible: a grade value has 11 bits of precision in a half,
 * against the 8 the canvas shows.
 */
export const LUT_TEXEL_TYPE: TextureDataType = HalfFloatType;

/** Whether the context can draw into a colour target of this texel type. */
export function colorRenderable(type: TextureDataType, caps: GlCaps): boolean {
  if (type === HalfFloatType) return caps.colorBufferFloat || caps.colorBufferHalfFloat;
  if (type === FloatType) return caps.colorBufferFloat;
  return type === UnsignedByteType;
}

/**
 * Whether a texture of this texel type may be sampled with linear filtering. An unfilterable one
 * is incomplete under `LinearFilter` and every sample reads (0, 0, 0, 1).
 */
export function linearFilterable(type: TextureDataType, caps: GlCaps): boolean {
  if (type === FloatType) return caps.floatLinear;
  return type === HalfFloatType || type === UnsignedByteType;
}

/** A readable name for a texel type (the `?debug=gl` overlay shows the formats chosen). */
export function typeName(type: TextureDataType): string {
  if (type === HalfFloatType) return 'RGBA16F';
  if (type === FloatType) return 'RGBA32F';
  if (type === UnsignedByteType) return 'RGBA8';
  return String(type);
}

function safe<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}
