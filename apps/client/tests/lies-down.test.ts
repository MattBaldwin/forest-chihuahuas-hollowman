import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/** Lying still needs no more pictures, and a fight of five costs a lot. */
const FPS = 15;
/** The death fall kneels first; the trunk is down after 1.37 s, and settles in half of one (frames). */
const TRUNK_DOWN = 21;
const SETTLES = 7;
/** Each is watched this long as it lies; once nobody is still going down, that is it. */
const WATCHED = 15;
const LIMBS = [
  'HandL',
  'HandR',
  'LowerArmL',
  'LowerArmR',
  'LowerLegL',
  'LowerLegR',
  'FootL',
  'FootR',
];

/**
 * The dead lie (#310): the fall ended with the toes in the ground and the whole body hung on
 * them, hips 0.4 m up and arms and legs in the air. Struck down from every side in a real fight,
 * jolts and joins on top.
 */
describe('one struck down', () => {
  // The models load here, not on the first case's time.
  beforeAll(async () =>
    (
      await fightStage({ foe: 'enemy.hollowed', foes: [{ ahead: 2, right: 0 }], fps: 30 })
    ).dispose(),
  );

  it.each([
    ['enemy.hollowed', 0],
    ['enemy.hollowed', 2.1],
    ['enemy.rattler', 1],
    ['enemy.rattler', 4],
    ['enemy.bark-skin', 0.5],
  ])('has every limb on the ground: %s, %f rad round', async (foe, turned) => {
    const at = (far: number, round: number) => ({
      ahead: far * Math.cos(round + turned),
      right: far * Math.sin(round + turned),
    });
    const stage = await fightStage({
      foe,
      foes: [at(1.5, 0), at(1.4, 1.2), at(1.4, -1.1), at(1.6, 3)],
      fps: FPS,
    });
    const fell = new Map<number, number>();
    const lay = new Set<number>();
    const enough = (f: number) =>
      fell.size > 0 && [...fell.values()].every((at) => f - at > TRUNK_DOWN + SETTLES + WATCHED);
    const v = new Vector3();
    for (let f = -30; f < 16 * FPS && !enough(f); f++) {
      stage.input.touchAction('jump', f === -30 || f === -29);
      stage.input.touchAction('attackLight', f > 5 && f % 6 < 2);
      stage.step();
      for (const { id, action, kind, view } of stage.seen()) {
        if (action !== 'DEFEATED') continue;
        if (!fell.has(id)) fell.set(id, f);
        const since = f - fell.get(id)!;
        if (since < TRUNK_DOWN + SETTLES) continue;
        lay.add(id);
        for (const name of [...LIMBS, 'Head', 'Hips']) {
          const bone = view.character!.body.getObjectByName(name)!;
          const high = bone.getWorldPosition(v).y - view.root.position.y;
          expect(high, `${kind} ${id}, ${since} frames on: ${name}`).toBeLessThan(0.25);
        }
      }
    }
    stage.dispose();
    expect(lay.size, 'someone fell').toBeGreaterThan(0);
  });
});
