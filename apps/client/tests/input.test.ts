import { INPUT_BUTTON, MAX_PITCH } from '@fch/protocol';
import { describe, expect, it, vi } from 'vitest';
import { applyMouseDelta, AIM_SENSITIVITY_SCALE, LOOK_UP_MAX } from '../src/input/look';
import { applyTouchLook } from '../src/input/touch/touch-look';
import { PlayerInput } from '../src/input/player-input';

const settings = { mouseSensitivity: 2, invertY: false };

describe('applyMouseDelta', () => {
  it('turns right for positive dx and looks up for negative dy', () => {
    const l = applyMouseDelta({ yaw: 0, pitch: 0 }, 100, -50, settings);
    expect(l.yaw).toBeCloseTo(-0.2);
    expect(l.pitch).toBeCloseTo(0.1);
  });
  it('inverts Y when asked', () => {
    expect(
      applyMouseDelta({ yaw: 0, pitch: 0 }, 0, -50, { ...settings, invertY: true }).pitch,
    ).toBeCloseTo(-0.1);
  });
  it('scales by sensitivity and clamps pitch', () => {
    expect(
      applyMouseDelta({ yaw: 0, pitch: 0 }, 100, 0, { ...settings, mouseSensitivity: 4 }).yaw,
    ).toBeCloseTo(-0.4);
    expect(applyMouseDelta({ yaw: 0, pitch: 0 }, 0, -1e6, settings).pitch).toBe(LOOK_UP_MAX);
    expect(applyMouseDelta({ yaw: 0, pitch: 0 }, 0, 1e6, settings).pitch).toBe(-MAX_PITCH);
  });
  it('wraps yaw', () => {
    const y = applyMouseDelta({ yaw: -3, pitch: 0 }, 1000, 0, settings).yaw;
    expect(y).toBeGreaterThan(-Math.PI);
    expect(y).toBeLessThanOrEqual(Math.PI);
  });
});

class FakeDoc extends EventTarget {
  pointerLockElement: unknown = null;
  defaultView = new EventTarget();
  exitPointerLock = vi.fn(() => {
    this.pointerLockElement = null;
  });
}

function setup(s = settings) {
  const doc = new FakeDoc();
  const target = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    requestPointerLock: vi.fn(() => {
      doc.pointerLockElement = target;
      doc.dispatchEvent(new Event('pointerlockchange'));
    }),
  });
  const onChange = vi.fn();
  const input = new PlayerInput(target as unknown as HTMLElement, () => s, onChange);
  return { doc, target, input, onChange };
}

const key = (type: 'keydown' | 'keyup', code: string) => Object.assign(new Event(type), { code });
const mouse = (type: string, init: Record<string, number>) => Object.assign(new Event(type), init);

