import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LOADING_LIFE, lightBeat } from '../src/ui/screens/scene-loading/life';

const css = readFileSync(
  new URL('../src/ui/screens/SceneLoading.module.css', import.meta.url),
  'utf8',
);
const rule = (selector: string) =>
  new RegExp(`\\n${selector.replace(/[.[\]()]/g, '\\$&')} \\{([^}]*)\\}`).exec(css)?.[1] ?? '';
const keyframes = (name: string) =>
  new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? '';

describe("the loading picture's slow life (#388)", () => {
  const moving = ['.mist', '.mistFar', '.flicker', '.glow', '.poolGlow', '.star'];
  const animations = moving.flatMap((selector) =>
    [...rule(selector).matchAll(/([a-z][a-z-]*) (?:[\d.]+s|var\(--[a-z-]+\)) ease-in-out/g)].map(
      (m) => m[1]!,
    ),
  );

  it('moves by opacity and transform alone, which the compositor runs without the main thread', () => {
    expect(new Set(animations)).toEqual(
      new Set(['drift', 'drift-back', 'breathe', 'flicker-a', 'flicker-b', 'twinkle']),
    );
    // Sideways the mist drifts by its own keyframes, set by name.
    for (const name of [...animations, 'drift-side', 'drift-side-back']) {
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
      /\.mist,\s*\.flicker,\s*\.glow,\s*\.poolGlow,\s*\.star \{\s*animation: none;/,
    );
  });

  it('drifts the mist to and fro, never round, so it has no seam', () => {
    expect(rule('.mist')).toMatch(/infinite alternate/);
    expect(rule('.mistFar')).toMatch(/drift-back [\d.]+s ease-in-out -?[\d.]+s infinite alternate/);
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
