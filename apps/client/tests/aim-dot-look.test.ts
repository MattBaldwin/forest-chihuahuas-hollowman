import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/*
 * #397 blind review, rule 3 (13 pictures): the aim dot read as a marker's end, gold with a black
 * ring. Every rule of the reticle: no gold, no ring drawn round it (no box-shadow), every colour
 * pale and at most 65% opaque, and the dot at most 6 px.
 */
const css = readFileSync(
  fileURLToPath(new URL('../src/ui/screens/GameHud.module.css', import.meta.url)),
  'utf8',
);
const rules = [...css.matchAll(/(\.reticle[^{]*)\{([^}]*)\}/g)].map((m) => ({
  selector: m[1]!.trim(),
  body: m[2]!,
}));

describe('the aim dot does not look like a marker (#397 blind review, rule 3)', () => {
  it('finds the reticle rules', () => {
    expect(rules.length).toBeGreaterThanOrEqual(6);
  });
  for (const { selector, body } of rules) {
    it(selector, () => {
      expect(body, 'no gold').not.toMatch(/255 196 92|--color-ember|--color-amber/);
      const shadow = /box-shadow:\s*([^;]+);/.exec(body)?.[1]?.trim();
      if (shadow !== undefined) expect(shadow, 'no ring round it').toBe('none');
      for (const [, r, g, b, a] of body.matchAll(/rgb\((\d+) (\d+) (\d+)(?: \/ (\d+)%)?\)/g)) {
        expect(Math.min(Number(r), Number(g), Number(b)), 'pale').toBeGreaterThanOrEqual(220);
        expect(Number(a ?? 100), 'half transparent').toBeLessThanOrEqual(65);
      }
      const width = /(?:^|\s)width:\s*(\d+)px/.exec(body)?.[1];
      if (width && !selector.includes('armed') && !selector.includes('::'))
        expect(Number(width), 'small').toBeLessThanOrEqual(6);
    });
  }
});
