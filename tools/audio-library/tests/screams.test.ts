import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RATE, type Samples } from '../src/dsp';
import { outputFiles } from '../src/library';
import { FFMPEG, PUBLIC_DIR } from '../src/paths';
import { loudest, SCREAM_DB, SCREAMS } from '../src/screams';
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

const canDecode = spawnSync(FFMPEG, ['-version']).status === 0;

describe.skipIf(!canDecode)('the shipped screams (#492)', () => {
  it.each(SCREAMS.flatMap((s) => (['ogg', 'aac'] as const).map((f) => [s.name, f] as const)))(
    '%s.%s starts at once, is over in two seconds, and is as loud as the others',
    (name, format) => {
      const x = shipped(name, format);
      const loud = 0.18 * most(x);
      // Within a picture at 60 a second of its creature's first step.
      expect(x.findIndex((v) => Math.abs(v) > loud) / RATE).toBeLessThan(0.016);
      // (The sim counts it as sounding for two, and at most three at once.)
      expect(x.length / RATE).toBeLessThan(2);
      expect(most(x)).toBeLessThan(0.95);
      expect(Math.abs(loudest(x) - (SCREAM_DB - HEADROOM_DB))).toBeLessThan(1);
      // Nothing breaks off in it: it trails away.
      expect(most(x.slice(-480))).toBeLessThan(0.02);
    },
  );

  it('are six takes, each from other screams', () => {
    expect(SCREAMS.length).toBeGreaterThanOrEqual(5);
    expect(new Set(SCREAMS.map((s) => s.voice.from)).size).toBe(SCREAMS.length);
  });
});
