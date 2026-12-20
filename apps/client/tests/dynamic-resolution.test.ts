import { describe, expect, it } from 'vitest';
import { DynamicResolution } from '../src/engine/dynamic-resolution';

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
