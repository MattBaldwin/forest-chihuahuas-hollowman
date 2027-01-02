import { describe, expect, it } from 'vitest';
import { buildNodeGeometry } from '../src/scenes/gathering/node-geometry';
import { drawnShape } from '../src/scenes/gathering/drawn-shape';
import { gameContent } from '../src/content';
import { ResourceNodeType } from '@fch/content';
import {
  AIM_CLEAR,
  placeTag,
  playerOutline,
  tipOnBody,
  tagTip,
  TAG_GAPS,
  TAIL_HALF,
  TAIL_MAX,
  TIP_OUT,
  ringGap,
  tagObstacles,
  tagPath,
  type TagLayout,
} from '../src/camera/tag-place';

/*
 * The interact name tag (#296 round 3): tied to its object, 12 to 20 pt above its drawn outline,
 * clear of the crosshair, the player, the path ahead upright and the touch buttons.
 */

const SIZE = { width: 110, height: 28 };
const side: TagLayout = { width: 844, height: 390, crosshairY: 160, portrait: false, touch: true };
const up: TagLayout = {
  width: 390,
  height: 844,
  crosshairY: 330,
  portrait: true,
  touch: true,
  player: { left: 170, top: 440, right: 220, bottom: 600 },
};
const overlaps = (
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const box = (s: { left: number; top: number; width: number; height: number }) => ({
  left: s.left,
  top: s.top,
  right: s.left + s.width,
  bottom: s.top + s.height,
});

describe('the tag sits on its object', () => {
  it('12 to 20 pt above the drawn top, centred, with a short tail', () => {
    const target = { left: 560, top: 250, right: 660, bottom: 320 };
    const s = placeTag(target, side, SIZE)!;
    expect(s.kind).toBe('ABOVE');
    const gap = target.top - (s.top + s.height);
    expect(gap).toBeGreaterThanOrEqual(12);
    expect(gap).toBeLessThanOrEqual(20);
    expect(gap).toBe(TAG_GAPS[0]);
    expect(s.left + s.width / 2).toBeCloseTo(610);
    expect(s.pointer).toBe('TAIL');
  });

  it('never covers the crosshair: it slides aside, its tail still on the object', () => {
    // A pile right under the crosshair (sideways, the review's 1266,585 at 2x).
    const target = { left: 380, top: 200, right: 460, bottom: 260 };
    const s = placeTag(target, side, SIZE)!;
    const aim = {
      left: 422 - AIM_CLEAR,
      top: 160 - AIM_CLEAR,
      right: 422 + AIM_CLEAR,
      bottom: 160 + AIM_CLEAR,
    };
    expect(overlaps(box(s), aim)).toBe(false);
    expect(['SHIFTED', 'BESIDE_RIGHT', 'BESIDE_LEFT', 'BELOW']).toContain(s.kind);
    // Still at the same height above it when only slid, the object's middle still under it.
    if (s.kind === 'SHIFTED') {
      expect(target.top - (s.top + s.height)).toBe(TAG_GAPS[0]);
      expect(420).toBeGreaterThanOrEqual(s.left + 12);
      expect(420).toBeLessThanOrEqual(s.left + s.width - 12);
    }
    expect(s.pointer).toBe('TAIL');
  });

  it('upright, keeps off the player and the path ahead (#273)', () => {
    // A pile beside the path just ahead of the player: the tag slides out of the lane, its height
    // above the object kept.
    const target = { left: 230, top: 400, right: 330, bottom: 445 };
    const s = placeTag(target, up, SIZE)!;
    for (const o of tagObstacles(target, up)) expect(overlaps(box(s), o)).toBe(false);
    expect(['ABOVE', 'SHIFTED']).toContain(s.kind);
    expect(target.top - (s.top + s.height)).toBeGreaterThanOrEqual(12);
  });

  it('#296 round 4: a pile right ahead of the player: never a tag across them or their path', () => {
    // Above is the path, below is the player. #397 blind review of 6b8eaa8b: the player is their
    // drawn outline + 8 device px (and the path the column over their head), so the spot beside
    // the pile is open; the tip ends at the pile, not on the player.
    const target = { left: 160, top: 400, right: 230, bottom: 445 };
    const s = placeTag(target, up, SIZE);
    if (s) {
      for (const b of playerOutline(up.player!)) expect(overlaps(box(s), b)).toBe(false);
      const [head] = playerOutline(up.player!);
      expect(overlaps(box(s), { ...head, top: up.crosshairY, bottom: up.player!.top })).toBe(false);
      expect(tipOnBody(s, up.player)).toBe(false);
    }
  });

  it('#397 blind review of 6b8eaa8b, 32 upright: over the log beside his head, tip on the log', () => {
    // Device px / 3: his arm to 189, LIGHT from 304, the log's top edge at y 477 around x 247.
    const player = { left: 128, top: 455, right: 189, bottom: 640 };
    const ring = { x: 298, y: 539, rx: 168, ry: 72 };
    const lay: TagLayout = {
      ...up,
      crosshairY: 300,
      player,
      ring,
      keepClear: [{ left: 305, top: 465, right: 351, bottom: 511 }],
    };
    const s = placeTag({ left: 140, top: 410, right: 466, bottom: 600 }, lay, {
      width: 108.7,
      height: 62,
    })!;
    expect(s).not.toBeNull();
    expect(tipOnBody(s, player)).toBe(false);
    for (const b of playerOutline(player)) expect(overlaps(box(s), b)).toBe(false);
    // Above the log, not beside the player.
    expect(s.top + s.height).toBeLessThanOrEqual(ring.y - ring.ry);
    expect(s.left).toBeGreaterThan(player.right - 20);
  });

  it('#397 full set, 16 sideways: a small thing just over its ring line: the tip ends at the ring', () => {
    // Three marshmallows whose drawn box rises 9 px over the far line of their ring.
    const ring = { x: 432, y: 296, rx: 28, ry: 11 };
    const lay: TagLayout = {
      width: 844,
      height: 390,
      crosshairY: 195,
      portrait: false,
      touch: true,
      ring,
    };
    const s = placeTag({ left: 420, top: 276, right: 444, bottom: 300 }, lay, SIZE)!;
    expect(s.kind).toBe('ABOVE');
    const tip = tagTip(s);
    const line = ring.y - ring.ry;
    expect(line - tip.y).toBeGreaterThanOrEqual(TIP_OUT[0] - 0.5);
    expect(line - tip.y).toBeLessThanOrEqual(TIP_OUT[1] + 0.5);
  });

  it('tagTip is where tagPath draws the tip, every side', () => {
    const base = {
      kind: 'ABOVE' as const,
      left: 100,
      top: 100,
      width: 108,
      height: 40,
      pointer: 'TAIL' as const,
    };
    for (const [aimX, aimY] of [
      [150, 300],
      [60, 20],
      [400, 120],
      [20, 130],
      [230, 180],
    ] as const) {
      const s = { ...base, aimX, aimY };
      const out = (x: number, y: number) =>
        Math.max(s.left - x, x - (s.left + s.width), s.top - y, y - (s.top + s.height));
      const far = [...tagPath(s).matchAll(/L(-?[\d.]+) (-?[\d.]+)/g)]
        .map((m) => [+m[1]!, +m[2]!] as const)
        .reduce((a, c) => (out(c[0], c[1]) > out(a[0], a[1]) ? c : a));
      const t = tagTip(s);
      expect(t.x).toBeCloseTo(far[0], 0);
      expect(t.y).toBeCloseTo(far[1], 0);
    }
  });

  it('a tip that would end on the player (the ring there behind them) is never used', () => {
    const player = { left: 128, top: 455, right: 189, bottom: 640 };
    const at = (aimX: number) =>
      tipOnBody(
        {
          kind: 'BESIDE_LEFT',
          left: 10,
          top: 520,
          width: 108,
          height: 40,
          aimX,
          aimY: 540,
          pointer: 'TAIL',
        },
        player,
      );
    // Pointing right into his side: the tip ends just outside his outline.
    expect(at(300)).toBe(true);
    // A tag well clear to the left of him, pointing at a thing left of him: fine.
    expect(
      tipOnBody(
        {
          kind: 'ABOVE',
          left: 10,
          top: 300,
          width: 108,
          height: 40,
          aimX: 60,
          aimY: 380,
          pointer: 'TAIL',
        },
        player,
      ),
    ).toBe(false);
  });

  it('#296 round 4 review frame: upright with real insets, armed, the pile right of the player', () => {
    // r3-up-safe.jpg (2x): the player, the pile, LIGHT and GATHER as drawn there, in points.
    const layout: TagLayout = {
      ...up,
      crosshairY: 363,
      player: { left: 128, top: 457, right: 188, bottom: 645 },
      keepClear: [
        { left: 306, top: 480, right: 357, bottom: 530 },
        { left: 243, top: 575, right: 303, bottom: 635 },
      ],
    };
    const target = { left: 190, top: 515, right: 310, bottom: 587 };
    const s = placeTag(target, layout, { width: 92, height: 28 })!;
    // The free spot the reviewer saw right above the pile (415-598, 940-997 at 2x).
    expect(s.kind).toBe('ABOVE');
    expect(s.left).toBeGreaterThanOrEqual(192);
    expect(s.top + s.height).toBeLessThanOrEqual(target.top - 12);
  });

  it('never draws a pointer longer than the small tail, whatever the spot', () => {
    const targets = [
      { left: 560, top: 250, right: 660, bottom: 320 },
      { left: 380, top: 200, right: 460, bottom: 260 },
      { left: 700, top: 300, right: 780, bottom: 350 },
      { left: 10, top: 30, right: 120, bottom: 90 },
    ];
    for (const t of targets) {
      const s = placeTag(t, side, SIZE);
      if (!s) continue;
      expect(s.pointer).toBe('TAIL');
      const nums = tagPath(s)
        .match(/-?\d+(\.\d+)?/g)!
        .map(Number);
      for (let i = 0; i < nums.length; i += 2) {
        const x = nums[i]!;
        const y = nums[i + 1]!;
        const out = Math.max(
          s.left - x,
          x - (s.left + s.width),
          s.top - y,
          y - (s.top + s.height),
          0,
        );
        expect(out).toBeLessThanOrEqual(TAIL_MAX);
      }
    }
  });

  it('keeps clear of the touch buttons', () => {
    const keepClear = [{ left: 700, top: 220, right: 790, bottom: 310 }];
    const target = { left: 700, top: 300, right: 780, bottom: 350 };
    const s = placeTag(target, { ...side, keepClear }, SIZE)!;
    expect(overlaps(box(s), { left: 692, top: 212, right: 798, bottom: 318 })).toBe(false);
  });

  it('keeps its place while that is clear, and moves only when it would cover something', () => {
    const target = { left: 380, top: 200, right: 460, bottom: 260 };
    const first = placeTag(target, side, SIZE)!;
    expect(first.kind).not.toBe('ABOVE');
    const again = placeTag({ ...target, left: 381, right: 461 }, side, SIZE, first.kind)!;
    expect(again.kind).toBe(first.kind);
    // Above is clear here, but its own place still is too: it stays (the supervisor: running
    // past, "Cooler" changed place three times in half a second).
    const moved = { left: 560, top: 250, right: 660, bottom: 320 };
    expect(placeTag(moved, side, SIZE)!.kind).toBe('ABOVE');
    const kept = placeTag(moved, side, SIZE, first.kind)!;
    expect(kept.kind).toBe(first.kind);
    // A button where it stands: now it moves, and covers nothing.
    const button = {
      left: kept.left - 4,
      top: kept.top - 4,
      right: kept.left + 40,
      bottom: kept.top + 40,
    };
    const pushed = placeTag(moved, { ...side, keepClear: [button] }, SIZE, first.kind)!;
    expect(pushed.kind).not.toBe(first.kind);
    expect(overlaps(box(pushed), button)).toBe(false);
  });

  it('#296 round 4 review: stays inside the safe area (sideways, home indicator under the feet)', () => {
    // The capture's frame: a stack at the player's feet, low on a sideways phone with the real
    // insets; the tag used to sit over the home indicator.
    const safe = { top: 0, right: 47, bottom: 21, left: 47 };
    const layout: TagLayout = {
      ...side,
      safe,
      player: { left: 345, top: 200, right: 395, bottom: 368 },
    };
    const target = { left: 330, top: 352, right: 400, bottom: 380 };
    // Without the insets (the old behaviour) the tag lands beside it, over the home indicator.
    const bare = placeTag(target, { ...layout, safe: undefined }, { width: 64, height: 28 });
    expect(bare).not.toBeNull();
    expect(bare!.top + bare!.height).toBeGreaterThan(390 - 21);
    // With them there is no clear spot that close: no tag (Use names it), never one in the inset.
    const spot = placeTag(target, layout, { width: 64, height: 28 });
    if (spot) {
      expect(spot.top + spot.height).toBeLessThanOrEqual(390 - 21 - 8 + 0.5);
      expect(spot.left).toBeGreaterThanOrEqual(47 + 8 - 0.5);
      expect(spot.left + spot.width).toBeLessThanOrEqual(844 - 47 - 8 + 0.5);
    } else expect(spot).toBeNull();
  });

  it('is gone with nothing on screen', () => {
    expect(placeTag(null, side, SIZE)).toBeNull();
    expect(placeTag({ left: -200, top: 10, right: -100, bottom: 50 }, side, SIZE)).toBeNull();
  });

  it('draws the box and its pointer as one closed outline', () => {
    const s = placeTag({ left: 560, top: 250, right: 660, bottom: 320 }, side, SIZE)!;
    const d = tagPath(s);
    expect(d.match(/M/g)).toHaveLength(1);
    expect(d.trim().endsWith('Z')).toBe(true);
    // Beside the object, the tail leaves from that side and stops short of it.
    const beside = tagPath({ ...s, aimX: s.left + s.width + 60, aimY: s.top + 10 });
    expect(beside.match(/M/g)).toHaveLength(1);
    expect(beside).toContain(`${s.left + s.width + TAIL_MAX - 2} `);
  });
});

describe("the tag measures the model's drawn outline (#296 round 3)", () => {
  it('a low pile is lower than the old cylinder guess', () => {
    const def = gameContent().require(ResourceNodeType, 'resource-node.deadfall-pile');
    const shape = drawnShape(buildNodeGeometry(def));
    expect(shape.height).toBeGreaterThan(0.1);
    // The old bounds were 0.7 × the size; the pile as drawn is well under that.
    expect(shape.height).toBeLessThan(0.7);
    expect(shape.radius).toBeGreaterThan(0.1);
    expect(shape.radius).toBeLessThan(0.7);
    expect(shape.points.length % 3).toBe(0);
  });
});

describe("the tail points at the item's ring (#296 round 6 review)", () => {
  // A pickup low on the left, with the spot above it taken (by a touch button): the tag goes
  // beside it. Its ring is drawn on the ground at the item's foot.
  const target = { left: 380, top: 330, right: 420, bottom: 372 };
  const ring = { x: 400, y: 368 };
  const crowded: TagLayout = {
    ...side,
    keepClear: [{ left: 300, top: 220, right: 520, bottom: 320 }],
    ring,
  };

  it('beside the item, the tag aims at the ring and sits level with it if it can', () => {
    const s = placeTag(target, crowded, SIZE)!;
    expect(['BESIDE_RIGHT', 'BESIDE_LEFT']).toContain(s.kind);
    expect([s.aimX, s.aimY]).toEqual([ring.x, ring.y]);
    // The ring's height is inside the tag's, or as near as the object's foot allows.
    expect(s.top + s.height / 2).toBeCloseTo(
      Math.min(target.bottom - SIZE.height / 2, ring.y - SIZE.height / 2) + SIZE.height / 2,
      5,
    );
  });

  it("the tail's tip leans toward the ring, never further than the short tail", () => {
    // A tag left of the item, level with it but past where the tail's root can sit (the box's
    // corner keeps the root 12 px up): the tip leans down toward the ring.
    const s = {
      kind: 'BESIDE_LEFT' as const,
      left: 260,
      top: 330,
      width: 110,
      height: 28,
      aimX: ring.x,
      aimY: 352,
      pointer: 'TAIL' as const,
    };
    const pts = [...tagPath(s).matchAll(/L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1]!, +m[2]!]);
    const tip = pts.reduce((a, b) => (b[0]! > a[0]! ? b : a)); // the right-most point
    expect(tip[0]).toBeGreaterThan(370);
    expect(tip[0]! - 370).toBeLessThanOrEqual(TAIL_MAX);
    const root = 330 + 28 - 6 - TAIL_HALF; // the lowest the root can sit
    expect(tip[1]).toBe(Math.min(352, root + TAIL_MAX - 2)); // toward the ring, by the reach
    expect(tip[1]! - root).toBeGreaterThan(0);
  });
});

