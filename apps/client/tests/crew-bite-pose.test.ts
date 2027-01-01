import { describe, expect, it } from 'vitest';
import { bitePose } from '../src/characters/crew-chihuahua-view';

/*
 * A crew member's bite, drawn on its body (#481): it crouches through the wind-up (in within
 * 0.15 s), arcs up and in through the strike, then hangs on shaking its head, and lets go.
 */
describe('a crew bite is drawn (#481)', () => {
  const bite = (at: number) => bitePose({ windup: 0.3, strike: 0.45, end: 0.85, at });

  it('crouches through the wind-up, fully by 0.15 s', () => {
    expect(bite(0.05).crouch).toBeGreaterThan(0.2);
    expect(bite(0.05).crouch).toBeLessThan(1);
    expect(bite(0.15).crouch).toBe(1);
    expect(bite(0.29)).toMatchObject({ crouch: 1, reach: 0, shake: 0 });
  });

  it('arcs up and in through the strike, nose up first', () => {
    const mid = bite(0.375);
    expect(mid.lift).toBeGreaterThan(0.1);
    expect(mid.arc).toBeGreaterThan(0.5);
    expect(mid.reach).toBeGreaterThan(0.4);
  });

  it('hangs on and shakes, then lets go by the end', () => {
    expect(bite(0.5)).toMatchObject({ reach: 1, shake: 1 });
    expect(bite(0.84).reach).toBeLessThan(0.1);
    expect(bite(0.84).shake).toBeLessThan(0.1);
  });
});
