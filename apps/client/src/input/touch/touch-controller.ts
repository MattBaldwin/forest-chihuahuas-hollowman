/**
 * The touch controller (#219, ADR 0050): routes each finger to one role and turns it into the
 * same input the keyboard and mouse give, through the attached `TouchSink`.
 *
 * - A finger that lands on a control button drives that button (see `ButtonBehavior`).
 * - Otherwise, a finger in the stick zone (when no stick is up) spawns the floating stick.
 * - Any other finger drags the camera.
 *
 * Every finger is independent, so moving, looking and pressing work at the same time. Framework-
 * free and DOM-free: the overlay passes it pointer coordinates in CSS px, and tests drive it with
 * simulated pointer events. Fingers live in a fixed pool, so a drag allocates nothing.
 */
import type { TouchAction, TouchSink } from './touch-bridge';
import { VirtualStick } from './virtual-stick';

/** What a control button does with a finger. */
export type ButtonBehavior =
  /**
   * Down with the finger, like a key: jump, dodge, flashlight. Presses of dodge and the
   * flashlight are latched by `PlayerInput`, so even the quickest tap reaches a command.
   */
  | { kind: 'PRESS'; action: TouchAction }
  /** Held for as long as the finger stays down: block. */
  | { kind: 'HOLD'; action: TouchAction }
  /** Each touch flips a held action on or off: crouch (holding a thumb down is tiring). */
  | { kind: 'TOGGLE'; action: TouchAction }
  /**
   * A tap (released before `holdMs`) presses `tap` on release; a finger still down at `holdMs`
   * presses `hold` then: light attack on a tap, heavy on a hold.
   */
  | { kind: 'TAP_HOLD'; tap: TouchAction; hold: TouchAction; holdMs: number }
  /**
   * Interact (#34 channel): a touch presses `action` at once, which starts a channel or stops
   * the running one. A tap leaves the channel running hands-free; a finger held past `holdMs`
   * makes it hold-to-channel, so lifting it while the channel still runs stops it.
   */
  | { kind: 'CHANNEL'; action: TouchAction; holdMs: number };

export interface TouchButtonSpec {
  behavior: ButtonBehavior;
  /** A finger that starts on this button also turns the camera as it slides (attack). */
  look?: boolean;
  /**
   * The button sits by the stick (#296 round 3: crouch, sideways). Its press waits until the
   * finger lifts or stays still for `commitMs`; a finger that moves `slop` px before that becomes
   * the stick (from where it landed) instead, so the button never steals the start of a drag.
   */
  stickSide?: { slop: number; commitMs: number };
}

export type FingerRole = 'NONE' | 'STICK' | 'LOOK' | 'BUTTON';

class Finger {
  id = -1;
  role: FingerRole = 'NONE';
  button: TouchButtonSpec | null = null;
  buttonId = '';
  lastX = 0;
  lastY = 0;
  downAt = 0;
  downX = 0;
  downY = 0;
  /** A TAP_HOLD or CHANNEL finger passed its hold time (a stick-side one: its press committed). */
  held = false;
  /** When it lifted (set by `up`). */
  upAt = 0;
  timer: ReturnType<typeof setTimeout> | null = null;
}

/** A press or a timer handled no later than this was not held up by a slow frame, ms. */
const ON_TIME_MS = 50;
/** At most this many fingers are tracked at once (iOS reports up to 5; spare room for Android). */
const MAX_FINGERS = 10;

export interface TouchControllerOptions {
  /** The sink to write to (normally `touchSink`, the active `PlayerInput`). */
  sink: () => TouchSink | null;
  /** Whether a free finger at (x, y) would start the stick (the stick zone). */
  inStickZone: (x: number, y: number) => boolean;
  /**
   * Keep a new stick's origin inside the play area (away from the screen edges, where iOS
   * swipes back, and from the safe-area insets). Writes into `out`.
   */
  clampStickOrigin?: (x: number, y: number, out: { x: number; y: number }) => void;
  /** Whether an interaction channel is running (for hold-to-channel). */
  isChanneling?: () => boolean;
  /** Called when the stick or a button changes, for the overlay to redraw. */
  onChange?: () => void;
  now?: () => number;
}

