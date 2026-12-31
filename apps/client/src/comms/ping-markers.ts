/**
 * World markers for pings (#87), drawn as pooled HTML over the canvas rather than in the 3D
 * scene: fog, grading, grain and darkness never touch them, so they stay readable at night, and
 * they cost no shader programs, draw calls or GPU memory. Each frame projects every live ping
 * through the camera and moves its element with a transform; elements are reused from a pool,
 * so after warm-up nothing is created per ping or per frame.
 *
 * A marker off screen (or behind the camera) sits on the screen's edge with an arrow pointing
 * to it. Every marker shows its type and the distance from the local player.
 *
 * A `ring` marker (a downed teammate; #296 round 12 redesign) takes one of three forms, chosen
 * each frame by `ringMode`. Its words (who, how long, how far) are always in the fixed rows at
 * the top of the screen (`TeammateRows`), so the marker carries none:
 * - `ground`: within `GROUND_RING_M` with any of the body on screen: no disc and no arrow. A ring
 *   on the ground round the body's chest (the gather ring's shape, in the downed pink), its arc
 *   what is left of their time. The ring is drawn in the 3D scene (`DownedGroundRings`), so the
 *   characters standing in front of it hide it; this layer says where (`grounds`). When less
 *   than half of it would be in the clear (on screen, off the controls and the local player),
 *   the body's own outline is brightened in the pink instead (`outlines`).
 * - `stem`: farther, with the body on screen: a 44 px disc lifted clear above the body (and the
 *   local player, the controls and other discs), a stem down to a foot on the body.
 * - `edge`: off screen, behind the camera, or wholly under a control: a disc on the screen's
 *   edge, its arrow aimed from where the disc ends up (after sliding clear of the controls and
 *   of other teammates' discs) to the body's true place.
 * Two teammates never share a disc: each disc placed in a frame is kept off by the next. It never
 * fades below `DOWNED_MIN_OPACITY`.
 */
import { resolveText, type PingIcon } from '@fch/content';
import { Vector3, type Camera } from 'three';
import { livePings, type PingEntry } from './comms-store';
import { groundDistance, type Vec3 } from './ping-aim';
import { pingTypeById } from './ping-bridge';
import { glyphSvg, type StatusIcon } from './ping-glyphs';
import styles from './ping-markers.module.css';

/** Elements made up front (each player has at most a few live pings). */
export const WARM_POOL = 8;
/**
 * Room kept between a marker's label and the safe area's side, CSS px: the cards' own margin
 * (#397 blind review: an edge label ran 18 px past the clock card's right side).
 */
const LABEL_MARGIN = 24;
/** From the badge's centre to the label's near side, CSS px (`.label`'s 23 px in the CSS). */
const LABEL_OFFSET = 23;
/**
 * The same on the screen's edge (`.marker[data-edge='true'] .label`), CSS px: 10 px clear of the
 * disc, so the label never touches it or its arrow (#397 blind review, rule 6).
 */
export const EDGE_LABEL_OFFSET = 29;
/** The largest a marker is drawn (its distance scale), for room kept round its label. */
const LABEL_SCALE_MAX = 1.1;
/** The smallest (a far marker): its label then stands nearer its disc. */
const LABEL_SCALE_MIN = 0.82;
/** The distance under an off-screen teammate's edge disc: its half width and height, CSS px. */
const EDGE_DISTANCE_HALF_W = 26;
const EDGE_DISTANCE_H = 18;

/** Screen-edge inset for markers that are off screen, CSS px. */
const EDGE = 44;
/** The badge floats this far above the ground point, metres. */
const BADGE_RISE = 1.6;
/** The local player's height for keeping markers off them, metres (head and shoulders). */
const PLAYER_HEIGHT = 1.8;
/**
 * The marker's footprint around the badge's centre, CSS px at scale 1: its labels stack above the
 * badge (about 56 px with the name line) and run up to about 70 px either side.
 */
const MARK_ABOVE = 64;
const MARK_HALF_WIDTH = 70;
/**
 * How far an on-screen marker moves up or down to clear a touch button, a card or the counter,
 * CSS px; past that it takes the edge form (#397).
 */
const ON_SCREEN_SHIFT_MAX = 120;
/** Room kept between a marker and a HUD card above it, CSS px. */
const CARD_GAP = 4;
/** Gap kept between a lifted marker's badge and the player's head, CSS px. */
const HEAD_GAP = 10;
/** A placed ping's badge half size, CSS px (`.badge`: 38 px across). */
const BADGE_HALF = 19;
/** The longest stem, CSS px: long enough to reach the ground under a marker lifted over the player. */
const STEM_MAX = 320;
/** The last part of a ping's life, ms, over which its marker fades out. */
const FADE_MS = 2500;
/** A downed teammate's marker is never fainter than this (#296 round 8), near or far. */
export const DOWNED_MIN_OPACITY = 0.85;
/** A ring marker's disc radius, CSS px (`.marker[data-layout='ring'] .badge`: 44 px across). */
export const RING_RADIUS = 22;
/** The ring's circumference in its 44-unit view box (radius 19), for its dash. */
const RING_LENGTH = 2 * Math.PI * 19;
/** How high a ring marker's disc sits over the body it marks, metres: a short stem below. */
export const RING_RISE = 1.1;
/** How far beside the local player's outline a hidden teammate's stem stands, CSS px. */
export const FOOT_CLEAR = 10;
/** A ring marker's stem is never longer than this, CSS px: close up, the disc stays on the body. */
export const RING_STEM_MAX = 40;
/**
 * Room kept round a marker on the screen's edge, its disc and its label, from the controls, CSS px
 * (#397 blind review: a label wedged between JUMP and USE; gaps of 7 and 14 px on the bottom).
 */
const EDGE_CLEAR_GAP = 24;

/** A stem's foot dot shows only this close to its thing across the screen, CSS px (#397). */
export const DOT_ON_THING = 12;
/** ...and with at least this much stem below the disc, CSS px, or the disc covers it (#397). */
export const DOT_CLEAR = 8;
/** The shortest stem a disc over its thing in view has, CSS px (#397 rule 7: never none). */
export const STEM_MIN_ON = 12;
/** Room between a stem's end point and the top of its thing, CSS px (#397 rule 7). */
export const END_GAP = 6;

/**
 * Room kept round a teammate's edge disc from the controls, CSS px: a small button's width
 * (#397 blind review: a downed teammate's disc among the action buttons read as one of them).
 */
export const RING_EDGE_CLEAR = 52;
/**
 * Room kept round an edge marker, disc and label, from the cards (health, the clock, the guide):
 * the review's 24 px is from the controls. Upright, 24 px from the cards too left no room on the
 * top edge between the health card and the clock, and what was ahead and above slid down a side.
 */
const EDGE_CARD_GAP = 8;
/**
 * #296 round 10 review: a ring marker's disc rises straight up off the body, its stem growing,
 * when it would cover the local player or a touch control; never longer than this, CSS px (past
 * it, the edge form).
 */
export const RING_LIFT_MAX = 120;
/**
 * How far over a body's ground point a stem's disc starts at most, CSS px, before it rises clear
 * of the controls: with the lift, its stem stays under 300 px (#397: 370 px close by, upright).
 * With no lift the stem is then at most `STEM_SHORT` (126 + `LIFT_GAP` + `RING_STEM_MIN`): the
 * body's box stood more than 150 px over its ground point close by, its far corners mostly empty
 * ground, and the stem reached 174 px on the upright turn with nothing in its way.
 */
export const BODY_RISE_MAX = 126;
/** Half the box kept clear round a downed body's drawn chest by a stem's disc, CSS px. */
const CHEST_CLEAR = 14;
/**
 * The longest stem in the ordinary case, CSS px (#397, the supervisor: 300 px is over a third of
 * an upright screen and reads as a line across the picture). Past it, a nearer spot is tried
 * first: the foot moved along the body (`FOOT_SHIFT_MAX`), then the disc beside the character the
 * stem would climb over. Only with neither clear does a stem grow longer (to about 300 px).
 */
export const STEM_SHORT = 150;
/** How far a stem's foot may move along the body, either way, for a shorter stem, CSS px. */
export const FOOT_SHIFT_MAX = 24;
/** Room kept between a ring marker's disc and what it rises clear of, CSS px. */
const LIFT_GAP = 6;
/** Hysteresis: a lifted disc comes back down only once this much more room is clear, CSS px. */
const LIFT_HOLD = 12;
/** The lift eases to its new length over about 150 ms (this time constant), ms. */
const LIFT_EASE_MS = 50;

/** A ring marker's name above its disc: its bottom this far over the disc's middle, CSS px. */
export const RING_NAME_OFFSET = 26;
/** On the ground ring, the name's bottom this far over the lying body's drawn top, CSS px. */
const NAME_BODY_GAP = 6;
/** The least room a name is given where the page cannot measure it (tests), CSS px. */
const NAME_MIN_HALF = 24;
const NAME_MIN_HEIGHT = 18;

/** Within this many metres, with the body on screen, a downed teammate gets a ground ring. */
export const GROUND_RING_M = 3;
/** Held this far past `GROUND_RING_M` once on the ground ring, so it doesn't flicker, metres. */
const GROUND_RING_HOLD = 0.4;
/** A downed body as a box round its ground point: half its length each way, and its height, m. */
export const BODY_HALF = 0.9;
export const BODY_HEIGHT = 0.5;
/**
 * The ground ring's radius round the body's chest, metres (#296 round 12 review: at 1.05 m round
 * the whole body it ran under Crouch and Dodge and read as a second joystick).
 */
export const GROUND_RING_RADIUS = 0.55;
/** Points round the ring tested for being in the clear. */
const CLEAR_SAMPLES = 32;
/**
 * Below this share of the ring clear of the touch controls the body's outline is lit instead
 * (round 12 final set: a ring round the stick's base, mostly outside it, still read as a second
 * joystick).
 */
export const RING_CLEAR_MIN = 0.75;
/** And below this share once the local player's own box is counted too (round 12 review). */
export const RING_CLEAR_ANY = 0.5;
/** A ground ring with less than this share in the frame gives way to the edge form (rule 5). */
export const RING_IN_FRAME_MIN = 0.5;
/** Back to the ring only this much above either (so it doesn't flicker between the two). */
const RING_CLEAR_HYSTERESIS = 0.1;
/**
 * A ring point this close to a control (CSS px) counts as covered (round 12 final set: upright,
 * a ring round the stick's base, mostly outside it, still read as a second joystick).
 */
const RING_COVER_MARGIN = 12;
/**
 * A ring marker's pulse at its widest, CSS px (the disc's 22 px pulse ring scaled by 1.45, its
 * 2 px stroke and a gap): what a disc on the edge keeps off the controls.
 */
export const RING_PULSE_RADIUS = 38;
/** The shortest stem from a lifted disc down to the body, CSS px. */
export const RING_STEM_MIN = 18;
/** Discs on the edge stay this far apart, centre to centre, CSS px (each keeps its own time). */
export const DISC_SPACING = 2 * 22 + 8;

/** The three forms of a ring marker (see the file's comment). */
export type RingMode = 'ground' | 'stem' | 'edge';

