/**
 * The touch layout as data (#219, ADR 0050): which buttons exist, what each does, when each
 * shows, and where each sits in each orientation. The overlay only reads this, so tuning the
 * layout (or the owner's orientation decision) never touches the controller or the HUD code.
 *
 * Positions are in CSS px (points on an iPhone), measured inside the safe area. Buttons sit on
 * arcs around the attack button, so the right thumb pivots to reach them; the left-handed
 * setting mirrors everything left to right.
 */
import type { ButtonBehavior } from './touch-controller';

export type Orientation = 'PORTRAIT' | 'LANDSCAPE';

export type TouchButtonId =
  'attack' | 'interact' | 'jump' | 'dodge' | 'block' | 'crouch' | 'flashlight';

/**
 * When a button shows (art direction → HUD: quiet until it matters):
 * - ALWAYS;
 * - INTERACT: always, but quiet (dim, no verb) unless something is in reach to use or a channel
 *   is running (#296 round 3: an empty slot read as a gap);
 * - COMBAT: a weapon is in the main hand, or a hostile is near (so an unarmed player can
 *   still fight back);
 * - THREAT: a hostile is near.
 */
export type TouchVisibility = 'ALWAYS' | 'INTERACT' | 'COMBAT' | 'THREAT';

/** A button's glyph: its own, or what Use will do (`useIcon`). */
export type TouchIcon = TouchButtonId | 'gather' | 'search' | 'pickUp';

export interface TouchButtonDef {
  id: TouchButtonId;
  /** Accessible name, and the short caption under the icon. */
  label: string;
  icon: TouchIcon;
  behavior: ButtonBehavior;
  visibility: TouchVisibility;
  /** A finger that starts on it also turns the camera as it slides. */
  look?: boolean;
  /** Drawn larger and brighter: the button the thumb rests on. */
  primary?: boolean;
  /**
   * Its spot takes a press even while it is hidden, and it shows while pressed (block, #296: it
   * hid the woodpile upright, so it shows only near a foe, but muscle memory still works).
   */
  pressWhenHidden?: boolean;
}

/** Hold time that turns a tap into a heavy attack, or a tap on interact into hold-to-channel. */
export const HOLD_MS = 320;

export const TOUCH_BUTTONS: readonly TouchButtonDef[] = [
  {
    id: 'attack',
    label: 'Attack',
    icon: 'attack',
    behavior: { kind: 'TAP_HOLD', tap: 'attackLight', hold: 'attackHeavy', holdMs: HOLD_MS },
    visibility: 'COMBAT',
    look: true,
    primary: true,
  },
  {
    id: 'interact',
    label: 'Use',
    icon: 'interact',
    behavior: { kind: 'CHANNEL', action: 'interact', holdMs: HOLD_MS },
    visibility: 'INTERACT',
  },
  {
    id: 'jump',
    label: 'Jump',
    icon: 'jump',
    behavior: { kind: 'PRESS', action: 'jump' },
    visibility: 'ALWAYS',
  },
  {
    id: 'dodge',
    label: 'Dodge',
    icon: 'dodge',
    behavior: { kind: 'PRESS', action: 'dodge' },
    visibility: 'COMBAT',
  },
  {
    id: 'block',
    label: 'Block',
    icon: 'block',
    behavior: { kind: 'HOLD', action: 'block' },
    visibility: 'THREAT',
    pressWhenHidden: true,
  },
  {
    id: 'crouch',
    label: 'Crouch',
    icon: 'crouch',
    behavior: { kind: 'TOGGLE', action: 'crouch' },
    visibility: 'ALWAYS',
  },
  {
    id: 'flashlight',
    label: 'Light',
    icon: 'flashlight',
    behavior: { kind: 'PRESS', action: 'flashlight' },
    visibility: 'ALWAYS',
  },
];

/**
 * A button's place: the anchor's centre from the safe area's bottom-right corner, polar from it,
 * or beside the idle stick on the movement thumb's side.
 */