describe("#296 round 7: beside the ring, the tail's tip touches the ring's line", () => {
  // Sideways, the bone low on the right with the spot above it taken: the tag beside it.
  const target = { left: 600, top: 300, right: 640, bottom: 340 };
  const ring = { x: 620, y: 336, rx: 30 };
  const crowded: TagLayout = {
    ...side,
    keepClear: [{ left: 500, top: 200, right: 760, bottom: 296 }],
    ring,
  };

  // #397 blind review of 6b8eaa8b, point 6: the tip ends 6 to 10 px (DPR 3) outside the line.
  it('stands so its tip ends just outside the line, not on it or short of it', () => {
    const s = placeTag(target, crowded, SIZE)!;
    expect(['BESIDE_RIGHT', 'BESIDE_LEFT']).toContain(s.kind);
    const pts = [...tagPath(s).matchAll(/L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1]!, +m[2]!]);
    const tip =
      s.kind === 'BESIDE_RIGHT'
        ? pts.reduce((a, b) => (b[0]! < a[0]! ? b : a))
        : pts.reduce((a, b) => (b[0]! > a[0]! ? b : a));
    const line = s.kind === 'BESIDE_RIGHT' ? ring.x + ring.rx : ring.x - ring.rx;
    const out = s.kind === 'BESIDE_RIGHT' ? tip[0]! - line : line - tip[0]!;
    expect(out).toBeGreaterThanOrEqual(TIP_OUT[0] - 0.1);
    expect(out).toBeLessThanOrEqual(TIP_OUT[1] + 0.1);
  });
});

