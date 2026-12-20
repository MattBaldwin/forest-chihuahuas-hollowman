import { describe, expect, it } from 'vitest';
import { DynamicResolution } from '../src/engine/dynamic-resolution';
import { RefreshRateEstimator } from '../src/engine/refresh-rate';

const run = (d: DynamicResolution, fps: number, seconds: number) => {
  let changed = 0;
  for (let t = 0; t < seconds; t += 1 / fps) if (d.update(1 / fps)) changed++;
  return changed;
};

describe('dynamic resolution', () => {
  it('stays native while frames are on budget', () => {
    const d = new DynamicResolution(0.6);
    expect(run(d, 60, 30)).toBe(0);
    expect(d.scale).toBe(1);
  });

  it('steps down while frames are slow, never below the floor', () => {
    const d = new DynamicResolution(0.6);
    run(d, 40, 3);
    expect(d.scale).toBeLessThan(1);
    run(d, 30, 60);
    expect(d.scale).toBe(0.6);
  });

  it('creeps back to native after a sustained run of on-budget frames', () => {
    const d = new DynamicResolution(0.6);
    run(d, 30, 60);
    run(d, 60, 120);
    expect(d.scale).toBe(1);
  });

  it('is rate-limited and inert when the floor is 1', () => {
    const d = new DynamicResolution(0.5);
    expect(run(d, 20, 1.4)).toBeLessThanOrEqual(1);
    const fixed = new DynamicResolution(1);
    expect(run(fixed, 10, 20)).toBe(0);
    expect(fixed.scale).toBe(1);
    expect(fixed.update(Number.NaN)).toBe(false);
  });
});

describe('dynamic resolution on displays slower than 60 Hz (#157)', () => {
  const feed = (r: RefreshRateEstimator, fps: number, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / fps) r.observe(1 / fps);
  };

  it('measures the refresh interval from the lowest sustained frame time', () => {
    const r = new RefreshRateEstimator(60);
    expect(r.intervalMs).toBeNull();
    feed(r, 50, 2); // the menu at the display's 50 Hz
    expect(r.intervalMs).toBeCloseTo(20, 6);
    feed(r, 30, 5); // a heavy scene later does not raise it
    expect(r.intervalMs).toBeCloseTo(20, 6);
    // One short frame (timer jitter) is not a refresh rate.
    r.observe(0.004);
    feed(r, 50, 2);
    expect(r.intervalMs).toBeCloseTo(20, 6);
  });

  it('holds native resolution at a vsync-locked 50 Hz', () => {
    const refresh = new RefreshRateEstimator(60);
    feed(refresh, 50, 2);
    const d = new DynamicResolution(0.6, 60, refresh);
    expect(d.budgetMs).toBeCloseTo(20, 6);
    expect(run(d, 50, 60)).toBe(0);
    expect(d.scale).toBe(1);
    // Slower than the display still drops.
    run(d, 35, 5);
    expect(d.scale).toBeLessThan(1);
  });

  it('keeps the 60 fps budget on fast displays and ignores implausibly slow "refresh" rates', () => {
    const fast = new RefreshRateEstimator(60);
    feed(fast, 144, 2);
    expect(new DynamicResolution(0.6, 60, fast).budgetMs).toBeCloseTo(1000 / 60, 6);
    const slow = new RefreshRateEstimator(60);
    feed(slow, 30, 4); // never seen faster than 30 fps: a slow machine, not a 30 Hz display
    const d = new DynamicResolution(0.6, 60, slow);
    expect(d.budgetMs).toBeCloseTo(1000 / 60, 6);
    run(d, 30, 10);
    expect(d.scale).toBeLessThan(1);
  });
});
