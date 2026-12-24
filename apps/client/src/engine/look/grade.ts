import { DataUtils } from 'three';

/**
 * Colour grade used to build the LUT (art direction: lift shadows toward
 * blue-green, keep midtones neutral, warm the highlights). Pure so it can be
 * tested and baked into any LUT size.
 */
export interface GradeParams {
  /** Tint added to shadows (linear-ish RGB offsets at black). */
  shadowTint: { r: number; g: number; b: number };
  /** Multiplier applied to highlights (white end). */
  highlightTint: { r: number; g: number; b: number };
  /** 0 = greyscale, 1 = unchanged. */
  saturation: number;
  /** Contrast around mid-grey (1 = unchanged). */
  contrast: number;
}

export const NEUTRAL_GRADE: GradeParams = {
  shadowTint: { r: 0, g: 0, b: 0 },
  highlightTint: { r: 1, g: 1, b: 1 },
  saturation: 1,
  contrast: 1,
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Contrast around mid-grey as an S-curve that keeps black and white where they are (#211): a
 * power curve on each half, mirrored about 0.5. A straight line through mid-grey with slope
 * `contrast` > 1 clips the darkest tones to 0, which crushes a night scene's shadows on a phone
 * to flat black. Here the slope at mid-grey is still `contrast`, but no tone is ever clipped.
 */
export function contrastCurve(v: number, contrast: number): number {
  if (contrast === 1) return v;
  return v < 0.5 ? 0.5 * Math.pow(v / 0.5, contrast) : 1 - 0.5 * Math.pow((1 - v) / 0.5, contrast);
}

export function gradeColor(
  r: number,
  g: number,
  b: number,
  p: GradeParams,
): [number, number, number] {
  const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Shadow weight falls off by mid-grey; highlight weight rises above it.
  const shadow = Math.pow(1 - clamp01(luma / 0.5), 2);
  const highlight = Math.pow(clamp01((luma - 0.5) / 0.5), 2);
  const out = [r, g, b].map((c, i) => {
    const key = (['r', 'g', 'b'] as const)[i]!;
    let v = luma + (c - luma) * p.saturation;
    v = contrastCurve(clamp01(v), p.contrast);
    v += p.shadowTint[key] * shadow;
    v *= 1 + (p.highlightTint[key] - 1) * highlight;
    return clamp01(v);
  });
  return [out[0]!, out[1]!, out[2]!];
}

/** Bake the grade into RGBA float data for a size³ 3D LUT (r fastest, then g, then b). */
export function bakeLut(size: number, p: GradeParams): Float32Array {
  const data = new Float32Array(size * size * size * 4);
  let o = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const [R, G, B] = gradeColor(r / (size - 1), g / (size - 1), b / (size - 1), p);
        data[o++] = R;
        data[o++] = G;
        data[o++] = B;
        data[o++] = 1;
      }
    }
  }
  return data;
}

/**
 * The same LUT as half floats (`HalfFloatType` texels), the format the post stack uploads:
 * RGBA16F is filterable on every WebGL2 context, where a 32-bit float LUT is black without
 * `OES_texture_float_linear` (iOS Safari, #191).
 */
export function bakeLutHalf(size: number, p: GradeParams): Uint16Array {
  const data = bakeLut(size, p);
  const half = new Uint16Array(data.length);
  for (let i = 0; i < data.length; i++) half[i] = DataUtils.toHalfFloat(data[i]!);
  return half;
}