describe('#296 round 9: beside the ring, it slides a little to clear a button', () => {
  // The round 9 frame, upright over #322's forest: the battery at the player's feet, the long
  // name's tag 108 by 46. Level with the ring its top is 605, 4 pt into Jump's kept-clear box.
  const LONG = { width: 108, height: 46 };
  const target = { left: 130.1, top: 582.3, right: 189.7, bottom: 645.9 };
  const ring = { x: 161.7, y: 628.1, rx: 38.9 };
  const layout: TagLayout = {
    width: 390,
    height: 844,
    crosshairY: 363.1,
    portrait: true,
    touch: true,
    keepClear: [
      { left: 28, top: 674, right: 142, bottom: 788 }, // the stick's ring
      { left: 286, top: 684, right: 370, bottom: 768 }, // Use, in the corner
      { left: 303, top: 551, right: 353, bottom: 601 }, // Jump
      { left: 12, top: 619.3, right: 66, bottom: 673.3 }, // Crouch
      { left: 304, top: 430, right: 352, bottom: 478 }, // Light
    ],
    player: { left: 123.3, top: 441.4, right: 192.9, bottom: 658.8 },
    safe: { top: 47, right: 0, bottom: 34, left: 0 },
    ring,
  };

  it('stands just lower, clear of Jump, the ring line 10 pt or more inside its side', () => {
    const s = placeTag(target, layout, LONG);
    expect(s, 'a tag, not the name on Use').not.toBeNull();
    expect(s!.kind).toBe('BESIDE_RIGHT');
    for (const k of layout.keepClear!) expect(overlaps(box(s!), k)).toBe(false);
    expect(ring.y - s!.top).toBeGreaterThanOrEqual(10);
    expect(s!.top + s!.height - ring.y).toBeGreaterThanOrEqual(10);
  });
});

