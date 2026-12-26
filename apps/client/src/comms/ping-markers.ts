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
 * A `plate` marker (#296 round 8: a downed teammate) is drawn as one solid plate in the item
 * tag's ink, its glyph, name, state and distance in a row, with a plain stem to the ground: it
 * never fades below `PLATE_MIN_OPACITY`, and its edge inset follows its own width.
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
/** Gap kept between a lifted marker's badge and the player's head, CSS px. */
const HEAD_GAP = 10;
/** The longest stem, CSS px: long enough to reach the ground under a marker lifted over the player. */
const STEM_MAX = 320;
/** The last part of a ping's life, ms, over which its marker fades out. */
const FADE_MS = 2500;
/** A plate marker is never fainter than this (#296 round 8), near or far. */
export const PLATE_MIN_OPACITY = 0.85;
/** A plate's half height, CSS px (`.marker[data-layout='plate'] .label`). */
const PLATE_HALF_HEIGHT = 17;
/** Gap kept between a plate and the screen's edge, CSS px. */
const PLATE_EDGE_GAP = 10;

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
  /** What it shows now (to touch the DOM only on change). */
  pingId: number;
  shownName: string;
  shownMetres: number;
  shownEdge: boolean | null;
  /** A plate marker's half width, CSS px, measured when its text changes (0 otherwise). */
  plateHalf: number;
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
  /** One solid plate: glyph, `who`, `name` and the distance in a row (#296 round 8). */
  plate?: boolean;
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
 * itself shows: full from 6 m, down to 30% at 2 m and closer. Placed pings keep full strength.
 */
export function nearFade(pingType: string, metres: number, plate = false): number {
  if (!pingType.startsWith('status.') || metres < 0) return 1;
  const fade = Math.min(1, Math.max(0.3, 0.3 + (0.7 * (metres - 2)) / 4));
  return plate ? Math.max(PLATE_MIN_OPACITY, fade) : fade;
}

/** A screen box, CSS px. */
export interface ClearBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Gap kept between a plate and what it keeps clear of (the player, a control), CSS px. */
const PLATE_CLEAR_GAP = 8;
/** The step of a plate's search across the screen for a clear spot, CSS px. */
const PLATE_X_STEP = 16;

/**
 * Where a plate centred at (`x`, `y`) goes so it covers none of `keepClear` (#296 round 8 review:
 * upright, with the downed teammate out of view below, the plate lay across the player's own
 * body). Unmoved when clear. Otherwise the nearest clear centre, lower first then higher, at its
 * own x, flush against either side or across the screen; always whole inside `bounds` (the
 * centre's limits). When nothing is clear of `soft` too (the player's body), clear of the rest
 * will do; when nothing is clear of the rest, it stays where it was.
 */
export function clearPlateSpot(
  x: number,
  y: number,
  halfW: number,
  halfH: number,
  bounds: ClearBox,
  keepClear: readonly ClearBox[],
  soft: readonly ClearBox[] = [],
): { x: number; y: number } {
  const g = PLATE_CLEAR_GAP;
  const clearOf = (boxes: readonly ClearBox[]) => (cx: number, cy: number) =>
    boxes.every(
      (b) =>
        cx + halfW + g <= b.left ||
        cx - halfW - g >= b.right ||
        cy + halfH + g <= b.top ||
        cy - halfH - g >= b.bottom,
    );
  const inX = (v: number) =>
    Math.min(Math.max(v, bounds.left), Math.max(bounds.left, bounds.right));
  const inY = (v: number) => Math.min(Math.max(v, bounds.top), Math.max(bounds.top, bounds.bottom));
  const x0 = inX(x);
  const y0 = inY(y);
  // Its own x, flush against either side, then across the screen in steps, nearest first
  // (round 9: sideways, with the player down too, those three columns had no room).
  const xs = [x0, inX(bounds.left), inX(bounds.right)];
  for (let d = PLATE_X_STEP; x0 - d >= bounds.left || x0 + d <= bounds.right; d += PLATE_X_STEP)
    xs.push(...[x0 - d, x0 + d].filter((v) => v >= bounds.left && v <= bounds.right));
  const span = bounds.bottom - bounds.top;
  const find = (clear: (cx: number, cy: number) => boolean) => {
    if (clear(x0, y0)) return { x: x0, y: y0 };
    for (let d = 4; d <= span; d += 4) {
      for (const cy of [y0 + d, y0 - d]) {
        if (cy < bounds.top || cy > bounds.bottom) continue;
        for (const cx of xs) if (clear(cx, cy)) return { x: cx, y: cy };
      }
    }
    for (const cx of xs) if (clear(cx, y0)) return { x: cx, y: y0 };
    return null;
  };
  // Clear of all; else of all but `soft` (the player's body gives way first: the controls, the
  // cards and the screen's insets never do); else where it was.
  return (
    find(clearOf([...keepClear, ...soft])) ??
    (soft.length > 0 ? find(clearOf(keepClear)) : null) ?? { x: x0, y: y0 }
  );
}

const ground = new Vector3();
const feet = new Vector3();
const head = new Vector3();
const top = new Vector3();

export class PingMarkerLayer {
  readonly root: HTMLDivElement;
  private readonly pool: Marker[] = [];
  private readonly active = new Map<number, Marker>();
  private readonly nameOf: (playerId: string) => string | undefined;
  private readonly doc: Document;
  private readonly source: (now: number) => readonly MarkerEntry[];
  /** The viewport width this frame, for a plate's edge inset. */
  private width = 0;
  /**
   * Screen boxes a plate keeps clear of besides the local player: the touch controls (#296
   * round 8 review). Set by the scene; none by default.
   */
  keepClear: () => readonly ClearBox[] = () => [];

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
  ): void {
    const pings = this.source(now);
    this.width = width;
    // Release markers whose ping went away.
    for (const [id, marker] of this.active) {
      if (!pings.some((p) => p.pingId === id)) this.release(id, marker);
    }
    for (const ping of pings) {
      const look = ping.look ?? typeLook(ping.pingType);
      if (!look) continue;
      let marker = this.active.get(ping.pingId);
      if (!marker) {
        marker = this.acquire(ping, look);
        this.active.set(ping.pingId, marker);
      } else if (marker.shownName !== look.name) {
        marker.shownName = look.name;
        marker.name.textContent = look.name;
        if (look.plate) this.measurePlate(marker);
      }
      this.place(marker, ping, camera, player, now, width, height, look.rise ?? BADGE_RISE);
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
  ): void {
    ground.set(ping.x, ping.y, ping.z).project(camera);
    top.set(ping.x, ping.y + rise, ping.z).project(camera);
    // Behind the camera, projection mirrors the point: flip it so the arrow points the right way.
    const behind = ground.z > 1;
    const gx = ((behind ? -ground.x : ground.x) + 1) * 0.5 * width;
    const gy = (1 - (behind ? -ground.y : ground.y)) * 0.5 * height;
    let bx = (top.x + 1) * 0.5 * width;
    let by = (1 - top.y) * 0.5 * height;
    // A plate keeps its whole width on screen; a badge its circle and arrow.
    const plate = m.plateHalf > 0;
    const edgeX = plate ? Math.min(width / 2, m.plateHalf + PLATE_EDGE_GAP + 14) : EDGE;
    const edgeY = plate ? PLATE_HALF_HEIGHT + PLATE_EDGE_GAP + 14 : EDGE;
    const onScreen =
      !behind && bx >= edgeX && bx <= width - edgeX && by >= edgeY && by <= height - edgeY;
    let angle = 0;
    if (!onScreen) {
      // Push the badge out from the centre along its direction until it meets the inset edge.
      const cx = width / 2;
      const cy = height / 2;
      const dx = gx - cx;
      let dy = gy - cy;
      if (behind) dy = Math.max(dy, Math.abs(dx) * 0.2 + 1); // behind reads as "below"
      const sx = (cx - edgeX) / Math.max(Math.abs(dx), 1e-6);
      const sy = (cy - edgeY) / Math.max(Math.abs(dy), 1e-6);
      const s = Math.min(sx, sy);
      bx = cx + dx * s;
      by = cy + dy * s;
      angle = Math.atan2(dy, dx);
    }
    if (onScreen && player) {
      by = this.clearOfPlayer(camera, player, bx, by, width, height, m.plateHalf);
    }
    let crossed: readonly ClearBox[] = [];
    if (plate) {
      // Whole, and off the player and the controls, on screen or on its edge.
      const body = player ? this.playerBox(camera, player, width, height) : null;
      crossed = this.keepClear();
      const spot = clearPlateSpot(
        bx,
        by,
        m.plateHalf,
        PLATE_HALF_HEIGHT,
        {
          left: m.plateHalf + PLATE_EDGE_GAP,
          right: width - m.plateHalf - PLATE_EDGE_GAP,
          top: PLATE_HALF_HEIGHT + PLATE_EDGE_GAP,
          bottom: height - PLATE_HALF_HEIGHT - PLATE_EDGE_GAP,
        },
        crossed,
        body ? [body] : [],
      );
      bx = spot.x;
      by = spot.y;
    }
    if (m.shownEdge !== !onScreen) {
      m.shownEdge = !onScreen;
      m.root.dataset.edge = onScreen ? 'false' : 'true';
    }
    const metres = player ? Math.round(groundDistance(player, ping)) : -1;
    if (metres !== m.shownMetres) {
      m.shownMetres = metres;
      m.distance.textContent = metres < 0 ? '' : `${metres} m`;
    }
    // Nearer markers a little larger, far ones never smaller than readable; a plate keeps its size.
    const scale = metres < 0 || plate ? 1 : Math.min(1.1, Math.max(0.82, 1.12 - metres / 180));
    const left = now - ping.expiresAt + FADE_MS;
    const fade = left > 0 ? Math.max(0, 1 - left / FADE_MS) : 1;
    m.root.style.opacity = (fade * nearFade(ping.pingType, metres, plate)).toFixed(3);
    m.root.style.transform = `translate3d(${bx.toFixed(1)}px, ${by.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
    if (onScreen) {
      // The stem joins the badge to the ground point below it, unless it would run across a
      // card or a control (round 9: a plate pushed above "You're down" drew it through the card).
      const across = crossed.some(
        (b) => bx >= b.left && bx <= b.right && b.bottom > by + PLATE_HALF_HEIGHT && b.top < gy,
      );
      const stem = Math.max(0, Math.min(STEM_MAX, gy - by) / scale);
      m.stem.style.height = `${stem.toFixed(1)}px`;
      m.stem.style.visibility = across ? 'hidden' : '';
    } else if (plate) {
      // The arrow sits just outside the plate, where the line toward the target leaves it.
      const ux = Math.cos(angle);
      const uy = Math.sin(angle);
      const reach =
        Math.min(
          m.plateHalf / Math.max(Math.abs(ux), 1e-6),
          PLATE_HALF_HEIGHT / Math.max(Math.abs(uy), 1e-6),
        ) + 9;
      m.arrow.style.transform = `translate(${(ux * reach).toFixed(1)}px, ${(uy * reach).toFixed(1)}px) rotate(${angle.toFixed(3)}rad)`;
    } else {
      m.arrow.style.transform = `rotate(${angle.toFixed(3)}rad)`;
    }
  }

  /** A plate's half width from its laid-out size (once per text change, not per frame). */
  private measurePlate(m: Marker): void {
    const w = m.label.getBoundingClientRect().width || m.label.offsetWidth;
    // Before layout (or in tests) a fair guess: about 8.5 px a character, the glyph and padding.
    const chars = (m.who.textContent ?? '').length + (m.name.textContent ?? '').length + 5;
    const wide = w > 0 ? w : 60 + 8.5 * chars;
    const most = this.width > 0 ? this.width - 2 * PLATE_EDGE_GAP : 400;
    m.plateHalf = Math.min(Math.max(wide, 80), most) / 2;
  }

  /** The local player's drawn body on screen (feet to head), or null when behind the camera. */
  private playerBox(camera: Camera, player: Vec3, width: number, height: number): ClearBox | null {
    feet.set(player.x, player.y, player.z).project(camera);
    head.set(player.x, player.y + PLAYER_HEIGHT, player.z).project(camera);
    if (feet.z > 1 || head.z > 1) return null;
    const px = (feet.x + 1) * 0.5 * width;
    const fy = (1 - feet.y) * 0.5 * height;
    const hy = (1 - head.y) * 0.5 * height;
    const halfBody = Math.max(18, (fy - hy) * 0.3);
    return { left: px - halfBody, right: px + halfBody, top: hy, bottom: fy };
  }

  /**
   * Where the badge goes so the marker stays off the local player (#42 review): a marker whose
   * badge and labels would cover them (a pack or teammate just behind them, as a low landscape
   * camera often has it) rises above their head, and its stem grows to keep joining the ground.
   */
  private clearOfPlayer(
    camera: Camera,
    player: Vec3,
    bx: number,
    by: number,
    width: number,
    height: number,
    plateHalf = 0,
  ): number {
    feet.set(player.x, player.y, player.z).project(camera);
    head.set(player.x, player.y + PLAYER_HEIGHT, player.z).project(camera);
    if (feet.z > 1 || head.z > 1) return by;
    const px = (feet.x + 1) * 0.5 * width;
    const fy = (1 - feet.y) * 0.5 * height;
    const hy = (1 - head.y) * 0.5 * height;
    const halfBody = Math.max(18, (fy - hy) * 0.3);
    const halfWidth = plateHalf > 0 ? plateHalf : MARK_HALF_WIDTH;
    const above = plateHalf > 0 ? PLATE_HALF_HEIGHT : MARK_ABOVE;
    const below = plateHalf > 0 ? PLATE_HALF_HEIGHT : 19;
    const overlapsX = Math.abs(bx - px) < halfBody + halfWidth;
    const overlapsY = by - above < fy && by + below > hy - HEAD_GAP;
    if (!overlapsX || !overlapsY) return by;
    return Math.max(EDGE, Math.min(by, hy - HEAD_GAP - below));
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
    badge.append(glyph);
    label.append(name, distance);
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
      pingId: -1,
      shownName: '',
      shownMetres: Number.NaN,
      shownEdge: null,
      plateHalf: 0,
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
    m.root.dataset.layout = look.plate ? 'plate' : 'badge';
    m.glyph.innerHTML = glyphSvg(icon, look.plate ? 20 : 22);
    m.name.textContent = name;
    m.shownName = name;
    // Plain text: names are sanitized by the authority and never parsed as markup.
    m.who.textContent = look.who ?? this.nameOf(ping.playerId) ?? '';
    // A plate holds the glyph and the name in its own row; a badge has them round it.
    if (look.plate) m.label.prepend(m.glyph, m.who);
    else {
      m.badge.append(m.glyph);
      m.root.append(m.who);
    }
    m.root.style.display = '';
    if (look.plate) this.measurePlate(m);
    else m.plateHalf = 0;
    // A short pop and a ring that pulses a few times draw the eye to a fresh ping.
    const pop: HTMLElement = look.plate ? m.label : m.badge;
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
