/**
 * Deterministic, seedable random number generator.
 *
 * The algorithm is sfc32 (Small Fast Counting, 32-bit state words), seeded by
 * cyrb128, a 128-bit string hash. Both use only 32-bit integer operations
 * (`Math.imul`, `>>>`, `^`, `+ | 0`), which every JavaScript engine implements
 * identically, so a seed yields the same sequence in Node, browsers and Web
 * Workers. Floats are produced by dividing a uint32 by 2^32, which is exact.
 *
 * This module is self-contained (no imports) so it can be loaded on its own,
 * for example by the cross-engine test.
 */

export type Seed = string | number;

/** Serializable RNG state: four uint32 words. */
export type RngState = readonly [number, number, number, number];

export interface WeightedEntry<T> {
  readonly value: T;
  readonly weight: number;
}

export interface Rng {
  /** The seed key this stream was created from (fork labels are appended with `/`). */
  readonly seedKey: string;
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max], both inclusive. */
  int(min: number, max: number): number;
  /** Uniform float in [min, max). */
  float(min: number, max: number): number;
  /** A uniformly chosen element. Throws on an empty array. */
  pick<T>(items: readonly T[]): T;
  /** An element chosen with probability proportional to its weight. Throws if no weight is positive. */
  weighted<T>(entries: readonly WeightedEntry<T>[]): T;
  /** A shuffled copy (Fisher–Yates). The input is not modified. */
  shuffle<T>(items: readonly T[]): T[];
  /**
   * An independent, reproducible sub-stream. The child depends only on this
   * stream's seed key and the label, never on how many numbers were drawn, so
   * adding a draw in one system does not change another system's stream.
   */
  fork(label: string): Rng;
  /** Current internal state, for save games and snapshots. */
  getState(): RngState;
  /** Restore a state previously returned by `getState()`. */
  setState(state: RngState): void;
}

const UINT32 = 0x1_0000_0000;

/** cyrb128: hashes a string into four uint32 words. */
export function hashString(input: string): RngState {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < input.length; i++) {
    const k = input.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

function seedKeyOf(seed: Seed): string {
  if (typeof seed === 'number') {
    if (!Number.isFinite(seed)) throw new RangeError(`RNG seed must be finite, got ${seed}`);
    return `n:${seed}`;
  }
  return `s:${seed}`;
}

function assertFinite(name: string, value: number): void {
  if (!Number.isFinite(value)) throw new RangeError(`${name} must be finite, got ${value}`);
}

class Sfc32 implements Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;
  readonly seedKey: string;

  constructor(seedKey: string) {
    this.seedKey = seedKey;
    [this.a, this.b, this.c, this.d] = hashString(seedKey);
    // Warm up so that similar seeds diverge immediately.
    for (let i = 0; i < 12; i++) this.nextUint32();
  }

  private nextUint32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }

  next(): number {
    return this.nextUint32() / UINT32;
  }

  int(min: number, max: number): number {
    if (!Number.isInteger(min) || !Number.isInteger(max)) {
      throw new RangeError(`int() bounds must be integers, got ${min}, ${max}`);
    }
    if (max < min) throw new RangeError(`int() max (${max}) is less than min (${min})`);
    return min + Math.floor(this.next() * (max - min + 1));
  }

  float(min: number, max: number): number {
    assertFinite('float() min', min);
    assertFinite('float() max', max);
    if (max < min) throw new RangeError(`float() max (${max}) is less than min (${min})`);
    return min + this.next() * (max - min);
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new RangeError('pick() needs a non-empty array');
    return items[Math.floor(this.next() * items.length)] as T;
  }

  weighted<T>(entries: readonly WeightedEntry<T>[]): T {
    let total = 0;
    for (const entry of entries) {
      if (!(entry.weight >= 0) || !Number.isFinite(entry.weight)) {
        throw new RangeError(`weighted() weights must be finite and >= 0, got ${entry.weight}`);
      }
      total += entry.weight;
    }
    if (total <= 0) throw new RangeError('weighted() needs at least one positive weight');
    let roll = this.next() * total;
    let last: T | undefined;
    for (const entry of entries) {
      if (entry.weight === 0) continue;
      last = entry.value;
      if (roll < entry.weight) return entry.value;
      roll -= entry.weight;
    }
    // Floating-point rounding can leave a tiny remainder; fall back to the last positive entry.
    return last as T;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(this.next() * (i + 1));
      const tmp = out[i] as T;
      out[i] = out[j] as T;
      out[j] = tmp;
    }
    return out;
  }

  fork(label: string): Rng {
    return new Sfc32(`${this.seedKey}/${label}`);
  }

  getState(): RngState {
    return [this.a >>> 0, this.b >>> 0, this.c >>> 0, this.d >>> 0];
  }

  setState(state: RngState): void {
    if (state.length !== 4 || state.some((w) => !Number.isInteger(w))) {
      throw new RangeError('setState() expects four integer words');
    }
    [this.a, this.b, this.c, this.d] = state.map((w) => w | 0) as [number, number, number, number];
  }
}

/** Create a seeded RNG. Equal seeds produce equal sequences on every JS engine. */
export function createRng(seed: Seed): Rng {
  return new Sfc32(seedKeyOf(seed));
}