describe('above its ring, pointing into it (#296 round 10 review)', () => {
  // A Gather pile seen from behind and above: its ring lies round its foot, wider than the pile,
  // its front edge lower on the screen than the pile's bottom.
  const target = { left: 380, top: 300, right: 440, bottom: 350 };
  const ring = { x: 410, y: 345, rx: 48, ry: 20 };
  const ringBox = { left: 362, top: 325, right: 458, bottom: 365 };
  const cases: [string, TagLayout][] = [
    ['open ground', { ...side, crosshairY: 60, ring }],
    // The spot right above taken (a button there): round 12, beside the ring and level with it,
    // where its short tail reaches the ring's line (above, the tail stopped 39 px short).
    [
      'a button above',
      {
        ...side,
        crosshairY: 60,
        ring,
        keepClear: [{ left: 330, top: 240, right: 400, bottom: 290 }],
      },
    ],
    // No room above at all: beside the ring, level with it; never below over its front edge.
    [
      'no room above',
      { ...side, crosshairY: 60, ring, safe: { top: 300, right: 0, bottom: 0, left: 0 } },
    ],
  ];
  for (const [name, l] of cases)
    it(`${name}: above the ring, off it, its tail from the bottom aimed at the ring's middle`, () => {
      const s = placeTag(target, l, SIZE);
      if (name === 'no room above' || name === 'a button above') {
        expect(s).not.toBeNull();
        expect(s!.kind === 'BESIDE_RIGHT' || s!.kind === 'BESIDE_LEFT').toBe(true);
        expect(overlaps(box(s!), ringBox)).toBe(false);
        expect(s!.top).toBeLessThan(ring.y);
        expect(s!.top + s!.height).toBeGreaterThan(ring.y);
        expect(ringGap(box(s!), ring)).toBeLessThanOrEqual(TAIL_MAX - 2 + TIP_OUT[1]);
        return;
      }
      expect(s).not.toBeNull();
      expect(s!.kind).not.toBe('BELOW');
      expect(overlaps(box(s!), ringBox)).toBe(false);
      expect(s!.top + s!.height).toBeLessThanOrEqual(ring.y - ring.ry);
      expect([s!.aimX, s!.aimY]).toEqual([ring.x, ring.y]);
      // The tail leaves the bottom side and leans toward the ring's middle.
      const path = tagPath(s!);
      const pts = [...path.matchAll(/L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1]!, +m[2]!]);
      const tip = pts.reduce((a, b) => (b[1]! > a[1]! ? b : a));
      expect(tip[1]).toBeGreaterThan(s!.top + s!.height);
      expect(Math.abs(tip[0]! - ring.x)).toBeLessThan(
        Math.abs(s!.left + s!.width / 2 - ring.x) + 0.5 || 1,
      );
    });

  it('with the player standing over it, beside the ring and level with it, never over its edge', () => {
    // Upright, the item at the player's feet (from a real frame): the body takes every spot above.
    const l: TagLayout = {
      width: 390,
      height: 664,
      crosshairY: 285.7,
      portrait: true,
      touch: true,
      keepClear: [
        { left: 28, top: 528, right: 142, bottom: 642 },
        { left: 286, top: 538, right: 370, bottom: 622 },
        { left: 303, top: 405, right: 353, bottom: 455 },
        { left: 12, top: 473.3, right: 66, bottom: 527.3 },
        { left: 304, top: 284, right: 352, bottom: 332 },
      ],
      player: { left: 138.6, top: 347.2, right: 193.3, bottom: 518.3 },
      safe: { top: 0, right: 0, bottom: 0, left: 0 },
      ring: { x: 168.8, y: 502.2, rx: 32.3, ry: 21.8 },
    };
    const item = { left: 144.1, top: 465.9, right: 190.8, bottom: 516.6 };
    const s = placeTag(item, l, { width: 108, height: 46 }, null)!;
    expect(s).not.toBeNull();
    expect(s.kind === 'BESIDE_RIGHT' || s.kind === 'BESIDE_LEFT').toBe(true);
    const ringBox = {
      left: 168.8 - 32.3,
      top: 502.2 - 21.8,
      right: 168.8 + 32.3,
      bottom: 502.2 + 21.8,
    };
    const tag = { left: s.left, top: s.top, right: s.left + s.width, bottom: s.top + s.height };
    const overlaps =
      tag.left < ringBox.right &&
      tag.right > ringBox.left &&
      tag.top < ringBox.bottom &&
      tag.bottom > ringBox.top;
    expect(overlaps).toBe(false);
    // Level with the ring, its tail aimed at the ring's middle.
    expect(s.top).toBeLessThan(502.2);
    expect(s.top + s.height).toBeGreaterThan(502.2);
    expect([s.aimX, s.aimY]).toEqual([168.8, 502.2]);
  });
});

