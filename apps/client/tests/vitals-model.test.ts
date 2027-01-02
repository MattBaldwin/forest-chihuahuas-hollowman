import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { gameStore, publishEvents, resetGameState, type HitView } from '../src/state/game-store';
import {
  FADE_AFTER_MS,
  HIT_MS,
  shownHealth,
  hitSlashPath,
  hitRingPath,
  HIT_SLASH_LENGTH,
  HIT_RING,
  hitBearing,
  hitSide,
  LOST_MS,
  LOW_FRACTION,
  ringAbove,
  ringBelow,
  RING_CARD_GAP,
  vitalsView,
  type VitalsInput,
} from '../src/ui/screens/vitals/vitals-model';

const base: VitalsInput = {
  health: 100,
  healthMax: 100,
  stamina: 100,
  staminaMax: 100,
  exhausted: false,
  inFight: false,
  lastHit: null,
  now: 10_000,
};
const hit = (over: Partial<HitView> = {}): HitView => ({
  seq: 1,
  amount: 12,
  health: 70,
  blocked: false,
  at: 10_000,
  source: { x: 0, z: -2 },
  ...over,
});

describe('vitals view (#337)', () => {
  it('fades out at full health, rested, out of a fight and with no recent hit', () => {
    expect(vitalsView(base).shown).toBe(false);
    expect(vitalsView({ ...base, health: 99 }).shown).toBe(true);
    expect(vitalsView({ ...base, inFight: true }).shown).toBe(true);
    expect(vitalsView({ ...base, stamina: 60 }).shown).toBe(true);
    // A hit healed straight back still holds the card a moment.
    const healed = { ...base, lastHit: hit({ health: 100 }) };
    expect(vitalsView({ ...healed, now: 10_000 + FADE_AFTER_MS - 1 }).shown).toBe(true);
    expect(vitalsView({ ...healed, now: 10_000 + FADE_AFTER_MS }).shown).toBe(false);
  });

  it('shows what a hit took, after the fill, for a moment', () => {
    const v = vitalsView({ ...base, health: 70, lastHit: hit(), now: 10_200 });
    expect(v.health).toBe(70);
    expect(v.fraction).toBeCloseTo(0.7);
    expect(v.lost).toEqual({ amount: 12, from: 0.82, to: 0.7 });
    expect(vitalsView({ ...base, health: 70, lastHit: hit(), now: 10_000 + LOST_MS }).lost).toBe(
      null,
    );
    // A blow that did nothing shows no loss.
    expect(vitalsView({ ...base, lastHit: hit({ amount: 0 }) }).lost).toBe(null);
  });

  it('reads health as whole points and never below zero', () => {
    // Rounded down since #296 round 12 final review (a hit off 100 must move the number).
    expect(vitalsView({ ...base, health: 41.2 }).health).toBe(41);
    expect(vitalsView({ ...base, health: -3 }).health).toBe(0);
    expect(vitalsView({ ...base, health: -3 }).fraction).toBe(0);
  });

  it('is low at or under the low share, and not once defeated', () => {
    expect(vitalsView({ ...base, health: LOW_FRACTION * 100 }).low).toBe(true);
    expect(vitalsView({ ...base, health: LOW_FRACTION * 100 + 1 }).low).toBe(false);
    expect(vitalsView({ ...base, health: 0 }).low).toBe(false);
  });

  it('shows stamina only while it moves, and says when the player is too tired', () => {
    expect(vitalsView(base).stamina).toBe(null);
    expect(vitalsView({ ...base, stamina: 99.8 }).stamina).toBe(null);
    expect(vitalsView({ ...base, stamina: 40 }).stamina).toEqual({ fraction: 0.4, tired: false });
    expect(vitalsView({ ...base, stamina: 0, exhausted: true }).stamina).toEqual({
      fraction: 0,
      tired: true,
    });
    // Before the stats sync there is no maximum: nothing to draw unless too tired.
    expect(vitalsView({ ...base, staminaMax: null, stamina: 5 }).stamina).toBe(null);
  });
});

