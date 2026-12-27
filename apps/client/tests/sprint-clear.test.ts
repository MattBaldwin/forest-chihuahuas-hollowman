import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BUTTONS_AT, type CameraInput, ThirdPersonCamera } from '../src/camera/third-person-camera';

/*
 * A player who sprints past an enemy and on (#310) is clear of the buttons within 0.7 s, and stays
 * so. The picture made room for the one it left behind, and meant to lift the player over the
 * buttons for it; it comes up slowly, so in a reviewed film they ran on under them for two seconds.
 */
const FPS = 60;
const SPRINT = 6.4;
const CHASER = 5.6;

/** Per frame, from the start of the sprint: how far towards the buttons the player's middle is (NDC). */
function sprint(aspect: number, side: 1 | -1, lean: number, far: number): number[] {
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  const at = { x: 0, y: 0, z: 0 };
  const foe = { x: 0, y: 0, z: -far };
  const input: CameraInput = {
    ...{ focus: at, yaw: 0, pitch: 0, aiming: false, side },
    ...{ fighting: true, foe, sprinting: false },
  };
  const p = new Vector3();
  const out: number[] = [];
  const a = (lean * Math.PI) / 180;
  for (let i = -FPS; i < 2.5 * FPS; i++) {
    if (i >= 0) {
      const speed = SPRINT * Math.min(1, (i + 1) / (0.12 * FPS));
      input.sprinting = speed > 1.8;
      at.x += (Math.sin(a) * speed) / FPS;
      at.z -= (Math.cos(a) * speed) / FPS;
      const [dx, dz] = [at.x - foe.x, at.z - foe.z];
      const off = Math.hypot(dx, dz);
      const step = Math.min(CHASER / FPS, Math.max(0, off - 0.9));
      foe.x += (dx / off) * step;
      foe.z += (dz / off) * step;
    }
    camera.update(input, 1 / FPS);
    camera.camera.updateMatrixWorld(true);
    if (i >= 0) out.push(p.set(at.x, 0.9, at.z).project(camera.camera).x * side);
  }
  return out;
}

describe.each([
  ['upright', 390 / 844],
  ['sideways', 844 / 390],
] as const)('sprinting past someone, the phone %s', (held, aspect) => {
  it.each([1, -1] as const)('the player is soon clear of the buttons (side %s)', (side) => {
    for (let lean = -90; lean <= 90; lean += 15)
      for (const far of [1.4, 2.2, 3]) {
        const seen = sprint(aspect, side, lean, far);
        const what = `${lean} degrees, ${far} m`;
        const late = Math.max(...seen.slice(0.7 * FPS));
        // Their trunk, 0.16 m to each side of the middle, is about 0.07 upright.
        expect.soft(late, what).toBeLessThan(BUTTONS_AT[held] - 0.07);
        // Making room for the enemy too, it used to slide by 0.1 in a frame.
        const jump = Math.max(...seen.slice(1).map((x, i) => Math.abs(x - seen[i]!)));
        expect.soft(jump, what).toBeLessThan(0.08);
      }
  });
});