describe('the tail meets the ring sideways (#296 round 12 review)', () => {
  it('with the item under the player, the tag stands where its tail reaches the ring', () => {
    // From a real frame (iPhone 13 sideways, the long-named battery dropped at the feet): the tag
    // stood beside the player 35 px over the ring, its tail stopping short.
    const ring = { x: 368, y: 339.1, rx: 33.3, ry: 17.6 };
    const l: TagLayout = {
      width: 844,
      height: 390,
      crosshairY: 195,
      portrait: false,
      touch: true,
      keepClear: [
        { left: 97, top: 205, right: 219, bottom: 327 },
        { left: 689, top: 261, right: 773, bottom: 345 },
        { left: 731, top: 197.1, right: 783, bottom: 249.1 },
        { left: 59, top: 169, right: 113, bottom: 223 },
        { left: 606, top: 203, right: 658, bottom: 255 },
      ],
      player: { left: 335.7, top: 180.3, right: 395.4, bottom: 352 },
      safe: { top: 0, right: 47, bottom: 21, left: 47 },
      ring,
    };
    const target = { left: 339.4, top: 304.1, right: 392.6, bottom: 350.5 };
    const s = placeTag(target, l, { width: 108, height: 44 })!;
    expect(s).not.toBeNull();
    expect(ringGap(box(s), ring)).toBeLessThanOrEqual(TAIL_MAX - 2 + TIP_OUT[1]);
    expect([s.aimX, s.aimY]).toEqual([ring.x, ring.y]);
    // Clear of the player and every control, inside the screen.
    expect(overlaps(box(s), l.player!)).toBe(false);
    for (const k of l.keepClear!) expect(overlaps(box(s), k)).toBe(false);
    expect(s.top + s.height).toBeLessThanOrEqual(390 - 21);
  });
});