describe('hit direction (#337)', () => {
  // Sim convention: yaw 0 looks down -Z; yaw grows turning left.
  const me = { x: 0, z: 0, yaw: 0 };
  it('reads ahead, right, behind and left on screen', () => {
    expect(hitBearing(me, { x: 0, z: -3 })).toBeCloseTo(0);
    expect(hitBearing(me, { x: 3, z: 0 })).toBeCloseTo(90);
    expect(Math.abs(hitBearing(me, { x: 0, z: 3 }))).toBeCloseTo(180);
    expect(hitBearing(me, { x: -3, z: 0 })).toBeCloseTo(-90);
    expect(hitSide(hitBearing(me, { x: 0, z: 3 }))).toBe('BEHIND');
    expect(hitSide(hitBearing(me, { x: 2, z: -2 }))).toBe('FRONT');
    expect(hitSide(hitBearing(me, { x: 3, z: 0.5 }))).toBe('RIGHT');
    expect(hitSide(hitBearing(me, { x: -3, z: 0.5 }))).toBe('LEFT');
  });

  it('turns with the camera', () => {
    // Turned a quarter left (now looking down -X), an attacker at -Z is on the right.
    expect(hitBearing({ x: 0, z: 0, yaw: Math.PI / 2 }, { x: 0, z: -3 })).toBeCloseTo(90);
  });
});

