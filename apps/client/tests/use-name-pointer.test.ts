import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  new URL('../src/ui/touch/TouchControls.module.css', import.meta.url),
  'utf8',
);

/**
 * #397 blind review of 8bf8fb88, must 1 (16 upright): the name beside Use had a loose grey
 * triangle on its top edge, pointing right while its marshmallows lay up and to the left, lighter
 * than the plate. The name has no pointer: nothing hangs off its plate.
 */
describe('the name beside Use has no loose pointer', () => {
  it('no pointer part, and no rule for one', () => {
    const src = readFileSync(new URL('../src/ui/touch/TouchControls.tsx', import.meta.url), 'utf8');
    expect(src).not.toMatch(/data-part="pointer"/);
    expect(css).not.toMatch(/useNamePointer/);
  });
});

describe('controls over a standing teammate (#397 blind review of 6b8eaa8b, point 46)', () => {
  it('half strength while untouched; pressed, whole; giving way to REVIVE, 35 %', () => {
    expect(css).toMatch(
      /\.button\[data-over-mate='true'\]:not\(\[data-pressed='true'\], \[data-yield='true'\]\) \{\s*opacity: 0\.5;/,
    );
    const src = readFileSync(new URL('../src/ui/touch/TouchControls.tsx', import.meta.url), 'utf8');
    expect(src).toMatch(/onABody\(box, matesOnScreen\(\)\)/);
  });

  it('teammates only: players on their feet, not the Hollowed', () => {
    const scene = readFileSync(new URL('../src/scenes/game-scene.ts', import.meta.url), 'utf8');
    expect(scene).toMatch(/standingIsMate\[i\] = e\.player !== undefined;/);
  });
});

describe('labels keep off the gold while the guide marks a thing (#397 blind review of 6b8eaa8b, point 6)', () => {
  const css = (file: string) =>
    readFileSync(new URL(`../src/ui/${file}`, import.meta.url), 'utf8').replace(/\s+/g, ' ');
  /** The declarations of the rule whose selector holds every one of `parts`, or null. */
  const ruleWith = (text: string, parts: string[]): string | null => {
    for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector = m[1]!;
      if (parts.every((p) => selector.includes(p))) return m[2]!;
    }
    return null;
  };
  // The guide's gold marker, or a control it lights (the pack button, a touch button, the stick).
  const GUIDE = [
    "[data-ping-type='status.guide']:not([data-form='near'])",
    "[data-guide='guided']",
  ];
  const PLAIN = /rgb\(201 216 230 \/ 45%\)/;

  it("a thing's tag takes the plain edge while the guide lights something", () => {
    const rule = ruleWith(css('screens/InteractPrompt.module.css'), [...GUIDE, '.shape', 'path']);
    expect(rule).toMatch(/stroke:/);
    expect(rule).toMatch(PLAIN);
  });

  it('the name beside Use takes the plain edge too (the full set, 16)', () => {
    const text = css('touch/TouchControls.module.css');
    const name = ruleWith(text, [...GUIDE, '.useName ']) ?? ruleWith(text, [...GUIDE, '.useName']);
    expect(name).toMatch(/border-color:/);
    expect(name).toMatch(PLAIN);
  });
});
