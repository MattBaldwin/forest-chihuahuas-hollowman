import { LOOK_UP_MAX } from '../src/input/look';
import { INPUT_BUTTON, MAX_PITCH, type EntityState } from '@fch/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerInput } from '../src/input/player-input';
import { meleeAssistYaw, yawToward } from '../src/input/touch/aim-assist';
import { touchSink } from '../src/input/touch/touch-bridge';
import { TouchController, type TouchButtonSpec } from '../src/input/touch/touch-controller';
import {
  applyTouchLook,
  setReticleFriction,
  TOUCH_LOOK_RADIANS_PER_PT,
} from '../src/input/touch/touch-look';
import { modeForPointer } from '../src/input/touch/input-mode';
import {
  buttonVisible,
  clampStick,
  interactQuiet,
  inStickZone,
  orientationOf,
  placeButtons,
  TOUCH_BUTTONS,
  TOUCH_LAYOUTS,
  type Orientation,
  type Viewport,
} from '../src/input/touch/touch-layout';
import { parseTouchSettings, DEFAULT_TOUCH_SETTINGS } from '../src/input/touch/touch-settings';
import { VirtualStick } from '../src/input/touch/virtual-stick';
import { touchControlsShown } from '../src/ui/touch/TouchControls';

class FakeDoc extends EventTarget {
  pointerLockElement: unknown = null;
  defaultView = new EventTarget();
  exitPointerLock = vi.fn();
}

/** A real `PlayerInput` (the game's), never pointer-locked: a phone has no pointer lock. */
function gameInput(
  opts: { assist?: (yaw: number) => number; invertY?: boolean; swingAhead?: () => boolean } = {},
) {
  const doc = new FakeDoc();
  const target = Object.assign(new EventTarget(), { ownerDocument: doc });
  return new PlayerInput(
    target as unknown as HTMLElement,
    () => ({ mouseSensitivity: 2.2, invertY: opts.invertY ?? false }),
    () => {},
    {
      meleeAssist: opts.assist ?? (() => Number.NaN),
      touchLookSensitivity: () => 1,
      swingAhead: opts.swingAhead ?? (() => false),
    },
  );
}