export type ButtonPlacement =
  | {
      id: TouchButtonId;
      anchor: true;
      stick?: false;
      right: number;
      bottom: number;
      size: number;
      secondary?: boolean;
    }
  | {
      id: TouchButtonId;
      anchor?: false;
      stick?: false;
      /** Degrees counter-clockwise from pointing right (90 = straight up, 180 = left). */
      angle: number;
      /** Distance from the anchor's centre, px. */
      radius: number;
      size: number;
      /** Drawn quieter: a thin rim and smaller glyph (#296 round 4); its touch area is `size`. */
      secondary?: boolean;
    }
  | {
      id: TouchButtonId;
      anchor?: false;
      /**
       * On the movement thumb's side (#296 round 3): just above the idle stick's ring towards the
       * screen's edge, `STICK_SIDE_GAP` off both the ring (at the player's stick scale) and the
       * safe edge. A drag that starts on it becomes movement (`STICK_DRAG_SLOP`).
       */
      stick: true;
      size: number;
      secondary?: boolean;
    };

/** Kept between a stick-side button and both the stick's ring and the safe edge, px. */
export const STICK_SIDE_GAP = 12;
/** A finger that starts on a stick-side button and moves this far becomes the stick, px. */
export const STICK_DRAG_SLOP = 10;
/** A still finger on a stick-side button commits its press after this long, ms. */
export const STICK_SIDE_COMMIT_MS = 150;
/**
 * Use and Attack share two slots (#296 round 3): unarmed, Use has the big corner slot; armed,
 * Attack has it. After they swap, presses on either are ignored this long, so a tap meant for
 * GATHER can't become a swing, ms.
 */
export const SLOT_SWAP_LOCKOUT_MS = 150;

export interface OrientationLayout {
  /** A free finger starts the stick when it lands left of this fraction of the width… */
  stickMaxX: number;
  /** …and below this fraction of the height. */
  stickMinY: number;
  /** Where the idle stick is drawn (its centre), from the safe area's bottom-left corner. */
  stickHome: { left: number; bottom: number };
  /** A new stick's centre stays this far inside the safe area (clear of the iOS edge swipe). */
  stickInset: number;
  /** Stick travel to full speed at stick scale 1, px. */
  stickRadius: number;
  buttons: readonly ButtonPlacement[];
  /**
   * With a weapon in hand, every button's place (#296 round 4), instead of `buttons` with Use and
   * Attack traded. Unarmed, `buttons` stands as approved (layout A).
   */
  armed?: readonly ButtonPlacement[];
  /**
   * Where the chat and ping dock (#87) moves to stay clear of the buttons: px added to its
   * bottom and right offsets (CSS custom properties `--touch-comms-bottom` and
   * `--touch-comms-right` on the HUD). Above the arc in portrait, left of it in landscape.
   */
  comms: { bottom: number; right: number };
}

/**
 * Agent's choice (#219), per orientation. Every target is at least 46 px (the 44 pt minimum
 * plus margin): 48 px in portrait, 46 px in landscape (#296). Landscape is primary.
 */
