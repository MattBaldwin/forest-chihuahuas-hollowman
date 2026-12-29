import { EnemyType, loadGameContent, type ContentRegistry, type EnemyDef } from '@fch/content';
import { Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Inertializer } from '../src/characters/inertia';
import { fightStage } from './fixtures/fight-stage';

/* What a blow breaks off is let go of over several frames, never in one (#372). */
const FPS = 30;
/** The furthest a hand goes in a 30th of a second in the recorded blows (m), three quarters of it. */
const HAND = 0.544;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

/**
 * The Hollowed at the combat lane's pace (200 ms between blows, 50 health). The playable build's
 * (900 ms, 35, #393) seldom draws back just as a blow lands here, so the case may not come up for
 * it: it is checked wherever it does, and this copy makes sure the case is met.
 */
function atCombatPace(): ContentRegistry {
  const content = loadGameContent();
  const hollowed = content.require(EnemyType, 'enemy.hollowed') as EnemyDef;
  Object.assign(hollowed, { healthMax: 50, ai: { ...hollowed.ai, attackCooldownMs: 200 } });
  return content;
}

describe('a wind-up broken off', () => {
  it.each([
    ['as played', undefined],
    ['at the combat pace', atCombatPace()],
  ] as const)(
    'an enemy struck as it draws back lets its raised hand down (%s)',
    async (pace, simContent) => {
      let broken = 0;
      for (const near of [0.09, 0.18, 0.24, 0.3]) {
        const stage = await fightStage({
          foe: 'enemy.hollowed',
          foes: [
            { ahead: 2 - near, right: near },
            { ahead: 2.4 + near, right: 1.6 + near },
          ],
          ...(simContent ? { simContent } : {}),
        });
        const taps = [0.8, 1, 1.2, 1.4, 1.6, 1.8, 3, 3.27, 3.53, 3.8, 4.07, 4.33];
        const last = new Map<unknown, { hand: Vector3; phase: number | undefined }>();
        for (let f = -FPS; f < 5 * FPS; f++) {
          if (f === -FPS) stage.input.touchAction('jump', true);
          if (f === -FPS + 2) stage.input.touchAction('jump', false);
          const at = (t: number) => Math.round(t * FPS);
          if (taps.some((t) => at(t) === f)) stage.input.touchAction('attackLight', true);
          if (taps.some((t) => at(t) === f - 2)) stage.input.touchAction('attackLight', false);
          stage.step();
          for (const s of stage.seen()) {
            if (s.kind !== 'ENEMY') continue;
            const { body, swing } = s.view.character!;
            const p = body.getObjectByName('HandR')!.getWorldPosition(new Vector3());
            const hand = s.view.root.worldToLocal(p);
            const was = last.get(s.id);
            last.set(s.id, { hand, phase: swing?.phase });
            if (swing || !was || was.phase === undefined || was.phase < 0.15 || was.phase > 0.7)
              continue;
            broken++;
            expect
              .soft(
                hand.distanceTo(was.hand),
                `${pace}, ${near} m nearer, frame ${f}: its hand (m)`,
              )
              .toBeLessThan(HAND);
          }
        }
        stage.dispose();
      }
      if (simContent) expect(broken).toBeGreaterThan(1);
    },
  );
});

describe('a body held still as it goes over to another move', () => {
  it('sets off again from rest, not at the speed it was stopped at', () => {
    const bone = new Object3D();
    const joins = new Inertializer([bone]);
    const turned = () => 2 * Math.asin(bone.quaternion.y);
    const pose = (angle: number) =>
      bone.quaternion.set(0, Math.sin(angle / 2), 0, Math.cos(angle / 2));
    const dt = 1 / FPS;
    // It turns at 6 rad/s ...
    for (let i = 0; i < 5; i++) {
      pose(i * 6 * dt);
      joins.update(dt);
    }
    // ... is struck, and held on that frame.
    joins.request(0.4);
    pose(0);
    joins.update(dt);
    const held = turned();
    for (let i = 0; i < 4; i++) {
      pose(0);
      joins.update(0);
      expect(turned()).toBeCloseTo(held, 6);
    }
    pose(0);
    joins.update(dt);
    expect(Math.abs(turned() - held)).toBeLessThan(0.05);
  });
});
