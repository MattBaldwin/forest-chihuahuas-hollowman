import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { foeHeadCovered, playerShape } from '../src/camera/foe-mark-place';
import { projectBounds, type ScreenRect } from '../src/camera/prompt-place';

/**
 * #296 round 12 final review: the target diamond shows over the foe's head whenever that head is
 * visible beside or above the player; with the head behind the player's drawn shape there is no
 * world mark (an earlier tint of the foe's edge read as red noise and was removed).
 */
describe('the target diamond and the player', () => {
  const PHONES = { upright: [390, 844], sideways: [844, 390] } as const;
  /** A foe's head bone (the player's is at the same height). */
  const HEAD = 1.62;

  for (const [name, [w, h]] of Object.entries(PHONES)) {
    const camera = new PerspectiveCamera(60, w / h, 0.1, 500);
    camera.position.set(0, 2.4, 4);
    camera.lookAt(0, 0.8, -2);
    camera.updateMatrixWorld();
    const project = (x: number, y: number, z: number) => {
      const p = new Vector3(x, y, z).project(camera);
      return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, behind: p.z > 1 };
    };
    const me = playerShape(new Vector3(0, HEAD, 0), new Vector3(0, 0, 0), camera, w, h)!;

    it(`${name}: the shape is the player's head and shoulders, narrower than their bounds`, () => {
      const box = projectBounds(
        { x: 0, y: 0, z: 0, radius: 0.28, height: 1.75 },
        camera,
        w,
        h,
        {} as ScreenRect,
      )!;
      expect(me.body.right - me.body.left).toBeLessThan(box.right - box.left);
      const head = project(0, HEAD, 0);
      expect(me.head.x).toBeCloseTo(head.x, 3);
      expect(me.head.r).toBeGreaterThan(4);
      // The column runs from the neck (under the head) down to the feet.
      expect(me.body.top).toBeGreaterThan(head.y);
      expect(me.body.bottom).toBeCloseTo(project(0, 0, 0).y, 3);
    });

    it(`${name}: over a sweep of foe positions, a mark exactly when the head is not covered`, () => {
      let drawn = 0;
      let held = 0;
      let aboveOrBeside = 0;
      for (let r = 0.8; r <= 8; r += 0.4) {
        for (let deg = 0; deg < 360; deg += 6) {
          const a = (deg * Math.PI) / 180;
          const x = Math.sin(a) * r;
          const z = -Math.cos(a) * r;
          const head = project(x, HEAD, z);
          if (head.behind) continue;
          const inHead = Math.hypot(head.x - me.head.x, head.y - me.head.y) <= me.head.r;
          const inBody =
            head.x >= me.body.left &&
            head.x <= me.body.right &&
            head.y >= me.body.top &&
            head.y <= me.body.bottom;
          const covered = foeHeadCovered(head, me);
          expect(covered, `${r.toFixed(1)} m at ${deg}°`).toBe(inHead || inBody);
          if (covered) held++;
          else {
            drawn++;
            if (Math.abs(x) < 0.4 && z < 0) aboveOrBeside++;
          }
        }
      }
      expect(drawn).toBeGreaterThan(100);
      expect(held).toBeGreaterThan(5);
      // Some foes straight behind the player stand far enough off that their head shows above.
      expect(aboveOrBeside).toBeGreaterThan(0);
    });

    it(`${name}: hidden behind the player, no mark; above, beside or well aside, a mark`, () => {
      // Up against the player's back, or a shorter foe behind them: hidden by them.
      expect(foeHeadCovered(project(0, HEAD, -0.2), me)).toBe(true);
      expect(foeHeadCovered(project(0, 1.1, -1), me)).toBe(true);
      // Further back, the head shows above the player's own: marked.
      expect(foeHeadCovered(project(0, HEAD, -3), me)).toBe(false);
      // The round 12 frame: a foe a step behind and to one side, head beside the player's.
      expect(foeHeadCovered(project(-0.45, HEAD, -1.4), me)).toBe(false);
      expect(foeHeadCovered(project(3, HEAD, -3), me)).toBe(false);
      expect(foeHeadCovered(project(3, HEAD, -3), null)).toBe(false);
    });
  }
});
