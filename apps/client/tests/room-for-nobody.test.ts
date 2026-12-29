import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type CameraInput, ThirdPersonCamera } from '../src/camera/third-person-camera';

/*
 * The picture makes room for whom the player fights (#310), but not for someone it cannot show: a
 * chaser out of the picture had a sprinting player run on under the buttons for as long as they
 * kept up.
 */
describe.each([
  ['upright', 390 / 844],
  ['sideways', 844 / 390],
])('someone who keeps up with the player, the phone %s', (_, aspect) => {
  it.each([2, 2.6, 3.3, 4.5])('%s m off, on any side', (off) => {
    let unseen = 0;
    for (let degrees = 0; degrees < 360; degrees += 10) {
      const camera = new ThirdPersonCamera();
      camera.setAspect(aspect);
      const bearing = (degrees * Math.PI) / 180;
      const at = { x: 0, y: 0, z: 0 };
      const foe = { x: Math.sin(bearing) * off, y: 0, z: 0 };
      const input: CameraInput = {
        ...{ focus: at, yaw: 0, pitch: 0, aiming: false, side: 1 },
        ...{ fighting: true, foe },
      };
      for (let i = 0; i < 180; i++) {
        at.z -= 0.08;
        foe.z = at.z - Math.cos(bearing) * off;
        camera.update(input, 1 / 60);
      }
      camera.camera.updateMatrixWorld(true);
      const across = (x: number, z: number) => {
        const p = new Vector3(x, 1, z).project(camera.camera);
        return p.z < 1 ? (p.x + 1) / 2 : Infinity;
      };
      const [left, right] = [across(foe.x - 0.28, foe.z), across(foe.x + 0.28, foe.z)];
      if (left < 1 && right > 0) continue;
      unseen++;
      const me = across(at.x, at.z);
      expect.soft(me, `${degrees} degrees to the right`).toBeGreaterThan(0.33);
      expect.soft(me, `${degrees} degrees to the right`).toBeLessThan(0.55);
    }
    if (off > 4) expect(unseen).toBeGreaterThan(3);
  });
});
