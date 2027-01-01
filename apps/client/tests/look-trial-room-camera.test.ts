import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { GroundCollider } from '../src/scenes/look-trial/boom';

const STEP = 1 / 60;
/** How far the camera is from the player's chest, walking across a doorstep at z = 0 and back. */
function walk(aspect: number) {
  let now = 0;
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  camera.setCollider(
    new GroundCollider(
      null,
      () => 0,
      () => now,
      [],
      (_, z) => z < 0,
    ),
  );
  const away = (z: number) => {
    now += STEP;
    const p = camera.update(
      { focus: { x: 0, y: 0, z }, yaw: 0, pitch: 0, aiming: false, side: 1 },
      STEP,
    );
    return new Vector3(p.x, p.y - 1.1, p.z - z).length();
  };
  for (let i = 0; i < 120; i++) away(4);
  const rest = away(4);
  const into = Array.from({ length: 120 }, (_, i) => away(1 - 3.6 * i * STEP));
  const out = Array.from({ length: 120 }, (_, i) => away(-1 + 3.6 * i * STEP));
  return { rest, into, out };
}

describe.each([
  ['upright', 390 / 844],
  ['sideways', 844 / 390],
])('the camera in a room, %s (#485)', (_, aspect) => {
  const { rest, into, out } = walk(aspect);
  it('comes a little nearer, and never so near that the player fills the picture', () => {
    expect(into.at(-1)!).toBeLessThan(0.9 * rest);
    expect(Math.min(...into)).toBeGreaterThan(0.75 * rest);
    for (let i = 1; i < into.length; i++)
      expect(Math.abs(into[i]! - into[i - 1]!)).toBeLessThan(0.05);
  });
  it('is back where it was within a second of the doorstep', () => {
    const step = Math.ceil(1 / 3.6 / STEP);
    expect(out[step + 60]!).toBeGreaterThan(0.98 * rest);
  });
});