export class TouchController {
  readonly stick = new VirtualStick();
  private readonly fingers: Finger[] = Array.from({ length: MAX_FINGERS }, () => new Finger());
  private readonly opts: TouchControllerOptions;
  private readonly clamped = { x: 0, y: 0 };
  /** Ids of buttons with a finger on them, for the overlay's pressed look. */
  readonly pressed = new Set<string>();

  constructor(opts: TouchControllerOptions) {
    this.opts = opts;
  }

  /** How many fingers are down. */
  get activeFingers(): number {
    let n = 0;
    for (const f of this.fingers) if (f.id !== -1) n++;
    return n;
  }

  roleOf(pointerId: number): FingerRole {
    return this.find(pointerId)?.role ?? 'NONE';
  }

  /**
   * A finger went down at (x, y), on the control button `button` (with id `buttonId`) or on
   * open screen (null). Returns its role, or 'NONE' when it is ignored (too many fingers). `at`:
   * when the touch happened (the event's `timeStamp`, on the `now` clock); default now.
   */
  down(
    pointerId: number,
    x: number,
    y: number,
    button: TouchButtonSpec | null = null,
    buttonId = '',
    at?: number,
  ): FingerRole {
    if (this.find(pointerId)) this.up(pointerId);
    const f = this.find(-1);
    if (!f) return 'NONE';
    f.id = pointerId;
    f.lastX = x;
    f.lastY = y;
    f.downAt = at ?? this.now();
    f.downX = x;
    f.downY = y;
    f.held = false;
    if (button) {
      f.role = 'BUTTON';
      f.button = button;
      f.buttonId = buttonId;
      this.pressed.add(buttonId);
      this.buttonDown(f);
    } else if (!this.stick.active && this.opts.inStickZone(x, y)) {
      this.startStick(f, x, y);
    } else {
      f.role = 'LOOK';
    }
    this.opts.onChange?.();
    return f.role;
  }

  move(pointerId: number, x: number, y: number): void {
    const f = this.find(pointerId);
    if (!f) return;
    const dx = x - f.lastX;
    const dy = y - f.lastY;
    f.lastX = x;
    f.lastY = y;
    if (f.role === 'BUTTON' && f.button?.stickSide) {
      const side = f.button.stickSide;
      if (Math.hypot(x - f.downX, y - f.downY) <= side.slop) return;
      // A drag that began on the button: movement, not a press (a committed press stays).
      if (f.timer !== null) clearTimeout(f.timer);
      f.timer = null;
      this.pressed.delete(f.buttonId);
      f.button = null;
      f.buttonId = '';
      if (this.stick.active) {
        f.role = 'LOOK';
      } else {
        this.startStick(f, f.downX, f.downY);
        this.stick.move(x, y);
        this.pushMove();
      }
      this.opts.onChange?.();
      return;
    }
    if (f.role === 'STICK') {
      this.stick.move(x, y);
      this.pushMove();
      this.opts.onChange?.();
    } else if (f.role === 'LOOK' || (f.role === 'BUTTON' && f.button?.look)) {
      if (dx !== 0 || dy !== 0) this.opts.sink()?.touchLook(dx, dy);
    }
  }

  /**
   * A finger lifted. `cancelled` (pointercancel: the system took the touch) skips tap actions.
   * `at`: when it lifted (the event's `timeStamp`); default now.
   */
  up(pointerId: number, cancelled = false, at?: number): void {
    const f = this.find(pointerId);
    if (!f) return;
    f.upAt = at ?? this.now();
    if (f.role === 'STICK') {
      this.stick.end();
      this.pushMove();
    } else if (f.role === 'BUTTON') {
      this.buttonUp(f, cancelled);
      this.pressed.delete(f.buttonId);
    }
    this.release(f);
    this.opts.onChange?.();
  }

  /** Lift every finger (the overlay was hidden, the page lost focus, or the game ended). */
  cancelAll(): void {
    for (const f of this.fingers) if (f.id !== -1) this.up(f.id, true);
  }

  dispose(): void {
    this.cancelAll();
  }

  private startStick(f: Finger, x: number, y: number): void {
    f.role = 'STICK';
    const c = this.clamped;
    c.x = x;
    c.y = y;
    this.opts.clampStickOrigin?.(x, y, c);
    this.stick.start(x, y, c.x, c.y);
    this.pushMove();
  }

