import { PerspectiveCamera } from 'three';
import { describe, expect, it } from 'vitest';
import { groundRingOverPlayer, projectGroundRing } from '../src/scenes/gathering/ring-on-screen';

/**
 * #397 (the e9d2993c set, frame 11): walking up to your pack, the pack's marked ring drew its
 * copy through everything as a pale band across the player's neck. Like Use's own ring, the marked
 * ring now leaves that copy out while its drawn box meets the player's (`groundRingOverPlayer`,
 * which the game scene passes to `markedRing.update`).
 */
describe('a marked ground ring over the player', () => {
  // The follow camera behind the player, upright phone and sideways phone.
  for (const [name, width, height] of [
    ['upright', 390, 844],
    ['sideways', 844, 390],
  ] as const) {
    const camera = new PerspectiveCamera(60, width / height, 0.1, 200);
    camera.position.set(0, 2.2, 4);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    const player = { x: 0, y: 0, z: 0 };
    const pack = (x: number, z: number) => ({ x, y: 0, z, radius: 0.35 });

    it(`${name}: a pack 2 m ahead, behind the player on screen, meets them`, () => {
      expect(groundRingOverPlayer(pack(0, -2), player, camera, width, height)).toBe(true);
    });

    it(`${name}: a pack at the player's feet meets them`, () => {
      expect(groundRingOverPlayer(pack(0.4, 0.2), player, camera, width, height)).toBe(true);
    });

    it(`${name}: a pack well to the side does not`, () => {
      expect(groundRingOverPlayer(pack(6, -6), player, camera, width, height)).toBe(false);
    });

    it(`${name}: a pack far ahead, drawn above the player's head, does not`, () => {
      // Far enough that its ring is drawn above the top of the player's head on screen.
      expect(groundRingOverPlayer(pack(0, -60), player, camera, width, height)).toBe(false);
    });
  }

  it('a ring behind the camera has no place on screen and meets nothing', () => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 200);
    camera.position.set(0, 2, 4);
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld();
    const out = { x: 0, y: 0, rx: 0, ry: 0 };
    expect(projectGroundRing({ x: 0, y: 0, z: 10, radius: 0.3 }, camera, 400, 400, out)).toBeNull();
    expect(
      groundRingOverPlayer(
        { x: 0, y: 0, z: 10, radius: 0.3 },
        { x: 0, y: 0, z: 0 },
        camera,
        400,
        400,
      ),
    ).toBe(false);
  });
});
