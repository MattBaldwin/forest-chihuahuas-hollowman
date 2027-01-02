import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BLOWS, FAMILIES, HEADROOM_DB, STRENGTHS, TAKES } from '../src/blows';
import { knocks, levelled, onPhone, RATE, strike, type Samples } from '../src/dsp';
import { outputFiles } from '../src/library';
import { FFMPEG, PUBLIC_DIR } from '../src/paths';

/** The shipped files themselves, as a browser decodes them. */
function shipped(name: string, format: 'ogg' | 'aac' = 'ogg'): Samples {
  const file = join(PUBLIC_DIR, outputFiles({ category: 'foley', name })[format]);
  const args = ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'];
  const r = spawnSync(FFMPEG, args, { maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`no ${file}: ${String(r.stderr ?? r.error)}`);
  const bytes = new Uint8Array(r.stdout);
  return Float64Array.from(new Float32Array(bytes.buffer, 0, bytes.length >> 2));
}
const most = (x: Samples) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
const begins = (x: Samples) => {
  const loud = 0.18 * most(x);
  return x.findIndex((v) => Math.abs(v) > loud) / RATE;
};
/** How alike two are, 1: the same (their best match within 3 ms of each other). */
function alike(a: Samples, b: Samples): number {
  const n = Math.min(a.length, b.length, 0.15 * RATE);
  let best = 0;
  for (let shift = -144; shift <= 144; shift += 4) {
    let [ab, aa, bb] = [0, 0, 0];
    for (let i = 144; i < n - 144; i++) {
      const [x, y] = [a[i]!, b[i + shift]!];
      ab += x * y;
      aa += x * x;
      bb += y * y;
    }
    best = Math.max(best, ab / Math.sqrt(aa * bb));
  }
  return best;
}

const canDecode = spawnSync(FFMPEG, ['-version']).status === 0;

describe.skipIf(!canDecode)('the shipped blows (#487)', () => {
  const takes = (family: string, strength: string) =>
    BLOWS.filter((b) => b.name.startsWith(`${family}-${strength}-`)).map((b) => shipped(b.name));

  it.each(BLOWS.map((b) => b.name))('%s is one blow, at once, and never clips', (name) => {
    for (const format of ['ogg', 'aac'] as const) {
      const x = shipped(name, format);
      // It lands within a picture at 60 a second of being asked for.
      expect(begins(x), format).toBeLessThan(0.016);
      expect(most(x), format).toBeLessThan(1);
    }
    // No second knock: once it has begun to fade it never grows louder again.
    expect(knocks(shipped(name))).toEqual([]);
  });

  it.each(FAMILIES.map((f) => [f.name, f] as const))(
    '%s: four takes that differ, louder by strength',
    (name, family) => {
      const levels = STRENGTHS.map((strength) => {
        const all = takes(name, strength);
        expect(all).toHaveLength(TAKES);
        for (let i = 0; i < all.length; i++)
          for (let j = 0; j < i; j++) expect(alike(all[i]!, all[j]!)).toBeLessThan(0.95);
        const phone = all.map((x) => onPhone(x) + HEADROOM_DB);
        // (The codecs make a hard, bright knock up to a good decibel louder or softer.)
        for (const db of phone) expect(Math.abs(db - family.levels[strength])).toBeLessThan(1.3);
        return phone;
      });
      for (let s = 1; s < levels.length; s++)
        expect(Math.min(...levels[s]!)).toBeGreaterThan(Math.max(...levels[s - 1]!));
    },
  );

  it('the stick is what the owner chose: light, chain, heavy and the kill', () => {
    const { levels } = FAMILIES.find((f) => f.name === 'stick-body')!;
    expect(levels).toEqual({ light: -13.5, chain: -11.5, heavy: -10, kill: -8.5 });
  });
});

describe('dsp', () => {
  /** Two knocks, 120 ms apart. */
  const twice = Float64Array.from({ length: 0.4 * RATE }, (_, i) => {
    const t = i / RATE;
    const knock = (at: number) =>
      t < at ? 0 : Math.sin(2 * Math.PI * 300 * (t - at)) * Math.exp(-(t - at) / 0.02);
    return knock(0.01) + 0.8 * knock(0.13);
  });

  it('hears a second knock, and cuts a strike off before it', () => {
    expect(knocks(twice)).toHaveLength(1);
    const one = strike(twice, { start: 0, fades: 0.1 });
    expect(knocks(one)).toEqual([]);
    expect(one.length / RATE).toBeLessThan(0.13);
  });

  it('sets a level without ever reaching full scale', () => {
    const one = strike(twice, { start: 0, fades: 0.1 });
    expect(onPhone(levelled(one, -14))).toBeCloseTo(-14, 0);
    expect(most(levelled(one, -3))).toBeLessThanOrEqual(0.85);
  });
});
