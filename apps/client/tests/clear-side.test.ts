import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { type CameraInput, THUMBS, ThirdPersonCamera } from '../src/camera/third-person-camera';

/* The camera steps aside before somebody hides the player, and never turns for it (#372). */

type Spot = readonly [right: number, ahead: number];
const HALF = 0.36;
const TALL = 2.2;

/** A fight with these round a standing player, the first of them the one struck; frame by frame. */
function film(aspect: number, spots: readonly Spot[], seconds = 3, side: 1 | -1 = 1) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(aspect);
  const at = spots.map(([x, a]) => ({ x, y: 1.4, z: -a }));
  const input: CameraInput = {
    focus: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    aiming: false,
    side,
    fighting: true,
    foe: null,
  };
  for (let i = 0; i < 120; i++) cam.update(input, 1 / 60);
  const path: { x: number; z: number; hidden: number; yaw: number }[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    const eye = cam.update(input, 1 / 60);
    cam.clear.from(input.focus, cam.camera.rotation.y, side);
    for (const a of at) cam.clear.add(a, TALL, HALF);
    cam.clear.settle(eye, 0, true, 1 / 60);
    // How far (m) the worst of them reaches over the line to the player's middle.
    const hidden = Math.max(
      ...at.map((a) => {
        const along = (eye.z - a.z) / eye.z;
        if (along <= 0.05 || along >= 0.98) return -1;
        return HALF - Math.abs(a.x - eye.x * (1 - along));
      }),
    );
    path.push({ x: eye.x, z: eye.z, hidden, yaw: cam.camera.rotation.y });
  }
  return path;
}

