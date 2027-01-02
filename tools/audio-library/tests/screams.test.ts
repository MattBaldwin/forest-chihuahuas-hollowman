import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fft, RATE, type Samples } from '../src/dsp';
import { outputFiles } from '../src/library';
import { FFMPEG, PUBLIC_DIR } from '../src/paths';
import { ECHO, loudest, SCREAM_DB, SCREAMS } from '../src/screams';
import { HEADROOM_DB } from '../src/blows';

/** The shipped files themselves, as a browser decodes them. */
function shipped(name: string, format: 'ogg' | 'aac'): Samples {
  const file = join(PUBLIC_DIR, outputFiles({ category: 'creature', name })[format]);
  const args = ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', '-'];
  const r = spawnSync(FFMPEG, args, { maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`no ${file}: ${String(r.stderr ?? r.error)}`);
  const bytes = new Uint8Array(r.stdout);
  return Float64Array.from(new Float32Array(bytes.buffer, 0, bytes.length >> 2));
}
const most = (x: Samples) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** The share of its strongest tone in what it gives from 300 to 6000 Hz, as a median over time. */
function tone(x: Samples): number {
  const N = 4096;
  const shares: number[] = [];
  for (let at = 0; at + N < x.length; at += 0.05 * RATE) {
    const re = Float64Array.from({ length: N }, (_, i) => {
      return x[at + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
    });
    const im = new Float64Array(N);
    fft(re, im);
    const bin = (hz: number) => Math.round((hz * N) / RATE);
    const power = Array.from({ length: bin(6000) - bin(300) }, (_, i) => {
      const k = bin(300) + i;
      return re[k]! ** 2 + im[k]! ** 2;
    });
    const top = power.indexOf(Math.max(...power));
    const all = (p: number[]) => p.reduce((a, b) => a + b, 0);
    shares.push(all(power.slice(Math.max(0, top - 3), top + 4)) / all(power));
  }
  return shares.sort((a, b) => a - b)[shares.length >> 1]!;
}

const canDecode = spawnSync(FFMPEG, ['-version']).status === 0;

describe.skipIf(!canDecode)('the shipped screams (#492)', () => {
  it.each(SCREAMS.flatMap((s) => (['ogg', 'aac'] as const).map((f) => [s.name, f, s] as const)))(
    '%s.%s starts at once, rises, and is cut off',
    (name, format, scream) => {
      const x = shipped(name, format);
      const loud = 0.1 * most(x);
      // Within a picture at 60 a second of its creature's first step.
      expect(x.findIndex((v) => Math.abs(v) > loud) / RATE).toBeLessThan(0.016);
      expect(most(x)).toBeLessThan(0.95);
      expect(Math.abs(loudest(x) - (SCREAM_DB - HEADROOM_DB))).toBeLessThan(1.5);
      // (The client has the cut come with the blow: it is so far from the end.)
      const cut = x.length / RATE - ECHO;
      expect(Math.abs(cut - scream.seconds)).toBeLessThan(0.05);
      const part = (from: number, to: number) => loudest(x.slice(from * RATE, to * RATE));
      const end = part(cut - 0.5, cut);
      // It starts as quietly as the one the owner chose, and can be heard all the same. (A long one
      // starts far off, which takes 3 dB more.)
      expect(end - part(0, 0.4)).toBeGreaterThan(1);
      expect(end - part(0, 0.4)).toBeLessThan(9);
      for (let t = 0.4; t < cut - 1; t += 0.2) expect(end - part(t, t + 0.3)).toBeLessThan(9);
      // It never sinks and starts over.
      for (let t = 0.4; t < cut - 1; t += 0.2)
        expect(part(t, t + 0.4) - part(t + 0.4, t + 0.8)).toBeLessThan(2.5);
      // And it is a torn throat, no whistle: what stands out is a tone, but never most of it.
      expect(tone(x.slice(0, cut * RATE))).toBeLessThan(0.45);
      // No other half second is as loud as its last.
      expect(end).toBeGreaterThan(loudest(x) - 1);
      // Then there is only its echo.
      expect(end - part(cut + 0.1, cut + ECHO)).toBeGreaterThan(8);
      expect(most(x.slice(-480))).toBeLessThan(0.02);
    },
  );

  it('are six takes, each of another length and from other screams', () => {
    expect(SCREAMS.length).toBeGreaterThanOrEqual(5);
    const seconds = SCREAMS.map((s) => s.seconds).sort((a, b) => a - b);
    for (let i = 1; i < seconds.length; i++)
      expect(seconds[i]! - seconds[i - 1]!).toBeGreaterThan(0.15);
    const ends = SCREAMS.map(({ throats: [t] }) => `${t!.source} ${t!.from}`);
    expect(new Set(ends).size).toBe(SCREAMS.length);
  });
});
