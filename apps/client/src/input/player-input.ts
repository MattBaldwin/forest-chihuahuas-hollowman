import { INPUT_BUTTON, type InputCommand } from '@fch/protocol';
import { wrapAngle } from '@fch/shared';
import { MAX_INPUT_BACKLOG, rebasePush } from '@fch/sim';
import { applyMouseDelta, AIM_SENSITIVITY_SCALE, type LookAngles, type LookSettings } from './look';
import { touchMeleeAssist } from './touch/assist-source';
import { HeldPush } from './held-push';
import { attachTouchSink, type TouchAction, type TouchSink } from './touch/touch-bridge';
import { applyTouchLook, reticleFriction, TOUCH_LOOK_RADIANS_PER_PT } from './touch/touch-look';
import { touchSettingsStore } from './touch/touch-settings';

/** Key bindings (agent's choice; rebinding arrives with the settings screen). */
export const KEY_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  jump: ['Space'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  crouch: ['KeyC', 'ControlLeft'],
  interact: ['KeyE'],
  flashlight: ['KeyF'],
  shoulderSwap: ['KeyV'],
  // Combat (#39). The light attack is the left mouse button; the heavy one also the middle one.
  attackHeavy: ['KeyR'],
  block: ['KeyQ'],
  dodge: ['KeyX', 'AltLeft'],
} as const;

/** Mouse buttons that act (MouseEvent.button → action); the right button aims. */
export const MOUSE_BINDINGS: Readonly<Record<number, MouseAction>> = {
  0: 'attackLight',
  1: 'attackHeavy',
};

type MouseAction = 'attackLight' | 'attackHeavy';
type Action = keyof typeof KEY_BINDINGS | MouseAction;

/**
 * Actions sent as presses: a press shorter than a tick (a quick click) still reaches the next
 * command, because it is latched until sampled. The sim switches the flashlight on each press of
 * its button (#32), so a quick tap of F must arrive too.
 */
const LATCHED: ReadonlySet<Action> = new Set([
  'attackLight',
  'attackHeavy',
  'dodge',
  'interact',
  'flashlight',
  'jump',
  'block',
]);

/** Those that count while held too: a key already down when the pointer lock arrives is held. */
const ALSO_HELD: ReadonlySet<Action> = new Set(['jump', 'block']);

/** Each held (or latched) action's input button. */
const ACTION_BUTTONS: Partial<Record<Action, number>> = {
  jump: INPUT_BUTTON.JUMP,
  sprint: INPUT_BUTTON.SPRINT,
  crouch: INPUT_BUTTON.CROUCH,
  interact: INPUT_BUTTON.INTERACT,
  flashlight: INPUT_BUTTON.FLASHLIGHT,
  attackLight: INPUT_BUTTON.ATTACK_LIGHT,
  attackHeavy: INPUT_BUTTON.ATTACK_HEAVY,
  block: INPUT_BUTTON.BLOCK,
  dodge: INPUT_BUTTON.DODGE,
};

const ACTION_BY_CODE = new Map<string, Action>(
  (Object.entries(KEY_BINDINGS) as [Action, readonly string[]][]).flatMap(([action, codes]) =>
    codes.map((code) => [code, action] as const),
  ),
);

/**
 * How much of the gap to a melee aim-assist target the camera itself turns on a touch attack
 * (#219). The swing always faces the target. None at once (#393, the owner: "fluid and not
 * choppy"): a share turned on the press stepped the view 28 to 74 px sideways in one picture, and
 * the fight's framing (`FightFraming`) brings the view round to the target smoothly.
 * Kept for the fight's framing to ease in (`takeLean`, #372) when the follow is above 0.
 */
export const ASSIST_CAMERA_FOLLOW = 0;
/** …but only to a target this near the middle of the view (rad). */
const FOLLOWS_WITHIN = (50 * Math.PI) / 180;

