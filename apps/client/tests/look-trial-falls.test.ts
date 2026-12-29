import { describe, expect, it } from 'vitest';
import { FALL_CLIP } from '../src/characters/fall-clip';
import { COMES_TO_LIE, fitFalls } from '../src/scenes/look-trial/falls';
import { loadRealRig } from './fixtures/real-rig';

describe('the fall on a body of its own shape (#326, #372)', () => {
  // What was made for the clip before this one (its kneeling cut short, joints bent at that clip's
  // own times) would run this one too fast, and fold it up on the way down.
  it('is the clip as it was made until the hip is down, and as long', async () => {
    const { source, combatClips } = await loadRealRig('FEMININE');
    const made = combatClips!.defeated;
    expect(made.name).toBe(FALL_CLIP);
    const fitted = fitFalls(source, combatClips, { Hips: [0.2], Head: [0.3, 1] })!.defeated;
    expect(fitted.duration).toBeCloseTo(made.duration, 3);
    const from = COMES_TO_LIE?.[0] ?? 0.56;
    for (const own of made.tracks) {
      if (!own.name.endsWith('.quaternion')) continue;
      const track = fitted.tracks.find((t) => t.name === own.name)!;
      expect(Array.from(track.times), own.name).toEqual(Array.from(own.times));
      const n = 4 * Array.from(own.times).filter((t) => t <= from).length;
      expect(n).toBeGreaterThan(40);
      for (let i = 0; i < n; i++)
        expect(track.values[i], `${own.name} ${i >> 2}`).toBeCloseTo(own.values[i]!, 5);
    }
  });
});
