/**
 * Where a world marker goes: three forms and nothing else (#397, the supervisor's simplification
 * of the marker layer after the blind round of 68862be3). Pure: screen boxes in, a placement out.
 *
 * - `pin` (FORM 1): the thing is in the free picture (in front of the camera, inside the safe
 *   area, under no card or control) and farther than `NEAR_M`. The disc stands over it with a
 *   short stem and its label above. Where that spot is taken: the disc beside or below it, the
 *   stem never longer than `STEM_MAX`, first clear spot wins. The stem's dot sits just above the
 *   thing (just below it, for the spot below), never on it. With no clear spot, the side form.
 * - `side` (FORM 2): the thing is not in the free picture (outside, behind, under a card or a
 *   control). The disc at the left or right side of the free picture, its arrow outward, ALWAYS
 *   with its label. With no room for the label there, the disc moves inwards until it fits. Never
 *   at the bottom centre, never without its label.
 * - `near`: `NEAR_M` or nearer with the thing in the picture: no disc (the scene rings the thing
 *   on the ground, or lights a body's outline, and the Use button names it). Near but outside the
 *   picture: the side form, its label without the distance (`noDistance`).
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Point {
  x: number;
  y: number;
}

/** Things nearer than this, metres, take the near form (ground ring or outline, no disc). */
export const NEAR_M = 3;
/** The stem over the thing, from the disc's rim to the dot, CSS px: preferred, then the rest. */
export const STEM_ABOVE = [28, 40, 48, 18] as const;
/** No stem is ever longer than this, CSS px (the supervisor: never a long line). */
export const STEM_MAX = 48;
/** The longest stem of an in-view marker whose disc had to move off a control (#397 review D). */
export const MOVED_STEM_MAX = 96;
/** The dot sits this far above the thing's top (or below its foot, for the spot below), CSS px. */
export const DOT_GAP = 6;
/** Between the disc and its label, CSS px. */
export const LABEL_GAP = 6;
/** Kept round every part against cards, controls and other markers, CSS px. */
export const CLEAR_GAP = 6;
/** The stem's dot as drawn, CSS px: 10 across with a 2 px dark ring (`.stem::after`). */
export const DOT_RADIUS = 7;
/** A beside disc may drop under its dot by this share of its reach, to clear a card above. */
export const BESIDE_DROP_MAX = 0.45;
/** Kept inside the safe area, CSS px. */
export const FRAME_MARGIN = 8;
/** A side disc's centre from the free picture's side, CSS px, before it moves inwards. */
export const SIDE_IN = 30;
/** How far a side disc may move inwards at most, as a share of the free picture's width. */
export const SIDE_INWARD_MAX = 0.42;
/** A side arrow points at most this far (radians) off straight out of its side. */
export const SIDE_ARROW_TILT = Math.PI / 3;
/**
 * Every edge marker's arrow (#397 and playable 13, the reviewer: one construction for all, gold,
 * pink and blue; only the colour differs): a head `ARROW_LEN` long and `ARROW_HALF` each way
 * across, its base on the disc's rim, its point outward. CSS px at scale 1
 * (`ping-markers.module.css`, `.arrow::before`).
 */
export const ARROW_LEN = 21;
export const ARROW_HALF = 8;
/**
 * The shaft between the disc's rim and the head of every edge arrow but the guide's, px (#397 blind
 * review of 6b8eaa8b, point 7: the crew marker had a bare head; now the same shafted arrow as the
 * gold one). The guide's shaft runs across its disc, whose glyph is hidden on the edge; the others
 * keep their glyph, so theirs runs out from the rim and the head stands this much farther out.
 */
export const ARROW_SHAFT = 7;
/** The whole arrow stays this far inside the safe area, CSS px (the reviewer: tips were cut). */
export const ARROW_SCREEN_GAP = 6;
/** The arrow keeps this far off every control, CSS px (DEADFALL PILE's point lay on CROUCH). */
export const ARROW_CONTROL_GAP = 8;
/** The ring round a disc (its glow) past its rim, as a share of the disc's half size (6 px). */
export const SIDE_RING = 6 / 19;

/** A side arrow's three corners: its point and the two ends of its base on the rim. */
export function arrowCorners(
  disc: Point,
  r: number,
  angle: number,
  len = ARROW_LEN,
  half = ARROW_HALF,
): Point[] {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const base = { x: disc.x + ux * r, y: disc.y + uy * r };
  return [
    { x: disc.x + ux * (r + len), y: disc.y + uy * (r + len) },
    { x: base.x - uy * half, y: base.y + ux * half },
    { x: base.x + uy * half, y: base.y - ux * half },
  ];
}