describe('the tag keeps clear of the HUD cards (#393: in a fight "Cooler" slid under the health card)', () => {
  it('upright, an object just under the top bar: the tag is never under the health card', () => {
    // The health card in a fight, taller than the top band allows for.
    const health = { left: 20, top: 59, right: 210, bottom: 175 };
    const target = { left: 60, top: 180, right: 150, bottom: 240 };
    // Without the card in the list the tag went above the object, at 138..166: under the card.
    expect(overlaps(box(placeTag(target, up, SIZE)!), health)).toBe(true);
    const s = placeTag(target, { ...up, keepClear: [health] }, SIZE)!;
    expect(overlaps(box(s), health)).toBe(false);
  });
});

describe('#397 blind review of 6b8eaa8b, points 4 and 6: the tag close to its ring', () => {
  // Frame 32 upright: a fallen log with a branch stub standing up out of it; LIGHT by the ring's
  // right end. The label stood 245 px (DPR 3) above the ring.
  const ring = { x: 290, y: 520, rx: 170, ry: 55 };
  const flatLog = { left: 140, top: 410, right: 390, bottom: 535 };
  const l: TagLayout = {
    width: 390,
    height: 844,
    crosshairY: 300,
    portrait: true,
    touch: true,
    keepClear: [{ left: 305, top: 465, right: 351, bottom: 511 }],
    ring,
  };
  const size = { width: 108, height: 62 };

  it('above a thing lying on the ground, the tip ends 6 to 10 px (DPR 3) over the ring', () => {
    const s = placeTag(flatLog, l, size)!;
    expect(s).not.toBeNull();
    const pts = [...tagPath(s).matchAll(/L(-?[\d.]+) (-?[\d.]+)/g)].map((m) => +m[2]!);
    const tipY = Math.max(...pts);
    const ringTop = ring.y - ring.ry;
    expect(ringTop - tipY).toBeGreaterThanOrEqual(TIP_OUT[0] - 0.1);
    expect(ringTop - tipY).toBeLessThanOrEqual(TIP_OUT[1] + 0.1);
    // The box's bottom within 60 device px (20 CSS px) of the ring.
    expect(ringTop - (s.top + s.height)).toBeLessThanOrEqual(20);
  });

  // Frame 32 upright on the reshoot: the ring's real box (perspective: its far half drawn small).
  const wide = { x: 298, y: 539, rx: 168, ry: 72 };
  const log = { left: 140, top: 410, right: 466, bottom: 600 };
  // The tail's tip: the path's point farthest outside the box.
  const tipOf = (s: NonNullable<ReturnType<typeof placeTag>>) => {
    const out = (x: number, y: number) =>
      Math.max(s.left - x, x - (s.left + s.width), s.top - y, y - (s.top + s.height));
    return [...tagPath(s).matchAll(/L(-?[\d.]+) (-?[\d.]+)/g)]
      .map((m) => [+m[1]!, +m[2]!] as const)
      .reduce((a, c) => (out(c[0], c[1]) > out(a[0], a[1]) ? c : a));
  };
  const arcTopAt = (x: number) => {
    const u = (x - wide.x) / wide.rx;
    return wide.y - wide.ry * Math.sqrt(Math.max(0, 1 - u * u));
  };

  it('LIGHT over the ring middle: the tag slides along the top arc, its tip just over it', () => {
    const lay: TagLayout = {
      ...l,
      ring: wide,
      player: { left: 20, top: 455, right: 60, bottom: 640 },
      keepClear: [{ left: 305, top: 465, right: 351, bottom: 511 }],
    };
    const s = placeTag(log, lay, size)!;
    expect(s.kind).toBe('SHIFTED');
    const [tipX, tipY] = tipOf(s);
    expect(arcTopAt(tipX) - tipY).toBeGreaterThanOrEqual(TIP_OUT[0] - 0.1);
    expect(arcTopAt(tipX) - tipY).toBeLessThanOrEqual(TIP_OUT[1] + 0.1);
  });

  it("with no room over the arc (the player's path, LIGHT): beside the ring, off the player, close", () => {
    const player = { left: 128, top: 455, right: 187, bottom: 640 };
    const lay: TagLayout = {
      ...l,
      ring: wide,
      player,
      keepClear: [{ left: 305, top: 465, right: 351, bottom: 511 }],
    };
    const s = placeTag(log, lay, size)!;
    expect(s).not.toBeNull();
    const b = { left: s.left, top: s.top, right: s.left + s.width, bottom: s.top + s.height };
    expect(overlaps(b, player)).toBe(false);
    // Within 60 device px (20 CSS px) of its ring's line.
    const [tipX, tipY] = tipOf(s);
    const dx = Math.max(0, wide.x - wide.rx - tipX, tipX - (wide.x + wide.rx));
    const dy = Math.max(0, wide.y - wide.ry - tipY, tipY - (wide.y + wide.ry));
    expect(Math.hypot(dx, dy)).toBeLessThanOrEqual(20);
  });

  it('a thing standing tall above its ring never has the tag over it', () => {
    const tree = { left: 250, top: 380, right: 330, bottom: 530 };
    const s = placeTag(tree, { ...l, keepClear: [] }, size)!;
    expect(s).not.toBeNull();
    const b = { left: s.left, top: s.top, right: s.left + s.width, bottom: s.top + s.height };
    expect(overlaps(b, tree)).toBe(false);
  });
});

