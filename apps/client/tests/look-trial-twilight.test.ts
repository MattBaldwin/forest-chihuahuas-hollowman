import { type Phase } from '@fch/protocol';
import type { Color } from 'three';
import { describe, expect, it } from 'vitest';
import { copyMoment, type Moment, moment } from '../src/scenes/look-trial/moment';
import { SUN_DIRECTION } from '../src/scenes/look-trial/script';
import { CUT_SECONDS, type Dawn, DAWNS, plain, Twilight } from '../src/scenes/look-trial/twilight';

const keep = (m: Moment) => copyMoment(m, moment({ at: 0, day: 0 }));
/** The biggest difference between two moments, in any colour, strength or direction. */
function apart(a: Moment, b: Moment): number {
  let most = 0;
  for (const k of Object.keys(a) as (keyof Moment)[]) {
    const [p, q] = [a[k], b[k]];
    if (typeof p === 'number') {
      // Metres of haze count by the hundred.
      const unit = k === 'hazeDistance' ? 100 : 1;
      most = Math.max(most, Math.abs(p - (q as number)) / unit);
    } else {
      const [u, v] = [p.toArray(), (q as typeof p).toArray()];
      u.forEach((x, i) => (most = Math.max(most, Math.abs(x - v[i]!))));
    }
  }
  return most;
}
const DAY = keep(plain(1, moment({ at: 0, day: 0 })));
const NIGHT = keep(plain(0, moment({ at: 0, day: 0 })));
const dawns = Object.keys(DAWNS) as Dawn[];
/** So much faster than on average may a fiftieth of a phase pass. */
const PACE = 2;
/** Long after any cut. */
const LATE = CUT_SECONDS * 2;