export interface FormInput {
  width: number;
  height: number;
  /** The safe area's insets. */
  insets: { top: number; right: number; bottom: number; left: number };
  /** Distance, metres; negative when unknown (never near). */
  metres: number;
  /**
   * Within this, metres, and in the picture: the near form (`NEAR_M` if absent). Negative: never
   * near. A marker over a thing that Use names keeps its disc until Use names it (#397, the
   * supervisor's play of 1afec6d1: 2 to 2.5 m from the reeds, Use's reach was shorter than
   * `NEAR_M`, so there was neither a disc nor a Use name).
   */
  nearM?: number;
  /** Behind the camera: never in the picture. */
  behind: boolean;
  /** The thing's top on screen (mirrored when behind), and its ground point. */
  top: Point;
  foot: Point;
  /** The side form's arrow at this marker's scale (`ARROW_LEN`, `ARROW_HALF` when absent). */
  arrow?: { len: number; half: number };
  /** The disc's radius as drawn, and the label's size as drawn, CSS px. */
  disc: number;
  label: { w: number; h: number };
  /** Touch controls and HUD cards: the free picture is the safe area without them. */
  controls: readonly Box[];
  cards: readonly Box[];
  /** Other things to keep off (markers placed before this one, the local player). */
  others: readonly Box[];
  /** Last frame it was under a card (`underCard` on its side form): the way back is harder. */
  underCard?: boolean;
}

export type Form =
  | { kind: 'near' }
  | {
      kind: 'pin';
      /** Where the disc stands relative to its thing. */
      spot: 'above' | 'right' | 'left' | 'below';
      disc: Point;
      dot: Point;
      /** The label's box. */
      label: Box;
      /** In the picture but no usual spot clear: the disc moved off, a longer stem (#397 D). */
      moved?: true;
    }
  | {
      kind: 'side';
      edge: 'left' | 'right';
      disc: Point;
      label: Box;
      /** The arrow's angle, radians (0 points right, y down). */
      angle: number;
      /** Near but outside the picture: the label without the distance. */
      noDistance: boolean;
      /** In the picture, but so close to a HUD card that it counts as under it (follow-up 5). */
      underCard?: true;
    };

const grow = (b: Box, g: number): Box => ({
  left: b.left - g,
  top: b.top - g,
  right: b.right + g,
  bottom: b.bottom + g,
});

const hits = (a: Box, b: Box): boolean =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const pointIn = (p: Point, b: Box): boolean =>
  p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom;

const discBox = (p: Point, r: number): Box => ({
  left: p.x - r,
  right: p.x + r,
  top: p.y - r,
  bottom: p.y + r,
});

/** The safe area. */
export function frameOf(i: FormInput): Box {
  return {
    left: i.insets.left,
    top: i.insets.top,
    right: i.width - i.insets.right,
    bottom: i.height - i.insets.bottom,
  };
}

/** Whether the thing (its top and its foot) is in the free picture. */
export function inFreePicture(i: FormInput): boolean {
  if (i.behind) return false;
  const f = frameOf(i);
  const blocks = [...i.controls, ...i.cards].map((b) => grow(b, CLEAR_GAP));
  return [i.top, i.foot].every((p) => pointIn(p, f) && !blocks.some((b) => pointIn(p, b)));
}

/** Whether the parts are whole inside the frame's margin and clear of everything to keep off. */
function clear(i: FormInput, parts: readonly Box[]): boolean {
  const f = grow(frameOf(i), -FRAME_MARGIN);
  const keep = [...i.controls, ...i.cards, ...i.others];
  return parts.every(
    (p) =>
      p.left >= f.left &&
      p.right <= f.right &&
      p.top >= f.top &&
      p.bottom <= f.bottom &&
      !keep.some((k) => hits(grow(p, CLEAR_GAP), k)),
  );
}

/** Whether none of `parts` touches a control (no frame margin, no gap: they are drawn sizes). */
function offControls(i: FormInput, parts: readonly Box[]): boolean {
  return parts.every((p) => !i.controls.some((k) => hits(p, k)));
}

/** A label box centred on `x`, slid to stay whole inside the frame's margin. */
function labelAt(i: FormInput, x: number, top: number): Box {
  const f = grow(frameOf(i), -FRAME_MARGIN);
  const w = i.label.w;
  const left = Math.max(f.left, Math.min(x - w / 2, f.right - w));
  return { left, right: left + w, top, bottom: top + i.label.h };
}

