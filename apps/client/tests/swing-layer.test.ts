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
  const FOREHAND = { motion: 'forehand', windup: 0.15, active: 0.1, recovery: 0.3 };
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
    const step = (
      swing: SwingDrive | null,
      action: 'NONE' | 'LIGHT_ATTACK' | 'HEAVY_ATTACK' | 'STAGGER',
    ) => view.update({ mode: 'IDLE', speed: 0, vy: 0, action, swing }, 1 / 60);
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
      if (elapsed < 0.15 - 1 / 60) expect(last).toBeLessThanOrEqual(1);
      if (elapsed >= 0.15 + 1 / 60) expect(last).toBeGreaterThan(1);
    }
    view.dispose();
  });

  it.each(['overhead', 'forehand', 'backhand'])(
    'is not pulled back by someone who steps in while the %s is on its way',
    async (motion) => {
      /** The furthest the hips go in a 30th of a second (m), with the target stepping in from `at`. */
      const hips = async (at: number) => {
        const { view } = await fighter();
        view.setWeaponLength(0.61);
        const strike = { active: 2, arc: 1.6, sweep: 1, reach: 1.6, hitRadius: 0.2 } as const;
        const last = new Vector3();
        const now = new Vector3();
        let most = 0;
        for (let f = 0; f < 14; f++) {
          // 30 cm nearer in two frames: an attacker's step, and the player's own towards it.
          const distance = 1.56 - 0.155 * Math.max(0, Math.min(2, f - at + 1));
          view.swingAim = () => ({ distance, bearing: 0, after: 0 });
          const swing = {
            ...{ motion, windup: 0.2, active: 0.1, recovery: 0.3, strike },
            ...{ elapsed: f / 30, id: 7, early: false },
          };
          view.update({ mode: 'IDLE', speed: 0, vy: 0, action: 'LIGHT_ATTACK', swing }, 1 / 30);
          view.root.updateMatrixWorld(true);
          view.body.getObjectByName('Hips')!.getWorldPosition(now);
          if (f > 0) most = Math.max(most, now.distanceTo(last));
          last.copy(now);
        }
        view.dispose();
        return most;
      };
      const still = await hips(99);
      for (const at of [3, 4, 5, 6])
        expect(await hips(at), `from ${at}`).toBeLessThan(still + 0.03);
    },
  );

  it.each([0.03, 0.05, 0.075, 0.1])(
    'reaches the target when an authority %f s behind says it hit, in a strike that can be seen',
    async (late) => {
      const { view } = await fighter();
      view.setWeaponLength(0.61);
      view.swingAim = () => ({ distance: 1.3, bearing: 0, after: 0 });
      const strike = {
        active: 2,
        arc: Math.PI / 2,
        sweep: -1,
        reach: 1.4,
        hitRadius: 0.2,
      } as const;
      const fps = 30;
      const show = (elapsed: number, early: boolean) =>
        view.update(
          {
            ...{ mode: 'IDLE', speed: 0, vy: 0, action: early ? 'NONE' : 'LIGHT_ATTACK' },
            swing: { ...FOREHAND, elapsed, id: 7, early, strike },
          },
          1 / fps,
        );
      for (let i = 0; i < 2; i++) show(0, true);
      let told = false;
      let striking = 0;
      let last = 0;
      for (let f = 0; f < 20; f++) {
        const elapsed = f / fps;
        if (!told && elapsed >= late) {
          told = true;
          view.confirmSwing();
        }
        // The word that it hits is as late as the one that it began.
        const hit = elapsed >= 0.15 + late;
        if (hit) view.expectHit();
        show(elapsed, false);
        const { phase } = view.swing!;
        // It touches on the frame of the word: not one before it, nor one after.
        expect(view.striking, `at ${elapsed.toFixed(3)} s`).toBe(!hit);
        if (!hit) expect(phase).toBeLessThan(0.95);
        expect(phase).toBeGreaterThanOrEqual(last);
        last = phase;
        if (phase > 0.47) striking++;
        if (view.striking) continue;
        // There, and within a frame of the word (which itself comes on a frame).
        expect(Math.abs(elapsed - (0.15 + late))).toBeLessThan(1.6 / fps);
        expect(striking, 'frames of the strike').toBeGreaterThanOrEqual(3);
        view.dispose();
        return;
      }
      throw new Error('never arrived');
    },
  );

  it.each([0.15, 0.2])(
    'one who comes into reach a tick late as it strikes is hit with the word, %f s after the sim began it',
    async (hits) => {
      const { view } = await fighter();
      view.setWeaponLength(0.61);
      const target = { distance: 1.3, bearing: 0, after: 0, id: 3 };
      view.swingAim = () => target;
      const strike = { active: 2, arc: 1.57, sweep: -1, reach: 1.4, hitRadius: 0.2 } as const;
      const late = 0.1;
      let waits = 0;
      for (let f = 0; f < 20; f++) {
        const elapsed = f / 30;
        if (f === 3) view.confirmSwing();
        // Walked past: only as the stick is on its way does it show that they come into it later.
        if (f === 5) target.after = 0.05;
        const hit = elapsed >= hits + late - 1e-6;
        if (hit) view.expectHit();
        const swing = { ...FOREHAND, elapsed, id: 7, early: false, strike };
        view.update({ mode: 'IDLE', speed: 0, vy: 0, action: 'LIGHT_ATTACK', swing }, 1 / 30);
        expect(view.striking, `at ${elapsed.toFixed(3)} s`).toBe(!hit);
        if (hit) break;
        // Nor does it stand before them until then.
        if (view.swing!.phase > 0.9) waits++;
      }
      expect(view.swing!.phase).toBeGreaterThanOrEqual(1);
      expect(waits).toBeLessThanOrEqual(1);
      view.dispose();
    },
  );

  it('stays on the target for a hit that comes as it gives up waiting for one (#372)', async () => {
    const { view } = await fighter();
    view.setWeaponLength(0.61);
    view.swingAim = () => ({ distance: 1.3, bearing: 0, after: 0 });
    const strike = { active: 2, arc: 1.57, sweep: -1, reach: 1.4, hitRadius: 0.2 } as const;
    let on = 0;
    for (let f = 0; f < 24; f++) {
      const swing = { ...FOREHAND, elapsed: f / 30, id: 7, early: false, strike };
      view.update({ mode: 'IDLE', speed: 0, vy: 0, action: 'LIGHT_ATTACK', swing }, 1 / 30);
      const { phase } = view.swing!;
      if (phase > 0.999 && phase < 1.05) on++;
    }
    // No word at all: seen there for three pictures, and then on its way.
    expect(on).toBeGreaterThanOrEqual(3);
    expect(on).toBeLessThanOrEqual(4);
    expect(view.swing!.phase).toBeGreaterThan(2);
    view.dispose();
  });

  it.each([true, false])(
    'struck as it lands, it reels at once unless its own hit counts: %s',
    async (lands) => {
      const { view, step } = await fighter();
      view.setWeaponLength(0.6);
      const target = { distance: 1.2, bearing: 0, after: 0, id: 3 };
      view.swingAim = () => target;
      const strike = { active: 2, arc: 1.57, sweep: -1, reach: 1.4, hitRadius: 0.2 } as const;
      for (let f = 0; f < 8; f++)
        step({ ...FOREHAND, elapsed: f / 60, id: 7, early: false, strike }, 'LIGHT_ATTACK');
      expect(view.striking).toBe(true);
      if (lands) view.expectHit();
      let frames = 0;
      for (; view.swing?.motion === 'forehand' && view.swing.phase < 1 && frames < 30; frames++)
        step(null, 'STAGGER');
      if (!lands) expect(view.swing).toBeNull();
      else {
        expect(view.swing!.phase).toBeGreaterThanOrEqual(1);
        // Told that it has been shown, it goes over at once; never told, soon.
        view.landSwing();
        for (let i = 0; i < 2; i++) step(null, 'STAGGER');
        expect(view.swing).toBeNull();
      }
      expect(frames).toBeLessThan(12);
    },
  );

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