describe('the hit mark never crosses the player (#337)', () => {
  const pts = (d: string) =>
    [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m): [number, number] => [
      Number(m[1]),
      Number(m[2]),
    ]);

  it('bends above the head upright, and under the feet sideways', () => {
    // Upright (390×844): aim at 362, the player drawn 441..659.
    const up = ringBelow(362, { top: 441, bottom: 659 }, 844 - 34 - 22);
    expect(up).toBe(67);
    // Sideways (844×390): the head level with the aim point (195), feet at 345.
    const side = ringBelow(195, { top: 180, bottom: 345 }, 390 - 21 - 22);
    expect(side).toBe(152); // the safe area's floor, under the feet
    expect(ringBelow(195, { top: 180, bottom: 330 }, 390 - 21 - 22)).toBe(149);
    expect(ringBelow(195, null, 800)).toBe(HIT_RING);
  });

  it('draws behind hits clear of the player box, ahead ones on the plain ring', () => {
    const player = { left: 123, top: 441, right: 193, bottom: 659 };
    const below = ringBelow(362, player, 844 - 34 - 22);
    for (const [x, y] of pts(hitSlashPath(180, 195, 362, below, player))) {
      const inside = x > player.left && x < player.right && y > player.top && y < player.bottom;
      expect(inside, `${x},${y}`).toBe(false);
      expect(y).toBeGreaterThan(362);
    }
    // Ahead: on the ring above the aim point, straight up.
    for (const [x] of pts(hitSlashPath(0, 195, 362, below)))
      expect(Math.abs(x - 195)).toBeLessThanOrEqual(6);
  });

  it('is a short slash pointing out to where the blow came from, not along the ring', () => {
    // From the right (90): the point is the right-most point, level with the aim point.
    const right = pts(hitSlashPath(90, 195, 362, HIT_RING));
    const tip = right.reduce((a, b) => (b[0] > a[0] ? b : a));
    expect(tip[1]).toBeCloseTo(362, 0);
    expect(tip[0]).toBeGreaterThan(195 + HIT_RING);
    // Short: across its line it is only its width, not an arc's span round the ring.
    const ys = right.map(([, y]) => y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(12.5);
    const xs = right.map(([x]) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(HIT_SLASH_LENGTH, 0);
    // Tapered: wide at the inner end, a point at the outer.
    const inner = right.filter(([x]) => x < 195 + HIT_RING - HIT_SLASH_LENGTH / 2 + 1);
    expect(inner).toHaveLength(2);
    expect(Math.abs(inner[0]![1] - inner[1]![1])).toBeGreaterThan(8);
  });

  it('with no room round the player, turns to the nearest clear place rather than draw over the body', () => {
    // Sideways with the feet below the safe floor: the ring under them would cross the legs.
    const player = { left: 367, top: 180, right: 445, bottom: 362 };
    const below = ringBelow(195, player, 390 - 21 - 22);
    const slash = hitSlashPath(170, 422, 195, below, player, HIT_RING, [], {
      width: 844,
      height: 390,
    });
    expect(slash).not.toBe('');
    for (const [x, y] of pts(slash)) {
      const inside = x > player.left - 6 && x < player.right + 6 && y > player.top - 6;
      expect(inside, `${x},${y}`).toBe(false);
    }
    // Straight down through a body that covers the whole screen, with nowhere to slide to: still
    // drawn, on its bearing (#397: a hit always shows its direction).
    const tall = { left: -100, top: -100, right: 2000, bottom: 2000 };
    const covered = pts(hitSlashPath(180, 422, 195, below, tall));
    expect(covered.length).toBeGreaterThan(0);
    const tip = covered.reduce((a, b) => (b[1] > a[1] ? b : a));
    expect(tip[0]).toBeCloseTo(422, 0);
  });
});

describe('the ring the hit mark sits on (#296 round 8)', () => {
  const pts = (d: string) =>
    [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m): [number, number] => [
      Number(m[1]),
      Number(m[2]),
    ]);

  it('runs round the aim point at the ring, through the slash, and breaks round the player', () => {
    // From the right: an arc at the ring's radius, centred level with the aim point.
    const arc = pts(hitRingPath(90, 195, 362, HIT_RING));
    for (const [x, y] of arc) expect(Math.hypot(x - 195, y - 362)).toBeCloseTo(HIT_RING, 0);
    expect(Math.min(...arc.map(([, y]) => y))).toBeLessThan(362 - 60);
    expect(Math.max(...arc.map(([, y]) => y))).toBeGreaterThan(362 + 60);
    // Behind, upright: the arc keeps off the player's box, in pieces where it must.
    const player = { left: 123, top: 441, right: 193, bottom: 659 };
    const below = ringBelow(362, player, 844 - 34 - 22);
    const behind = hitRingPath(180, 195, 362, below, player);
    for (const [x, y] of pts(behind)) {
      const inside = x > player.left && x < player.right && y > player.top && y < player.bottom;
      expect(inside, `${x},${y}`).toBe(false);
    }
    // The slash sits on it: its middle is at the ring's radius.
    const slash = pts(hitSlashPath(90, 195, 362, HIT_RING));
    const xs = slash.map(([x]) => x);
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(195 + HIT_RING, 0);
  });
});

describe('the store keeps the newest hit and tiredness (#337)', () => {
  afterEach(() => resetGameState());

  it('records a hit on the local player with where its source stood', () => {
    gameStore.setState({
      localEntityId: 1,
      entities: {
        1: { id: 1, kind: 'PLAYER', transform: { x: 0, y: 0, z: 0, yaw: 0 } },
        7: { id: 7, kind: 'ENEMY', transform: { x: 4, y: 0, z: -1, yaw: 0 } },
      },
    } as never);
    publishEvents([
      { type: 'ENTITY_DAMAGED', tick: 5, entityId: 1, sourceId: 7, amount: 9, health: 91 },
      // A hit on someone else is not mine.
      { type: 'ENTITY_DAMAGED', tick: 5, entityId: 7, sourceId: 1, amount: 4, health: 20 },
    ]);
    const h = gameStore.getState().lastHit!;
    expect(h).toMatchObject({ seq: 1, amount: 9, health: 91, blocked: false });
    expect(h.source).toEqual({ x: 4, z: -1 });
    publishEvents([
      { type: 'ENTITY_DAMAGED', tick: 6, entityId: 1, sourceId: null, amount: 9, blocked: true },
    ]);
    expect(gameStore.getState().lastHit).toMatchObject({ seq: 2, source: null, blocked: true });
  });

  it('follows EXHAUSTION_CHANGED', () => {
    gameStore.setState({ localEntityId: 1 });
    publishEvents([
      { type: 'EXHAUSTION_CHANGED', tick: 1, entityId: 1, exhausted: true, audience: 'me' },
    ]);
    expect(gameStore.getState().exhausted).toBe(true);
    publishEvents([
      { type: 'EXHAUSTION_CHANGED', tick: 9, entityId: 1, exhausted: false, audience: 'me' },
    ]);
    expect(gameStore.getState().exhausted).toBe(false);
  });
});

