import { describe, expect, it } from 'vitest';
import { bakeLut, contrastCurve, gradeColor, NEUTRAL_GRADE } from '../src/engine/look/grade';
import { createFlicker } from '../src/engine/look/flicker';
import { cloneLook, DEFAULT_LOOK, mergeLook } from '../src/engine/look/look-settings';
import { COLOR_TEMPERATURES, kelvinToRgb, PALETTE } from '../src/engine/palette';

describe('palette', () => {
  it('defines the design tokens as hex colours', () => {
    for (const v of Object.values(PALETTE)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('converts colour temperature: fire is warm, moonlight is cold', () => {
    const fire = kelvinToRgb(COLOR_TEMPERATURES.fire);
    const moon = kelvinToRgb(COLOR_TEMPERATURES.moonlight);
    expect(fire.r).toBe(1);
    expect(fire.b).toBeLessThan(0.3);
    expect(moon.b).toBe(1);
    expect(moon.r).toBeLessThan(1);
    const white = kelvinToRgb(6600);
    expect(white.r).toBeCloseTo(1, 1);
    expect(white.g).toBeGreaterThan(0.95);
    expect(kelvinToRgb(500)).toEqual(kelvinToRgb(1000));
    expect(kelvinToRgb(1500).b).toBe(0);
  });
});

describe('flicker', () => {
  it('stays near 1 within the layered amplitudes and is deterministic', () => {
    const a = createFlicker('fire');
    const b = createFlicker('fire');
    let min = Infinity;
    let max = -Infinity;
    for (let t = 0; t < 20; t += 0.01) {
      const v = a(t);
      expect(v).toBe(b(t));
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    expect(min).toBeGreaterThanOrEqual(1 - 0.2 - 1e-9);
    expect(max).toBeLessThanOrEqual(1 + 0.2 + 1e-9);
    expect(max - min).toBeGreaterThan(0.05);
    expect(createFlicker('other')(3.3)).not.toBe(a(3.3));
    expect(a(-5)).toBeGreaterThan(0); // negative time wraps safely
  });
});

describe('grade', () => {
  it('neutral grade is the identity', () => {
    expect(gradeColor(0.2, 0.5, 0.8, NEUTRAL_GRADE)).toEqual(
      [0.2, 0.5, 0.8].map((v) => expect.closeTo(v, 6)),
    );
  });
  it('lifts shadows toward blue-green and warms highlights', () => {
    const g = DEFAULT_LOOK.post.grade;
    const [r, gg, b] = gradeColor(0.02, 0.02, 0.02, g);
    expect(gg).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(r);
    const [hr, , hb] = gradeColor(0.95, 0.95, 0.95, g);
    expect(hr).toBeGreaterThan(hb);
    const [mr, mg, mb] = gradeColor(0.5, 0.5, 0.5, g);
    expect(Math.max(mr, mg, mb) - Math.min(mr, mg, mb)).toBeLessThan(0.02);
  });
  it('adds contrast without crushing the darkest tones to black (#211)', () => {
    const g = { ...NEUTRAL_GRADE, contrast: DEFAULT_LOOK.post.grade.contrast };
    // Every dark input stays above black and keeps its order: shadow detail survives.
    let last = 0;
    for (const v of [0.004, 0.01, 0.02, 0.035, 0.06]) {
      const [out] = gradeColor(v, v, v, g);
      expect(out).toBeGreaterThan(last);
      last = out;
    }
    expect(contrastCurve(0, 1.3)).toBe(0);
    expect(contrastCurve(1, 1.3)).toBe(1);
    expect(contrastCurve(0.5, 1.3)).toBe(0.5);
    // Still more contrast than none around mid-grey.
    expect(contrastCurve(0.3, 1.3)).toBeLessThan(0.3);
    expect(contrastCurve(0.7, 1.3)).toBeGreaterThan(0.7);
  });
  it('bakes a LUT of the right size', () => {
    const lut = bakeLut(4, NEUTRAL_GRADE);
    expect(lut.length).toBe(4 ** 3 * 4);
    expect(Array.from(lut.slice(-4))).toEqual([1, 1, 1, 1]);
    expect(lut[4]).toBeCloseTo(1 / 3);
  });
});

describe('look settings', () => {
  it('merges a partial export and ignores bad values', () => {
    const baseDensity = DEFAULT_LOOK.fog.density;
    const merged = mergeLook(DEFAULT_LOOK, {
      fog: { density: 0.1, nope: 3, brightness: 'x' },
      post: { grade: { shadowTint: { g: 0.5 } } },
      extra: {},
      moon: { intensity: Number.NaN },
    });
    expect(merged.fog.density).toBe(0.1);
    expect(merged.fog.brightness).toBe(DEFAULT_LOOK.fog.brightness);
    expect('nope' in merged.fog).toBe(false);
    expect(merged.post.grade.shadowTint.g).toBe(0.5);
    expect(merged.moon.intensity).toBe(DEFAULT_LOOK.moon.intensity);
    expect(mergeLook(DEFAULT_LOOK, null)).toEqual(DEFAULT_LOOK);
    expect(DEFAULT_LOOK.fog.density).toBe(baseDensity); // base untouched
  });
  it('clones deeply', () => {
    const c = cloneLook(DEFAULT_LOOK);
    c.post.grade.shadowTint.r = 9;
    expect(DEFAULT_LOOK.post.grade.shadowTint.r).not.toBe(9);
  });
});
