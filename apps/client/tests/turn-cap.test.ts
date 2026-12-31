import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { capped } from '../src/characters/turn-cap';
import { fightStage } from './fixtures/fight-stage';

/* An attacker's wide blow does not end with its back to whom it struck (#372). */

const DEGREES = 180 / Math.PI;

// (The models load once, outside any test's own time.)
beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('the turn of a clawing attacker', () => {
  it('runs out softly: never past 107 degrees into the blow, and never past 40 after it', () => {
    for (const [landed, free, most] of [
      [false, 85, 107.1],
      [true, 24, 40.1],
    ] as const) {
      let last = 0;
      for (let a = 0; a <= 180; a++) {
        const c = capped(a / DEGREES, landed) * DEGREES;
        expect(capped(-a / DEGREES, landed) * DEGREES).toBeCloseTo(-c);
        if (a <= free) expect(c).toBeCloseTo(a);
        expect(c).toBeLessThan(most);
        expect(c).toBeGreaterThanOrEqual(last);
        expect(c - last).toBeLessThan(1.001);
        last = c;
      }
    }
  });

  /*
   * The recording goes on to 120 degrees and was square again six pictures later, 24 degrees in one of
   * them, with both feet on the ground (#326).
   */
  it.each(['enemy.hollowed', 'enemy.rattler'])(
    '%s: once it has struck, its chest stays towards them, and it turns home at no more than a walk',
    async (foe) => {
      const stage = await fightStage({ foe, foes: [{ ahead: 1.2, right: 0 }] });
      const [l, r] = [new Vector3(), new Vector3()];
      const was = new Map<string, number>();
      let [seen, most, fastest] = [0, 0, 0];
      stage.input.touchAction('jump', true);
      for (let i = 0; i < 200; i++) {
        stage.step();
        if (i === 2) stage.input.touchAction('jump', false);
        for (const x of stage.seen()) {
          const view = x.view.character;
          if (x.kind !== 'ENEMY' || !view) continue;
          const phase = view.swing?.motion === 'forehand' ? view.swing.phase : null;
          for (const pair of ['UpperArm', 'UpperLeg']) {
            const key = `${x.id} ${pair}`;
            view.boneWorldPosition(`${pair}.L`, l);
            view.boneWorldPosition(`${pair}.R`, r);
            l.sub(r);
            const facing = x.view.root.rotation.y;
            const across = Math.atan2(l.z, -l.x) - facing;
            const turned = Math.atan2(Math.sin(across), Math.cos(across));
            const last = was.get(key);
            // (Up to 1.3 its back gives way to the blow it has dealt.)
            if (last !== undefined && phase !== null && phase > 1.3) {
              seen++;
              fastest = Math.max(fastest, Math.abs(turned - last));
              if (phase > 2.5) most = Math.max(most, Math.abs(turned));
            }
            was.set(key, turned);
          }
        }
      }
      stage.dispose();
      expect(seen).toBeGreaterThan(40);
      expect(most * DEGREES).toBeLessThan(43);
      // A picture is a thirtieth of a second: 200 degrees a second.
      expect(fastest * DEGREES).toBeLessThan(6.7);
    },
  );

  // (The swing's own carries the shoulders to 162 and 170 degrees.)
  it.each(['enemy.hollowed', 'enemy.rattler'])('%s: its back never comes round', async (foe) => {
    const stage = await fightStage({ foe, foes: [{ ahead: 1.2, right: 0 }] });
    const [l, r] = [new Vector3(), new Vector3()];
    let wide = 0;
    let most = 0;
    stage.input.touchAction('jump', true);
    for (let i = 0; i < 170; i++) {
      stage.step();
      if (i === 2) stage.input.touchAction('jump', false);
      const all = stage.seen();
      const me = all.find((x) => x.id === stage.me)!.view.root.position;
      for (const x of all) {
        const swing = x.view.character?.swing;
        if (x.kind !== 'ENEMY' || swing?.motion !== 'forehand' || swing.phase >= 4) continue;
        const view = x.view.character!;
        if (!view.boneWorldPosition('UpperArm.L', l) || !view.boneWorldPosition('UpperArm.R', r))
          continue;
        wide++;
        l.sub(r);
        const at = x.view.root.position;
        const [tx, tz] = [me.x - at.x, me.z - at.z];
        most = Math.max(most, Math.abs(Math.atan2(-l.z * tz - l.x * tx, -l.z * tx + l.x * tz)));
      }
    }
    stage.dispose();
    expect(wide).toBeGreaterThan(20);
    expect(most * DEGREES).toBeGreaterThan(50);
    expect(most * DEGREES).toBeLessThan(85);
  });
});
