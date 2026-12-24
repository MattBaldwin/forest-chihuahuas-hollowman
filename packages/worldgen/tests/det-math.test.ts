import { describe, expect, it } from 'vitest';
import { DET_TAU, detAtan, detCos, detSin } from '../src/det-math';
import { createNoise } from '../src/noise';

describe('deterministic trig', () => {
  it('matches Math.sin and Math.cos closely over the range worldgen uses', () => {
    for (let i = -2000; i <= 2000; i++) {
      const x = i * 0.0137 * DET_TAU;
      expect(Math.abs(detSin(x) - Math.sin(x))).toBeLessThan(1e-12);
      expect(Math.abs(detCos(x) - Math.cos(x))).toBeLessThan(1e-12);
    }
  });

  it('matches Math.atan closely, including large arguments', () => {
    for (let i = -2000; i <= 2000; i++) {
      const x = i * 0.0031;
      expect(Math.abs(detAtan(x) - Math.atan(x))).toBeLessThan(1e-14);
    }
    for (const x of [-1e9, -1e3, -40, 40, 1e3, 1e9]) {
      expect(Math.abs(detAtan(x) - Math.atan(x))).toBeLessThan(1e-14);
    }
    expect(detAtan(0)).toBe(0);
  });
});

describe('noise', () => {
  it('is a pure function of its key and position', () => {
    const a = createNoise('k');
    const b = createNoise('k');
    const c = createNoise('other');
    let differs = false;
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37;
      const z = i * -0.91;
      expect(a.fbm(x, z, 4)).toBe(b.fbm(x, z, 4));
      if (a.at(x, z) !== c.at(x, z)) differs = true;
    }
    expect(differs).toBe(true);
  });

  it('stays within about [-1, 1]', () => {
    const n = createNoise('range');
    for (let i = 0; i < 5000; i++) {
      const v = n.fbm(i * 0.173, i * 0.311, 4);
      expect(Math.abs(v)).toBeLessThanOrEqual(1.05);
      const r = n.ridged(i * 0.173, i * 0.311, 3);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThanOrEqual(1);
    }
  });
});
