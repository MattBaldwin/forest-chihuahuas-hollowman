import { describe, expect, it } from 'vitest';
import {
  arrowCorners,
  chooseForm,
  ARROW_CONTROL_GAP,
  ARROW_SCREEN_GAP,
  type Box,
  type FormInput,
} from '../src/comms/marker-form';

/*
 * #397 and playable 13. The supervisor (19:13Z): at night, sneaking away from the camp fire,
 * the CAMP FIRE arrow's point and the ring round its disc lay ON CROUCH; in 18 sideways the
 * DEADFALL PILE's point did too. The reviewer: the pink arrow of a downed teammate lost its tip
 * to the screen's right edge (10, 20, 27 upright and sideways). Every edge marker's arrow (one
 * construction, `arrowCorners`) is now whole at least 6 px inside the safe area at every angle,
 * at least 8 px off every control, and the ring round its disc off them too.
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

function input(p: typeof UP, foot: { x: number; y: number }, disc: number, behind: boolean) {
  return {
    width: p.width,
    height: p.height,
    insets: p.insets,
    metres: 20,
    behind,
    top: { x: foot.x, y: foot.y - 30 },
    foot,
    disc,
    label: { w: 110, h: 22 },
    controls: controls(p),
    cards: [],
    others: [],
  } satisfies FormInput;
}

describe('every edge arrow is whole on screen and off the controls (#397, playable 13)', () => {
  for (const [name, p] of Object.entries({ upright: UP, sideways: SIDE }))
    // 19: a disc marker (gold, blue); 22: a downed teammate's ring marker (pink).
    for (const disc of [19, 22])
      it(`${name}, a ${disc} px disc: every direction in 5° steps, in front and behind`, () => {
        const cs = controls(p);
        const inner = {
          left: p.insets.left + ARROW_SCREEN_GAP,
          top: p.insets.top + ARROW_SCREEN_GAP,
          right: p.width - p.insets.right - ARROW_SCREEN_GAP,
          bottom: p.height - p.insets.bottom - ARROW_SCREEN_GAP,
        };
        const c = { x: p.width / 2, y: p.height / 2 };
        const bad: string[] = [];
        let sides = 0;
        for (const behind of [false, true])
          for (let deg = 0; deg < 360; deg += 5)
            for (const far of [0.6, 1, 3]) {
              const a = (deg * Math.PI) / 180;
              const foot = {
                x: c.x + Math.cos(a) * p.width * far,
                y: c.y + Math.sin(a) * p.height * far,
              };
              const f = chooseForm(input(p, foot, disc, behind));
              if (f.kind !== 'side') continue;
              sides++;
              const where = `${behind ? 'behind ' : ''}${deg}° x${far}`;
              const corners = arrowCorners(f.disc, disc, f.angle);
              for (const q of corners)
                if (q.x < inner.left || q.x > inner.right || q.y < inner.top || q.y > inner.bottom)
                  bad.push(`${where}: arrow at ${q.x | 0},${q.y | 0} past the edge`);
              const box = {
                left: Math.min(...corners.map((q) => q.x)) - ARROW_CONTROL_GAP,
                right: Math.max(...corners.map((q) => q.x)) + ARROW_CONTROL_GAP,
                top: Math.min(...corners.map((q) => q.y)) - ARROW_CONTROL_GAP,
                bottom: Math.max(...corners.map((q) => q.y)) + ARROW_CONTROL_GAP,
              };
              const ring = {
                left: f.disc.x - disc - 6,
                right: f.disc.x + disc + 6,
                top: f.disc.y - disc - 6,
                bottom: f.disc.y + disc + 6,
              };
              for (const k of cs) {
                if (hit(box, k)) bad.push(`${where}: arrow within 8 px of a control`);
                if (hit(ring, k)) bad.push(`${where}: ring on a control`);
              }
            }
        expect(sides).toBeGreaterThan(100);
        expect([...new Set(bad)]).toEqual([]);
      });
});