export interface PlayerInputOptions {
  /**
   * The yaw a touch melee attack should take (aim assist), or NaN for none. Defaults to the
   * nearest hostile in reach from the game state (`touchMeleeAssist`).
   */
  meleeAssist?: (lookYaw: number, stickYaw: number) => number;
  /**
   * Whether an attack is asked for or still winding up: the sim turns the body to the aim until the
   * strike lands, so the aim-assist yaw is held until then (#310). Defaults to never.
   */
  swingAhead?: () => boolean;
  /**
   * Whether the authority may not have struck yet, starting its swing up to `lateTicks` ticks after
   * the prediction (`LocalPrediction.swingDueWithin`): the aim-assist yaw
   * is held until then, and let go after. The authority may start the swing a few ticks after the
   * prediction (at a few pictures a second it skips the oldest of a backlog of commands and carries
   * its press on, #460), and its strike must still be turned to the target (#393). Defaults to
   * `swingAhead`.
   */
  swingDue?: (lateTicks: number) => boolean;
  /**
   * The yaw to the enemy the player has just dodged round, or NaN: an attack out of that dodge goes
   * at them, wherever the view still points (#310). Asked again each command, as both still move.
   */
  dodgedYaw?: () => number;
  /** Touch look sensitivity multiplier (defaults to the touch settings store). */
  touchLookSensitivity?: () => number;
}

export interface PlayerInputState {
  look: LookAngles;
  aiming: boolean;
  shoulder: 1 | -1;
  locked: boolean;
}

/**
 * Turns DOM keyboard/mouse events into look angles and `InputCommand`s.
 * Mouse look runs only while the pointer is locked to `target` (click to lock).
 * Client-only: the sim receives the result through input commands.
 */
export class PlayerInput implements TouchSink {
  private readonly held = new Set<Action>();
  /** The touch stick's analogue axes and rim sprint (#219); zero when no stick is up. */
  private touchX = 0;
  private touchY = 0;
  private touchSprint = false;
  private dragged = false;
  /** The aim-assist yaw for a touch attack waiting to be sampled (NaN: none). */
  private assistYaw = Number.NaN;
  /** The camera already followed it. */
  private assisted = false;
  /** How far the view should follow that attack (rad), until it is asked. */
  private lean = 0;
  private readonly swingAhead: () => boolean;
  private readonly swingDue: (lateTicks: number) => boolean;
  private readonly dodgedYaw: () => number;
  /** The stick keeps its way in the world through a dodge (#310). */
  private readonly push = new HeldPush();
  private readonly detachTouch: () => void;
  private readonly meleeAssist: (lookYaw: number, stickYaw: number) => number;
  private readonly touchLookSensitivity: () => number;
  /** Latched presses not yet sent (see `LATCHED`). */
  private readonly pressed = new Set<Action>();
  /** Buttons of the last command, and the latched ones let go since it was sampled. */
  private lastButtons = 0;
  private released = 0;
  /** Buttons tapped a second time before the first tap was sampled: it follows (#310). */
  private twice = 0;
  /** The button a resting finger is about to press (`touchReady`). */
  private ready = 0;
  /** Whom that press would go to, as the finger came down (rad, NaN: nobody). */
  private readyYaw = Number.NaN;
  /**
   * Key codes physically down, locked or not (#299): a key already held when the pointer lock
   * arrives (block or a direction, held while clicking into the game) takes effect at once rather
   * than waiting for the OS's key repeat, which can be off.
   */
  private readonly keysDown = new Set<string>();
  private readonly listeners: [EventTarget, string, EventListener][] = [];
  private seq = 0;
  readonly state: PlayerInputState = {
    look: { yaw: 0, pitch: 0 },
    aiming: false,
    shoulder: 1,
    locked: false,
  };
  private readonly target: HTMLElement;
  private readonly getSettings: () => LookSettings;
  private readonly onChange: (state: Readonly<PlayerInputState>) => void;

