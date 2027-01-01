import { describe, expect, it } from 'vitest';
import { ARROW_HALF, ARROW_LEN, arrowCorners } from '../src/comms/marker-form';
import {
  ARROW_SIZE,
  edgeArrowFor,
  edgeMarkerBox,
  GIVE_WAY,
  GrowlSay,
  SAY_AGAIN,
  SIDE_HOLDS,
  SIGN_SECONDS,
  growlWords,
  placeSign,
  SectorHold,
  sectorOf,
  viewAngle,
  wrap,
  WordsHold,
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

describe('a sign keeps the place its words took until it is gone (review of the films)', () => {
  for (const [screen, s] of Object.entries(SCREENS)) {
    const safe = { left: 12, top: 12, right: s.w - 12, bottom: s.h - 12 };
    const box = (at: { left: number; top: number }): Box => ({
      left: at.left,
      top: at.top,
      right: at.left + WORDS.width,
      bottom: at.top + WORDS.height,
    });

    it(`${screen}: the words never move to another side; where their place is taken, they fade fast`, () => {
      const hold = new WordsHold();
      const angle = 110 * DEG;
      const first = hold.place(1, 0.1, (keep) =>
        placeSign(s.figure, angle, WORDS, s.avoid, safe, keep),
      );
      expect(first.left).toBe(1);
      const where = first.layout.words;
      // Something (a stick's ring, a card) now covers that place, and the arrow has gone (hand-over):
      // free places nearer the figure, or on the other side, are not taken.
      const taken = [...s.avoid, box(where)];
      const ages = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75];
      const left = ages.map((age) => {
        const step = hold.place(1, age, (keep) =>
          placeSign(s.figure, null, WORDS, taken, safe, keep),
        );
        expect(step.layout.words).toEqual(where);
        expect(step.layout.spot).toBe(first.layout.spot);
        expect(step.layout.blocked).toBe(true);
        return step.left;
      });
      // Gone within GIVE_WAY s of being covered, fading all the way.
      expect(left[0]).toBe(1);
      for (let i = 1; i < left.length; i++) expect(left[i]!).toBeLessThan(left[i - 1]!);
      expect(left[Math.ceil(GIVE_WAY / 0.05)]).toBeCloseTo(0, 9);
      expect(left.at(-1)).toBe(0);
      // Without a kept place the same picture would have put them somewhere else.
      const fresh = placeSign(s.figure, null, WORDS, taken, safe);
      expect(fresh.words).not.toEqual(where);
    });

    it(`${screen}: while nothing covers it, the place holds even once the arrow goes`, () => {
      const hold = new WordsHold();
      const first = hold.place(1, 0.1, (keep) =>
        placeSign(s.figure, 180 * DEG, WORDS, s.avoid, safe, keep),
      );
      for (const age of [0.5, 1, 2, 2.4]) {
        const step = hold.place(1, age, (keep) =>
          placeSign(s.figure, null, WORDS, s.avoid, safe, keep),
        );
        expect(step.layout.words).toEqual(first.layout.words);
        expect(step.left).toBe(1);
      }
    });
  }

  it("a second member's growl takes over the place, and a new sign after a gap is placed afresh", () => {
    const s = SCREENS.upright!;
    const safe = { left: 12, top: 12, right: s.w - 12, bottom: s.h - 12 };
    const hold = new WordsHold();
    const first = hold.place(1, 0.1, (keep) =>
      placeSign(s.figure, 180 * DEG, WORDS, s.avoid, safe, keep),
    );
    const second = hold.place(2, 0.1, (keep) =>
      placeSign(s.figure, 180 * DEG, WORDS, s.avoid, safe, keep),
    );
    expect(second.layout.words).toEqual(first.layout.words);
    // A new growl whose kept place is taken is a new sign: placed where it fits, not faded.
    const covered = [
      ...s.avoid,
      { ...first.layout.words, right: 999, bottom: first.layout.words.top + 40 },
    ];
    const third = hold.place(3, 0.1, (keep) =>
      placeSign(s.figure, 180 * DEG, WORDS, covered, safe, keep),
    );
    expect(third.left).toBe(1);
    expect(third.layout.blocked).toBe(false);
    hold.clear();
    const after = hold.place(4, 0.1, (keep) =>
      placeSign(s.figure, 180 * DEG, WORDS, s.avoid, safe, keep),
    );
    expect(after.layout.blocked).toBe(false);
  });
});

describe('the arrow reads on a phone', () => {
  it('1.4 times the first cut (26 px), its edge as far from the figure as before', () => {
    expect(ARROW_SIZE).toBeGreaterThanOrEqual(36);
    const s = SCREENS.upright!;
    const safe = { left: 12, top: 12, right: s.w - 12, bottom: s.h - 12 };
    // Straight left, where nothing is in the way: the gap from the figure's middle to the arrow's
    // inner edge is the first cut's (ring of tall/2 + 20 to the centre of a 26 px arrow).
    const layout = placeSign(s.figure, -90 * DEG, WORDS, [], safe);
    const tall = s.figure.bottom - s.figure.top;
    const innerEdge = s.figure.x - layout.arrow!.x - ARROW_SIZE / 2;
    expect(innerEdge).toBeCloseTo(tall / 2 + 20 - 26 / 2, 6);
  });
});

