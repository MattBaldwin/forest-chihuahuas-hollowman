import { describe, expect, it } from 'vitest';
import { placeTag } from '../src/camera/tag-place';

/*
 * #397 blind review, rule 2 (ring/dry-reeds sideways): the player stood just left of tall reeds,
 * the crosshair over their top. Above was under the aim, the left was the player, and the spot
 * level with the ring on the right lay on the reeds' own drawn box (wider than their ring): no
 * spot, and the name went beside the Use button, 184 pt from the reeds. The layout is the one the
 * scene logged on the join for that frame.
 */
const LAYOUT = {
  width: 844,
  height: 390,
  crosshairY: 195,
  portrait: false,
  touch: true,
  keepClear: [
    { left: 50, top: 226, right: 172, bottom: 348 },
    { left: 736, top: 282, right: 820, bottom: 366 },
    { left: 778, top: 218, right: 830, bottom: 270 },
    { left: 12, top: 190, right: 66, bottom: 244 },
    { left: 653, top: 224, right: 705, bottom: 276 },
    { left: 653, top: 309, right: 728, bottom: 339 },
    { left: 24, top: 24, right: 212, bottom: 66 },
    { left: 675.5, top: 24, right: 820, bottom: 86 },
    { left: 675.5, top: 94, right: 820, bottom: 138 },
    { left: 24, top: 24, right: 373, bottom: 64 },
  ],
  player: { left: 335.7, top: 180.3, right: 395.4, bottom: 352 },
  safe: { top: 0, right: 0, bottom: 0, left: 0 },
  ring: { x: 437.7, y: 311.4, rx: 25.4, ry: 10.5 },
};
const REEDS = { left: 408.2, top: 226.2, right: 474.4, bottom: 324.2 };
const SIZE = { width: 74, height: 28 };

describe('the name stays at a thing wider than its ring (#397 blind review, rule 2)', () => {
  it('beside the reeds, level with their ring, clear of the player and the reeds', () => {
    const spot = placeTag(REEDS, LAYOUT, SIZE);
    expect(spot).not.toBeNull();
    const s = spot!;
    const box = { left: s.left, top: s.top, right: s.left + s.width, bottom: s.top + s.height };
    // Next to the reeds: within 24 px of their box, and its middle level with the ring.
    expect(box.left - REEDS.right).toBeGreaterThanOrEqual(0);
    expect(box.left - REEDS.right).toBeLessThanOrEqual(24);
    expect(Math.abs((box.top + box.bottom) / 2 - LAYOUT.ring.y)).toBeLessThanOrEqual(
      SIZE.height / 2,
    );
    // On none of the player, the controls or the cards.
    const hit = (b: typeof box) =>
      box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top;
    expect(hit(LAYOUT.player)).toBe(false);
    for (const c of LAYOUT.keepClear) expect(hit(c)).toBe(false);
  });
});
