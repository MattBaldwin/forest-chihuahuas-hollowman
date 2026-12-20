/** Phone image quality (#198): grain per screen pixel, and the touch frame-rate target. */
import { describe, expect, it } from 'vitest';
import { DynamicResolution } from '../src/engine/dynamic-resolution';
import { grainOpacity } from '../src/engine/look/post-pipeline';
import { TOUCH_TARGET_FPS } from '../src/engine/touch';

describe('grain opacity', () => {
  it('is the look value where the scene is drawn at the screen density', () => {
    expect(grainOpacity(0.09, 1, 1)).toBeCloseTo(0.09);
    expect(grainOpacity(0.09, 2, 2)).toBeCloseTo(0.09);
  });

  it('scales down with the cell size where the scene is drawn below it', () => {
    // A phone at 3× drawing at 1.2×: each grain cell is 2.5 screen pixels wide.
    expect(grainOpacity(0.09, 1.2, 3)).toBeCloseTo(0.036);
    expect(grainOpacity(0.09, 1, 2)).toBeCloseTo(0.045);
  });

  it('never strengthens the grain, and survives odd inputs', () => {
    expect(grainOpacity(0.09, 2, 1)).toBeCloseTo(0.09);
    expect(grainOpacity(0.09, 1, Number.NaN)).toBeCloseTo(0.09);
    expect(grainOpacity(0.09, 0, 2)).toBeCloseTo(0.09);
  });
});

describe('touch frame-rate target', () => {
  it('keeps the render scale at 25 ms frames, where the desktop target steps it down', () => {
    const refresh = { intervalMs: 1000 / 60 };
    const touch = new DynamicResolution(0.6, TOUCH_TARGET_FPS, refresh);
    const desktop = new DynamicResolution(0.6, 60, refresh);
    for (let i = 0; i < 300; i++) {
      touch.update(0.025);
      desktop.update(0.025);
    }
    expect(touch.scale).toBe(1);
    expect(desktop.scale).toBeLessThan(1);
  });
});
