import { Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { Inertializer } from '../src/characters/inertia';
import { fightStage } from './fixtures/fight-stage';

/* What a blow breaks off is let go of over several frames, never in one (#372). */
const FPS = 30;
/** The furthest a hand goes in a 30th of a second in the recorded blows (m), three quarters of it. */
const HAND = 0.544;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a wind-up broken off', () => {
  it('an enemy struck as it draws back lets its raised hand down', async () => {
    let broken = 0;
    // (With bare hands as well: a stick has felled one with less health before it draws back again.)
    for (const [near, fists] of [
      [0.09, false],
      [0.18, false],
      [0.24, false],
      [0.3, false],
      [0, true],
      [0.1, true],
      [0.2, true],
    ] as const) {
      const stage = await fightStage({
        foe: 'enemy.hollowed',
        ...(fists ? { weapon: null, assist: true } : {}),
        foes: fists
          ? [{ ahead: 1.6 - near, right: 0 }]
          : [
              { ahead: 2 - near, right: near },
              { ahead: 2.4 + near, right: 1.6 + near },
            ],
      });
      const taps = fists
        ? Array.from({ length: 11 }, (_, i) => 0.8 + 0.36 * i)
        : [0.8, 1, 1.2, 1.4, 1.6, 1.8, 3, 3.27, 3.53, 3.8, 4.07, 4.33];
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
              `${near} m nearer, ${fists ? 'fists' : 'stick'}, frame ${f}: its hand (m)`,
            )
            .toBeLessThan(HAND);
        }
      }
      stage.dispose();
    }
    expect(broken).toBeGreaterThan(1);
  });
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
