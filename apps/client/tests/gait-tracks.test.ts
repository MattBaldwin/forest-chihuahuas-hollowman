/**
 * The authored clips, held to the ones they were (#326): building them got cheaper, and not one
 * key of one bone may move by it. Each track is kept as one number, a sum of all its keys, each
 * weighed differently, so that no two mistakes cancel out.
 *
 * After a change that means to move a body: `WRITE_TRACKS=1 npx vitest run tests/gait-tracks.test.ts`.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AnimationClip } from 'three';
import { expect, it } from 'vitest';
import { trialClips } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';

const FILE = resolve(__dirname, 'fixtures/gait-tracks.json');
/** Far below what is seen: a hundredth of a millimetre, or of a milliradian, on a single key. */
const TOLERANCE = 1e-5;

const mark = (values: ArrayLike<number>) => {
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i]! * Math.sin(i + 1);
  return sum;
};

const marks = (clips: Iterable<AnimationClip>) =>
  Object.fromEntries(
    [...new Set(clips)].map((c) => [
      c.name,
      {
        seconds: c.duration,
        tracks: Object.fromEntries(c.tracks.map((t) => [t.name, mark(t.values)])),
      },
    ]),
  );

it('every authored clip is, key by key, what it was', async () => {
  const [masculine, feminine] = [await loadRealRig('MASCULINE'), await loadRealRig('FEMININE')];
  const now = {
    masculine: marks(Object.values(masculine.clips)),
    feminine: marks(Object.values(feminine.clips)),
    trial: marks(Object.values(trialClips(feminine))),
  };
  if (process.env['WRITE_TRACKS']) {
    const short = (_: string, v: unknown) => (typeof v === 'number' ? Number(v.toFixed(7)) : v);
    writeFileSync(FILE, `${JSON.stringify(now, short).replace(/("tracks":)/g, '\n$1')}\n`);
  }
  const was = JSON.parse(readFileSync(FILE, 'utf8')) as typeof now;
  let compared = 0;
  for (const body of ['masculine', 'feminine', 'trial'] as const) {
    expect(Object.keys(now[body]).sort()).toEqual(Object.keys(was[body]).sort());
    for (const [name, clip] of Object.entries(was[body])) {
      const mine = now[body][name]!;
      expect(mine.seconds, `${body} ${name}`).toBeCloseTo(clip.seconds, 6);
      expect(Object.keys(mine.tracks).sort()).toEqual(Object.keys(clip.tracks).sort());
      for (const [track, value] of Object.entries(clip.tracks)) {
        expect(Math.abs(mine.tracks[track]! - value), `${body} ${name} ${track}`).toBeLessThan(
          TOLERANCE,
        );
        compared++;
      }
    }
  }
  expect(compared).toBeGreaterThan(1000);
});
