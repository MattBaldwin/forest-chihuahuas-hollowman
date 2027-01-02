/**
 * What the vitals HUD shows (#337): the local player's health and stamina, the amount a hit just
 * took, and where it came from. Pure: every number comes from the authority (the snapshot's
 * `combat` and `player.stamina`, `stats.STAMINA_MAX`, `ENTITY_DAMAGED` and the exact `MOTION`'s
 * `exhausted`); this only decides how they are drawn. #91 (the full HUD) adds to it.
 */
import { yawToward } from '../../../input/touch/aim-assist';
import type { HitView } from '../../../state/game-store';

export type { HitView };

/** How long the amount a hit took stays on the bar, ms. */
export const LOST_MS = 1600;
/** How long the hit's direction shows, ms. */
export const HIT_MS = 1400;
/** At or below this share of health the player is hurt badly (the low state). */
export const LOW_FRACTION = 0.3;
/** Full health, out of a fight and rested: the card fades this long after the last hit, ms. */
export const FADE_AFTER_MS = 4000;
/** Stamina within this of full counts as full (it refills in small steps). */
const STAMINA_FULL_SLACK = 0.5;

export interface VitalsInput {
  health: number;
  healthMax: number;
  /** Null before the first stats sync. */
  stamina: number | null;
  staminaMax: number | null;
  exhausted: boolean;
  /** A hostile is near or coming (`selectThreat`). */
  inFight: boolean;
  lastHit: HitView | null;
  now: number;
}