  constructor(
    target: HTMLElement,
    getSettings: () => LookSettings,
    onChange: (state: Readonly<PlayerInputState>) => void = () => {},
    options: PlayerInputOptions = {},
  ) {
    this.target = target;
    this.meleeAssist = options.meleeAssist ?? ((look, stick) => touchMeleeAssist(look, 0, stick));
    this.swingAhead = options.swingAhead ?? (() => false);
    this.swingDue = options.swingDue ?? this.swingAhead;
    this.dodgedYaw = options.dodgedYaw ?? (() => Number.NaN);
    this.touchLookSensitivity =
      options.touchLookSensitivity ?? (() => touchSettingsStore.getState().lookSensitivity);
    // Touch controls (#219) write here while this input is the game's.
    this.detachTouch = attachTouchSink(this);
    this.getSettings = getSettings;
    this.onChange = onChange;
    const doc = target.ownerDocument;
    this.listen(target, 'click', () => {
      if (!this.state.locked) void Promise.resolve(target.requestPointerLock?.()).catch(() => {});
    });
    this.listen(doc, 'pointerlockchange', () => {
      this.state.locked = doc.pointerLockElement === target;
      if (!this.state.locked) this.releaseAll();
      else this.holdKeysAlreadyDown();
      this.onChange(this.state);
    });
    this.listen(doc, 'mousemove', (e) => {
      if (!this.state.locked) return;
      const m = e as MouseEvent;
      this.handleMouseMove(m.movementX, m.movementY);
    });
    this.listen(doc, 'mousedown', (e) => this.handleMouseButton((e as MouseEvent).button, true));
    this.listen(doc, 'mouseup', (e) => this.handleMouseButton((e as MouseEvent).button, false));
    this.listen(target, 'contextmenu', (e) => e.preventDefault());
    this.listen(doc, 'keydown', (e) => this.handleKey((e as KeyboardEvent).code, true, e));
    this.listen(doc, 'keyup', (e) => this.handleKey((e as KeyboardEvent).code, false, e));
    this.listen(doc.defaultView ?? doc, 'blur', () => {
      this.keysDown.clear();
      this.releaseAll();
    });
  }

  private listen(t: EventTarget, type: string, fn: EventListener): void {
    t.addEventListener(type, fn);
    this.listeners.push([t, type, fn]);
  }

  handleMouseMove(dx: number, dy: number): void {
    const scale = this.state.aiming ? AIM_SENSITIVITY_SCALE : 1;
    this.state.look = applyMouseDelta(this.state.look, dx, dy, this.getSettings(), scale);
  }

  handleMouseButton(button: number, down: boolean): void {
    const action = MOUSE_BINDINGS[button];
    if (action) {
      this.setHeld(action, down && this.state.locked);
      return;
    }
    if (button !== 2) return;
    if (down && !this.state.locked) return;
    if (this.state.aiming === down) return;
    this.state.aiming = down;
    this.onChange(this.state);
  }

  handleKey(code: string, down: boolean, event?: Event): void {
    if (down) this.keysDown.add(code);
    else this.keysDown.delete(code);
    const action = ACTION_BY_CODE.get(code);
    if (!action || !this.state.locked) return;
    event?.preventDefault();
    if (action === 'shoulderSwap') {
      if (down && !this.held.has(action)) {
        this.state.shoulder = this.state.shoulder === 1 ? -1 : 1;
        this.onChange(this.state);
      }
    }
    this.setHeld(action, down);
  }

  /** Touch stick (#219): analogue axes, x strafe right and y forward, −1..1. */
  setTouchMove(x: number, y: number, sprint: boolean): void {
    this.touchX = x;
    this.touchY = y;
    this.touchSprint = sprint;
  }

  /** How far the view is to follow the attack just pressed (rad, positive left); 0: none since asked. */
  takeLean(): number {
    const { lean } = this;
    this.lean = 0;
    return lean;
  }

  /** The view turned by the game, not the player (rad, positive left): a fight's framing (#310). */
  turnView(by: number): void {
    this.state.look.yaw = wrapAngle(this.state.look.yaw + by);
    this.push.view(by);
  }

  /**
   * A dodge began, going `bent` (rad, to the right positive) off the way the stick points: held on,
   * the stick keeps that way in the world while the view turns (`HeldPush`).
   */
  dodged(bent: number): void {
    const { x, y } = this.move;
    this.push.begin(x, y, bent);
  }

  /** Whether the stick is still pushed on the way the last dodge began: not let go or pulled back. */
  get pushingOn(): boolean {
    return this.push.onward;
  }

  /** True once after the player has dragged the view themselves. */
  takeDragged(): boolean {
    const was = this.dragged;
    this.dragged = false;
    return was;
  }

