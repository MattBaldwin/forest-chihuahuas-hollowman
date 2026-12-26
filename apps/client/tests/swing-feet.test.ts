import { describe, expect, it } from 'vitest';
import { BODY_FRAMES } from '@fch/protocol';
import { Quaternion, Vector3 } from 'three';
import { touchDistance } from '../src/characters/contact';
import { findSoles } from '../src/characters/ground-contact';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/*
 * No skating (#310): while a foot carries the body through a swing, its sole stays where it is.
 * Measured on the baked swings, both versions, from the start to where the next one may begin.
 */
const PLANTED = 0.025;
const LIMIT = 0.02;

describe.each(BODY_FRAMES)('feet through the swings, %s body (#310)', (frame) => {
  it('a planted foot moves under 2 cm in a frame', async () => {
    const rig = await loadRealRig(frame);
    const { scale } = PLAYER_RIGS[frame];
    const slides: string[] = [];
    const feet = ['FootL', 'FootR'];
    // The toe end of the sole: what a foot stands on when its heel is up.
    const soles = findSoles(rig.source, feet)!;
    for (const clip of Object.values(rig.swings!)) {
      const [w, a] = clip.spec.seconds;
      for (const [version, baked] of [
        ['near', clip],
        ['far', clip.far],
      ] as const) {
        const at = (s: number) => {
          const f = Math.round((s / clip.seconds) * (clip.frames - 1));
          clip.bones.forEach((n, i) =>
            rig.source
              .getObjectByName(n)!
              .quaternion.copy(
                new Quaternion().fromArray(baked.quats, (f * clip.bones.length + i) * 4),
              ),
          );
          clip.moved.forEach((n, i) =>
            rig.source
              .getObjectByName(n)!
              .position.fromArray(baked.positions, (f * clip.moved.length + i) * 3),
          );
          rig.source.updateMatrixWorld(true);
          return feet.map((n, i) =>
            rig.source
              .getObjectByName(n)!
              .localToWorld(soles.points[i]![1].clone())
              .multiplyScalar(scale),
          );
        };
        const steps = Array.from({ length: Math.round((w + a + 0.1) * 30) + 1 }, (_, i) =>
          at(i / 30),
        );
        const floor = Math.min(...steps.flat().map((p) => p.y));
        for (let i = 1; i < steps.length; i++)
          for (const side of [0, 1] as const) {
            const [p, q] = [steps[i - 1]![side]!, steps[i]![side]!];
            if (Math.max(p.y, q.y) > floor + PLANTED) continue;
            const d = Math.hypot(q.x - p.x, q.z - p.z);
            if (d > LIMIT)
              slides.push(
                `${clip.name} ${version} ${side ? 'R' : 'L'} f${i} ${(d * 100).toFixed(1)}cm`,
              );
          }
      }
    }
    expect(slides).toEqual([]);
  });

  it('every blend of a swing touches a target, and stands on the ground to do it', async () => {
    const rig = await loadRealRig(frame);
    const { scale } = PLAYER_RIGS[frame];
    const at = (n: string) =>
      rig.source.getObjectByName(n)!.getWorldPosition(new Vector3()).multiplyScalar(scale);
    const feet = ['FootL', 'FootR'];
    const soles = findSoles(rig.source, feet)!;
    const lowest = () =>
      Math.min(
        ...feet.flatMap((n, i) =>
          soles.points[i]!.map(
            (p) => rig.source.getObjectByName(n)!.localToWorld(p.clone()).y * scale,
          ),
        ),
      );
    for (const clip of Object.values(rig.swings!)) {
      // `touchDistance` says 0 when the weapon misses: the body would then be set down on the target.
      const touches = clip.contacts.map((c) => touchDistance(c, 0.61));
      expect(Math.min(...touches), `${clip.name}: nearest touch (m)`).toBeGreaterThan(0.5);
      touches.slice(1).forEach((d, i) => expect(d, clip.name).toBeGreaterThan(touches[i]! - 0.01));
      for (const [version, baked] of [
        ['near', clip],
        ['far', clip.far],
      ] as const) {
        for (let f = 0; f < clip.frames; f++) {
          clip.bones.forEach((n, i) =>
            rig.source
              .getObjectByName(n)!
              .quaternion.fromArray(baked.quats, (f * clip.bones.length + i) * 4),
          );
          clip.moved.forEach((n, i) =>
            rig.source
              .getObjectByName(n)!
              .position.fromArray(baked.positions, (f * clip.moved.length + i) * 3),
          );
          rig.source.updateMatrixWorld(true);
          const where = `${clip.name} ${version} frame ${f}`;
          expect(lowest(), `${where}: lower sole`).toBeLessThan(0.03);
          expect(Math.abs(at('Hips').z), `${where}: hips from the sim's body`).toBeLessThan(1.1);
        }
      }
    }
  });
});
