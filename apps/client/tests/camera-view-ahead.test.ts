import { GroundCoverType, TreeSpeciesType } from '@fch/content';
import { FLAT_GROUND, initSim, PhysicsWorld } from '@fch/sim';
import { type CoverSet, type TreeSet, worldColliders } from '@fch/worldgen';
import { type Object3D, Raycaster, Vector2, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { PhysicsCameraCollider } from '../src/camera/camera-collider';
import { CameraWorld } from '../src/camera/camera-world';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { gameContent } from '../src/content';
import { occlusionCut } from '../src/engine/look/occluder-fade';
import { createVegetationView } from '../src/scenes/flora/vegetation-view';
import { worldForSeed, zones } from '../src/world';

/**
 * #277: with trunks no longer pulling the camera in, a conifer behind the player can stand in
 * front of the camera, and its branches black out the view ahead (the supervisor's review of the
 * first captures). The fade now also cuts along the crosshair's line of sight and fades
 * vegetation close to the camera.
 *
 * Measure: for seeded ring 1 poses, the share of a square box around the crosshair (30% of the
 * screen's width) in which vegetation within 3 m of the camera is still drawn, with the fade's
 * old rule (a window to the chest only) and the new one. The real tree geometry is raycast (leaf
 * cards count as solid, so this overstates coverage alike before and after).
 */
beforeAll(async () => {
  await initSim();
});

const POSES = 3000;
const NEAR = 3;
const GRID = 7;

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

/** One tree of the world's, moved to (x, 0, z). */
function oneTree(trees: TreeSet, i: number, x: number, z: number): TreeSet {
  const one = (v: Float32Array, value?: number) => Float32Array.of(value ?? v[i]!);
  return {
    species: trees.species,
    kinds: trees.kinds,
    perches: trees.perches,
    speciesIndex: Uint8Array.of(trees.speciesIndex[i]!),
    x: Float32Array.of(x),
    y: Float32Array.of(0),
    z: Float32Array.of(z),
    yaw: one(trees.yaw),
    height: one(trees.height),
    radius: one(trees.radius),
  };
}

const NO_COVER: CoverSet = {
  kinds: [],
  kind: new Uint8Array(0),
  x: new Float32Array(0),
  y: new Float32Array(0),
  z: new Float32Array(0),
  yaw: new Float32Array(0),
  size: new Float32Array(0),
};

/** Share of the crosshair box with near vegetation still drawn: [old rule, new rule]. */
function boxCoverage(
  cam: ThirdPersonCamera,
  root: Object3D,
  feet: { x: number; y: number; z: number },
  aspect: number,
): [number, number] {
  const ray = new Raycaster();
  const ndc = new Vector2();
  const fwd = new Vector3();
  const eye = cam.camera.position.clone();
  cam.camera.updateMatrixWorld();
  cam.camera.getWorldDirection(fwd);
  root.updateMatrixWorld(true);
  // The crosshair: where the look direction lands on screen (the lens shift moves it).
  const aimAt = eye.clone().addScaledVector(fwd, 50).project(cam.camera);
  const half = 0.3; // 30% of the width, in NDC x
  const halfY = half * aspect; // the same size in pixels
  const view = { fwd, near: true };
  let before = 0;
  let after = 0;
  for (let i = 0; i < GRID; i++)
    for (let j = 0; j < GRID; j++) {
      ndc.set(
        aimAt.x + half * ((2 * i) / (GRID - 1) - 1),
        aimAt.y + halfY * ((2 * j) / (GRID - 1) - 1),
      );
      ray.setFromCamera(ndc, cam.camera);
      ray.far = NEAR;
      const hits = ray.intersectObject(root, true);
      if (hits.some((h) => occlusionCut(h.point, eye, feet) < 0.5)) before++;
      if (hits.some((h) => occlusionCut(h.point, eye, feet, undefined, view) < 0.5)) after++;
    }
  return [before / (GRID * GRID), after / (GRID * GRID)];
}

const ASPECTS = [
  ['portrait', 390 / 844],
  ['landscape', 844 / 390],
] as const;

describe('the view ahead past one tree behind the player (#277)', () => {
  for (const kind of ['CONIFER', 'HARDWOOD'] as const) {
    it(`keeps the crosshair box clear behind a ${kind.toLowerCase()}`, () => {
      const world = worldForSeed('client-terrain');
      const content = gameContent();
      const t = world.trees;
      // The widest tree of that kind in the world.
      let pick = -1;
      for (let i = 0; i < t.x.length; i++) {
        if (t.kinds[t.speciesIndex[i]!] !== kind) continue;
        if (pick < 0 || t.radius[i]! > t.radius[pick]!) pick = i;
      }
      expect(pick).toBeGreaterThanOrEqual(0);
      const cameraWorld = new CameraWorld(PhysicsWorld, FLAT_GROUND);
      const collider = new PhysicsCameraCollider();
      collider.attach(cameraWorld);
      const rows: string[] = [];
      let worstAfter = 0;
      let worstBefore = 0;
      for (const [name, aspect] of ASPECTS) {
        // The camera looks along -Z from +Z: the trunk on the boom's line, at several depths.
        for (const depth of [1.2, 1.8, 2.4, 3.0, 3.8]) {
          const vegetation = createVegetationView({
            trees: oneTree(t, pick, 0.5, depth),
            cover: NO_COVER,
            species: content.all(TreeSpeciesType),
            groundCover: content.all(GroundCoverType),
            drawDistance: 120,
          });
          const cam = new ThirdPersonCamera();
          cam.setAspect(aspect);
          cam.setCollider(collider);
          const input = {
            focus: { x: 0, y: 0, z: 0 },
            yaw: 0,
            pitch: 0,
            aiming: false,
            side: 1 as const,
          };
          for (let i = 0; i < 120; i++) cam.update(input, 1 / 60);
          vegetation.update({ x: cam.camera.position.x, z: cam.camera.position.z });
          const [before, after] = boxCoverage(cam, vegetation.root, input.focus, aspect);
          rows.push(
            `${name} ${depth} m: ${(before * 100).toFixed(0)}% -> ${(after * 100).toFixed(0)}%`,
          );
          worstBefore = Math.max(worstBefore, before);
          worstAfter = Math.max(worstAfter, after);
          vegetation.dispose();
        }
      }
      console.info(
        `[view-ahead] ${kind.toLowerCase()} (r ${t.radius[pick]!.toFixed(2)} m, h ${t.height[pick]!.toFixed(1)} m): ${rows.join('; ')}`,
      );
      collider.attach(null);
      cameraWorld.dispose();
      expect(worstAfter).toBeLessThanOrEqual(0.2);
      // Without the new cut the tree does cover the view ahead.
      expect(worstBefore).toBeGreaterThan(0.2);
    }, 60_000);
  }
});

describe('the view ahead past a tree behind the player (#277)', () => {
  it('keeps the box around the crosshair clear of near vegetation', () => {
    const world = worldForSeed('client-terrain');
    const data = worldColliders(world);
    const content = gameContent();
    const vegetation = createVegetationView({
      trees: world.trees,
      cover: world.cover,
      species: content.all(TreeSpeciesType),
      groundCover: content.all(GroundCoverType),
      drawDistance: 120,
    });
    const ring1 = zones().find((z) => z.ring === 1)!;
    const full = new PhysicsWorld(1 / 20);
    full.addStaticWorld(data);
    full.step();
    const cameraWorld = new CameraWorld(PhysicsWorld, data);
    const collider = new PhysicsCameraCollider();
    collider.attach(cameraWorld);

    const random = rng(2770);
    const poses: { x: number; y: number; z: number; yaw: number; pitch: number }[] = [];
    while (poses.length < POSES) {
      const r = Math.sqrt(
        ring1.innerRadius ** 2 + random() * (ring1.outerRadius ** 2 - ring1.innerRadius ** 2),
      );
      const a = random() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const yaw = random() * Math.PI * 2 - Math.PI;
      const pitch = -0.3 + random() * 0.6;
      const y = full.groundHeightAt(x, z);
      if (y === null) continue;
      if (full.sweepStaticSphere(x, y + 1, z, 0, 1, 0, 1e-3, 0.45) === 0) continue;
      poses.push({ x, y, z, yaw, pitch });
    }

    const ray = new Raycaster();
    const ndc = new Vector2();
    const fwd = new Vector3();
    const aimAt = new Vector3();
    const results: Record<string, { before: number[]; after: number[] }> = {};
    for (const [name, aspect] of [
      ['portrait', 390 / 844],
      ['landscape', 844 / 390],
    ] as const) {
      const before: number[] = [];
      const after: number[] = [];
      for (const p of poses) {
        const cam = new ThirdPersonCamera();
        cam.setAspect(aspect);
        cam.setCollider(collider);
        const input = {
          focus: { x: p.x, y: p.y, z: p.z },
          yaw: p.yaw,
          pitch: p.pitch,
          aiming: false,
          side: 1 as const,
        };
        for (let i = 0; i < 90; i++) cam.update(input, 1 / 60);
        const eye = cam.camera.position.clone();
        cam.camera.updateMatrixWorld();
        cam.camera.getWorldDirection(fwd);
        vegetation.update({ x: eye.x, z: eye.z });
        vegetation.root.updateMatrixWorld(true);
        // The crosshair: where the look direction lands on screen (the lens shift moves it).
        aimAt.copy(eye).addScaledVector(fwd, 50).project(cam.camera);
        const half = 0.3; // 30% of the width, in NDC x
        const halfY = half * aspect; // the same size in pixels
        let coveredBefore = 0;
        let coveredAfter = 0;
        for (let i = 0; i < GRID; i++)
          for (let j = 0; j < GRID; j++) {
            ndc.set(
              aimAt.x + half * ((2 * i) / (GRID - 1) - 1),
              aimAt.y + halfY * ((2 * j) / (GRID - 1) - 1),
            );
            ray.setFromCamera(ndc, cam.camera);
            ray.far = NEAR;
            const hits = ray.intersectObject(vegetation.root, true);
            const view = { fwd, near: true };
            if (hits.some((h) => occlusionCut(h.point, eye, p) < 0.5)) coveredBefore++;
            if (hits.some((h) => occlusionCut(h.point, eye, p, undefined, view) < 0.5))
              coveredAfter++;
          }
        before.push(coveredBefore / (GRID * GRID));
        after.push(coveredAfter / (GRID * GRID));
      }
      results[name] = { before, after };
    }

    const mean = (v: number[]) => (v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0);
    for (const [name, { before, after }] of Object.entries(results)) {
      // Poses with a tree in front of the camera at all (the old rule left something drawn).
      const blocked = before.map((b, i) => (b > 0 ? i : -1)).filter((i) => i >= 0);
      const worst = (v: number[]) => blocked.filter((i) => v[i]! > 0.5).length;
      console.info(
        `[view-ahead] ${name}, ${POSES} poses: near vegetation over the crosshair box ` +
          `${(mean(before) * 100).toFixed(1)}% -> ${(mean(after) * 100).toFixed(1)}%; ` +
          `in the ${blocked.length} poses with a tree in front of the camera ` +
          `${(mean(blocked.map((i) => before[i]!)) * 100).toFixed(1)}% -> ` +
          `${(mean(blocked.map((i) => after[i]!)) * 100).toFixed(1)}%; ` +
          `poses with over half the box covered ${worst(before)} -> ${worst(after)}`,
      );
      expect(mean(after)).toBeLessThan(mean(before) * 0.5 + 1e-9);
      expect(worst(after)).toBe(0);
    }
    vegetation.dispose();
    collider.attach(null);
    cameraWorld.dispose();
    full.dispose();
  }, 300_000);
});
