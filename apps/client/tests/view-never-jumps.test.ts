import { describe, expect, it } from 'vitest';
import { FightFraming, type FramingView } from '../src/camera/fight-framing';
import { type CameraInput, ThirdPersonCamera } from '../src/camera/third-person-camera';
import { ASSIST_CAMERA_FOLLOW, PlayerInput } from '../src/input/player-input';
import { TICK_MS } from '@fch/protocol';

/*
 * Every press of ATTACK turned the view a third of the way to whom it went to, in the one picture of
 * the press (#372): up to 13.5° in the reviewed films, at each blow of a chain. Varied fights here:
 * one to three round the player, who strikes at one and another at any pace, the phone both ways.
 */
const DEG = Math.PI / 180;
/** In a fight on the spot the view turns no further than this in a picture (degrees, 30 a second)… */
const MOST = 1.6;
/** …and never sets off or stops at once: from one picture to the next no more than this much faster. */
const MORE = 0.45;

const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};

/** A touch player's input; `to()`: the look at whom the next blow goes to (rad). */
function touch(to: () => number): PlayerInput {
  const doc = Object.assign(new EventTarget(), { pointerLockElement: null });
  const target = Object.assign(new EventTarget(), { ownerDocument: doc });
  return new PlayerInput(
    target as unknown as HTMLElement,
    () => ({ mouseSensitivity: 2.2, invertY: false }),
    () => {},
    { meleeAssist: to, touchLookSensitivity: () => 1, swingAhead: () => false },
  );
}

function fight(seed: number, aspect: number, fps: number) {
  const r = random(seed);
  const foes = Array.from({ length: 1 + (seed % 3) }, (_, k) => {
    // Where they show upright: whoever is outside the picture is brought into it (`fight-framing`).
    const a = (k === 0 ? 14 : 100) * DEG * (2 * r() - 1);
    const far = 1.1 + 0.8 * r();
    return { x: far * Math.sin(a), y: 0, z: -far * Math.cos(a) };
  });
  let at = 0;
  const input = touch(() => Math.atan2(-foes[at]!.x, -foes[at]!.z));
  const framing = new FightFraming();
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  const view: FramingView = { depth: 3, side: 0, halfWidth: 0.3, lens: 0, buttons: 1, clear: 0.3 };
  const focus = { x: 0, y: 0, z: 0 };
  const seen: CameraInput = { focus, yaw: 0, pitch: 0, aiming: false, side: 1, fighting: true };
  const turns: number[] = [];
  const presses: number[] = [];
  const leans: number[] = [];
  let next = 0.4;
  let swings = -1;
  let ticks = 0;
  for (let i = 0; i < 6 * fps; i++) {
    const t = i / fps;
    if (t >= next) {
      at = Math.floor(r() * foes.length);
      input.touchAction('attackLight', true);
      input.touchAction('attackLight', false);
      presses.push(i);
      swings = t + 0.55;
      next = t + (r() < 0.3 ? 1.2 : 0.35 + 0.15 * r());
    }
    const before = input.state.look.yaw;
    while (ticks * TICK_MS <= t * 1000) input.sample(++ticks);
    // As the scene does it, frame by frame.
    framing.watch(false, t < swings, 0);
    framing.group.begin(1 / fps);
    foes.forEach((f, k) => framing.group.see(k + 1, f, 1.75, k === at, false));
    const lean = input.takeLean();
    leans.push(lean);
    framing.lean(lean);
    camera.framing(focus, input.state.look.yaw, view);
    input.turnView(framing.turn(view, input.state.look.yaw, focus, 0, 0, foes[at]!, 1 / fps));
    seen.yaw = input.state.look.yaw;
    seen.foe = foes[at]!;
    camera.update(seen, 1 / fps);
    turns.push(((input.state.look.yaw - before) / DEG) * (fps / 30));
  }
  input.dispose();
  return { turns, presses, foes: foes.length, leans };
}

describe.each([
  ['upright', 390 / 844],
  ['sideways', 844 / 390],
] as const)('the view in a fight on the spot, the phone %s', (_, aspect) => {
  it('never jumps as a blow begins, whoever it goes to', () => {
    let followed = 0;
    let leaned = 0;
    for (let seed = 0; seed < 48; seed++)
      for (const fps of [30, 60]) {
        const { turns, leans } = fight(seed, aspect, fps);
        leaned += leans.filter((l) => l !== 0).length;
        let last = 0;
        turns.forEach((by, i) => {
          const where = `fight ${seed}, ${fps} fps, picture ${i}`;
          expect(Math.abs(by), `${where}: turns`).toBeLessThan(MOST);
          expect(Math.abs(by - last) * (fps / 30), `${where}: sets off`).toBeLessThan(MORE);
          last = by;
        });
        if (turns.some((by) => Math.abs(by) > 0.2)) followed++;
      }
    if (ASSIST_CAMERA_FOLLOW > 0) {
      // It still helps: it stands still in some, not in all.
      expect(followed).toBeGreaterThan(20);
    } else {
      // The playable build (#393, the owner: "fluid and not choppy"): a press turns the view by
      // nothing at once; only the fight's framing brings it round, within the limits above.
      expect(leaned).toBe(0);
    }
  });

  it('follows the first blow of a chain, and not from blow to blow', () => {
    for (let seed = 0; seed < 48; seed += 3) {
      const { turns, presses, foes } = fight(seed, aspect, 30);
      expect(foes).toBe(1);
      presses.forEach((p, k) => {
        // Pressed while the last blow still swings: the same chain.
        if (k === 0 || p - presses[k - 1]! > 0.5 * 30) return;
        const chained = k > 1 && p - presses[k - 2]! < 0.9 * 30;
        if (!chained) return;
        for (let i = p + 1; i < Math.min(turns.length, p + 9); i++)
          expect(Math.abs(turns[i]!), `fight ${seed}, blow ${k}, picture ${i}`).toBeLessThan(0.1);
      });
    }
  });
});
