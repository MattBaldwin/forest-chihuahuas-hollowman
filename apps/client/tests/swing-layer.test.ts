import { Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Inertializer } from '../src/characters/inertia';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import type { SwingDrive } from '../src/characters/swing-layer';
import { loadRealRig } from './fixtures/real-rig';

const AXIS = new Vector3(0, 1, 0);

describe('Inertializer (#310)', () => {
  /** One bone turning at `speed` rad/s, cut to a different angle and speed at frame 10. */
  function cut(join: number): number[] {
    const bone = new Object3D();
    const joins = new Inertializer([bone]);
    const angles: number[] = [];
    for (let f = 0; f < 60; f++) {
      const t = f / 60;
      if (f === 10 && join) joins.request(join);
      bone.quaternion.setFromAxisAngle(AXIS, f < 10 ? 3 * t : 1.4 - 2 * t);
      joins.update(1 / 60);
      angles.push(2 * Math.atan2(bone.quaternion.y, bone.quaternion.w));
    }
    return angles;
  }
  const jump = (a: number[]) =>
    Math.max(...a.slice(2).map((x, i) => Math.abs(x - 2 * a[i + 1]! + a[i]!)));

  it('turns a cut into a continuous motion that ends on the new animation', () => {
    expect(jump(cut(0))).toBeGreaterThan(0.5);
    const joined = cut(0.2);
    expect(jump(joined)).toBeLessThan(0.15);
    expect(joined.at(-1)).toBeCloseTo(1.4 - (2 * 59) / 60, 5);
  });

  it('holds the shown pose while time stands still', () => {
    const bone = new Object3D();
    const joins = new Inertializer([bone]);
    joins.update(1 / 60);
    bone.quaternion.setFromAxisAngle(AXIS, 1);
    joins.request(0.1);
    joins.update(0);
    expect(bone.quaternion.angleTo(new Quaternion())).toBeCloseTo(0, 6);
  });
});

describe('the swing clock (#310)', () => {
  const FOREHAND = { motion: 'forehand', windup: 0.2, active: 0.1, recovery: 0.3 };
  async function fighter() {
    const rig = await loadRealRig('FEMININE');
    const view = new CharacterView(
      PLAYER_RIGS.FEMININE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    const step = (swing: SwingDrive | null, action: 'NONE' | 'LIGHT_ATTACK' | 'HEAVY_ATTACK') =>
      view.update({ mode: 'IDLE', speed: 0, vy: 0, action, swing }, 1 / 60);
    return { view, step };
  }

  it('starts on the tap and is at the strike when the sim is', async () => {
    const { view, step } = await fighter();
    // Three frames of a finger on the button before the sim takes the attack.
    for (let i = 0; i < 3; i++) step({ ...FOREHAND, elapsed: 0, id: 7, early: true }, 'NONE');
    expect(view.swing!.phase).toBeGreaterThan(0);
    let last = 0;
    for (let f = 0; f <= 13; f++) {
      const elapsed = f / 60;
      step({ ...FOREHAND, elapsed, id: 7, early: false }, 'LIGHT_ATTACK');
      expect(view.swing!.phase).toBeGreaterThanOrEqual(last);
      last = view.swing!.phase;
      // Never into the strike a frame before the sim's own.
      if (elapsed < 0.2 - 1 / 60) expect(last).toBeLessThanOrEqual(1);
      if (elapsed >= 0.2 + 1 / 60) expect(last).toBeGreaterThan(1);
    }
    view.dispose();
  });

  it('gives way to a heavy when the finger stays down, and drops a press that goes nowhere', async () => {
    const early = { ...FOREHAND, elapsed: 0, id: 7, early: true };
    const a = await fighter();
    for (let i = 0; i < 20; i++) a.step(early, 'NONE');
    for (let i = 0; i < 2; i++) a.step(null, 'HEAVY_ATTACK');
    expect(a.view.swing).toBeNull();
    a.view.dispose();
    const b = await fighter();
    for (let i = 0; i < 5; i++) b.step(early, 'NONE');
    for (let i = 0; i < 6; i++) b.step(null, 'NONE');
    expect(b.view.swing).toBeNull();
    b.view.dispose();
  });
});
