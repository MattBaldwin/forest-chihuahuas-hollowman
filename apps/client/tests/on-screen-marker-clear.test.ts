import { describe, expect, it } from 'vitest';
import { clearHeight, type ScreenBox } from '../src/comms/ping-markers';

/*
 * #397, the supervisor's play of the joined build, upright 390 x 844: "CAMP FIRE 111 m" lay half
 * under Light and "SUPPLY CRATE 20 m" under Use. A marker on screen now moves up or down to the
 * nearest height where its disc and label are clear of every button, card and the counter, or,
 * with none near, takes the edge form.
 */
describe('a marker on screen keeps clear of the buttons and cards', () => {
  // A disc 38 px across with a label 120 x 22 above it, as drawn at its largest (1.1).
  const parts =
    (x: number) =>
    (y: number): ScreenBox[] => [
      { left: x - 21, right: x + 21, top: y - 21, bottom: y + 21 },
      { left: x - 66, right: x + 66, top: y - 25 - 24, bottom: y - 25 },
    ];
  // Upright, measured in the build: Light, and the column under it (Jump, Use).
  const light = { left: 304, top: 464, right: 352, bottom: 512 };
  const jump = { left: 304, top: 560, right: 352, bottom: 608 };
  const use = { left: 284, top: 676, right: 372, bottom: 764 };

  it('stays where it is when clear', () => {
    expect(clearHeight(300, parts(200), [light, jump, use], 4, 60, 820, 120)).toBe(300);
  });

  it('rises clear of Light, the nearest way', () => {
    const y = clearHeight(500, parts(320), [light, jump, use], 4, 60, 820, 120)!;
    expect(y).not.toBeNull();
    for (const p of parts(320)(y))
      expect(p.bottom + 4 <= light.top || p.top - 4 >= light.bottom).toBe(true);
    // Above it, by no more than one step past the edge.
    expect(y).toBeLessThanOrEqual(light.top - 4 - 21);
    expect(y).toBeGreaterThan(light.top - 4 - 21 - 4);
  });

  it('goes down when that is nearer, and up first at the same distance', () => {
    const card = { left: 100, top: 0, right: 300, bottom: 80 };
    // The label reaches under a card above: down is the nearest clear way.
    const y = clearHeight(110, parts(200), [card], 4, 60, 820, 120)!;
    expect(y).toBeGreaterThan(110);
    // A thin bar across the middle of the disc: up and down are as near; up wins.
    const bar = { left: 0, top: 299, right: 390, bottom: 301 };
    expect(clearHeight(300, parts(200), [bar], 0, 60, 820, 120)!).toBeLessThan(300);
  });

  it('gives up past the limit, for the edge form', () => {
    // Under Use, with Jump and Light above and the screen's foot below: nothing within 40 px.
    expect(clearHeight(720, parts(320), [light, jump, use], 4, 60, 820, 40)).toBeNull();
  });

  it('never leaves the screen', () => {
    // Only clear below the screen's foot: none.
    const wall = { left: 0, top: 0, right: 390, bottom: 830 };
    expect(clearHeight(400, parts(200), [wall], 4, 60, 820, 600)).toBeNull();
  });
});
