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

export type Sector = 'AHEAD' | 'RIGHT' | 'BEHIND' | 'LEFT';

/** How long the sign shows after a growl, seconds (a member growls at most every 3 s). */
export const SIGN_SECONDS = 2.5;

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
}

/** The arrow's drawn size, px (a square it fits in). */
export const ARROW_SIZE = 26;
/** The gap between the figure and the ring the arrow sits on, px. */
const RING_GAP = 20;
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
 */
export function placeSign(
  figure: Figure,
  angle: number | null,
  words: { width: number; height: number },
  avoid: readonly Box[],
  safe: Box,
): SignLayout {
  const half = ARROW_SIZE / 2;
  const mid = (figure.top + figure.bottom) / 2;
  const tall = Math.max(24, figure.bottom - figure.top);
  let arrow: SignLayout['arrow'] = null;
  if (angle !== null) {
    const sx = Math.sin(angle);
    const sy = -Math.cos(angle);
    // The ring: round the figure's middle, just clear of it (an upright figure is taller than wide).
    const ring = Math.max(tall / 2 + RING_GAP, 44);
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
  return { arrow, words: candidates.map(clamp).find(fits) ?? clamp(candidates[0]!) };
}

/** An angle in (-PI, PI]. */
export function wrap(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
