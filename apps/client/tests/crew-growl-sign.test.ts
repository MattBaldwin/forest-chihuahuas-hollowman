import { describe, expect, it } from 'vitest';
import {
  ARROW_SIZE,
  growlWords,
  placeSign,
  SectorHold,
  sectorOf,
  viewAngle,
  wrap,
  type Box,
  type Sector,
} from '../src/ui/screens/chihuahuas/growl-sign';

/*
 * A crew growl's sign (#465, the supervisor's review of the rough cut): words by the player's figure
 * saying where ("behind you"), and an arrow round the figure pointing at the threat's true way,
 * clear of every card and control, upright and sideways.
 */

const DEG = Math.PI / 180;

/** The iPhone 13's screens as played, with the HUD's boxes where the playable build puts them. */
const SCREENS: Record<
  string,
  { w: number; h: number; figure: { x: number; top: number; bottom: number }; avoid: Box[] }
> = {
  upright: {
    w: 390,
    h: 844,
    figure: { x: 195, top: 470, bottom: 600 },
    avoid: [
      { left: 12, top: 50, right: 190, bottom: 96 }, // health
      { left: 200, top: 50, right: 378, bottom: 96 }, // clock, menu
      { left: 20, top: 120, right: 370, bottom: 170 }, // guide card
      { left: 12, top: 180, right: 150, bottom: 214 }, // crew chips
      { left: 236, top: 620, right: 378, bottom: 820 }, // ATTACK, BLOCK, DODGE, LIGHT, Use
      { left: 24, top: 660, right: 164, bottom: 800 }, // stick
    ],
  },
  sideways: {
    w: 844,
    h: 390,
    figure: { x: 422, top: 150, bottom: 300 },
    avoid: [
      { left: 50, top: 12, right: 250, bottom: 54 },
      { left: 600, top: 12, right: 800, bottom: 54 },
      { left: 270, top: 12, right: 580, bottom: 60 },
      { left: 50, top: 64, right: 190, bottom: 96 },
      { left: 600, top: 170, right: 800, bottom: 378 },
      { left: 50, top: 230, right: 200, bottom: 378 },
    ],
  },
};
const WORDS = { width: 150, height: 40 };

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

describe('which way, in the view', () => {
  it('ahead is up, right is right, whatever the view faces', () => {
    for (const yawDeg of [0, 37, 90, 180, 251]) {
      const y = yawDeg * DEG;
      // A three.js camera at yaw y looks along (-sin y, -cos y).
      const forward = { x: -Math.sin(y), z: -Math.cos(y) };
      const right = { x: Math.cos(y), z: -Math.sin(y) };
      const me = { x: 10, z: -4 };
      for (const want of [0, 45, 90, 135, 180, 225, 270, 315]) {
        const a = want * DEG;
        const threat = {
          x: me.x + 13 * (forward.x * Math.cos(a) + right.x * Math.sin(a)),
          z: me.z + 13 * (forward.z * Math.cos(a) + right.z * Math.sin(a)),
        };
        expect(Math.abs(wrap(viewAngle(forward, me, threat) - a))).toBeLessThan(1e-9);
      }
    }
  });
});

describe('the sign for 8 directions round the player, upright and sideways', () => {
  const allowed = (deg: number): Sector[] => {
    const exact: Record<number, Sector[]> = {
      0: ['AHEAD'],
      45: ['AHEAD', 'RIGHT'],
      90: ['RIGHT'],
      135: ['RIGHT', 'BEHIND'],
      180: ['BEHIND'],
      225: ['BEHIND', 'LEFT'],
      270: ['LEFT'],
      315: ['LEFT', 'AHEAD'],
    };
    return exact[deg]!;
  };
  for (const [screen, s] of Object.entries(SCREENS)) {
    for (const deg of [0, 45, 90, 135, 180, 225, 270, 315]) {
      it(`${screen}, ${deg} degrees: arrow within 15 degrees, words match, nothing covered`, () => {
        const angle = wrap(deg * DEG);
        const safe = { left: 12, top: 12, right: s.w - 12, bottom: s.h - 12 };
        const layout = placeSign(s.figure, angle, WORDS, s.avoid, safe);
        const arrow = layout.arrow!;
        // The arrow's drawn turn, and the way it lies from the figure: both the threat's.
        expect(Math.abs(wrap(arrow.angle - angle)) / DEG).toBeLessThanOrEqual(15);
        const mid = (s.figure.top + s.figure.bottom) / 2;
        const placed = Math.atan2(arrow.x - s.figure.x, -(arrow.y - mid));
        expect(Math.abs(wrap(placed - angle)) / DEG).toBeLessThanOrEqual(15);
        const half = ARROW_SIZE / 2;
        const arrowBox = {
          left: arrow.x - half,
          top: arrow.y - half,
          right: arrow.x + half,
          bottom: arrow.y + half,
        };
        const wordsBox = {
          left: layout.words.left,
          top: layout.words.top,
          right: layout.words.left + WORDS.width,
          bottom: layout.words.top + WORDS.height,
        };
        for (const b of s.avoid) {
          expect(overlaps(arrowBox, b)).toBe(false);
          expect(overlaps(wordsBox, b)).toBe(false);
        }
        expect(overlaps(arrowBox, wordsBox)).toBe(false);
        expect(wordsBox.left).toBeGreaterThanOrEqual(safe.left);
        expect(wordsBox.right).toBeLessThanOrEqual(safe.right);
        // The words: who, and the sector the threat is in.
        const sector = sectorOf(angle);
        expect(allowed(deg)).toContain(sector);
        const [who, where] = growlWords('Spike', sector);
        expect(who).toBe('Spike growls:');
        expect(where).toBe(
          {
            AHEAD: 'ahead of you',
            RIGHT: 'on your right',
            BEHIND: 'behind you',
            LEFT: 'on your left',
          }[sector],
        );
      });
    }
  }

  it('no arrow while the threat is on the screen: its body and marker say where', () => {
    const s = SCREENS.upright!;
    const layout = placeSign(s.figure, null, WORDS, s.avoid, {
      left: 12,
      top: 12,
      right: 378,
      bottom: 832,
    });
    expect(layout.arrow).toBeNull();
  });
});

describe('the words keep their sector until the player turns by more than one', () => {
  it('fixed at the growl, again only after a turn past 90 degrees', () => {
    const hold = new SectorHold();
    expect(hold.say(1, 170 * DEG, 0)).toBe('BEHIND');
    // The player turns 60 degrees: the threat is now off their left shoulder, the words stay.
    expect(hold.say(1, 110 * DEG, 60 * DEG)).toBe('BEHIND');
    // 100 degrees from where it started: said again.
    expect(hold.say(1, 70 * DEG, 100 * DEG)).toBe('RIGHT');
    // A new growl takes its own.
    expect(hold.say(2, -100 * DEG, 100 * DEG)).toBe('LEFT');
  });
});