  /** A stick-side button's press, once (on lift, or after a still `commitMs`). */
  private commit(f: Finger): void {
    if (f.held) return;
    f.held = true;
    const sink = this.opts.sink();
    const b = f.button!.behavior;
    if (b.kind === 'TOGGLE') sink?.touchAction(b.action, !(sink.isHeld(b.action) ?? false));
    else if (b.kind === 'PRESS') {
      sink?.touchAction(b.action, true);
      sink?.touchAction(b.action, false);
    }
    this.opts.onChange?.();
  }

  private buttonDown(f: Finger): void {
    const sink = this.opts.sink();
    const side = f.button!.stickSide;
    if (side) {
      f.timer = setTimeout(() => {
        f.timer = null;
        this.commit(f);
      }, side.commitMs);
      return;
    }
    const b = f.button!.behavior;
    switch (b.kind) {
      case 'PRESS':
      case 'HOLD':
        sink?.touchAction(b.action, true);
        break;
      case 'TOGGLE':
        sink?.touchAction(b.action, !(sink.isHeld(b.action) ?? false));
        break;
      case 'TAP_HOLD':
        sink?.touchReady?.(b.tap, true);
        this.waitForHold(f, b, this.now());
        break;
      case 'CHANNEL':
        sink?.touchAction(b.action, true);
        sink?.touchAction(b.action, false);
        f.timer = setTimeout(() => {
          f.timer = null;
          f.held = true;
        }, b.holdMs);
        break;
    }
  }

  /**
   * Press `hold` once the finger has been down for `holdMs`. After a slow frame the lift may be
   * waiting its turn behind the timer, as late as the press was: then give it that long to show up,
   * or a tap turns into a heavy attack (#310, at 4 fps a tap's lift came half a second later).
   */
  private waitForHold(f: Finger, b: Extract<ButtonBehavior, { kind: 'TAP_HOLD' }>, from: number) {
    const press = () => {
      f.timer = null;
      f.held = true;
      const s = this.opts.sink();
      s?.touchReady?.(b.tap, false);
      s?.touchAction(b.hold, true);
      s?.touchAction(b.hold, false);
    };
    f.timer = setTimeout(() => {
      const late = Math.max(from - f.downAt, this.now() - from - b.holdMs);
      if (late > ON_TIME_MS) f.timer = setTimeout(press, 1.5 * late);
      else press();
    }, b.holdMs);
  }

  private buttonUp(f: Finger, cancelled: boolean): void {
    if (f.button!.stickSide) {
      if (!cancelled) this.commit(f);
      return;
    }
    const sink = this.opts.sink();
    const b = f.button!.behavior;
    switch (b.kind) {
      case 'PRESS':
      case 'HOLD':
        sink?.touchAction(b.action, false);
        if (cancelled && b.kind === 'HOLD') sink?.touchCancel?.(b.action);
        break;
      case 'TAP_HOLD':
        sink?.touchReady?.(b.tap, false);
        if (!f.held && !cancelled) {
          sink?.touchAction(b.tap, true);
          sink?.touchAction(b.tap, false);
        }
        break;
      case 'CHANNEL': {
        // Hold-to-channel: lifting a held finger stops the channel it started. Held is judged by
        // when the finger really went down and up, not by the hold timer: on a slow frame (a
        // shader compiling, 3 fps) the lift is handled a second late, after the timer, and a tap
        // stopped the search it had just started (#393's walk, sideways).
        const held = f.held && f.upAt - f.downAt >= b.holdMs;
        if (held && !cancelled && (this.opts.isChanneling?.() ?? false)) {
          sink?.touchAction(b.action, true);
          sink?.touchAction(b.action, false);
        }
        break;
      }
      default:
        break;
    }
  }

  private pushMove(): void {
    const s = this.stick;
    this.opts.sink()?.setTouchMove(s.x, s.y, s.sprint);
  }

  private release(f: Finger): void {
    if (f.timer !== null) clearTimeout(f.timer);
    f.timer = null;
    f.id = -1;
    f.role = 'NONE';
    f.button = null;
    f.buttonId = '';
    f.held = false;
  }

  private find(pointerId: number): Finger | undefined {
    for (const f of this.fingers) if (f.id === pointerId) return f;
    return undefined;
  }

  private now(): number {
    return (
      this.opts.now?.() ?? (typeof performance === 'undefined' ? Date.now() : performance.now())
    );
  }
}
