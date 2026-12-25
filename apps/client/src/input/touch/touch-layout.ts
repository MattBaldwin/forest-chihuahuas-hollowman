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
 * - INTERACT: something is in reach to use, or a channel is running;
 * - COMBAT: a weapon is in the main hand, or a hostile is near (so an unarmed player can
 *   still fight back);
 * - THREAT: a hostile is near.
 */
export type TouchVisibility = 'ALWAYS' | 'INTERACT' | 'COMBAT' | 'THREAT';

export type TouchIcon = TouchButtonId;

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

/** A button's place: the anchor's centre from the safe area's bottom-right corner, or polar from it. */
export type ButtonPlacement =
  | { id: TouchButtonId; anchor: true; right: number; bottom: number; size: number }
  | {
      id: TouchButtonId;
      anchor?: false;
      /** Degrees counter-clockwise from pointing right (90 = straight up, 180 = left). */
      angle: number;
      /** Distance from the anchor's centre, px. */
      radius: number;
      size: number;
    };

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
      { id: 'crouch', angle: 88.5, radius: 155, size: 52 },
      { id: 'block', angle: 106.3, radius: 196, size: 52 },
      { id: 'flashlight', angle: 89, radius: 221, size: 52 },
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
    // The right thumb pivots from the bottom-right corner, so Attack (the largest) sits there,
    // its edge about 40 pt inside the right safe inset and 26 pt above the home indicator: far
    // enough in that the top of the ring (the flashlight) keeps 12 pt off the edge (#296 review).
    // #296: Use, lowest on the ring, clears the safe area's bottom by 12 pt, and neighbouring
    // buttons are 8 pt apart (a touch lands on the circle drawn, so their targets are too). On
    // one ring that fits only with 46 pt buttons (Use 50): 50 pt ones would either crowd to 4 pt
    // or push the top of the ring into the HUD's top row.
    // Every other action is on one tight ring 125 pt from Attack's centre, about 25 degrees
    // apart. Reading from straight up to lower left: flashlight and crouch (always, at the
    // top of the sweep), then jump and dodge where the thumb reaches most easily, then block
    // (near a threat) and Use (near something to use).
    buttons: [
      { id: 'attack', anchor: true, right: 82, bottom: 68, size: 84 },
      { id: 'flashlight', angle: 68, radius: 125, size: 46 },
      { id: 'crouch', angle: 93, radius: 125, size: 46 },
      { id: 'jump', angle: 118, radius: 125, size: 46 },
      { id: 'dodge', angle: 143, radius: 125, size: 46 },
      { id: 'block', angle: 168, radius: 125, size: 46 },
      { id: 'interact', angle: 194, radius: 125, size: 50 },
    ],
    comms: { bottom: 0, right: 288 },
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
}

export function orientationOf(width: number, height: number): Orientation {
  return width > height ? 'LANDSCAPE' : 'PORTRAIT';
}

/** Resolve every button's centre for this viewport. `mirror` puts the arc on the left. */
export function placeButtons(
  layout: OrientationLayout,
  vp: Viewport,
  mirror: boolean,
): PlacedButton[] {
  const anchor = layout.buttons.find((b) => b.anchor);
  if (!anchor || !anchor.anchor) return [];
  // In "right-handed" coordinates: x measured leftward from the safe area's right edge.
  const ax = anchor.right;
  const ay = anchor.bottom;
  const out: PlacedButton[] = [];
  for (const p of layout.buttons) {
    const def = TOUCH_BUTTONS.find((d) => d.id === p.id);
    if (!def) continue;
    let fromRight: number;
    let fromBottom: number;
    if (p.anchor) {
      fromRight = ax;
      fromBottom = ay;
    } else {
      const a = (p.angle * Math.PI) / 180;
      fromRight = ax - Math.cos(a) * p.radius;
      fromBottom = ay + Math.sin(a) * p.radius;
    }
    const x = mirror ? vp.safe.left + fromRight : vp.width - vp.safe.right - fromRight;
    const y = vp.height - vp.safe.bottom - fromBottom;
    out.push({ def, x, y, size: p.size });
  }
  return out;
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
  /** A hostile is near. */
  threat: boolean;
}

export function buttonVisible(def: TouchButtonDef, ctx: TouchContext): boolean {
  switch (def.visibility) {
    case 'ALWAYS':
      return true;
    case 'INTERACT':
      return ctx.interact;
    case 'COMBAT':
      return ctx.armed || ctx.threat;
    case 'THREAT':
      return ctx.threat;
  }
}
