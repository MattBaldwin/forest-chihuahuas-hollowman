import { describe, expect, it } from 'vitest';
import { itemScore, targetScore } from '../src/scenes/gathering/interaction-targets';

/*
 * #397 blind review of 2ec8df25, must 5 (17 and 18 guide frames): a bone at the player's heels took
 * Use from what they faced, so the ring and the button were about bones while the guide's line
 * named the deadfall. Loose loot at one's feet, not faced, now comes after anything faced; faced,
 * it is scored as any target; alone in reach, it is still offered.
 */
describe('loose loot does not beat what the player faces (#397 must 5)', () => {
  // Looking along -z (yaw 0).
  const yaw = 0;
  it('a bone at the heels, a deadfall faced in reach: the deadfall wins', () => {
    const bone = itemScore(0, 0, yaw, 0, 0.5, 0.15);
    const deadfall = targetScore(0, 0, yaw, 0, -1.6, 0.4);
    expect(Number.isFinite(bone)).toBe(true);
    expect(deadfall).toBeLessThan(bone);
  });
  it('the same bone faced is scored as any target', () => {
    expect(itemScore(0, 0, yaw, 0, -0.5, 0.15)).toBeCloseTo(targetScore(0, 0, yaw, 0, -0.5, 0.15));
    expect(itemScore(0, 0, yaw, 0, -1.8, 0.15)).toBeCloseTo(targetScore(0, 0, yaw, 0, -1.8, 0.15));
  });
  it('out of reach: none; under the feet exactly: still offered', () => {
    expect(itemScore(0, 0, yaw, 0, 9, 0.15)).toBe(Infinity);
    expect(Number.isFinite(itemScore(0, 0, yaw, 0, 0, 0.15))).toBe(true);
  });
});
