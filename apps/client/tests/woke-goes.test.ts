import { describe, expect, it } from 'vitest';
import {
  WOKE_MIN_SIDEWAYS_MS,
  WOKE_MS,
  WOKE_WALK_M,
  WOKE_WALK_SIDEWAYS_M,
  wokeGoes,
} from '../src/ui/screens/downed/woke-shown';

describe('when the card after waking at camp goes (#397, the supervisor)', () => {
  it('upright: after 2 m walked, or 20 s', () => {
    expect(WOKE_WALK_M).toBe(2);
    expect(wokeGoes(1.9, 500, false)).toBe(false);
    expect(wokeGoes(2.1, 500, false)).toBe(true);
    expect(wokeGoes(0, WOKE_MS, false)).toBe(true);
  });

  it('sideways: after 0.5 m walked AND at least 3 s shown, or 20 s', () => {
    expect(WOKE_WALK_SIDEWAYS_M).toBe(0.5);
    expect(WOKE_MIN_SIDEWAYS_MS).toBe(3000);
    // Walked at once: it stays its 3 s.
    expect(wokeGoes(0.6, 1000, true)).toBe(false);
    expect(wokeGoes(0.6, 3000, true)).toBe(true);
    // Standing still: it stays, up to 20 s.
    expect(wokeGoes(0.4, 10_000, true)).toBe(false);
    expect(wokeGoes(0, WOKE_MS, true)).toBe(true);
  });
});
