import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { LOOK_UP_MAX } from '../src/input/look';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';

/*
 * The fight camera (#393, the supervisor): looking up in a fight, the camera sank under the
 * player's chest and looked at the sky, the foe out of view. In a fight it never goes below the
 * hips nor looks above level, upright and sideways, wherever the foe is; and it eases into and
 * out of that, with no snap as the fight starts or ends.
 */

const HIPS = 0.9;
const foes = [-3, -1, 0, 1, 3].flatMap((x) =>
  [-3, -1.2, -0.6, 0.5, 2].map((z) => ({ x, y: 0, z })),
);

describe('the fight camera never under the hips nor looking up', () => {
  for (const [name, aspect] of [
    ['upright', 390 / 844],
    ['sideways', 844 / 390],
  ] as const)
    it(name, () => {
      const fwd = new Vector3();
      for (const pitch of [0, 0.3, LOOK_UP_MAX])
        for (const foe of foes)
          for (const striking of [false, true]) {
            const cam = new ThirdPersonCamera();
            cam.setAspect(aspect);
            const input = {
              focus: { x: 0, y: 0, z: 0 },
              yaw: 0,
              pitch,
              aiming: false,
              side: 1 as const,
              fighting: true,
              striking,
              foe,
            };
            for (let i = 0; i < 240; i++) cam.update(input, 1 / 60);
            cam.camera.getWorldDirection(fwd);
            expect(cam.camera.position.y).toBeGreaterThan(HIPS);
            expect(fwd.y).toBeLessThanOrEqual(0.01);
          }
    });

  it('eases in and out: no jump as a fight starts or ends, looking up', () => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(390 / 844);
    const base = {
      focus: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: LOOK_UP_MAX,
      aiming: false,
      side: 1 as const,
      foe: { x: 0.5, y: 0, z: -1.2 },
    };
    const prev = new Vector3();
    let step = -1;
    for (let i = 0; i < 600; i++) {
      const fighting = i >= 120 && i < 360;
      prev.copy(cam.camera.position);
      cam.update({ ...base, fighting }, 1 / 60);
      const now = cam.camera.position.distanceTo(prev);
      if (i > 60) {
        // Never faster than about 9 m/s, and no frame's step far from the last one's: a glide,
        // not a cut.
        expect(now).toBeLessThan(0.15);
        expect(Math.abs(now - step)).toBeLessThan(0.03);
      }
      step = now;
    }
  });
});