export const TOUCH_LAYOUTS: Readonly<Record<Orientation, OrientationLayout>> = {
  PORTRAIT: {
    // The stick zone stops at 42% of the width, and the buttons stack in two staggered columns
    // above Attack, so a stick started anywhere in its zone keeps clear of every button.
    // Owner feedback on #254 (the owner plays upright): the portrait camera centres the player
    // between three quarters and just over half the height, so the idle stick sits low (its
    // ring clear of the feet even in Safari's shorter view with its toolbars) and both columns
    // keep to the outer 40% of the width, clear of the body with or without the left-handed
    // mirror. Pinned by tests/portrait-framing.test.ts. #296: the two columns stack evenly, 33 pt
    // a step, so every button is 8 pt or more from its neighbours (touch-safe-area.test.ts),
    // with the stack no taller and no further from the corner than before.
    stickMaxX: 0.42,
    stickMinY: 0.4,
    stickHome: { left: 84, bottom: 80 },
    stickInset: 64,
    stickRadius: 56,
    buttons: [
      { id: 'attack', anchor: true, right: 62, bottom: 84, size: 84 },
      { id: 'dodge', angle: 134.5, radius: 78, size: 52 },
      { id: 'jump', angle: 87.4, radius: 89, size: 52 },
      { id: 'interact', angle: 114.3, radius: 134, size: 60 },
      // By the stick, armed or not (#296 round 5 review: Crouch keeps one place).
      { id: 'crouch', stick: true, size: 52 },
      { id: 'block', angle: 106.3, radius: 196, size: 52 },
      { id: 'flashlight', angle: 89, radius: 221, size: 52 },
    ],
    // #296 round 5 review, armed: the fight cluster is Attack with Dodge and Block on one tight
    // arc round the thumb (Dodge up-left, as near the stick's zone as a stick started anywhere in
    // it allows; Block above Attack: an attacker at contact distance with the closer combat
    // camera (#310) stands just right of the middle, half to two thirds of the way down, where
    // the old outer Block sat). Jump, Use and the light stand in one column
    // up the screen's edge, clear of the ring on a target in front of the player (up-left, Use
    // sat on it): Jump, then Use (only with something to use), the light smaller and highest. Crouch keeps its place by the stick, armed or not. Every gap 8 pt or more.
    armed: [
      { id: 'attack', anchor: true, right: 62, bottom: 84, size: 84 },
      { id: 'dodge', angle: 152, radius: 80, size: 56 },
      { id: 'block', angle: 104, radius: 80, size: 54 },
      { id: 'jump', angle: 90, radius: 150, size: 50 },
      { id: 'interact', angle: 93, radius: 212, size: 50, secondary: true },
      { id: 'flashlight', angle: 90, radius: 272, size: 48, secondary: true },
      { id: 'crouch', stick: true, size: 52, secondary: true },
    ],
    comms: { bottom: 356, right: 0 },
  },
  // The primary layout (owner decision on #219: landscape-first).
  LANDSCAPE: {
    stickMaxX: 0.45,
    stickMinY: 0.25,
    stickHome: { left: 110, bottom: 104 },
    stickInset: 64,
    stickRadius: 60,
    // The right thumb pivots from the bottom-right corner, so the big corner slot sits there:
    // Attack when a weapon is in hand, Use when not (`SlotSwap`). #296 round 3 (thumb arc):
    // its centre is 93 pt from the safe area's bottom outer corner (main had 96, upright 104), and
    // every ring button is nearer that corner than on main. On a 110 pt ring with 8 pt gaps, only
    // five buttons fit between the HUD's top row and the bottom edge (solver in the PR), so
    // CROUCH moved to the movement thumb's side, where it is wanted as something comes round a
    // tree. Going round from the top: the other shared slot (Use, or Attack when unarmed), dodge,
    // jump at the thumb's easiest reach, block (shown near a foe) and the light, low on the
    // left, reachable in a hurry in the dark.
    buttons: [
      { id: 'attack', anchor: true, right: 66, bottom: 66, size: 84 },
      { id: 'interact', angle: 78, radius: 110, size: 50 },
      { id: 'dodge', angle: 107.6, radius: 110, size: 46 },
      { id: 'jump', angle: 136.1, radius: 110, size: 46 },
      { id: 'block', angle: 164.7, radius: 110, size: 46 },
      { id: 'flashlight', angle: 193.2, radius: 110, size: 46 },
      { id: 'crouch', stick: true, size: 52 },
    ],
    // #296 round 4, armed: the same arc as upright (DODGE, GATHER, JUMP round ATTACK), block and
    // the light quieter outside it, CROUCH still by the stick.
    armed: [
      { id: 'attack', anchor: true, right: 66, bottom: 66, size: 84 },
      { id: 'dodge', angle: 180, radius: 80, size: 58 },
      { id: 'interact', angle: 112, radius: 90, size: 50 },
      { id: 'jump', angle: 72, radius: 84, size: 52 },
      { id: 'block', angle: 172.5, radius: 145.2, size: 52, secondary: true },
      { id: 'flashlight', angle: 143.2, radius: 123.6, size: 52, secondary: true },
      { id: 'crouch', stick: true, size: 52, secondary: true },
    ],
    comms: { bottom: 0, right: 208 },
  },
};