  /** Touch drag-to-look (#219): a drag in CSS px turns the same look angles the mouse does. */
  touchLook(dx: number, dy: number): void {
    const k =
      TOUCH_LOOK_RADIANS_PER_PT *
      this.touchLookSensitivity() *
      (this.state.aiming ? AIM_SENSITIVITY_SCALE : 1) *
      reticleFriction();
    applyTouchLook(this.state.look, dx, dy, k, this.getSettings().invertY);
    this.dragged = true;
  }

  /**
   * A touch control went down or up (#219). Unlike keys, it needs no pointer lock (a phone has
   * none). A touch melee attack picks its aim-assist target at once.
   */
  touchAction(action: TouchAction, down: boolean): void {
    if (down && (action === 'attackLight' || action === 'attackHeavy') && !this.held.has(action)) {
      this.assistYaw = this.pickYaw();
      this.assisted = false;
    }
    this.setHeld(action, down);
  }

  /** Whom an attack goes to from here: the way there (rad), or NaN. */
  private pickYaw(): number {
    const { x, y } = this.move;
    const { yaw } = this.state.look;
    return this.meleeAssist(yaw, x === 0 && y === 0 ? Number.NaN : yaw - Math.atan2(x, y));
  }

  /**
   * A finger rests on a tap-or-hold control (see `TouchSink.touchReady`): drawing only. It is drawn
   * at whom it will go to from the first touch: known only as the finger lifted, the fist was out
   * before the body was round, and hit the air on the other side of them (#393).
   */
  touchReady(action: TouchAction, ready: boolean): void {
    const attack = action === 'attackLight' || action === 'attackHeavy';
    this.readyYaw = ready && attack ? this.pickYaw() : Number.NaN;
    this.ready = ready ? (ACTION_BUTTONS[action] ?? 0) : 0;
  }

  touchCancel(action: TouchAction): void {
    this.pressed.delete(action);
    this.twice &= ~(ACTION_BUTTONS[action] ?? 0);
  }

  isHeld(action: TouchAction): boolean {
    return this.held.has(action);
  }

  private setHeld(action: Action, down: boolean): void {
    if (down && !this.held.has(action) && LATCHED.has(action)) {
      if (this.pressed.has(action)) this.twice |= ACTION_BUTTONS[action] ?? 0;
      this.pressed.add(action);
    }
    if (down) this.held.add(action);
    else {
      if (this.held.has(action) && LATCHED.has(action))
        this.released |= ACTION_BUTTONS[action] ?? 0;
      this.held.delete(action);
    }
  }

  /**
   * The lock just arrived: hold the actions of keys already down. Only held actions (movement,
   * sprint, crouch, block, jump): a press made before the lock (attack, interact, the flashlight,
   * the shoulder swap) was not meant for the game and does not fire late.
   */
  private holdKeysAlreadyDown(): void {
    for (const code of this.keysDown) {
      const action = ACTION_BY_CODE.get(code);
      if (!action || action === 'shoulderSwap') continue;
      if (LATCHED.has(action) && !ALSO_HELD.has(action)) continue;
      this.held.add(action);
    }
  }

  private releaseAll(): void {
    this.held.clear();
    this.pressed.clear();
    this.released = 0;
    this.twice = 0;
    this.ready = 0;
    this.touchX = this.touchY = 0;
    this.touchSprint = false;
    this.assistYaw = Number.NaN;
    if (this.state.aiming) {
      this.state.aiming = false;
      this.onChange(this.state);
    }
  }

  /** Movement axes: x strafe right, y forward. Held keys win over the touch stick. */
  get move(): { x: number; y: number } {
    return {
      x: this.moveAxis('right', 'left', this.touchX),
      y: this.moveAxis('forward', 'back', this.touchY),
    };
  }

  private moveAxis(pos: Action, neg: Action, touch: number): number {
    const keys = (this.held.has(pos) ? 1 : 0) - (this.held.has(neg) ? 1 : 0);
    return keys !== 0 ? keys : touch;
  }

  /**
   * The latched buttons pressed since the last command that the next one will carry, and the one a
   * resting finger is about to press (0: none), so a tap shows from the first touch (#310).
   */
  get pending(): number {
    let buttons = 0;
    const again = this.lastButtons & this.released;
    for (const action of this.pressed) buttons |= ACTION_BUTTONS[action] ?? 0;
    return (buttons & ~again) | this.ready;
  }

