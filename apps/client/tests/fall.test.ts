import { AnimationMixer, LoopOnce, Vector3 } from 'three';
import { BODY_FRAMES } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

const FPS = 60;
/** A joint is down once it is this near the ground (m). */
const DOWN = 0.24;

describe('the fall of one struck down (#310)', () => {
  it.each(BODY_FRAMES)(
    '%s: comes down in pieces, one after another, and nothing kicks up',
    async (frame) => {
      const rig = await loadRealRig(frame);
      const clip = rig.combatClips!.defeated;
      const mixer = new AnimationMixer(rig.source);
      const action = mixer.clipAction(clip);
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      const names = {
        knee: 'LowerLegR',
        hip: 'UpperLegR',
        shoulder: 'UpperArmR',
        head: 'Head',
        hand: 'HandL',
        footL: 'FootL',
        footR: 'FootR',
      } as const;
      const at = (t: number) => {
        mixer.setTime(t);
        rig.source.updateMatrixWorld(true);
        return Object.fromEntries(
          Object.entries(names).map(([k, name]) => [
            k,
            rig.source.getObjectByName(name)!.getWorldPosition(new Vector3()).y,
          ]),
        ) as Record<keyof typeof names, number>;
      };
      const landed: Partial<Record<keyof typeof names, number>> = {};
      let before = at(0);
      for (let f = 1; f <= clip.duration * FPS; f++) {
        const now = at(f / FPS);
        for (const k of Object.keys(names) as (keyof typeof names)[])
          if (now[k] < DOWN) landed[k] ??= f / FPS;
        if (f / FPS > 0.8)
          for (const foot of ['footL', 'footR'] as const) {
            expect(now[foot], `${foot} at ${f / FPS} s`).toBeLessThan(DOWN);
            expect((now[foot] - before[foot]) * FPS, `${foot} goes up`).toBeLessThan(0.5);
          }
        // Nothing falls faster than a body does from where it stood.
        expect((before.head - now.head) * FPS, `the head at ${f / FPS} s`).toBeLessThan(6);
        before = now;
      }
      mixer.stopAllAction();
      const { knee, hip, shoulder, head, hand } = landed as Record<keyof typeof names, number>;
      expect(knee).toBeLessThan(hip);
      expect(hip).toBeLessThan(shoulder);
      expect(shoulder).toBeLessThanOrEqual(head);
      expect(head).toBeLessThan(1.2);
      // The loose arm is the last to know.
      expect(hand).toBeGreaterThan(shoulder + 0.1);
    },
  );

  it.each([
    ['level ground', 0, 0],
    ['downhill', 0, -0.3],
    ['uphill', 0.1, 0.3],
    ['across', -0.3, 0],
  ])('lies on the ground, its shade under it: %s', async (_name, slopeX, slopeZ) => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(
      PLAYER_RIGS.MASCULINE,
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    const ground = (x: number, z: number) => x * slopeX + z * slopeZ;
    view.groundAt = ground;
    const update = (action: 'NONE' | 'DEFEATED') => {
      view.update({ mode: 'IDLE', speed: 0, vy: 0, action }, 1 / 30);
      view.root.updateMatrixWorld(true);
    };
    for (let f = 0; f < 15; f++) update('NONE');
    const stood = view.body.quaternion.clone();
    for (let f = 0; f < 60; f++) update('DEFEATED');
    const v = new Vector3();
    const bones = [
      'Head',
      'Chest',
      'Hips',
      'UpperLegR',
      'LowerLegR',
      'LowerLegL',
      'FootR',
      'FootL',
    ];
    for (const name of bones) {
      view.body.getObjectByName(name)!.getWorldPosition(v);
      const high = v.y - ground(v.x, v.z);
      expect(high, name).toBeGreaterThan(0);
      expect(high, name).toBeLessThan(0.3);
    }
    const shade = view.footprint({ x: 0, z: 0, ground: 0, radius: 0, height: 0 });
    const hips = view.body.getObjectByName('Hips')!.getWorldPosition(new Vector3());
    expect(Math.hypot(shade.x - hips.x, shade.z - hips.z)).toBeLessThan(0.1);
    expect(shade.long).toBeGreaterThan(1.8);
    // Up again, it stands upright.
    for (let f = 0; f < 60; f++) update('NONE');
    expect(view.body.quaternion.angleTo(stood)).toBeLessThan(1e-3);
    expect(view.footprint(shade).long).toBe(1);
    view.dispose();
  });
});
