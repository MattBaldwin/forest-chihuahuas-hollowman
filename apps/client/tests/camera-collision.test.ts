import { DEFAULT_MOVEMENT, FLAT_GROUND, initSim, Predictor, type StaticWorldData } from '@fch/sim';
import { GroundCoverType, LandmarkType, PoiPartType, TreeSpeciesType } from '@fch/content';
import { worldColliders } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  type CameraCollider,
  MeshCameraCollider,
  PhysicsCameraCollider,
} from '../src/camera/camera-collider';
import { DEFAULT_CAMERA, ThirdPersonCamera } from '../src/camera/third-person-camera';
import { gameContent } from '../src/content';
import { createSitesView } from '../src/scenes/flora/sites-view';
import { createTerrainView } from '../src/scenes/terrain-view';
import { worldForSeed, zones } from '../src/world';

beforeAll(async () => {
  await initSim();
});

const SPAWN = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true };

function predictorFor(staticWorld: StaticWorldData) {
  return new Predictor({ staticWorld }, { ...SPAWN, stamina: 1 });
}

function physicsCollider(predictor: Predictor): PhysicsCameraCollider {
  const collider = new PhysicsCameraCollider();
  collider.attach(predictor.physics);
  return collider;
}

/** Frames along a walk through the forest: the camera orbits as the player moves. */
function* walk(heightAt: (x: number, z: number) => number, frames: number) {
  for (let i = 0; i < frames; i++) {
    const t = i / frames;
    const x = Math.cos(t * Math.PI * 2) * (40 + 120 * t);
    const z = Math.sin(t * Math.PI * 2) * (40 + 120 * t);
    yield {
      focus: { x, y: heightAt(x, z), z },
      yaw: t * 37,
      pitch: Math.sin(t * 23) * 0.9,
      aiming: i % 200 > 150,
      side: (i % 300 > 150 ? -1 : 1) as 1 | -1,
    };
  }
}

describe('camera collision against the Rapier world', () => {
  // A log lying across the view 2 m behind the player (the camera looks along -Z from +Z).
  const LOG: StaticWorldData = {
    ...FLAT_GROUND,
    primitives: [
      {
        shape: { type: 'CAPSULE', halfHeight: 3, radius: 0.5 },
        position: { x: 0, y: 1.6, z: 2 },
        rotation: { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 },
      },
    ],
  };
  const base = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side: 1 as const };

  it('pulls in in front of a log between it and the player', () => {
    const predictor = predictorFor(LOG);
    const cam = new ThirdPersonCamera();
    cam.setCollider(physicsCollider(predictor));
    // One frame is enough: pull-in never lags behind the obstruction.
    const p = cam.update(base, 0.016);
    const face = 2 - 0.5;
    expect(p.z).toBeLessThanOrEqual(face - DEFAULT_CAMERA.collisionRadius + 1e-3);
    expect(p.z).toBeGreaterThan(0);
    predictor.dispose();
  });

  it('stays behind a player crawling under a low roof, and out of the roof (#333)', () => {
    // As low as they fit under, from 1 m ahead of where they start and 6 m deep.
    const { crouchHeight } = DEFAULT_MOVEMENT;
    const roof = crouchHeight + 0.02;
    const predictor = predictorFor({
      ...FLAT_GROUND,
      primitives: [
        {
          shape: { type: 'BOX', halfExtents: { x: 4, y: 0.2, z: 3 } },
          position: { x: 0, y: roof + 0.2, z: -4 },
        },
      ],
    });
    for (const aspect of [390 / 844, 844 / 390]) {
      const cam = new ThirdPersonCamera();
      cam.setCollider(physicsCollider(predictor));
      cam.setAspect(aspect);
      for (let i = 0; i < 120; i++) cam.update(base, 1 / 60);
      const stood = cam.camera.position.y;
      for (let t = 0; t < 7; t += 1 / 60) {
        // Down for 0.25 s, then forward at a sneak, out the far side.
        const z = -Math.max(0, t - 0.25) * 1.7;
        const p = cam.update(
          { ...base, focus: { x: 0, y: 0, z }, crouched: true, roofed: z < -0.65 && z > -7.35 },
          1 / 60,
        );
        expect(p.z, `behind them at ${z}`).toBeGreaterThan(z);
        const under = p.z > -7 && p.z < -1;
        if (under) expect(p.y, `out of the roof at ${z}`).toBeLessThan(roof - 0.05);
        // Its shoulder and boom had room: the view never collapses onto the head.
        expect(cam.boomLength, `boom at ${z}`).toBeGreaterThan(0.8);
      }
      for (let i = 0; i < 120; i++) cam.update({ ...base, focus: { x: 0, y: 0, z: 30 } }, 1 / 60);
      expect(cam.camera.position.y).toBeCloseTo(stood, 2);
    }
    predictor.dispose();
  });

  it('never cuts in on a player who stands up past what they crawled under (#333)', () => {
    // A fallen trunk 1.5 m up, across the way.
    const predictor = predictorFor({
      ...FLAT_GROUND,
      primitives: [
        {
          shape: { type: 'BOX', halfExtents: { x: 4, y: 0.25, z: 0.25 } },
          position: { x: 0, y: 1.75, z: -2 },
        },
      ],
    });
    for (const aspect of [390 / 844, 844 / 390]) {
      const cam = new ThirdPersonCamera();
      cam.setCollider(physicsCollider(predictor));
      cam.setAspect(aspect);
      for (let i = 0; i < 120; i++) cam.update(base, 1 / 60);
      const full = cam.boomLength;
      let last = cam.camera.position.clone();
      for (let t = 0; t < 7; t += 1 / 60) {
        const z = -Math.max(0, t - 0.25) * 1.7;
        const roofed = z < -1.4 && z > -2.6;
        const crouched = z > -2.6;
        cam.update({ ...base, focus: { x: 0, y: 0, z }, crouched, roofed }, 1 / 60);
        const now = cam.camera.position.clone();
        expect(cam.boomLength, `boom at ${z}`).toBeGreaterThan(full - 0.05);
        // Its own way up and down and the walk (m/s): no jump.
        expect(now.distanceTo(last) * 60, `at ${z}`).toBeLessThan(16);
        last = now;
      }
    }
    predictor.dispose();
  });

  it('never goes into the ground, looking up from low down or down from high up', () => {
    const predictor = predictorFor(FLAT_GROUND);
    const cam = new ThirdPersonCamera();
    cam.setCollider(physicsCollider(predictor));
    for (const pitch of [1.4, -1.3]) {
      for (let i = 0; i < 300; i++) cam.update({ ...base, pitch }, 0.016);
      expect(cam.camera.position.y).toBeGreaterThanOrEqual(DEFAULT_CAMERA.groundClearance - 1e-4);
    }
    predictor.dispose();
  });

  it('stays clear of every log, trunk and the ground on a forest walk', () => {
    const world = worldForSeed('client-terrain');
    const predictor = predictorFor(worldColliders(world));
    const collider = physicsCollider(predictor);
    const terrain = createTerrainView(world, zones());
    const cam = new ThirdPersonCamera();
    cam.setCollider(collider);
    let pulledIn = 0;
    let checked = 0;
    for (const input of walk(terrain.heightAt, 2000)) {
      const p = cam.update(input, 1 / 60);
      // Never under the terrain, and never inside a collider (a tiny sweep from the camera
      // would start in contact and return 0).
      expect(p.y).toBeGreaterThan(terrain.heightAt(p.x, p.z));
      // A path that ignores collision walks through trunks; skip frames whose pivot is inside
      // one, and frames where the boom is fully blocked (the camera then holds at `minDistance`
      // rather than entering the character's head, as it always has).
      const f = input.focus;
      const pivotInside = collider.sweepSphere(f.x, f.y + 1.6, f.z, 0, 1, 0, 1e-3, 0.25) === 0;
      if (!pivotInside && cam.boomLength > DEFAULT_CAMERA.minDistance + 1e-6) {
        expect(collider.sweepSphere(p.x, p.y, p.z, 0, 1, 0, 1e-3, 0.05)).not.toBe(0);
        checked++;
      }
      const free = Math.hypot(p.x - input.focus.x, p.z - input.focus.z);
      if (free < DEFAULT_CAMERA.aimDistance - 0.1) pulledIn++;
    }
    // The walk does pass trunks and logs, and most frames are checked.
    expect(pulledIn).toBeGreaterThan(0);
    expect(checked).toBeGreaterThan(1900);
    terrain.dispose();
    predictor.dispose();
  }, 60_000);

  it('detaches a disposed world', () => {
    const predictor = predictorFor(LOG);
    const collider = physicsCollider(predictor);
    expect(collider.attached).toBe(true);
    collider.detach(predictor.physics);
    expect(collider.sweepSphere(0, 1.6, 0, 0, 0, 1, 5, 0.25)).toBeNull();
    predictor.dispose();
  });
});