describe('low-health rim (#337 review)', () => {
  const read = (path: string) =>
    readFileSync(fileURLToPath(new URL(`../src/${path}`, import.meta.url)), 'utf8');

  it('darkens the very edge by at most 24%, and leaves the middle two thirds clear', () => {
    const css = read('ui/screens/vitals/VitalsHud.module.css');
    const rule = css.slice(css.indexOf('.lowEdge {'), css.indexOf('}', css.indexOf('.lowEdge {')));
    const alphas = [...rule.matchAll(/\/ (\d+)%\)/g)].map((m) => Number(m[1]));
    expect(alphas.length).toBeGreaterThan(0);
    expect(Math.max(...alphas)).toBeLessThanOrEqual(24);
    const clear = /transparent (\d+)%/.exec(rule);
    expect(Number(clear?.[1])).toBeGreaterThanOrEqual(66);
  });

  it('is drawn under the touch controls, so the buttons keep their contrast', () => {
    const hud = read('ui/screens/GameHud.tsx');
    expect(hud.indexOf('<LowHealthEdge')).toBeGreaterThan(-1);
    expect(hud.indexOf('<LowHealthEdge')).toBeLessThan(hud.indexOf('<TouchControls'));
  });
});

describe('the hit mark as a cut wedge (#296 round 6)', () => {
  it('is square at the inner end, straight to the point, with knife nicks on both sides', () => {
    const d = hitSlashPath(90, 195, 362, HIT_RING);
    const p = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1]!, +m[2]!] as const);
    expect(d.match(/M/g)).toHaveLength(1);
    // From the right, the wedge runs along y = 362: points above it (near side) and below (far).
    const inward = (side: number) =>
      p.filter(([x, y]) => {
        const t = (x - (195 + HIT_RING - HIT_SLASH_LENGTH / 2)) / HIT_SLASH_LENGTH;
        const edge = 6 * (1 - t);
        return t > 0.05 && t < 0.95 && side * (y - 362) > 0 && Math.abs(y - 362) < edge - 1;
      }).length;
    expect(inward(-1)).toBe(2);
    expect(inward(1)).toBe(1);
  });
});

describe('the shown health number (#296 round 12 final review)', () => {
  it('moves with every hit: rounded down, never 0 while alive, and "−N" is what it dropped by', () => {
    expect(shownHealth(100)).toBe(100);
    expect(shownHealth(99.6)).toBe(99);
    expect(shownHealth(99.999999)).toBe(100);
    expect(shownHealth(0.4)).toBe(1);
    expect(shownHealth(0)).toBe(0);
    const at = (health: number, amount: number) =>
      vitalsView({ ...base, health, lastHit: hit({ amount, health }) });
    // 100 to 99.4: the number shows 99 and the card is awake (rounded up it read 100, "full").
    expect(at(99.4, 0.6).health).toBe(99);
    expect(at(99.4, 0.6).lost?.amount).toBe(1);
    expect(at(99.4, 0.6).shown).toBe(true);
    // 100 to 98.6: the number drops by 2, and so does "−N".
    expect(at(98.6, 1.4).lost?.amount).toBe(2);
  });
});