describe("the sign keeps clear of an edge marker's arrow, not only its disc (playable 13)", () => {
  it('the box holds the whole arrow at any angle, at full size and scaled down', () => {
    for (const size of [38, 30]) {
      const disc = { left: 100, top: 200, right: 100 + size, bottom: 200 + size };
      const mid = { x: 100 + size / 2, y: 200 + size / 2 };
      const box = edgeMarkerBox(disc);
      const k = size / 38;
      for (let deg = 0; deg < 360; deg += 5) {
        for (const c of arrowCorners(mid, size / 2, deg * DEG, ARROW_LEN * k, ARROW_HALF * k)) {
          expect(c.x).toBeGreaterThanOrEqual(box.left - 1e-9);
          expect(c.x).toBeLessThanOrEqual(box.right + 1e-9);
          expect(c.y).toBeGreaterThanOrEqual(box.top - 1e-9);
          expect(c.y).toBeLessThanOrEqual(box.bottom + 1e-9);
        }
      }
    }
  });

  it("words that would sit on an edge arrow's point move off it", () => {
    const s = SCREENS.upright!;
    const safe = { left: 12, top: 12, right: s.w - 12, bottom: s.h - 12 };
    const plain = placeSign(s.figure, null, WORDS, s.avoid, safe);
    // A disc just right of where the words went, its arrow pointing left into them.
    const disc = {
      left: plain.words.left + WORDS.width + 4,
      top: plain.words.top,
      right: plain.words.left + WORDS.width + 42,
      bottom: plain.words.top + 38,
    };
    const tip = arrowCorners({ x: disc.left + 19, y: disc.top + 19 }, 19, Math.PI)[0]!;
    expect(tip.x).toBeLessThan(plain.words.left + WORDS.width);
    const moved = placeSign(s.figure, null, WORDS, [...s.avoid, edgeMarkerBox(disc)], safe);
    expect(
      overlaps(
        {
          left: moved.words.left,
          top: moved.words.top,
          right: moved.words.left + WORDS.width,
          bottom: moved.words.top + WORDS.height,
        },
        edgeMarkerBox(disc),
      ),
    ).toBe(false);
  });
});

describe("the growl says each threat once (#482: in take 4 'on your left' stood over him for 9 s)", () => {
  /** A member growls every 3 s at one threat; which of the growls show their words. */
  const growls = (
    sectorAt: (t: number) => Sector,
    seconds: number,
    opts: { threatAt?: (t: number) => number; rushAt?: (t: number) => number } = {},
  ) => {
    const say = new GrowlSay();
    const shown: number[] = [];
    let id = 0;
    let growlAt = -Infinity;
    for (let t = 0; t <= seconds + 1e-9; t = Math.round((t + 0.1) * 10) / 10) {
      const threat = opts.threatAt?.(t) ?? 7;
      if (t - growlAt >= 3 - 1e-9) {
        growlAt = t;
        id++;
        if (say.say(id, threat, sectorAt(t), t, opts.rushAt?.(t) ?? -Infinity)) shown.push(t);
      } else say.watch(threat, sectorAt(t), t);
    }
    return shown;
  };

  it('once for one threat on one side; again only after 12 s; the words last 2 s at most', () => {
    expect(SIGN_SECONDS).toBeLessThanOrEqual(2);
    expect(growls(() => 'LEFT', 26)).toEqual([0, 12, 24]);
    expect(SAY_AGAIN).toBe(12);
  });

  it('again when its side changes and holds 1 s, not for a side that flickers', () => {
    // Left, then behind from 4 s on: said at 0, and at the growl at 6 (behind held 2 s).
    expect(growls((t) => (t < 4 ? 'LEFT' : 'BEHIND'), 11)).toEqual([0, 6]);
    // Behind for half a second just before each growl: never held, never said.
    expect(growls((t) => (t % 3 > 2.5 ? 'BEHIND' : 'LEFT'), 11)).toEqual([0]);
    expect(SIDE_HOLDS).toBe(1);
  });

  it('again for a new enemy, and when a rush at him begins', () => {
    expect(growls(() => 'LEFT', 11, { threatAt: (t) => (t < 5 ? 7 : 8) })).toEqual([0, 6]);
    // A rush at him begins at 4 s (known from then on).
    expect(growls(() => 'LEFT', 11, { rushAt: (t) => (t >= 4 ? 4 : -Infinity) })).toEqual([0, 6]);
  });
});

describe('one arrow per enemy (#482): while an edge arrow shows the threat, the growl has none', () => {
  it('the target mark at the edge, or another arrow, for the same enemy: the edge arrow wins', () => {
    const shown = (places: boolean[]) => (place: number) => places[place] ?? false;
    expect(edgeArrowFor(7, 7, true, [], shown([]))).toBe(true);
    expect(edgeArrowFor(7, 7, false, [], shown([]))).toBe(false);
    expect(edgeArrowFor(7, null, false, [3, 7], shown([true, true]))).toBe(true);
    expect(edgeArrowFor(7, null, false, [3, 7], shown([true, false]))).toBe(false);
    expect(edgeArrowFor(7, 3, true, [3, 5], shown([true, true]))).toBe(false);
  });

  it('the enemy being fought, whose arrow is now one of the two at the edge (#484), counts too', () => {
    // FoesBehind puts the fought enemy in a place of its own: the growl at it has no arrow.
    const told = [9, 7];
    expect(edgeArrowFor(7, null, false, told, () => true)).toBe(true);
    // Its arrow faded out (none drawn in that place): the growl's arrow shows again.
    expect(edgeArrowFor(7, null, false, told, (place) => place === 0)).toBe(false);
  });

  it('then the sign draws the words only', () => {
    const figure = { x: 200, top: 300, bottom: 420 };
    const safe = { left: 12, top: 12, right: 378, bottom: 652 };
    const words = { width: 120, height: 40 };
    // CrewGrowlSign passes no angle while an edge arrow shows the threat.
    const layout = placeSign(figure, null, words, [], safe);
    expect(layout.arrow).toBeNull();
    expect(layout.words).toBeDefined();
  });
});
