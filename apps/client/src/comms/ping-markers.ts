/**
 * World markers for pings (#87) and status markers (#42: the guide's target, the player's pack,
 * a downed teammate), drawn as pooled HTML over the canvas rather than in the 3D scene: fog,
 * grading, grain and darkness never touch them, so they stay readable at night, and they cost no
 * shader programs, draw calls or GPU memory. Elements are reused from a pool, so after warm-up
 * nothing is created per marker or per frame.
 *
 * Every marker takes one of three forms (#397, the supervisor's simplification; the rules are in
 * `marker-form.ts`):
 * - `pin`: the thing in the free picture and farther than 3 m: the disc over it on a short stem
 *   (48 px at most), its label above; where that is taken, beside or below it.
 * - `side`: anything else: the disc at the free picture's left or right side, its arrow outward,
 *   always with its name and distance; moved inwards until its label fits.
 * - `near`: 3 m or nearer, in the picture: no disc. A downed teammate gets the ring on the ground
 *   round their body, drawn in the 3D scene (`grounds`), or their outline lit (`outlines`); a
 *   thing with a width on the ground is ringed by the scene (`inView`).
 * The markers placed in a frame are kept off by the next (the source lists the most important
 * first). A downed teammate's marker never fades below `DOWNED_MIN_OPACITY`.
 */
import { resolveText, type PingIcon } from '@fch/content';
import { Vector3, type Camera } from 'three';
import { livePings, type PingEntry } from './comms-store';
import { groundDistance, type Vec3 } from './ping-aim';
import { pingTypeById } from './ping-bridge';
import { glyphSvg, type StatusIcon } from './ping-glyphs';
import { carvedSvg, type CarvedName } from '../ui/icons/carved-icons';
import { ARROW_HALF, ARROW_LEN, ARROW_SHAFT, chooseForm, type Form } from './marker-form';
import styles from './ping-markers.module.css';
import { setReviveBodies } from '../state/revive-bodies';

/** A measured size, or 0 where there is none (not laid out yet). */
const size = (v: number): number => (Number.isFinite(v) && v > 0 ? v : 0);

/** A thing's height when none is given, metres: the stem's dot stands just above this. */
const THING_TOP_DEFAULT = 0.3;
/** A lying body's top over its chest point, metres: the dot stands just above the body. */
const BODY_TOP = 0.35;

/** Elements made up front (each player has at most a few live pings). */
export const WARM_POOL = 8;
/**
 * Room kept between a marker's label and the safe area's side, CSS px: the cards' own margin
 * (#397 blind review: an edge label ran 18 px past the clock card's right side).
 */
const LABEL_MARGIN = 24;
/**
 * The same on the screen's edge (`.marker[data-edge='true'] .label`), CSS px: 10 px clear of the
 * disc, so the label never touches it or its arrow (#397 blind review, rule 6).
 */
export const EDGE_LABEL_OFFSET = 29;
/** The largest a marker is drawn (its distance scale), for room kept round its label. */
const LABEL_SCALE_MAX = 1.1;
/** The smallest (a far marker): its label then stands nearer its disc. */
const LABEL_SCALE_MIN = 0.82;

/** The badge floats this far above the ground point, metres. */
const BADGE_RISE = 1.6;
/** The local player's height for keeping markers off them, metres (head and shoulders). */
const PLAYER_HEIGHT = 1.8;
/** A placed ping's badge half size, CSS px (`.badge`: 38 px across). */
const BADGE_HALF = 19;
/** The last part of a ping's life, ms, over which its marker fades out. */
const FADE_MS = 2500;
/** A downed teammate's marker is never fainter than this (#296 round 8), near or far. */
export const DOWNED_MIN_OPACITY = 0.85;
/** A ring marker's disc radius, CSS px (`.marker[data-layout='ring'] .badge`: 44 px across). */
export const RING_RADIUS = 22;
/** The ring's circumference in its 44-unit view box (radius 19), for its dash. */
const RING_LENGTH = 2 * Math.PI * 19;