describe('PlayerInput', () => {
  it('latches a tap of the interact key shorter than a tick (#34)', () => {
    const { doc, target, input } = setup();
    target.dispatchEvent(new Event('click'));
    doc.dispatchEvent(key('keydown', 'KeyE'));
    doc.dispatchEvent(key('keyup', 'KeyE'));
    expect(input.sample(1).buttons & INPUT_BUTTON.INTERACT).toBeTruthy();
    expect(input.sample(2).buttons & INPUT_BUTTON.INTERACT).toBe(0);
  });
  it('sends a second quick press as a release, then a press (#320)', () => {
    const { input } = setup();
    const light = (tick: number) => (input.sample(tick).buttons & INPUT_BUTTON.ATTACK_LIGHT) !== 0;
    input.touchAction('attackLight', true);
    expect(light(1)).toBe(true);
    // Let go and pressed again before the next command: one command with the button up.
    input.touchAction('attackLight', false);
    input.touchAction('attackLight', true);
    expect([light(2), light(3), light(4)]).toEqual([false, true, true]);
    // The same for a tap that is already over, and a plain release stays a release.
    input.touchAction('attackLight', false);
    input.touchAction('attackLight', true);
    input.touchAction('attackLight', false);
    expect([light(5), light(6), light(7)]).toEqual([false, true, false]);
  });
  it('locks the pointer on click and only looks while locked', () => {
    const { doc, target, input, onChange } = setup();
    doc.dispatchEvent(mouse('mousemove', { movementX: 100, movementY: 0 }));
    expect(input.state.look.yaw).toBe(0);
    target.dispatchEvent(new Event('click'));
    expect(input.state.locked).toBe(true);
    expect(onChange).toHaveBeenCalled();
    doc.dispatchEvent(mouse('mousemove', { movementX: 100, movementY: 0 }));
    expect(input.state.look.yaw).toBeCloseTo(-0.2);
  });

  it('aims while right mouse is held, with reduced sensitivity', () => {
    const { doc, target, input } = setup();
    doc.dispatchEvent(mouse('mousedown', { button: 2 }));
    expect(input.state.aiming).toBe(false); // not locked yet
    target.dispatchEvent(new Event('click'));
    doc.dispatchEvent(mouse('mousedown', { button: 0 }));
    expect(input.state.aiming).toBe(false);
    doc.dispatchEvent(mouse('mousedown', { button: 2 }));
    expect(input.state.aiming).toBe(true);
    doc.dispatchEvent(mouse('mousemove', { movementX: 100, movementY: 0 }));
    expect(input.state.look.yaw).toBeCloseTo(-0.2 * AIM_SENSITIVITY_SCALE);
    expect(input.sample(1).buttons & INPUT_BUTTON.AIM).toBeTruthy();
    doc.dispatchEvent(mouse('mouseup', { button: 2 }));
    expect(input.state.aiming).toBe(false);
  });

  it('builds input commands from held keys', () => {
    const { doc, target, input } = setup();
    target.dispatchEvent(new Event('click'));
    for (const code of ['KeyW', 'KeyD', 'ShiftLeft', 'Space', 'KeyC', 'KeyE', 'KeyF'])
      doc.dispatchEvent(key('keydown', code));
    doc.dispatchEvent(key('keydown', 'KeyZ'));
    const a = input.sample(7);
    expect(a).toMatchObject({ seq: 1, tick: 7, moveX: 1, moveY: 1 });
    for (const b of ['JUMP', 'SPRINT', 'CROUCH', 'INTERACT', 'FLASHLIGHT'] as const) {
      expect(a.buttons & INPUT_BUTTON[b]).toBeTruthy();
    }
    doc.dispatchEvent(key('keyup', 'KeyW'));
    doc.dispatchEvent(key('keydown', 'KeyS'));
    doc.dispatchEvent(key('keydown', 'KeyA'));
    const b = input.sample(8);
    expect(b).toMatchObject({ seq: 2, moveX: 0, moveY: -1 });
  });

  it('sends combat buttons, and a click shorter than a tick still reaches the next command', () => {
    const { doc, target, input } = setup();
    doc.dispatchEvent(mouse('mousedown', { button: 0 }));
    expect(input.sample(1).buttons).toBe(0); // not locked: the click only locks the pointer
    target.dispatchEvent(new Event('click'));
    doc.dispatchEvent(mouse('mousedown', { button: 0 }));
    doc.dispatchEvent(mouse('mouseup', { button: 0 }));
    doc.dispatchEvent(key('keydown', 'KeyX'));
    doc.dispatchEvent(key('keyup', 'KeyX'));
    doc.dispatchEvent(key('keydown', 'KeyQ'));
    const a = input.sample(2).buttons;
    expect(a & INPUT_BUTTON.ATTACK_LIGHT).toBeTruthy();
    expect(a & INPUT_BUTTON.DODGE).toBeTruthy();
    expect(a & INPUT_BUTTON.BLOCK).toBeTruthy();
    // Latched presses go out once; a held block stays held.
    expect(input.sample(3).buttons).toBe(INPUT_BUTTON.BLOCK);
    doc.dispatchEvent(key('keyup', 'KeyQ'));
    doc.dispatchEvent(mouse('mousedown', { button: 1 }));
    doc.dispatchEvent(key('keydown', 'KeyR'));
    expect(input.sample(4).buttons).toBe(INPUT_BUTTON.ATTACK_HEAVY);
  });

  it('swaps shoulder once per key press', () => {
    const { doc, target, input } = setup();
    target.dispatchEvent(new Event('click'));
    doc.dispatchEvent(key('keydown', 'KeyV'));
    doc.dispatchEvent(key('keydown', 'KeyV')); // auto-repeat
    expect(input.state.shoulder).toBe(-1);
    doc.dispatchEvent(key('keyup', 'KeyV'));
    doc.dispatchEvent(key('keydown', 'KeyV'));
    expect(input.state.shoulder).toBe(1);
  });

  it('releases keys and aim when the lock is lost or the window blurs', () => {
    const { doc, target, input } = setup();
    target.dispatchEvent(new Event('click'));
    doc.dispatchEvent(key('keydown', 'KeyW'));
    doc.dispatchEvent(mouse('mousedown', { button: 2 }));
    doc.defaultView.dispatchEvent(new Event('blur'));
    expect(input.move.y).toBe(0);
    expect(input.state.aiming).toBe(false);
    doc.dispatchEvent(key('keydown', 'KeyW'));
    doc.pointerLockElement = null;
    doc.dispatchEvent(new Event('pointerlockchange'));
    expect(input.state.locked).toBe(false);
    expect(input.move.y).toBe(0);
    doc.dispatchEvent(key('keydown', 'KeyW'));
    expect(input.move.y).toBe(0); // ignored while unlocked
  });

  it('holds keys already down when the lock arrives, but fires no early press (#299)', () => {
    const { doc, target, input } = setup();
    // Block, forward and interact go down before the click that locks the pointer.
    for (const code of ['KeyQ', 'KeyW', 'KeyE', 'KeyV']) doc.dispatchEvent(key('keydown', code));
    expect(input.sample(1).buttons).toBe(0);
    target.dispatchEvent(new Event('click'));
    const cmd = input.sample(2);
    expect(cmd.buttons & INPUT_BUTTON.BLOCK).toBeTruthy();
    expect(cmd.moveY).toBe(1);
    // A press meant for the menu, not the game, does not fire late; nor does the shoulder swap.
    expect(cmd.buttons & INPUT_BUTTON.INTERACT).toBe(0);
    expect(input.state.shoulder).toBe(1);
    // Let go: released as usual.
    doc.dispatchEvent(key('keyup', 'KeyQ'));
    expect(input.sample(3).buttons & INPUT_BUTTON.BLOCK).toBe(0);
    // A key released before the lock is not held; nor is anything after the window lost focus.
    doc.pointerLockElement = null;
    doc.dispatchEvent(new Event('pointerlockchange'));
    doc.dispatchEvent(key('keyup', 'KeyW'));
    doc.dispatchEvent(key('keydown', 'KeyC'));
    doc.defaultView.dispatchEvent(new Event('blur'));
    target.dispatchEvent(new Event('click'));
    const after = input.sample(4);
    expect(after.moveY).toBe(0);
    expect(after.buttons & INPUT_BUTTON.CROUCH).toBe(0);
  });

  it('suppresses the context menu and cleans up on dispose', () => {
    const { doc, target, input } = setup();
    const e = new Event('contextmenu', { cancelable: true });
    target.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    target.dispatchEvent(new Event('click'));
    input.dispose();
    expect(doc.exitPointerLock).toHaveBeenCalled();
    doc.dispatchEvent(mouse('mousemove', { movementX: 100, movementY: 0 }));
    expect(input.state.look.yaw).toBeCloseTo(0);
  });
});

describe('the look up is limited, and level on waking (#393)', () => {
  it('never above LOOK_UP_MAX up, by mouse or by thumb; down as far as the protocol allows', () => {
    expect(LOOK_UP_MAX).toBeCloseTo((35 * Math.PI) / 180);
    expect(applyMouseDelta({ yaw: 0, pitch: 0 }, 0, 1e6, settings).pitch).toBe(-MAX_PITCH);
    const look = { yaw: 0, pitch: 0 };
    applyTouchLook(look, 0, -1e6, 0.01, false);
    expect(look.pitch).toBe(LOOK_UP_MAX);
  });
});
