import { initSim, PhysicsWorld } from '@fch/sim';
import { worldColliders } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { type CameraCollider, PhysicsCameraCollider } from '../src/camera/camera-collider';
import { CameraWorld } from '../src/camera/camera-world';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { worldForSeed, zones } from '../src/world';

/**
 * #277: how often a random spot in the ring 1 forest leaves the follow camera jammed against the
 * player (closer than 1.5 m, the back of the head filling the screen). Must be under 0.3%.
 *
 * A pose: a seeded random point in ring 1 where the player can stand (clear of every collider),
 * a random yaw and a mild pitch; the camera settles for 1.5 s, then its horizontal distance from
 * the player is measured. The same poses run against the full static world, as the camera
 * collided before #277, for comparison.
 */
beforeAll(async () => {
  await initSim();
});

const POSES = 4000;
const CLOSE = 1.5;
const SETTLE_FRAMES = 90;
/** Free space the player's body needs: its capsule radius and a little more. */
const BODY_CLEARANCE = 0.45;

/** A small seeded RNG (mulberry32), so the poses are the same on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

describe('camera in the ring 1 forest (#277)', () => {
  it(`is closer than ${CLOSE} m to the player in under 0.3% of random poses`, () => {
    const world = worldForSeed('client-terrain');
    const data = worldColliders(world);
    const ring1 = zones().find((z) => z.ring === 1)!;
    // The whole static world, trunks included: what the player stands among.
    const full = new PhysicsWorld(1 / 20);
    full.addStaticWorld(data);
    full.step();
    const ground = new PhysicsWorld(1 / 20);
    ground.addStaticWorld({ heightfields: data.heightfields });
    ground.step();

    const random = rng(277);
    const poses: Pose[] = [];
    while (poses.length < POSES) {
      const r = Math.sqrt(
        ring1.innerRadius ** 2 + random() * (ring1.outerRadius ** 2 - ring1.innerRadius ** 2),
      );
      const a = random() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const yaw = random() * Math.PI * 2 - Math.PI;
      const pitch = -0.3 + random() * 0.7;
      const y = ground.groundHeightAt(x, z);
      if (y === null) continue;
      // Where a player can stand: nothing within the body's reach from the knees to the head.
      let blocked = false;
      for (const h of [0.6, 1.2, 1.8]) {
        if (full.sweepStaticSphere(x, y + h, z, 0, 1, 0, 1e-3, BODY_CLEARANCE) === 0) {
          blocked = true;
          break;
        }
      }
      if (!blocked) poses.push({ x, y, z, yaw, pitch });
    }

    const closeRate = (collider: CameraCollider) => {
      let close = 0;
      for (const p of poses) {
        const cam = new ThirdPersonCamera();
        cam.setCollider(collider);
        const input = {
          focus: { x: p.x, y: p.y, z: p.z },
          yaw: p.yaw,
          pitch: p.pitch,
          aiming: false,
          side: 1 as const,
        };
        let c = cam.update(input, 1 / 60);
        for (let i = 1; i < SETTLE_FRAMES; i++) c = cam.update(input, 1 / 60);
        if (Math.hypot(c.x - p.x, c.z - p.z) < CLOSE) close++;
      }
      return close / poses.length;
    };

    const cameraWorld = new CameraWorld(PhysicsWorld, data);
    const now = new PhysicsCameraCollider();
    now.attach(cameraWorld);
    const before = new PhysicsCameraCollider();
    before.attach(full);
    const nowRate = closeRate(now);
    const beforeRate = closeRate(before);
    console.info(
      `[camera-poses] ring 1, ${POSES} poses: closer than ${CLOSE} m in ` +
        `${(nowRate * 100).toFixed(2)}% (before #277, colliding with trunks: ${(beforeRate * 100).toFixed(2)}%)`,
    );
    expect(nowRate).toBeLessThan(0.003);
    cameraWorld.dispose();
    full.dispose();
    ground.dispose();
  }, 120_000);
});
