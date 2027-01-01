import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera, type CameraInput } from '../src/camera/third-person-camera';

/** #484: struck down in a fight, the view sinks to the body slowly and from no higher than it was. */
const DEG = 180 / Math.PI;

describe.each([
  ['upright', 390 / 844],
  ['sideways', 844 / 390],
] as const)('struck down in a fight, %s', (_, aspect) => {
  it.each([60, 30, 20])('sinks slowly, never steeply, with those round them in it (%i)', (rate) => {
    const cam = new ThirdPersonCamera();
    cam.setAspect(aspect);
    const focus = { x: 0, y: 0, z: 0 };
    const foe = { x: 0.3, y: 0, z: -1.4 };
    const fight: CameraInput = {
      focus,
      yaw: 0,
      pitch: -0.05,
      aiming: false,
      side: 1,
      fighting: true,
      still: true,
      foe,
    };
    for (let i = 0; i < 4 * rate; i++) cam.update(fight, 1 / rate);
    const way = new Vector3();
    const steep = () => -Math.asin(cam.camera.getWorldDirection(way).y) * DEG;
    const height = cam.camera.position.y;
    let was = steep();
    let fastest = 0;
    for (let i = 1; i <= 3 * rate; i++) {
      cam.update({ ...fight, downed: true }, 1 / rate);
      cam.camera.updateMatrixWorld();
      const now = steep();
      fastest = Math.max(fastest, Math.abs(now - was) * rate);
      was = now;
      expect(now).toBeLessThanOrEqual(43);
      expect(Math.abs(cam.camera.position.y - height)).toBeLessThan(0.9);
      // The heads of whoever stands a step and a half round them, but for right at the camera.
      for (const [x, z] of [
        [0.3, -1.4],
        [-1.3, -0.6],
        [1.2, -0.8],
      ] as const) {
        const head = new Vector3(x, 1.7, z).project(cam.camera);
        expect(Math.max(Math.abs(head.x), Math.abs(head.y))).toBeLessThan(1);
      }
    }
    expect(was).toBeLessThanOrEqual(40);
    // (It was 180 to 220 degrees a second: that read as the camera falling over.)
    expect(fastest).toBeLessThan(60);
  });
});
