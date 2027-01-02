/**
 * Where the interact name tag goes (#296 review round 3). The tag names the object, so it is tied
 * to it: 12 to 20 pt above its drawn outline, with a small tail pointing down at it. When that
 * spot is taken (the crosshair, the player, the path ahead upright, a touch button, the top of
 * the HUD) the tag moves the least it can: sideways at the same height while the object's middle
 * stays under it, then right beside the object, then right below it.
 *
 * #296 round 4: the pointer is never longer than that small tail, so no line ever runs across
 * the player or the screen. When no spot close to the object is clear, there is no tag
 * (`placeTag` returns null): the ring stays on the object and, on a touch screen, its name goes
 * with the Use button.
 *
 * #273 moved the upright prompt into the sky because below the horizon lies the path ahead, where
 * the beam lands and threats appear, then the player. The tag keeps that: upright on a touch
 * screen it never covers the lane from the player up to the crosshair.
 *
 * Pure: the game scene projects the target (`projectBounds`) and publishes the spot each frame.
 */
import { promptBand, type PromptLayout, type ScreenRect } from './prompt-place';
import { facets, type CarveCut } from '../ui/carved/carved-edge';

export interface TagLayout extends PromptLayout {
  /** The local player as drawn, CSS px (kept clear; upright, the lane above it too). */
  player?: ScreenRect | null;
  /** The crosshair's x, CSS px from the left. Default the middle. */
  crosshairX?: number;
  /**
   * The safe-area insets, CSS px (a notch, the home indicator): the tag stays inside them, plus
   * its edge gap (#296 round 4 review: sideways, a tag for something at the feet sat over the
   * home indicator). Default none.
   */
  safe?: { top: number; right: number; bottom: number; left: number };
  /**
   * Where the ring round the object is drawn (its centre on the ground), CSS px (#296 round 6
   * review: a tag beside a pickup pointed at the bedroll level with it, not at the item's ring).
   * A tag beside or below the object aims here, and sits level with it when that is clear.
   */
  ring?: { x: number; y: number; rx?: number; ry?: number } | null;
  /**
   * The thing's drawn top points on screen, CSS px, x then y (`projectBounds`' `tops`). With them a
   * tag above the thing is used only where something drawn lies just under its tip (#397 blind
   * review of 8bf8fb88: close up, "Dry reeds" ended on grass over the seed heads).
   */
  drawn?: readonly number[] | null;
  /**
   * The top of the thumbs' row (the stick's drawn top), CSS px. Upright on a touch screen no tag
   * goes below it (#296 round 7: a long name never sits between the thumbs; #397 gate on
   * 1f5dc754: level with a ring at the feet, the tag's bottom had sunk 0.1 px into that row).
   */
  thumbsTop?: number | null;
}
/*
 * `ring.ry`: half the ring's drawn height (to its front edge), CSS px (#296 round 10 review: a
 * Gather tag sat over the ring's front edge). With it the tag goes only above the ring, keeps
 * off the whole ring, and its pointer aims into the ring's middle.
 */
/*
 * `ring.rx`: half the ring's drawn width at its centre, CSS px (#296 round 7: sideways, a tag
 * beside the bone stopped its tail short of the ring). A tag beside the ring then stands so its
 * tail's tip touches the ring's line.
 */

export type TagKind = 'ABOVE' | 'SHIFTED' | 'BESIDE_RIGHT' | 'BESIDE_LEFT' | 'BELOW';

export interface TagSpot {
  kind: TagKind;
  /** The tag's box, CSS px. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** Where the pointer ends: on the object's outline. */
  aimX: number;
  aimY: number;
  /** Always a short tail (#296 round 4: never a long leader), from the side facing the object. */
  pointer: 'TAIL';
}