describe('a tip ends on what is drawn, never on the grass over it (#397 blind review of 8bf8fb88)', () => {
  it("the reeds' outline tops are their seed heads, not the hair-thin spikes over them", () => {
    const def = gameContent().require(ResourceNodeType, 'resource-node.dry-reeds');
    for (const stout of [false, true]) {
      const shape = drawnShape(buildNodeGeometry(def, stout));
      let top = 0;
      for (let i = 1; i < shape.points.length; i += 3) top = Math.max(top, shape.points[i]!);
      // The spikes rise 0.06 to 0.13 over the heads (and set `height`); the outline stops at the
      // heads.
      expect(top, `stout ${stout}`).toBeLessThan(shape.height - 0.05);
      expect(top, `stout ${stout}`).toBeGreaterThan(0.8);
    }
  });

  // 17-arrived sideways: reeds close up at the bottom of the picture, their seed heads in two
  // clumps (x 380 and 520), the outline's box wider than both. Over the box's middle lies grass.
  const target = { left: 360, top: 250, right: 560, bottom: 420 };
  const heads = [376, 262, 384, 258, 516, 270, 524, 266, 520, 300, 380, 320];
  const at: TagLayout = { ...side, crosshairY: 120, ring: { x: 460, y: 400, rx: 60, ry: 14 } };

  it('the tip over the middle is refused; the tag slides until its tip is over a head', () => {
    expect(placeTag(target, at, SIZE)!.kind).toBe('ABOVE');
    const s = placeTag(target, { ...at, drawn: heads }, SIZE)!;
    expect(s).not.toBeNull();
    const tip = tagTip(s);
    const under = [];
    for (let i = 0; i < heads.length; i += 2)
      if (Math.abs(heads[i]! - tip.x) <= 14 && heads[i + 1]! >= tip.y - 1)
        under.push(heads[i + 1]! - tip.y);
    expect(under.length, `tip ${JSON.stringify(tip)} (${s.kind})`).toBeGreaterThan(0);
    expect(Math.min(...under)).toBeLessThanOrEqual(20);
  });

  it('with nothing drawn near any spot over the thing, no tip ends over it at all', () => {
    const far = [200, 330, 700, 330];
    const s = placeTag(target, { ...at, drawn: far }, SIZE);
    if (s && (s.kind === 'ABOVE' || s.kind === 'SHIFTED')) {
      const tip = tagTip(s);
      expect(far.some((v, i) => i % 2 === 0 && Math.abs(v - tip.x) <= 14)).toBe(true);
    }
  });
});

