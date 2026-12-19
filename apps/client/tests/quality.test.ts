import { describe, expect, it } from 'vitest';
import {
  DEFAULT_QUALITY,
  QUALITY_LEVELS,
  QUALITY_PRESETS,
  effectivePixelRatio,
  qualityFromSearch,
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
    expect(effectivePixelRatio(3, QUALITY_PRESETS.MEDIUM)).toBe(1);
    expect(effectivePixelRatio(3, QUALITY_PRESETS.ULTRA)).toBe(2);
    expect(effectivePixelRatio(1, QUALITY_PRESETS.HIGH)).toBe(1);
    expect(effectivePixelRatio(2, QUALITY_PRESETS.LOW)).toBe(0.75);
    expect(effectivePixelRatio(Number.NaN, QUALITY_PRESETS.HIGH)).toBe(1);
  });
});
