import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { carvedDisc } from '../src/ui/carved/carved-edge';
import { CARVED_CONTROL_VARS, CONTROL_COLOURS } from '../src/ui/carved/carved-controls';

/*
 * #296 round 7: the settings' knobs and switch are carved images. Their colours are written out
 * (a data URL can't read CSS variables), so they must stay the tokens' colours.
 */

const tokens = readFileSync(
  fileURLToPath(new URL('../src/ui/tokens.css', import.meta.url)),
  'utf8',
);
const token = (name: string) =>
  tokens.match(new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, 'i'))![1]!.toLowerCase();

describe('carved controls (#296 round 7)', () => {
  it("use the tokens' colours", () => {
    expect(CONTROL_COLOURS).toEqual({
      night: token('night'),
      lineStrong: token('line-strong'),
      inkSoft: token('ink-soft'),
      ember: token('ember'),
      emberDeep: token('ember-deep'),
      flame: token('flame'),
    });
  });

  it('are images for the knob, the switch on and off, and the slider', () => {
    for (const k of [
      '--carve-thumb',
      '--carve-switch',
      '--carve-switch-on',
      '--carve-knob',
      '--carve-knob-on',
    ])
      expect(CARVED_CONTROL_VARS[k], k).toMatch(/^url\("data:image\/svg\+xml,/);
  });

  it('a carved disc never grows past its box, and is not a plain circle', () => {
    const d = 44;
    const pts = [...carvedDisc(d, { seed: 3, chisel: 0.8 }).matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(
      (m) => Math.hypot(+m[1]! - d / 2, +m[2]! - d / 2),
    );
    expect(Math.max(...pts)).toBeLessThanOrEqual(d / 2 + 0.01);
    expect(Math.max(...pts) - Math.min(...pts)).toBeGreaterThan(0.3);
  });
});
