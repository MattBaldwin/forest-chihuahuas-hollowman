import { describe, expect, it } from 'vitest';
import { createRng, hashString } from '../src/rng';

/** Golden vectors. If these change, every saved seed in the game changes: treat as a breaking change. */
const GOLDEN_NEXT_HOLLOWMAN = [
  0.7542739363852888, 0.32041197502985597, 0.3420092382002622, 0.2999751064926386,
  0.9402357693761587,
];
const GOLDEN_INT_42 = [862, 461, 816, 564, 783];
const GOLDEN_FORK_STATE = [437136199, 33287859, 2523767390, 800175490];

const take = (n: number, f: () => number) => Array.from({ length: n }, f);

describe('createRng', () => {
  it('matches the golden sequence for a string seed', () => {
    const rng = createRng('hollowman');
    expect(take(5, () => rng.next())).toEqual(GOLDEN_NEXT_HOLLOWMAN);
  });

  it('matches the golden sequence for a numeric seed', () => {
    const rng = createRng(42);
    expect(take(5, () => rng.int(0, 1000))).toEqual(GOLDEN_INT_42);
  });

  it('is reproducible for equal seeds and differs for different seeds', () => {
    const a = createRng('camp');
    const b = createRng('camp');
    const c = createRng('camp2');
    const sa = take(100, () => a.next());
    expect(take(100, () => b.next())).toEqual(sa);
    expect(take(100, () => c.next())).not.toEqual(sa);
  });

  it('treats a number seed and its string form as different seeds', () => {
    expect(createRng(7).next()).not.toBe(createRng('7').next());
  });

  it('rejects non-finite numeric seeds', () => {
    expect(() => createRng(Number.NaN)).toThrow(RangeError);
    expect(() => createRng(Infinity)).toThrow(RangeError);
  });

  it('next() stays in [0, 1)', () => {
    const rng = createRng('range');
    for (let i = 0; i < 10_000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('exposes its seed key', () => {
    expect(createRng('x').seedKey).toBe('s:x');
    expect(createRng(3).seedKey).toBe('n:3');
    expect(createRng('x').fork('a').fork('b').seedKey).toBe('s:x/a/b');
  });
});

describe('int', () => {
  it('covers both inclusive bounds and nothing outside', () => {
    const rng = createRng('int');
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(rng.int(-2, 2));
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });

  it('returns min when min === max', () => {
    expect(createRng('one').int(5, 5)).toBe(5);
  });

  it('rejects bad bounds', () => {
    const rng = createRng('bad');
    expect(() => rng.int(0.5, 2)).toThrow(RangeError);
    expect(() => rng.int(3, 1)).toThrow(RangeError);
  });
});

describe('float', () => {
  it('stays in [min, max)', () => {
    const rng = createRng('float');
    for (let i = 0; i < 1000; i++) {
      const v = rng.float(-3, 7);
      expect(v).toBeGreaterThanOrEqual(-3);
      expect(v).toBeLessThan(7);
    }
  });

  it('rejects bad bounds', () => {
    const rng = createRng('bad');
    expect(() => rng.float(Number.NaN, 1)).toThrow(RangeError);
    expect(() => rng.float(0, Infinity)).toThrow(RangeError);
    expect(() => rng.float(2, 1)).toThrow(RangeError);
  });
});

describe('pick', () => {
  it('returns every element over many draws', () => {
    const rng = createRng('pick');
    const items = ['a', 'b', 'c'] as const;
    const seen = new Set(take(300, () => items.indexOf(rng.pick(items))));
    expect(seen).toEqual(new Set([0, 1, 2]));
  });

  it('throws on an empty array', () => {
    expect(() => createRng('e').pick([])).toThrow(RangeError);
  });
});

describe('weighted', () => {
  it('follows the weights and never returns zero-weight entries', () => {
    const rng = createRng('weighted');
    const counts = { a: 0, b: 0, never: 0 };
    for (let i = 0; i < 10_000; i++) {
      const v = rng.weighted([
        { value: 'a' as const, weight: 3 },
        { value: 'never' as const, weight: 0 },
        { value: 'b' as const, weight: 1 },
      ]);
      counts[v]++;
    }
    expect(counts.never).toBe(0);
    expect(counts.a / counts.b).toBeGreaterThan(2.6);
    expect(counts.a / counts.b).toBeLessThan(3.4);
  });

  it('falls back to the last positive entry when rounding leaves a remainder', () => {
    const rng = createRng('fallback');
    // Force a roll equal to the total weight, which no entry claims.
    rng.next = () => 1;
    const v = rng.weighted([
      { value: 'a', weight: 0.1 },
      { value: 'b', weight: 0.2 },
      { value: 'z', weight: 0 },
    ]);
    expect(v).toBe('b');
  });

  it('rejects invalid weights', () => {
    const rng = createRng('w');
    expect(() => rng.weighted([])).toThrow(RangeError);
    expect(() => rng.weighted([{ value: 1, weight: 0 }])).toThrow(RangeError);
    expect(() => rng.weighted([{ value: 1, weight: -1 }])).toThrow(RangeError);
    expect(() => rng.weighted([{ value: 1, weight: Number.NaN }])).toThrow(RangeError);
    expect(() => rng.weighted([{ value: 1, weight: Infinity }])).toThrow(RangeError);
  });
});

describe('shuffle', () => {
  it('returns a permutation without mutating the input', () => {
    const rng = createRng('shuffle');
    const input = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8]);
    const out = rng.shuffle(input);
    expect(out).not.toBe(input);
    expect([...out].sort((a, b) => a - b)).toEqual([...input]);
    expect(out).not.toEqual([...input]);
  });

  it('handles empty and single-element arrays', () => {
    const rng = createRng('s');
    expect(rng.shuffle([])).toEqual([]);
    expect(rng.shuffle(['x'])).toEqual(['x']);
  });
});

describe('fork', () => {
  it('matches the golden state', () => {
    expect(createRng('hollowman').fork('worldgen').getState()).toEqual(GOLDEN_FORK_STATE);
  });

  it('does not depend on how many numbers the parent drew', () => {
    const a = createRng('root');
    const b = createRng('root');
    take(37, () => b.next());
    expect(take(20, () => a.fork('enemies').next())).toEqual(
      take(20, () => b.fork('enemies').next()),
    );
  });

  it('produces independent streams per label and does not advance the parent', () => {
    const root = createRng('root');
    const before = root.getState();
    const x = take(50, () => root.fork('x').next());
    const y = take(50, () => root.fork('y').next());
    expect(x).not.toEqual(y);
    expect(root.getState()).toEqual(before);
    expect(take(50, () => root.next())).not.toEqual(x);
  });
});

describe('state', () => {
  it('round-trips through getState/setState', () => {
    const rng = createRng('state');
    take(10, () => rng.next());
    const saved = rng.getState();
    const expected = take(10, () => rng.next());
    const other = createRng('different');
    other.setState(saved);
    expect(take(10, () => other.next())).toEqual(expected);
  });

  it('rejects malformed state', () => {
    const rng = createRng('state');
    expect(() => rng.setState([1, 2, 3] as unknown as [number, number, number, number])).toThrow(
      RangeError,
    );
    expect(() => rng.setState([1, 2, 3, 0.5])).toThrow(RangeError);
  });
});

describe('hashString', () => {
  it('returns four uint32 words and spreads small changes', () => {
    const a = hashString('a');
    const b = hashString('b');
    expect(a).toHaveLength(4);
    for (const w of [...a, ...b]) {
      expect(Number.isInteger(w)).toBe(true);
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThan(2 ** 32);
    }
    expect(a).not.toEqual(b);
  });
});