/** FORM 1: the first clear spot over, beside or below the thing; null when none is. */
export function pinForm(i: FormInput): Extract<Form, { kind: 'pin' }> | null {
  const r = i.disc;
  const dot = { x: i.top.x, y: i.top.y - DOT_GAP };
  const tries: Extract<Form, { kind: 'pin' }>[] = [];
  for (const stem of STEM_ABOVE) {
    const disc = { x: dot.x, y: dot.y - stem - r };
    const top = disc.y - r - LABEL_GAP - i.label.h;
    tries.push({ kind: 'pin', spot: 'above', disc, dot, label: labelAt(i, disc.x, top) });
  }
  // Beside, level with the dot (#397, the supervisor: never a disc hanging under its dot when a
  // side fits): the disc's rim `STEM_MAX * 0.8` from the dot, the label outward of it.
  const along = STEM_MAX * 0.8 + r;
  for (const dir of [1, -1] as const) {
    const disc = { x: dot.x + dir * along, y: dot.y };
    const mid = disc.y - i.label.h / 2;
    const left = dir > 0 ? disc.x + r + LABEL_GAP : disc.x - r - LABEL_GAP - i.label.w;
    tries.push({
      kind: 'pin',
      spot: dir > 0 ? 'right' : 'left',
      disc,
      dot,
      label: { left, right: left + i.label.w, top: mid, bottom: mid + i.label.h },
    });
  }
  // Beside, the label under the disc (#397, 26 upright: no room for it outward on a narrow
  // phone): the disc still level with its dot, never hanging under it.
  for (const dir of [1, -1] as const) {
    const disc = { x: dot.x + dir * along, y: dot.y };
    tries.push({
      kind: 'pin',
      spot: dir > 0 ? 'right' : 'left',
      disc,
      dot,
      label: labelAt(i, disc.x, disc.y + r + LABEL_GAP),
    });
  }
  // Beside, a card just over the thing (#397, 26 upright: the crate 14 px under the guide card,
  // so a level disc would lie on the card): the dot at the thing's side, the disc dropped just
  // clear of the card, the stem still a gentle slope sideways, never a pin hanging down.
  const side = { x: i.top.x, y: (i.top.y + i.foot.y) / 2 };
  const drop = along * BESIDE_DROP_MAX;
  const lows = [...i.cards, ...i.controls, ...i.others]
    .map((k) => k.bottom + CLEAR_GAP + r + 1)
    .filter((y) => y > side.y && y <= side.y + drop)
    .sort((a, b) => a - b);
  for (const y of lows) {
    for (const dir of [1, -1] as const) {
      const disc = { x: side.x + dir * along, y };
      const mid = y - i.label.h / 2;
      const left = dir > 0 ? disc.x + r + LABEL_GAP : disc.x - r - LABEL_GAP - i.label.w;
      const spot = dir > 0 ? 'right' : 'left';
      tries.push({
        kind: 'pin',
        spot,
        disc,
        dot: side,
        label: { left, right: left + i.label.w, top: mid, bottom: mid + i.label.h },
      });
      tries.push({
        kind: 'pin',
        spot,
        disc,
        dot: side,
        label: labelAt(i, disc.x, disc.y + r + LABEL_GAP),
      });
    }
  }
  // Below: the dot just under the thing's foot, the disc under it, the label under the disc.
  const under = { x: i.foot.x, y: i.foot.y + DOT_GAP };
  for (const stem of [28, STEM_MAX]) {
    const disc = { x: under.x, y: under.y + stem + r };
    tries.push({
      kind: 'pin',
      spot: 'below',
      disc,
      dot: under,
      label: labelAt(i, disc.x, disc.y + r + LABEL_GAP),
    });
  }
  // The dot too (#397 blind review of 8bf8fb88, should 7: 26 sideways, the crate's dot 14 device
  // px from the day card's corner, where the disc and label keep `CLEAR_GAP`).
  return (
    tries.find((t) => clear(i, [discBox(t.disc, r), t.label, discBox(t.dot, DOT_RADIUS)])) ?? null
  );
}