/** Whether any of `parts` lies over any of `boxes`. */
function overlapsAny(parts: readonly ScreenBox[], boxes: readonly ScreenBox[]): boolean {
  return parts.some((a) =>
    boxes.some((b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom),
  );
}

/**
 * Which form a downed teammate's marker takes: `body` is their body's box on screen (null when
 * it is behind the camera), `view` the screen, `controls` the touch controls' boxes. `wasGround`
 * holds the ground ring a little past its distance.
 */
export function ringMode(
  metres: number,
  body: ScreenBox | null,
  view: ScreenBox,
  controls: readonly ScreenBox[],
  wasGround = false,
): RingMode {
  if (!body) return 'edge';
  const onScreen =
    body.right > view.left &&
    body.left < view.right &&
    body.bottom > view.top &&
    body.top < view.bottom;
  if (!onScreen) return 'edge';
  // Wholly under one control, or under the controls together with no gap between them.
  const visible = visiblePart(body, view, controls);
  if (visible < 0.02) return 'edge';
  return metres >= 0 && metres <= GROUND_RING_M + (wasGround ? GROUND_RING_HOLD : 0)
    ? 'ground'
    : 'stem';
}

/** About what share of `box` on `view` no control covers (sampled on a 6 × 6 grid). */
export function visiblePart(box: ScreenBox, view: ScreenBox, covers: readonly ScreenBox[]): number {
  let seen = 0;
  const n = 6;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = box.left + ((i + 0.5) / n) * (box.right - box.left);
      const y = box.top + ((j + 0.5) / n) * (box.bottom - box.top);
      if (x < view.left || x > view.right || y < view.top || y > view.bottom) continue;
      if (covers.some((c) => x >= c.left && x <= c.right && y >= c.top && y <= c.bottom)) continue;
      seen++;
    }
  }
  return seen / (n * n);
}

/**
 * How far a ring marker's disc (centre `x`, `y`, radius `r`) must rise straight up so it covers
 * none of `boxes` (with `gap` round it), CSS px: 0 if clear. Rising past one box can meet another
 * above it, so it keeps rising until clear (or past `max`, returned as is).
 */
export function liftClear(
  x: number,
  y: number,
  r: number,
  boxes: readonly ScreenBox[],
  gap: number,
  max: number,
): number {
  let lift = 0;
  for (let i = 0; i < 8; i++) {
    const cy = y - lift;
    const hit = boxes.find(
      (b) =>
        x + r + gap > b.left &&
        x - r - gap < b.right &&
        cy + r + gap > b.top &&
        cy - r - gap < b.bottom,
    );
    if (!hit) return lift;
    lift = y - (hit.top - gap - r);
    if (lift > max) return lift;
  }
  return lift;
}

/** A screen box, CSS px. */
/**
 * The nearest height for an on-screen marker whose parts (`parts(y)`: its disc and label with the
 * disc at height y) cover none of `boxes` with `gap` round them, inside `lo`..`hi` (the disc's
 * height), at most `max` from `y`, up before down at the same distance; or null when there is
 * none (#397, the supervisor's play: "CAMP FIRE 111 m" half under Light, "SUPPLY CRATE 20 m"
 * under Use). Up first: the stem still joins it to the ground below.
 */
export function clearHeight(
  y: number,
  parts: (y: number) => readonly ScreenBox[],
  boxes: readonly ScreenBox[],
  gap: number,
  lo: number,
  hi: number,
  max: number,
  step = 4,
): number | null {
  const covers = (cy: number) =>
    parts(cy).some((p) =>
      boxes.some(
        (b) =>
          p.right + gap > b.left &&
          p.left - gap < b.right &&
          p.bottom + gap > b.top &&
          p.top - gap < b.bottom,
      ),
    );
  if (y >= lo && y <= hi && !covers(y)) return y;
  for (let d = step; d <= max; d += step) {
    for (const cy of [y - d, y + d]) if (cy >= lo && cy <= hi && !covers(cy)) return cy;
  }
  return null;
}

