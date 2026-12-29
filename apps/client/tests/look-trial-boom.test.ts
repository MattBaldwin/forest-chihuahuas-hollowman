import { createRng } from '@fch/shared';
import { Object3D, PerspectiveCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import {
  ABOVE,
  type Block,
  BlockCollider,
  boomOver,
  boomPast,
  CLEAR,
  NEAREST,
  rowOf,
  SLIDES,
} from '../src/scenes/look-trial/boom';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { grove } from '../src/scenes/look-trial/grove';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { groundHeight } from '../src/scenes/look-trial/layout';
import { Stalker } from '../src/scenes/look-trial/stalker';

const trunks = grove().map((t) => ({ x: t.x, z: t.z, r: 0.45 * t.size }));
const LONG = 4.8;
/** The boom behind a player at (x, z) who looks `a` degrees round. */
const boomAt = (blocks: readonly Block[], x: number, z: number, a: number) => {
  const yaw = (a * Math.PI) / 180;
  return boomPast(blocks, [x, 2, z], [Math.sin(yaw) * 0.97, 0.243, Math.cos(yaw) * 0.97], LONG);
};
/** How much the player grows or shrinks on the screen from one to the other (a share). */
const grows = (a: number, b: number) => Math.exp(Math.abs(Math.log(a / b))) - 1;

it('brings the camera in before a trunk comes between it and the player, and out after', () => {
  let [held, crossed, most] = [0, 0, 0];
  for (const t of trunks.filter((t) => Math.hypot(t.x, t.z + 25) < 34))
    for (const off of [1.6, 2.4, 3.4]) {
      const [x, z] = [t.x + off * Math.sin(t.x), t.z + off * Math.cos(t.x)];
      if (trunks.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + NEAREST + CLEAR)) continue;
      let last: number | null = null;
      for (let a = 0; a <= 360; a++) {
        const [dx, dz] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
        const boom = boomAt(trunks, x, z, a);
        for (const o of trunks) {
          const along = Math.min(boom * 0.97, Math.max(0, (o.x - x) * dx + (o.z - z) * dz));
          if (Math.hypot(o.x - x - dx * along, o.z - z - dz * along) < o.r) crossed++;
        }
        if (boom < LONG) held++;
        if (last !== null) most = Math.max(most, grows(boom, last));
        last = boom;
      }
    }
  expect(held).toBeGreaterThan(1000);
  expect(crossed).toBe(0);
  // For one degree of turning.
  expect(most).toBeLessThan(0.07);
});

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

// From the player to the bark.
const BESIDE = [0.5, 1, 1.5, 2];
const trunk = { x: 0, z: 0, r: 0.45 };

it('never lets the player grow on the screen by more than 5 % a frame walking past a trunk, 7 % running', () => {
  for (const beside of BESIDE)
    for (const [speed, most] of [
      [3.6, 0.05],
      [6.4, 0.075],
    ] as const) {
      let last = LONG;
      for (let z = 9; z > -9; z -= speed / 30) {
        const boom = boomAt([trunk], beside + trunk.r, z, 0);
        expect(grows(boom, last), `${beside} m beside, at ${z}`).toBeLessThan(most);
        last = boom;
      }
    }
});

it('turns all the way round beside a trunk without a lunge, and stays far out where it can', () => {
  for (const beside of BESIDE) {
    let last = boomAt([trunk], beside + trunk.r, 0, 0);
    for (let a = 1; a <= 360; a++) {
      const boom = boomAt([trunk], beside + trunk.r, 0, a);
      expect(grows(boom, last), `${beside} m beside, at ${a}`).toBeLessThan(0.05);
      last = boom;
    }
  }
  for (let z = 9; z > -9; z -= 0.1)
    expect(boomAt([trunk], 1.6 + trunk.r, z, 0)).toBeGreaterThan(0.55 * LONG);
});

it('stays in between two pines three metres apart', () => {
  for (const beside of [0.6, 1, 1.5]) {
    const pair = [0, 3].map((z) => ({ x: beside + 0.45, z, r: 0.45 }));
    let [low, out, again] = [LONG, false, false];
    let last = LONG;
    for (let z = 10; z > -8; z -= 0.05) {
      const boom = boomAt(pair, 0, z, 0);
      low = Math.min(low, boom);
      if (boom > low * 1.02) out = true;
      if (out && boom < last - 1e-6) again = true;
      last = boom;
    }
    expect(low).toBeLessThan(LONG * 0.8);
    expect(again, `${beside} m beside`).toBe(false);
  }
});