export interface SafeArea {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Viewport {
  width: number;
  height: number;
  safe: SafeArea;
}

/** A button's resolved centre and size, in viewport px. */
export interface PlacedButton {
  def: TouchButtonDef;
  x: number;
  y: number;
  size: number;
  /** In the big corner slot (drawn as the primary button: Attack armed, Use unarmed). */
  corner: boolean;
  /** Beside the stick: a drag that starts on it becomes movement. */
  stickSide: boolean;
  /** Drawn quieter (`ButtonPlacement.secondary`). */
  secondary: boolean;
}

export function orientationOf(width: number, height: number): Orientation {
  return width > height ? 'LANDSCAPE' : 'PORTRAIT';
}

export interface PlaceOptions {
  /** Use has the corner slot and Attack Use's slot (unarmed, `SlotSwap`). */
  swapped?: boolean;
  /** The player's stick scale (stick-side buttons keep clear of its ring). Default 1. */
  stickScale?: number;
}

/** The slot a button takes: Use and Attack trade places when `swapped`. */
function slotOf(id: TouchButtonId, swapped: boolean): TouchButtonId {
  if (!swapped) return id;
  if (id === 'attack') return 'interact';
  if (id === 'interact') return 'attack';
  return id;
}

/**
 * Where a stick-side button's centre sits, from the safe area's bottom corner on the stick's
 * side: in from the edge by `STICK_SIDE_GAP`, and just high enough to keep that gap off the idle
 * stick's ring.
 */
export function stickSideSpot(
  layout: OrientationLayout,
  size: number,
  stickScale: number,
): { fromSide: number; fromBottom: number } {
  const fromSide = STICK_SIDE_GAP + size / 2;
  const clear = layout.stickRadius * stickScale + STICK_SIDE_GAP + size / 2;
  const dx = layout.stickHome.left - fromSide;
  const dy = Math.sqrt(Math.max(0, clear * clear - dx * dx));
  return { fromSide, fromBottom: layout.stickHome.bottom + dy };
}

/** Resolve every button's centre for this viewport. `mirror` puts the arc on the left. */
/** Buttons whose centre or size differs between the armed and unarmed places (they lock on a swap). */
export function movedOnSwap(layout: OrientationLayout, vp: Viewport, mirror: boolean): string[] {
  const a = placeButtons(layout, vp, mirror, { swapped: false });
  const u = placeButtons(layout, vp, mirror, { swapped: true });
  return a
    .filter((b) => {
      const o = u.find((x) => x.def.id === b.def.id);
      return !o || Math.hypot(o.x - b.x, o.y - b.y) > 0.5 || o.size !== b.size;
    })
    .map((b) => b.def.id);
}

export function placeButtons(
  layout: OrientationLayout,
  vp: Viewport,
  mirror: boolean,
  opts: PlaceOptions = {},
): PlacedButton[] {
  const swapped = opts.swapped ?? false;
  // Armed with its own places: those, as they are. Otherwise layout A, Use and Attack traded.
  const own = !swapped && layout.armed ? layout.armed : null;
  const places = own ?? layout.buttons;
  const anchor = places.find((b) => b.anchor);
  if (!anchor || !anchor.anchor) return [];
  // In "right-handed" coordinates: x measured leftward from the safe area's right edge.
  const ax = anchor.right;
  const ay = anchor.bottom;
  const out: PlacedButton[] = [];
  for (const def of TOUCH_BUTTONS) {
    const slot = own ? def.id : slotOf(def.id, swapped);
    const p = places.find((b) => b.id === slot);
    if (!p) continue;
    if (p.stick) {
      // Beside the stick: the left side, or the right when mirrored.
      const spot = stickSideSpot(layout, p.size, opts.stickScale ?? 1);
      const x = mirror ? vp.width - vp.safe.right - spot.fromSide : vp.safe.left + spot.fromSide;
      const y = vp.height - vp.safe.bottom - spot.fromBottom;
      out.push({
        def,
        x,
        y,
        size: p.size,
        corner: false,
        stickSide: true,
        secondary: !!p.secondary,
      });
      continue;
    }
    let fromRight: number;
    let fromBottom: number;
    if (p.anchor) {
      fromRight = ax;
      fromBottom = ay;
    } else {
      // A ring button (the stick-side ones were placed above).
      const ring = p as Extract<ButtonPlacement, { angle: number }>;
      const a = (ring.angle * Math.PI) / 180;
      fromRight = ax - Math.cos(a) * ring.radius;
      fromBottom = ay + Math.sin(a) * ring.radius;
    }
    const x = mirror ? vp.safe.left + fromRight : vp.width - vp.safe.right - fromRight;
    const y = vp.height - vp.safe.bottom - fromBottom;
    out.push({
      def,
      x,
      y,
      size: p.size,
      corner: p.anchor === true,
      stickSide: false,
      secondary: !!p.secondary,
    });
  }
  return out;
}

/**
 * Which of Use and Attack has the corner slot (#296 round 3). It follows whether a weapon is in
 * hand, but never moves a slot under a finger that is down, and for `SLOT_SWAP_LOCKOUT_MS` after
 * a swap it ignores presses on either, so a tap meant for one can't land on the other.
 */
export class SlotSwap {
  /** Use is in the corner. */
  swapped: boolean;
  private lockedUntil = -Infinity;

