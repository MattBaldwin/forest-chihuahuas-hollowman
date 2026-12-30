import { createRng } from '@fch/shared';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  ABOVE,
  boomOver,
  GroundCollider,
  moundOf,
  Rise,
  Shoulder,
  SLIDES,
} from '../src/scenes/look-trial/boom';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { groundHeight } from '../src/scenes/look-trial/layout';
import { Stalker } from '../src/scenes/look-trial/stalker';

const LONG = 4.8;
/** How much the player grows or shrinks on the screen from one to the other (a share). */
const grows = (a: number, b: number) => Math.exp(Math.abs(Math.log(a / b))) - 1;

/** A camera at eye height, turned to `yaw` (0 looks down -z), as wide or as narrow as a phone. */
function lookFrom(x: number, z: number, yaw: number, pitch = 0, aspect = 844 / 390) {
  const camera = new PerspectiveCamera(50, aspect, 0.1, 300);
  camera.position.set(x, groundHeight(x, z) + 1.9, z);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  camera.updateMatrixWorld();
  return camera;
}
const HIGH = new Vector3(0.3, 0.8, 0.2).normalize();

it('moves the one who waits only while nobody looks', () => {
  const body = new Object3D();
  const [night, day] = [
    { x: 0, z: -10 },
    { x: 2, z: -30 },
  ];
  const one = new Stalker(body, night, day);
  one.update(1, lookFrom(0, 0, 0), HIGH);
  expect(body.position.z).toBe(-30);
  // Dusk falls while it is in view: it stays. Look away, and it is nearer.
  for (let d = 1; d > 0; d -= 0.05) one.update(d, lookFrom(0, 0, 0), HIGH);
  expect(body.position.z).toBe(-30);
  one.update(0, lookFrom(0, 0, Math.PI), HIGH);
  expect(body.position.z).toBe(-10);
  // Whoever keeps their eyes on it until morning still has it there, until they look away.
  for (let d = 0; d <= 1; d += 0.05) {
    one.update(d, lookFrom(0, 0, 0), HIGH);
    expect([body.visible, body.position.z]).toEqual([true, -10]);
  }
  one.update(1, lookFrom(0, 0, Math.PI), HIGH);
  expect(body.position.z).toBe(-30);
  // By day whoever walks up to it finds it gone, but never sees it go.
  one.update(1, lookFrom(0, -22, 0), HIGH);
  expect(body.visible).toBe(true);
  one.update(1, lookFrom(0, -22, Math.PI), HIGH);
  expect(body.visible).toBe(false);
});

it('never shows the one who waits, or its shadow, coming or going, whichever way anyone walks', () => {
  const rng = createRng('look-trial/stalker-test');
  const body = new Object3D();
  const [night, day] = [
    { x: 0, z: -10 },
    { x: 2, z: -30 },
  ];
  const one = new Stalker(body, night, day);
  /** Whether any point of a body there, or of its shadow, is in the picture. */
  const inPicture = (camera: PerspectiveCamera, at: { x: number; z: number }, light: Vector3) => {
    const p = new Vector3();
    for (const x of [-0.6, 0, 0.6])
      for (const z of [-0.4, 0, 0.4])
        for (let y = 0; y <= 2.1; y += 0.3)
          for (const shadow of [false, true]) {
            const k = shadow ? Math.min(y / light.y, 12 / Math.hypot(light.x, light.z)) : 0;
            const [px, pz] = [at.x + x - light.x * k, at.z + z - light.z * k];
            p.set(px, groundHeight(px, pz) + (shadow ? 0.05 : y), pz).project(camera);
            if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1) return true;
          }
    return false;
  };
  let changes = 0;
  for (let path = 0; path < 60; path++) {
    let [x, z, yaw] = [rng.float(-12, 12), rng.float(-34, 2), rng.float(0, 6.3)];
    let [turn, speed, pitch] = [0, 0, 0];
    const aspect = path % 2 ? 390 / 844 : 844 / 390;
    const step = rng.float(0.002, 0.02) * (path % 4 < 2 ? 1 : -1);
    let daylight = step > 0 ? 0 : 1;
    // As low as the sun and the moon ever stand here.
    const round = rng.float(0, 6.3);
    const light = new Vector3(Math.cos(round), rng.float(0.2, 0.9), Math.sin(round)).normalize();
    // A game that starts here: whoever joins finds it in its place at once.
    one.update(-1, lookFrom(x, z, yaw, pitch, aspect), light);
    for (let i = 0; i < 400; i++) {
      if (i % 25 === 0)
        [turn, speed, pitch] = [rng.float(-0.12, 0.12), rng.float(0, 0.2), rng.float(-0.9, 0.3)];
      yaw += turn;
      x -= Math.sin(yaw) * speed;
      z -= Math.cos(yaw) * speed;
      daylight = Math.min(1, Math.max(0, daylight + step));
      const camera = lookFrom(x, z, yaw, pitch, aspect);
      const was = { on: body.visible, x: body.position.x, z: body.position.z };
      one.update(daylight, camera, light);
      const { visible: on, position } = body;
      if (i === 0 || (on === was.on && (!on || position.z === was.z))) continue;
      changes++;
      if (was.on) expect(inPicture(camera, was, light)).toBe(false);
      if (on) expect(inPicture(camera, position, light)).toBe(false);
    }
  }
  expect(changes).toBeGreaterThan(40);
});

