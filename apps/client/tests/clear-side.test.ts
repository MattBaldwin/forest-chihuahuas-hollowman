import { describe, expect, it } from 'vitest';
import { type CameraInput, ThirdPersonCamera } from '../src/camera/third-person-camera';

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
  const path: { x: number; hidden: number; yaw: number }[] = [];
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
    path.push({ x: eye.x, hidden, yaw: cam.camera.rotation.y });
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
});