export interface ScreenBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The screen's safe-area insets, CSS px. */
export interface EdgeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NO_INSETS: EdgeInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * Where a marker on the screen's edge goes so its disc (`half` each way) covers none of `boxes`
 * (#296 round 10: the touch controls). It slides along the edge, the nearest clear spot first,
 * inside `rect` (the edge's line: its centre's limits), round the corners onto the next edges
 * when nothing on its own is clear (#393: upright, the bottom edge between the stick and the
 * buttons is too narrow for a label, so a marker behind the player sat on both). If nothing on
 * the whole edge is clear, it stays. Only on the edge: on screen, a marker stays on what it marks.
 */
const sameBox = (a: ScreenBox, b: ScreenBox): boolean =>
  a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;

export function slideAlongEdge(
  x: number,
  y: number,
  half: number,
  rect: ScreenBox,
  boxes: readonly ScreenBox[],
  label?: (cx: number, cy: number) => ScreenBox,
  ok?: (cx: number, cy: number) => boolean,
): { x: number; y: number } {
  const over = (a: ScreenBox, b: ScreenBox) =>
    a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  // The disc, and its label when given (#393: a label under the disc slid behind Light and Jump).
  // A spot `ok` turns down counts as covered (#397 rule 1: never where the arrow points inward).
  const covers = (cx: number, cy: number) => {
    if (ok && !ok(cx, cy)) return true;
    const d = { left: cx - half, right: cx + half, top: cy - half, bottom: cy + half };
    const l = label?.(cx, cy);
    return boxes.some((b) => over(d, b) || (l !== undefined && over(l, b)));
  };
  if (!covers(x, y)) return { x, y };
  // The edge as one loop, clockwise from the top left corner.
  const w = Math.max(0, rect.right - rect.left);
  const h = Math.max(0, rect.bottom - rect.top);
  const loop = 2 * (w + h);
  if (loop <= 0) return { x, y };
  const at = (t: number): { x: number; y: number } => {
    const u = ((t % loop) + loop) % loop;
    if (u < w) return { x: rect.left + u, y: rect.top };
    if (u < w + h) return { x: rect.right, y: rect.top + (u - w) };
    if (u < 2 * w + h) return { x: rect.right - (u - w - h), y: rect.bottom };
    return { x: rect.left, y: rect.bottom - (u - 2 * w - h) };
  };
  // Where (x, y) is on the loop: the side it is on (the nearest).
  const sides = [
    { d: Math.abs(y - rect.top), t: x - rect.left },
    { d: Math.abs(x - rect.right), t: w + (y - rect.top) },
    { d: Math.abs(y - rect.bottom), t: w + h + (rect.right - x) },
    { d: Math.abs(x - rect.left), t: 2 * w + h + (rect.bottom - y) },
  ];
  const start = sides.reduce((a, b) => (b.d < a.d ? b : a)).t;
  for (let d = 4; d <= loop / 2; d += 4) {
    for (const t of [start - d, start + d]) {
      const p = at(t);
      if (!covers(p.x, p.y)) return p;
    }
  }
  return { x, y };
}

/** One try of `slideOff`: the disc's half size, what it keeps off, and its label (if any). */
export interface EdgeTry {
  half: number;
  boxes: readonly ScreenBox[];
  label?: (cx: number, cy: number) => ScreenBox;
  /** Spots this try may take (all when absent). */
  ok?: (cx: number, cy: number) => boolean;
  /** The edge's line for this try, when not the screen's (the free picture's edge, #397). */
  rect?: ScreenBox;
}

/**
 * The edge of the free picture on the side `n` points out of (#397, the supervisor's decision on
 * 27 sideways: where cards and buttons fill the right side, the disc sits left of that column, at
 * the height nearest its true direction, its arrow still pointing right; the same on the left).
 * `edge` with that side pulled in past every box touching it, or null when no box touches it or
 * no room is left.
 */
export function freeEdge(
  edge: ScreenBox,
  boxes: readonly ScreenBox[],
  n: { x: number; y: number },
  half: number,
): ScreenBox | null {
  if (n.x === 1) {
    const column = boxes.filter((b) => b.right > edge.right - half && b.left < edge.right + half);
    if (column.length === 0) return null;
    const right = Math.min(...column.map((b) => b.left)) - half;
    return right > edge.left + half * 4 ? { ...edge, right } : null;
  }
  if (n.x === -1) {
    const column = boxes.filter((b) => b.left < edge.left + half && b.right > edge.left - half);
    if (column.length === 0) return null;
    const left = Math.max(...column.map((b) => b.right)) + half;
    return left < edge.right - half * 4 ? { ...edge, left } : null;
  }
  return null;
}

/**
 * `slideAlongEdge` through `tries`, strictest first: the first spot clear of a try's boxes wins.
 * When none is clear, the last try's spot (#397, playable 7: with the top edge under the cards,
 * the sides under the buttons and the bottom under the preview's counter, no spot was clear of
 * everything, and the slide kept its start, on the stick). The last try should hold only what a
 * disc must never cover, the controls themselves, so what gives way first is the room round
 * them, the cards and the other discs.
 */
export function slideOff(
  x: number,
  y: number,
  rect: ScreenBox,
  tries: readonly EdgeTry[],
): { x: number; y: number; labelClear: boolean } {
  const over = (a: ScreenBox, b: ScreenBox) =>
    a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom;
  let spot = { x, y };
  for (const t of tries) {
    spot = slideAlongEdge(x, y, t.half, t.rect ?? rect, t.boxes, t.label, t.ok);
    const d = disc(spot.x, spot.y, t.half);
    const l = t.label?.(spot.x, spot.y);
    if (t.ok && !t.ok(spot.x, spot.y)) continue;
    // `labelClear`: the try that won kept the label clear too (a try without one did not look).
    if (!t.boxes.some((b) => over(d, b) || (l !== undefined && over(l, b))))
      return { ...spot, labelClear: l !== undefined };
  }
  return { ...spot, labelClear: false };
}

/**
 * The outward normal of the side of `rect` nearest (x, y): the way off the screen from a disc
 * on the edge's line there (#397 rule 1).
 */
export function edgeNormal(rect: ScreenBox, x: number, y: number): { x: number; y: number } {
  const sides = [
    { d: Math.abs(y - rect.top), n: { x: 0, y: -1 } },
    { d: Math.abs(x - rect.right), n: { x: 1, y: 0 } },
    { d: Math.abs(y - rect.bottom), n: { x: 0, y: 1 } },
    { d: Math.abs(x - rect.left), n: { x: -1, y: 0 } },
  ];
  return sides.reduce((a, b) => (b.d < a.d ? b : a)).n;
}

/** How far an arrow at `angle` must point out of its side, as the cosine (#397 rule 1). */
export const EDGE_ARROW_OUT_MIN = 0.2;

/**
 * Whether a disc at (x, y) on the edge's line `rect` with its arrow at `angle` points out of the
 * screen through the side it is on (#397 rule 1: a disc on the left edge pointing right read as
 * "here", not "over there").
 */
export function arrowOutward(rect: ScreenBox, x: number, y: number, angle: number): boolean {
  const ax = Math.cos(angle);
  const ay = Math.sin(angle);
  const n = edgeNormal(rect, x, y);
  if (ax * n.x + ay * n.y >= EDGE_ARROW_OUT_MIN) return true;
  // In a corner, out of either side that meets there does (a disc in the top right corner
  // pointing down and right, at something off the right side).
  const sides = [
    { d: Math.abs(y - rect.top), n: { x: 0, y: -1 } },
    { d: Math.abs(x - rect.right), n: { x: 1, y: 0 } },
    { d: Math.abs(y - rect.bottom), n: { x: 0, y: 1 } },
    { d: Math.abs(x - rect.left), n: { x: -1, y: 0 } },
  ];
  return sides.some((s) => s.d <= EDGE_CORNER && ax * s.n.x + ay * s.n.y >= EDGE_ARROW_OUT_MIN);
}

/** The least an arrow may point out of its side when no outward spot is free: along it. */
export const EDGE_ARROW_ALONG_MIN = -0.15;

/** How near a corner an edge disc counts as on both sides that meet there, CSS px. */
export const EDGE_CORNER = 24;

interface Marker {
  root: HTMLDivElement;
  badge: HTMLDivElement;
  glyph: HTMLDivElement;
  label: HTMLDivElement;
  name: HTMLSpanElement;
  distance: HTMLSpanElement;
  who: HTMLDivElement;
  stem: HTMLDivElement;
  arrow: HTMLDivElement;
  /** The ring's arc (a ring marker only). */
  arc: SVGCircleElement;
  /** What it shows now (to touch the DOM only on change). */
  pingId: number;
  shownName: string;
  shownMetres: number;
  /** Half the label's width, CSS px, measured after its text changes (-1: measure again). */
  labelHalf: number;
  /** How far the label is slid sideways to stay whole on screen, CSS px (#393). */
  labelShift: number;
  /** The label's height, CSS px (-1: measure again). */
  labelHeight: number;
  /** The label sits above the disc (an edge marker on the bottom edge, #393). */
  labelUp: boolean;
  /** The label left out: on screen it would lie on a card or a control (#397). */
  labelHidden: boolean;
  /** On screen over its thing, which is in view (#397 rule 7), as last placed. */
  onThing: boolean;
  /** Below its thing, its stem rising (#397 rule 7: its label would be lost under a top card). */
  flipped: boolean;
  /** A ring marker names `ringWho` past `whoBeyond` metres (#397), and whether it does now. */
  whoBeyond: number;
  ringWho: string;
  named: boolean;
  /** This frame, its name sits above its disc (set by `nameOverDisc`, written at the end). */
  nameOver: boolean;
  shownEdge: boolean | null;
  /** What is left of a ring marker's ring, 0 to 1, as drawn (-1 for other markers). */
  shownRing: number;
  /** A ring marker's rise off its body as drawn, and the one it eases to, CSS px. */
  lift: number;
  liftTo: number;
  /** A ring marker sent to the edge because rising would take more than `RING_LIFT_MAX`. */
  tooHigh: boolean;
  /** The side of the local player its foot went to while their body hides the teammate's. */
  side: -1 | 0 | 1;
  /** How far its stem's foot is moved along the body, CSS px (`FOOT_SHIFT_MAX`). */
  footDx: number;
  /** Beside a character because the stem over them would be long (`STEM_SHORT`). */
  besideLong: boolean;
  /** When it was last placed, ms (for the easing). */
  placedAt: number;
  /** A ring marker's form as drawn (null before its first frame, and for other markers). */
  mode: RingMode | null;
  /** How a `ground` form is drawn: a ring on the ground, or the body's outline lit. */
  groundLook: GroundLook | null;
}

/** How a `ground` form is drawn (see the file's comment). */
export type GroundLook = 'ring' | 'outline';

/**
 * A ground ring as an oval round a downed body (#397 rule 2): its centre, the unit direction of
 * its long axis on the ground, and its two half axes, m.
 */
export interface GroundOval {
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  along: number;
  across: number;
}

/** A ground ring the 3D scene draws this frame (`PingMarkerLayer.grounds`). */
export interface GroundRingSpec {
  /** The downed entity. */
  entityId: number;
  /** The ring's centre on the ground (under the chest), world metres. */
  x: number;
  y: number;
  z: number;
  /** What is left of their time, 1 to 0: the arc. */
  left: number;
  /** The marker's opacity (it fades as you reach them). */
  opacity: number;
  /** Their time is short: the ring is red (with the marker's ring and the row at the top). */
  urgent: boolean;
}

/**
 * How a marker looks when it is not a placed ping (#42: a downed teammate, a pack): its glyph,
 * its label (refreshed when it changes, for a countdown), colour, and the line under it.
 */
export interface MarkerLook {
  icon: PingIcon | StatusIcon;
  name: string;
  color: string;
  who?: string;
  /** How far the badge floats above the ground point, metres (`BADGE_RISE` if absent). */
  rise?: number;
  /**
   * How tall the thing it marks is drawn, metres above the ground point: the stem ends at its
   * top, not in its middle (#397 blind review, rule 4). Absent: the stem runs to the ground.
   */
  top?: number;
  /**
   * How wide the thing it marks is on the ground, metres (#397 rule 7): while it is in view (and
   * not in a fight), the scene rings it there too. Absent: no ring.
   */
  ground?: number;
  /**
   * A ring marker (#296 round 10): what is left of the time it marks, 1 (full) to 0. A compact
   * disc on the body with the ring round it; `name` and `who` are not drawn, except as below.
   */
  ring?: number;
  /**
   * A ring marker past this many metres names its `who` (#397, the supervisor: within reach the
   * REVIVE button names the teammate; a friend 15 m off in the grass must be found without the
   * top row). On the edge with the distance; over the body above the disc, unless that spot is
   * on a control, a card or another disc (it then gives way). The ground ring has no words.
   */
  whoBeyond?: number;
  /**
   * Use names this teammate now (REVIVE, or reviving them): no name on the marker, so the
   * button and the marker never both name them (#397, the supervisor: the hand-over at 1.85 m).
   */
  whoHidden?: boolean;
  /** A ring marker's time is short (`URGENT_SECONDS`): the ring turns red. */
  urgent?: boolean;
}

/** One marker to place: a live ping, or a status marker with its own look. */
export type MarkerEntry = PingEntry & { look?: MarkerLook };

/** A placed ping's look, from its content type. */
function typeLook(pingType: string): MarkerLook | null {
  const type = pingTypeById(pingType);
  return type ? { icon: type.icon, name: resolveText(type.name), color: type.color } : null;
}

/**
 * A status marker (#42: a pack, a downed teammate) fades as you reach what it marks, so the thing
 * itself shows. Placed pings keep full strength. #397 blind review of 2ec8df25: at 4 m it had
 * faded to a ghost before the thing's own ring took over (in reach, about 2 m), so it stays
 * whole down to `NEAR_FADE_FROM_M` and eases to `NEAR_FADE_MIN` at 2 m and closer.
 */
export const NEAR_FADE_FROM_M = 4;
export const NEAR_FADE_MIN = 0.6;
export function nearFade(pingType: string, metres: number, ring = false): number {
  if (!pingType.startsWith('status.') || metres < 0) return 1;
  const k = (metres - 2) / (NEAR_FADE_FROM_M - 2);
  const fade = Math.min(1, Math.max(NEAR_FADE_MIN, NEAR_FADE_MIN + (1 - NEAR_FADE_MIN) * k));
  return ring ? Math.max(DOWNED_MIN_OPACITY, fade) : fade;
}

const ground = new Vector3();
const feet = new Vector3();
const head = new Vector3();
const top = new Vector3();
/** The top of the thing a marker marks, projected (scratch). */
const stemTop = new Vector3();

export class PingMarkerLayer {
  readonly root: HTMLDivElement;
  private readonly pool: Marker[] = [];
  private readonly active = new Map<number, Marker>();
  private readonly nameOf: (playerId: string) => string | undefined;
  private readonly doc: Document;
  private readonly source: (now: number) => readonly MarkerEntry[];
  /** The screen's safe-area insets: the edge a marker goes to is inside them. None by default. */
  insets: () => EdgeInsets = () => NO_INSETS;
  /**
   * Screen boxes a marker on the edge slides clear of (the touch controls: #296 round 10). Set
   * by the scene; none by default.
   */
  edgeClear: () => readonly ScreenBox[] = () => [];
  /**
   * The HUD's cards (health, the clock, the guide, the card after waking): a marker on screen
   * that would sit under one moves down to just below it (#393: the woke card hid YOUR PACK).
   */
  cardClear: () => readonly ScreenBox[] = () => [];
  /**
   * The ring and the name card of the thing Use acts on (#397 blind review, rule 2): a marker on
   * the edge keeps its 24 px from them, as from a control. Markers on screen do not: one may be
   * on that very thing.
   */
  useClear: () => readonly ScreenBox[] = () => [];
  /**
   * Where a downed body's ground ring is centred: under its chest (set by the scene, which knows
   * the drawn body). Null, or unset: its ground point.
   */
  anchor: (entityId: number) => Vec3 | null = () => null;
  /**
   * The ground ring's oval round a downed body as drawn (#397 rule 2: it surrounds the body), set
   * by the scene. Null, or unset: the round ring at `anchor`.
   */
  oval: (entityId: number) => GroundOval | null = () => null;
  /**
   * Whether a downed teammate's body is drawn plainly enough to ring and outline (#397 blind
   * review: faded for the camera, only its outline showed, like glass, a ring round empty
   * ground). Not seen, the marker stands above where they lie, with its stem.
   */
  seen: (entityId: number) => boolean = () => true;
  /**
   * Where the other standing characters are (Hollowed, teammates on their feet; not the local
   * player, not the downed). A stem whose foot would land on one standing nearer the camera than
   * what it marks takes the form it takes behind the local player instead (#397 blind review of
   * 2ec8df25, must 3: the rescue marker's stem ended on a Hollowed's chest, the friend 50 m behind).
   */
  standing: () => readonly Vec3[] = () => [];
  /** The ground rings to draw this frame (refilled by every `update`). */
  readonly grounds: GroundRingSpec[] = [];
  /** The downed bodies whose outline is lit this frame instead of a ring. */
  readonly outlines: number[] = [];
  /**
   * The marked things in view this frame with a width on the ground (`MarkerLook.ground`), in the
   * order placed (#397 rule 7: the scene rings them there too). Refilled by every `update`.
   */
  readonly inView: { pingId: number; x: number; y: number; z: number; radius: number }[] = [];
  /** Whether motion is reduced: a ring marker's lift then goes straight there. */
  reducedMotion: () => boolean = () =>
    this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  /**
   * `source` gives the markers to place each frame: the live pings by default; another layer
   * draws status markers the same way (#42).
   */
  constructor(
    host: HTMLElement,
    nameOf: (playerId: string) => string | undefined,
    source: (now: number) => readonly MarkerEntry[] = livePings,
    testId = 'ping-markers',
  ) {
    this.doc = host.ownerDocument;
    this.nameOf = nameOf;
    this.source = source;
    this.root = this.doc.createElement('div');
    this.root.className = styles.layer!;
    this.root.setAttribute('aria-hidden', 'true');
    this.root.dataset.testid = testId;
    host.appendChild(this.root);
    for (let i = 0; i < WARM_POOL; i++) this.pool.push(this.make());
  }

  /** Elements in the layer, in use or pooled (tests). */
  get size(): number {
    return this.pool.length + this.active.size;
  }

  /**
   * Place every live ping's marker for this frame. `player` is the local player (distances are
   * from them), or null before they appear.
   */
  update(
    camera: Camera,
    player: Vec3 | null,
    now: number = performance.now(),
    width: number = this.doc.defaultView?.innerWidth ?? 0,
    height: number = this.doc.defaultView?.innerHeight ?? 0,
    placed: ScreenBox[] = [],
  ): void {
    const pings = this.source(now);
    this.grounds.length = 0;
    this.outlines.length = 0;
    this.inView.length = 0;
    // Release markers whose ping went away.
    for (const [id, marker] of this.active) {
      if (!pings.some((p) => p.pingId === id)) this.release(id, marker);
    }
    // The markers placed this frame, in this layer and (passed in) the ones before it: each next
    // one keeps off them (#397 blind review: two markers never lie over each other; the first
    // placed keeps its place, so the source lists the most important first).
    for (const ping of pings) {
      const look = ping.look ?? typeLook(ping.pingType);
      if (!look) continue;
      let marker = this.active.get(ping.pingId);
      if (!marker) {
        marker = this.acquire(ping, look);
        this.active.set(ping.pingId, marker);
      } else if (marker.shownName !== look.name) {
        marker.shownName = look.name;
        if (look.ring === undefined) {
          marker.name.textContent = look.name;
          marker.labelHalf = -1;
          marker.labelHeight = -1;
        }
      }
      if (look.ring !== undefined) {
        this.drawRing(marker, look.ring, look.urgent ?? false);
        this.placeRing(
          marker,
          ping,
          look.ring,
          look.urgent ?? false,
          camera,
          player,
          now,
          width,
          height,
          placed,
          look.whoHidden === true,
        );
        continue;
      }
      this.place(
        marker,
        ping,
        camera,
        player,
        now,
        width,
        height,
        look.rise ?? BADGE_RISE,
        placed,
        look.top ?? 0,
      );
      if (look.ground !== undefined && marker.onThing)
        this.inView.push({
          pingId: ping.pingId,
          x: ping.x,
          y: ping.y,
          z: ping.z,
          radius: look.ground,
        });
    }
  }

  dispose(): void {
    this.active.clear();
    this.pool.length = 0;
    this.root.remove();
  }

  private place(
    m: Marker,
    ping: PingEntry,
    camera: Camera,
    player: Vec3 | null,
    now: number,
    width: number,
    height: number,
    rise: number,
    placed: ScreenBox[] = [],
    thingTop = 0,
  ): void {
    ground.set(ping.x, ping.y, ping.z).project(camera);
    top.set(ping.x, ping.y + rise, ping.z).project(camera);
    // Behind the camera, projection mirrors the point: flip it so the arrow points the right way.
    const behind = ground.z > 1;
    const gx = ((behind ? -ground.x : ground.x) + 1) * 0.5 * width;
    const gy = (1 - (behind ? -ground.y : ground.y)) * 0.5 * height;
    let bx = (top.x + 1) * 0.5 * width;
    let by = (1 - top.y) * 0.5 * height;
    const edge = this.edgeLine(width, height);
    const inside = bx >= edge.left && bx <= edge.right && by >= edge.top && by <= edge.bottom;
    // The thing itself in view (#397 blind review: YOUR PACK on the path ahead, its marker on
    // the edge pointing away): its ground point in front of the camera and inside the edge's
    // line. Then its marker is pinned on it with its stem, never on the edge, even when the
    // point it floats at is above the frame or nothing near is clear.
    // A thing under a touch control or a card is not in plain view: its marker may take the
    // edge form, clear of them (the supervisor's rule: "unobstructed by the margin").
    // Inside the frame (the safe area), not only inside the edge's margin: a camp fire at the
    // very side of the picture (ring/supply-crate-upright-night) had its edge marker's name
    // drawn over the fire itself. Its disc then stands in from the side by the margin.
    const frame = this.insets();
    // Its top too, where the stem would end (#397 blind review, 02 upright: the crate's ground
    // point just clear of LIGHT, the crate itself under it and the stem ending in the button).
    let ty = gy;
    if (thingTop > 0 && !behind) {
      stemTop.set(ping.x, ping.y + thingTop, ping.z).project(camera);
      ty = Math.min(gy, (1 - stemTop.y) * 0.5 * height);
    }
    const thingInView =
      !behind &&
      gx >= frame.left &&
      gx <= width - frame.right &&
      gy >= frame.top &&
      gy <= height - frame.bottom &&
      !this.edgeClear().some(
        (b) =>
          gx > b.left - CARD_GAP &&
          gx < b.right + CARD_GAP &&
          gy > b.top - CARD_GAP &&
          ty < b.bottom + CARD_GAP,
      );
    // Under a touch control (not a card, up for a few seconds): the edge form beside it, never a
    // stem ending in the button (#397 blind review, 02 upright: the crate under LIGHT).
    const cardBoxes = this.cardClear();
    // The thing (x = gx), or the foot of a stem that would stand at x.
    const underControl = (x: number) =>
      !behind &&
      this.edgeClear().some(
        (b) =>
          !cardBoxes.some((c) => sameBox(c, b)) &&
          x > b.left &&
          x < b.right &&
          gy > b.top &&
          ty < b.bottom,
      );
    let onScreen = !behind && !underControl(gx) && (inside || thingInView);
    let hideLabel = false;
    let flip = false;
    const me = player ? this.playerBox(camera, player, width, height) : null;
    if (onScreen) {
      if (!inside) {
        // Floating above the frame (or beside it): brought into it, over the thing.
        bx = Math.min(edge.right, Math.max(edge.left, bx));
        by = Math.min(edge.bottom, Math.max(edge.top, by));
      }
      // A stem leaning over a control with the thing beside it: it stands straight over the thing.
      if (underControl(bx)) bx = gx;
      if (player) by = this.clearOfPlayer(camera, player, bx, by, width, height);
      by = this.clearOfCards(m, bx, by, height);
      // #397 (the supervisor's play): nor under a touch button, the stick, a card or the counter.
      // The nearest clear height, up to `ON_SCREEN_SHIFT_MAX` away.
      const parts = (y: number) => this.onScreenParts(m, bx, y, width);
      const boxes = [...this.edgeClear(), ...(me ? [me] : []), ...placed];
      const lo = this.insets().top + MARK_ABOVE * LABEL_SCALE_MAX;
      // #397 rule 7, one form everywhere: disc, stem, end point. Over its thing the disc leaves
      // room for at least `STEM_MIN_ON` of stem, its end `END_GAP` above the thing's top (the
      // end never covers the thing: the reeds' brown heads); never a disc with no stem.
      const withStem = ty - END_GAP - STEM_MIN_ON - BADGE_HALF * LABEL_SCALE_MAX;
      if (thingInView) {
        if (Math.abs(bx - gx) > DOT_ON_THING) bx = gx;
        by = Math.min(by, withStem);
      }
      const hi = Math.min(
        height - this.insets().bottom - BADGE_HALF * LABEL_SCALE_MAX,
        thingInView ? withStem : Infinity,
      );
      let free = clearHeight(by, parts, boxes, CARD_GAP, lo, hi, ON_SCREEN_SHIFT_MAX);
      if (free === null && thingInView) {
        // Anywhere from the top down to the thing itself (never below it, or the stem would
        // point up). With nothing clear, it stays on the thing, below the cards, if what it
        // then lies over is only a card (up for a few seconds, like the woke card); never over
        // a touch control, where the edge form keeps it clear.
        const cards = this.cardClear();
        const controls = this.edgeClear().filter((b) => !cards.some((c) => sameBox(c, b)));
        // The disc (and a teammate's name line) without the label: the label is then left out.
        const bare = (y: number) => parts(y).filter((_, i) => i !== 1);
        free =
          clearHeight(by, parts, boxes, CARD_GAP, lo, Math.min(hi, withStem), height) ??
          clearHeight(by, parts, controls, CARD_GAP, -Infinity, Infinity, 0) ??
          clearHeight(by, bare, controls, CARD_GAP, -Infinity, Infinity, 0);
      }
      // With the thing out of view and nothing clear, the edge form, its arrow on the thing.
      if (free === null) onScreen = false;
      else by = free;
      // #397 rule 7, one form everywhere: disc, stem, end point. The disc stands over its thing
      // with at least `STEM_MIN_ON` of stem, its end `END_GAP` above the thing's top (the end
      // never covers it: the reeds' brown heads). With no room for that above, the edge form;
      // never a disc hanging with no stem.
      if (onScreen && thingInView) by = Math.min(by, withStem);
      // Never over a marker placed before it (#397 blind review: "COOLER 4 m" printed over
      // "YOUR PACK 1 m"): with no clear height left, the edge form, which slides clear of them.
      if (onScreen && overlapsAny(parts(by), placed)) onScreen = false;
      // Its label never lies on a card or a control (the supervisor: two texts on top of each
      // other look broken; the woke card says "your pack" itself): while one is in the way, the
      // disc and stem without the label.
      if (onScreen) {
        const lb = parts(by)[1]!;
        // With the card gap round it, as everywhere else (a label 3 px from a card reads as on it).
        hideLabel = this.edgeClear().some(
          (b) =>
            lb.right > b.left - CARD_GAP &&
            lb.left < b.right + CARD_GAP &&
            lb.bottom > b.top - CARD_GAP &&
            lb.top < b.bottom + CARD_GAP,
        );
        // #397 rule 7, the supervisor's decision: rather than lose its label under a top card, the
        // disc goes below its thing, its stem rising to it and its label under the disc; never
        // under a control. With both ways blocked, the label gives way as before.
        let taken = parts(by);
        if (hideLabel && thingInView && !behind) {
          const others = [...this.edgeClear(), ...(me ? [me] : []), ...placed];
          const below = this.belowThing(m, gx, gy, width, height, others);
          if (below !== null) {
            flip = true;
            hideLabel = false;
            bx = gx;
            by = below.y;
            taken = below.parts;
          }
        }
        // What it takes, for the markers after it.
        placed.push(...(hideLabel ? taken.filter((_, k) => k !== 1) : taken));
      }
    }
    if (flip !== m.flipped) {
      m.flipped = flip;
      m.root.dataset.flip = flip ? 'true' : 'false';
    }
    if (hideLabel !== m.labelHidden) {
      m.labelHidden = hideLabel;
      m.label.style.visibility = hideLabel ? 'hidden' : '';
    }
    let angle = 0;
    if (!onScreen) {
      // Behind the camera, one form (#397 blind review, dry reeds at night: the fire 41 m behind,
      // its tail aimed down-right into its own label on the side edge): on the bottom edge, the
      // tail straight down, the label above the disc, wherever the slide takes it.
      const spot = behind
        ? { x: Math.min(edge.right, Math.max(edge.left, gx)), y: edge.bottom, angle: Math.PI / 2 }
        : toEdge(gx, gy, behind, edge);
      angle = spot.angle;
      // On the bottom edge the label goes above the disc, or it would be cut off (#393). Where
      // it ends up, not where it started: a marker that slides round a corner onto the bottom
      // edge turns its label up too (the 16 states: it hung below the screen).
      const onBottom = (cy: number): boolean => behind || cy >= edge.bottom - 0.5;
      const label = this.edgeLabelBox(m, onBottom, width);
      // Along the edge, clear of the controls, of markers already there and (#393, the 16
      // states: the label across the player's pack on the left edge) of the local player, the
      // label too; it still points the same way.
      // The card gap is kept round the disc and the label; the controls are grown by the rest,
      // so both keep their 24 px from them.
      const cards = this.cardClear();
      const controls = [...this.edgeClear(), ...this.useClear()]
        .filter((b) => !cards.some((c) => sameBox(c, b)))
        .map((b) => grow(b, EDGE_CLEAR_GAP - EDGE_CARD_GAP));
      const bare = this.edgeClear().filter((b) => !cards.some((c) => sameBox(c, b)));
      const half = BADGE_HALF * LABEL_SCALE_MAX + EDGE_CARD_GAP;
      const slid = slideOff(spot.x, spot.y, edge, [
        { half, boxes: [...controls, ...cards, ...(me ? [me] : []), ...placed], label },
        { half, boxes: controls, label },
        { half: BADGE_HALF, boxes: bare },
      ]);
      bx = slid.x;
      by = slid.y;
      const up = onBottom(by);
      if (m.labelUp !== up) {
        m.labelUp = up;
        m.root.dataset.labelUp = up ? 'true' : 'false';
      }
      placed.push(disc(bx, by, BADGE_HALF), label(bx, by));
    }
    this.showEdge(m, !onScreen);
    m.onThing = onScreen && thingInView;
    const metres = player ? Math.round(groundDistance(player, ping)) : -1;
    // Behind the camera, the label says so (#397 blind review of 2ec8df25: its arrow straight
    // down above a button read as "this button"). Kept apart in the cache by its sign.
    const shownKey = behind && !onScreen && metres >= 0 ? -metres - 2 : metres;
    if (shownKey !== m.shownMetres) {
      m.shownMetres = shownKey;
      m.distance.textContent =
        metres < 0 ? '' : shownKey !== metres ? `${metres} m · behind` : `${metres} m`;
      m.labelHalf = -1;
    }
    // Nearer markers a little larger, far ones never smaller than readable.
    const scale =
      metres < 0 ? 1 : Math.min(LABEL_SCALE_MAX, Math.max(LABEL_SCALE_MIN, 1.12 - metres / 180));
    const left = now - ping.expiresAt + FADE_MS;
    const fade = left > 0 ? Math.max(0, 1 - left / FADE_MS) : 1;
    // Faded near the player only on screen; on the edge always whole (#397 blind review: a name
    // half faded over sand read as broken).
    m.root.style.opacity = (fade * (onScreen ? nearFade(ping.pingType, metres) : 1)).toFixed(3);
    m.root.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    this.keepLabelOn(m, bx, scale, width);
    if (onScreen) {
      // The stem joins the badge to the thing below it: to its top, not its middle (#397 blind
      // review, rule 4); to the ground point when its height is not known.
      let foot = gy;
      if (thingTop > 0 && !behind) {
        stemTop.set(ping.x, ping.y + thingTop, ping.z).project(camera);
        foot = Math.min(gy, (1 - stemTop.y) * 0.5 * height);
      }
      // Its end stops short of the thing's top (#397 rule 7: the end never covers the thing).
      foot -= END_GAP;
      // From the disc's drawn (scaled) rim: the stem is scaled with it. Below its thing (`flip`),
      // the stem rises from the disc's top to just under the thing's ground point.
      const stem = flip
        ? Math.max(0, Math.min(STEM_MAX, by - BADGE_HALF * scale - (gy + END_GAP)) / scale)
        : Math.max(0, Math.min(STEM_MAX, foot - by - BADGE_HALF * scale) / scale);
      m.stem.style.height = `${stem.toFixed(1)}px`;
      // The dot marks the thing only where it lies on it (#397 blind review: a disc stood in
      // from the frame's side put its dot on a log beside the fire; one close above its thing
      // covered its own dot): else the stem alone.
      // #397 rule 7: one form everywhere, so the end point always shows with the stem over its
      // thing (the disc now always leaves room for it there).
      const dot = (thingInView || Math.abs(bx - gx) <= DOT_ON_THING) && stem * scale >= DOT_CLEAR;
      const dotState = dot ? 'true' : 'false';
      if (m.stem.dataset.dot !== dotState) m.stem.dataset.dot = dotState;
    } else {
      m.arrow.style.transform = `rotate(${angle.toFixed(3)}rad)`;
    }
  }

  /**
   * An on-screen marker's disc and label (above the disc, slid to stay whole on screen as
   * `keepLabelOn` slides it) and its name line when it has one, for its disc at (x, y), at its
   * largest size.
   */
  private onScreenParts(m: Marker, x: number, y: number, width: number): ScreenBox[] {
    this.measureLabel(m);
    if (m.labelHeight < 0) m.labelHeight = m.label.offsetHeight;
    const k = LABEL_SCALE_MAX;
    const half = m.labelHalf * k;
    const inset = this.insets();
    const lo = inset.left + LABEL_MARGIN + half;
    const hi = width - inset.right - LABEL_MARGIN - half;
    const lx = Math.max(lo, Math.min(x, hi));
    const bottom = y - LABEL_OFFSET * k;
    const top = bottom - m.labelHeight * k;
    const parts: ScreenBox[] = [
      {
        left: x - BADGE_HALF * k,
        right: x + BADGE_HALF * k,
        top: y - BADGE_HALF * k,
        bottom: y + BADGE_HALF * k,
      },
      { left: lx - half, right: lx + half, top, bottom },
    ];
    if (m.who.textContent) {
      const w = (m.who.offsetWidth / 2) * k;
      parts.push({ left: x - w, right: x + w, top: y - MARK_ABOVE * k, bottom: top });
    }
    return parts;
  }

  /**
   * The disc's height below its thing (#397 rule 7, the supervisor's decision), its stem rising
   * at least `STEM_MIN_ON` to `END_GAP` under the thing's ground point, and its label under it:
   * the first height, down to `ON_SCREEN_SHIFT_MAX` further, where the disc and the label are
   * clear of `others` and inside the frame. Null when there is none.
   */
  private belowThing(
    m: Marker,
    gx: number,
    gy: number,
    width: number,
    height: number,
    others: readonly ScreenBox[],
  ): { y: number; parts: ScreenBox[] } | null {
    const k = LABEL_SCALE_MAX;
    const label = this.edgeLabelBox(m, () => false, width);
    const inset = this.insets();
    const start = gy + END_GAP + STEM_MIN_ON + BADGE_HALF * k;
    for (let y = start; y <= start + ON_SCREEN_SHIFT_MAX; y += 2) {
      const d = grow(disc(gx, y, BADGE_HALF * k), CARD_GAP);
      const l = label(gx, y);
      if (l.bottom > height - inset.bottom || d.left < inset.left || d.right > width - inset.right)
        return null;
      if (!overlapsAny([d, l], others)) return { y, parts: [disc(gx, y, BADGE_HALF * k), l] };
    }
    return null;
  }

  /** Where an edge marker's label sits for a disc at (cx, cy): under it, or above (`up`). */
  private edgeLabelBox(
    m: Marker,
    up: (cy: number) => boolean,
    width: number,
  ): (cx: number, cy: number) => ScreenBox {
    this.measureLabel(m);
    if (m.labelHeight < 0) m.labelHeight = m.label.offsetHeight;
    const inset = this.insets();
    const half = m.labelHalf * LABEL_SCALE_MAX;
    const h = m.labelHeight * LABEL_SCALE_MAX;
    const lo = inset.left + LABEL_MARGIN;
    const hi = width - inset.right - LABEL_MARGIN;
    return (cx, cy) => {
      const left = Math.max(lo, Math.min(cx - half, hi - 2 * half));
      // Wherever it is drawn at any scale (a far marker's label stands nearer its disc: #397
      // blind review, rule 6, its label 5 px under the health card at 35 m).
      const near = EDGE_LABEL_OFFSET * LABEL_SCALE_MIN;
      const far = EDGE_LABEL_OFFSET * LABEL_SCALE_MAX;
      const top = up(cy) ? cy - far - h : cy + near;
      const bottom = up(cy) ? cy - near : cy + far + h;
      // Room round it (#397, the supervisor's play: "BACKPACK 7 m" ran into Light; the blind
      // review: wedged between JUMP and USE). The 480 placements find a spot on every edge with
      // it (marker-placements-clear.test.ts).
      const g = EDGE_CARD_GAP;
      return { left: left - g, right: left + 2 * half + g, top: top - g, bottom: bottom + g };
    };
  }

  /**
   * Slide the label sideways so it stays whole on screen (#393, the supervisor: "ADFALL PILE 5 m"
   * at the left edge). It is centred on the badge otherwise. Measured only when its text changed.
   */
  private keepLabelOn(m: Marker, x: number, scale: number, width: number): void {
    this.measureLabel(m);
    const half = m.labelHalf * scale;
    const inset = this.insets();
    const lo = inset.left + LABEL_MARGIN + half - x;
    const hi = width - inset.right - LABEL_MARGIN - half - x;
    const px = lo > 0 ? lo : hi < 0 ? hi : 0;
    const shift = Math.round(px / scale);
    if (shift === m.labelShift) return;
    m.labelShift = shift;
    m.label.style.transform = shift === 0 ? '' : `translateX(calc(-50% + ${shift}px))`;
  }

  /** The edge's line, inside the safe area: where a marker's centre may go on the edge. */
  private edgeLine(width: number, height: number): ScreenBox {
    const inset = this.insets();
    return {
      left: inset.left + EDGE,
      right: width - inset.right - EDGE,
      top: inset.top + EDGE,
      bottom: height - inset.bottom - EDGE,
    };
  }

  private showEdge(m: Marker, edge: boolean): void {
    if (m.shownEdge === edge) return;
    m.shownEdge = edge;
    m.root.dataset.edge = edge ? 'true' : 'false';
  }

  /**
   * Place a downed teammate's marker (#296 round 12): a ground ring round them close by, a disc
   * lifted clear above them farther off, or a disc on the edge aimed at them (see the file's
   * comment). `placed` holds the discs other teammates' markers took this frame; this one keeps
   * off them, and adds its own.
   */
  private placeRing(
    m: Marker,
    ping: PingEntry,
    left: number,
    urgent: boolean,
    camera: Camera,
    player: Vec3 | null,
    now: number,
    width: number,
    height: number,
    placed: ScreenBox[],
    whoHidden = false,
  ): void {
    const metres = player ? groundDistance(player, ping) : -1;
    // On screen means inside the safe area (round 12: sideways, a body under the home indicator
    // drew a sliver of ring; it is off screen, so the edge form).
    const inset = this.insets();
    const view = {
      left: inset.left,
      top: inset.top,
      right: width - inset.right,
      bottom: height - inset.bottom,
    };
    const controls = this.edgeClear();
    // The body as drawn: its chest (the scene's anchor). An edge disc aims at it while it is in
    // the frame (#397 must 3, by the fire: aimed at the middle of the box round the ground point,
    // half a metre off the drawn body, the tip pointed at the fire, away from the body).
    const chest = (ping.entityId !== null ? this.anchor(ping.entityId) : null) ?? null;
    // The box, and a stem's foot, round the chest as drawn too (#397, the supervisor's point A:
    // round the sim's point, the dot lay by the knee, about 0.7 m from the chest).
    const body = bodyBox(camera, chest ?? ping, width, height);
    let mode = ringMode(metres, body, view, controls, m.mode === 'ground');
    if (mode === 'ground' && ping.entityId !== null && !this.seen(ping.entityId)) mode = 'stem';
    // Close by but cut off at the frame's side (#397 blind review, rule 5: a teammate 1 m away,
    // their chest past the edge, had no marker at all): with less than `RING_IN_FRAME_MIN` of
    // their ground ring in the frame, the edge form, aimed at them.
    if (mode === 'ground') {
      const c = (ping.entityId !== null ? this.anchor(ping.entityId) : null) ?? ping;
      const oval = ping.entityId !== null ? this.oval(ping.entityId) : null;
      const inFrame = ringClearShare(camera, c, view, [], width, height, [], oval);
      const back = m.mode === 'edge' ? RING_CLEAR_HYSTERESIS : 0;
      if (inFrame < RING_IN_FRAME_MIN + back) mode = 'edge';
    }
    const me = player ? this.playerBox(camera, player, width, height) : null;
    // Past REVIVE's reach, the name (#397): measured before placing, so its room is kept.
    this.nameRing(m, metres >= 0 && m.ringWho !== '' && metres > m.whoBeyond && !whoHidden);
    m.nameOver = false;
    const opacity = nearFade(ping.pingType, metres < 0 ? -1 : metres, true).toFixed(3);
    m.root.style.opacity = opacity;
    // Every character standing (#397 must 3: a rescue disc stood on a Hollowed by LIGHT, its
    // point on the Hollowed's chest, as if that one were down). No disc stands on one.
    const people = this.peopleBoxes(camera, width, height);
    if (mode === 'stem' && body) {
      if (
        !this.placeStem(
          m,
          ping,
          body,
          me,
          controls,
          placed,
          camera,
          now,
          width,
          height,
          people,
          chest,
        )
      ) {
        mode = 'edge';
      }
    }
    if (mode === 'ground') {
      this.showEdge(m, false);
      const c = (ping.entityId !== null ? this.anchor(ping.entityId) : null) ?? ping;
      // Clear of the controls (a ring hugging the stick reads as a second one), and clear of the
      // controls and the player's own box together.
      const oval = ping.entityId !== null ? this.oval(ping.entityId) : null;
      const ofControls = ringClearShare(camera, c, view, controls, width, height, [], oval);
      const clear = ringClearShare(camera, c, view, controls, width, height, me ? [me] : [], oval);
      const back = m.groundLook === 'outline' ? RING_CLEAR_HYSTERESIS : 0;
      const look: GroundLook =
        ofControls < RING_CLEAR_MIN + back || clear < RING_CLEAR_ANY + back ? 'outline' : 'ring';
      if (m.groundLook !== look) {
        m.groundLook = look;
        m.root.dataset.ground = look;
      }
      if (ping.entityId !== null) {
        if (look === 'ring') {
          this.grounds.push({
            entityId: ping.entityId,
            x: c.x,
            y: c.y,
            z: c.z,
            left: Math.min(1, Math.max(0, left)),
            opacity: Number(opacity),
            urgent,
          });
        } else {
          this.outlines.push(ping.entityId);
        }
      }
      m.lift = 0;
      m.liftTo = 0;
      // Past REVIVE's reach on the ground ring too (#397, the supervisor: no gap): the name over
      // the lying body, where that spot is clear.
      if (m.named && body) {
        const x = (body.left + body.right) / 2;
        const y = body.top - NAME_BODY_GAP + RING_NAME_OFFSET;
        this.nameOverDisc(m, x, y, [...controls, ...(me ? [me] : []), ...people], placed, width);
        if (m.nameOver)
          m.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    } else if (m.groundLook !== null) {
      m.groundLook = null;
      delete m.root.dataset.ground;
    }
    if (mode === 'edge')
      this.placeEdgeDisc(
        m,
        ping,
        body,
        camera,
        controls,
        placed,
        width,
        height,
        people,
        chest,
        metres,
      );
    if (mode !== 'edge' && m.root.dataset.far === 'true') m.root.dataset.far = 'false';
    const over = m.nameOver ? 'true' : 'false';
    if (m.root.dataset.nameOver !== over) m.root.dataset.nameOver = over;
    if (m.mode !== mode) {
      m.mode = mode;
      m.root.dataset.mode = mode;
    }
  }

  /**
   * The `stem` form: the disc above the body, lifted clear of it, the local player, the controls
   * and other discs, its stem down to a foot on the body. False when no clear spot is on screen
   * within reach (the edge form then).
   */
  private placeStem(
    m: Marker,
    ping: PingEntry,
    body: ScreenBox,
    me: ScreenBox | null,
    controls: readonly ScreenBox[],
    placed: ScreenBox[],
    camera: Camera,
    now: number,
    width: number,
    height: number,
    people: readonly ScreenBox[] = [],
    chest: Vec3 | null = null,
  ): boolean {
    // The foot on the ground under the chest as drawn (#397 point A), else the sim's point.
    const at = chest ?? ping;
    ground.set(at.x, at.y, at.z).project(camera);
    const fx = (ground.x + 1) * 0.5 * width;
    const fy = (1 - ground.y) * 0.5 * height;
    const c = this.chestOnScreen(camera, chest, width, height);
    // #296 round 11: the foot never lands on the local player. Round 12 blind review: moved
    // aside, it stood on empty ground and named nothing. With the teammate behind the player,
    // the disc stands beside the player instead, with no stem or foot, its arrow aimed at where
    // the body lies behind them (held on one side while it stays hidden).
    const g = FOOT_CLEAR;
    const covers = (b: ScreenBox): boolean =>
      fx > b.left - g && fx < b.right + g && fy > b.top - g && fy < b.bottom + g;
    // Behind the local player, or (must 3) behind another character standing nearer the camera.
    const hider =
      me && covers(me) ? me : this.standingBoxes(camera, ping, width, height).find(covers);
    if (hider) {
      if (m.side === 0) m.side = fx < (hider.left + hider.right) / 2 ? -1 : 1;
      return this.placeBehind(m, fx, fy, fy, hider, controls, placed, width, height, people);
    }
    // The disc starts clear above the body (never on it), then rises clear of everything else.
    // Close by, the box's far corners stand high over the ground point (#397: a stem 370 px long,
    // upright): it starts no higher than BODY_RISE_MAX over it.
    const base =
      fy -
      Math.min(Math.max(0, fy - body.top), BODY_RISE_MAX) -
      LIFT_GAP -
      RING_RADIUS -
      RING_STEM_MIN;
    // The body as drawn: its box no higher than the disc's start (above it the box is mostly its
    // far corners), and the chest wherever it is drawn.
    const drawn: ScreenBox[] = [{ ...body, top: Math.max(body.top, fy - BODY_RISE_MAX) }];
    if (c) {
      drawn.push({
        left: c.x - CHEST_CLEAR,
        right: c.x + CHEST_CLEAR,
        top: c.y - CHEST_CLEAR,
        bottom: c.y + CHEST_CLEAR,
      });
    }
    const keepOff = [...controls, ...drawn, ...(me ? [me] : []), ...placed];
    const was = m.liftTo > 0;
    const gap = LIFT_GAP + (was ? LIFT_HOLD : 0);
    const needAt = (x: number) => liftClear(x, base, RING_RADIUS, keepOff, gap, RING_LIFT_MAX);
    const stemFor = (need: number) => fy - base + need - RING_RADIUS;
    // The column straight over the ground point, or (#397) one a little along the body whose
    // stem is shorter by more than the hold; the one in use is kept while it is no worse.
    let dx = Math.abs(m.footDx) <= FOOT_SHIFT_MAX ? m.footDx : 0;
    let need = needAt(fx + dx);
    if (stemFor(need) > STEM_SHORT) {
      for (const d of [0, -12, 12, -FOOT_SHIFT_MAX, FOOT_SHIFT_MAX]) {
        if (fx + d < body.left || fx + d > body.right) continue;
        const n = needAt(fx + d);
        if (n < need - LIFT_HOLD || (n <= need && Math.abs(d) < Math.abs(dx))) {
          dx = d;
          need = n;
        }
      }
    }
    // Still long: beside the character it would climb over, its arrow aimed at the body, when
    // that spot is clear (#397, the supervisor: up to 300 px only when no nearer spot is clear).
    const limit = m.besideLong ? STEM_SHORT - LIFT_HOLD : STEM_SHORT;
    if (stemFor(need) > limit) {
      const over = [...(me ? [me] : []), ...people]
        .map((b) => ({ b, n: liftClear(fx + dx, base, RING_RADIUS, [b], gap, Infinity) }))
        .filter((c) => c.n > 0)
        .sort((a, b) => b.n - a.n)[0];
      if (over) {
        const was = m.side;
        if (!m.besideLong || m.side === 0) m.side = fx < (over.b.left + over.b.right) / 2 ? -1 : 1;
        if (this.placeBehind(m, fx, fy, fy, over.b, controls, placed, width, height, people)) {
          m.besideLong = true;
          m.footDx = 0;
          return true;
        }
        m.side = was;
      }
    }
    m.besideLong = false;
    m.side = 0;
    this.setBehind(m, false);
    m.footDx = dx;
    const target = was && need === 0 ? 0 : need;
    m.tooHigh = m.tooHigh ? target > RING_LIFT_MAX - LIFT_HOLD : target > RING_LIFT_MAX;
    const edge = this.edgeLine(width, height);
    const by0 = base - Math.min(target, RING_LIFT_MAX);
    const sx = fx + dx;
    // Its foot below the screen: the stem would climb out of nothing seen (#397: 150 to 290 px
    // sideways, with the body beside and behind the player). The edge form then.
    // Or on a control (#397, the longest stem shot: 278 px from the stick, up through Crouch, with
    // the body's ground point under the stick): it would mark the control. The edge form, aimed
    // at the part of the body in view.
    const footOff =
      fy > height ||
      controls.some((c) => sx > c.left && sx < c.right && fy > c.top && fy < c.bottom);
    if (m.tooHigh || footOff || sx < edge.left || sx > edge.right || by0 < edge.top) return false;
    m.liftTo = target;
    const dt = m.placedAt < 0 ? Infinity : Math.max(0, now - m.placedAt);
    const k = this.reducedMotion() ? 1 : 1 - Math.exp(-dt / LIFT_EASE_MS);
    m.lift += (m.liftTo - m.lift) * k;
    if (Math.abs(m.liftTo - m.lift) < 0.5) m.lift = m.liftTo;
    m.placedAt = now;
    const by = base - m.lift;
    placed.push(disc(sx, by, RING_RADIUS));
    this.nameOverDisc(m, sx, by, [...controls, ...(me ? [me] : []), ...people], placed, width);
    this.showEdge(m, false);
    m.root.style.transform = `translate3d(${sx.toFixed(1)}px, ${by.toFixed(1)}px, 0)`;
    m.stem.style.height = `${Math.max(0, fy - by - RING_RADIUS).toFixed(1)}px`;
    return true;
  }

  /**
   * A teammate hidden behind the local player (round 12 blind review): the disc beside the
   * player at the body's height, clear of the controls and other discs, with the edge form's
   * arrow (no stem, no foot) aimed at where the body lies. False when no clear spot is on screen.
   */
  private placeBehind(
    m: Marker,
    ax: number,
    ay: number,
    fy: number,
    me: ScreenBox,
    controls: readonly ScreenBox[],
    placed: ScreenBox[],
    width: number,
    height: number,
    people: readonly ScreenBox[] = [],
  ): boolean {
    const x = m.side < 0 ? me.left - FOOT_CLEAR - RING_RADIUS : me.right + FOOT_CLEAR + RING_RADIUS;
    const y0 = Math.min(fy, me.bottom - RING_RADIUS);
    const keepOff = [...controls, me, ...placed, ...people];
    const need = liftClear(x, y0, RING_RADIUS, keepOff, LIFT_GAP, RING_LIFT_MAX);
    const edge = this.edgeLine(width, height);
    const y = y0 - need;
    if (need >= RING_LIFT_MAX || x < edge.left || x > edge.right || y < edge.top) return false;
    placed.push(disc(x, y, RING_RADIUS));
    this.nameOverDisc(m, x, y, keepOff, placed, width);
    m.lift = 0;
    m.liftTo = 0;
    m.tooHigh = false;
    this.showEdge(m, true);
    this.setBehind(m, true);
    m.root.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    m.arrow.style.transform = `rotate(${Math.atan2(ay - y, ax - x).toFixed(3)}rad)`;
    return true;
  }

  private setBehind(m: Marker, behind: boolean): void {
    if ((m.root.dataset.behind === 'true') === behind) return;
    if (behind) m.root.dataset.behind = 'true';
    else delete m.root.dataset.behind;
  }

  /**
   * The `edge` form: the disc on the screen's edge in the body's direction, slid clear of the
   * controls (its pulse too) and of other discs; its arrow then aimed from where it ended up to
   * the body's true place (round 12 review: the arrow kept the angle from before the slide).
   */
  private placeEdgeDisc(
    m: Marker,
    ping: PingEntry,
    body: ScreenBox | null,
    camera: Camera,
    controls: readonly ScreenBox[],
    placed: ScreenBox[],
    width: number,
    height: number,
    people: readonly ScreenBox[] = [],
    chest: Vec3 | null = null,
    metres = -1,
  ): void {
    const edge = this.edgeLine(width, height);
    // With part of the body in the frame, aimed at the middle of that part (#397 blind review, 15
    // by the fire: aimed at the middle of its whole box, mostly below the frame, the arrow
    // pointed past the part in view).
    const inset = this.insets();
    const seenPart = body && {
      left: Math.max(body.left, inset.left),
      right: Math.min(body.right, width - inset.right),
      top: Math.max(body.top, inset.top),
      bottom: Math.min(body.bottom, height - inset.bottom),
    };
    const cx = body ? (body.left + body.right) / 2 : 0;
    const cy = body ? (body.top + body.bottom) / 2 : 0;
    const middleOut =
      cx < inset.left || cx > width - inset.right || cy < inset.top || cy > height - inset.bottom;
    const inFrame =
      middleOut && seenPart && seenPart.right > seenPart.left && seenPart.bottom > seenPart.top;
    // With the chest in the frame, at the chest as drawn (#397 must 3, by the fire 1 m away: the
    // middle of the body's box, skewed by the near corners, lay left of the drawn body, and the
    // tip pointed at the fire).
    const c = this.chestOnScreen(camera, chest, width, height);
    const chestIn =
      c !== null &&
      c.x >= inset.left &&
      c.x <= width - inset.right &&
      c.y >= inset.top &&
      c.y <= height - inset.bottom;
    // Cut off at the frame's side, aimed at the part in view; wholly off the frame, at the
    // body (#397 rule 1: then the disc keeps to the edge its arrow points out of).
    const aim = chestIn
      ? { x: c.x, y: c.y, behind: false }
      : aimPoint(camera, ping, inFrame ? seenPart : body, width, height);
    const spot = toEdge(aim.x, aim.y, aim.behind, edge);
    // Off the frame (#397 rule 1): on the edge its arrow points out of, the arrow on the true
    // bearing, and the slide keeps to spots where that bearing still points out of their side.
    const off =
      aim.behind ||
      aim.x < inset.left ||
      aim.x > width - inset.right ||
      aim.y < inset.top ||
      aim.y > height - inset.bottom;
    // In front but off the frame: only spots from which the arrow, aimed at the body, points out
    // of their side. Behind the camera any side does: its arrow points out of that side and down.
    const ok = !off
      ? undefined
      : aim.behind
        ? (x: number, y: number) => arrowOutward(edge, x, y, spot.angle)
        : (x: number, y: number) => arrowOutward(edge, x, y, Math.atan2(aim.y - y, aim.x - x));
    const along =
      off && !aim.behind
        ? (x: number, y: number) => {
            const n = edgeNormal(edge, x, y);
            const t = Math.atan2(aim.y - y, aim.x - x);
            return Math.cos(t) * n.x + Math.sin(t) * n.y >= EDGE_ARROW_ALONG_MIN;
          }
        : undefined;
    // The distance under it, off the frame only (in view, the body itself says where). Written
    // before the label is measured, and any change of it measures again (#397: a label first
    // measured in view, without its distance, ran off the screen's edge by its "m").
    const far = off && metres >= 0;
    const farState = far ? 'true' : 'false';
    if (m.root.dataset.far !== farState) {
      m.root.dataset.far = farState;
      m.labelHalf = -1;
    }
    if (far) {
      const key = Math.round(metres);
      if (key !== m.shownMetres) {
        m.shownMetres = key;
        m.distance.textContent = `${key} m`;
        m.labelHalf = -1;
      }
    }
    // The label under the disc as it will be drawn: as wide as it is (a teammate's name with the
    // distance, #397), kept on screen as `keepLabelOn` shifts it.
    if (off) this.measureLabel(m);
    const labelHalf = Math.max(EDGE_DISTANCE_HALF_W, m.labelHalf || 0);
    const under = off
      ? (x: number, y: number): ScreenBox => {
          const cx = Math.min(
            Math.max(x, inset.left + LABEL_MARGIN + labelHalf),
            width - inset.right - LABEL_MARGIN - labelHalf,
          );
          return {
            left: cx - labelHalf,
            right: cx + labelHalf,
            top: y + RING_RADIUS,
            bottom: y + RING_RADIUS + EDGE_DISTANCE_H,
          };
        }
      : undefined;
    const cards = this.cardClear();
    const bare = controls.filter((b) => !cards.some((c) => sameBox(c, b)));
    const keepOff = [
      ...controls.map((b) => (cards.some((c) => sameBox(c, b)) ? b : grow(b, RING_EDGE_CLEAR))),
      ...placed.map((p) => grow(p, DISC_SPACING / 2 - RING_RADIUS)),
      ...people,
    ];
    // Whatever the camera does, the disc never sits on a control (#397, playable 7): when no
    // spot is clear of everything, the room round the controls, the cards and the other discs
    // give way first, then the pulse; the controls never.
    const tight = [...controls, ...people, ...placed];
    const inner = off
      ? freeEdge(edge, keepOff, edgeNormal(edge, spot.x, spot.y), RING_PULSE_RADIUS)
      : null;
    const innerOk =
      inner === null
        ? undefined
        : aim.behind
          ? (x: number, y: number) => arrowOutward(inner, x, y, spot.angle)
          : (x: number, y: number) => arrowOutward(inner, x, y, Math.atan2(aim.y - y, aim.x - x));
    const inward = (withLabel: boolean): EdgeTry[] =>
      inner === null
        ? []
        : [
            {
              half: RING_PULSE_RADIUS,
              boxes: keepOff,
              rect: inner,
              ...(innerOk ? { ok: innerOk } : {}),
              ...(withLabel && under ? { label: under } : {}),
            },
          ];
    const slid = slideOff(spot.x, spot.y, edge, [
      { half: RING_PULSE_RADIUS, boxes: keepOff, label: under, ok },
      // Next the label gives way, before the cards do (#397 rule 7: with no room for both, a
      // teammate's disc lay on the clock card with its name across it).
      { half: RING_PULSE_RADIUS, boxes: keepOff, ok },
      // Then the room round the controls gives way, the cards still kept.
      { half: RING_PULSE_RADIUS, boxes: tight, label: under, ok },
      { half: RING_PULSE_RADIUS, boxes: tight, ok },
      // Then the edge of the free picture: inside the column of cards and buttons on that side,
      // never on or under them (#397, the supervisor on 27 sideways).
      ...inward(true),
      ...inward(false),
      {
        half: RING_PULSE_RADIUS,
        boxes: [...bare.map((b) => grow(b, RING_EDGE_CLEAR)), ...people, ...placed],
        label: under,
        ok,
      },
      { half: RING_PULSE_RADIUS, boxes: [...bare, ...people, ...placed], label: under, ok },
      { half: RING_RADIUS, boxes: [...bare, ...people, ...placed], ok },
      { half: RING_RADIUS, boxes: [...bare, ...placed], ok },
      // Two teammates the same way with one free spot on that edge (sideways, the right edge is
      // mostly buttons): the second may point along its edge rather than share the disc.
      { half: RING_RADIUS, boxes: [...bare, ...placed], ok: along },
      { half: RING_RADIUS, boxes: bare, ok },
    ]);
    // Where no spot kept the label clear too (of the cards as well: later tries let them give way
    // for the disc), the label gives way (#397: it lay across the clock card); the disc and its
    // arrow stay, and the top row still names a teammate.
    const labelOff =
      under !== undefined &&
      (!slid.labelClear || overlapsAny([under(slid.x, slid.y)], [...controls, ...placed]));
    placed.push(disc(slid.x, slid.y, RING_RADIUS));
    if (under && !labelOff) placed.push(under(slid.x, slid.y));
    const labelOffState = labelOff ? 'true' : 'false';
    if (m.root.dataset.labelOff !== labelOffState) m.root.dataset.labelOff = labelOffState;
    // Behind the camera, the bearing itself: down, toward the side the body is on.
    const angle = aim.behind ? spot.angle : Math.atan2(aim.y - slid.y, aim.x - slid.x);
    m.side = 0;
    m.lift = 0;
    m.liftTo = 0;
    m.tooHigh = false;
    this.showEdge(m, true);
    m.root.style.transform = `translate3d(${slid.x.toFixed(1)}px, ${slid.y.toFixed(1)}px, 0)`;
    m.arrow.style.transform = `rotate(${angle.toFixed(3)}rad)`;
    // Its label (a name with the distance, #397) whole on screen, as `under` placed it.
    if (far) this.keepLabelOn(m, slid.x, 1, width);
  }

  /**
   * The label's half width, measured once per change of its words. A width of 0 with words in it
   * is not kept (#397, 10 and 20 upright: measured before it was laid out, the 0 stood, so the
   * clamp kept nothing of it and "47 m" ran off the screen); it is measured again next frame.
   */
  private measureLabel(m: Marker): void {
    if (m.labelHalf > 0) return;
    if (m.labelHalf === 0 && !(m.name.textContent || m.distance.textContent || m.who.textContent))
      return;
    m.labelHalf = m.label.offsetWidth / 2;
  }

  /** A ring marker's name on (past `whoBeyond`) or off: its words and label size (DOM on change). */
  private nameRing(m: Marker, named: boolean): void {
    if (named === m.named) return;
    m.named = named;
    m.root.dataset.named = named ? 'true' : 'false';
    m.name.textContent = named ? m.ringWho : '';
    m.labelHalf = -1;
    m.labelHeight = -1;
  }

  /**
   * Over the body (the stem form), the name sits above the disc: shown where that spot is clear
   * of `keepOff` and on screen, else it gives way (#397). What it takes is added to `placed`.
   */
  private nameOverDisc(
    m: Marker,
    x: number,
    y: number,
    keepOff: readonly ScreenBox[],
    placed: ScreenBox[],
    width: number,
  ): void {
    let shown = false;
    if (m.named) {
      this.measureLabel(m);
      if (m.labelHeight < 0) m.labelHeight = m.label.offsetHeight;
      const h = Math.max(m.labelHeight || 0, NAME_MIN_HEIGHT);
      const half = Math.max(m.labelHalf || 0, NAME_MIN_HALF);
      const bottom = y - RING_NAME_OFFSET;
      const box = { left: x - half, right: x + half, top: bottom - h, bottom };
      const inset = this.insets();
      shown =
        box.left >= inset.left &&
        box.right <= width - inset.right &&
        box.top >= inset.top &&
        !overlapsAny([box], [...keepOff, ...this.cardClear()]);
      if (shown) placed.push(box);
    }
    // Centred over the disc (the spot was taken only where it is whole on screen).
    if (shown) this.keepLabelOn(m, x, 1, width);
    m.nameOver = shown;
  }

  /** A ring marker's ring: what is left of its time, as an arc from the top (DOM on change). */
  private drawRing(m: Marker, left: number, urgent: boolean): void {
    const v = Math.round(Math.min(1, Math.max(0, left)) * 200) / 200;
    const low = urgent ? 'true' : 'false';
    if (m.root.dataset.low !== low) m.root.dataset.low = low;
    if (v === m.shownRing) return;
    m.shownRing = v;
    m.arc.style.strokeDashoffset = (RING_LENGTH * (1 - v)).toFixed(2);
  }

  /**
   * The local player's body on screen (head and shoulders to feet), CSS px, or null behind the
   * camera: what a ring marker keeps off (#296 round 10 review).
   */
  /** The boxes of the characters standing nearer the camera than `than` (`standing`). */
  private standingBoxes(camera: Camera, than: Vec3, width: number, height: number): ScreenBox[] {
    const list = this.standing();
    if (list.length === 0) return [];
    camera.getWorldPosition(eye);
    const far = (eye.x - than.x) ** 2 + (eye.y - than.y) ** 2 + (eye.z - than.z) ** 2;
    const out: ScreenBox[] = [];
    for (const c of list) {
      if ((eye.x - c.x) ** 2 + (eye.y - c.y) ** 2 + (eye.z - c.z) ** 2 >= far) continue;
      const b = this.playerBox(camera, c, width, height);
      if (b) out.push(b);
    }
    return out;
  }

  /** The boxes of every character standing (`standing`), near or far: no disc stands on one. */
  private peopleBoxes(camera: Camera, width: number, height: number): ScreenBox[] {
    const out: ScreenBox[] = [];
    for (const c of this.standing()) {
      const b = this.playerBox(camera, c, width, height);
      if (b) out.push(b);
    }
    return out;
  }

  /** Where a body's chest is drawn, CSS px; null when there is none or it is behind the camera. */
  private chestOnScreen(
    camera: Camera,
    chest: Vec3 | null,
    width: number,
    height: number,
  ): { x: number; y: number } | null {
    if (!chest) return null;
    ground.set(chest.x, chest.y + BODY_HEIGHT / 2, chest.z).project(camera);
    if (ground.z > 1) return null;
    return { x: (ground.x + 1) * 0.5 * width, y: (1 - ground.y) * 0.5 * height };
  }

  private playerBox(camera: Camera, player: Vec3, width: number, height: number): ScreenBox | null {
    feet.set(player.x, player.y, player.z).project(camera);
    head.set(player.x, player.y + PLAYER_HEIGHT, player.z).project(camera);
    if (feet.z > 1 || head.z > 1) return null;
    const px = (feet.x + 1) * 0.5 * width;
    const fy = (1 - feet.y) * 0.5 * height;
    const hy = (1 - head.y) * 0.5 * height;
    const half = Math.max(18, (fy - hy) * 0.3);
    return { left: px - half, right: px + half, top: hy, bottom: fy };
  }

  /**
   * Where the badge goes so the marker stays off the local player (#42 review): a marker whose
   * badge and labels would cover them (a pack or teammate just behind them, as a low landscape
   * camera often has it) rises above their head, and its stem grows to keep joining the ground.
   */
  /** `by` moved down so the marker, label and name above it, is under no HUD card. */
  private clearOfCards(m: Marker, bx: number, by: number, height: number): number {
    const cards = this.cardClear();
    if (cards.length === 0) return by;
    this.measureLabel(m);
    const half = Math.max(BADGE_HALF, m.labelHalf * LABEL_SCALE_MAX);
    let y = by;
    // Twice: below one card can be under the next.
    for (let pass = 0; pass < 2; pass++) {
      for (const c of cards) {
        const across = bx + half > c.left && bx - half < c.right;
        const down = y - MARK_ABOVE < c.bottom && y + BADGE_HALF > c.top;
        if (across && down) y = c.bottom + MARK_ABOVE + CARD_GAP;
      }
    }
    return Math.min(y, height - EDGE);
  }

  private clearOfPlayer(
    camera: Camera,
    player: Vec3,
    bx: number,
    by: number,
    width: number,
    height: number,
  ): number {
    feet.set(player.x, player.y, player.z).project(camera);
    head.set(player.x, player.y + PLAYER_HEIGHT, player.z).project(camera);
    if (feet.z > 1 || head.z > 1) return by;
    const px = (feet.x + 1) * 0.5 * width;
    const fy = (1 - feet.y) * 0.5 * height;
    const hy = (1 - head.y) * 0.5 * height;
    const halfBody = Math.max(18, (fy - hy) * 0.3);
    const overlapsX = Math.abs(bx - px) < halfBody + MARK_HALF_WIDTH;
    const overlapsY = by - MARK_ABOVE < fy && by + BADGE_HALF > hy - HEAD_GAP;
    if (!overlapsX || !overlapsY) return by;
    return Math.max(EDGE, Math.min(by, hy - HEAD_GAP - BADGE_HALF));
  }

  private make(): Marker {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string | undefined) => {
      const e = this.doc.createElement(tag);
      if (cls) e.className = cls;
      return e;
    };
    const root = el('div', styles.marker);
    const stem = el('div', styles.stem);
    const arrow = el('div', styles.arrow);
    const badge = el('div', styles.badge);
    const glyph = el('div', styles.glyph);
    const label = el('div', styles.label);
    const name = el('span', styles.name);
    const distance = el('span', styles.distance);
    const who = el('div', styles.who);
    // The ring (drawn by a ring marker only): a dark track and the arc of what is left.
    const svgNs = 'http://www.w3.org/2000/svg';
    const ringSvg = this.doc.createElementNS(svgNs, 'svg');
    ringSvg.setAttribute('class', styles.ring!);
    ringSvg.setAttribute('viewBox', '0 0 44 44');
    const track = this.doc.createElementNS(svgNs, 'circle');
    const arc = this.doc.createElementNS(svgNs, 'circle');
    for (const c of [track, arc]) {
      c.setAttribute('cx', '22');
      c.setAttribute('cy', '22');
      c.setAttribute('r', '19');
    }
    track.setAttribute('class', styles.ringTrack!);
    arc.setAttribute('class', styles.ringArc!);
    arc.style.strokeDasharray = RING_LENGTH.toFixed(2);
    ringSvg.append(track, arc);
    badge.append(ringSvg, glyph);
    label.append(name, distance);
    // For tests and captures to find the parts (#393: labels clear of the touch buttons).
    badge.dataset.part = 'badge';
    label.dataset.part = 'label';
    stem.dataset.part = 'stem';
    root.append(stem, arrow, badge, label, who);
    root.style.display = 'none';
    this.root.append(root);
    return {
      root,
      badge,
      glyph,
      label,
      name,
      distance,
      who,
      stem,
      arrow,
      arc,
      pingId: -1,
      shownName: '',
      shownMetres: Number.NaN,
      labelHalf: -1,
      labelShift: 0,
      labelHeight: -1,
      labelUp: false,
      labelHidden: false,
      onThing: false,
      flipped: false,
      whoBeyond: Number.NaN,
      ringWho: '',
      named: false,
      nameOver: false,
      shownEdge: null,
      shownRing: -1,
      lift: 0,
      liftTo: 0,
      tooHigh: false,
      footDx: 0,
      besideLong: false,
      side: 0,
      placedAt: -1,
      mode: null,
      groundLook: null,
    };
  }

  private acquire(ping: MarkerEntry, look: MarkerLook): Marker {
    const { icon, name, color } = look;
    const m = this.pool.pop() ?? this.make();
    m.pingId = ping.pingId;
    m.shownMetres = Number.NaN;
    m.shownEdge = null;
    m.root.style.setProperty('--ping-color', color);
    m.root.dataset.pingType = ping.pingType;
    m.root.dataset.pingId = String(ping.pingId);
    const ring = look.ring !== undefined;
    m.root.dataset.layout = ring ? 'ring' : 'badge';
    m.shownRing = -1;
    m.lift = 0;
    m.liftTo = 0;
    m.tooHigh = false;
    m.side = 0;
    m.placedAt = -1;
    m.mode = null;
    m.groundLook = null;
    delete m.root.dataset.mode;
    delete m.root.dataset.ground;
    m.root.style.transform = '';
    m.glyph.innerHTML = glyphSvg(icon, ring ? 24 : 22);
    m.name.textContent = ring ? '' : name;
    m.shownName = name;
    // Plain text: names are sanitized by the authority and never parsed as markup. A ring marker
    // has no words on it (they are in the rows at the top).
    m.who.textContent = ring ? '' : (look.who ?? this.nameOf(ping.playerId) ?? '');
    m.whoBeyond = ring && look.whoBeyond !== undefined ? look.whoBeyond : Number.NaN;
    m.ringWho = ring ? (look.who ?? this.nameOf(ping.playerId) ?? '') : '';
    m.named = false;
    m.root.dataset.named = 'false';
    m.root.style.display = '';
    // A short pop and a ring that pulses a few times draw the eye to a fresh ping.
    const pop: HTMLElement = m.badge;
    if (this.doc.timeline && typeof pop.animate === 'function') {
      pop.animate(
        [
          { transform: 'scale(0.4)', opacity: 0 },
          { transform: 'scale(1.12)', opacity: 1, offset: 0.6 },
          { transform: 'scale(1)', opacity: 1 },
        ],
        { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' },
      );
      m.root.classList.remove(styles.fresh!);
      void m.root.offsetWidth; // restart the CSS pulse (a pooled element ran it before)
      m.root.classList.add(styles.fresh!);
    }
    return m;
  }

  private release(id: number, m: Marker): void {
    this.active.delete(id);
    m.root.style.display = 'none';
    m.root.classList.remove(styles.fresh!);
    m.pingId = -1;
    this.pool.push(m);
  }
}

/** A disc's box: centre (x, y), radius r. */
function disc(x: number, y: number, r: number): ScreenBox {
  return { left: x - r, top: y - r, right: x + r, bottom: y + r };
}

/** `b` grown by `d` on every side. */
function grow(b: ScreenBox, d: number): ScreenBox {
  return { left: b.left - d, top: b.top - d, right: b.right + d, bottom: b.bottom + d };
}

const corner = new Vector3();
const eye = new Vector3();

/**
 * A downed body's box on screen, CSS px: the box round its ground point (`BODY_HALF` each way,
 * `BODY_HEIGHT` tall) through the camera, off screen too. Null when any of it is behind the
 * camera (then only its direction is known).
 */
export function bodyBox(camera: Camera, at: Vec3, width: number, height: number): ScreenBox | null {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const dx of [-BODY_HALF, BODY_HALF]) {
    for (const dz of [-BODY_HALF, BODY_HALF]) {
      for (const dy of [0, BODY_HEIGHT]) {
        corner.set(at.x + dx, at.y + dy, at.z + dz).project(camera);
        if (corner.z > 1 || corner.z < -1) return null;
        const x = (corner.x + 1) * 0.5 * width;
        const y = (1 - corner.y) * 0.5 * height;
        l = Math.min(l, x);
        r = Math.max(r, x);
        t = Math.min(t, y);
        b = Math.max(b, y);
      }
    }
  }
  return { left: l, top: t, right: r, bottom: b };
}

/**
 * Where an edge disc's arrow aims, CSS px: the body's middle on screen (off screen too), or,
 * with the body behind the camera, a point far off in its direction (behind reads as below).
 */
export function aimPoint(
  camera: Camera,
  at: Vec3,
  body: ScreenBox | null,
  width: number,
  height: number,
): { x: number; y: number; behind: boolean } {
  corner.set(at.x, at.y + BODY_HEIGHT / 2, at.z).project(camera);
  if (corner.z <= 1) {
    if (body)
      return { x: (body.left + body.right) / 2, y: (body.top + body.bottom) / 2, behind: false };
    return { x: (corner.x + 1) * 0.5 * width, y: (1 - corner.y) * 0.5 * height, behind: false };
  }
  corner.set(at.x, at.y + BODY_HEIGHT / 2, at.z).applyMatrix4(camera.matrixWorldInverse);
  // Camera space: x right, y up, looking down −z; behind, z > 0. Mirror nothing: use x and y.
  let dx = corner.x;
  let dy = -corner.y;
  dy = Math.max(dy, Math.abs(dx) * 0.2 + 0.01);
  const n = Math.hypot(dx, dy) || 1;
  const far = 4 * Math.max(width, height);
  dx = (dx / n) * far;
  dy = (dy / n) * far;
  return { x: width / 2 + dx, y: height / 2 + dy, behind: true };
}

/**
 * Where a marker off screen goes on the edge's line: pushed out from the middle toward (x, y)
 * until it meets the line, and the angle of that push.
 */
function toEdge(
  x: number,
  y: number,
  behind: boolean,
  edge: ScreenBox,
): { x: number; y: number; angle: number } {
  const cx = (edge.left + edge.right) / 2;
  const cy = (edge.top + edge.bottom) / 2;
  const dx = x - cx;
  let dy = y - cy;
  if (behind) dy = Math.max(dy, Math.abs(dx) * 0.2 + 1); // behind reads as "below"
  const sx = (edge.right - cx) / Math.max(Math.abs(dx), 1e-6);
  const sy = (edge.bottom - cy) / Math.max(Math.abs(dy), 1e-6);
  const k = Math.min(sx, sy);
  return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx) };
}

