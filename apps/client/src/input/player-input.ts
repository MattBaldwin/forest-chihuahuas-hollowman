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
} as const;

type Action = keyof typeof KEY_BINDINGS;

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
    if (down) this.held.add(action);
    else this.held.delete(action);
  }

  private releaseAll(): void {
    this.held.clear();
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
    if (this.held.has('jump')) buttons |= INPUT_BUTTON.JUMP;
    if (this.held.has('sprint')) buttons |= INPUT_BUTTON.SPRINT;
    if (this.held.has('crouch')) buttons |= INPUT_BUTTON.CROUCH;
    if (this.held.has('interact')) buttons |= INPUT_BUTTON.INTERACT;
    if (this.held.has('flashlight')) buttons |= INPUT_BUTTON.FLASHLIGHT;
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