/** Screen-edge inset for markers that are off screen, CSS px (the bottom edge's, for the counter). */
const EDGE = 44;
/** Room kept round an edge marker from the cards, CSS px. */
const EDGE_CARD_GAP = 8;
/**
 * How far above the safe area's bottom a marker on the bottom edge, its disc and the gap kept
 * round it, reaches, CSS px: anything lower never moves it (the preview's counter, #393). The
 * counter is a preview readout under the markers' layer, not a control, so the gap is the cards'
 * (8 px), not the 24 px kept from the controls (#397 blind review): 44 − 19 − 8 = 17.
 */
export const BOTTOM_EDGE_CLEAR = EDGE - BADGE_HALF - EDGE_CARD_GAP;
/**
 * #296 round 10 review: a ring marker's disc rises straight up off the body, its stem growing,
 * when it would cover the local player or a touch control; never longer than this, CSS px (past
 * it, the edge form).
 */
export const RING_LIFT_MAX = 120;
/**
 * The longest stem in the ordinary case, CSS px (#397, the supervisor: 300 px is over a third of
 * an upright screen and reads as a line across the picture). Past it, a nearer spot is tried
 * first: the foot moved along the body (`FOOT_SHIFT_MAX`), then the disc beside the character the
 * stem would climb over. Only with neither clear does a stem grow longer (to about 300 px).
 */
export const STEM_SHORT = 150;
/** How far a stem's foot may move along the body, either way, for a shorter stem, CSS px. */
export const FOOT_SHIFT_MAX = 24;

/** A ring marker's name above its disc: its bottom this far over the disc's middle, CSS px. */
export const RING_NAME_OFFSET = 26;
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

/** The three forms of a ring marker (see the file's comment). */
export type RingMode = 'ground' | 'stem' | 'edge';

/** Whether any of `parts` lies over any of `boxes`. */
function overlapsAny(parts: readonly ScreenBox[], boxes: readonly ScreenBox[]): boolean {
  return parts.some((a) =>
    boxes.some((b) => a.right > b.left && a.left < b.right && a.bottom > b.top && a.top < b.bottom),
  );
}

/** A screen box, CSS px. */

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

/** The size a carved glyph is drawn at on an edge disc, px (the ping glyphs are 22). */
const EDGE_GLYPH_PX = 20;

interface Marker {
  root: HTMLDivElement;
  badge: HTMLDivElement;
  glyph: HTMLDivElement;
  /** The glyph drawn on the screen edge instead of `glyph`, when the look gives one. */
  edgeGlyph: HTMLDivElement;
  /** Which carved glyph `edgeGlyph` holds ('' for none). */
  shownEdgeGlyph: string;
  /** Last placed as under a HUD card (#397 follow-up 5), for the form's hysteresis. */
  underCard: boolean;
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
  /** A ring marker's name (#397), and whether it shows now. */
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
  /**
   * #397 follow-up 3 (the supervisor: the gold edge arrow ran through an empty circle): on the
   * screen edge the disc shows this carved glyph instead of `icon`, and its arrow is built as every
   * other's. The guide gives the verb Use will show there (a pin on the edge read as "here").
   */
  edgeGlyph?: CarvedName;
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
  /** A ring marker's time is short (`URGENT_SECONDS`): the ring turns red. */
  urgent?: boolean;
  /**
   * Use names the thing it marks, and the marker is given only while Use does not (`named-hold`):
   * it keeps its disc or arrow at any distance, never the near form, so there is no spot where
   * neither shows (#397: the reeds at 2 to 2.5 m).
   */
  untilUsed?: boolean;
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
  /** Revivable downed bodies on screen this frame (`revive-bodies`: the controls give way). */
  private readonly bodies: ScreenBox[] = [];
  private bodiesPublished = false;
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
    this.bodies.length = 0;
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
        this.setEdgeGlyph(marker, look.edgeGlyph);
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
        look.untilUsed ? -1 : undefined,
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
    // Only the layer that has drawn a downed teammate writes (the pings' layer never does).
    if (this.bodies.length > 0 || this.bodiesPublished) {
      setReviveBodies([...this.bodies]);
      this.bodiesPublished = this.bodies.length > 0;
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
    _rise: number,
    placed: ScreenBox[] = [],
    thingTop = 0,
    nearM?: number,
  ): void {
    const metres = player ? Math.round(groundDistance(player, ping)) : -1;
    // Nearer markers a little larger, far ones never smaller than readable.
    const scale =
      metres < 0 ? 1 : Math.min(LABEL_SCALE_MAX, Math.max(LABEL_SCALE_MIN, 1.12 - metres / 180));
    const form = this.placeByForm(
      m,
      ping,
      thingTop,
      metres,
      scale,
      camera,
      player,
      width,
      height,
      placed,
      nearM,
    );
    const left = now - ping.expiresAt + FADE_MS;
    const fade = left > 0 ? Math.max(0, 1 - left / FADE_MS) : 1;
    // Faded near the player over its thing only; at the side always whole.
    m.root.style.opacity = (
      fade * (form.kind === 'pin' ? nearFade(ping.pingType, metres) : 1)
    ).toFixed(3);
  }

