import { initSim, Predictor, type StaticWorldData } from '@fch/sim';
import { worldColliders } from '@fch/worldgen';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { PhysicsCameraCollider } from '../src/camera/camera-collider';
import { DOWNED_BODY_HEIGHT as BODY_Y } from '../src/camera/downed-view';
import { EnemyOpening, playerInSight } from '../src/camera/teammate-fade';
import {
  DEFAULT_CAMERA,
  ThirdPersonCamera,
  type CameraInput,
} from '../src/camera/third-person-camera';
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
            expect(p.y).toBeGreaterThan(terrain.heightAt(p.x, p.z));
            // Above the body once the view has gone over (`DOWN_EASE_S`, the supervisor: 8 to 10
            // frames, no jump); in view from the first frame.
            if (i >= 10) expect(p.y).toBeGreaterThan(focus.y + BODY_Y);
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

  /*
   * From the blow that puts them down to getting up (the combat lane's film c, 18 frames of empty
   * ground: the fight's lens shift carried the body off the screen's edge while the camera already
   * looked at it). Every frame, from the first one down: the whole body lying on the ground in the
   * picture, in a crowd that made the fight's camera make room, with the foes standing round it,
   * upright and sideways, flat and on slopes; and on waking, the player standing in the picture.
   */
  for (const [orientation, aspect] of [
    ['upright', 390 / 844],
    ['sideways', 844 / 390],
  ] as const) {
    it(`${orientation}: the body in the picture in every frame from the blow to waking, in a crowd`, () => {
      const predictor = new Predictor({ staticWorld }, { ...SPAWN, stamina: 1 });
      const collider = new PhysicsCameraCollider();
      collider.attach(predictor.physics);
      const ndc = new Vector3();
      const worst = { x: 0, frame: -1 };
      for (const spot of [spots[0]!, spots.at(-1)!, spots.at(-3)!]) {
        for (const yaw of [0, 2.2, 4.4]) {
          const cam = new ThirdPersonCamera();
          cam.setCollider(collider);
          cam.setAspect(aspect);
          const y = (x: number, z: number) => terrain.heightAt(x, z);
          const focus = { x: spot.x, y: y(spot.x, spot.z), z: spot.z };
          // Three round them, a step or two away: in front to one side, beside, and behind.
          const at = (a: number, r: number) => {
            const x = focus.x + Math.sin(yaw + a) * r;
            const z = focus.z - Math.cos(yaw + a) * r;
            return { x, y: y(x, z), z };
          };
          const foes = [at(0.6, 1.1), at(-1.4, 1.3), at(2.8, 1.6)];
          const fight: CameraInput = {
            focus,
            yaw,
            pitch: 0.2,
            aiming: false,
            side: 1,
            fighting: true,
            foe: foes[0]!,
            other: foes[1]!,
          };
          // A fight with dodges and blows, the camera making room for the crowd.
          for (let i = 0; i < 90; i++)
            cam.update(
              { ...fight, striking: i % 20 < 8, past: i % 30 < 10 ? 1 : 0, sprinting: false },
              1 / 60,
            );
          const inPicture = (x: number, py: number, z: number, frame: number, what: string) => {
            cam.camera.updateMatrixWorld();
            ndc.set(x, py, z).project(cam.camera);
            const out = Math.max(Math.abs(ndc.x), Math.abs(ndc.y));
            if (out > worst.x) Object.assign(worst, { x: out, frame });
            if (out >= 1 || ndc.z >= 1)
              throw new Error(
                `${orientation} ${what} spot ${spot.x},${spot.z} slope ${slope(spot.x, spot.z).toFixed(2)} yaw ${yaw} frame ${frame}: ndc ${ndc.x.toFixed(2)},${ndc.y.toFixed(2)},${ndc.z.toFixed(2)}`,
              );
          };
          // Down for 3 s, from the very first frame: its middle and all round it (head and feet lie
          // within 0.8 m of the middle, whichever way it fell).
          for (let i = 0; i < 180; i++) {
            const p = cam.update({ ...fight, striking: true, past: 1, downed: true }, 1 / 60);
            expect(p.y).toBeGreaterThan(terrain.heightAt(p.x, p.z));
            inPicture(focus.x, focus.y + BODY_Y, focus.z, i, 'body');
            // All of it from the tenth frame, a sixth of a second into the fall, before anybody lies
            // there: sideways on a steep slope a standing view does not show the ground downhill, and bringing it in on the first frame was a jump of up to
            // 16 % of the screen (no frame jumps, below).
            if (i >= 9)
              for (let k = 0; k < 8; k++) {
                const bx = focus.x + Math.sin((k * Math.PI) / 4) * 0.8;
                const bz = focus.z + Math.cos((k * Math.PI) / 4) * 0.8;
                inPicture(bx, y(bx, bz) + 0.15, bz, i, `body edge ${k}`);
              }
            // A foe standing between the camera and the body, its line passing through them below
            // their head (a Bark Skin, 2.4 m), is asked to fade: with the combat stack (#372) enemies
            // stay solid and one before a fallen player goes faint whole (`EnemyOpening`), within
            // half a second.
            for (const f of foes) {
              const ex = focus.x - p.x;
              const ez = focus.z - p.z;
              const along = ((f.x - p.x) * ex + (f.z - p.z) * ez) / (ex * ex + ez * ez);
              const off = Math.hypot(f.x - p.x - ex * along, f.z - p.z - ez * along);
              const line = p.y + (focus.y + BODY_Y - p.y) * along;
              if (along > 0.1 && along < 0.9 && off < 0.3 && line < f.y + 2.4 - 0.1) {
                const opening = new EnemyOpening();
                const seen = playerInSight(f, 2.4, p, focus, true);
                for (let t = 0; t < 30; t++) opening.update(seen, 1 / 60, false, true);
                expect(opening.solid).toBeLessThan(0.75);
              }
            }
          }
          // Up again: standing, no longer fighting, in the picture every frame.
          for (let i = 0; i < 90; i++) {
            cam.update({ ...fight, fighting: false, foe: null, other: null }, 1 / 60);
            inPicture(focus.x, focus.y + 0.9, focus.z, 180 + i, 'standing');
          }
        }
      }
      expect(worst.x).toBeLessThan(1);
      predictor.dispose();
    });
  }

  /*
   * No jump going down or waking (the supervisor, on 8fdc7259): the view goes over to the downed
   * one in 10 frames, the lens shift going as the aim comes onto the body, and back the same way.
   * At once, the picture moved 30 % to several screens' height in the one frame (the aim, the
   * capped tilt and the lens all at once). Measured: from 10 frames before the fall to 60 after,
   * and the same for waking, how much the body's middle and a point on the ground before it change
   * their speed across the screen from one frame to the next (in screen heights per frame), where
   * they are in the picture. The ease's own change of speed is about 4 · travel / 10², 2.4 to 3 %
   * of a screen sideways in a crowd. Upright at most 3.0 % here; sideways 4.9 % (a crowd, the
   * fight's own easing on top), and 7.1 % waking on the steepest slope, where the boom meets the
   * ground as the look tilts back up (3.1 % with no ground), as it does when the player tilts it.
   */
  for (const [orientation, aspect, most] of [
    ['upright', 390 / 844, 0.035],
    ['sideways', 844 / 390, 0.08],
  ] as const) {
    it(`${orientation}: going down and waking, the picture eases over, no frame jumps`, () => {
      const predictor = new Predictor({ staticWorld }, { ...SPAWN, stamina: 1 });
      const collider = new PhysicsCameraCollider();
      collider.attach(predictor.physics);
      const ndc = new Vector3();
      let worst = 0;
      for (const spot of [spots[0]!, spots.at(-1)!, spots.at(-3)!]) {
        for (const yaw of [0, 2.2, 4.4]) {
          for (const crowd of [false, true]) {
            const cam = new ThirdPersonCamera();
            cam.setCollider(collider);
            cam.setAspect(aspect);
            const y = (x: number, z: number) => terrain.heightAt(x, z);
            const focus = { x: spot.x, y: y(spot.x, spot.z), z: spot.z };
            const at = (a: number, r: number) => {
              const x = focus.x + Math.sin(yaw + a) * r;
              const z = focus.z - Math.cos(yaw + a) * r;
              return { x, y: y(x, z), z };
            };
            const ground = at(0, 1.2);
            const body = { x: focus.x, y: focus.y + BODY_Y, z: focus.z };
            const fight: CameraInput = {
              focus,
              yaw,
              pitch: 0.2,
              aiming: false,
              side: 1,
              fighting: crowd,
              foe: crowd ? at(0.6, 1.1) : null,
              other: crowd ? at(-1.4, 1.3) : null,
            };
            // Where each point is on the screen, in screen heights (NaN outside the picture).
            const track: number[][] = [];
            const step = (input: CameraInput) => {
              cam.update(input, 1 / 60);
              cam.camera.updateMatrixWorld();
              const row: number[] = [];
              for (const p of [body, ground]) {
                ndc.set(p.x, p.y, p.z).project(cam.camera);
                const inside = Math.abs(ndc.x) < 1 && Math.abs(ndc.y) < 1 && ndc.z < 1;
                row.push(inside ? (ndc.x * aspect) / 2 : Number.NaN, ndc.y / 2);
              }
              track.push(row);
            };
            for (let i = 0; i < 90; i++)
              step({
                ...fight,
                striking: crowd && i % 20 < 8,
                past: crowd && i % 30 < 10 ? 1 : 0,
              });
            const fell = track.length;
            for (let i = 0; i < 180; i++) step({ ...fight, downed: true });
            const woke = track.length;
            for (let i = 0; i < 90; i++)
              step({ ...fight, fighting: false, foe: null, other: null });
            for (const from of [fell, woke]) {
              for (let i = from - 10; i < from + 60; i++) {
                for (const k of [0, 2]) {
                  const [a, b, c] = [track[i - 2]!, track[i - 1]!, track[i]!];
                  const change = Math.hypot(
                    c[k]! - 2 * b[k]! + a[k]!,
                    c[k + 1]! - 2 * b[k + 1]! + a[k + 1]!,
                  );
                  if (!Number.isNaN(change)) worst = Math.max(worst, change);
                  if (change > most)
                    throw new Error(
                      `${orientation} spot ${spot.x},${spot.z} yaw ${yaw} crowd ${crowd} ${from === fell ? 'down' : 'waking'} frame ${i - from} ${k ? 'ground' : 'body'}: ${(change * 100).toFixed(1)} %`,
                    );
                }
              }
            }
          }
        }
      }
      expect(worst).toBeGreaterThan(0.005);
      predictor.dispose();
    });
  }

  /* A leap in size (the supervisor, on the combat lane's film c): at 30 frames a second the player
   * changes size by at most 5 % from one frame to the next, going down and waking. */
  for (const [orientation, aspect] of [
    ['upright', 390 / 844],
    ['sideways', 844 / 390],
  ] as const) {
    it(`${orientation}: the player's size changes by at most 5 % a frame`, () => {
      const cam = new ThirdPersonCamera();
      cam.setAspect(aspect);
      const at = new Vector3();
      const fight: CameraInput = {
        focus: { x: 0, y: 0, z: 0 },
        yaw: 0,
        pitch: 0,
        aiming: false,
        side: 1,
        fighting: true,
        foe: { x: 0.9, y: 0, z: 0.9 },
        other: { x: -1.2, y: 0, z: 0 },
      };
      const size = (downed: boolean) => {
        cam.update({ ...fight, downed }, 1 / 30);
        cam.camera.updateMatrixWorld();
        at.set(0, 0.8, 0).applyMatrix4(cam.camera.matrixWorldInverse);
        return -1 / at.z;
      };
      for (let i = 0; i < 240; i++) size(false);
      let last = size(false);
      let most = 0;
      for (let i = 0; i < 180; i++) {
        const now = size(i < 90);
        most = Math.max(most, Math.abs(now / last - 1));
        last = now;
      }
      expect(most).toBeGreaterThan(0.005);
      expect(most).toBeLessThanOrEqual(0.05);
    });
  }
});
