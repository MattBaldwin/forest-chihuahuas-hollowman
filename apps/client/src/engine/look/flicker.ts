import { createRng } from '@fch/shared';

/**
 * Firelight flicker: two layered noise frequencies (a slow breathing swell and
 * a fast crackle), as the art direction asks. Returns an intensity multiplier
 * around 1. Deterministic per seed so screenshots are reproducible.
 */
export interface FlickerParams {
  /** Slow layer frequency (Hz) and amplitude. */
  slowHz: number;
  slowAmount: number;
  /** Fast layer frequency (Hz) and amplitude. */
  fastHz: number;
  fastAmount: number;
}

export const DEFAULT_FLICKER: FlickerParams = {
  slowHz: 0.7,
  slowAmount: 0.12,
  fastHz: 9,
  fastAmount: 0.08,
};

const TABLE = 256;

function valueNoise(table: Float32Array): (x: number) => number {
  return (x) => {
    const i = Math.floor(x);
    const f = x - i;
    const a = table[((i % TABLE) + TABLE) % TABLE]!;
    const b = table[(((i + 1) % TABLE) + TABLE) % TABLE]!;
    const s = f * f * (3 - 2 * f);
    return a + (b - a) * s; // in [-1, 1]
  };
}

export function createFlicker(
  seed: string,
  params: FlickerParams = DEFAULT_FLICKER,
): (timeSeconds: number) => number {
  const rng = createRng(seed);
  const slow = valueNoise(Float32Array.from({ length: TABLE }, () => rng.float(-1, 1)));
  const fast = valueNoise(Float32Array.from({ length: TABLE }, () => rng.float(-1, 1)));
  return (t) =>
    1 + slow(t * params.slowHz) * params.slowAmount + fast(t * params.fastHz) * params.fastAmount;
}