/** The gap kept between the tag and the object's drawn top, px: 12 to 20, 14 if it fits. */
export const TAG_GAPS = [14, 12, 16, 18, 20] as const;
/** Kept clear around the crosshair's centre, px. */
export const AIM_CLEAR = 22;
/** Kept clear of a touch button, px. */
const CONTROL_GAP = 8;
/** Kept clear of the object, px (the player: their outline + `OUTLINE_GAP`). */
const BODY_GAP = 4;
/** Kept inside the screen's sides, px. */
const EDGE = 8;
/** Beside or below the object, the gap to it, px: the tail spans it, short as above. */
const SIDE_GAP = 8;
/** The longest the pointer may be, px (the small tail; #296 round 4). */
export const TAIL_MAX = 8;
/** Half the tail's root, px (#296 round 6: a larger tail than round 4's 6). */
export const TAIL_HALF = 8;
/** Beside the object, the tail's line stays this far or more inside the tag's top and bottom, px. */
const BESIDE_INSET = 10;
/** Beside the object, the step of a slide up or down to clear a button, px. */
const SLIDE_STEP = 2;
/** Furthest the tag slides sideways before it tries beside the object, px. */
const MAX_SHIFT = 240;
const SHIFT_STEP = 4;
/** Kept clear round the ring's drawn line (its band and dark edges), px. */
const RING_CLEAR = 6;
/**
 * How far outside its ring a tag's tail tip ends, px: the nearest and the farthest tried (#397
 * blind review of 6b8eaa8b, point 6: 6 to 10 px at DPR 3, so 2 to 3.3 CSS px; the tip once
 * stopped 42 device px short, and a label over a log stood 245 px above it).
 */
export const TIP_OUT = [8 / 3, 10 / 3] as const;
/**
 * A thing drawn this many times wider than tall lies on the ground (a log, a plank): whatever
 * sticks up from it (a branch stub) does not lift its tag off the ring (the same review, point 4).
 */
export const FLAT_RATIO = 1.6;

/**
 * Whether the tag's tip goes to the ring itself: the thing does not stand above its ring's top
 * (its keep-clear line), or lies flat. Otherwise the tag goes above the thing's drawn top.
 */
/** How far along a wide ring's top arc a tag may slide: this share of its half width. */
const RING_SLIDE = 0.6;

/** How far a tag may slide along `ring`'s top arc, px: none on a ring narrower than a tag. */
function ringSlide(ring: { rx: number }): number {
  return RING_SLIDE * ring.rx;
}

/** The top of the ring's line at screen `x`, px. */
function arcTop(ring: { x: number; y: number; rx: number; ry: number }, x: number): number {
  const u = ring.rx > 0 ? (x - ring.x) / ring.rx : 0;
  return ring.y - ring.ry * Math.sqrt(Math.max(0, 1 - u * u));
}

/** Where the tail's tip falls under a tag at `left`, `w` wide, aimed at `aimX` (`tagPath`). */
function tipOver(left: number, w: number, aimX: number): number {
  const r = 6;
  const root = Math.min(left + w - r - TAIL_HALF, Math.max(left + r + TAIL_HALF, aimX));
  const reach = TAIL_MAX - 2;
  return Math.min(root + reach, Math.max(root - reach, aimX));
}

export function tipToRing(
  target: ScreenRect,
  ring: TagLayout['ring'],
): ring is NonNullable<TagLayout['ring']> & { rx: number; ry: number } {
  if (!ring || ring.rx === undefined || ring.ry === undefined) return false;
  const w = target.right - target.left;
  const h = target.bottom - target.top;
  return target.top >= ring.y - ring.ry - RING_CLEAR - RING_RISE || w >= FLAT_RATIO * h;
}

/**
 * How far a thing may rise over its ring's far line, CSS px, and still count as in the ring (the
 * tip then ends `TIP_OUT` over the ring line, at the thing's top). #397 full set, 16 sideways:
 * three marshmallows whose drawn box rose 9 px over the ring's line had the tag's tip 20 px up in the air.
 */
const RING_RISE = 12;

type Box = { left: number; top: number; right: number; bottom: number };

const overlaps = (a: Box, b: Box): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const grow = (r: Box, by: number): Box => ({
  left: r.left - by,
  top: r.top - by,
  right: r.right + by,
  bottom: r.bottom + by,
});

