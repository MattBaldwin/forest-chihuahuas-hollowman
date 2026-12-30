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
  const moving = [
    '.mist',
    '.mistFar',
    '.mistPath',
    '.clouds',
    '.cloudsFar',
    '.flicker',
    '.glow',
    '.poolGlow',
    '.star',
    '.flameBody',
    '.window',
    '.figure',
  ];
  const animations = moving.flatMap((selector) =>
    [
      ...rule(selector).matchAll(
        /([a-z][a-z-]*) (?:[\d.]+s|var\(--[a-z-]+\)) (?:ease-in-out|linear)/g,
      ),
    ].map((m) => m[1]!),
  );

  it('moves by opacity and transform alone, which the compositor runs without the main thread', () => {
    expect(new Set(animations)).toEqual(
      new Set([
        'travel',
        'breathe',
        'flicker-a',
        'flicker-b',
        'twinkle',
        'flame-dance',
        'window-event',
        'step-aside',
      ]),
    );
    for (const name of animations) {
      const properties = [...keyframes(name).matchAll(/^\s+([a-z-]+):/gm)].map((m) => m[1]);
      expect(properties.length, name).toBeGreaterThan(0);
      for (const property of properties) expect(['opacity', 'transform']).toContain(property);
      // Plain numbers: a value read from a custom property may keep it off the compositor.
      expect(keyframes(name), name).not.toMatch(/var\(/);
    }
    // The far banks are layers of their own through the near ones' rule; the window's event is
    // opacity on a layer it is given once it starts.
    for (const selector of moving.filter(
      (s) => !['.mistFar', '.mistPath', '.cloudsFar', '.window'].includes(s),
    ))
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
      /\.mist,\s*\.flicker,\s*\.glow,\s*\.poolGlow,\s*\.star,\s*\.flameBody,\s*\.clouds,\s*\.window,\s*\.figure \{\s*animation: none;/,
    );
    // The change's mist comes and goes where it stands, without rising.
    expect(reduced).toMatch(/\.melting \.rise \{\s*animation-name: mist-still;/);
  });

  it('sends the mist travelling one way without a seam (#388 round 2: to and fro read as still)', () => {
    // Two copies of one bank, travelling one copy's width and starting again.
    expect(rule('.mist')).toMatch(/width: 200%/);
    expect(rule('.mist')).toMatch(/background-size: 50% 100%/);
    expect(rule('.mist')).toMatch(/background-repeat: repeat-x/);
    expect(keyframes('travel')).toMatch(/translateX\(0\)[\s\S]*translateX\(-50%\)/);
    for (const selector of ['.mist', '.mistFar', '.mistPath', '.clouds', '.cloudsFar'])
      expect(rule(selector), selector).toMatch(/travel [\d.]+s linear -?[\d.]+s infinite/);
    // No lump runs over its copy's edge, or the seam would show: each ellipse inside 0..100 %.
    for (const selector of ['.mist', '.mistFar', '.mistPath', '.clouds', '.cloudsFar'])
      for (const m of rule(selector).matchAll(/ellipse ([\d.]+)% [\d.]+% at ([\d.]+)%/g)) {
        const [rx, cx] = [Number(m[1]), Number(m[2])];
        expect(cx - rx, selector).toBeGreaterThanOrEqual(0);
        expect(cx + rx, selector).toBeLessThanOrEqual(100);
      }
  });

  it('puts a calm flame on every candle, each its own pace and size (#388 round 3)', () => {
    for (const life of Object.values(LOADING_LIFE))
      expect(life.lights.filter((l) => l.candle).length).toBeGreaterThanOrEqual(5);
    const beats = [0, 1, 2, 3, 4, 5, 6].map(flameBeat);
    expect(new Set(beats.map((b) => b.period)).size).toBe(beats.length);
    expect(new Set(beats.map((b) => b.size)).size).toBe(beats.length);
    // Calm: a slow sway, not a quick dance (#388 round 3), and a lean of a few degrees.
    for (const b of beats) expect(b.period).toBeGreaterThanOrEqual(1.5);
    for (const m of keyframes('flame-dance').matchAll(/skewX\((-?[\d.]+)deg\)/g))
      expect(Math.abs(Number(m[1]))).toBeLessThanOrEqual(3);
    // Their glows breathe shallowly, not the lamps' deep flicker.
    for (const m of keyframes('flicker-calm').matchAll(/opacity: ([\d.]+)/g))
      expect(Number(m[1])).toBeGreaterThanOrEqual(0.75);
  });

  it("lets the window's figure step aside once, after a while, and come back (#388 round 3)", () => {
    // Once, starting 6 to 9 s in, over before it could start again.
    expect(rule('.window')).toMatch(/window-event 3\.4s linear 6\.4s both/);
    expect(rule('.figure')).toMatch(/step-aside 3\.4s ease-in-out 6\.4s both/);
    expect(rule('.window')).not.toMatch(/infinite/);
    // Back home at the end, and only seen (the cut-outs) while it moves.
    expect(keyframes('step-aside')).toMatch(/100% \{\s*transform: translateX\(0\)/);
    expect(keyframes('window-event')).toMatch(/0% \{\s*opacity: 0;[\s\S]*100% \{\s*opacity: 0;/);
    // Every window inside the picture, the unlit patch round its glass.
    for (const life of Object.values(LOADING_LIFE)) {
      const [gx, gy, gw, gh] = life.window.glass;
      const [ux, uy, uw, uh] = life.window.unlit;
      expect(ux).toBeLessThanOrEqual(gx);
      expect(uy).toBeLessThanOrEqual(gy);
      expect(ux + uw).toBeGreaterThanOrEqual(gx + gw);
      expect(uy + uh).toBeGreaterThanOrEqual(gy + gh);
      expect(ux).toBeGreaterThan(0);
      expect(uy + uh).toBeLessThan(1);
    }
  });

  it('drifts the clouds in the sky alone (#388 round 3)', () => {
    // A mask of the sky over them, so they pass behind every crown and the tower.
    expect(rule('.sky')).toMatch(/mask-size: 100% 100%/);
    for (const life of Object.values(LOADING_LIFE)) {
      expect(life.clouds.top).toBeGreaterThanOrEqual(0);
      expect(life.clouds.top + life.clouds.height).toBeLessThanOrEqual(0.55);
    }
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