describe('dusk and dawn (#344)', () => {
  it('begins and ends on the very light of day and night', () => {
    expect(apart(new Twilight().at('DUSK', 0, 0), DAY)).toBeLessThan(1e-6);
    expect(apart(new Twilight().at('DUSK', 1, 150), NIGHT)).toBeLessThan(1e-6);
    for (const dawn of dawns) {
      expect(apart(new Twilight(dawn).at('DAWN', 0, 0), NIGHT)).toBeLessThan(1e-6);
      expect(apart(new Twilight(dawn).at('DAWN', 1, 45), DAY)).toBeLessThan(1e-6);
    }
    expect(DAY.from.distanceTo(SUN_DIRECTION)).toBeLessThan(1e-6);
  });

  it('shows no step in a whole night and the day around it', () => {
    for (const dawn of dawns) {
      const sky = new Twilight(dawn);
      let last = keep(sky.at('DAY', 1, 600));
      const lengths: [Phase, number][] = [
        ['DUSK', 150],
        ['NIGHT', 270],
        ['DAWN', 45],
        ['DAY', 600],
      ];
      for (const [phase, length] of lengths)
        for (let s = 0; s <= Math.min(length, 160); s += 0.05) {
          const now = sky.at(phase, s / length, s);
          // In a twentieth of a second: at most a tenth of the sun's full strength in a second.
          expect(apart(last, now)).toBeLessThan(0.025);
          last = keep(now);
        }
    }
  });

  it('keeps getting darker through dusk, and lighter through dawn', () => {
    const run = (phase: Phase, dawn?: Dawn) =>
      Array.from({ length: 101 }, (_, i) => new Twilight(dawn).at(phase, i / 100, LATE).day);
    const dusk = run('DUSK');
    expect(dusk).toEqual([...dusk].sort((a, b) => b - a));
    for (const d of dawns) expect(run('DAWN', d)).toEqual(run('DAWN', d).sort((a, b) => a - b));
  });

  it('is never darker than the night it leads to, nor than the dawn it came from', () => {
    const bright = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    /** What grass and leaves show, by pictures of four views: they stand up, and half are in shade. */
    const ground = (m: Moment) =>
      0.36 * bright(m.sun) * m.sunPower +
      (0.6 * bright(m.sky) + 0.4 * bright(m.bounce)) * m.skyPower;
    const run = (phase: Phase, dawn?: Dawn) =>
      Array.from({ length: 101 }, (_, i) => ground(new Twilight(dawn).at(phase, i / 100, LATE)));
    const falls = (all: number[]) =>
      all.forEach((x, i) => i && expect(x, `${i} %`).toBeLessThanOrEqual(all[i - 1]! + 1e-3));
    falls(run('DUSK'));
    for (const d of dawns) falls(run('DAWN', d).reverse());
  });

  it('ends with the darkest sky: no part of it rises again on the way to night', () => {
    const bright = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const parts = ['zenith', 'horizon', 'hazeFar', 'hazeNear', 'cloudLit', 'cloudShade'] as const;
    const sky = new Twilight();
    // From where the owner's golden stretch is over.
    let last = keep(sky.at('DUSK', 0.45, LATE));
    for (let i = 46; i <= 100; i++) {
      const now = sky.at('DUSK', i / 100, LATE);
      for (const k of parts)
        expect(bright(now[k]), `${k} at ${i} %`).toBeLessThanOrEqual(bright(last[k]) + 1e-4);
      last = keep(now);
    }
  });

  it('turns from orange to blue without going through violet', () => {
    for (let i = 50; i <= 100; i++) {
      const m = new Twilight().at('DUSK', i / 100, LATE);
      const { zenith, horizon, hazeFar, cloudLit, cloudShade } = m;
      const seen = [hazeFar, cloudLit, cloudShade];
      // The sky goes from one to the other, and orange with a blue of too much red gives mauve.
      for (let k = 0; k <= 10; k++) seen.push(horizon.clone().lerp(zenith, k / 10));
      for (const c of seen) {
        // Violet is less green than the red and the blue together.
        expect(c.g, `${i} %`).toBeGreaterThan(0.9 * Math.min(c.r, c.b));
      }
    }
  });

  it('changes the light on things at an even pace', () => {
    // As the eye counts: the same step in the dark is a bigger one (CIE Lab).
    const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
    const lab = (r: number, g: number, b: number) => {
      const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505);
      const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    };
    /** Grey things in all the light there is: what most of a picture shows. */
    const seen = (m: Moment) => {
      const lit = (k: 'r' | 'g' | 'b') =>
        0.1 * (0.36 * m.sun[k] * m.sunPower + (0.6 * m.sky[k] + 0.4 * m.bounce[k]) * m.skyPower);
      return lab(lit('r'), lit('g'), lit('b'));
    };
    for (const phase of ['DUSK', 'DAWN'] as const) {
      const all = Array.from({ length: 51 }, (_, i) =>
        seen(keep(new Twilight().at(phase, i / 50, LATE))),
      );
      const steps = all.slice(1).map((now, i) => Math.hypot(...now.map((v, k) => v - all[i]![k]!)));
      const mean = steps.reduce((a, b) => a + b) / steps.length;
      expect(Math.max(...steps) / mean, phase).toBeLessThan(PACE);
    }
  });

  it('only lets the light change from sun to moon while neither shines', () => {
    for (const dawn of dawns) {
      const sky = new Twilight(dawn);
      const bearing = (m: Moment) => m.from.x / m.from.z;
      const [sun, moon] = [bearing(DAY), bearing(NIGHT)];
      for (const phase of ['DUSK', 'DAWN'] as const)
        for (let i = 0; i <= 1000; i++) {
          const m = sky.at(phase, i / 1000, LATE);
          const at = bearing(m);
          const between = Math.min(Math.abs(at - sun), Math.abs(at - moon)) > 1e-4;
          if (between) expect(m.sunPower + m.glowPower + m.moon).toBeLessThan(1e-6);
          if (m.moon > 1e-6) expect(Math.abs(at - moon)).toBeLessThan(1e-4);
        }
    }
  });

  it('gives whoever joins in the middle the light everyone else has', () => {
    const [host, guest] = [new Twilight(), new Twilight()];
    for (let s = 0; s < 60; s += 0.5) host.at('DUSK', s / 150, s);
    expect(apart(host.at('DUSK', 0.4, 60), guest.at('DUSK', 0.4, 60))).toBeLessThan(1e-6);
    // Even in its first seconds.
    expect(apart(new Twilight().at('DUSK', 0.01, 1.5), DAY)).toBeLessThan(0.2);
    expect(apart(new Twilight().at('NIGHT', 0.001, 0.3), NIGHT)).toBeLessThan(1e-6);
  });

  it('goes from dusk to morning without a jump when the night is slept through', () => {
    const sky = new Twilight();
    let last = keep(sky.at('DUSK', 0.5, 75));
    for (let s = 0; s <= CUT_SECONDS; s += 0.05) {
      const now = sky.at('DAY', s / 600, s);
      expect(apart(last, now)).toBeLessThan(0.05);
      last = keep(now);
    }
    expect(apart(sky.at('DAY', 0.02, CUT_SECONDS), DAY)).toBeLessThan(1e-6);
  });
});
