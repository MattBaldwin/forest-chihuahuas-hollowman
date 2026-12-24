import {
  FLAT_GROUND,
  initSim,
  PhysicsWorld,
  Predictor,
  type StaticPrimitive,
  type StaticWorldData,
} from '@fch/sim';
import { campPropCollider, worldColliders } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { PhysicsCameraCollider } from '../src/camera/camera-collider';
import { CameraWorld, isThinPrimitive, splitThin, THIN_RADIUS } from '../src/camera/camera-world';
import { DEFAULT_CAMERA, ThirdPersonCamera } from '../src/camera/third-person-camera';
import { worldForSeed } from '../src/world';

/**
 * #277: the follow camera collides with a world of its own, without the tree trunks, so a trunk
 * behind the player no longer pulls it into their head. It eases in front of a trunk it would
 * otherwise sit inside, and blocks on everything else the authority collides with.
 */
beforeAll(async () => {
  await initSim();
});

const base = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side: 1 as const };

function trunk(x: number, z: number, radius = 0.35): StaticPrimitive {
  return { shape: { type: 'CYLINDER', halfHeight: 4, radius }, position: { x, y: 4, z } };
}

function cameraOn(data: StaticWorldData, full = false) {
  const collider = new PhysicsCameraCollider();
  // `full`: the whole static world, trunks included, as the camera collided before #277.
  const world = full ? null : new CameraWorld(PhysicsWorld, data);
  const physics = full ? new PhysicsWorld(1 / 20) : null;
  if (physics) {
    physics.addStaticWorld(data);
    physics.step();
  }
  collider.attach(world ?? physics!);
  const cam = new ThirdPersonCamera();
  cam.setCollider(collider);
  return {
    cam,
    world,
    dispose: () => {
      collider.attach(null);
      world?.dispose();
      physics?.dispose();
    },
  };
}