  /**
   * #397, the supervisor's three forms (`marker-form.ts`): over the thing in the free picture
   * (`pin`), at the free picture's left or right side (`side`), or none near by (`near`: the
   * scene rings the thing). Sets the marker's distance words, places and draws it, and adds what
   * it takes to `placed`.
   */
  private placeByForm(
    m: Marker,
    at: Vec3,
    thingTop: number,
    metres: number,
    scale: number,
    camera: Camera,
    player: Vec3 | null,
    width: number,
    height: number,
    placed: ScreenBox[],
    nearM?: number,
  ): Form {
    ground.set(at.x, at.y, at.z).project(camera);
    const behind = ground.z > 1;
    const gx = ((behind ? -ground.x : ground.x) + 1) * 0.5 * width;
    const gy = (1 - (behind ? -ground.y : ground.y)) * 0.5 * height;
    let ty = gy;
    if (!behind) {
      stemTop.set(at.x, at.y + (thingTop > 0 ? thingTop : THING_TOP_DEFAULT), at.z).project(camera);
      ty = Math.min(gy, (1 - stemTop.y) * 0.5 * height);
    }
    this.setDistance(m, metres, false);
    this.measureLabel(m);
    if (m.labelHeight <= 0) m.labelHeight = m.label.offsetHeight;
    const cards = this.cardClear();
    const controls = this.edgeClear().filter((b) => !cards.some((c) => sameBox(c, b)));
    const me = player ? this.playerBox(camera, player, width, height) : null;
    const form = chooseForm({
      width,
      height,
      insets: this.insets(),
      metres,
      ...(nearM === undefined ? {} : { nearM }),
      behind,
      top: { x: gx, y: ty },
      foot: { x: gx, y: gy },
      // A ring marker's disc is larger (44 px across); every head is the same (`ARROW_LEN`), and
      // stands `ARROW_SHAFT` out on a shaft from the rim (the guide's too: #397 follow-up 3).
      disc: (m.root.dataset.layout === 'ring' ? RING_RADIUS : BADGE_HALF) * scale,
      arrow: {
        len: (ARROW_LEN + ARROW_SHAFT) * scale,
        half: ARROW_HALF * scale,
      },
      label: { w: 2 * size(m.labelHalf) * scale, h: size(m.labelHeight) * scale },
      controls,
      cards,
      others: [
        ...placed,
        ...this.useClear(),
        ...(me ? [me] : []),
        ...this.peopleBoxes(camera, width, height),
      ],
      underCard: m.underCard,
    });
    m.underCard = form.kind === 'side' && form.underCard === true;
    if (form.kind === 'side' && form.noDistance) this.setDistance(m, metres, true);
    this.drawForm(m, form, scale, placed);
    return form;
  }

  /** The distance words: `metres m`, or none (unknown, or `none`). Remeasured on change. */
  private setDistance(m: Marker, metres: number, none: boolean): void {
    const key = none || metres < 0 ? -1 : metres;
    if (key === m.shownMetres) return;
    m.shownMetres = key;
    m.distance.textContent = key < 0 ? '' : `${key} m`;
    m.labelHalf = -1;
    m.labelHeight = -1;
  }