it('with no place by day, the one who waits is there at night only', () => {
  const body = new Object3D();
  const one = new Stalker(body, { x: 0, z: -10 }, null);
  one.update(1, lookFrom(0, 0, 0), HIGH);
  expect(body.visible).toBe(false);
  one.update(0, lookFrom(0, 0, Math.PI), HIGH);
  expect(body.visible).toBe(true);
  expect(body.position.z).toBe(-10);
  // Morning comes while it is in view: it is gone once nobody looks.
  for (let d = 0; d <= 1; d += 0.05) one.update(d, lookFrom(0, 0, 0), HIGH);
  expect(body.visible).toBe(true);
  one.update(1, lookFrom(0, 0, Math.PI), HIGH);
  expect(body.visible).toBe(false);
});

it('looking up, keeps the camera above the drawn ground, and moves it evenly', () => {
  let held = 0;
  for (let x = -14; x <= 16; x += 5)
    for (let z = -60; z <= 12; z += 6) {
      const from = [x, drawnHeight(x, z) + 1.6, z] as const;
      for (const yaw of [0, 1.6, 3.1, 4.7]) {
        let last: number | null = null;
        for (let up = -60; up <= 80; up++) {
          const pitch = (up * Math.PI) / 180;
          const flat = Math.cos(pitch);
          const back = [Math.sin(yaw) * flat, -Math.sin(pitch), Math.cos(yaw) * flat] as const;
          const boom = boomOver(drawnHeight, from, back, LONG);
          const [ex, ey, ez] = from.map((v, i) => v + back[i]! * boom) as [number, number, number];
          if (boom > SLIDES) expect(ey - drawnHeight(ex, ez)).toBeGreaterThan(ABOVE - 0.12);
          if (boom < LONG) held++;
          if (last !== null) expect(Math.abs(boom - last)).toBeLessThan(0.5);
          last = boom;
        }
      }
    }
  expect(held).toBeGreaterThan(1000);
});

it('looks over a tent behind the player: they stay where they are in the picture', () => {
  let now = 0;
  const mound = moundOf({ x: 0, z: 0, yaw: 0, size: 1 }, 0, [1.7, 1.9, 1.2]);
  for (const aspect of [9 / 19.5, 19.5 / 9]) {
    const camera = new ThirdPersonCamera();
    camera.setAspect(aspect);
    camera.setCollider(
      new GroundCollider(
        null,
        () => 0,
        () => now,
        [mound],
      ),
    );
    const rise = new Rise([mound], () => 0);
    const who = { x: 0, y: 0, z: -2.1 };
    let [was, tilt, off, near, most] = [0, 0, Infinity, Infinity, 0];
    const at: number[] = [];
    now += 9;
    for (let i = 0; i < 240; i++) {
      now += 1 / 30;
      const yaw = (i / 120) * Math.PI;
      const down = -camera.rig.viewPitch;
      const up = rise.over(who, yaw, down, now, camera.rig, camera.rig.shoulder);
      const input = { focus: who, yaw, pitch: -up, aiming: false, side: 1 as const };
      const { x, y, z } = camera.update(input, 1 / 30);
      camera.camera.updateMatrixWorld(true);
      if (i > 30) tilt = Math.max(tilt, Math.abs(up - was) * 30);
      was = up;
      if (i < 30) continue;
      most = Math.max(most, up);
      off = Math.min(off, y - mound.top(x, z, -9));
      near = Math.min(near, camera.boomLength);
      at.push(new Vector3(0, 1.1, who.z).project(camera.camera).y);
      // Beam and crosshair go where the player looks, as if there were no tent.
      const [eye, dir] = [new Vector3(x, y, z), camera.camera.getWorldDirection(new Vector3())];
      rise.without(eye, dir, who, yaw, camera.rig);
      camera.camera.rotation.x += up;
      camera.camera.updateMatrixWorld(true);
      expect(dir.distanceTo(camera.camera.getWorldDirection(new Vector3()))).toBeLessThan(1e-6);
      expect(eye.y).toBeCloseTo(camera.rig.pivotHeight + camera.boomLength * Math.sin(down), 1);
    }
    expect(most).toBeGreaterThan(aspect < 1 ? 0.1 : 0.2);
    expect(most).toBeLessThan(0.75);
    expect(tilt).toBeLessThan(1.5);
    expect(off).toBeGreaterThan(0.2);
    expect(near).toBeGreaterThan(3);
    // Of the picture's height, up and down together.
    expect((Math.max(...at) - Math.min(...at)) / 2).toBeLessThan(0.12);
    // Whoever takes aim has their own view back at once, but for what keeps the lens off the canvas.
    for (let i = 0; i < 15; i++) {
      now += 1 / 30;
      was = rise.over(who, 0, 0, now, camera.rig, camera.rig.shoulder, false);
    }
    expect(was).toBeLessThan(0.2);
  }
});

