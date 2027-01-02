import { describe, expect, it } from 'vitest';
import {
  DIAMOND_TIP,
  OVER_HEAD,
  overPlayer,
  SIDE_CLEAR,
  sideSpot,
  type PlayerShape,
} from '../src/camera/foe-mark-place';

/*
 * #397 follow-up 2 (the supervisor): with the foe hidden behind the player, the lifted diamond
 * still sat over the player's own head (10, 20 sideways) and read as marking them. Now it goes
 * over the highest part of the foe that shows beside the player, clear of the player's outline;
 * with nothing of the foe showing, no diamond.
 */
const player: PlayerShape = {
  head: { x: 420, y: 200, r: 16 },
  body: { left: 395, right: 445, top: 214, bottom: 330 },
};
const left = Math.min(player.body.left, player.head.x - player.head.r);
const right = Math.max(player.body.right, player.head.x + player.head.r);

/** The diamond's box (a square turned 45 degrees: its half-width is its tip). */
const diamond = (p: { x: number; y: number }) => ({
  left: p.x - DIAMOND_TIP,
  right: p.x + DIAMOND_TIP,
  top: p.y - DIAMOND_TIP,
  bottom: p.y + DIAMOND_TIP,
});
const meetsPlayer = (p: { x: number; y: number }) => {
  const d = diamond(p);
  return d.right > left && d.left < right && d.bottom > player.head.y - player.head.r;
};

describe('the diamond beside a foe the player hides (#397 follow-up 2)', () => {
  it('goes over the highest part that shows, never over the player', () => {
    // Head and neck behind the player; a hand and a shoulder show to the right.
    const parts = [
      { x: 421, y: 205 },
      { x: 421, y: 222 },
      { x: 452, y: 240 },
      { x: 470, y: 290 },
    ];
    const at = sideSpot(parts, player)!;
    expect(meetsPlayer(at)).toBe(false);
    expect(at.x).toBeGreaterThanOrEqual(right + DIAMOND_TIP);
    expect(at.y).toBeCloseTo(240 - DIAMOND_TIP - SIDE_CLEAR, 5);
  });

  it('a part just off the left edge: the diamond goes out to the left, not over the player', () => {
    const at = sideSpot([{ x: left - 4, y: 260 }], player)!;
    expect(at.x).toBeLessThanOrEqual(left - DIAMOND_TIP - SIDE_CLEAR);
    expect(meetsPlayer(at)).toBe(false);
  });

  it('a part well clear keeps its own x', () => {
    expect(sideSpot([{ x: 560, y: 250 }], player)!.x).toBe(560);
  });

  it('over the player: on their outline, or in the column up to OVER_HEAD over their head', () => {
    const top = player.head.y - player.head.r;
    // The foe half beside the player, its head level with theirs: its diamond over the head.
    expect(overPlayer({ x: 406, y: top - 20 }, player)).toBe(true);
    expect(overPlayer({ x: 420, y: top - OVER_HEAD }, player)).toBe(true);
    expect(overPlayer({ x: 420, y: top - OVER_HEAD - DIAMOND_TIP - 1 }, player)).toBe(false);
    expect(overPlayer({ x: right + DIAMOND_TIP + 1, y: top - 20 }, player)).toBe(false);
    // Hysteresis: just clear stays beside while `pad` holds it.
    expect(overPlayer({ x: right + DIAMOND_TIP + 3, y: top - 20 }, player, 8)).toBe(true);
  });

  it('nothing of the foe showing: no diamond', () => {
    expect(
      sideSpot(
        [
          { x: 420, y: 210 },
          { x: 420, y: 300 },
        ],
        player,
      ),
    ).toBeNull();
    expect(sideSpot([], player)).toBeNull();
  });

  it('sweeping a shown part across the whole screen, the diamond never meets the player', () => {
    for (let x = 0; x <= 844; x += 2)
      for (const y of [150, 200, 260, 320]) {
        const at = sideSpot([{ x, y }], player);
        if (at) expect(meetsPlayer(at), `part at ${x},${y}`).toBe(false);
      }
  });
});