describe('the hit mark lasts long enough to see (#397 review of the fight films)', () => {
  it('stays whole for at least 12 frames at 30 a second, read from the stylesheet', () => {
    const css = readFileSync(
      new URL('../src/ui/screens/vitals/VitalsHud.module.css', import.meta.url),
      'utf8',
    );
    const fade = /@keyframes hit-fade \{\s*0%,\s*(\d+)%\s*\{\s*opacity: 1;/.exec(css);
    expect(fade, 'hit-fade holds opacity 1 up to a stop').not.toBeNull();
    const whole = (HIT_MS * Number(fade![1])) / 100;
    expect(whole).toBeGreaterThanOrEqual((12 * 1000) / 30);
  });
});

describe('the hit ring under the cards at the top (#397 review of the fight films)', () => {
  // Desktop 1100 × 650: the menu and pack buttons under the clock, the aim point under them.
  const buttons = { left: 369, top: 96, right: 616, bottom: 145 };

  it('stops the slash a gap under the lowest card over it', () => {
    const above = ringAbove(550, 260, [buttons]);
    expect(above).toBe(260 - 145 - HIT_SLASH_LENGTH / 2 - RING_CARD_GAP);
    // Straight up, the slash's point is that gap under the card.
    const top = Math.min(
      ...hitSlashPath(0, 550, 260, HIT_RING, null, above)
        .match(/-?\d+\.\d/g)!
        .filter((_, i) => i % 2 === 1)
        .map(Number),
    );
    expect(top).toBeGreaterThanOrEqual(buttons.bottom + RING_CARD_GAP - 0.1);
  });

  it('is whole with no card over it, and never under half its size', () => {
    expect(ringAbove(550, 300, [])).toBe(HIT_RING);
    // A card beside the ring, not over it.
    expect(ringAbove(550, 300, [{ left: 900, top: 0, right: 1000, bottom: 280 }])).toBe(HIT_RING);
    // A card below the aim point does not count.
    expect(ringAbove(550, 300, [{ left: 500, top: 320, right: 600, bottom: 400 }])).toBe(HIT_RING);
    expect(ringAbove(550, 160, [buttons])).toBe(HIT_RING / 2);
  });

  it('keeps the ring arc under the card too', () => {
    const above = ringAbove(550, 260, [buttons]);
    const ys = hitRingPath(0, 550, 260, HIT_RING, null, above)
      .match(/-?\d+\.\d/g)!
      .filter((_, i) => i % 2 === 1)
      .map(Number);
    expect(Math.min(...ys)).toBeGreaterThan(buttons.bottom);
  });

  it('turns the slash and breaks the arc off a card the ring cannot shrink under', () => {
    // A small desktop window: the aim point 35 px under the buttons (seen in the spar e2e).
    const cards = [buttons];
    const above = ringAbove(320, 180, cards);
    expect(above).toBe(HIT_RING / 2);
    const points = (d: string) => {
      const n = d.match(/-?\d+\.\d/g)!.map(Number);
      return n.flatMap((v, i) => (i % 2 === 0 ? [[v, n[i + 1]!] as const] : []));
    };
    const on = ([x, y]: readonly [number, number]) =>
      x > buttons.left - 2 &&
      x < buttons.right + 2 &&
      y > buttons.top - 2 &&
      y < buttons.bottom + 2;
    const slash = hitSlashPath(45, 320, 180, HIT_RING, null, above, cards);
    expect(slash).not.toBe('');
    expect(points(slash).some(on)).toBe(false);
    expect(points(hitRingPath(45, 320, 180, HIT_RING, null, above, cards)).some(on)).toBe(false);
  });
});

describe('a hit always shows its direction (#397)', () => {
  // Layouts read from the game on the sparring ground (aim point, ring depths, the player's box,
  // the HUD's cards), at the e2e's 640 × 360, a 1280 × 720 window and an iPhone 13 both ways.
  type R = { left: number; top: number; right: number; bottom: number };
  const box = (l: number, t: number, r: number, b: number): R => ({
    left: l,
    top: t,
    right: r,
    bottom: b,
  });
  const layouts = [
    {
      name: '640 × 360',
      w: 640,
      h: 360,
      cx: 320,
      cy: 180,
      below: 158,
      player: box(240, 166, 295, 325),
      cards: [box(24, 24, 220, 66), box(464, 24, 616, 88), box(369, 96, 616, 145)],
    },
    {
      name: '1280 × 720',
      w: 1280,
      h: 720,
      cx: 640,
      cy: 360,
      below: 304,
      player: box(481, 333, 591, 650),
      cards: [box(24, 24, 220, 66), box(1104, 24, 1256, 88), box(1009, 96, 1256, 145)],
    },
    {
      name: 'iPhone 13 upright',
      w: 390,
      h: 664,
      cx: 195,
      cy: 286,
      below: 49,
      player: box(138, 347, 193, 519),
      cards: [box(24, 24, 212, 66), box(222, 24, 366, 86), box(222, 94, 366, 138)],
    },
    {
      name: 'iPhone 13 sideways',
      w: 750,
      h: 340,
      cx: 375,
      cy: 171,
      below: 149,
      player: box(299, 158, 352, 309),
      cards: [box(24, 24, 212, 66), box(582, 24, 726, 86), box(582, 94, 726, 138)],
    },
  ];
  // A fight pose: arms and weapon out, so the box is half as wide again each side, a little taller.
  const fight = (p: R): R => {
    const half = (p.right - p.left) / 2;
    return box(p.left - half, p.top - 12, p.right + half, p.bottom);
  };
  const points = (d: string) => {
    const n = d.match(/-?\d+\.\d/g)!.map(Number);
    return n.flatMap((v, i) => (i % 2 === 0 ? [[v, n[i + 1]!] as const] : []));
  };
  const hits = (p: readonly [number, number], o: R) =>
    p[0] > o.left - 6 && p[0] < o.right + 6 && p[1] > o.top - 6 && p[1] < o.bottom + 6;

  for (const l of layouts)
    for (const [pose, player] of [
      ['standing', l.player],
      ['fight pose', fight(l.player)],
    ] as const)
      it(`${l.name}, ${pose}: every one of 36 directions is drawn, on screen, clear of the player and the cards`, () => {
        const above = ringAbove(l.cx, l.cy, l.cards);
        const off: number[] = [];
        for (let deg = -180; deg < 180; deg += 10) {
          const d = hitSlashPath(deg, l.cx, l.cy, l.below, player, above, l.cards, {
            width: l.w,
            height: l.h,
          });
          const pts = points(d);
          expect(pts.length, `${deg}°`).toBeGreaterThan(0);
          for (const p of pts) {
            expect(p[0] >= 0 && p[0] <= l.w && p[1] >= 0 && p[1] <= l.h, `${deg}° ${p}`).toBe(true);
            expect(
              [player, ...l.cards].some((o) => hits(p, o)),
              `${deg}° ${p}`,
            ).toBe(false);
          }
          // How far round it went: the bearing of its point, clockwise from up.
          const tip = pts.reduce((a, b) =>
            Math.hypot(b[0] - l.cx, b[1] - l.cy) > Math.hypot(a[0] - l.cx, a[1] - l.cy) ? b : a,
          );
          const drawn = (Math.atan2(tip[0] - l.cx, -(tip[1] - l.cy)) * 180) / Math.PI;
          off.push(Math.abs(((drawn - deg + 540) % 360) - 180));
        }
        // Most go on their own bearing; none further round than the model allows.
        expect(Math.max(...off)).toBeLessThanOrEqual(90 + 1);
        expect(off.filter((o) => o <= 40 + 1).length).toBeGreaterThanOrEqual(30);
      });
});
