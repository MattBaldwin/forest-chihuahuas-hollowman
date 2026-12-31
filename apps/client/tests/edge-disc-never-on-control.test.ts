import { describe, expect, it } from 'vitest';
import { slideAlongEdge, slideOff, type ScreenBox } from '../src/comms/ping-markers';

const box = (left: number, top: number, right: number, bottom: number): ScreenBox => ({
  left,
  top,
  right,
  bottom,
});
const grow = (b: ScreenBox, d: number) => box(b.left - d, b.top - d, b.right + d, b.bottom + d);
const over = (a: ScreenBox, b: ScreenBox) =>
  a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
const disc = (p: { x: number; y: number }, r: number) => box(p.x - r, p.y - r, p.x + r, p.y + r);

// Playable 7, iPhone 13 sideways with the sparring teen down behind (#397, issuecomment
// 8210098642): the boxes the page gave, measured.
const controls = [
  box(50, 178, 172, 300), // the stick
  box(642, 234, 726, 318),
  box(621, 168, 673, 220),
  box(684, 170, 736, 222),
  box(575, 247, 633, 305),
  box(514, 231, 566, 283),
  box(12, 142, 66, 196),
  box(559, 176, 611, 228),
];
const cards = [
  box(24, 24, 212, 66),
  box(221, 24, 573, 66),
  box(582, 24, 726, 86),
  box(582, 94, 726, 138),
  // The preview's counter: with it, nothing on the edge is clear of everything.
  box(296, 327, 454, 341),
];
const edge = box(91, 44, 753, 298);

describe('a disc on the edge never sits on a control (#397)', () => {
  it('when no spot is clear of everything, it gives up the room round them, never the controls', () => {
    const all = [...controls.map((b) => grow(b, 52)), ...cards];
    // What it did before: one try, no spot clear of everything, so it kept its start, on the stick.
    const before = slideAlongEdge(181.7, 298, 38, edge, all);
    expect(before).toEqual({ x: 181.7, y: 298 });
    expect(over(disc(before, 22), controls[0]!)).toBe(true);
    const spot = slideOff(181.7, 298, edge, [
      { half: 38, boxes: all },
      { half: 38, boxes: controls.map((b) => grow(b, 52)) },
      { half: 38, boxes: controls },
      { half: 22, boxes: controls },
    ]);
    for (const c of controls) expect(over(disc(spot, 22), c)).toBe(false);
    // And it does find one clear of the grown controls (the bottom edge between the stick and Block).
    for (const c of controls) expect(over(disc(spot, 38), grow(c, 52))).toBe(false);
  });

  it('keeps the first clear spot of the strictest try', () => {
    const spot = slideOff(400, 44, edge, [{ half: 22, boxes: [] }]);
    expect(spot).toMatchObject({ x: 400, y: 44 });
  });

  it('with nothing clear at all, the last try is where it ends up', () => {
    const wall = [box(0, 0, 900, 400)];
    expect(slideOff(100, 298, edge, [{ half: 22, boxes: wall }])).toEqual({
      x: 100,
      y: 298,
      labelClear: false,
    });
  });

  it('says whether the label under the disc was kept clear too, so it can give way (#397)', () => {
    // Only a 60 px gap on the right edge, between two controls: room for the disc, not for a label
    // below it.
    const right = box(91, 44, 753, 298);
    const walls = [box(0, 0, 900, 150), box(0, 210, 900, 400), box(0, 0, 700, 400)];
    const under = (x: number, y: number) => box(x - 60, y + 22, x + 60, y + 40);
    const withLabel = slideOff(753, 180, right, [
      { half: 22, boxes: walls, label: under },
      { half: 22, boxes: walls },
    ]);
    expect(withLabel.labelClear).toBe(false);
    for (const w of walls) expect(over(disc(withLabel, 22), w)).toBe(false);
    // With room for both, the label is clear.
    const roomy = slideOff(753, 180, right, [
      { half: 22, boxes: [box(700, 0, 800, 100)], label: under },
    ]);
    expect(roomy.labelClear).toBe(true);
  });
});
