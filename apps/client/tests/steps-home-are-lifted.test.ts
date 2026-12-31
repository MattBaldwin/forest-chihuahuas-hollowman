/**
 * After a blow the feet step back to guard, and a step is seen as one (#310). The one behind stands on its
 * ball with bare fists: lifted no higher than its heel already was, it slid home over the ground, 28 cm in
 * four pictures. While a boot goes home at the pace of a step, the lowest point of its sole is in the air.
 */
import { type Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { findSoles } from '../src/characters/ground-contact';

import { fightStage } from './fixtures/fight-stage';
import { loadRealRig } from './fixtures/real-rig';

const NAMES = ['FootL', 'FootR'];
/** From here on it is on its way home (s after the press), and how fast a stepping boot is (m/s). */
const FROM = 0.3;
const UNTIL = 1.4;
const STEPS_AT = 1.8;
/** So far off the ground a sole reads as lifted (m): the front one goes home low, and is still on its way as it comes down. */
const LIFTED = { front: 0.005, behind: 0.025 } as const;

let soles: NonNullable<ReturnType<typeof findSoles>>;
beforeAll(async () => {
  soles = findSoles((await loadRealRig('MASCULINE')).source, NAMES)!;
  (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose();
});

describe.each([60, 30, 20])('at %d pictures a second', (fps) => {
  it.each([
    ['fists', null, 0],
    ['stick', 'item.stick', 1],
  ])('%s: a boot going home is off the ground', async (_, weapon, front) => {
    const stage = await fightStage({
      foes: [{ ahead: 1.3, right: 0 }],
      weapon,
      fps,
      health: 1000,
    });
    const point = new Vector3();
    const was = [new Vector3(), new Vector3()];
    const steps = [0, 0];
    let feet: Object3D[] = [];
    try {
      for (let f = -fps; f < UNTIL * fps; f++) {
        const t = f / fps;
        stage.input.touchAction('attackLight', t >= 0 && t < 0.1);
        stage.step();
        const { view } = stage.seen().find(({ id }) => id === stage.me)!;
        if (feet.length === 0) feet = NAMES.map((name) => view.root.getObjectByName(name)!);
        feet.forEach((foot, i) => {
          foot.getWorldPosition(point);
          const speed = Math.hypot(point.x - was[i]!.x, point.z - was[i]!.z) * fps;
          was[i]!.copy(point);
          if (t < FROM || speed < STEPS_AT) return;
          steps[i]!++;
          const low = Math.min(...soles.points[i]!.map((p) => foot.localToWorld(point.copy(p)).y));
          expect(low - view.root.position.y, `${NAMES[i]} at ${t.toFixed(2)} s`).toBeGreaterThan(
            i === front ? LIFTED.front : LIFTED.behind,
          );
        });
      }
    } finally {
      stage.dispose();
    }
    expect(Math.max(...steps), 'pictures of a boot going home').toBeGreaterThan(0);
  });
});