export interface VitalsView {
  /** Whole points, as the number reads. */
  health: number;
  healthMax: number;
  /** 0..1 */
  fraction: number;
  /** The share a fresh hit took, drawn on the bar after the fill, and its amount. */
  lost: { amount: number; from: number; to: number } | null;
  low: boolean;
  /** Null while stamina is full and the player is not too tired (it shows only while it moves). */
  stamina: { fraction: number; tired: boolean } | null;
  /** False: faded out (full health, rested and nothing happening). */
  shown: boolean;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * The health number shown for `h` (#296 round 12 final review: rounded up, 99.6 showed 100 beside
 * "−1", and a number that doesn't move after a hit reads as broken). Rounded down, but never 0
 * while alive.
 */
export function shownHealth(h: number): number {
  if (h <= 0) return 0;
  return Math.max(1, Math.floor(h + 1e-6));
}

export function vitalsView(i: VitalsInput): VitalsView {
  const max = Math.max(1, i.healthMax);
  const health = shownHealth(i.health);
  const fraction = clamp01(i.health / max);
  const age = i.lastHit ? i.now - i.lastHit.at : Infinity;
  const hit = i.lastHit;
  const lost =
    hit && age < LOST_MS && hit.amount > 0
      ? (() => {
          const after = hit.health ?? i.health;
          // What the shown number drops by, so "−N" and the number always agree (at least 1).
          return {
            amount: Math.max(1, shownHealth(after + hit.amount) - shownHealth(after)),
            from: clamp01((after + hit.amount) / max),
            to: clamp01(after / max),
          };
        })()
      : null;
  const staminaMax = i.staminaMax ?? 0;
  const moving =
    i.stamina !== null && staminaMax > 0 && i.stamina < staminaMax - STAMINA_FULL_SLACK;
  const stamina =
    moving || i.exhausted
      ? {
          fraction: staminaMax > 0 && i.stamina !== null ? clamp01(i.stamina / staminaMax) : 0,
          tired: i.exhausted,
        }
      : null;
  const full = health >= Math.floor(max);
  return {
    health,
    healthMax: Math.round(max),
    fraction,
    lost,
    low: health > 0 && fraction <= LOW_FRACTION,
    stamina,
    shown: !full || i.inFight || stamina !== null || age < FADE_AFTER_MS,
  };
}

export type HitSide = 'FRONT' | 'RIGHT' | 'BEHIND' | 'LEFT';

/**
 * Where a hit came from on screen, in degrees clockwise from straight up (ahead): 90 is the
 * player's right, 180 behind. `yaw` is the look (the camera's), so the mark turns with the view.
 */
export function hitBearing(
  me: { x: number; z: number; yaw: number },
  from: { x: number; z: number },
): number {
  // `yawToward` and `yaw` grow turning left (sim convention: 0 faces -Z), screen degrees right.
  const rel = yawToward(me.x, me.z, from.x, from.z) - me.yaw;
  let deg = (-rel * 180) / Math.PI;
  deg = ((((deg + 180) % 360) + 360) % 360) - 180;
  return deg === -180 ? 180 : deg;
}

export function hitSide(deg: number): HitSide {
  const a = Math.abs(deg);
  if (a <= 45) return 'FRONT';
  if (a >= 135) return 'BEHIND';
  return deg > 0 ? 'RIGHT' : 'LEFT';
}

/**
 * The hit mark's ring round the aim point, px (#296 round 8: further out, 128 from 105, so the
 * slash reads as a pointer on a dial round the aim point rather than a shape beside it).
 */
export const HIT_RING = 128;
/** How far the ring's drawn arc runs each way round from the slash, degrees. */
export const HIT_ARC = 55;
/** The slash (#337 review: a short tapered blade, not an arc): its length and widest, px. */
export const HIT_SLASH_LENGTH = 36;
export const HIT_SLASH_WIDTH = 12;
/** The wedge's knife cuts (#296 round 6): where they start along it (0 inner end, 1 point), on
 *  the near side and on the far side, how wide they open and how deep and far toward the point
 *  they reach, as parts of the wedge. */
const HIT_NICKS = [0.2, 0.46] as const;
const HIT_NICKS_FAR = [0.33] as const;
const HIT_NICK_WIDTH = 0.08;
const HIT_NICK_DEPTH = 0.55;
const HIT_NICK_LEAN = 0.13;

interface Box {
  top: number;
  bottom: number;
}

/**
 * How far below the aim point the ring reaches (#337): it never crosses the player. Above their
 * head when there is room for a readable arc (upright, the camera keeps them low), otherwise
 * under their feet (sideways, the head is level with the aim point), and never lower than
 * `floorY` (the safe area's bottom, less the arrowhead).
 */
export function ringBelow(crossY: number, player: Box | null, floorY: number): number {
  if (!player) return Math.min(HIT_RING, floorY - crossY);
  const overHead = player.top - crossY - 12;
  if (overHead >= 44) return Math.min(HIT_RING, overHead);
  return Math.max(HIT_RING / 2, Math.min(player.bottom - crossY + 14, floorY - crossY));
}

/**
 * How far above the aim point the ring reaches (#397 review of the fight films: it ran under the
 * cards at the top). The slash's point stands `HIT_SLASH_LENGTH / 2` out past the ring, so the
 * ring stops that far, and a gap more, under the lowest card over it (any card across the ring's
 * width that ends above the aim point), but never under half its size, where it would no longer
 * read as a ring.
 */
export function ringAbove(
  crossX: number,
  crossY: number,
  cards: readonly { left: number; top: number; right: number; bottom: number }[],
): number {
  const over = cards.filter(
    (c) => c.right > crossX - HIT_RING && c.left < crossX + HIT_RING && c.bottom <= crossY,
  );
  if (over.length === 0) return HIT_RING;
  const room =
    crossY - Math.max(...over.map((c) => c.bottom)) - HIT_SLASH_LENGTH / 2 - RING_CARD_GAP;
  return Math.max(HIT_RING / 2, Math.min(HIT_RING, room));
}

/** Room kept between the slash's point and a card over it, px. */
export const RING_CARD_GAP = 6;

/** How far round the ring the slash may turn off its true bearing first, then at most, degrees. */
const HIT_TURNS_NEAR = [0, -10, 10, -20, 20, -30, 30, -40, 40] as const;
const HIT_TURNS_FAR = [-50, 50, -60, 60, -70, 70, -80, 80, -90, 90] as const;
/**
 * How far out from the ring the slash may be drawn when the ring itself has no clear place
 * (#397: on a small window the cards and the player can cover every place within 40 degrees),
 * px; a little in as a last try.
 */
const HIT_PUSHES = [0, 20, 40, 64, -20] as const;

type Rect = { left: number; top: number; right: number; bottom: number };

/**
 * The hit mark (#337 review; #296 round 6: a cut wedge): one short tapered slash on the ring round
 * (`cx`, `cy`), at `deg` clockwise from up, its point out towards where the blow came from and its
 * wide end towards the aim point, as an SVG path in screen px. The ring is `HIT_RING` wide and
 * above the aim point and `below` deep under it, blending at the sides.
 *
 * A hit always shows its direction (#397: on the 640 × 360 spar page none was drawn at 45
 * degrees). The slash keeps off `avoid` (the player) and the HUD's `cards`, and inside `screen`
 * when given, trying in turn:
 * - its own bearing, then up to 40 degrees round, at each on the ring or else further out;
 * - then up to 90 degrees round;
 * - and only then off the player alone, over a card rather than nowhere.
 * With none of those (the player covering the whole screen), it is drawn on its bearing.
 */
export function hitSlashPath(
  deg: number,
  cx: number,
  cy: number,
  below: number,
  avoid: Rect | null = null,
  above: number = HIT_RING,
  cards: readonly Rect[] = [],
  screen: { width: number; height: number } | null = null,
): string {
  const PAD = 6;
  const f = (p: readonly [number, number]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  const w = HIT_SLASH_WIDTH / 2;
  const slash = (turn: number, push: number): [number, number][] => {
    const a = ((deg + turn) * Math.PI) / 180;
    const c = Math.cos(a);
    const ry = c >= 0 ? HIT_RING + (above - HIT_RING) * c : HIT_RING + (below - HIT_RING) * -c;
    const ox = Math.sin(a) * HIT_RING;
    const oy = -c * ry;
    const len = Math.hypot(ox, oy) || 1;
    // Along the line out from the aim point, and across it.
    const ux = ox / len;
    const uy = oy / len;
    const r0 = len + push - HIT_SLASH_LENGTH / 2;
    const at = (r: number, side: number): [number, number] => [
      cx + ux * r - uy * side,
      cy + uy * r + ux * side,
    ];
    // #296 round 6 review: a clean, sharp wedge, square at the inner end and straight to the
    // point, with deliberate knife cuts like the club glyph's: V nicks into one edge, leaning to
    // the point, so the mark is the game's, not a torn smear.
    const L = HIT_SLASH_LENGTH;
    const edge = (t: number, side: number): [number, number] => at(r0 + L * t, side * w * (1 - t));
    const nick = (t: number, side: number) => [
      edge(t, side),
      // Its deepest point: part way in from the edge where it reaches, toward the point.
      at(r0 + L * (t + HIT_NICK_LEAN), side * w * (1 - t - HIT_NICK_LEAN) * (1 - HIT_NICK_DEPTH)),
      edge(t + HIT_NICK_WIDTH, side),
    ];
    return [
      at(r0, -w),
      ...HIT_NICKS.flatMap((t) => nick(t, -1)),
      at(r0 + L, 0),
      ...[...HIT_NICKS_FAR].reverse().flatMap((t) => nick(t, 1).reverse()),
      at(r0, w),
    ];
  };
  const clearOf = (keepOff: readonly Rect[]) => (pts: readonly [number, number][]) =>
    pts.every(
      ([x, y]) =>
        (screen === null ||
          (x >= PAD && y >= PAD && x <= screen.width - PAD && y <= screen.height - PAD)) &&
        !keepOff.some(
          (o) => x > o.left - PAD && x < o.right + PAD && y > o.top - PAD && y < o.bottom + PAD,
        ),
    );
  const all = clearOf(avoid === null ? cards : [avoid, ...cards]);
  const body = clearOf(avoid === null ? [] : [avoid]);
  const tries: [readonly number[], (pts: readonly [number, number][]) => boolean][] = [
    [HIT_TURNS_NEAR, all],
    [HIT_TURNS_FAR, all],
    [HIT_TURNS_NEAR, body],
    [HIT_TURNS_FAR, body],
  ];
  // Nearest the true bearing first: at each turn, on the ring and then further out.
  for (const [turns, clear] of tries)
    for (const turn of turns)
      for (const push of HIT_PUSHES) {
        const pts = slash(turn, push);
        if (clear(pts)) return `M ${pts.map(f).join(' L ')} Z`;
      }
  return `M ${slash(0, 0).map(f).join(' L ')} Z`;
}

/** A point on the ring at `deg` clockwise from up: `above` over, `below` under, blended. */
function ringPoint(
  deg: number,
  cx: number,
  cy: number,
  below: number,
  above: number = HIT_RING,
): [number, number] {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const ry = c >= 0 ? HIT_RING + (above - HIT_RING) * c : HIT_RING + (below - HIT_RING) * -c;
  return [cx + Math.sin(a) * HIT_RING, cy - c * ry];
}

/**
 * The ring the slash sits on (#296 round 8), drawn as a thin arc `HIT_ARC` degrees each way round
 * from it, as an SVG path in screen px. Where the arc would cross `avoid` (the player) or a card in
 * `cards` (#397 review) it breaks, so it never runs over the body or under a card.
 */
export function hitRingPath(
  deg: number,
  cx: number,
  cy: number,
  below: number,
  avoid: { left: number; top: number; right: number; bottom: number } | null = null,
  above: number = HIT_RING,
  cards: readonly { left: number; top: number; right: number; bottom: number }[] = [],
): string {
  const PAD = 6;
  const f = (p: readonly [number, number]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  const keepOff = avoid === null ? cards : [avoid, ...cards];
  let d = '';
  let pen = false;
  for (let t = deg - HIT_ARC; t <= deg + HIT_ARC + 0.01; t += 2.5) {
    const p = ringPoint(t, cx, cy, below, above);
    const blocked = keepOff.some(
      (o) =>
        p[0] > o.left - PAD && p[0] < o.right + PAD && p[1] > o.top - PAD && p[1] < o.bottom + PAD,
    );
    if (blocked) {
      pen = false;
      continue;
    }
    d += `${pen ? ' L ' : d ? ' M ' : 'M '}${f(p)}`;
    pen = true;
  }
  return d;
}
