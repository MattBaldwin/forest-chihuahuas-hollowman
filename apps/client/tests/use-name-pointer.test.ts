import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { useNamePointer } from '../src/ui/touch/TouchControls';

const css = readFileSync(
  new URL('../src/ui/touch/TouchControls.module.css', import.meta.url),
  'utf8',
);

/**
 * #397 blind review of 6b8eaa8b, point 8: "Your pack" by TAKE (11 upright), its pack's ring across
 * the screen, had no pointer. With its thing in view the name points at the ring.
 */
describe('the Use name points at its ring', () => {
  const name = { left: 293, top: 680, right: 370, bottom: 709 };

  it('from its edge, along the line to the ring middle (11 upright: down and to the left)', () => {
    const ring = { left: 75, top: 680, right: 230, bottom: 790 };
    const p = useNamePointer(name, ring)!;
    const w = name.right - name.left;
    const h = name.bottom - name.top;
    // On the name's edge: its left side or its bottom.
    expect(Math.min(Math.abs(p.left), Math.abs(p.top - h))).toBeLessThan(0.01);
    expect(p.left).toBeGreaterThanOrEqual(-0.01);
    expect(p.left).toBeLessThanOrEqual(w + 0.01);
    // Aimed at the ring's middle: down and to the left.
    const cx = (ring.left + ring.right) / 2 - (name.left + name.right) / 2;
    const cy = (ring.top + ring.bottom) / 2 - (name.top + name.bottom) / 2;
    expect(p.angle).toBeCloseTo(Math.atan2(cy, cx));
    expect(Math.cos(p.angle)).toBeLessThan(0);
    expect(Math.sin(p.angle)).toBeGreaterThan(0);
  });

  it('none when the ring middle lies under the name', () => {
    expect(useNamePointer(name, { left: 300, top: 685, right: 360, bottom: 705 })).toBeNull();
  });

  it('drawn in the rim gold, hidden when not placed', () => {
    expect(css).toMatch(/\.useNamePointer\[data-shown='false'\] \{\s*display: none;/);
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

  it('the name beside Use and its pointer take the plain edge too (the full set, 16)', () => {
    const text = css('touch/TouchControls.module.css');
    const name = ruleWith(text, [...GUIDE, '.useName ']) ?? ruleWith(text, [...GUIDE, '.useName']);
    expect(name).toMatch(/border-color:/);
    expect(name).toMatch(PLAIN);
    expect(ruleWith(text, [...GUIDE, '.useNamePointer'])).toMatch(PLAIN);
  });
});
