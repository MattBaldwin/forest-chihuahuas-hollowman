import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { capped } from '../src/characters/turn-cap';
import { fightStage } from './fixtures/fight-stage';

/* An attacker's wide blow does not end with its back to whom it struck (#372). */

const DEGREES = 180 / Math.PI;

describe('the turn of a clawing attacker', () => {
  it('runs out softly: as it was to 85 degrees, and never past 107', () => {
    let last = 0;
    for (let a = 0; a <= 180; a++) {
      const c = capped(a / DEGREES) * DEGREES;
      expect(capped(-a / DEGREES) * DEGREES).toBeCloseTo(-c);
      if (a <= 85) expect(c).toBeCloseTo(a);
      expect(c).toBeLessThan(107.1);
      expect(c).toBeGreaterThanOrEqual(last);
      expect(c - last).toBeLessThan(1.001);
      last = c;
    }
  });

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
    expect(most * DEGREES).toBeGreaterThan(80);
    expect(most * DEGREES).toBeLessThan(120);
  });
});