it('turns past a tent without hopping onto it', () => {
  // A solid box a metre and a half high, up to the player's elbow on one side.
  const tent = (x: number, z: number) => x > 1.8 && x < 5.5 && Math.abs(z) < 1.4;
  const world = {
    sweepSphere: () => null,
    castRay: (x: number, y: number, z: number, _x: number, _y: number, _z: number, far: number) => {
      const down = y - (tent(x, z) ? 1.5 : 0);
      return down <= far ? down : null;
    },
  };
  const most = (collider: ConstructorParameters<typeof GroundCollider>[0]) => {
    const camera = new ThirdPersonCamera();
    camera.setAspect(9 / 19.5);
    camera.setCollider(collider);
    let [last, step, over] = [NaN, 0, 0];
    for (let a = -60; a <= 960; a++) {
      const yaw = (Math.max(0, a) * Math.PI) / 180;
      const at = { focus: { x: 0, y: 0, z: 0 }, yaw, pitch: 0.35, aiming: false, side: 1 as const };
      now += 1 / 30;
      const { x, y, z } = camera.update(at, 1 / 30);
      if (a > 0) step = Math.max(step, Math.abs(y - last));
      if (tent(x, z)) over++;
      last = y;
    }
    expect(over).toBeGreaterThan(20);
    return step;
  };
  let now = 0;
  const past = new GroundCollider(
    world,
    () => 0,
    () => now,
  );
  expect(most(past)).toBeLessThan(0.05);
  // What it is for: the world alone, with the same boom, does hop.
  expect(
    most({
      sweepSphere: (...a) => past.sweepSphere(...a),
      castRay: world.castRay,
    }),
  ).toBeGreaterThan(0.15);
});

it('looks up in one smooth move, and comes in gently before ground that is suddenly there', () => {
  let now = 0;
  let wall = -9;
  const camera = new ThirdPersonCamera();
  camera.setAspect(9 / 19.5);
  const y = drawnHeight(0, 0);
  const run = (n: number, pitch: (i: number) => number) => {
    let [last, most] = [NaN, 0];
    for (let i = -40; i <= n; i++) {
      now += 1 / 30;
      camera.update(
        {
          focus: { x: 0, y, z: 0 },
          yaw: 2.5,
          pitch: pitch(Math.max(0, i)),
          aiming: false,
          side: 1,
        },
        1 / 30,
      );
      if (i > 0) most = Math.max(most, grows(camera.boomLength, last));
      last = camera.boomLength;
    }
    return most;
  };
  const clock = () => now;
  camera.setCollider(new GroundCollider(null, drawnHeight, clock));
  // Two seconds from level to a steep look up.
  expect(run(60, (i) => (i / 60) * 1.05)).toBeLessThan(0.12);
  camera.setCollider(new GroundCollider(null, () => wall, clock));
  run(1, () => 0);
  wall = y + 9;
  expect(run(20, () => 0)).toBeLessThan(0.3);
  expect(camera.boomLength).toBeCloseTo(SLIDES, 1);
});