describe('#397 gate on 1f5dc754: upright, a tag never sinks into the thumbs row', () => {
  // The use-name e2e frame, scaled: the battery at the feet, level with its ring the long name's
  // tag ended 0.1 pt under the stick's top (the ring stood 1.6 pt lower once it lay on the ground).
  const LONG = { width: 108, height: 46 };
  const target = { left: 130.1, top: 606.3, right: 189.7, bottom: 669.9 };
  const ring = { x: 161.7, y: 652, rx: 38.9 };
  const layout: TagLayout = {
    width: 390,
    height: 844,
    crosshairY: 363.1,
    portrait: true,
    touch: true,
    keepClear: [
      { left: 28, top: 674, right: 142, bottom: 788 }, // the stick's ring
      { left: 286, top: 684, right: 370, bottom: 768 }, // Use, in the corner
    ],
    player: { left: 123.3, top: 441.4, right: 192.9, bottom: 658.8 },
    safe: { top: 47, right: 0, bottom: 34, left: 0 },
    ring,
  };

  it('without the row, level with the ring, it sinks below the stick top', () => {
    const s = placeTag(target, layout, LONG)!;
    expect(s.top + s.height).toBeGreaterThan(674);
  });

  it("with the row, it stands above the stick's top, still beside the ring", () => {
    const s = placeTag(target, { ...layout, thumbsTop: 674 }, LONG);
    expect(s, 'a tag, not the name on Use').not.toBeNull();
    expect(s!.top + s!.height).toBeLessThanOrEqual(674);
  });

  it('sideways the row does not apply', () => {
    const wide: TagLayout = { ...side, thumbsTop: 100 };
    const s = placeTag({ left: 560, top: 250, right: 660, bottom: 320 }, wide, SIZE)!;
    expect(s.top + s.height).toBeGreaterThan(100);
  });
});