/**
 * Per-frame cost on the forest test seed: Three.js raycasts against the scene's collidable
 * meshes (what the camera did before #157) against sphere sweeps through the predictor's Rapier
 * world. Prints both; asserts the Rapier path is within the #157 budget of 0.3 ms per frame.
 */
describe('camera collision benchmark (forest seed)', () => {
  const FRAMES = 600;

  function bench(collider: CameraCollider, heightAt: (x: number, z: number) => number) {
    const cam = new ThirdPersonCamera();
    cam.setCollider(collider);
    const inputs = [...walk(heightAt, FRAMES)];
    for (const input of inputs.slice(0, 60)) cam.update(input, 1 / 60); // warm up the JIT
    const start = performance.now();
    for (const input of inputs) cam.update(input, 1 / 60);
    return (performance.now() - start) / FRAMES;
  }

  it('costs at most 0.3 ms per frame through Rapier', () => {
    const world = worldForSeed('client-terrain');
    const content = gameContent();
    const terrain = createTerrainView(world, zones());
    const sites = createSitesView({
      pois: world.pois,
      landmarks: world.landmarks,
      parts: content.all(PoiPartType),
      landmarkDefs: content.all(LandmarkType),
    });
    terrain.root.updateMatrixWorld(true);
    sites.root.updateMatrixWorld(true);
    const predictor = predictorFor(worldColliders(world));

    const rapierMs = bench(physicsCollider(predictor), terrain.heightAt);
    const meshMs = bench(
      new MeshCameraCollider([...terrain.collidables, ...sites.collidables]),
      terrain.heightAt,
    );
    const colliders = worldColliders(world);
    console.info(
      `[bench] camera collision, forest seed (${world.trees.x.length} trees, ${world.logs.length} logs, ` +
        `${colliders.primitives.length} static primitives, ` +
        `${content.all(TreeSpeciesType).length} species, ${content.all(GroundCoverType).length} cover kinds): ` +
        `Three.js raycasts ${meshMs.toFixed(3)} ms/frame (meshes only, no trees); ` +
        `Rapier sphere sweeps ${rapierMs.toFixed(3)} ms/frame (incl. trees)`,
    );
    expect(rapierMs).toBeLessThanOrEqual(0.3);
    terrain.dispose();
    sites.dispose();
    predictor.dispose();
  }, 60_000);
});
