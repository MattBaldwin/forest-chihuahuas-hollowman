import { initSim, Predictor, type StaticWorldData } from '@fch/sim';
import { worldColliders } from '@fch/worldgen';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { PhysicsCameraCollider } from '../src/camera/camera-collider';
import { DOWNED_BODY_HEIGHT as BODY_Y } from '../src/camera/downed-view';
import { DEFAULT_CAMERA, ThirdPersonCamera } from '../src/camera/third-person-camera';
import { createTerrainView } from '../src/scenes/terrain-view';
import { worldForSeed, zones } from '../src/world';

/*
 * The camera while the local player is down (#393, the supervisor: in the joined build it looked
 * up at the sky from below). For the whole time down it stays above the ground and has the body
 * in view, seen from above: on flat ground and on slopes, upright and sideways, however the look
 * was tilted (steeply up) and whatever fight the player went down in.
 */

beforeAll(async () => {
  await initSim();
});

const SPAWN = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, grounded: true };

describe('the camera while down', () => {
  const world = worldForSeed('client-terrain');
  const staticWorld: StaticWorldData = worldColliders(world);
  const terrain = createTerrainView(world, zones());
  const slope = (x: number, z: number) =>
    Math.hypot(
      terrain.heightAt(x + 1, z) - terrain.heightAt(x - 1, z),
      terrain.heightAt(x, z + 1) - terrain.heightAt(x, z - 1),
    ) / 2;

  // Spots on a ring round camp: the flattest and the steepest of them.
  const ring = Array.from({ length: 1600 }, (_, i) => ({
    x: ((i % 40) - 20) * 9,
    z: (Math.floor(i / 40) - 20) * 9,
  })).sort((a, b) => slope(a.x, a.z) - slope(b.x, b.z));
  const spots = [...ring.slice(0, 3), ...ring.slice(-5)];

  it('includes slopes', () => {
    expect(slope(spots.at(-1)!.x, spots.at(-1)!.z)).toBeGreaterThan(0.2);
  });

  for (const [orientation, aspect] of [
    ['upright', 390 / 844],
    ['sideways', 844 / 390],
  ] as const) {
    it(`${orientation}: above the ground, the body in view and seen from above, the whole time`, () => {
      const predictor = new Predictor({ staticWorld }, { ...SPAWN, stamina: 1 });
      const collider = new PhysicsCameraCollider();
      collider.attach(predictor.physics);
      const ndc = new Vector3();
      for (const spot of spots) {
        for (const yaw of [0, 1.7, 3.3, 4.9]) {
          const cam = new ThirdPersonCamera();
          cam.setCollider(collider);
          cam.setAspect(aspect);
          const focus = { x: spot.x, y: terrain.heightAt(spot.x, spot.z), z: spot.z };
          // Upright and fighting, looking steeply up, at the moment of the fall.
          const fight = {
            focus,
            yaw,
            pitch: 1.4,
            aiming: false,
            side: 1 as const,
            fighting: true,
            striking: true,
            foe: { x: focus.x + 1, y: focus.y, z: focus.z - 1 },
          };
          for (let i = 0; i < 30; i++) cam.update(fight, 1 / 60);
          // Down: 3 s, the player still dragging the look up.
          for (let i = 0; i < 180; i++) {
            const p = cam.update({ ...fight, downed: true }, 1 / 60);
            if (i < 60) continue; // the camera eases over the first second
            expect(p.y).toBeGreaterThan(terrain.heightAt(p.x, p.z));
            expect(p.y).toBeGreaterThan(focus.y + BODY_Y);
            cam.camera.updateMatrixWorld();
            ndc.set(focus.x, focus.y + BODY_Y, focus.z).project(cam.camera);
            if (Math.abs(ndc.x) >= 1 || Math.abs(ndc.y) >= 1)
              throw new Error(
                `${orientation} spot ${spot.x},${spot.z} slope ${slope(spot.x, spot.z).toFixed(2)} yaw ${yaw} frame ${i}: ndc ${ndc.x.toFixed(2)},${ndc.y.toFixed(2)} cam ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} body ${focus.y.toFixed(2)} dist ${Math.hypot(p.x - focus.x, p.z - focus.z).toFixed(2)}`,
              );
            expect(Math.abs(ndc.x)).toBeLessThan(1);
            expect(Math.abs(ndc.y)).toBeLessThan(1);
            expect(ndc.z).toBeLessThan(1);
          }
          // It looks down: the view's forward has a downward part.
          const forward = new Vector3();
          cam.camera.getWorldDirection(forward);
          expect(forward.y).toBeLessThan(0);
        }
      }
      expect(DEFAULT_CAMERA.groundClearance).toBeGreaterThan(0);
      predictor.dispose();
    });
  }
});
