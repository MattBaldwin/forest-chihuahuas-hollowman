import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOUCH_BUTTONS, buttonVisible } from '../src/input/touch/touch-layout';
import { downedText } from '../src/ui/screens/downed/downed-text';
import { selectDownAlone } from '../src/ui/touch/touch-context';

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
  it('down alone: no stick and no LIGHT, the card says what happens at 0:00', () => {
    expect(css).toMatch(
      /\.stickBase\[data-down='true'\],\s*\.stickBase\[data-down='true'\] \+ \.stickKnob \{\s*visibility: hidden;/,
    );
    const light = TOUCH_BUTTONS.find((b) => b.id === 'flashlight')!;
    const ctx = { interact: false, armed: false, threat: false };
    expect(buttonVisible(light, ctx)).toBe(true);
    expect(buttonVisible(light, { ...ctx, down: true, downAlone: true })).toBe(false);
    expect(downedText({ bleedOutEndsTick: 100, alone: true }, false).stakes).toMatch(/At 0:00/);
    expect(downedText({ bleedOutEndsTick: 100, alone: false }, true).stakes).toMatch(/Morning/);
  });
  it('down with a teammate up: the stick and LIGHT stay, crawl toward them', () => {
    const light = TOUCH_BUTTONS.find((b) => b.id === 'flashlight')!;
    const ctx = { interact: false, armed: false, threat: false, down: true, downAlone: false };
    expect(buttonVisible(light, ctx)).toBe(true);
    expect(downedText({ bleedOutEndsTick: 100, alone: false }, false).stakes).toBe(
      'Crawl toward your teammate.',
    );
  });
  it('who counts as alone: single player, or every connected player down', () => {
    const state = (players: { id: number; down: boolean; alone?: boolean }[]) =>
      ({
        localEntityId: 1,
        entities: Object.fromEntries(
          players.map((p) => [
            p.id,
            {
              player: {
                connected: true,
                downed: p.down ? { bleedOutEndsTick: 9, alone: p.alone ?? false } : undefined,
              },
            },
          ]),
        ),
      }) as unknown as Parameters<typeof selectDownAlone>[0];
    expect(selectDownAlone(state([{ id: 1, down: true, alone: true }]))).toBe(true);
    expect(
      selectDownAlone(
        state([
          { id: 1, down: true },
          { id: 2, down: false },
        ]),
      ),
    ).toBe(false);
    expect(
      selectDownAlone(
        state([
          { id: 1, down: true },
          { id: 2, down: true },
        ]),
      ),
    ).toBe(true);
    expect(selectDownAlone(state([{ id: 1, down: false }]))).toBe(false);
  });
});
