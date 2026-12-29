import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FightFraming, type FramingView } from '../src/camera/fight-framing';
import { GroupLook, NO_RETURN } from '../src/camera/group-look';
import { type CameraInput, ThirdPersonCamera } from '../src/camera/third-person-camera';

/*
 * Several round the player on an upright phone (#372): the view weighs all of them. In a reviewed film
 * it turned 70° after the one struck, and brought a giant round in front of the lens.
 */
type Spot = readonly [right: number, ahead: number];
const GIANT = 2.6;
const DEG = Math.PI / 180;

/** A fight round a standing player who strikes at the one at `struck(t)`; `strikes(t)`: who strikes. */
function film(
  spots: readonly Spot[],
  seconds: number,
  struck: (t: number) => number,
  strikes: (t: number) => number,
) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(390 / 844);
  const framing = new FightFraming();
  const view: FramingView = { depth: 3, side: 0, halfWidth: 0.3, lens: 0, buttons: 1, clear: 0.3 };
  const at = spots.map(([x, a]) => ({ x, y: 0, z: -a }));
  const focus = { x: 0, y: 0, z: 0 };
  const input: CameraInput = { focus, yaw: 0, pitch: 0, aiming: false, side: 1, fighting: true };
  const frames: { t: number; yaw: number; before: number }[] = [];
  let yaw = 0;
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60;
    const { group } = framing;
    framing.watch(false, true, 0);
    group.begin(1 / 60);
    for (let k = 0; k < at.length; k++)
      group.see(k + 1, at[k]!, GIANT, k === struck(t), k === strikes(t));
    input.foe = at[struck(t)]!;
    input.foeTall = GIANT;
    cam.framing(focus, yaw, view);
    yaw += framing.turn(view, yaw, focus, 0, 0, at[struck(t)]!, 1 / 60);
    input.yaw = yaw;
    const eye = cam.update(input, 1 / 60);
    // How near anyone between them comes to the line from the lens to the player (m; 9: nobody is).
    const far = Math.hypot(eye.x, eye.z);
    let before = 9;
    for (const a of at) {
      const along = (a.x * eye.x + a.z * eye.z) / far;
      const off = Math.abs(a.x * eye.z - a.z * eye.x) / far;
      if (along > 0.35 && along < far) before = Math.min(before, off);
    }
    frames.push({ t, yaw, before });
  }
  return frames;
}

describe('the view with several round the player, upright', () => {
  it('does not bring one round in front of the lens as they strike another', () => {
    for (const side of [1, -1]) {
      const frames = film(
        [
          [0, 2],
          [1.6 * side, 0.2],
          [-1.6 * side, 0.2],
        ],
        5,
        () => 1,
        () => 1,
      );
      for (const f of frames) expect(f.before, `${side}, at ${f.t}`).toBeGreaterThan(0.6);
      expect(Math.abs(frames.at(-1)!.yaw)).toBeLessThan(40 * DEG);
    }
  });

  it('does not turn there and back within a second as they strike in turns', () => {
    const frames = film(
      [
        [0, 2],
        [1.6, 0.2],
        [-1.6, 0.2],
      ],
      12,
      (t) => (t % 2 < 1 ? 1 : 2),
      (t) => (t % 1.4 < 0.7 ? 2 : 1),
    );
    let way = 0;
    let moved = -9;
    for (let i = 1; i < frames.length; i++) {
      const step = frames[i]!.yaw - frames[i - 1]!.yaw;
      // Never faster than it turned to one they strike.
      expect(Math.abs(step) * 60).toBeLessThan(75 * DEG);
      if (Math.abs(step) < 1e-4) continue;
      if (way !== 0 && Math.sign(step) !== way)
        expect(frames[i]!.t - moved, `at ${frames[i]!.t}`).toBeGreaterThan(1);
      way = Math.sign(step);
      moved = frames[i]!.t;
    }
    expect(NO_RETURN).toBeGreaterThan(1);
  });

  it('makes room for whoever strikes before whoever is nearest, and stays with them', () => {
    const group = new GroupLook();
    const at = { x: 1, z: 0 };
    const tell = (first: boolean, second: boolean) => {
      group.begin(1 / 60);
      group.see(1, at, GIANT, false, first);
      group.see(2, at, GIANT, false, second);
      return group.goesBefore(2, 1);
    };
    expect(tell(false, false)).toBe(false);
    expect(tell(false, true)).toBe(true);
    expect(tell(true, true)).toBe(true);
    // Once theirs is over and the other's comes, it goes to that one.
    let now = true;
    for (let i = 0; i < 60; i++) now = tell(true, false);
    expect(now).toBe(false);
    // The player's own blow at the second one goes before that, and only while it lasts.
    group.begin(1 / 60);
    group.see(1, at, GIANT, false, true);
    group.see(2, at, GIANT, true, false, true);
    expect(group.goesBefore(2, 1)).toBe(true);
    expect(group.pull(2)).toBeGreaterThan(group.pull(1));
    // Nobody strikes any more: the nearest.
    for (let i = 0; i < 600; i++) now = tell(false, false);
    expect(now).toBe(false);
  });
});

describe('the picture with several to make room for, upright', () => {
  it('does not swing over and back as the second one to be seen changes', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(390 / 844);
    const foe = { x: 0.8, y: 0, z: -0.9 };
    // One comes in at the buttons' side, the other stands at the player's left.
    const others = [
      { x: 0.9, y: 0, z: 0.5 },
      { x: -1.2, y: 0, z: 0.2 },
    ];
    const focus = { x: 0, y: 0, z: 0 };
    const input: CameraInput = { focus, yaw: 0, pitch: 0, aiming: false, side: 1, fighting: true };
    input.foe = foe;
    const at = new Vector3();
    let last = 0;
    let gone = 0;
    for (let i = 0; i < 6 * 60; i++) {
      input.other = others[Math.floor(i / 30) % 2]!;
      cam.update(input, 1 / 60);
      cam.camera.updateMatrixWorld(true);
      const x = at.set(0, 1, 0).project(cam.camera).x;
      if (i > 120) {
        // (In half widths of the picture, a second.)
        expect(Math.abs(x - last) * 60, `picture ${i}`).toBeLessThan(0.4);
        gone += Math.abs(x - last);
      }
      last = x;
    }
    expect(gone, 'to and fro in four seconds').toBeLessThan(0.9);
  });
});
