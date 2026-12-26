import { SERVER_TICK_HZ, type LightState, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FALTER, FlashlightFalter, falterLevel } from '../src/engine/lighting/flashlight-falter';

/** A beam running low dims and falters more and more until it dies (#380). */

const levels = (progress: number, from: number, seconds: number, seed = 7, reduced = false) => {
  const out: number[] = [];
  for (let t = from; t < from + seconds; t += FALTER.step) {
    out.push(falterLevel(progress, t, seed, reduced));
  }
  return out;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const dips = (xs: number[]) => xs.filter((x, i) => i > 0 && x < xs[i - 1]! * 0.5).length;

describe('falterLevel (#380)', () => {
  it('dims from full to its floor over the stretch, holding up early', () => {
    const steady = (p: number) => falterLevel(p, 10, 1, true);
    expect(steady(0)).toBe(1);
    expect(steady(1)).toBeCloseTo(FALTER.floor, 9);
    expect(steady(0.25)).toBeGreaterThan(0.9);
    for (let p = 0; p < 1; p += 0.05) expect(steady(p + 0.05)).toBeLessThan(steady(p));
  });

  it('falters rarely as it turns low and often near the end', () => {
    const early = levels(0, 1, 30);
    const late = levels(1, 1, 30);
    expect(dips(early)).toBeLessThan(dips(late) / 5);
    expect(dips(late)).toBeGreaterThan(50);
    // Near the end it is mostly the floor, with dips below it.
    expect(mean(late)).toBeLessThan(FALTER.floor);
    expect(Math.min(...late)).toBeCloseTo(FALTER.floor * FALTER.dip, 9);
  });

  it('stutters twice as it turns low, so the change is noticed', () => {
    const first = levels(0, 0, FALTER.sputterSeconds);
    expect(dips(first)).toBe(2);
  });

  it('with reduced motion only dims, steadily: no stutter, no flicker', () => {
    for (const p of [0, 0.5, 1]) {
      const xs = levels(p, 0, 10, 7, true);
      expect(new Set(xs).size).toBe(1);
      expect(xs[0]).toBeCloseTo(falterLevel(p, 0, 7, true), 12);
    }
  });

  it('repeats exactly, and each light falters in its own time', () => {
    expect(levels(0.8, 2, 5, 3)).toEqual(levels(0.8, 2, 5, 3));
    expect(levels(0.8, 2, 5, 3)).not.toEqual(levels(0.8, 2, 5, 4));
  });
});

describe('FlashlightFalter (#380)', () => {
  const LINE = 60;
  const lit = (low: boolean): LightState => ({
    sourceId: 'light.flashlight',
    on: true,
    radius: 18,
    intensity: 1,
    cone: 0.66,
    ...(low ? { low: true as const } : {}),
  });
  const make = () => new FlashlightFalter((id) => (id === 'light.flashlight' ? LINE : undefined));
  /** Reduced motion (no falters), with the frame clock and the sim clock in step at `t`. */
  const steadyAt = (f: FlashlightFalter, id: number, light: LightState, t: number) =>
    f.level(id, light, t, t, true);

  it('is full for a light that is not low, off, or of a kind with no low line', () => {
    const f = make();
    expect(steadyAt(f, 1, lit(false), 5)).toBe(1);
    expect(steadyAt(f, 1, { ...lit(true), on: false }, 5)).toBe(1);
    expect(steadyAt(f, 1, { ...lit(true), sourceId: 'light.torch' }, 5)).toBe(1);
    expect(steadyAt(f, 1, undefined as unknown as LightState, 5)).toBe(1);
  });

  it('times a remote light from when it is first seen low, over its kind’s low line', () => {
    const f = make();
    expect(steadyAt(f, 2, lit(true), 100)).toBe(1);
    expect(steadyAt(f, 2, lit(true), 100 + LINE / 2)).toBeCloseTo(falterLevel(0.5, 0, 0, true), 9);
    expect(steadyAt(f, 2, lit(true), 100 + LINE)).toBeCloseTo(FALTER.floor, 9);
    // No longer low (refilled): full, and a later low starts afresh.
    expect(steadyAt(f, 2, lit(false), 200)).toBe(1);
    expect(steadyAt(f, 2, lit(true), 300)).toBe(1);
  });

  it('follows the local light’s real seconds left, from its own private events', () => {
    const f = make();
    // Sent at sim time 10 s (tick 200), as these tests' clocks read 10 when it arrives.
    const own = (charge: number, reason: 'LOW' | 'TOGGLED' | 'SYNC', on = true): SimEvent => ({
      type: 'LIGHT_CHANGED',
      tick: 10 * SERVER_TICK_HZ,
      audience: 'me',
      entityId: 5,
      sourceId: 'light.flashlight',
      reason,
      on,
      charge,
      chargeMax: 100,
      drainPerSecond: 0.1,
    });
    // Switched back on with 15 s left: three quarters through its last minute already.
    f.hear([own(1.5, 'TOGGLED')]);
    expect(steadyAt(f, 5, lit(true), 10)).toBeCloseTo(falterLevel(0.75, 0, 0, true), 9);
    expect(steadyAt(f, 5, lit(true), 16)).toBeCloseTo(falterLevel(0.85, 0, 0, true), 9);
    // Someone else's light is still timed from when it is seen.
    expect(steadyAt(f, 6, lit(true), 16)).toBe(1);
    // Its sample dropped (switched off): timed from when it was first seen low (t = 10).
    // A new game forgets everything.
    f.hear([own(1, 'TOGGLED', false)]);
    expect(steadyAt(f, 5, lit(true), 20)).toBeCloseTo(falterLevel(10 / 60, 0, 0, true), 9);
    f.reset();
    expect(steadyAt(f, 5, lit(true), 30)).toBe(1);
  });

  it('dims on sim time, so slow frames do not hold it back; falters run on frame time', () => {
    const f = make();
    // Frames crawl (1 s of frame time) while 30 s of sim time pass: half way, as the battery is.
    expect(f.level(7, lit(true), 50, 100, true)).toBe(1);
    expect(f.level(7, lit(true), 51, 100 + LINE / 2, true)).toBeCloseTo(
      falterLevel(0.5, 1, 7, true),
      9,
    );
    // Without reduced motion its falters are timed from frame time since it was seen low.
    expect(f.level(7, lit(true), 51, 100 + LINE / 2, false)).toBe(falterLevel(0.5, 1, 7, false));
  });
});