describe('look trial: the shoulder the camera looks over', () => {
  const rig = { shoulder: 0.6, distance: 3.4, shoulderRate: 10 };
  /** Walks along -z at 3.2 m/s for `seconds`; which side the camera is on, every 30th of a second. */
  const walk = (trunks: { x: number; z: number; r: number }[], seconds = 5, own: 1 | -1 = 1) => {
    const shoulder = new Shoulder(trunks);
    return Array.from({ length: seconds * 30 }, (_, i) =>
      shoulder.side({ x: 0, z: 6 - (3.2 * i) / 30 }, 0, own, i / 30, rig, { walking: true }),
    );
  };

  it('goes over for a trunk on its side, in good time and gently, and comes back', () => {
    const sides = walk([{ x: 0.9, z: 0, r: 0.35 }]);
    // The player is beside the trunk after 56 pictures, the camera another 32 later.
    expect(Math.max(...sides.slice(56, 88))).toBeLessThan(-0.95);
    expect(sides[0]).toBe(1);
    expect(sides.at(-1)).toBeGreaterThan(0.95);
    const steps = sides.slice(1).map((s, i) => Math.abs(s - sides[i]!));
    expect(Math.max(...steps)).toBeLessThan(0.25);
  });

  it('stays where the player put it if the trunk is on the other side, or none is near', () => {
    expect(new Set(walk([{ x: -1, z: 0, r: 0.35 }]))).toEqual(new Set([1]));
    expect(new Set(walk([{ x: 1, z: 0, r: 0.35 }], 5, -1))).toEqual(new Set([-1]));
    expect(new Set(walk([]))).toEqual(new Set([1]));
  });

  /** Up to a trunk and stop short of it with the camera on its way over; then `yaw` and stick. */
  const stopped = (then: (i: number) => { yaw: number; walking: boolean }, calm?: boolean) => {
    const shoulder = new Shoulder([{ x: 0.9, z: 0, r: 0.35 }]);
    let shown = 1;
    let z = 6;
    return Array.from({ length: 150 }, (_, i) => {
      const { yaw, walking } = i < 32 ? { yaw: 0, walking: true } : then(i);
      if (walking) z -= 3.2 / 30;
      const at = shoulder.side({ x: 0, z }, yaw, 1, i / 30, rig, { walking, calm });
      // What the camera makes of it (`shoulderBlend`).
      shown = at + (shown - at) * Math.exp(-rig.shoulderRate / 30);
      return shown;
    });
  };

  it('never slides while the player stands, nor goes on when they stop', () => {
    const still = stopped(() => ({ yaw: 0, walking: false }));
    expect(still[31]).toBeLessThan(0.9);
    expect(still[31]).toBeGreaterThan(-0.9);
    for (const s of still.slice(32)) expect(s).toBeCloseTo(still[31]!, 6);
    const turning = stopped((i) => ({ yaw: (i - 31) * 0.05, walking: false }));
    for (const s of turning.slice(32)) expect(s).toBeCloseTo(still[31]!, 6);
  });

  it('holds where it is while the player turns, and comes back once they are done', () => {
    const shoulder = new Shoulder([{ x: 0.9, z: 0, r: 0.35 }]);
    const sides = Array.from({ length: 240 }, (_, i) => {
      // Round to the left from beside the trunk to well past it, then straight on.
      const yaw = Math.min(1.5, Math.max(0, (i - 60) * 0.02));
      const at = { x: 0, z: 6 - (3.2 * i) / 30 };
      return shoulder.side(at, yaw, 1, i / 30, rig, { walking: true });
    });
    for (const s of sides.slice(75, 135)) expect(s).toBeLessThan(-0.95);
    expect(sides.at(-1)).toBeGreaterThan(0.95);
  });

  it("is the player's own side in a fight", () => {
    const fight = stopped(() => ({ yaw: 0, walking: true }), false);
    for (const s of fight) expect(s).toBeCloseTo(1, 6);
  });

  it('does not go to and fro between two trunks', () => {
    for (const gap of [0, 1, 2, 3]) {
      const sides = walk([
        { x: 0.9, z: 0, r: 0.35 },
        { x: -0.9, z: -gap, r: 0.35 },
      ]);
      const over = sides.filter((s, i) => i && s < 0 !== sides[i - 1]! < 0).length;
      expect(over, `${gap} m apart`).toBeLessThanOrEqual(2);
    }
  });
});