/**
 * The part of the thing a tag keeps off, CSS px: its drawn box, grown by `BODY_GAP`. A thing whose
 * tag points into its ring keeps the tag off only what stands below the ring's keep-clear line (a
 * log's branch stub, a pile's stick tips, may lie under the tag: #397 blind review of 6b8eaa8b,
 * point 4). Exported for the end-to-end check of the same rule.
 */
export function tagKeepOff(target: ScreenRect, l: TagLayout): Box {
  return tipToRing(target, l.ring)
    ? {
        ...grow(target, BODY_GAP),
        top: Math.max(target.top - BODY_GAP, l.ring.y - l.ring.ry - RING_CLEAR),
      }
    : grow(target, BODY_GAP);
}

/** Everything the tag keeps clear of, as boxes. */
export function tagObstacles(target: ScreenRect, l: TagLayout): Box[] {
  const cx = l.crosshairX ?? l.width / 2;
  const out: Box[] = [
    {
      left: cx - AIM_CLEAR,
      top: l.crosshairY - AIM_CLEAR,
      right: cx + AIM_CLEAR,
      bottom: l.crosshairY + AIM_CLEAR,
    },
    tagKeepOff(target, l),
  ];
  const ring = l.ring;
  if (ring && ring.rx !== undefined && ring.ry !== undefined) {
    out.push({
      left: ring.x - ring.rx - RING_CLEAR,
      top: ring.y - ring.ry - RING_CLEAR,
      right: ring.x + ring.rx + RING_CLEAR,
      bottom: ring.y + ring.ry + RING_CLEAR,
    });
  }
  for (const c of l.keepClear ?? []) out.push(grow(c, CONTROL_GAP));
  const p = l.player;
  if (p) {
    // #397 blind review of 6b8eaa8b, 32 upright: the player's drawn outline (head over shoulders)
    // + 8 device px, not one box as wide as the shoulders from the feet to the crosshair. A label
    // over the log beside the player's head no longer counts as on the player or their path.
    const [head, body] = playerOutline(p);
    out.push(grow(head, OUTLINE_GAP), grow(body, OUTLINE_GAP));
    // Upright: the path ahead, from the player's head up to the crosshair (#273).
    if (l.portrait && l.touch && p.top > l.crosshairY) {
      out.push({
        left: head.left - OUTLINE_GAP,
        top: l.crosshairY,
        right: head.right + OUTLINE_GAP,
        bottom: p.top,
      });
    }
  }
  return out;
}

/** The player's head, as a share of their drawn box's width and height. */
const HEAD_WIDE = 0.45;
const HEAD_TALL = 0.17;

/** 8 device px at DPR 3: how far a label keeps from a drawn outline, CSS px. */
const OUTLINE_GAP = 8 / 3;

/** The player's drawn outline as two boxes: the head, then shoulders to feet. */
export function playerOutline(p: ScreenRect): readonly [Box, Box] {
  const w = p.right - p.left;
  const cx = (p.left + p.right) / 2;
  const neck = p.top + (p.bottom - p.top) * HEAD_TALL;
  return [
    { left: cx - (w * HEAD_WIDE) / 2, top: p.top, right: cx + (w * HEAD_WIDE) / 2, bottom: neck },
    { left: p.left, top: neck, right: p.right, bottom: p.bottom },
  ];
}

/**
 * Where the tail of a tag drawn at `s` ends (as `tagPath` draws it, `radius` its corners).
 */