describe.each([
  ['upright', 390 / 844],
  ['sideways', 844 / 390],
])('the camera steps aside, the phone %s', (_, aspect) => {
  it('for whoever stands at the shoulder it looks over', () => {
    for (const side of [1, -1] as const)
      for (const right of [0.4, 0.7, 1, 1.3])
        for (const behind of [0.4, 0.8, 1.2]) {
          // (Nearer they stand in the player: the opening is for that.)
          if (Math.hypot(right, behind) < 0.7) continue;
          const spots: Spot[] = [
            [0, 1.4],
            [right * side, -behind],
          ];
          const path = film(aspect, spots, 3, side);
          expect.soft(path.at(-1)!.hidden, `${side}: ${right}, ${behind}`).toBeLessThan(-0.1);
          for (const f of path) expect(f.yaw).toBe(0);
        }
  });

  it('out over its shoulder, for whom they strike behind their back', () => {
    // How far off the middle of the player the look at them goes by (m).
    const past = (path: { x: number; z: number }[], i: number, right: number) => {
      const { x, z } = path.at(i)!;
      return Math.abs(x + ((right - x) * z) / (z + 0.9));
    };
    for (const right of [-0.6, -0.5]) {
      const path = film(aspect, [[right, 0.9]]);
      const goes = path.at(-1)!.x - path[0]!.x;
      for (const f of path) expect(f.yaw).toBe(0);
      expect(past(path, 0, right), `${right}: hidden at first`).toBeLessThan(0.2);
      // Upright a metre is a third of the picture, and it sees over the player: it swings nowhere.
      if (aspect < 1) {
        expect(Math.abs(goes)).toBeLessThan(0.8);
        continue;
      }
      expect(past(path, -1, right) - past(path, 0, right), `${right}: comes free`).toBeGreaterThan(
        0.2,
      );
      expect(goes).toBeGreaterThan(0.5);
      expect(goes).toBeLessThan(1.3);
    }
  });

  it('and stays between two, one at each shoulder', () => {
    const path = film(aspect, [
      [0, 1.4],
      [1.2, -0.6],
      [-1.2, -0.6],
    ]);
    expect(path.at(-1)!.hidden).toBeLessThan(-0.1);
  });

  it('within half a second, gently, and without going to and fro', () => {
    const path = film(aspect, [
      [0, 1.4],
      [0.9, -0.8],
    ]);
    expect(path[36]!.hidden).toBeLessThan(0.05);
    const steps = path.slice(1).map((f, i) => f.x - path[i]!.x);
    for (let i = 1; i < steps.length; i++)
      expect(Math.abs(steps[i]! - steps[i - 1]!)).toBeLessThan(0.02);
    let turns = 0;
    for (let i = 1; i < steps.length; i++) if (steps[i]! * steps[i - 1]! < -1e-7) turns++;
    expect(turns).toBeLessThanOrEqual(1);
  });

  it('for nobody who hides nothing: it keeps its place', () => {
    const alone = film(aspect, [[0, 1.4]]).at(-1)!.x;
    for (const spot of [
      [-1.4, -0.4],
      [1.5, 1.2],
      [0.2, 2],
    ] as Spot[])
      expect(film(aspect, [[0, 1.4], spot]).at(-1)!.x).toBeCloseTo(alone, 1);
  });

  it('not to and fro while two at its shoulders strike in turns', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(aspect);
    const input: CameraInput = {
      focus: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      aiming: false,
      side: 1,
      fighting: true,
      foe: null,
    };
    for (let i = 0; i < 120; i++) cam.update(input, 1 / 60);
    const xs: number[] = [];
    // Each bends over the player for as long as a blow takes, 0.8 s, and stands back for the other's.
    for (let i = 0; i < 12 * 60; i++) {
      const eye = cam.update(input, 1 / 60);
      cam.clear.from(input.focus, cam.camera.rotation.y, 1);
      const bends = Math.sin((Math.PI * i) / 48);
      const spot = (right: number, by: number) => ({
        x: right * (1 - 0.45 * by),
        y: 1.4,
        z: 0.7 * (1 - 0.3 * by),
      });
      cam.clear.add({ x: 0, y: 1.4, z: -1.4 }, TALL, HALF);
      cam.clear.add(spot(1.4, Math.max(0, bends)), TALL, HALF);
      cam.clear.add(spot(-1.4, Math.max(0, -bends)), TALL, HALF);
      cam.clear.settle(eye, 0, true, 1 / 60);
      xs.push(eye.x);
      // The view does not turn: the stick, and whom a blow goes to, are as they were.
      expect(cam.camera.rotation.y).toBe(0);
    }
    // How often it turns back by more than a hand's breadth.
    let turns = 0;
    let way = 0;
    let from = xs[0]!;
    for (const x of xs) {
      if (Math.abs(x - from) > 0.1 && Math.sign(x - from) !== way) {
        if (way !== 0) turns++;
        way = Math.sign(x - from);
      }
      if (Math.sign(x - from) === way) from = x;
    }
    expect(turns).toBeLessThanOrEqual(1);
  });

  it('with the player clear of the buttons, and the head of whom they strike in the picture', () => {
    const phone = aspect < 1 ? 'upright' : 'sideways';
    const { column, columnTop, low: inner, lowTop } = THUMBS[phone];
    const p = new Vector3();
    for (const foe of [
      [0, 1.4],
      [0.8, 1.1],
      [-0.8, 1.1],
      [1.3, 0.3],
      [-1.3, 0.3],
    ] as Spot[])
      for (const other of [
        [1.2, -0.7],
        [0.7, -1],
        [-1.2, -0.7],
      ] as Spot[]) {
        const cam = new ThirdPersonCamera();
        cam.setAspect(aspect);
        const at = ([x, a]: Spot) => ({ x, y: 0, z: -a });
        const input: CameraInput = {
          focus: { x: 0, y: 0, z: 0 },
          yaw: 0,
          pitch: 0,
          aiming: false,
          side: 1,
          fighting: true,
          foe: at(foe),
          other: at(other),
          foeTall: TALL,
          otherTall: TALL,
        };
        for (let i = 0; i < 300; i++) {
          const eye = cam.update(input, 1 / 60);
          cam.clear.from(input.focus, 0, 1);
          for (const o of [foe, other]) cam.clear.add({ ...at(o), y: 1.4 }, TALL, HALF);
          cam.clear.settle(eye, 0, true, 1 / 60);
        }
        cam.camera.updateMatrixWorld(true);
        const on = (x: number, y: number, a: number) => p.set(x, y, -a).project(cam.camera).clone();
        const where = `foe ${foe}, other ${other}`;
        const right = on(0.28, 1, 0).x;
        const low = on(0, 0.45, 0).y;
        expect
          .soft(right < column + 0.03 || low > columnTop - 0.01, `${where}: the column of buttons`)
          .toBe(true);
        expect
          .soft(right < inner + 0.03 || low > lowTop - 0.01, `${where}: the lower buttons`)
          .toBe(true);
        const head = on(foe[0], TALL, foe[1]);
        expect.soft(head.y, `${where}: head`).toBeLessThan(1);
        expect.soft(Math.abs(head.x), `${where}: head`).toBeLessThan(1);
      }
  });

  it('for one who lies on the ground, and whoever stands over them', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(aspect);
    const input: CameraInput = {
      focus: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: -0.3,
      aiming: false,
      side: 1,
    };
    const foe = { x: 0.3, y: 1.4, z: 1.1 };
    let eye = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 180; i++) {
      eye = cam.update(input, 1 / 60);
      cam.clear.from(input.focus, 0, 1, true);
      cam.clear.add(foe, TALL, HALF);
      cam.clear.settle(eye, 0, true, 1 / 60);
    }
    const line = eye.x * (foe.z / eye.z);
    // Their middle shows, and a trunk's half breadth beside it.
    expect(Math.abs(foe.x - line)).toBeGreaterThan(HALF + 0.22);
  });
});