it('keeps out from behind a tent, and looks over what is low', () => {
  const at = { x: 0, z: 0, yaw: 0.5, size: 1 };
  const row = rowOf(at, 0, [1.1, 1.5, 1.6]);
  // Along its ridge, which runs the way it is turned.
  const end = row.at(-1)!;
  expect(Math.atan2(end.x, end.z)).toBeCloseTo(0.5, 5);
  expect(Math.hypot(end.x, end.z) + end.r).toBeCloseTo(1.6, 5);
  expect(boomAt(row, 0, -2.4, 0)).toBeLessThan(2);
  expect(boomAt(rowOf(at, 0, [1.1, 0.5, 1.6]), 0, -2.4, 0)).toBeGreaterThan(LONG * 0.6);
});

it('turns past a tent without hopping onto it', () => {
  // A solid box a metre and a half high, up to the player's elbow on one side.
  const tent = (x: number, z: number) => x > 0.5 && x < 3.5 && Math.abs(z) < 1.4;
  const world = {
    sweepSphere: () => null,
    castRay: (x: number, y: number, z: number, _x: number, _y: number, _z: number, far: number) => {
      const down = y - (tent(x, z) ? 1.5 : 0);
      return down <= far ? down : null;
    },
  };
  // A trunk behind the box holds the camera close in, over the box.
  const near = { x: 1.6, z: 0, r: 0.3 };
  const most = (collider: ConstructorParameters<typeof BlockCollider>[0]) => {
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
  const past = new BlockCollider(
    world,
    [near],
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

it('looks up in one smooth move, and turns past a real tent without a jump in distance', () => {
  // The trial's own ground and tents alone, as in single player.
  const tents = rowOf({ x: 1.9, z: 0.4, yaw: 0.7, size: 1 }, 0, [1.7, 1.5, 1.1]);
  let now = 0;
  const clock = () => now;
  const camera = new ThirdPersonCamera();
  camera.setAspect(9 / 19.5);
  camera.setCollider(new BlockCollider(null, tents, drawnHeight, clock));
  const y = drawnHeight(0, 0);
  const blocked = new BlockCollider(null, tents, () => y, clock);
  const run = (n: number, at: (i: number) => { yaw: number; pitch: number }) => {
    let [last, most] = [NaN, 0];
    for (let i = -40; i <= n; i++) {
      now += 1 / 30;
      camera.update(
        { focus: { x: 0, y, z: 0 }, ...at(Math.max(0, i)), aiming: false, side: 1 },
        1 / 30,
      );
      if (i > 0) most = Math.max(most, grows(camera.boomLength, last));
      last = camera.boomLength;
    }
    return most;
  };
  // Two seconds from level to a steep look up; then once round, two degrees a frame.
  expect(run(60, (i) => ({ yaw: 2.5, pitch: (i / 60) * 1.05 }))).toBeLessThan(0.12);
  camera.setCollider(blocked);
  expect(run(180, (i) => ({ yaw: (i * Math.PI) / 90, pitch: 0 }))).toBeLessThan(0.12);
});

it('takes a third of a second for what blocks it at once, and brings the player to the middle', () => {
  let now = 0;
  const wall: Block[] = [];
  const camera = new ThirdPersonCamera();
  camera.setCollider(
    new BlockCollider(
      null,
      wall,
      () => -9,
      () => now,
    ),
  );
  const step = () => {
    now += 1 / 30;
    const at = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side: 1 as const };
    return camera.update(at, 1 / 30).x;
  };
  for (let i = 0; i < 20; i++) step();
  const [far, beside] = [camera.boomLength, step()];
  wall.push({ x: 0.3, z: 1.6, r: 0.45 });
  let [last, most] = [far, 0];
  for (let i = 0; i < 12; i++) {
    step();
    most = Math.max(most, grows(camera.boomLength, last));
    last = camera.boomLength;
  }
  expect(last).toBeLessThan(NEAREST * 1.1);
  expect(most).toBeLessThan(0.3);
  expect(step()).toBeLessThan(beside * 0.45);
});
