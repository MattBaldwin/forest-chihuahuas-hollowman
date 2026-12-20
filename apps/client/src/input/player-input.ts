import { INPUT_BUTTON, type InputCommand } from '@fch/protocol';
import { applyMouseDelta, AIM_SENSITIVITY_SCALE, type LookAngles, type LookSettings } from './look';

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
]);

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
export class PlayerInput {
  private readonly held = new Set<Action>();
  /** Latched presses not yet sent (see `LATCHED`). */
  private readonly pressed = new Set<Action>();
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
  ) {
    this.target = target;
    this.getSettings = getSettings;
    this.onChange = onChange;
    const doc = target.ownerDocument;
    this.listen(target, 'click', () => {
      if (!this.state.locked) void Promise.resolve(target.requestPointerLock?.()).catch(() => {});
    });
    this.listen(doc, 'pointerlockchange', () => {
      this.state.locked = doc.pointerLockElement === target;
      if (!this.state.locked) this.releaseAll();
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
    this.listen(doc.defaultView ?? doc, 'blur', () => this.releaseAll());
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

  private setHeld(action: Action, down: boolean): void {
    if (down && !this.held.has(action) && LATCHED.has(action)) this.pressed.add(action);
    if (down) this.held.add(action);
    else this.held.delete(action);
  }

  private releaseAll(): void {
    this.held.clear();
    this.pressed.clear();
    if (this.state.aiming) {
      this.state.aiming = false;
      this.onChange(this.state);
    }
  }

  /** Movement axes from held keys: x strafe right, y forward. */
  get move(): { x: number; y: number } {
    const axis = (pos: Action, neg: Action) =>
      (this.held.has(pos) ? 1 : 0) - (this.held.has(neg) ? 1 : 0);
    return { x: axis('right', 'left'), y: axis('forward', 'back') };
  }

  /** Build the next input command for `tick`. */
  sample(tick: number): InputCommand {
    const { x, y } = this.move;
    let buttons = 0;
    for (const action of this.held) buttons |= ACTION_BUTTONS[action] ?? 0;
    for (const action of this.pressed) buttons |= ACTION_BUTTONS[action] ?? 0;
    this.pressed.clear();
    if (this.state.aiming) buttons |= INPUT_BUTTON.AIM;
    return {
      seq: ++this.seq,
      tick,
      moveX: x,
      moveY: y,
      yaw: this.state.look.yaw,
      pitch: this.state.look.pitch,
      buttons,
    };
  }

  dispose(): void {
    for (const [t, type, fn] of this.listeners) t.removeEventListener(type, fn);
    this.listeners.length = 0;
    const doc = this.target.ownerDocument;
    if (doc.pointerLockElement === this.target) doc.exitPointerLock();
  }
}