export function tagTip(s: TagSpot, radius = 6): { x: number; y: number } {
  const x0 = s.left;
  const y0 = s.top;
  const x1 = x0 + s.width;
  const y1 = y0 + s.height;
  const r = Math.min(radius, s.height / 2);
  const reach = TAIL_MAX - 2;
  const along = (lo: number, hi: number, v: number) =>
    Math.min(hi - r - TAIL_HALF, Math.max(lo + r + TAIL_HALF, v));
  const lean = (q: number, aim: number) => Math.min(q + reach, Math.max(q - reach, aim));
  if (s.aimY >= y1)
    return { x: lean(along(x0, x1, s.aimX), s.aimX), y: Math.min(s.aimY - 2, y1 + reach) };
  if (s.aimY <= y0)
    return { x: lean(along(x0, x1, s.aimX), s.aimX), y: Math.max(s.aimY + 2, y0 - reach) };
  if (s.aimX >= x1)
    return { x: Math.min(s.aimX - 2, x1 + reach), y: lean(along(y0, y1, s.aimY), s.aimY) };
  return { x: Math.max(s.aimX + 2, x0 - reach), y: lean(along(y0, y1, s.aimY), s.aimY) };
}

/**
 * Whether a tag's tip ends on or at the player's body: at the tip, or just past it toward what it
 * points at (the thing or its ring, there hidden by them). #397 blind review of 6b8eaa8b: "Fallen
 * hardwood, needs a tool" ended at the player's arm, the ring there behind them, and read as the
 * player's label. Then the next place is tried.
 */
export function tipOnBody(s: TagSpot, player: ScreenRect | null | undefined): boolean {
  if (!player) return false;
  const tip = tagTip(s);
  const dx = s.aimX - tip.x;
  const dy = s.aimY - tip.y;
  const len = Math.hypot(dx, dy) || 1;
  const past = { x: tip.x + (dx / len) * TIP_OUT[1], y: tip.y + (dy / len) * TIP_OUT[1] };
  const inside = (b: Box, q: { x: number; y: number }) =>
    q.x >= b.left && q.x <= b.right && q.y >= b.top && q.y <= b.bottom;
  return playerOutline(player).some((b) => {
    const g = grow(b, OUTLINE_GAP);
    return inside(g, tip) || inside(g, past);
  });
}

/** How far across from a tip something drawn may lie and still be under it, CSS px. */
const DRAWN_X = 14;
/** How far under a tip something drawn may lie, CSS px: the widest gap over the top, and some. */
const DRAWN_Y = Math.max(...TAG_GAPS) - (TAIL_MAX - 2) + 6;

/**
 * The x of the thing's drawn tops a tag above it may aim at instead of its middle: those within
 * the top gap of its outline's top, the highest first, one per 8 px. None for a tag into its ring.
 */
function drawnAims(
  target: ScreenRect,
  drawn: readonly number[] | null | undefined,
  toRing: boolean,
): number[] {
  if (toRing || !drawn) return [];
  const tops: [number, number][] = [];
  for (let i = 0; i + 1 < drawn.length; i += 2)
    if (drawn[i + 1]! <= target.top + TAG_GAPS[0]) tops.push([drawn[i]!, drawn[i + 1]!]);
  tops.sort((a, b) => a[1] - b[1]);
  const out: number[] = [];
  for (const [x] of tops) if (out.every((o) => Math.abs(o - x) >= 8)) out.push(x);
  return out;
}

/**
 * Whether something drawn lies just under the tip of a tag above the thing: one of `drawn`'s top
 * points within `DRAWN_X` across and `DRAWN_Y` below it. Without points, yes. #397 blind review of
 * 8bf8fb88: a tip may end on what is drawn of the thing, never on the grass over it; where no spot
 * over it has that, the next kind of spot is tried, and with none there is no tip at all.
 */
export function tipOverDrawn(s: TagSpot, drawn: readonly number[] | null | undefined): boolean {
  if (!drawn || drawn.length < 2) return true;
  const tip = tagTip(s);
  for (let i = 0; i + 1 < drawn.length; i += 2) {
    const dy = drawn[i + 1]! - tip.y;
    if (Math.abs(drawn[i]! - tip.x) <= DRAWN_X && dy >= -1 && dy <= DRAWN_Y) return true;
  }
  return false;
}

/**
 * The tag's spot for a target drawn at `target`, `size` big, or null when the target is off
 * screen (or no target). `previous` is kept while it is still clear, so the tag does not hop.
 */
