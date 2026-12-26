import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type CameraInput, THUMBS, ThirdPersonCamera } from '../src/camera/third-person-camera';

/* The picture makes room for the ones the player fights (#310), and the look never turns for it. */

const PHONES = { upright: 390 / 844, sideways: 844 / 390 } as const;
const p = new Vector3();

/** Someone at (right, ahead) of a standing player, and what the camera makes of it once settled. */
function settled(phone: keyof typeof PHONES, foe: [number, number], other?: [number, number]) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(PHONES[phone]);
  const input: CameraInput = {
    focus: { x: 0, y: 0, z: 0 },
    yaw: 0,
    pitch: 0,
    aiming: false,
    side: 1,
    fighting: true,
    foe: { x: foe[0], y: 0, z: -foe[1] },
    other: other ? { x: other[0], y: 0, z: -other[1] } : null,
    past: foe[1] < 0 ? 1 : 0,
  };
  for (let i = 0; i < 240; i++) cam.update(input, 1 / 60);
  cam.camera.updateMatrixWorld(true);
  const on = (x: number, h: number, ahead: number) => {
    p.set(x, h, -ahead).project(cam.camera);
    return { x: p.x, y: p.y };
  };
  const body = ([right, ahead]: [number, number]) => ({
    left: on(right - 0.28, 1, ahead).x,
    right: on(right + 0.28, 1, ahead).x,
    hair: on(right, 1.8, ahead).y,
    knees: on(right, 0.45, ahead).y,
    chest: on(right, 1.1, ahead).y,
  });
  return { cam, me: body([0, 0]), foe: body(foe), other: other && body(other) };
}

describe.each(['upright', 'sideways'] as const)('room for them, the phone %s', (phone) => {
  const { buttons, buttonsTop } = THUMBS[phone];
  const clear = (b: { left: number; right: number; hair: number; low: number }, who: string) => {
    expect.soft(b.left, `${who}: left edge`).toBeGreaterThan(-0.98);
    expect.soft(b.right, `${who}: right edge`).toBeLessThan(0.98);
    expect.soft(b.hair, `${who}: hair`).toBeLessThan(0.98);
    expect
      .soft(b.right < buttons + 0.03 || b.low > buttonsTop - 0.01, `${who}: the buttons`)
      .toBe(true);
  };

  it('someone behind, or beside, stands whole in the picture and clear of the buttons', () => {
    for (const ahead of [-0.4, -1, -1.4])
      for (const right of [-1.4, -0.7, 0, 0.7, 1.4]) {
        const { foe, cam, me } = settled(phone, [right, ahead]);
        const where = `${right} right, ${ahead} ahead`;
        // Where the player's own place leaves no room, the buttons may cover legs, never head or chest.
        clear({ ...foe, low: foe.chest }, where);
        clear({ ...me, low: me.knees }, `${where}: the player`);
        expect.soft(foe.knees, `${where}: knees`).toBeGreaterThan(phone === 'upright' ? -1 : -1.7);
        expect.soft(cam.boomLength, where).toBeLessThan(phone === 'upright' ? 5.41 : 3.9);
      }
  });

  it('nothing jumps as they are lost from the fight', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(PHONES[phone]);
    const input: CameraInput = {
      focus: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      aiming: false,
      side: 1,
      fighting: true,
      foe: { x: 1, y: 0, z: 1 },
      past: 1,
    };
    let last: { x: number; y: number } | null = null;
    let was = { x: 0, y: 0 };
    for (let i = 0; i < 120; i++) {
      if (i === 60) input.fighting = false;
      if (i === 60) input.past = 0;
      cam.update(input, 1 / 60);
      cam.camera.updateMatrixWorld(true);
      p.set(0, 1, 0).project(cam.camera);
      const step = last ? { x: p.x - last.x, y: p.y - last.y } : { x: 0, y: 0 };
      // Quick is fine; from still to quick in one frame is a jump.
      if (i > 58)
        expect.soft(Math.hypot(step.x - was.x, step.y - was.y), `${i}`).toBeLessThan(0.02);
      was = step;
      last = { x: p.x, y: p.y };
    }
  });

  it('two in front: the second is not under the buttons either', () => {
    for (const side of [1, -1]) {
      const { foe, other } = settled(phone, [-0.5 * side, 1.1], [0.8 * side, 1.2]);
      clear({ ...foe, low: foe.knees }, `${side}: the first`);
      clear({ ...other!, low: other!.knees }, `${side}: the second`);
    }
  });

  it('someone in front brings the camera in, and nobody leaves it at rest', () => {
    const { cam } = settled(phone, [0, 1.4]);
    expect(cam.boomLength).toBeCloseTo(phone === 'upright' ? 3.84 : 2.72, 1);
  });
});