  /** Which way the attack pending will face (rad). */
  get pendingYaw(): number {
    if (this.ready !== 0 && Number.isFinite(this.readyYaw)) return this.readyYaw;
    return Number.isFinite(this.assistYaw) ? this.assistYaw : this.state.look.yaw;
  }

  /** Build the next input command for `tick`. */
  sample(tick: number): InputCommand {
    // A press put off to the next command, or a swing still to land, keeps its target.
    if (this.pressed.size === 0 && !this.swingDue(MAX_INPUT_BACKLOG)) this.assistYaw = Number.NaN;
    let x = this.moveAxis('right', 'left', this.touchX);
    let y = this.moveAxis('forward', 'back', this.touchY);
    let buttons = 0;
    for (const action of this.held) buttons |= ACTION_BUTTONS[action] ?? 0;
    // Let go and pressed again since the last command: the sim starts an attack on a press it can
    // see, so this command shows the button up and the next one shows it down. Without this a quick
    // second tap (or any, after a slow frame) looked like one long hold and did nothing (#320).
    const again = this.lastButtons & this.released;
    this.released = 0;
    for (const action of this.pressed) {
      const button = ACTION_BUTTONS[action] ?? 0;
      if (button & again) buttons &= ~button;
      else {
        buttons |= button;
        if (this.twice & button) {
          this.twice &= ~button;
          this.released |= button;
        } else this.pressed.delete(action);
      }
    }
    this.lastButtons = buttons;
    if (this.state.aiming) buttons |= INPUT_BUTTON.AIM;
    if (this.touchSprint) buttons |= INPUT_BUTTON.SPRINT;
    let yaw = this.state.look.yaw;
    const attacks =
      this.swingAhead() || buttons & (INPUT_BUTTON.ATTACK_LIGHT | INPUT_BUTTON.ATTACK_HEAVY);
    const round = attacks ? this.dodgedYaw() : Number.NaN;
    if (Number.isFinite(round)) this.push.strike(x, y, wrapAngle(yaw - round));
    else this.push.struck();
    const held = this.push.turn(x, y);
    if (held !== 0) {
      const push = rebasePush({ moveX: x, moveY: y }, wrapAngle(yaw - held), yaw);
      x = push.moveX;
      y = push.moveY;
    }
    if (Number.isFinite(round)) {
      this.assistYaw = round;
      // The view comes round on its own (`FightFraming`).
      this.assisted = true;
    }
    if (Number.isFinite(this.assistYaw)) {
      // Touch melee aim assist (#219): the swing faces the target until it strikes (the sim turns
      // the body to the aim all through the wind-up); the camera turns part of the way.
      yaw = this.assistYaw;
      const look = this.state.look;
      if (!this.assisted) {
        const off = wrapAngle(yaw - look.yaw);
        // Someone to the side or behind: a third of that at once is a jolt, and the fight's framing
        // brings the view round to them smoothly (`FightFraming`).
        if (ASSIST_CAMERA_FOLLOW > 0 && Math.abs(off) <= FOLLOWS_WITHIN)
          this.lean = off * ASSIST_CAMERA_FOLLOW;
      }
      this.assisted = true;
      // The stick was pushed on the screen: it still means the same way in the world.
      const push = rebasePush({ moveX: x, moveY: y }, look.yaw, yaw);
      x = push.moveX;
      y = push.moveY;
    }
    return {
      seq: ++this.seq,
      tick,
      moveX: x,
      moveY: y,
      yaw,
      pitch: this.state.look.pitch,
      buttons,
    };
  }

  /**
   * Waking at camp (#393): the look level, turned to `yaw` (toward their pack), not wherever it
   * was when they fell (looking steeply up, they woke to their back and the sky).
   */
  levelLook(yaw: number): void {
    this.state.look = { yaw: wrapAngle(yaw), pitch: 0 };
  }

  dispose(): void {
    this.detachTouch();
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn);
    this.listeners.length = 0;
    const doc = this.target.ownerDocument;
    if (doc.pointerLockElement === this.target) doc.exitPointerLock();
  }
}
