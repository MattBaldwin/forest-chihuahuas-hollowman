import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUTTON_FADE_MS, FadePlaces } from '../src/input/touch/fade-place';
import {
  buttonVisible,
  placeButtons,
  TOUCH_BUTTONS,
  TOUCH_LAYOUTS,
  wantsGatherBeside,
  type TouchContext,
} from '../src/input/touch/touch-layout';

/*
 * #397, the supervisor's night fight film on playable 12 (1afec6d1), upright, 15 pictures a
 * second: in the picture in which the enemy dies, BLOCK jumped from its place between JUMP and
 * ATTACK to a place above JUMP, stood there fully drawn, half faded in the next picture, then was
 * gone. A button fades where it stands: its place does not change while it fades out.
 */

const PHONES = [
  {
    name: 'upright',
    o: 'PORTRAIT',
    vp: { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
  },
  {
    name: 'sideways',
    o: 'LANDSCAPE',
    vp: { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
  },
] as const;

const FIGHT: TouchContext = { interact: false, armed: true, threat: true };
const AFTER: TouchContext = { interact: false, armed: true, threat: false };

/** Every button's drawn place and visibility for `ctx`, through `places` at `t` ms. */
function draw(p: (typeof PHONES)[number], ctx: TouchContext, places: FadePlaces, t: number) {
  const placed = placeButtons(TOUCH_LAYOUTS[p.o], p.vp, false, {
    gatherBeside: wantsGatherBeside(ctx),
  });
  return new Map(
    placed.map(({ def, x, y }) => {
      const shown = buttonVisible(def, ctx);
      return [def.id, { shown, layout: { x, y }, at: places.place(def.id, shown, x, y, t) }];
    }),
  );
}

describe('a button fades where it stands (#397, BLOCK as the last enemy dies)', () => {
  for (const p of PHONES)
    it(`${p.name}: BLOCK keeps its place through its fade, then may move`, () => {
      const places = new FadePlaces();
      const fight = draw(p, FIGHT, places, 0).get('block')!;
      expect(fight.shown).toBe(true);
      // The hazard is real: with the fight over, the layout puts BLOCK somewhere else.
      const after = draw(p, AFTER, new FadePlaces(), 0).get('block')!;
      expect(after.shown).toBe(false);
      expect(after.layout).not.toEqual(fight.layout);
      // The film's pictures, 15 a second, from the one in which the enemy dies.
      const frame = 1000 / 15;
      for (let t = 1000; t < 1000 + BUTTON_FADE_MS; t += frame)
        expect(draw(p, AFTER, places, t).get('block')!.at).toEqual(fight.at);
      // Faded out: it may take its new place (hidden, it is never seen moving).
      expect(draw(p, AFTER, places, 1000 + BUTTON_FADE_MS).get('block')!.at).toEqual(after.layout);
    });

  for (const p of PHONES)
    it(`${p.name}: no button moves while it fades out, either way into or out of a fight`, () => {
      const steps: TouchContext[] = [
        FIGHT,
        AFTER,
        FIGHT,
        { interact: true, armed: true, threat: false },
        { interact: true, armed: false, threat: false },
        FIGHT,
      ];
      const places = new FadePlaces();
      let t = 0;
      let last = draw(p, steps[0]!, places, t);
      for (const ctx of steps.slice(1)) {
        t += 1000;
        for (let dt = 0; dt < BUTTON_FADE_MS; dt += 20) {
          const now = draw(p, ctx, places, t + dt);
          for (const b of TOUCH_BUTTONS) {
            const was = last.get(b.id);
            const is = now.get(b.id);
            if (was?.shown && is && !is.shown)
              expect(is.at, `${b.id} at ${t + dt}`).toEqual(was.at);
          }
        }
        last = draw(p, ctx, places, t + BUTTON_FADE_MS);
      }
    });

  it('keeps a place exactly as long as the buttons fade in the CSS', () => {
    const css = readFileSync(
      new URL('../src/ui/touch/TouchControls.module.css', import.meta.url),
      'utf8',
    );
    expect(css).toMatch(new RegExp(`transition:\\s*opacity ${BUTTON_FADE_MS}ms`));
    // The overlay draws every button at the place FadePlaces gives, not the layout's.
    const tsx = readFileSync(new URL('../src/ui/touch/TouchControls.tsx', import.meta.url), 'utf8');
    expect(tsx).toMatch(/fadePlaces\.current\.place\(def\.id, visible, layoutX, layoutY/);
    expect(tsx).toMatch(/left: x - size \/ 2/);
  });

  it('a button that shows again goes straight to where the layout puts it', () => {
    const places = new FadePlaces();
    places.place('block', true, 10, 10, 0);
    expect(places.place('block', false, 50, 50, 100)).toEqual({ x: 10, y: 10 });
    expect(places.place('block', true, 30, 30, 120)).toEqual({ x: 30, y: 30 });
    expect(places.fadeEnds(120)).toBeNull();
    places.place('block', false, 50, 50, 200);
    expect(places.fadeEnds(250)).toBe(200 + BUTTON_FADE_MS);
  });
});