  /** Puts the marker's parts where `form` says (DOM writes only on change where it can). */
  private drawForm(m: Marker, form: Form, scale: number, placed: ScreenBox[]): void {
    if (m.root.dataset.form !== form.kind) m.root.dataset.form = form.kind;
    const moved = form.kind === 'pin' && form.moved ? 'true' : 'false';
    if (m.root.dataset.moved !== moved) m.root.dataset.moved = moved;
    // Within reach but out of the picture: the side form with the name alone (tests read it).
    const near = String(form.kind === 'side' && form.noDistance);
    if (m.root.dataset.near !== near) m.root.dataset.near = near;
    m.onThing = form.kind !== 'side';
    if (form.kind === 'near') {
      this.showEdge(m, false);
      return;
    }
    this.showEdge(m, form.kind === 'side');
    const { disc: d, label } = form;
    m.root.style.transform = `translate3d(${d.x.toFixed(1)}px, ${d.y.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    // The label where the form put it, in the marker's own (unscaled) px from the disc's middle.
    const ls = m.label.style;
    ls.left = `${((label.left - d.x) / scale).toFixed(1)}px`;
    ls.top = `${((label.top - d.y) / scale).toFixed(1)}px`;
    ls.bottom = 'auto';
    ls.transform = 'none';
    m.labelShift = 0;
    if (form.kind === 'pin') {
      // From the disc's middle to the dot (the disc covers its first part), any direction.
      const dx = form.dot.x - d.x;
      const dy = form.dot.y - d.y;
      const s = m.stem.style;
      s.top = '0px';
      s.transformOrigin = '1px 0';
      s.height = `${(Math.hypot(dx, dy) / scale).toFixed(1)}px`;
      s.transform = `rotate(${Math.atan2(-dx, dy).toFixed(3)}rad)`;
      if (m.stem.dataset.dot !== 'true') m.stem.dataset.dot = 'true';
    } else {
      m.arrow.style.transform = `rotate(${form.angle.toFixed(3)}rad)`;
    }
    const r = (m.root.dataset.layout === 'ring' ? RING_RADIUS : BADGE_HALF) * scale;
    placed.push(disc(d.x, d.y, r), label);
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

  /** The carved glyph the disc shows on the screen edge (none: `glyph` there too). */
  private setEdgeGlyph(m: Marker, name: CarvedName | undefined): void {
    const want = name ?? '';
    if (m.shownEdgeGlyph === want) return;
    m.shownEdgeGlyph = want;
    m.edgeGlyph.innerHTML = name ? carvedSvg(name, EDGE_GLYPH_PX) : '';
    m.root.dataset.edgeGlyph = name ? 'true' : 'false';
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
    _now: number,
    width: number,
    height: number,
    placed: ScreenBox[],
  ): void {
    const metres = player ? groundDistance(player, ping) : -1;
    const inset = this.insets();
    const view = {
      left: inset.left,
      top: inset.top,
      right: width - inset.right,
      bottom: height - inset.bottom,
    };
    const chest = (ping.entityId !== null ? this.anchor(ping.entityId) : null) ?? ping;
    const oval = ping.entityId !== null ? this.oval(ping.entityId) : null;
    const opacity = nearFade(ping.pingType, metres < 0 ? -1 : metres, true).toFixed(3);
    m.root.style.opacity = opacity;
    // NEAR (#397, the supervisor's forms): within `GROUND_RING_M`, seen, and half the ring in the
    // frame: no disc, the ring on the ground round the body (or its outline), REVIVE names them.
    const body = bodyBox(camera, chest, width, height);
    const lying = lyingBox(camera, chest, width, height);
    if (lying) this.bodies.push(lying);
    const hold = m.mode === 'ground' ? GROUND_RING_HOLD : 0;
    let ground =
      metres >= 0 &&
      metres <= GROUND_RING_M + hold &&
      body !== null &&
      (ping.entityId === null || this.seen(ping.entityId)) &&
      ringClearShare(camera, chest, view, [], width, height, [], oval) >=
        RING_IN_FRAME_MIN + (m.mode === 'ground' ? 0 : RING_CLEAR_HYSTERESIS);
    if (!ground) {
      // Otherwise by its distance (#397, the supervisor's forms): within `NEAR_M` and in the
      // picture, NEAR (its outline when the ring will not fit, REVIVE names them); near but out
      // of it, the side form without a distance; past it, the pin or the side form. A disc is
      // never nameless, even while Use names them.
      this.nameRing(m, m.ringWho !== '');
      const form = this.placeByForm(
        m,
        chest,
        BODY_TOP,
        metres < 0 ? -1 : Math.round(metres),
        1,
        camera,
        player,
        width,
        height,
        placed,
      );
      if (form.kind === 'near') ground = true;
    }
    const mode: RingMode = ground ? 'ground' : m.root.dataset.form === 'side' ? 'edge' : 'stem';
    if (ground) {
      this.nameRing(m, false);
      if (m.root.dataset.form !== 'near') m.root.dataset.form = 'near';
      this.showEdge(m, false);
      const me = player ? this.playerBox(camera, player, width, height) : null;
      // The same mark both ways up (#397 review): the ground ring, also under the controls (they
      // give way over a revivable body, `revive-bodies`); the body's outline only when the
      // player's own figure hides most of the ring.
      const clear = ringClearShare(camera, chest, view, [], width, height, me ? [me] : [], oval);
      const back = m.groundLook === 'outline' ? RING_CLEAR_HYSTERESIS : 0;
      const look: GroundLook = clear < RING_CLEAR_ANY + back ? 'outline' : 'ring';
      if (m.groundLook !== look) {
        m.groundLook = look;
        m.root.dataset.ground = look;
      }
      if (ping.entityId !== null) {
        if (look === 'ring')
          this.grounds.push({
            entityId: ping.entityId,
            x: chest.x,
            y: chest.y,
            z: chest.z,
            left: Math.min(1, Math.max(0, left)),
            opacity: Number(opacity),
            urgent,
          });
        else this.outlines.push(ping.entityId);
      }
    } else if (m.groundLook !== null) {
      m.groundLook = null;
      delete m.root.dataset.ground;
    }
    if (m.mode !== mode) {
      m.mode = mode;
      m.root.dataset.mode = mode;
    }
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

  /** A ring marker's name on or off: its words and label size (DOM on change). */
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

  /** The boxes of every character standing (`standing`), near or far: no disc stands on one. */
  private peopleBoxes(camera: Camera, width: number, height: number): ScreenBox[] {
    const out: ScreenBox[] = [];
    for (const c of this.standing()) {
      const b = this.playerBox(camera, c, width, height);
      if (b) out.push(b);
    }
    return out;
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
    const edgeGlyph = el('div', styles.edgeGlyph);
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
    badge.append(ringSvg, glyph, edgeGlyph);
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
      edgeGlyph,
      shownEdgeGlyph: '',
      underCard: false,
      shownMetres: Number.NaN,
      labelHalf: -1,
      labelShift: 0,
      labelHeight: -1,
      labelUp: false,
      labelHidden: false,
      onThing: false,
      flipped: false,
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
    m.underCard = false;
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
    this.setEdgeGlyph(m, look.edgeGlyph);
    m.name.textContent = ring ? '' : name;
    m.shownName = name;
    // Plain text: names are sanitized by the authority and never parsed as markup. A ring marker
    // has no words on it (they are in the rows at the top).
    m.who.textContent = ring ? '' : (look.who ?? this.nameOf(ping.playerId) ?? '');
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

const corner = new Vector3();

/**
 * A downed body's box on screen, CSS px: the box round its ground point (`BODY_HALF` each way,
 * `BODY_HEIGHT` tall) through the camera, off screen too. Null when any of it is behind the
 * camera (then only its direction is known).
 */
/**
 * A body lying on the ground round `at` (its chest), on screen: 0.9 m each way along the ground
 * and half a metre high. Null when any corner is behind the camera.
 */
export function lyingBox(
  camera: Camera,
  at: Vec3,
  width: number,
  height: number,
): ScreenBox | null {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const dx of [-0.9, 0.9])
    for (const dz of [-0.9, 0.9])
      for (const dy of [0, 0.5]) {
        corner.set(at.x + dx, at.y + dy, at.z + dz).project(camera);
        if (corner.z > 1 || corner.z < -1) return null;
        const x = (corner.x + 1) * 0.5 * width;
        const y = (1 - corner.y) * 0.5 * height;
        l = Math.min(l, x);
        r = Math.max(r, x);
        t = Math.min(t, y);
        b = Math.max(b, y);
      }
  return { left: l, top: t, right: r, bottom: b };
}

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