/** FORM 2: the disc at the free picture's left or right side, its label always shown. */
export function sideForm(i: FormInput, noDistance = false): Extract<Form, { kind: 'side' }> {
  const f = frameOf(i);
  const r = i.disc;
  const cx = (f.left + f.right) / 2;
  const edge: 'left' | 'right' = i.foot.x < cx ? 'left' : 'right';
  const out = edge === 'right' ? 1 : -1;
  const lo = f.top + FRAME_MARGIN + r;
  const hi = f.bottom - FRAME_MARGIN - r;
  const wantY = Math.min(hi, Math.max(lo, i.behind ? (lo + hi) / 2 : i.foot.y));
  const inwardMax = (f.right - f.left) * SIDE_INWARD_MAX;
  const angleTo = (p: Point): number => {
    const a = Math.atan2(i.foot.y - p.y, out * Math.max(1, Math.abs(i.foot.x - p.x)));
    const tilt = Math.max(-SIDE_ARROW_TILT, Math.min(SIDE_ARROW_TILT, a));
    return out > 0 ? tilt : Math.PI - tilt;
  };
  // The label always on the inner side, level with the disc (#397, the supervisor: the arrow
  // points outward, so nothing of the label is ever in its way).
  const labels = (d: Point): Box[] => {
    const top = d.y - i.label.h / 2;
    const innerLeft = out > 0 ? d.x - r - LABEL_GAP - i.label.w : d.x + r + LABEL_GAP;
    return [{ left: innerLeft, right: innerLeft + i.label.w, top, bottom: top + i.label.h }];
  };
  const len = i.arrow?.len ?? ARROW_LEN;
  const half = i.arrow?.half ?? ARROW_HALF;
  // The disc's middle far enough in that its whole arrow, pointing straight out, stays inside.
  const sideIn = Math.max(SIDE_IN, r + len + ARROW_SCREEN_GAP);
  const inner = grow(f, -ARROW_SCREEN_GAP);
  const arrowOk = (d: Point, angle: number): boolean => {
    const c = arrowCorners(d, r, angle, len, half);
    if (
      !c.every(
        (p) => p.x >= inner.left && p.x <= inner.right && p.y >= inner.top && p.y <= inner.bottom,
      )
    )
      return false;
    const box = {
      left: Math.min(...c.map((p) => p.x)),
      right: Math.max(...c.map((p) => p.x)),
      top: Math.min(...c.map((p) => p.y)),
      bottom: Math.max(...c.map((p) => p.y)),
    };
    // The arrow 8 px off every control, and the ring round the disc off them too.
    return offControls(i, [grow(box, ARROW_CONTROL_GAP), discBox(d, r * (1 + SIDE_RING))]);
  };
  for (let inward = 0; inward <= inwardMax; inward += 8) {
    const x = edge === 'right' ? f.right - sideIn - inward : f.left + sideIn + inward;
    // From its true height outwards, up and down, over the whole side.
    for (let s = 0; s <= hi - lo; s += 6) {
      for (const y of s === 0 ? [wantY] : [wantY + s, wantY - s]) {
        if (y < lo || y > hi) continue;
        const d = { x, y };
        const angle = angleTo(d);
        if (!arrowOk(d, angle)) continue;
        for (const label of labels(d))
          if (clear(i, [discBox(d, r), label]))
            return { kind: 'side', edge, disc: d, label, angle, noDistance };
      }
    }
  }
  // Nothing clear anywhere on that side: at its true height, the label inward all the same.
  const d = { x: edge === 'right' ? f.right - sideIn : f.left + sideIn, y: wantY };
  return { kind: 'side', edge, disc: d, label: labels(d)[0]!, angle: angleTo(d), noDistance };
}

/** A marker under a card comes back to a pin only once its dot is this much farther clear, px. */
export const UNDER_CARD_EXIT = 8;

/** Whether a pin's dot at `dot` comes within `gap` px of a HUD card. */
function crowdsCard(i: FormInput, dot: Point, gap: number): boolean {
  return i.cards.some((k) => hits(grow(discBox(dot, DOT_RADIUS), gap), k));
}

