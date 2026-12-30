import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/** The step into a fist's blow is legs, not a slide (#310): the sim makes it in a tenth of a second. */
const GROUND = 0.05;

describe('the step into a punch', () => {
  it.each([
    [1.6, 30],
    [2, 30],
    [2, 60],
  ])(
    '%s m off, %s pictures a second: walks there, and stands on the foot it lands on',
    async (ahead, fps) => {
      const stage = await fightStage({
        foes: [{ ahead, right: 0 }],
        fps,
        weapon: null,
        assist: true,
      });
      const { root } = stage.seen().find((s) => s.id === stage.me)!.view;
      const { character } = stage.seen().find((s) => s.id === stage.me)!.view;
      const at = new Vector3();
      const was = new Vector3();
      let z = Number.NaN;
      let slid = 0;
      let stood = 0;
      let went = 0;
      let fastest = 0;
      for (let f = -fps; f < 1.3 * fps; f++) {
        stage.input.touchAction('attackLight', f >= 0.3 * fps && f < 0.36 * fps);
        stage.step();
        root.getObjectByName('FootL')!.getWorldPosition(at);
        if (f > 0) {
          fastest = Math.max(fastest, (z - root.position.z) * fps);
          went += z - root.position.z;
        }
        z = root.position.z;
        // From the picture it lands in until the arm is back.
        const phase = character!.swing?.phase ?? 0;
        if (phase > 1 && phase < 2.1) {
          const by = Math.hypot(at.x - was.x, at.z - was.z);
          if (at.y < GROUND && was.y < GROUND) {
            stood++;
            slid = Math.max(slid, by * 100);
          }
        }
        was.copy(at);
      }
      stage.dispose();
      expect(went, 'metres it steps').toBeGreaterThan(0.15);
      expect(fastest, 'the body, m/s').toBeLessThan(4);
      expect(stood, 'pictures on that foot').toBeGreaterThan(0);
      expect(slid, 'cm a picture').toBeLessThan(1);
    },
  );
});
