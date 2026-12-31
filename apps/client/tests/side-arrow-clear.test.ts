import { describe, expect, it } from 'vitest';
import { chooseForm, type Box, type FormInput } from '../src/comms/marker-form';

/*
 * #397 and playable 13, the supervisor (19:13Z): at night, sneaking away from the camp fire
 * (upright, 390x844), the CAMP FIRE marker at the lower left sat just above CROUCH, its arrow's
 * point and the ring round its disc lying ON the button. The side form kept only the disc and
 * the label clear. Now its arrow and the ring round the disc keep clear of every control too.
 */

const UP = { width: 390, height: 844, insets: { top: 47, right: 0, bottom: 34, left: 0 } };
const SIDE = { width: 844, height: 390, insets: { top: 0, right: 47, bottom: 21, left: 47 } };

/** The touch HUD low on each side: CROUCH over the stick at the left, the buttons at the right. */
function controls(p: typeof UP): Box[] {
  const l = p.insets.left;
  const r = p.width - p.insets.right;
  const b = p.height - p.insets.bottom;
  return [
    { left: l + 12, top: b - 200, right: l + 72, bottom: b - 140 }, // CROUCH
    { left: l + 20, top: b - 130, right: l + 160, bottom: b - 10 }, // the stick
    { left: r - 90, top: b - 110, right: r - 14, bottom: b - 34 },
    { left: r - 72, top: b - 190, right: r - 16, bottom: b - 134 },
    { left: r - 72, top: b - 266, right: r - 16, bottom: b - 210 },
  ];
}

const hit = (a: Box, b: Box) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/** The arrow's point: 32 px out from the disc's middle at a 19 px disc, its head 20 px across. */
function arrowHead(d: { x: number; y: number }, angle: number): Box {
  const c = { x: d.x + Math.cos(angle) * 24, y: d.y + Math.sin(angle) * 24 };
  return { left: c.x - 10, right: c.x + 10, top: c.y - 10, bottom: c.y + 10 };
}
/** The ring round the disc (its glow) reaches 6 px past the rim. */
const ring = (d: { x: number; y: number }): Box => ({
  left: d.x - 25,
  right: d.x + 25,
  top: d.y - 25,
  bottom: d.y + 25,
});

describe('a side marker keeps its arrow and ring off every control (#397, playable 13)', () => {
  for (const [name, p] of Object.entries({ upright: UP, sideways: SIDE })) {
    it(`${name}: things low at the left and right, out of the picture or behind`, () => {
      const cs = controls(p);
      const bad: string[] = [];
      for (const behind of [false, true])
        for (const x of [-80, p.width + 80])
          for (let y = p.height * 0.4; y <= p.height + 200; y += 8) {
            const i: FormInput = {
              width: p.width,
              height: p.height,
              insets: p.insets,
              metres: 20,
              behind,
              top: { x, y: y - 30 },
              foot: { x, y },
              disc: 19,
              label: { w: 110, h: 22 },
              controls: cs,
              cards: [],
              others: [],
            };
            const f = chooseForm(i);
            if (f.kind !== 'side') continue;
            for (const c of cs) {
              if (hit(arrowHead(f.disc, f.angle), c)) bad.push(`${x},${y | 0}: arrow on a control`);
              if (hit(ring(f.disc), c)) bad.push(`${x},${y | 0}: ring on a control`);
            }
          }
      expect(bad).toEqual([]);
    });
  }
});