export function placeTag(
  target: ScreenRect | null,
  l: TagLayout,
  size: { width: number; height: number },
  previous: TagKind | null = null,
): TagSpot | null {
  if (
    !target ||
    target.right < 0 ||
    target.left > l.width ||
    target.bottom < 0 ||
    target.top > l.height
  )
    return null;
  const { width: w, height: h } = size;
  const band = promptBand({ ...l, keepClear: [] });
  const inset = l.safe ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const top = Math.max(band.top, inset.top + EDGE);
  const bottom = Math.min(
    l.height - inset.bottom - EDGE,
    l.portrait && l.touch && l.thumbsTop != null ? l.thumbsTop : Infinity,
  );
  const leftEdge = inset.left + EDGE;
  const rightEdge = l.width - inset.right - EDGE;
  const obstacles = tagObstacles(target, l);
  // With the ring's full size known, the tag goes above the ring and the object, and points
  // into the ring (#296 round 10).
  const fullRing = l.ring && l.ring.rx !== undefined && l.ring.ry !== undefined ? l.ring : null;
  const tcx = fullRing ? fullRing.x : (target.left + target.right) / 2;
  const topOf = fullRing
    ? Math.min(target.top, fullRing.y - fullRing.ry! - RING_CLEAR)
    : target.top;
  // The tag's bottoms tried above the thing, best first: with the tip going to the ring, so that
  // it ends `TIP_OUT` outside the ring's line; else the gaps over the thing's drawn top.
  const reach = TAIL_MAX - 2;
  const toRing = tipToRing(target, fullRing);
  const bottoms: readonly number[] = toRing
    ? TIP_OUT.map((out) => fullRing!.y - fullRing!.ry! - out - reach)
    : TAG_GAPS.map((gap) => topOf - gap);
  const clampX = (left: number) => Math.min(rightEdge - w, Math.max(leftEdge, left));
  const box = (left: number, t: number): Box => ({ left, top: t, right: left + w, bottom: t + h });
  const clear = (b: Box): boolean =>
    b.top >= top &&
    b.bottom <= bottom &&
    b.left >= leftEdge - 0.5 &&
    b.right <= rightEdge + 0.5 &&
    !obstacles.some((o) => overlaps(b, o));

  const spot = (kind: TagKind, b: Box, drawnX: number | null = null): TagSpot => {
    let aimX = tcx;
    let aimY = target.top;
    const ring = l.ring;
    if (fullRing) {
      // Into the ring's middle, from above, whichever spot (#296 round 10).
      aimX = fullRing.x;
      aimY = fullRing.y;
    } else if ((kind === 'BESIDE_RIGHT' || kind === 'BESIDE_LEFT' || kind === 'BELOW') && ring) {
      // #296 round 6 review: at the item's ring, never at whatever is level with the tag.
      aimX = ring.x;
      aimY = ring.y;
    } else if (kind === 'BESIDE_RIGHT' || kind === 'BESIDE_LEFT') {
      // #296 round 5 review: at the item itself (its middle). The tail stays short (`TAIL_MAX`).
      aimX = tcx;
      aimY = Math.min(target.bottom, Math.max(target.top, (b.top + b.bottom) / 2));
    } else if (kind === 'BELOW') {
      aimY = target.bottom;
    }
    if (drawnX !== null) {
      aimX = drawnX;
      aimY = target.top;
    }
    return {
      kind,
      left: b.left,
      top: b.top,
      width: w,
      height: h,
      aimX,
      aimY,
      pointer: 'TAIL',
    };
  };

  const free = (s: TagSpot): boolean =>
    !tipOnBody(s, l.player) &&
    (toRing || (s.kind !== 'ABOVE' && s.kind !== 'SHIFTED') || tipOverDrawn(s, l.drawn));

  const tryKind = (kind: TagKind): TagSpot | null => {
    switch (kind) {
      case 'ABOVE': {
        // Over the thing's middle; else (#397 blind review of 8bf8fb88: nothing drawn under that
        // tip) over one of its drawn tops, the highest first, the tip at it.
        for (const at of [null, ...drawnAims(target, l.drawn, toRing)]) {
          const left = clampX((at ?? tcx) - w / 2);
          for (const bottom of bottoms) {
            const b = box(left, bottom - h);
            const s = spot('ABOVE', b, at);
            if (clear(b) && free(s)) return s;
          }
        }
        return null;
      }
      case 'SHIFTED': {
        const t = bottoms[0]! - h;
        const cx = l.crosshairX ?? l.width / 2;
        // Smallest slide first; at a tie, away from the crosshair.
        const away = tcx >= cx ? 1 : -1;
        if (toRing) {
          // #397 blind review of 6b8eaa8b, point 4: over a wide ring (a fallen log's) the tag may
          // slide along its top arc, its tip `TIP_OUT` over the arc below it, not only over the
          // ring's middle (where a thumb button stood, and the tag fell beside the player).
          const reachX = ringSlide(fullRing!);
          for (let d = SHIFT_STEP; d <= Math.min(MAX_SHIFT, reachX); d += SHIFT_STEP) {
            for (const dir of [away, -away]) {
              const left = tcx - w / 2 + dir * d;
              if (left !== clampX(left)) continue;
              const tip = tipOver(left, w, fullRing!.x);
              for (const out of TIP_OUT) {
                const b = box(left, arcTop(fullRing!, tip) - out - reach - h);
                if (clear(b) && free(spot('SHIFTED', b))) return spot('SHIFTED', b);
              }
            }
          }
          return null;
        }
        // Only while the object's middle stays under the tag (12 px in from its ends), so the
        // tail still drops straight onto it.
        const maxShift = Math.min(MAX_SHIFT, w / 2 - 12);
        for (let d = SHIFT_STEP; d <= maxShift; d += SHIFT_STEP) {
          for (const dir of [away, -away]) {
            const left = tcx - w / 2 + dir * d;
            if (left !== clampX(left)) continue;
            const b = box(left, t);
            if (clear(b) && free(spot('SHIFTED', b))) return spot('SHIFTED', b);
          }
        }
        return null;
      }
      case 'BESIDE_RIGHT':
      case 'BESIDE_LEFT': {
        const right = kind === 'BESIDE_RIGHT';
        if (fullRing) {
          // Still above the ring: beside the object, its bottom over the ring's top, the tail
          // leaning down into the ring. #296 round 12 review: only where the short tail reaches
          // the ring's line (sideways, with the item at the player's feet, the spot beside the
          // player stood 35 px over the ring and its tail stopped short).
          const t = topOf - TAG_GAPS[0] - h;
          for (const left of right
            ? [fullRing.x - reach - 12, target.right + SIDE_GAP]
            : [fullRing.x + reach + 12 - w, target.left - SIDE_GAP - w]) {
            if (left !== clampX(left)) continue;
            const b = box(left, t);
            if (clear(b) && ringGap(b, fullRing) <= TAIL_MAX && free(spot(kind, b)))
              return spot(kind, b);
          }
          // Upright, with the object at the player's feet, the player's body takes every spot
          // above it: then level with the ring, just beside it (never over its front edge), its
          // tail at the ring, rather than no tag at all (round 7: the name stays on its tag).
          const level = fullRing.y - h / 2;
          // Beside the ring; or, where the thing's drawn box is wider than its ring (#397 blind
          // review, rule 2: tall reeds, the player just left of them sideways, and the name went
          // to the Use button 184 pt away), beside the thing's box, still level with the ring.
          const lefts = right
            ? [fullRing.x + fullRing.rx! + reach + TIP_OUT[0], target.right + BODY_GAP + 0.5]
            : [
                fullRing.x - fullRing.rx! - reach - TIP_OUT[0] - w,
                target.left - BODY_GAP - 0.5 - w,
              ];
          for (const left of lefts) {
            if (left !== clampX(left)) continue;
            for (let d = 0; d <= h / 2 - BESIDE_INSET; d += SLIDE_STEP) {
              for (const dir of d === 0 ? [0] : [1, -1]) {
                const b = box(left, level + dir * d);
                if (clear(b) && free(spot(kind, b))) return spot(kind, b);
              }
            }
          }
          return null;
        }
        const besideObject = right ? target.right + SIDE_GAP : target.left - SIDE_GAP - w;
        // Level with the ring if it can be (the tail then runs straight at it), else with the
        // object, so the tail crosses the gap.
        const levels = [(target.top + target.bottom - h) / 2, target.top];
        const ring = l.ring;
        const tries: { left: number; t: number }[] = [];
        if (ring) {
          const t = Math.min(target.bottom - h / 2, ring.y - h / 2);
          // Close enough that the tail's tip ends just outside the ring's line, when that is clear.
          if (ring.rx !== undefined) {
            const edge = right ? ring.x + ring.rx : ring.x - ring.rx;
            tries.push({
              left: right ? edge + reach + TIP_OUT[0] : edge - reach - TIP_OUT[0] - w,
              t,
            });
          }
          tries.push({ left: besideObject, t });
        }
        for (const t of levels) tries.push({ left: besideObject, t });
        for (const { left, t } of tries) {
          if (left !== clampX(left)) continue;
          const b = box(left, t);
          if (clear(b) && free(spot(kind, b))) return spot(kind, b);
        }
        // #296 round 9: slid a little up or down (a button just above or below the level spot),
        // while the line the tail runs along still meets the tag's side `BESIDE_INSET` or more
        // inside its top and bottom, so the tail still runs straight across.
        const aimY = ring ? Math.min(target.bottom, ring.y) : (target.top + target.bottom) / 2;
        const room = h / 2 - BESIDE_INSET;
        for (let d = SLIDE_STEP; d <= room; d += SLIDE_STEP) {
          for (const dir of [1, -1]) {
            for (const { left } of tries) {
              if (left !== clampX(left)) continue;
              const b = box(left, aimY - h / 2 + dir * d);
              if (clear(b) && free(spot(kind, b))) return spot(kind, b);
            }
          }
        }
        return null;
      }
      case 'BELOW': {
        // Never below the ring: it would sit over its front edge (#296 round 10).
        if (fullRing) return null;
        const b = box(clampX(tcx - w / 2), target.bottom + SIDE_GAP);
        return clear(b) && free(spot('BELOW', b)) ? spot('BELOW', b) : null;
      }
    }
  };

  const order: TagKind[] = ['ABOVE', 'SHIFTED', 'BESIDE_RIGHT', 'BESIDE_LEFT', 'BELOW'];
  // Its place is kept while it is clear: it moves only when it would cover something (the
  // supervisor, the 16 states: running past, "Cooler" went right of the ring, left of it, then
  // beside the button in half a second, as it went back above whenever that cleared).
  if (previous) {
    const kept = tryKind(previous);
    if (kept) return kept;
  }
  for (const kind of order) {
    const s = tryKind(kind);
    if (s) return s;
  }
  // Nothing close to the object is clear: no tag (the ring and the Use button name it).
  return null;
}

