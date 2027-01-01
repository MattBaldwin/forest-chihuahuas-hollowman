/*
 * A crew member's growl, as the owner sees it (#465, the supervisor's review of the rough cut):
 *
 * - **Words**, near the player's figure, two lines at most: "Spike growls:" / "behind you". Four
 *   sectors of the player's view (ahead, right, behind, left). The sector is fixed when the growl
 *   starts and changes only once the player has turned by more than a sector (90 degrees) since.
 * - **An arrow** on a ring round the player's figure, pointing out at the threat's true direction in
 *   their view (straight up is straight ahead), every picture while the sign shows. In the enemy
 *   marker's colour. Kept off the HUD's cards and controls by sliding it in or out along its own
 *   ray, so its direction never changes. Gone once the threat is on the screen: the enemy and its
 *   own marker take over, never both.
 *
 * Pure: the game scene measures, this decides, `CrewGrowlSign` draws.
 */

import { ARROW_LEN } from '../../../comms/marker-form';

export type Sector = 'AHEAD' | 'RIGHT' | 'BEHIND' | 'LEFT';

/** How long the sign shows after a growl, seconds (a member growls at most every 3 s; #482: 2 s at most). */
export const SIGN_SECONDS = 2;

/** Its words come again for the same threat, from the same side, no sooner than this, seconds (#482). */
export const SAY_AGAIN = 12;
/** A new side is said once the threat has held it this long, seconds (#482). */
export const SIDE_HOLDS = 1;

/**
 * Whether a growl's words show (#482, the supervisor: "Pip's growl nags"). The dog growls every few
 * seconds as a sound; its words say each threat once, and again only when the threat's side has
 * changed (held `SIDE_HOLDS`), when a rush at the player has begun since, or after `SAY_AGAIN`.
 * Decided once per growl, on its first picture. Pure: times in seconds, any clock.
 */
export class GrowlSay {
  private readonly said = new Map<number, { sector: Sector; at: number }>();
  private seen: { threat: number; sector: Sector; since: number } | null = null;
  private decided: { id: number; say: boolean } | null = null;

  /** This picture: growl `id` at `threat`, which lies in `sector` of the view; `rushAt`: when a rush at the player last began. */
  say(id: number, threat: number, sector: Sector, now: number, rushAt = -Infinity): boolean {
    if (!this.seen || this.seen.threat !== threat || this.seen.sector !== sector)
      this.seen = { threat, sector, since: now };
    if (this.decided?.id === id) return this.decided.say;
    const before = this.said.get(threat);
    const say =
      !before ||
      now - before.at >= SAY_AGAIN ||
      rushAt > before.at ||
      (sector !== before.sector && now - this.seen.since >= SIDE_HOLDS);
    if (say) this.said.set(threat, { sector, at: now });
    this.decided = { id, say };
    return say;
  }

  /** Between growls: where the threat lies now (for how long a new side has held). */
  watch(threat: number, sector: Sector, now: number): void {
    if (!this.seen || this.seen.threat !== threat || this.seen.sector !== sector)
      this.seen = { threat, sector, since: now };
  }
}

/**
 * Whether an edge arrow already points at `threat` this picture (#482, the supervisor: one arrow
 * per enemy): the target's own mark at the edge, or one of the others' arrows. Then the growl says
 * its words only, with no arrow of its own.
 */
export function edgeArrowFor(
  threat: number,
  markedAtEdge: number | null,
  markShown: boolean,
  told: readonly (number | null | undefined)[],
  arrowShown: (place: number) => boolean,
): boolean {
  if (markShown && markedAtEdge === threat) return true;
  return told.some((id, place) => id === threat && arrowShown(place));
}

const WORDS: Readonly<Record<Sector, string>> = {
  AHEAD: 'ahead of you',
  RIGHT: 'on your right',
  BEHIND: 'behind you',
  LEFT: 'on your left',
};

/** The two lines: who, and where. */
export function growlWords(name: string, sector: Sector): readonly [string, string] {
  return [`${name} growls:`, WORDS[sector]];
}

/**
 * Which way `to` lies from `from` for a view looking along `forward` on the ground (the camera's
 * facing, any length), radians clockwise from straight ahead, in (-PI, PI]. Straight up the
 * screen is straight ahead, as on a compass that turns with the view.
 */
