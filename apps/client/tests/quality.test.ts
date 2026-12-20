import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUALITY,
  QUALITY_LEVELS,
  QUALITY_PRESETS,
  effectivePixelRatio,
  qualityFromSearch,
  startupQuality,
} from '../src/engine/quality';

describe('quality presets', () => {
  it('defines every level', () => {
    expect(QUALITY_LEVELS).toEqual(['LOW', 'MEDIUM', 'HIGH', 'ULTRA']);
    for (const level of QUALITY_LEVELS) expect(QUALITY_PRESETS[level].level).toBe(level);
  });

  it('reads the URL param case-insensitively with a fallback', () => {
    expect(qualityFromSearch('?quality=ultra')).toBe('ULTRA');
    expect(qualityFromSearch('?quality=Low&x=1')).toBe('LOW');
    expect(qualityFromSearch('?quality=potato')).toBe(DEFAULT_QUALITY);
    expect(qualityFromSearch('')).toBe(DEFAULT_QUALITY);
    expect(qualityFromSearch('', 'HIGH')).toBe('HIGH');
  });

  it('caps the device pixel ratio per preset', () => {
    expect(effectivePixelRatio(3, QUALITY_PRESETS.MEDIUM)).toBe(2);
    expect(effectivePixelRatio(3, QUALITY_PRESETS.ULTRA)).toBe(2);
    expect(effectivePixelRatio(1, QUALITY_PRESETS.HIGH)).toBe(1);
    expect(effectivePixelRatio(2, QUALITY_PRESETS.LOW)).toBe(0.75);
    expect(effectivePixelRatio(Number.NaN, QUALITY_PRESETS.HIGH)).toBe(1);
  });

  it('scales cost up from Low to Ultra', () => {
    const p = QUALITY_LEVELS.map((l) => QUALITY_PRESETS[l]);
    for (let i = 1; i < p.length; i++) {
      const [lo, hi] = [p[i - 1]!, p[i]!];
      expect(hi.shadowMapSize).toBeGreaterThanOrEqual(lo.shadowMapSize);
      expect(hi.drawDistance).toBeGreaterThan(lo.drawDistance);
      expect(hi.minRenderScale).toBeGreaterThanOrEqual(
        lo.minRenderScale > 0.99 ? 0 : lo.minRenderScale,
      );
      expect(hi.maxPixelRatio * hi.renderScale).toBeGreaterThanOrEqual(
        lo.maxPixelRatio * lo.renderScale,
      );
      expect(hi.moonShadowExtent).toBeGreaterThanOrEqual(lo.moonShadowExtent);
      expect(hi.msaaSamples).toBeGreaterThanOrEqual(lo.msaaSamples);
    }
  });

  it('drops shadows, bloom and aberration on Low only', () => {
    const { LOW } = QUALITY_PRESETS;
    expect([LOW.shadows, LOW.bloom, LOW.chromaticAberration]).toEqual([false, false, false]);
    for (const level of ['MEDIUM', 'HIGH', 'ULTRA'] as const) {
      const q = QUALITY_PRESETS[level];
      expect([q.shadows, q.bloom, q.chromaticAberration]).toEqual([true, true, true]);
    }
  });

  it('meets the visual quality bar: antialiased everywhere, native on HiDPI from Medium up', () => {
    for (const level of QUALITY_LEVELS) {
      const q = QUALITY_PRESETS[level];
      expect(q.msaaSamples > 0 || q.smaa).toBe(true);
    }
    for (const level of ['MEDIUM', 'HIGH', 'ULTRA'] as const) {
      const q = QUALITY_PRESETS[level];
      expect(q.msaaSamples).toBeGreaterThanOrEqual(4);
      expect(effectivePixelRatio(2, q)).toBe(2);
      expect(q.minRenderScale).toBeLessThan(1);
    }
  });
});

describe('startup quality (#178)', () => {
  const none = { requested: null, saved: null, measuring: false };

  it('starts a software renderer on Low and a hardware one on the default', () => {
    expect(startupQuality({ ...none, software: true })).toEqual({
      level: 'LOW',
      softwareDefault: true,
    });
    expect(startupQuality({ ...none, software: false })).toEqual({
      level: DEFAULT_QUALITY,
      softwareDefault: false,
    });
  });

  it('keeps a saved preference on either renderer', () => {
    for (const software of [true, false]) {
      expect(startupQuality({ ...none, saved: 'ULTRA', software })).toEqual({
        level: 'ULTRA',
        softwareDefault: false,
      });
      expect(startupQuality({ ...none, saved: 'MEDIUM', software }).level).toBe('MEDIUM');
    }
  });

  it('lets ?quality= win over everything, and measuring pages skip the software check', () => {
    expect(startupQuality({ ...none, requested: 'HIGH', saved: 'LOW', software: true })).toEqual({
      level: 'HIGH',
      softwareDefault: false,
    });
    expect(startupQuality({ ...none, measuring: true, software: true })).toEqual({
      level: DEFAULT_QUALITY,
      softwareDefault: false,
    });
  });
});