  constructor(armed: boolean) {
    this.swapped = !armed;
  }

  /**
   * Follow `armed`, unless a finger is down on either shared slot (`held`). Returns whether the
   * slots swapped now.
   */
  update(armed: boolean, held: boolean, now: number): boolean {
    if (this.swapped === !armed || held) return false;
    this.swapped = !armed;
    this.lockedUntil = now + SLOT_SWAP_LOCKOUT_MS;
    return true;
  }

  /**
   * Whether a press on button `id` counts now. `moved` lists the buttons a swap moves: Use and
   * Attack, and with an armed layout of its own (#296 round 4) every button that changes place.
   */
  accepts(id: string, now: number, moved: readonly string[] = ['attack', 'interact']): boolean {
    return !(moved.includes(id) && now < this.lockedUntil);
  }
}

/** The idle stick's centre for this viewport. */
export function stickHome(layout: OrientationLayout, vp: Viewport, mirror: boolean) {
  const { left, bottom } = layout.stickHome;
  return {
    x: mirror ? vp.width - vp.safe.right - left : vp.safe.left + left,
    y: vp.height - vp.safe.bottom - bottom,
  };
}

/** Whether a free finger at (x, y) starts the stick. */
export function inStickZone(
  layout: OrientationLayout,
  vp: Viewport,
  mirror: boolean,
  x: number,
  y: number,
): boolean {
  const split = vp.width * layout.stickMaxX;
  const sideOk = mirror ? x >= vp.width - split : x <= split;
  return sideOk && y >= vp.height * layout.stickMinY;
}

/** Keep a new stick's centre `stickInset` inside the safe area. */
export function clampStick(
  layout: OrientationLayout,
  vp: Viewport,
  x: number,
  y: number,
  out: { x: number; y: number },
): void {
  const i = layout.stickInset;
  out.x = Math.min(vp.width - vp.safe.right - i, Math.max(vp.safe.left + i, x));
  out.y = Math.min(vp.height - vp.safe.bottom - i, Math.max(vp.safe.top + i, y));
}

export interface TouchContext {
  /** Something to use is in reach, or a channel is running. */
  interact: boolean;
  /** A weapon is in the main hand. */
  armed: boolean;
  /** A hostile is near, or one is coming for the player (`threat` in `useTouchContext`). */
  threat: boolean;
}

/** The glyph Use shows for what it will do (by target kind, never by content id). */
export function useIcon(kind: string | null): TouchIcon {
  switch (kind) {
    case 'RESOURCE_NODE':
      return 'gather';
    case 'CONTAINER':
      return 'search';
    case 'WORLD_ITEM':
      return 'pickUp';
    default:
      return 'interact';
  }
}

/** Use shows its quiet state: nothing is in reach and no channel runs. */
export function interactQuiet(ctx: TouchContext): boolean {
  return !ctx.interact;
}

export function buttonVisible(def: TouchButtonDef, ctx: TouchContext): boolean {
  switch (def.visibility) {
    case 'ALWAYS':
      return true;
    case 'INTERACT':
      // Unarmed it is always there (its quiet state when nothing is in reach: `interactQuiet`).
      // Armed (#296 round 5 review), it shows only when there is something to use, so the fight
      // cluster is Attack, Dodge, Jump and Block alone.
      return !ctx.armed || ctx.interact;
    case 'COMBAT':
      return ctx.armed || ctx.threat;
    case 'THREAT':
      return ctx.threat;
  }
}