export function viewAngle(
  forward: { x: number; z: number },
  from: { x: number; z: number },
  to: { x: number; z: number },
): number {
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  // Y is up: the view's right on the ground is (-forward.z, forward.x).
  const ahead = dx * forward.x + dz * forward.z;
  const right = -dx * forward.z + dz * forward.x;
  return Math.atan2(right, ahead);
}

/** The view's heading on the ground, radians (for how far the player has turned). */
export const headingOf = (forward: { x: number; z: number }): number =>
  Math.atan2(forward.x, -forward.z);

/** The sector an angle from `viewAngle` falls in: each is 90 degrees wide. */
export function sectorOf(angle: number): Sector {
  const a = wrap(angle);
  if (Math.abs(a) <= Math.PI / 4) return 'AHEAD';
  if (Math.abs(a) >= (3 * Math.PI) / 4) return 'BEHIND';
  return a > 0 ? 'RIGHT' : 'LEFT';
}

/** The sector the words say: fixed at the growl, again only after a turn of more than 90 degrees. */
export class SectorHold {
  private sector: Sector | null = null;
  private yaw = 0;
  private growl: number | null = null;

  /** The sector to say for growl `id` now, the threat at `angle` in a view facing `viewYaw`. */
  say(id: number, angle: number, viewYaw: number): Sector {
    if (
      this.sector === null ||
      this.growl !== id ||
      Math.abs(wrap(viewYaw - this.yaw)) > Math.PI / 2
    ) {
      this.sector = sectorOf(angle);
      this.yaw = viewYaw;
      this.growl = id;
    }
    return this.sector;
  }
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The player's figure on the screen, CSS px: across its middle, and its head and feet. */
export interface Figure {
  x: number;
  top: number;
  bottom: number;
}

export interface SignLayout {
  /** The arrow's centre, and the angle it points (radians clockwise from up). */
  arrow: { x: number; y: number; angle: number } | null;
  /** Where the words' box goes (its size is the one given). */
  words: { left: number; top: number };
  /** Which of the words' places it is: pass it back as `keep` while the sign shows. */
  spot: number;
  /** The kept place is taken: the words stay there, and the sign should fade out at once. */
  blocked: boolean;
}

/** The arrow's drawn size, px (a square it fits in): 1.4 times the first cut's 26, for a phone. */
export const ARROW_SIZE = 36;
/** The first cut's arrow: the ring keeps the same gap between the figure and the arrow's edge. */
const FIRST_ARROW = 26;
/** The gap between the figure and the ring the arrow sits on, px. */
const RING_GAP = 20 + (ARROW_SIZE - FIRST_ARROW) / 2;
const GAP = 8;

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const inside = (a: Box, safe: Box) =>
  a.left >= safe.left && a.right <= safe.right && a.top >= safe.top && a.bottom <= safe.bottom;
const around = (x: number, y: number, half: number): Box => ({
  left: x - half,
  top: y - half,
  right: x + half,
  bottom: y + half,
});

/**
 * Where the arrow and the words go. The arrow sits on a ring round the figure at `angle` (null:
 * not drawn); where a card or control is there, it slides further out along the same ray, then in,
 * so it still points the same way. The words go above the figure's head, else below its feet, else
 * beside it, wherever they are clear of `avoid`, the arrow and the screen's `safe` edge.
 *
 * `keep`: the place the words took when the sign appeared. A sign keeps it until it is gone (the
 * supervisor's review of the films: words that jump from above the head to below the feet while
 * fading read as a new sign). Where something now covers it, the words still stay and `blocked`
 * says so; the sign fades out quickly rather than move.
 */
export function placeSign(
  figure: Figure,
  angle: number | null,
  words: { width: number; height: number },
  avoid: readonly Box[],
  safe: Box,
  keep?: number,
): SignLayout {
  const half = ARROW_SIZE / 2;
  const mid = (figure.top + figure.bottom) / 2;
  const tall = Math.max(24, figure.bottom - figure.top);
  let arrow: SignLayout['arrow'] = null;
  if (angle !== null) {
    const sx = Math.sin(angle);
    const sy = -Math.cos(angle);
    // The ring: round the figure's middle, just clear of it (an upright figure is taller than wide).
    const ring = Math.max(tall / 2 + RING_GAP, 44 + (ARROW_SIZE - FIRST_ARROW) / 2);
    const at = (r: number) => ({ x: figure.x + sx * r, y: mid + sy * r });
    const clear = (r: number) => {
      const p = at(r);
      const box = around(p.x, p.y, half);
      return inside(box, safe) && !avoid.some((b) => overlaps(box, b));
    };
    let r = ring;
    if (!clear(r)) {
      const tries = [];
      for (let d = 12; d <= 240; d += 12) tries.push(ring + d, ring - d);
      r = tries.find((t) => t >= half + 4 && clear(t)) ?? ring;
    }
    // Nowhere clear: on the ring, kept on the screen.
    const p = at(r);
    arrow = {
      x: Math.min(safe.right - half, Math.max(safe.left + half, p.x)),
      y: Math.min(safe.bottom - half, Math.max(safe.top + half, p.y)),
      angle,
    };
  }
  const arrowBox = arrow ? around(arrow.x, arrow.y, half) : null;
  const { width: w, height: h } = words;
  // Above the head, below the feet, then beside; each centred first, then slid aside, then (above
  // or below) moved one arrow further out. The first clear of everything, nearest the figure first.
  const above = figure.top - GAP - h;
  const below = figure.bottom + GAP;
  const centre = figure.x - w / 2;
  const candidates: { left: number; top: number }[] = [];
  for (const top of [above, below, above - ARROW_SIZE - GAP, below + ARROW_SIZE + GAP]) {
    for (const slide of [0, 0.35, -0.35, 0.7, -0.7])
      candidates.push({ left: centre + slide * w, top });
  }
  candidates.push(
    { left: figure.x + tall / 3 + GAP, top: mid - h / 2 },
    { left: figure.x - tall / 3 - GAP - w, top: mid - h / 2 },
  );
  const clamp = (c: { left: number; top: number }) => ({
    left: Math.min(safe.right - w, Math.max(safe.left, c.left)),
    top: Math.min(safe.bottom - h, Math.max(safe.top, c.top)),
  });
  const fits = (c: { left: number; top: number }) => {
    const box = { left: c.left, top: c.top, right: c.left + w, bottom: c.top + h };
    return (
      inside(box, safe) &&
      !avoid.some((b) => overlaps(box, b)) &&
      !(arrowBox && overlaps(box, arrowBox))
    );
  };
  if (keep !== undefined && candidates[keep]) {
    const at = clamp(candidates[keep]);
    return { arrow, words: at, spot: keep, blocked: !fits(at) };
  }
  const placed = candidates.map(clamp);
  const spot = Math.max(0, placed.findIndex(fits));
  return { arrow, words: placed[spot]!, spot, blocked: false };
}

/** An edge marker's disc at full size, CSS px: its arrow's length scales with it (`marker-form`). */
const EDGE_DISC = 38;

/**
 * An edge marker's disc and the arrow it points out of its rim (playable 13, #397: one arrow for
 * every edge marker, its point `ARROW_LEN` past the rim at the disc's scale, any way round): what
 * the sign keeps clear of, as one box.
 */
export function edgeMarkerBox(disc: Box): Box {
  const reach = (ARROW_LEN * (disc.right - disc.left)) / EDGE_DISC;
  return {
    left: disc.left - reach,
    top: disc.top - reach,
    right: disc.right + reach,
    bottom: disc.bottom + reach,
  };
}

/** Where the words' kept place is taken, the sign fades out over this many seconds instead. */
export const GIVE_WAY = 0.2;

/**
 * The words' place while a sign shows: the one they took when it appeared, until it is gone. Where
 * that place is taken, the words stay and the sign fades out over `GIVE_WAY` s (`left`, 1 to 0).
 * A new growl while the sign shows keeps the place if it fits there, else it is placed afresh.
 */
export class WordsHold {
  private spot: { id: number; index: number } | null = null;
  private gaveWay: { id: number; age: number } | null = null;

  /** The sign is gone. */
  clear(): void {
    this.spot = null;
    this.gaveWay = null;
  }

  /** This picture's layout for growl `id`, `age` s old; `place(keep)` is `placeSign` with `keep`. */
  place(
    id: number,
    age: number,
    place: (keep?: number) => SignLayout,
  ): { layout: SignLayout; left: number } {
    if (this.gaveWay && this.gaveWay.id !== id) this.gaveWay = null;
    let layout = place(this.spot?.index);
    if (layout.blocked && this.spot && this.spot.id !== id) layout = place();
    if (layout.blocked && !this.gaveWay) this.gaveWay = { id, age };
    this.spot = { id, index: layout.spot };
    const left = this.gaveWay ? Math.max(0, 1 - (age - this.gaveWay.age) / GIVE_WAY) : 1;
    return { layout, left };
  }
}

/** An angle in (-PI, PI]. */
export function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
