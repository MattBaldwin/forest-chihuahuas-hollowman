import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOUCH_BUTTONS, buttonVisible } from '../src/input/touch/touch-layout';
import { downedText } from '../src/ui/screens/downed/downed-text';

const css = readFileSync(
  new URL('../src/ui/touch/TouchControls.module.css', import.meta.url),
  'utf8',
);
const rule = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};

describe('the stick at rest and down (#397 rule 4)', () => {
  it('at rest: a faint thin ring, no well and no knob', () => {
    const rest = rule(".stickBase[data-active='false']");
    expect(rest).toMatch(/background: none/);
    expect(rest).not.toMatch(/inset/);
    expect(rule(".stickBase[data-active='false'] + .stickKnob")).toMatch(/visibility: hidden/);
  });
  it('down: no stick and no LIGHT, and the card says to wait', () => {
    expect(css).toMatch(
      /\.stickBase\[data-down='true'\],\s*\.stickBase\[data-down='true'\] \+ \.stickKnob \{\s*visibility: hidden;/,
    );
    const light = TOUCH_BUTTONS.find((b) => b.id === 'flashlight')!;
    const ctx = { interact: false, armed: false, threat: false };
    expect(buttonVisible(light, ctx)).toBe(true);
    expect(buttonVisible(light, { ...ctx, down: true })).toBe(false);
    const words = downedText({ bleedOutEndsTick: 100, alone: false }, false).stakes;
    expect(words).toMatch(/^Wait/);
    expect(words.split(' ').length).toBeLessThanOrEqual(5);
  });
});