describe('the camera world (#277)', () => {
  it('takes out thin parts by shape and size: trunks and posts, not boulders, logs or boxes', () => {
    const world = worldForSeed('client-terrain');
    const data = worldColliders(world);
    const { solid, thin } = splitThin(data);
    // Every tree is thin; every big rock, site part and lying log stays solid.
    expect(thin.length).toBeGreaterThanOrEqual(world.trees.x.length);
    expect(solid.primitives!.length + thin.length).toBe(data.primitives.length);
    expect(solid.heightfields).toBe(data.heightfields);
    for (const p of thin)
      expect((p.shape as { radius: number }).radius).toBeLessThanOrEqual(THIN_RADIUS);
    expect(solid.primitives!.some((p) => p.shape.type === 'CYLINDER')).toBe(true);
    expect(solid.primitives!.some((p) => p.shape.type === 'CAPSULE')).toBe(true);
    expect(isThinPrimitive(trunk(0, 0))).toBe(true);
    expect(isThinPrimitive(trunk(0, 0, 1.3))).toBe(false);
    expect(
      isThinPrimitive({
        shape: { type: 'CAPSULE', halfHeight: 2, radius: 0.3 },
        position: { x: 0, y: 0.3, z: 0 },
        rotation: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 },
      }),
    ).toBe(false);
    expect(
      isThinPrimitive({
        shape: { type: 'BOX', halfExtents: { x: 0.2, y: 2, z: 0.2 } },
        position: { x: 0, y: 2, z: 0 },
      }),
    ).toBe(false);
  });

  it('is not pulled in by a trunk behind the player, but is by a boulder', () => {
    // The camera looks along -Z from +Z; the boom runs back through z = 2.
    const behind = { ...FLAT_GROUND, primitives: [trunk(0.6, 2)] };
    const t = cameraOn(behind);
    for (let i = 0; i < 120; i++) t.cam.update(base, 1 / 60);
    expect(t.cam.boomLength).toBeCloseTo(DEFAULT_CAMERA.distance, 3);
    t.dispose();
    const rock = {
      ...FLAT_GROUND,
      primitives: [
        {
          shape: { type: 'CYLINDER' as const, halfHeight: 1.5, radius: 1.3 },
          position: { x: 0.6, y: 1.5, z: 3 },
        },
      ],
    };
    const r = cameraOn(rock);
    for (let i = 0; i < 120; i++) r.cam.update(base, 1 / 60);
    expect(r.cam.boomLength).toBeLessThan(2);
    r.dispose();
    // Before #277 the same trunk pulled the boom in to it.
    const old = cameraOn(behind, true);
    for (let i = 0; i < 120; i++) old.cam.update(base, 1 / 60);
    expect(old.cam.boomLength).toBeLessThan(2);
    old.dispose();
  });

  it('eases to just in front of a trunk it would sit inside', () => {
    // A trunk right where the camera rests (the shoulder puts it at x 0.6, z 3.4).
    const at = { ...FLAT_GROUND, primitives: [trunk(0.6, DEFAULT_CAMERA.distance)] };
    const t = cameraOn(at);
    const first = t.cam.update(base, 1 / 60).z;
    // One frame in it has barely moved: no jump.
    expect(DEFAULT_CAMERA.distance - first).toBeLessThan(0.2);
    for (let i = 0; i < 120; i++) t.cam.update(base, 1 / 60);
    const p = t.cam.camera.position;
    // Settled in front of the trunk (radius 0.35 plus the margin), clear of its bark.
    expect(p.z).toBeLessThan(DEFAULT_CAMERA.distance - 0.35);
    expect(Math.hypot(p.x - 0.6, p.z - DEFAULT_CAMERA.distance)).toBeGreaterThan(0.35 + 0.15);
    t.dispose();
  });

  it('moves smoothly while the player walks past a row of trunks (where it used to jump)', () => {
    // Trunks every 1.5 m in a row through the camera's resting line behind the player.
    const row: StaticPrimitive[] = [];
    for (let x = -12; x <= 12; x += 1.5) row.push(trunk(x, DEFAULT_CAMERA.distance - 0.2));
    const data = { ...FLAT_GROUND, primitives: row };
    /** The largest step of the camera relative to the player in one frame, and frames in bark. */
    const walkPast = (full: boolean) => {
      const t = cameraOn(data, full);
      const dt = 1 / 60;
      const input = { ...base, focus: { x: -9, y: 0, z: 0 } };
      for (let i = 0; i < 60; i++) t.cam.update(input, dt);
      let prevX = t.cam.camera.position.x - input.focus.x;
      let prevZ = t.cam.camera.position.z;
      let worst = 0;
      let inBark = 0;
      let frames = 0;
      for (let x = -9; x <= 9; x += 3 * dt) {
        input.focus = { x, y: 0, z: 0 };
        const p = t.cam.update(input, dt);
        const rx = p.x - x;
        worst = Math.max(worst, Math.hypot(rx - prevX, p.z - prevZ));
        prevX = rx;
        prevZ = p.z;
        frames++;
        for (const r of row) {
          if (Math.hypot(p.x - r.position.x, p.z - r.position.z) < 0.35) {
            inBark++;
            break;
          }
        }
      }
      t.dispose();
      return { worst, inBark, frames };
    };
    const now = walkPast(false);
    const before = walkPast(true);
    // Before #277 the boom snapped in and out as each trunk crossed it.
    expect(before.worst).toBeGreaterThan(0.2);
    // Now no frame moves the camera more than 6 cm relative to the player (3.6 m/s at 60 fps).
    expect(now.worst).toBeLessThan(0.06);
    // And it is never inside a trunk: it starts easing in front of one before it arrives.
    expect(now.inBark).toBe(0);
    console.info(
      `[camera-world] row of trunks: largest step ${now.worst.toFixed(3)} m/frame ` +
        `(before #277: ${before.worst.toFixed(3)}), inside bark ${now.inBark}/${now.frames} frames`,
    );
  });

  it('does not take a solid it is under, or a trunk, for ground (no jump over the head)', () => {
    // Looking up, the camera sits low behind the player (y 0.25, z 2.47); the ground ray starts
    // above it at pivot height. Something over the camera there, clear of the boom:
    const low = { ...base, pitch: 0.5 };
    const settle = (data: StaticWorldData) => {
      const t = cameraOn(data);
      let y = 0;
      for (let i = 0; i < 200; i++) y = t.cam.update(low, 1 / 60).y;
      t.dispose();
      return y;
    };
    const open = settle(FLAT_GROUND);
    expect(open).toBeLessThan(0.5);
    // A rock overhanging the camera (the ray starts inside it).
    const overhang = {
      ...FLAT_GROUND,
      primitives: [
        {
          shape: { type: 'BOX' as const, halfExtents: { x: 0.3, y: 0.3, z: 0.3 } },
          position: { x: 0.6, y: 1.8, z: 2.6 },
        },
      ],
    };
    expect(settle(overhang)).toBeCloseTo(open, 3);
    // A trunk through that spot: the camera world never sees it, so the ray does not lift the
    // camera; the camera only eases in front of the trunk (looking up, a shorter boom is a little
    // higher). Before #277 a camera pushed into a trunk's collider started the ray inside it.
    const trunked = { ...FLAT_GROUND, primitives: [trunk(0.6, 2.47, 0.3)] };
    expect(settle(trunked)).toBeLessThan(1);
  });

  it('holds everything the predictor collides with but the trunks (tripwire for runtime colliders)', () => {
    const world = worldForSeed('client-terrain');
    const data = worldColliders(world);
    const spawn = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true };
    const predictor = new Predictor({ staticWorld: data }, { ...spawn, stamina: 1 });
    const fixed = () => {
      let n = 0;
      predictor.physics.world.colliders.forEach((c) => {
        if (c.parent() === null) n++;
      });
      return n;
    };
    const full = new PhysicsWorld(1 / 20);
    full.addStaticWorld(data);
    // The camera world is built from the same static data. If anything ever adds, moves or
    // removes fixed colliders in the sim during play (built camp structures, doors), they must
    // reach CameraWorld too: this fails first, as a reminder (ADR 0060).
    expect(fixed()).toBe(full.world.colliders.len());
    for (let i = 0; i < 40; i++) {
      predictor.predict({
        seq: i + 1,
        tick: i + 1,
        moveX: 0,
        moveY: 1,
        yaw: 0,
        pitch: 0,
        buttons: 0,
      });
    }
    expect(fixed()).toBe(full.world.colliders.len());
    full.dispose();
    predictor.dispose();
  });

  it('gets the camp props (#280): the lantern post is thin, the fire ring solid', () => {
    const world = worldForSeed('client-terrain');
    const { solid, thin } = splitThin(worldColliders(world));
    const camp = world.campProps.map((p) => [p.id as string, campPropCollider(p)] as const);
    expect(camp.map(([id]) => id)).toEqual(
      expect.arrayContaining(['camp-prop.fire', 'camp-prop.lantern-post']),
    );
    for (const [id, collider] of camp) {
      // Thin by the same rule as a trunk: what the camera may pass through (ADR 0060).
      const into = isThinPrimitive(collider) ? thin : (solid.primitives ?? []);
      expect(into, id).toContainEqual(collider);
    }
    const byId = new Map(camp);
    expect(isThinPrimitive(byId.get('camp-prop.lantern-post')!)).toBe(true);
    expect(isThinPrimitive(byId.get('camp-prop.fire')!)).toBe(false);
  });

  it('frees its Rapier world: repeated joins do not grow memory', () => {
    const data = worldColliders(worldForSeed('client-terrain'));
    const cycle = () => {
      const w = new CameraWorld(PhysicsWorld, data);
      expect(w.colliderCount).toBeGreaterThan(0);
      w.dispose();
      expect(w.disposed).toBe(true);
      // Disposed, it answers nothing (the scene detaches it first; this is the safety net).
      expect(w.castStaticRay(0, 100, 0, 0, -1, 0, 200)).toBeNull();
    };
    for (let i = 0; i < 3; i++) cycle();
    const before = process.memoryUsage();
    for (let i = 0; i < 10; i++) cycle();
    const after = process.memoryUsage();
    // Rapier's wasm memory never shrinks, but freed memory is reused: ten more joins stay flat.
    const grown = after.arrayBuffers - before.arrayBuffers;
    console.info(
      `[camera-world] 10 build/dispose cycles: wasm/array buffers +${(grown / 1e6).toFixed(2)} MB`,
    );
    // A leak is about 1 MB a cycle (9.6 MB for ten with `dispose` skipped); the rest is noise.
    expect(grown).toBeLessThan(4e6);
  });

  it('builds in a few ms and queries within the camera budget', () => {
    const world = worldForSeed('client-terrain');
    const data = worldColliders(world);
    const t0 = performance.now();
    const w = new CameraWorld(PhysicsWorld, data);
    const buildMs = performance.now() - t0;
    const collider = new PhysicsCameraCollider();
    collider.attach(w);
    const cam = new ThirdPersonCamera();
    cam.setCollider(collider);
    const frames = 600;
    const inputs = Array.from({ length: frames }, (_, i) => {
      const t = i / frames;
      const x = Math.cos(t * Math.PI * 2) * (40 + 120 * t);
      const z = Math.sin(t * Math.PI * 2) * (40 + 120 * t);
      return {
        focus: { x, y: 0, z },
        yaw: t * 37,
        pitch: Math.sin(t * 23) * 0.9,
        aiming: i % 200 > 150,
        side: (i % 300 > 150 ? -1 : 1) as 1 | -1,
      };
    });
    for (const input of inputs.slice(0, 60)) cam.update(input, 1 / 60);
    const start = performance.now();
    for (const input of inputs) cam.update(input, 1 / 60);
    const perFrame = (performance.now() - start) / frames;
    console.info(
      `[camera-world] build ${buildMs.toFixed(1)} ms (${w.colliderCount} colliders, ` +
        `${w.thin.size} thin parts); camera update ${perFrame.toFixed(3)} ms/frame`,
    );
    expect(perFrame).toBeLessThanOrEqual(0.3);
    collider.attach(null);
    w.dispose();
  });
});
