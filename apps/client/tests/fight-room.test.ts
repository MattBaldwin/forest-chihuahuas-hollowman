import { EnemyType } from '@fch/content';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type CameraInput, THUMBS, ThirdPersonCamera } from '../src/camera/third-person-camera';
import { gameContent } from '../src/content';
import { placeButtons, TOUCH_LAYOUTS } from '../src/input/touch/touch-layout';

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

/** An iPhone's screens: held upright, the same with the browser's bars, and sideways. */
const SCREENS = {
  upright: ['PORTRAIT', { width: 390, height: 844, safe: [47, 0, 34, 0] }],
  'upright, in a browser': ['PORTRAIT', { width: 390, height: 664, safe: [0, 0, 0, 0] }],
  sideways: ['LANDSCAPE', { width: 844, height: 390, safe: [0, 47, 21, 47] }],
} as const;

/** The view of a standing fight once it has settled: `see` gives a point's place in it (NDC). */
function fight(aspect: number, pitch: number, foe: Spot, other: Spot | null, tall?: number) {
  const cam = new ThirdPersonCamera();
  cam.setAspect(aspect);
  const input: CameraInput = {
    ...{ focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch, aiming: false, side: 1, fighting: true },
    ...{ foe, other, foeTall: tall, otherTall: tall },
  };
  for (let i = 0; i < 240; i++) cam.update(input, 1 / 60);
  cam.camera.updateMatrixWorld(true);
  return (x: number, y: number, z: number) => {
    p.set(x, y, z).project(cam.camera);
    return { x: p.x, y: p.y };
  };
}
type Spot = { x: number; y: number; z: number };
const round = (deg: number, far: number): Spot => ({
  x: Math.sin((deg * Math.PI) / 180) * far,
  y: 0,
  z: -Math.cos((deg * Math.PI) / 180) * far,
});
const TALLEST = Math.max(
  ...gameContent()
    .all(EnemyType)
    .map((e) => e.body.height),
);

describe.each(Object.entries(SCREENS))('a standing fight, the phone %s', (_, [layout, screen]) => {
  const { width, height, safe } = screen;
  const [top, right, bottom, left] = safe;
  const aspect = width / height;

  it('the player is under none of the buttons, wherever the attacker stands', () => {
    const buttons = placeButtons(
      TOUCH_LAYOUTS[layout],
      { width, height, safe: { top, right, bottom, left } },
      false,
    );
    for (const pitch of [-0.2, 0, 0.2])
      for (const ahead of [2, 1, 0, -0.4, -0.7, -1.4, -2])
        for (const x of [-2.5, -2, -1.2, -0.6, 0, 0.6, 1.2, 2]) {
          const see = fight(aspect, pitch, { x, y: 0, z: -ahead }, null);
          const px = (v: number) => ((v + 1) / 2) * width;
          const py = (v: number) => ((1 - v) / 2) * height;
          const [from, to] = [px(see(-0.28, 1.1, 0).x), px(see(0.28, 1.1, 0).x)];
          const [hair, shoes] = [py(see(0, 1.8, 0).y), py(see(0, 0.05, 0).y)];
          for (const b of buttons) {
            const r = b.size / 2;
            const under = Math.min(to - b.x + r, b.x + r - from, shoes - b.y + r, b.y + r - hair);
            const what = `${b.def.id}: attacker ${x} right, ${ahead} ahead, looking ${pitch}`;
            expect.soft(under, what).toBeLessThan(0.5);
          }
        }
  });

  it('the tallest kind keeps its head in the picture, the nearest and the next', () => {
    expect(TALLEST).toBeGreaterThan(2);
    for (const pitch of [-0.2, 0, 0.2])
      for (const far of [0.9, 1.3, 1.8])
        for (let deg = -150; deg <= 180; deg += 30)
          for (const on of [60, 120, 180]) {
            const [foe, other] = [round(deg, far), round(deg + on, far + 0.01)];
            const see = fight(aspect, pitch, foe, other, TALLEST);
            for (const who of [foe, other]) {
              // The second one behind the player, near the lens: no room is made for them.
              if (who === other && who.z > 0.1) continue;
              const what = `${who === foe ? 'nearest' : 'next'}: ${deg} + ${on} degrees, ${far} m, ${pitch}`;
              expect.soft(see(who.x, TALLEST, who.z).y, what).toBeLessThan(1);
            }
            const shoes = see(0, 0.05, 0).y;
            if (pitch <= 0)
              expect.soft(shoes, `${deg} + ${on}, ${far} m: mine`).toBeGreaterThan(-1);
          }
  });
});
