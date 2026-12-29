import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOADING_LIFE, flameBeat, lightBeat } from '../src/ui/screens/scene-loading/life';

const css = readFileSync(
  new URL('../src/ui/screens/SceneLoading.module.css', import.meta.url),
  'utf8',
);
const rule = (selector: string) =>
  new RegExp(`\\n${selector.replace(/[.[\]()]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
const keyframes = (name: string) =>
  new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? '';

describe("the loading picture's slow life (#388)", () => {
  const moving = ['.mist', '.mistFar', '.flicker', '.glow', '.poolGlow', '.star', '.flameBody'];
  const animations = moving.flatMap((selector) =>
    [
      ...rule(selector).matchAll(
        /([a-z][a-z-]*) (?:[\d.]+s|var\(--[a-z-]+\)) (?:ease-in-out|linear)/g,
      ),
    ].map((m) => m[1]!),
  );

  it('moves by opacity and transform alone, which the compositor runs without the main thread', () => {
    expect(new Set(animations)).toEqual(
      new Set(['travel', 'breathe', 'flicker-a', 'flicker-b', 'twinkle', 'flame-dance']),
    );
    for (const name of animations) {
      const properties = [...keyframes(name).matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1]);
      expect(properties.length, name).toBeGreaterThan(0);
      for (const property of properties) expect(['opacity', 'transform']).toContain(property);
      // Plain numbers: a value read from a custom property may keep it off the compositor.
      expect(keyframes(name), name).not.toMatch(/var\(/);
    }
    for (const selector of moving.filter((s) => s !== '.mistFar'))
      expect(rule(selector), selector).toMatch(/will-change: (transform|opacity)/);
  });

  it('is clipped to the screen: where the picture is cropped, its frame overflows', () => {
    // At 375 x 667 the frame runs 72 px past the top and bottom; unclipped, the top row of
    // pixels came out 8 levels darker with the life on.
    const pictures = [...css.matchAll(/\n\.picture \{([^}]*)\}/g)].map((m) => m[1]).join('');
    expect(pictures).toMatch(/overflow: hidden/);
  });

  it('downloads nothing: gradients only', () => {
    for (const selector of [...moving, '.light', '.frame', '.mistBand'])
      expect(rule(selector), selector).not.toMatch(/url\(/);
  });

  it('holds still with reduced motion', () => {
    const reduced =
      /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(reduced).toMatch(
      /\.mist,\s*\.flicker,\s*\.glow,\s*\.poolGlow,\s*\.star,\s*\.flameBody \{\s*animation: none;/,
    );
  });

  it('sends the mist travelling one way without a seam (#388 round 2: to and fro read as still)', () => {
    // Two copies of one bank, travelling one copy's width and starting again.
    expect(rule('.mist')).toMatch(/width: 200%/);
    expect(rule('.mist')).toMatch(/background-size: 50% 100%/);
    expect(rule('.mist')).toMatch(/background-repeat: repeat-x/);
    expect(keyframes('travel')).toMatch(/translateX\(0\)[\s\S]*translateX\(-50%\)/);
    for (const selector of ['.mist', '.mistFar'])
      expect(rule(selector), selector).toMatch(/travel [\d.]+s linear -?[\d.]+s infinite/);
    // No lump runs over its copy's edge, or the seam would show: each ellipse inside 0..100 %.
    for (const selector of ['.mist', '.mistFar'])
      for (const m of rule(selector).matchAll(/ellipse ([\d.]+)% [\d.]+% at ([\d.]+)%/g)) {
        const [rx, cx] = [Number(m[1]), Number(m[2])];
        expect(cx - rx, selector).toBeGreaterThanOrEqual(0);
        expect(cx + rx, selector).toBeLessThanOrEqual(100);
      }
  });

  it('puts a dancing flame on every candle, each out of step (#388 round 2)', () => {
    for (const life of Object.values(LOADING_LIFE))
      expect(life.lights.filter((l) => l.candle).length).toBeGreaterThanOrEqual(5);
    const beats = [0, 1, 2, 3, 4, 5, 6].map(flameBeat);
    expect(new Set(beats.map((b) => b.period)).size).toBe(beats.length);
    for (const b of beats) expect(b.period).toBeLessThan(1);
  });

  it('twinkles ten stars each way up (#388 round 2: four read as an empty sky)', () => {
    for (const life of Object.values(LOADING_LIFE)) expect(life.stars.length).toBe(10);
  });

  it('places every light and the mist inside the picture, the lights out of step', () => {
    for (const life of Object.values(LOADING_LIFE)) {
      expect(life.lights.length).toBeGreaterThan(0);
      for (const light of life.lights) {
        for (const v of [light.x, light.y]) {
          expect(v).toBeGreaterThan(0);
          expect(v).toBeLessThan(1);
        }
        expect(light.glow).toBeGreaterThan(0);
        expect(light.glow).toBeLessThanOrEqual(1);
      }
      expect(life.mist.top + life.mist.height).toBeLessThanOrEqual(1);
    }
    const beats = [0, 1, 2, 3, 4].map(lightBeat);
    expect(new Set(beats.map((b) => `${b.a}/${b.b}/${b.delay}`)).size).toBe(beats.length);
  });
});
