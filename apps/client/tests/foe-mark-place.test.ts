import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { FOE_MARK_HALF, foeMarkClear } from '../src/camera/foe-mark-place';
import { projectBounds, type ScreenRect } from '../src/camera/prompt-place';

/**
 * #296 round 12 review: sideways, a foe straight behind the player put the diamond on the PLAYER's
 * head, so it seemed to mark them. The diamond is never within the player's silhouette or
 * directly above their head; there the foe's edge is tinted instead.
 */
describe('the target diamond keeps off the player', () => {
  const PHONES = { upright: [390, 844], sideways: [844, 390] } as const;
  /** The diamond's point: just over a foe's head (as the scene places it). */
  const MARK_HEIGHT = 1.62 + 0.42;
  const player = { x: 0, y: 0, z: 0, radius: 0.28, height: 1.75 };

  for (const [name, [w, h]] of Object.entries(PHONES)) {
    const camera = new PerspectiveCamera(60, w / h, 0.1, 500);
    camera.position.set(0, 2.4, 4);
    camera.lookAt(0, 0.8, -2);
    camera.updateMatrixWorld();
    const project = (x: number, y: number, z: number) => {
      const p = new Vector3(x, y, z).project(camera);
      return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, behind: p.z > 1 };
    };
    const me = projectBounds(player, camera, w, h, {} as ScreenRect)!;

    it(`${name}: over a sweep of foe positions, a drawn diamond is never on or above the player`, () => {
      let drawn = 0;
      let held = 0;
      for (let r = 0.8; r <= 6; r += 0.4) {
        for (let deg = 0; deg < 360; deg += 6) {
          const a = (deg * Math.PI) / 180;
          const spot = project(Math.sin(a) * r, MARK_HEIGHT, -Math.cos(a) * r);
          if (spot.behind) continue;
          if (!foeMarkClear(spot, me)) {
            held++;
            continue;
          }
          drawn++;
          const inColumn =
            spot.x >= me.left - FOE_MARK_HALF &&
            spot.x <= me.right + FOE_MARK_HALF &&
            spot.y <= me.bottom + FOE_MARK_HALF;
          expect(inColumn, `${r.toFixed(1)} m at ${deg}°: (${spot.x}, ${spot.y})`).toBe(false);
        }
      }
      // Both cases happen in the sweep.
      expect(drawn).toBeGreaterThan(100);
      expect(held).toBeGreaterThan(5);
    });

    it(`${name}: a foe straight behind the player gets no diamond`, () => {
      for (const r of [1, 2, 3, 5]) {
        expect(foeMarkClear(project(0, MARK_HEIGHT, -r), me)).toBe(false);
      }
      // Well to the side: drawn.
      expect(foeMarkClear(project(3, MARK_HEIGHT, -3), me)).toBe(true);
    });
  }
});
