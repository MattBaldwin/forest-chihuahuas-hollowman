import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TiredWord } from '../src/ui/touch/tired-word';

describe('"Too tired" at a refused press (#296 round 12 blind review)', () => {
  it('says it once per tired spell, not per press', () => {
    const w = new TiredWord();
    w.afford(4);
    expect(w.press(false)).toBe(false); // an affordable press says nothing
    expect(w.press(true)).toBe(true); // the first refused press
    expect(w.press(true)).toBe(false);
    expect(w.press(true)).toBe(false);
    w.afford(6); // still tired, more dimmed: the same spell
    expect(w.press(true)).toBe(false);
    w.afford(0); // rested
    w.afford(4); // a new spell
    expect(w.press(true)).toBe(true);
  });

  it('is drawn beside the button on the inner side, over its neighbours, and never takes a touch', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../src/ui/touch/TouchControls.module.css', import.meta.url)),
      'utf8',
    );
    const rule = css.slice(css.indexOf('.tiredWord {')).split('}')[0]!;
    expect(rule).toMatch(/right: calc\(100% \+ 8px\)/);
    expect(css).toMatch(
      /\[data-mirror='true'\] \.tiredWord \{\s*right: auto;\s*left: calc\(100% \+ 8px\)/,
    );
    expect(css).toMatch(/\.button\[data-said='true'\] \{\s*z-index: 3;/);
    expect(rule).toMatch(/pointer-events: none/);
    expect(rule).toMatch(/display: none/);
    expect(css).toMatch(/\.button\[data-said='true'\] \.tiredWord \{[^}]*display: block/);
  });
});