const round = new Vector3();

/**
 * The share of a ground ring round `c` (radius `GROUND_RING_RADIUS`) that is in the clear: on
 * screen inside `view`, not under or within `RING_COVER_MARGIN` of any of `covers` (the touch
 * controls), and not under any of `others` (the local player's own box). Points behind the camera
 * are not in the clear.
 */
export function ringClearShare(
  camera: Camera,
  c: Vec3,
  view: ScreenBox,
  covers: readonly ScreenBox[],
  width: number,
  height: number,
  others: readonly ScreenBox[] = [],
  oval: GroundOval | null = null,
): number {
  let clear = 0;
  for (let i = 0; i < CLEAR_SAMPLES; i++) {
    const a = (i / CLEAR_SAMPLES) * Math.PI * 2;
    if (oval) {
      // Round the oval instead (#397 rule 2), in its own frame.
      const u = Math.cos(a) * oval.along;
      const w = Math.sin(a) * oval.across;
      round.set(oval.x + oval.dx * u - oval.dz * w, oval.y, oval.z + oval.dz * u + oval.dx * w);
    } else {
      round.set(
        c.x + Math.cos(a) * GROUND_RING_RADIUS,
        c.y,
        c.z + Math.sin(a) * GROUND_RING_RADIUS,
      );
    }
    round.project(camera);
    if (round.z > 1) continue;
    const x = (round.x + 1) * 0.5 * width;
    const y = (1 - round.y) * 0.5 * height;
    if (x < view.left || x > view.right || y < view.top || y > view.bottom) continue;
    const m = RING_COVER_MARGIN;
    if (
      covers.some((b) => x >= b.left - m && x <= b.right + m && y >= b.top - m && y <= b.bottom + m)
    )
      continue;
    if (others.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)) continue;
    clear++;
  }
  return clear / CLEAR_SAMPLES;
}
