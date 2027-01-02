import { describe, expect, it } from 'vitest';
import { NOTICE_EDGE, keepOnScreen } from '../src/ui/screens/InteractPrompt';

/** A stand-in element: a rectangle, and the style the function writes. */
function fake(left: number, right: number, innerWidth = 390) {
  const style: Record<string, string> = {};
  const el = {
    style: {
      removeProperty: (k: string) => delete style[k],
      set translate(v: string) {
        style.translate = v;
      },
    },
    getBoundingClientRect: () => ({ left, right }),
    ownerDocument: { defaultView: { innerWidth } },
  } as unknown as HTMLElement;
  return { el, style };
}

describe("a search's notice stays on the screen (the playable build's first crate)", () => {
  it('moves a notice running off the right edge back in', () => {
    const { el, style } = fake(165, 470);
    keepOnScreen(el);
    expect(style.translate).toBe(`${(390 - NOTICE_EDGE - 470).toFixed(1)}px 0`);
  });
  it('moves one off the left edge in, and leaves one inside alone', () => {
    const left = fake(-20, 120);
    keepOnScreen(left.el);
    expect(left.style.translate).toBe('28.0px 0');
    const inside = fake(40, 300);
    keepOnScreen(inside.el);
    expect(inside.style.translate).toBeUndefined();
  });
  it('never pushes it past the left edge to clear the right', () => {
    const { el, style } = fake(20, 600);
    keepOnScreen(el);
    expect(style.translate).toBe('-12.0px 0');
  });
});
