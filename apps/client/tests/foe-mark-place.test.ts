import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { foeHeadCovered } from '../src/camera/foe-mark-place';
import { projectBounds, type ScreenRect } from '../src/camera/prompt-place';

/**
 * #296 round 12 final review: the target diamond shows over the foe's head whenever that head is
 * visible beside or above the player's silhouette; with the head behind the player there is no
 * world mark at all (an earlier tint of the foe's edge read as red noise and was removed).
 */
describe('the target diamond and the player', () => {
  const PHONES = { upright: [390, 844], sideways: [844, 390] } as const;
  /** A foe's head bone, and the diamond just over it (as the scene places them). */
  const HEAD = 1.62;
  const MARK = HEAD + 0.42;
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
    const inside = (p: { x: number; y: number }) =>
      p.x >= me.left && p.x <= me.right && p.y >= me.top && p.y <= me.bottom;

    it(`${name}: over a sweep of foe positions, drawn exactly when the head is not covered`, () => {
      let drawn = 0;
      let held = 0;
      let aboveOrBeside = 0;
      for (let r = 0.8; r <= 8; r += 0.4) {
        for (let deg = 0; deg < 360; deg += 6) {
          const a = (deg * Math.PI) / 180;
          const x = Math.sin(a) * r;
          const z = -Math.cos(a) * r;
          const head = project(x, HEAD, z);
          if (head.behind || project(x, MARK, z).behind) continue;
          const covered = foeHeadCovered(head, me);
          expect(covered, `${r.toFixed(1)} m at ${deg}°`).toBe(inside(head));
          if (covered) held++;
          else {
            drawn++;
            // A head beside or above the player, straight behind them in the world.
            if (Math.abs(x) < 0.5 && z < 0) aboveOrBeside++;
          }
        }
      }
      expect(drawn).toBeGreaterThan(100);
      expect(held).toBeGreaterThan(5);
      expect(
        aboveOrBeside,
        'some heads straight behind still show above the player',
      ).toBeGreaterThan(0);
    });

    it(`${name}: a foe right behind the player gets no mark; one well to the side does`, () => {
      expect(foeHeadCovered(project(0, HEAD, -1), me)).toBe(true);
      expect(foeHeadCovered(project(3, HEAD, -3), me)).toBe(false);
      expect(foeHeadCovered(project(3, HEAD, -3), null)).toBe(false);
    });
  }
});
