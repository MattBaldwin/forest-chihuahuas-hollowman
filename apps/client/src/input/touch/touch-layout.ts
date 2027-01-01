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
export type TouchVisibility =
  'ALWAYS' | 'INTERACT' | 'COMBAT' | 'THREAT' | 'ON_FEET' | 'UNLESS_DOWN_ALONE';

/** A button's glyph: its own, or what Use will do (`useIcon`). */
export type TouchIcon = TouchButtonId | 'gather' | 'search' | 'pickUp' | 'fist' | 'feed' | 'strip';

/**
 * A button's glyph by what the main hand holds (#397, the supervisor): with nothing in it the
 * attack glyph (a club) is a fist; with a weapon, the glyph as before. From the slot, never from
 * what the item is.
 */
export function handIcon(icon: TouchIcon, holding: boolean): TouchIcon {
  return icon === 'attack' && !holding ? 'fist' : icon;
}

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

/** Hold time that turns a tap into a heavy attack (interact no longer uses it: no hold-to-channel). */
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
    visibility: 'ON_FEET',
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
    visibility: 'ON_FEET',
  },
  {
    id: 'flashlight',
    label: 'Light',
    icon: 'flashlight',
    behavior: { kind: 'PRESS', action: 'flashlight' },
    // Down alone there is nobody to find you (#397 rule 4); with a teammate up it stays.
    visibility: 'UNLESS_DOWN_ALONE',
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
    // #296 round 6 review: one list, armed or not. Jump and the light have one place each in
    // every state (a trained thumb never finds Block where Jump was); unarmed, Use takes the
    // corner and Attack (shown only near a threat) its slot, and nothing else moves.
    // Round 5's fight cluster: Attack with Dodge and Block on one tight arc round the thumb
    // (Dodge up-left, as near the stick's zone as a stick started anywhere in it allows; Block
    // above Attack, where an attacker at contact distance with the closer combat camera (#310)
    // does not stand). Jump, the Use/Attack slot and the light stand in one column up the
    // screen's edge, clear of the ring on a target in front of the player. Crouch by the stick.
    // Every gap 8 pt or more.
    buttons: [
      { id: 'attack', anchor: true, right: 62, bottom: 84, size: 84 },
      { id: 'dodge', angle: 152, radius: 80, size: 56 },
      // #296 round 7: Block (or Gather, armed with no threat), Jump, Use and the light on one
      // straight column above Attack.
      { id: 'block', angle: 90, radius: 80, size: 54 },
      { id: 'jump', angle: 90, radius: 150, size: 50 },
      { id: 'interact', angle: 90, radius: 212, size: 52, secondary: true },
      { id: 'flashlight', angle: 90, radius: 272, size: 48, secondary: true },
      { id: 'crouch', stick: true, size: 54, secondary: true },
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
    // #296 round 6 review: one list, armed or not, so Jump and the light keep one place each in
    // every state. Round 4's arc round the corner slot (Attack armed, Use unarmed: `SlotSwap`):
    // Dodge to its left, the other shared slot above-left, Jump above, at the thumb's easiest
    // reach; Block and the light quieter outside the arc; Crouch by the stick.
    buttons: [
      { id: 'attack', anchor: true, right: 66, bottom: 66, size: 84 },
      { id: 'dodge', angle: 180, radius: 80, size: 58 },
      { id: 'interact', angle: 114, radius: 90, size: 52 },
      { id: 'jump', angle: 72, radius: 84, size: 52 },
      { id: 'block', angle: 172.5, radius: 145.2, size: 52, secondary: true },
      { id: 'flashlight', angle: 143.2, radius: 123.6, size: 52, secondary: true },
      { id: 'crouch', stick: true, size: 54, secondary: true },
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
  /**
   * Armed with no threat near (#296 round 7): Use stands next to Attack, in the slot Block takes
   * in a fight, at least `GATHER_BESIDE_MIN`; Block, hidden then, takes Use's place. Only while
   * Attack has the corner (`swapped` false).
   */
  gatherBeside?: boolean;
}

/** The least size of Use next to Attack (`PlaceOptions.gatherBeside`), px. */
export const GATHER_BESIDE_MIN = 56;
/** The buttons that move when Use goes next to Attack or back. */
export const MOVED_ON_GATHER_BESIDE = ['interact', 'block'] as const;

/** The slot Use's move trades: Use into Block's, Block into Use's. */
function besideSlotOf(id: TouchButtonId): TouchButtonId {
  if (id === 'interact') return 'block';
  if (id === 'block') return 'interact';
  return id;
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
  const beside = !swapped && (opts.gatherBeside ?? false);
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
    const base = own ? def.id : slotOf(def.id, swapped);
    const slot = beside ? besideSlotOf(base) : base;
    const found = places.find((b) => b.id === slot);
    if (!found) continue;
    // Use next to Attack is a main choice: full strength, at least its least size.
    const p =
      beside && def.id === 'interact'
        ? { ...found, size: Math.max(GATHER_BESIDE_MIN, found.size), secondary: false }
        : found;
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
 * Whether Attack has the corner slot (#296 round 10, #393): always with a weapon in hand, and
 * unarmed whenever Attack is shown (a threat near), unless reviving with no foe within reach. A dead Use never takes
 * the main spot and pushes Attack aside; Use takes it over only with something in reach (a
 * prompt, or a channel running). This reverses round 9. Calm and unarmed with nothing to use,
 * Attack is not shown at all, so the dim Use keeps the spot rather than leave it empty.
 */
export function attackHasCorner(state: {
  armed: boolean;
  interact: boolean;
  threat: boolean;
  reviveCalm?: boolean;
}): boolean {
  // #393 (the supervisor): in a fight the corner is Attack, whatever is in reach; Use moves to the
  // small slot and still works. Only reviving a teammate with no foe within reach keeps it.
  return state.armed || (state.threat && !(state.interact && state.reviveCalm === true));
}

/**
 * Which of Use and Attack has the corner slot (#296 round 3; what decides it: `attackHasCorner`). It follows whether a weapon is in
 * hand, but never moves a slot under a finger that is down, and for `SLOT_SWAP_LOCKOUT_MS` after
 * a swap it ignores presses on either, so a tap meant for one can't land on the other.
 */
export class SlotSwap {
  /** Use is in the corner. */
  swapped: boolean;
  private lockedUntil = -Infinity;

  /** `armed`: Attack has the corner (`attackHasCorner`). */
  constructor(armed: boolean) {
    this.swapped = !armed;
  }

  /**
   * Follow `armed` (Attack has the corner: `attackHasCorner`), unless a finger is down on either
   * shared slot (`held`). Returns whether the slots swapped now.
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

/**
 * Whether Use stands next to Attack (`PlaceOptions.gatherBeside`), held like `SlotSwap`: it
 * follows "armed with no threat near", but never moves under a finger that is down, and for
 * `SLOT_SWAP_LOCKOUT_MS` after a move it ignores presses on Use and Block.
 */
export class GatherBeside {
  on: boolean;
  private lockedUntil = -Infinity;

  constructor(want: boolean) {
    this.on = want;
  }

  /** Follow `want` unless `held`. Returns whether Use moved now. */
  update(want: boolean, held: boolean, now: number): boolean {
    if (this.on === want || held) return false;
    this.on = want;
    this.lockedUntil = now + SLOT_SWAP_LOCKOUT_MS;
    return true;
  }

  accepts(id: string, now: number): boolean {
    return !((MOVED_ON_GATHER_BESIDE as readonly string[]).includes(id) && now < this.lockedUntil);
  }
}

/** Use goes next to Attack: armed (Attack in the corner) and nothing hostile near. */
export function wantsGatherBeside(ctx: TouchContext): boolean {
  return ctx.armed && !ctx.threat;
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
  /** The local player is down (#42): they can only crawl, so jump and crouch go. */
  down?: boolean;
  /**
   * Down with nobody who can come (#397 rule 4, the supervisor's decision): no stick and no
   * Light. With a teammate up, both stay (crawl toward them; the light helps them find you).
   */
  downAlone?: boolean;
  /**
   * The prompt is a downed teammate and no foe is within `REVIVE_CALM_RANGE` (#393): reviving may
   * keep the corner in a fight.
   */
  reviveCalm?: boolean;
}

/** No foe within this many metres lets a revive keep the corner in a fight (#393), metres. */
export const REVIVE_CALM_RANGE = 3;

/** The glyph Use shows for what it will do (by target kind, never by content id). */
export function useIcon(kind: string | null, nodeForm?: string): TouchIcon {
  switch (kind) {
    case 'RESOURCE_NODE':
      // Fibre is stripped from a stalk, not picked up like a twig (#397 blind review of 2ec8df25):
      // by the node's form, a drawing class, never by which node it is.
      return nodeForm === 'FIBER_PATCH' ? 'strip' : 'gather';
    case 'CAMPFIRE':
      // A log on a flame: FEED (or LIGHT) no longer shares Use's open hand (same review).
      return 'feed';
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
      // cluster is Attack, Dodge, Jump and Block alone. Down (#42), there is nothing to use.
      return !ctx.down && (!ctx.armed || ctx.interact);
    case 'COMBAT':
      return ctx.armed || ctx.threat;
    case 'THREAT':
      return ctx.threat;
    case 'ON_FEET':
      return !ctx.down;
    case 'UNLESS_DOWN_ALONE':
      return !(ctx.down && ctx.downAlone);
  }
}

/** Space between the name beside Use and Use, px. */
export const USE_NAME_GAP = 8;
/** Space kept between the name beside Use and the stick's ring (its drawn edge is wider), px. */
export const USE_NAME_RING_GAP = 12;
/** The widest the name beside Use may be, px (wider stays two short lines, not one long). */
export const USE_NAME_MAX = 168;

/**
 * How wide the name beside Use may be (#296 round 6: a long name was cut short, and its count with
 * it, and nearly touched the stick's ring). Upright it sits beside Use, towards the stick, so it
 * gets the room between the two, less a gap at each end; it wraps onto a second line rather than
 * be cut. Sideways it sits above Use, where only `USE_NAME_MAX` applies.
 */
export function nameBesideUseWidth(
  layout: OrientationLayout,
  vp: Viewport,
  mirror: boolean,
  use: Pick<PlacedButton, 'x' | 'size'>,
  stickScale: number,
  orientation: 'PORTRAIT' | 'LANDSCAPE',
): number {
  if (orientation === 'LANDSCAPE') return USE_NAME_MAX;
  const home = stickHome(layout, vp, mirror);
  const ring = layout.stickRadius * stickScale;
  const room = mirror
    ? home.x - ring - USE_NAME_RING_GAP - (use.x + use.size / 2 + USE_NAME_GAP)
    : use.x - use.size / 2 - USE_NAME_GAP - (home.x + ring + USE_NAME_RING_GAP);
  return Math.floor(Math.min(USE_NAME_MAX, room));
}

/** A box on screen, px. */
export interface NameBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Space kept between the name beside Use and the player's drawn body, px. */
export const USE_NAME_PLAYER_GAP = 8;
/** The narrowest the name beside Use is made to keep off the player, px; narrower goes above. */
export const USE_NAME_MIN = 64;
/** The tallest the name beside Use is taken to be (three balanced lines), px. */
export const USE_NAME_TALL = 56;

/**
 * The most lines the name beside Use may take (#397, the supervisor on playable 12's fight films:
 * "Camp fire · to your left", narrowed beside Use near the button column, wrapped to four lines).
 */
export const USE_NAME_LINES_MAX = 2;

/** Where the name beside Use is drawn: beside it, above it, or not at all. */
export type UseNamePlace = { place: 'BESIDE' | 'ABOVE' | 'NONE'; width: number };

const crosses = (a: NameBox, b: NameBox): boolean =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Where the name beside Use goes (#393). It keeps off the player's drawn body (the supervisor:
 * upright in a fight, "Camp fire · 12 min left" lay across the player) and off every other button
 * (the re-shoot: in a fight, with Feed in the arc, the name went above Use and under LIGHT).
 * In order:
 * - beside Use, as wide as `max` allows, narrowed to the room left of the player (a long name
 *   then wraps onto more lines), while that is at least `USE_NAME_MIN`;
 * - above Use, at its own width;
 * - nowhere: the in-world tag still names the thing, and the button its verb.
 * With `linesAt` (how many lines the name takes at a width), a place where it would take more
 * than `USE_NAME_LINES_MAX` lines is not taken; the overlay then tries the name without which way
 * it lies.
 * A place is taken only when its box is on screen and crosses neither the player (with a gap)
 * nor any box in `blocked` (the other buttons). `natural`: the name's size laid out at `max`.
 * `player`: the local player's box on screen this frame (null: not drawn). Every layout: sideways
 * and armed too, where the name once sat centred over Use by CSS alone and ran under LIGHT (#397).
 */
export function placeUseName(
  use: NameBox,
  max: number,
  natural: { width: number; height: number },
  player: NameBox | null,
  blocked: readonly NameBox[],
  mirror: boolean,
  view: { width: number; height: number },
  oneLine = false,
  linesAt?: (width: number) => number,
): UseNamePlace {
  // Never more than `USE_NAME_LINES_MAX` lines: a place that would take more is not taken.
  const fits = (w: number) => !linesAt || linesAt(w) <= USE_NAME_LINES_MAX;
  const body = player && {
    left: player.left - USE_NAME_PLAYER_GAP,
    top: player.top - USE_NAME_PLAYER_GAP,
    right: player.right + USE_NAME_PLAYER_GAP,
    bottom: player.bottom + USE_NAME_PLAYER_GAP,
  };
  const clear = (box: NameBox) =>
    box.left >= 0 &&
    box.top >= 0 &&
    box.right <= view.width &&
    box.bottom <= view.height &&
    !(body && crosses(box, body)) &&
    !blocked.some((b) => crosses(box, b));
  const mid = (use.top + use.bottom) / 2;
  // Beside: the room to the player, when the player is level with it.
  let width = max;
  const level = body && body.bottom > mid - USE_NAME_TALL / 2 && body.top < mid + USE_NAME_TALL / 2;
  if (body && level) {
    const room = mirror
      ? body.left - (use.right + USE_NAME_GAP)
      : use.left - USE_NAME_GAP - body.right;
    width = Math.min(max, Math.floor(room));
  }
  // One line only (#397, the supervisor: a teammate's name by REVIVE, wrapped, lay across the
  // stem): beside at its natural width, else above, else not at all.
  if (oneLine && width < natural.width) width = 0;
  if (width >= USE_NAME_MIN && fits(width)) {
    const w = Math.min(width, natural.width);
    // Narrower than its natural width it wraps: taken at its tallest.
    const h = width >= natural.width ? natural.height : Math.max(natural.height, USE_NAME_TALL);
    const left = mirror ? use.right + USE_NAME_GAP : use.left - USE_NAME_GAP - w;
    const beside = { left, top: mid - h / 2, right: left + w, bottom: mid + h / 2 };
    if (clear(beside)) return { place: 'BESIDE', width };
  }
  const w = Math.min(natural.width, USE_NAME_MAX);
  const h = natural.width > USE_NAME_MAX ? Math.max(natural.height, USE_NAME_TALL) : natural.height;
  const bottom = use.top - USE_NAME_GAP;
  const left = mirror ? use.left : use.right - w;
  if (
    !(oneLine && natural.width > USE_NAME_MAX) &&
    fits(USE_NAME_MAX) &&
    clear({ left, top: bottom - h, right: left + w, bottom })
  ) {
    return { place: 'ABOVE', width: USE_NAME_MAX };
  }
  return { place: 'NONE', width: max };
}

/** The gap between a lit REVIVE's rim and the teammate's name by it, px. */
export const REVIVE_NAME_GAP = 3;

/** Where a lit REVIVE's name goes: by the button, on its side toward the middle, above or below. */
export type ReviveNamePlace = 'SIDE' | 'ABOVE' | 'BELOW';

/**
 * Where the teammate's name goes by a lit REVIVE (#397 rule 2: the name always shows, also
 * upright, as a second line in or directly by the button, never between it and another control).
 * In order, the first that is whole inside `view` and crosses none of `others` (the other shown
 * controls): level with the button on its side toward the middle of the screen, above it, below it.
 * `button`: the button's box; `size`: the name's laid-out width and height. With none free, above
 * (the name must show; it then sits over the world rather than over a control, where it can).
 */
export function placeReviveName(
  button: NameBox,
  size: { width: number; height: number },
  others: readonly NameBox[],
  view: { width: number; height: number },
): { place: ReviveNamePlace; box: NameBox } {
  const cx = (button.left + button.right) / 2;
  const cy = (button.top + button.bottom) / 2;
  const toLeft = cx > view.width / 2;
  const g = REVIVE_NAME_GAP;
  const side: NameBox = toLeft
    ? { left: button.left - g - size.width, right: button.left - g, top: 0, bottom: 0 }
    : { left: button.right + g, right: button.right + g + size.width, top: 0, bottom: 0 };
  side.top = cy - size.height / 2;
  side.bottom = side.top + size.height;
  const centred = (top: number): NameBox => ({
    left: cx - size.width / 2,
    right: cx + size.width / 2,
    top,
    bottom: top + size.height,
  });
  const tries: [ReviveNamePlace, NameBox][] = [
    ['SIDE', side],
    ['ABOVE', centred(button.top - g - size.height)],
    ['BELOW', centred(button.bottom + g)],
  ];
  const inView = (b: NameBox) =>
    b.left >= 0 && b.top >= 0 && b.right <= view.width && b.bottom <= view.height;
  for (const [place, box] of tries)
    if (inView(box) && !others.some((o) => crosses(box, o))) return { place, box };
  return { place: 'ABOVE', box: tries[1]![1] };
}