/** Which form, and where. */
export function chooseForm(i: FormInput): Form {
  const nearM = i.nearM ?? NEAR_M;
  const near = nearM >= 0 && i.metres >= 0 && i.metres <= nearM;
  const f = frameOf(i);
  const inPicture = !i.behind && pointIn(i.foot, f);
  if (near) return inPicture ? { kind: 'near' } : sideForm(i, true);
  // #397 follow-up 5, the supervisor's choice (a): a thing so close to a HUD card that its dot
  // cannot keep `CLEAR_GAP` from it (the crate 94 m off, 4 px under the day card) counts as under
  // the card: no pin; the side form points at it from the edge. With hysteresis, so it does not
  // flick between the two as the card's edge and the thing pass.
  const gap = CLEAR_GAP + (i.underCard ? UNDER_CARD_EXIT : 0);
  let crowded = false;
  const keep = <T extends Extract<Form, { kind: 'pin' }>>(pin: T | null): T | null => {
    if (pin && crowdsCard(i, pin.dot, gap)) {
      crowded = true;
      return null;
    }
    return pin;
  };
  if (inFreePicture(i)) {
    const pin = keep(pinForm(i));
    if (pin) return pin;
  }
  // #397 review D: in the picture (under a control or a card, or with no usual spot clear), the
  // in-view marker all the same: the disc moved to a clear place, its stem still on the thing.
  // The outward arrow is only for a thing that is not in the picture.
  if (inPicture) {
    const pin = keep(pinForm(i));
    if (pin && !endHidden(i, pin.dot)) return pin;
    const moved = keep(movedPin(i));
    if (moved) return moved;
  }
  const side = sideForm(i);
  // Under a card: a pin was refused for crowding one, or the thing's own ends crowd one.
  const ends = [{ x: i.top.x, y: i.top.y - DOT_GAP }, i.foot];
  const under = crowded || (inPicture && ends.some((p) => crowdsCard(i, p, gap)));
  return under ? { ...side, underCard: true } : side;
}

/** Whether a stem's end at `p` would not show: off the picture, or under a control or card. */
export function endHidden(i: FormInput, p: Point): boolean {
  return !pointIn(p, frameOf(i)) || [...i.controls, ...i.cards].some((b) => pointIn(p, grow(b, 2)));
}

/** Directions to try, every 15 degrees, nearest to straight up first (0 is up, y down). */
const MOVED_ANGLES = Array.from({ length: 24 }, (_, k) => (k * Math.PI) / 12).sort(
  (a, b) => Math.min(a, 2 * Math.PI - a) - Math.min(b, 2 * Math.PI - b),
);

/**
 * The in-view marker with its disc moved (#397 review D): the nearest clear disc and label round
 * the thing's top (or foot, if the top is off the picture), the stem from the disc back to it, at
 * any angle, at most `MOVED_STEM_MAX`, ending on a part of the thing that shows. Null when the
 * thing is wholly under a control or card, or nothing that close is clear (then the side form).
 */
export function movedPin(i: FormInput): Extract<Form, { kind: 'pin' }> | null {
  const r = i.disc;
  // The stem must visibly end on the thing (the supervisor): its end on the top or the foot,
  // whichever shows (in the picture, not under a control or card). Neither: no moved pin.
  const ends = [{ x: i.top.x, y: i.top.y - DOT_GAP }, { ...i.foot }].filter(
    (p) => !endHidden(i, p),
  );
  // An end whose dot keeps `CLEAR_GAP` from the cards and controls first (#397 blind review of
  // 8bf8fb88, should 7: the crate's dot 14 device px from the day card's corner).
  const roomy = (p: Point) =>
    ![...i.controls, ...i.cards].some((k) => hits(grow(discBox(p, DOT_RADIUS), CLEAR_GAP), k));
  const dot = ends.find(roomy) ?? ends[0];
  if (!dot) return null;
  for (let dist = STEM_MAX * 0.8 + r; dist <= MOVED_STEM_MAX + r; dist += 8) {
    for (const a of MOVED_ANGLES) {
      const disc = { x: dot.x + Math.sin(a) * dist, y: dot.y - Math.cos(a) * dist };
      const dx = disc.x - dot.x;
      const dy = disc.y - dot.y;
      const spot: 'above' | 'right' | 'left' | 'below' =
        Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy < 0 ? 'above' : 'below';
      const mid = disc.y - i.label.h / 2;
      const outLeft = dx >= 0 ? disc.x + r + LABEL_GAP : disc.x - r - LABEL_GAP - i.label.w;
      const labels: Box[] = [
        { left: outLeft, right: outLeft + i.label.w, top: mid, bottom: mid + i.label.h },
        dy < 0
          ? labelAt(i, disc.x, disc.y - r - LABEL_GAP - i.label.h)
          : labelAt(i, disc.x, disc.y + r + LABEL_GAP),
      ];
      for (const label of labels)
        if (clear(i, [discBox(disc, r), label]))
          return { kind: 'pin', spot, disc, dot, label, moved: true };
    }
  }
  return null;
}