/**
 * The tag and its pointer as one closed outline (an SVG path in CSS px): a rounded box with a
 * short tail from the side facing the object (#296 round 3: one shape, never a separate mark
 * drawn over the box; round 4: never longer than `TAIL_MAX`).
 */
export function tagPath(s: TagSpot, radius = 6, carve: CarveCut | null = null): string {
  const { left: x0, top: y0 } = s;
  const x1 = x0 + s.width;
  const y1 = y0 + s.height;
  const r = Math.min(radius, s.height / 2);
  // Which side the tail leaves from, and where along it. #296 round 6: a larger tail (a wider
  // root), still no longer than the small tail's reach.
  const half = TAIL_HALF;
  let side: 'TOP' | 'RIGHT' | 'BOTTOM' | 'LEFT';
  if (s.aimY >= y1) side = 'BOTTOM';
  else if (s.aimY <= y0) side = 'TOP';
  else side = s.aimX >= x1 ? 'RIGHT' : 'LEFT';
  const along = (lo: number, hi: number, v: number) =>
    Math.min(hi - r - half, Math.max(lo + r + half, v));
  // The tail stops short of the object and is never longer than `TAIL_MAX - 2`.
  const reach = TAIL_MAX - 2;
  let tipX = Math.min(x1 + reach, Math.max(x0 - reach, s.aimX));
  let tipY = Math.min(y1 + reach, Math.max(y0 - reach, s.aimY));
  if (side === 'BOTTOM') tipY = Math.min(s.aimY - 2, y1 + reach);
  if (side === 'TOP') tipY = Math.max(s.aimY + 2, y0 - reach);
  if (side === 'RIGHT') tipX = Math.min(s.aimX - 2, x1 + reach);
  if (side === 'LEFT') tipX = Math.max(s.aimX + 2, x0 - reach);
  const f = (n: number) => Math.round(n * 10) / 10;
  const d: string[] = [`M${f(x0 + r)} ${f(y0)}`];
  // The box's straight edges, carved when asked (#296 round 6: the tag's edge cut like the
  // cards', at half the wander); the corners, the tail's roots and its tip stay exact, so the
  // tail is crisp.
  let at: [number, number] = [x0 + r, y0];
  let edge = 0;
  const to = (x: number, y: number) => {
    if (carve)
      for (const [px, py] of facets(at, [x, y], carve, edge++)) d.push(`L${f(px)} ${f(py)}`);
    d.push(`L${f(x)} ${f(y)}`);
    at = [x, y];
  };
  const corner = (cx: number, cy: number, x: number, y: number) => {
    d.push(`Q${f(cx)} ${f(cy)} ${f(x)} ${f(y)}`);
    at = [x, y];
  };
  const tail = (ax: number, ay: number, bx: number, by: number) => {
    to(ax, ay);
    d.push(`L${f(tipX)} ${f(tipY)}`, `L${f(bx)} ${f(by)}`);
    at = [bx, by];
  };
  // The tip leans toward the aim by up to the tail's reach (#296 round 6: it points at the
  // ring, not straight out at whatever is level with the tag).
  const lean = (p: number, aim: number) => Math.min(p + reach, Math.max(p - reach, aim));
  if (side === 'TOP') {
    const p = along(x0, x1, s.aimX);
    tipX = lean(p, s.aimX);
    tail(p - half, y0, p + half, y0);
  }
  to(x1 - r, y0);
  corner(x1, y0, x1, y0 + r);
  if (side === 'RIGHT') {
    const p = along(y0, y1, s.aimY);
    tipY = lean(p, s.aimY);
    tail(x1, p - half, x1, p + half);
  }
  to(x1, y1 - r);
  corner(x1, y1, x1 - r, y1);
  if (side === 'BOTTOM') {
    const p = along(x0, x1, s.aimX);
    tipX = lean(p, s.aimX);
    tail(p + half, y1, p - half, y1);
  }
  to(x0 + r, y1);
  corner(x0, y1, x0, y1 - r);
  if (side === 'LEFT') {
    const p = along(y0, y1, s.aimY);
    tipY = lean(p, s.aimY);
    tail(x0, p + half, x0, p - half);
  }
  to(x0, y0 + r);
  corner(x0, y0, x0 + r, y0);
  d.push('Z');
  return d.join(' ');
}

/**
 * How far the box `b` is from the ring's drawn line (an ellipse round `ring`'s centre with half
 * sizes `rx`, `ry`), px: what the tail must span to touch it (0 when the box reaches it).
 */
export function ringGap(
  b: { left: number; top: number; right: number; bottom: number },
  ring: { x: number; y: number; rx?: number; ry?: number },
): number {
  const rx = ring.rx ?? 0;
  const ry = ring.ry ?? 0;
  let best = Infinity;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const x = ring.x + Math.cos(a) * rx;
    const y = ring.y + Math.sin(a) * ry;
    const dx = Math.max(b.left - x, 0, x - b.right);
    const dy = Math.max(b.top - y, 0, y - b.bottom);
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}
