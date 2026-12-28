import { Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import {
  ABOVE,
  type Block,
  BlockCollider,
  boomOver,
  boomTo,
  CLEAR,
  NEAREST,
  rowOf,
  Shoulder,
  SLIDES,
} from '../src/scenes/look-trial/boom';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { grove } from '../src/scenes/look-trial/grove';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { Stalker } from '../src/scenes/look-trial/stalker';

const trunks = grove().map((t) => ({ x: t.x, z: t.z, r: 0.45 * t.size }));
const LONG = 4.8;
/** The boom behind a player at (x, z) who looks `a` degrees round. */
const boomAt = (blocks: readonly Block[], x: number, z: number, a: number) => {
  const yaw = (a * Math.PI) / 180;
  return boomTo(blocks, [x, 2, z], [Math.sin(yaw) * 0.97, 0.243, Math.cos(yaw) * 0.97], LONG);
};
/** How much the player grows or shrinks on the screen from one to the other (a share). */
const grows = (a: number, b: number) => Math.exp(Math.abs(Math.log(a / b))) - 1;

it('never leaves a trunk between the camera and the player, except nearer than it may come', () => {
  let [held, crossed] = [0, 0];
  for (const t of trunks.filter((t) => Math.hypot(t.x, t.z + 25) < 34))
    for (const off of [1.6, 2.4, 3.4]) {
      const [x, z] = [t.x + off * Math.sin(t.x), t.z + off * Math.cos(t.x)];
      if (trunks.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + NEAREST + CLEAR)) continue;
      for (let a = 0; a <= 360; a++) {
        const [dx, dz] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
        const boom = boomAt(trunks, x, z, a);
        for (const o of trunks) {
          const along = Math.min(boom * 0.97, Math.max(0, (o.x - x) * dx + (o.z - z) * dz));
          if (Math.hypot(o.x - x - dx * along, o.z - z - dz * along) < o.r) crossed++;
        }
        if (boom < LONG) held++;
      }
    }
  expect(held).toBeGreaterThan(1000);
  expect(crossed).toBe(0);
});

it('moves the one who waits only while nobody looks', () => {
  const body = new Object3D();
  const [night, day] = [
    { x: 0, z: -10 },
    { x: 2, z: -30 },
  ];
  const one = new Stalker(body, night, day);
  const north = { x: 0, z: -1 };
  const south = { x: 0, z: 1 };
  one.update(1, { x: 0, z: 0 }, north);
  expect(body.position.z).toBe(-30);
  // Dusk falls while it is in view: it stays. Look away, and it is nearer.
  for (let d = 1; d > 0; d -= 0.05) one.update(d, { x: 0, z: 0 }, north);
  expect(body.position.z).toBe(-30);
  one.update(0, { x: 0, z: 0 }, south);
  expect(body.position.z).toBe(-10);
  // By day whoever walks up to it finds it gone, but never sees it go.
  one.update(1, { x: 0, z: 0 }, north);
  one.update(1, { x: 0, z: -22 }, north);
  expect(body.visible).toBe(true);
  one.update(1, { x: 0, z: -22 }, south);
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

/** The distance at every 30th of a second, walking along -z through (0, `from`) at `speed` m/s. */
const walkPast = (blocks: readonly Block[], speed: number, from = 9, to = -12) => {
  let now = 0;
  const camera = new ThirdPersonCamera();
  camera.setCollider(
    new BlockCollider(
      null,
      blocks,
      () => -9,
      () => now,
    ),
  );
  const at = (z: number) => ({
    focus: { x: 0, y: 0, z },
    yaw: 0,
    pitch: 0,
    aiming: false,
    side: 1 as const,
  });
  for (let i = 0; i < 60; i++) camera.update(at(from), 1 / 30);
  const booms: number[] = [];
  for (let z = from; z > to; z -= speed / 30) {
    now += 1 / 30;
    camera.update(at(z), 1 / 30);
    booms.push(camera.boomLength);
  }
  return booms;
};

it('keeps its distance past trunks and tents beside the way, and up to what stands ahead', () => {
  const beside = [-1.6, 2.4].flatMap((x) =>
    [6, 3, 0, -3].map((z) => ({ x, z: z + x, r: 0.45, nearest: 2 })),
  );
  const tent = rowOf({ x: -3.4, z: 0, yaw: 0, size: 1 }, 0, [1.7, 1.8, 1.8]);
  for (const speed of [3.6, 6.4]) {
    const booms = walkPast([...beside, ...tent], speed);
    expect(Math.max(...booms) - Math.min(...booms)).toBeLessThan(0.01);
  }
  const ahead = walkPast([{ x: 0.5, z: -12, r: 1.5 }], 3.6, 9, -10);
  expect(Math.max(...ahead) - Math.min(...ahead)).toBeLessThan(0.01);
});

it('comes in at once for what is in the way, goes out slowly, and not in between two', () => {
  const trunk = (z: number) => ({ x: 0.5, z, r: 0.45, nearest: 2 });
  for (const [speed, blocks] of [
    [3.6, [trunk(0)]],
    [6.4, [trunk(0)]],
    [3.6, [trunk(1.5), trunk(-1.5)]],
  ] as const) {
    const booms = walkPast(blocks, speed);
    const low = Math.min(...booms);
    expect(low).toBeLessThan(2.3);
    let turns = 0;
    let way = -1;
    booms.slice(1).forEach((b, i) => {
      const step = Math.log(b / booms[i]!);
      expect(step).toBeGreaterThan(-0.12);
      expect(step).toBeLessThan(0.02);
      if (Math.abs(step) > 1e-3 && Math.sign(step) !== way) {
        way = Math.sign(step);
        turns++;
      }
    });
    expect(turns, `${blocks.length} at ${speed} m/s`).toBe(1);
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