const IPHONE_13: Record<Orientation, Viewport> = {
  PORTRAIT: { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
  LANDSCAPE: { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
};

const spec = (id: string): TouchButtonSpec => {
  const d = TOUCH_BUTTONS.find((b) => b.id === id)!;
  return { behavior: d.behavior, look: d.look };
};

/** A controller on the portrait layout, writing to the active sink (the game input). */
function controller(orientation: Orientation = 'PORTRAIT', mirror = false) {
  const layout = TOUCH_LAYOUTS[orientation];
  const vp = IPHONE_13[orientation];
  const channel = { on: false };
  const c = new TouchController({
    sink: touchSink,
    inStickZone: (x, y) => inStickZone(layout, vp, mirror, x, y),
    clampStickOrigin: (x, y, out) => clampStick(layout, vp, x, y, out),
    isChanneling: () => channel.on,
  });
  return { c, layout, vp, channel };
}

let input: PlayerInput;
beforeEach(() => {
  input = gameInput();
});
afterEach(() => {
  input.dispose();
  vi.useRealTimers();
  setReticleFriction(null);
});

describe('VirtualStick (#219)', () => {
  it('reads zero inside the dead zone and analogue speed beyond it', () => {
    const s = new VirtualStick({ radius: 50, deadZone: 0.1, sprintAt: 1.3, followAt: 1.6 });
    s.start(100, 100);
    s.move(103, 100);
    expect(s.x).toBe(0);
    expect(s.y).toBe(0);
    s.move(100, 75); // half way up
    expect(s.x).toBeCloseTo(0);
    expect(s.y).toBeCloseTo((0.5 - 0.1) / 0.9);
    s.move(150, 100); // full right
    expect(s.x).toBeCloseTo(1);
    expect(s.sprint).toBe(false);
  });

  it('clamps the knob to the rim, sprints past it going forward, and follows a far thumb', () => {
    const s = new VirtualStick({ radius: 50, deadZone: 0.1, sprintAt: 1.3, followAt: 1.6 });
    s.start(100, 300);
    s.move(100, 230); // 1.4 × radius up
    expect(s.y).toBeCloseTo(1);
    expect(s.knobY).toBeCloseTo(250);
    expect(s.sprint).toBe(true);
    s.move(100, 370); // backwards past the rim: no sprint (the sim sprints forward only)
    expect(s.sprint).toBe(false);
    s.move(100, 500); // far past: the origin is dragged along
    expect(s.originY).toBeCloseTo(500 - 80);
    s.move(100, 420); // back at the dragged origin: centred
    expect(s.y).toBeCloseTo(0);
    s.end();
    expect(s.active).toBe(false);
    expect(s.x).toBe(0);
  });
});

describe('TouchController: multi-touch pointer simulation (#219)', () => {
  it('moves, looks and presses with three fingers at once, as one input command', () => {
    const { c } = controller();
    // Finger 1: the stick, bottom-left. Finger 2: look, top-right. Finger 3: jump.
    expect(c.down(1, 100, 700)).toBe('STICK');
    expect(c.down(2, 300, 300)).toBe('LOOK');
    expect(c.down(3, 320, 600, spec('jump'), 'jump')).toBe('BUTTON');
    expect(c.activeFingers).toBe(3);
    c.move(1, 100, 640); // push up: forward
    c.move(2, 260, 300); // drag left 40 px: turn left
    const cmd = input.sample(1);
    expect(cmd.moveY).toBeGreaterThan(0.8);
    expect(Math.abs(cmd.moveX)).toBeLessThan(0.05);
    expect(cmd.yaw).toBeCloseTo(40 * TOUCH_LOOK_RADIANS_PER_PT);
    expect(cmd.buttons & INPUT_BUTTON.JUMP).toBeTruthy();
    // The jump was a press: the next command no longer carries it, the stick still does.
    c.up(3);
    const next = input.sample(2);
    expect(next.buttons & INPUT_BUTTON.JUMP).toBe(0);
    expect(next.moveY).toBeGreaterThan(0.8);
    c.up(1);
    expect(input.sample(3).moveY).toBe(0);
  });

  it('starts only one stick: a second finger in the stick zone looks instead', () => {
    const { c } = controller();
    expect(c.down(1, 100, 700)).toBe('STICK');
    expect(c.down(2, 120, 720)).toBe('LOOK');
    c.up(1);
    expect(c.down(3, 90, 690)).toBe('STICK');
  });

  it('keeps a new stick clear of the screen edge (iOS back swipe) and the safe area', () => {
    const { c, vp, layout } = controller();
    c.down(1, 2, vp.height - 5);
    expect(c.stick.originX).toBe(layout.stickInset);
    expect(c.stick.originY).toBe(vp.height - vp.safe.bottom - layout.stickInset);
    // The landing point reads as centred: touching at the edge does not move the player.
    expect(input.sample(1).moveX).toBe(0);
    c.move(1, 2, vp.height - 5 - 40);
    expect(input.sample(2).moveY).toBeGreaterThan(0.5);
  });

  it('sprints when the stick is pushed past its rim', () => {
    const { c } = controller();
    c.down(1, 100, 700);
    c.move(1, 100, 700 - 56 * 1.45);
    expect(input.sample(1).buttons & INPUT_BUTTON.SPRINT).toBeTruthy();
    c.move(1, 100, 680);
    expect(input.sample(2).buttons & INPUT_BUTTON.SPRINT).toBe(0);
  });

  it('attack: a tap is a light attack on release, a hold is a heavy attack', () => {
    vi.useFakeTimers();
    const { c } = controller();
    c.down(5, 330, 700, spec('attack'), 'attack');
    expect(input.sample(1).buttons & INPUT_BUTTON.ATTACK_LIGHT).toBe(0);
    c.up(5);
    const tap = input.sample(2);
    expect(tap.buttons & INPUT_BUTTON.ATTACK_LIGHT).toBeTruthy();
    expect(tap.buttons & INPUT_BUTTON.ATTACK_HEAVY).toBe(0);

    c.down(6, 330, 700, spec('attack'), 'attack');
    vi.advanceTimersByTime(400);
    const held = input.sample(3);
    expect(held.buttons & INPUT_BUTTON.ATTACK_HEAVY).toBeTruthy();
    c.up(6);
    expect(input.sample(4).buttons & INPUT_BUTTON.ATTACK_LIGHT).toBe(0);
  });

  it('attack: a tap whose lift a slow frame held up is still a tap, and a hold a hold', () => {
    vi.useFakeTimers();
    const { c } = controller();
    const t = performance.now();
    // At 4 fps: handled 480 ms after the finger landed, and its lift as long after that.
    vi.advanceTimersByTime(480);
    c.down(5, 330, 700, spec('attack'), 'attack', t);
    vi.advanceTimersByTime(490);
    c.up(5);
    expect(input.sample(1).buttons).toBe(INPUT_BUTTON.ATTACK_LIGHT);
    expect(input.sample(2).buttons).toBe(0);
    // Really held, it is a heavy attack all the same, a little later than on time.
    c.down(7, 330, 700, spec('attack'), 'attack', performance.now() - 480);
    vi.advanceTimersByTime(1100);
    expect(input.sample(3).buttons).toBe(INPUT_BUTTON.ATTACK_HEAVY);
    c.up(7);
    expect(input.sample(4).buttons).toBe(0);
  });

  it.each([
    ['attack', INPUT_BUTTON.ATTACK_LIGHT],
    ['dodge', INPUT_BUTTON.DODGE],
    ['jump', INPUT_BUTTON.JUMP],
    ['block', INPUT_BUTTON.BLOCK],
    ['interact', INPUT_BUTTON.INTERACT],
  ] as const)('%s: a tap within one frame is one press, and two are two', (id, button) => {
    const { c } = controller();
    const tap = () => {
      c.down(3, 330, 700, spec(id), id);
      c.up(3);
    };
    const down = (tick: number) => (input.sample(tick).buttons & button) !== 0;
    tap();
    expect([1, 2, 3].map(down)).toEqual([true, false, false]);
    tap();
    tap();
    expect([4, 5, 6, 7, 8].map(down)).toEqual([true, false, true, false, false]);
  });

  it('a finger on the attack button also turns the camera as it slides', () => {
    const { c } = controller();
    c.down(5, 330, 700, spec('attack'), 'attack');
    c.move(5, 310, 700);
    expect(input.state.look.yaw).toBeCloseTo(20 * TOUCH_LOOK_RADIANS_PER_PT);
  });

  it('interact: a press starts a hands-free channel; lifting never stops it, however long', () => {
    // The supervisor's play of 7: a press longer than 320 ms started a 1.5 s strip and its lift
    // cancelled it, silently. Now no lift sends a second press, a tap or a long hold.
    vi.useFakeTimers();
    const { c, channel } = controller();
    c.down(7, 200, 700, spec('interact'), 'interact');
    expect(input.sample(1).buttons & INPUT_BUTTON.INTERACT).toBeTruthy();
    channel.on = true;
    c.up(7); // a tap: the channel keeps running
    expect(input.sample(2).buttons & INPUT_BUTTON.INTERACT).toBe(0);

    channel.on = false;
    c.down(8, 200, 700, spec('interact'), 'interact');
    expect(input.sample(3).buttons & INPUT_BUTTON.INTERACT).toBeTruthy();
    channel.on = true;
    vi.advanceTimersByTime(500);
    c.up(8); // held: the channel keeps running too
    expect(input.sample(4).buttons & INPUT_BUTTON.INTERACT).toBe(0);
    // A second press stops it (the authority's toggle).
    c.down(11, 200, 700, spec('interact'), 'interact');
    expect(input.sample(5).buttons & INPUT_BUTTON.INTERACT).toBeTruthy();
    c.up(11);
  });

  it('interact: a 600 ms press on STRIP starts the strip and lets it complete', () => {
    vi.useFakeTimers();
    const { c, channel } = controller();
    c.down(9, 200, 700, spec('interact'), 'interact', 1000);
    expect(input.sample(1).buttons & INPUT_BUTTON.INTERACT).toBeTruthy();
    channel.on = true;
    vi.advanceTimersByTime(600);
    // Commands go out all through the press (Use up in them).
    expect(input.sample(2).buttons & INPUT_BUTTON.INTERACT).toBe(0);
    c.up(9, false, 1600);
    // No press on the lift: nothing stops the 1.5 s strip, it runs on to the end.
    for (let t = 3; t < 3 + 30; t++)
      expect(input.sample(t).buttons & INPUT_BUTTON.INTERACT).toBe(0);
    // Slow frames change nothing either: the lift handled a second late is still no press.
    c.down(10, 200, 700, spec('interact'), 'interact', 5000);
    input.sample(40);
    vi.advanceTimersByTime(1000);
    c.up(10, false, 5080);
    expect(input.sample(41).buttons & INPUT_BUTTON.INTERACT).toBe(0);
  });

  it('crouch toggles, block holds, flashlight and dodge press once', () => {
    const { c } = controller();
    c.down(1, 0, 0, spec('crouch'), 'crouch');
    c.up(1);
    expect(input.sample(1).buttons & INPUT_BUTTON.CROUCH).toBeTruthy();
    expect(input.sample(2).buttons & INPUT_BUTTON.CROUCH).toBeTruthy();
    c.down(1, 0, 0, spec('crouch'), 'crouch');
    c.up(1);
    expect(input.sample(3).buttons & INPUT_BUTTON.CROUCH).toBe(0);

    c.down(2, 0, 0, spec('block'), 'block');
    expect(input.sample(4).buttons & INPUT_BUTTON.BLOCK).toBeTruthy();
    expect(input.sample(5).buttons & INPUT_BUTTON.BLOCK).toBeTruthy();
    c.up(2);
    expect(input.sample(6).buttons & INPUT_BUTTON.BLOCK).toBe(0);

    c.down(3, 0, 0, spec('flashlight'), 'flashlight');
    c.down(4, 0, 0, spec('dodge'), 'dodge');
    const both = input.sample(7);
    expect(both.buttons & INPUT_BUTTON.FLASHLIGHT).toBeTruthy();
    expect(both.buttons & INPUT_BUTTON.DODGE).toBeTruthy();
    c.up(3);
    c.up(4);
    expect(input.sample(8).buttons & (INPUT_BUTTON.FLASHLIGHT | INPUT_BUTTON.DODGE)).toBe(0);
  });

  it('a cancelled touch (the system took it) fires no tap and lets go of everything', () => {
    vi.useFakeTimers();
    const { c } = controller();
    c.down(1, 100, 700);
    c.move(1, 100, 640);
    c.down(2, 0, 0, spec('attack'), 'attack');
    c.down(3, 0, 0, spec('block'), 'block');
    c.cancelAll();
    const cmd = input.sample(1);
    expect(cmd.moveY).toBe(0);
    expect(cmd.buttons).toBe(0);
    expect(c.activeFingers).toBe(0);
    expect(c.pressed.size).toBe(0);
  });

  it('hides while chat is open, letting go of a held stick and button (#238)', () => {
    expect(touchControlsShown('TOUCH', false)).toBe(true);
    expect(touchControlsShown('TOUCH', true)).toBe(false);
    expect(touchControlsShown('MOUSE', false)).toBe(false);
    // Hiding unmounts the overlay, which disposes its controller: a thumb on the stick and a
    // finger on Block when the chat opens are let go, not left pushing and blocking.
    const { c } = controller();
    c.down(1, 100, 700);
    c.move(1, 100, 640);
    c.down(2, 0, 0, spec('block'), 'block');
    const held = input.sample(1);
    expect(held.moveY).toBeGreaterThan(0.5);
    expect(held.buttons & INPUT_BUTTON.BLOCK).toBeTruthy();
    c.dispose();
    const after = input.sample(2);
    expect(after.moveX).toBe(0);
    expect(after.moveY).toBe(0);
    expect(after.buttons).toBe(0);
    expect(c.activeFingers).toBe(0);
  });

  it('keys still win over the stick, and the mouse path is unchanged', () => {
    const { c } = controller();
    c.down(1, 100, 700);
    c.move(1, 100, 640);
    expect(input.move.y).toBeGreaterThan(0.8);
    input.dispose();
    // Detached: the controller writes nowhere once the game's input is gone.
    expect(touchSink()).toBeNull();
    c.move(1, 100, 600);
    input = gameInput();
    expect(input.sample(1).moveY).toBe(0);
  });

  it('allocates no finger state while dragging (fixed pool)', () => {
    const { c } = controller();
    c.down(1, 100, 700);
    c.down(2, 300, 300);
    const before = c.activeFingers;
    for (let i = 0; i < 1000; i++) {
      c.move(1, 100, 700 - (i % 60));
      c.move(2, 300 + (i % 40), 300);
    }
    expect(c.activeFingers).toBe(before);
  });
});

describe('touch look (#219)', () => {
  it('turns like the mouse, honours Invert Y and clamps pitch', () => {
    const look = { yaw: 0, pitch: 0 };
    applyTouchLook(look, 100, -40, 0.01, false);
    expect(look.yaw).toBeCloseTo(-1);
    expect(look.pitch).toBeCloseTo(0.4);
    applyTouchLook(look, 0, -40, 0.01, true);
    expect(look.pitch).toBeCloseTo(0);
    applyTouchLook(look, 0, -1e5, 0.01, false);
    // Up only as far as LOOK_UP_MAX (#393); down as far as the protocol allows.
    expect(look.pitch).toBe(LOOK_UP_MAX);
    applyTouchLook(look, 0, 1e5, 0.01, false);
    expect(look.pitch).toBe(-MAX_PITCH);
  });

  it('applies reticle friction from the ranged hook (#41)', () => {
    const { c } = controller();
    setReticleFriction(() => 0.5);
    c.down(2, 300, 300);
    c.move(2, 260, 300);
    expect(input.state.look.yaw).toBeCloseTo(40 * TOUCH_LOOK_RADIANS_PER_PT * 0.5);
  });

  it('inverts Y for touch through the shared setting', () => {
    input.dispose();
    input = gameInput({ invertY: true });
    const { c } = controller();
    c.down(2, 300, 300);
    c.move(2, 300, 260); // drag up
    expect(input.state.look.pitch).toBeLessThan(0);
  });
});

describe('melee aim assist (#219)', () => {
  const enemy = (x: number, z: number, defeated = false): EntityState => ({
    kind: 'ENEMY',
    transform: { x, y: 0, z, yaw: 0 },
    combat: { health: 10, healthMax: 10, action: defeated ? 'DEFEATED' : 'NONE', phase: 'NONE' },
  });

  it('turns toward the best hostile in reach and inside the cone', () => {
    const ents: Record<number, EntityState> = {
      1: { kind: 'PLAYER', transform: { x: 0, y: 0, z: 0, yaw: 0 } },
      2: enemy(0.6, -1.4), // in front, slightly right
      3: enemy(0, 5), // behind and far
      4: { kind: 'CHIHUAHUA', transform: { x: 0, y: 0, z: -1, yaw: 0 } },
    };
    const yaw = meleeAssistYaw(0, 0, 0, ents, 1, 1.6);
    expect(yaw).toBeCloseTo(yawToward(0, 0, 0.6, -1.4));
  });

  it('ignores the defeated, the out-of-reach and anything outside the cone', () => {
    const ents: Record<number, EntityState> = {
      2: enemy(0, -1, true),
      3: enemy(0, -4),
      4: enemy(1.5, 0), // 90° to the right
    };
    expect(meleeAssistYaw(0, 0, 0, ents, null, 1.6)).toBeNaN();
  });

  it('a touch attack carries the assist yaw; the view does not move on the press (#393)', () => {
    input.dispose();
    input = gameInput({ assist: () => 0.4 });
    const { c } = controller();
    c.down(5, 330, 700, spec('attack'), 'attack');
    c.up(5);
    const cmd = input.sample(1);
    // The blow goes to its target…
    expect(cmd.yaw).toBeCloseTo(0.4);
    // …and the view takes no step: the fight's framing turns it smoothly ("fluid, not choppy").
    expect(input.state.look.yaw).toBe(0);
    expect(input.takeLean()).toBe(0);
    // The next command is back on the view.
    expect(input.sample(2).yaw).toBeCloseTo(input.state.look.yaw);
  });

  it('holds the assist yaw until the swing strikes, a pushed stick meaning the same way (#310)', () => {
    input.dispose();
    let ahead = true;
    input = gameInput({ assist: () => 0.8, swingAhead: () => ahead });
    const { c } = controller();
    c.down(5, 330, 700, spec('attack'), 'attack');
    c.up(5);
    input.sample(1);
    const look = input.state.look.yaw;
    input.setTouchMove(0, 1, false);
    const cmd = input.sample(2);
    expect(cmd.yaw).toBeCloseTo(0.8);
    // The camera follows once, not again every tick.
    expect(input.state.look.yaw).toBe(look);
    // Pushed up the screen: still where the camera looks, not where the swing goes.
    const heading = Math.atan2(
      -(-Math.sin(cmd.yaw) * cmd.moveY + Math.cos(cmd.yaw) * cmd.moveX),
      Math.cos(cmd.yaw) * cmd.moveY + Math.sin(cmd.yaw) * cmd.moveX,
    );
    expect(heading).toBeCloseTo(look);
    ahead = false;
    expect(input.sample(3).yaw).toBeCloseTo(look);
  });
});

describe('touch layout (#219)', () => {
  for (const orientation of ['PORTRAIT', 'LANDSCAPE'] as const) {
    it(`${orientation}: every button is ≥ 44 pt, on screen inside the safe area, and none overlap`, () => {
      const vp = IPHONE_13[orientation];
      for (const mirror of [false, true]) {
        const placed = placeButtons(TOUCH_LAYOUTS[orientation], vp, mirror);
        expect(placed).toHaveLength(TOUCH_BUTTONS.length);
        for (const b of placed) {
          expect(b.size).toBeGreaterThanOrEqual(44);
          expect(b.x - b.size / 2).toBeGreaterThanOrEqual(vp.safe.left);
          expect(b.x + b.size / 2).toBeLessThanOrEqual(vp.width - vp.safe.right);
          expect(b.y + b.size / 2).toBeLessThanOrEqual(vp.height - vp.safe.bottom);
          expect(b.y - b.size / 2).toBeGreaterThanOrEqual(vp.safe.top);
        }
        for (let i = 0; i < placed.length; i++) {
          for (let j = i + 1; j < placed.length; j++) {
            const a = placed[i]!;
            const b = placed[j]!;
            const gap = Math.hypot(a.x - b.x, a.y - b.y) - (a.size + b.size) / 2;
            expect(gap, `${a.def.id} / ${b.def.id}`).toBeGreaterThanOrEqual(4);
          }
        }
      }
    });
  }

  it('keeps every button below the HUD top row (pack and menu buttons)', () => {
    // The top row ends about 130 px below the safe area's top in both orientations; keep 20 px clear.
    const TOP_ROW = 150;
    for (const orientation of ['PORTRAIT', 'LANDSCAPE'] as const) {
      const vp = IPHONE_13[orientation];
      for (const b of placeButtons(TOUCH_LAYOUTS[orientation], vp, false)) {
        expect(b.y - b.size / 2, `${orientation} ${b.def.id}`).toBeGreaterThan(
          vp.safe.top + TOP_ROW,
        );
      }
    }
  });

  it("landscape (primary): every ring button is within a right thumb's reach of the corner", () => {
    const vp = IPHONE_13.LANDSCAPE;
    const cornerX = vp.width - vp.safe.right;
    const cornerY = vp.height - vp.safe.bottom;
    for (const swapped of [false, true]) {
      for (const b of placeButtons(TOUCH_LAYOUTS.LANDSCAPE, vp, false, { swapped })) {
        if (b.stickSide) continue; // the left thumb's (touch-round3.test.ts)
        expect(Math.hypot(cornerX - b.x, cornerY - b.y), b.def.id).toBeLessThanOrEqual(240);
      }
    }
  });

  it('landscape (primary): the corner slot hugs the corner, and the ring is a short move from it', () => {
    const vp = IPHONE_13.LANDSCAPE;
    for (const mirror of [false, true]) {
      // #296 round 6: one list armed or not; unarmed, Use has the corner. The inner arc (Dodge,
      // the shared slot, Jump) is a short move from it, the quieter pair just outside.
      const placed = placeButtons(TOUCH_LAYOUTS.LANDSCAPE, vp, mirror, { swapped: true });
      const attack = placed.find((b) => b.def.id === 'interact');
      expect(attack?.corner).toBe(true);
      if (!attack) return;
      // The corner slot's edge is 24 pt inside the safe area's bottom and side (#296 round 3).
      const side = mirror
        ? attack.x - attack.size / 2 - vp.safe.left
        : vp.width - vp.safe.right - (attack.x + attack.size / 2);
      const bottom = vp.height - vp.safe.bottom - (attack.y + attack.size / 2);
      expect(side).toBeGreaterThanOrEqual(24);
      expect(side).toBeLessThanOrEqual(36);
      expect(bottom).toBeGreaterThanOrEqual(24);
      expect(bottom).toBeLessThanOrEqual(36);
      for (const b of placed) {
        if (b === attack || b.stickSide) continue;
        const d = Math.hypot(b.x - attack.x, b.y - attack.y);
        expect(d, b.def.id).toBeLessThanOrEqual(b.secondary ? 146 : 90.01);
      }
    }
  });

  it('a stick started anywhere in its zone keeps clear of every button', () => {
    // The stick's base is centred where the thumb lands (after the clamp). Its worst case is a
    // landing on the zone's inner edge, at any height in the zone.
    const GAP = 8;
    for (const orientation of ['PORTRAIT', 'LANDSCAPE'] as const) {
      const layout = TOUCH_LAYOUTS[orientation];
      const vp = IPHONE_13[orientation];
      const edge = { x: 0, y: 0 };
      for (const mirror of [false, true]) {
        const split = vp.width * layout.stickMaxX;
        const innerX = mirror ? vp.width - split : split;
        for (let y = vp.height * layout.stickMinY; y <= vp.height; y += 4) {
          clampStick(layout, vp, innerX, y, edge);
          for (const b of placeButtons(layout, vp, mirror)) {
            const d = Math.hypot(b.x - edge.x, b.y - edge.y) - b.size / 2 - layout.stickRadius;
            expect(
              d,
              `${orientation} ${mirror ? 'mirrored ' : ''}${b.def.id}`,
            ).toBeGreaterThanOrEqual(GAP);
          }
        }
      }
    }
  });

  it('mirrors for left-handed players', () => {
    const vp = IPHONE_13.PORTRAIT;
    const right = placeButtons(TOUCH_LAYOUTS.PORTRAIT, vp, false);
    const left = placeButtons(TOUCH_LAYOUTS.PORTRAIT, vp, true);
    expect(left[0]!.x).toBeCloseTo(vp.width - right[0]!.x);
    expect(inStickZone(TOUCH_LAYOUTS.PORTRAIT, vp, true, 350, 700)).toBe(true);
    expect(inStickZone(TOUCH_LAYOUTS.PORTRAIT, vp, false, 350, 700)).toBe(false);
  });

  it('picks the orientation from the viewport', () => {
    expect(orientationOf(390, 844)).toBe('PORTRAIT');
    expect(orientationOf(844, 390)).toBe('LANDSCAPE');
  });

  it('shows buttons by context', () => {
    const def = (id: string) => TOUCH_BUTTONS.find((b) => b.id === id)!;
    const calm = { interact: false, armed: false, threat: false };
    // Use is always there (#296 round 3): quiet with nothing in reach, ready with something.
    expect(buttonVisible(def('interact'), calm)).toBe(true);
    expect(interactQuiet(calm)).toBe(true);
    expect(interactQuiet({ ...calm, interact: true })).toBe(false);
    expect(buttonVisible(def('attack'), calm)).toBe(false);
    expect(buttonVisible(def('attack'), { ...calm, armed: true })).toBe(true);
    expect(buttonVisible(def('attack'), { ...calm, threat: true })).toBe(true);
    expect(buttonVisible(def('block'), { ...calm, armed: true })).toBe(false);
    expect(buttonVisible(def('flashlight'), calm)).toBe(true);
    // Down with a teammate up (#42; the supervisor's decision on #397 rule 4): they crawl, and the
    // light stays (it helps them be found). Down alone: no button at all.
    const down = { ...calm, down: true };
    expect(TOUCH_BUTTONS.filter((b) => buttonVisible(b, down)).map((b) => b.id)).toEqual([
      'flashlight',
    ]);
    const alone = { ...down, downAlone: true };
    expect(TOUCH_BUTTONS.filter((b) => buttonVisible(b, alone)).map((b) => b.id)).toEqual([]);
    expect(buttonVisible(def('jump'), calm)).toBe(true);
    expect(buttonVisible(def('crouch'), calm)).toBe(true);
  });
});

describe('touch settings and input mode (#219)', () => {
  it('parses stored settings, clamping and ignoring junk', () => {
    expect(parseTouchSettings(null)).toEqual(DEFAULT_TOUCH_SETTINGS);
    expect(parseTouchSettings('{bad')).toEqual(DEFAULT_TOUCH_SETTINGS);
    const s = parseTouchSettings(
      JSON.stringify({ stickScale: 9, opacity: 'x', lookSensitivity: 0.5, leftHanded: true }),
    );
    expect(s).toEqual({ stickScale: 1.5, opacity: 0.7, lookSensitivity: 0.5, leftHanded: true });
  });

  it('switches to mouse mode only when a mouse moves or clicks', () => {
    expect(modeForPointer('touch', 'pointerdown')).toBe('TOUCH');
    expect(modeForPointer('mouse', 'pointermove', 0, 0)).toBeNull();
    expect(modeForPointer('mouse', 'pointermove', 3, 0)).toBe('MOUSE');
    expect(modeForPointer('mouse', 'pointerdown')).toBe('MOUSE');
  });
});

describe('a finger on the attack button (#310)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());
  const LIGHT = INPUT_BUTTON.ATTACK_LIGHT;

  it('is ready to swing from the first touch, and presses only when it lifts', () => {
    const { c } = controller();
    c.down(5, 320, 600, spec('attack'), 'attack');
    expect(input.pending & LIGHT).toBeTruthy();
    expect(input.sample(1).buttons & LIGHT).toBe(0);
    c.up(5);
    expect(input.sample(2).buttons & LIGHT).toBeTruthy();
    expect(input.pending & LIGHT).toBe(0);
  });

  it('stops being a light once held into a heavy', () => {
    const { c } = controller();
    c.down(5, 320, 600, spec('attack'), 'attack');
    vi.advanceTimersByTime(400);
    expect(input.pending & LIGHT).toBe(0);
    expect(input.sample(1).buttons & INPUT_BUTTON.ATTACK_HEAVY).toBeTruthy();
    c.up(5);
  });

  it('still swings when the finger drifts off the button, with the other thumb on the stick', () => {
    const { c } = controller();
    c.down(1, 100, 700);
    c.move(1, 100, 640);
    c.down(5, 320, 600, spec('attack'), 'attack');
    c.move(5, 290, 560);
    c.move(5, 230, 520);
    expect(input.pending & LIGHT).toBeTruthy();
    c.up(5);
    const cmd = input.sample(1);
    expect(cmd.buttons & LIGHT).toBeTruthy();
    expect(cmd.moveY).toBeGreaterThan(0.8);
  });

  it('gives every tap of two fingers drumming on it a press of its own', () => {
    const { c } = controller();
    let seq = 1;
    let presses = 0;
    let was = false;
    const sample = () => {
      const on = (input.sample(seq++).buttons & LIGHT) !== 0;
      if (on && !was) presses++;
      was = on;
    };
    // The second finger lands before the first lifts, each time; a sample every 50 ms.
    let finger = 5;
    c.down(finger, 320, 600, spec('attack'), 'attack');
    for (let i = 0; i < 3; i++) {
      sample();
      c.down(finger + 1, 330, 610, spec('attack'), 'attack');
      c.up(finger++);
      sample();
      sample();
    }
    c.up(finger);
    sample();
    sample();
    expect(presses).toBe(4);
    expect(input.pending & LIGHT).toBe(0);
  });
});
