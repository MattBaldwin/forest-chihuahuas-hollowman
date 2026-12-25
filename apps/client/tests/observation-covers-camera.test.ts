import { DEFAULT_OBSERVATION, observes, type Viewer } from '@fch/sim';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';

/**
 * #45: the sim decides who observes what from one stated field of view, never from a client's
 * "I see it". Snot Meat and Bark Skins move only when unobserved, so that field of view must
 * cover everything any phone could show: an upright phone sees a tall, narrow view from a raised,
 * tilted camera; a sideways one a short, wide view. Through the real camera rigs, every point on
 * either screen (out to the observation range) must count as observed. If a camera ever widens,
 * this fails until `DEFAULT_OBSERVATION` widens with it.
 */
const ASPECTS = {
  'upright phone': 390 / 844,
  'sideways phone': 844 / 390,
  'desktop 16:9': 16 / 9,
  'ultrawide 2.5:1': 2.5,
};
const PITCHES = [-0.6, -0.3, 0, 0.3, 0.6];
const DEPTHS = [1.5, 3, 6, 10, 20, 35, 58];

describe('the sim’s stated field of view covers every screen (#45)', () => {
  it.each(Object.entries(ASPECTS))('%s: everything on screen is observed', (_, aspect) => {
    const misses: string[] = [];
    for (const pitch of PITCHES) {
      const yaw = 0.7;
      const cam = new ThirdPersonCamera();
      cam.setAspect(aspect);
      const input = { focus: { x: 3, y: 0, z: -2 }, yaw, pitch, aiming: false, side: 1 as const };
      for (let i = 0; i < 400; i++) cam.update(input, 0.016);
      cam.camera.updateMatrixWorld();
      const eye = cam.camera.position.clone();
      const viewer: Viewer = {
        eid: 1,
        x: input.focus.x,
        y: input.focus.y + DEFAULT_OBSERVATION.eyeHeight,
        z: input.focus.z,
        yaw,
        pitch,
      };
      for (let sx = -1; sx <= 1.001; sx += 0.2) {
        for (let sy = -1; sy <= 1.001; sy += 0.2) {
          const dir = new Vector3(sx, sy, 0.5).unproject(cam.camera).sub(eye).normalize();
          for (const t of DEPTHS) {
            const p = eye.clone().addScaledVector(dir, t);
            const fromEyes = Math.hypot(p.x - viewer.x, p.y - viewer.y, p.z - viewer.z);
            if (fromEyes > DEFAULT_OBSERVATION.maxRange) continue;
            const seen = observes(
              viewer,
              p,
              Infinity,
              DEFAULT_OBSERVATION,
              () => true,
              () => 1,
            );
            if (!seen)
              misses.push(`pitch ${pitch} screen (${sx.toFixed(1)}, ${sy.toFixed(1)}) ${t} m`);
          }
        }
      }
    }
    expect(misses).toEqual([]);
  });

  it('is not everything: what is behind the camera is not observed', () => {
    const viewer: Viewer = { eid: 1, x: 0, y: 1.6, z: 0, yaw: 0, pitch: 0 };
    const behindCamera = { x: 0, y: 1.6, z: 10 }; // the player faces -Z
    const beside = { x: 30, y: 1.6, z: 8 };
    for (const p of [behindCamera, beside]) {
      expect(
        observes(
          viewer,
          p,
          Infinity,
          DEFAULT_OBSERVATION,
          () => true,
          () => 1,
        ),
      ).toBe(false);
    }
  });
});
