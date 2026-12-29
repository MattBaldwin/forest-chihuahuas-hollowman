import { BODY_FRAMES } from '@fch/protocol';
import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/*
 * After the finisher the front foot comes back under the body at once (#310): seen from above and
 * behind, a foot left far ahead reads as a knee held up.
 */
const FRAME = 1 / 30;

describe.each(BODY_FRAMES)('the finisher’s front leg, %s body', (frame) => {
  it.each(['near', 'far'] as const)(
    '%s: down within 3 frames, and the hips never drop',
    async (v) => {
      const rig = await loadRealRig(frame);
      const { scale } = PLAYER_RIGS[frame];
      const clip = rig.swings!.overhead!;
      const baked = v === 'near' ? clip : clip.far;
      const at = (seconds: number) => {
        const f = Math.round((seconds / clip.seconds) * (clip.frames - 1));
        const [b, m] = [f * clip.bones.length, f * clip.moved.length];
        const node = (n: string) => rig.source.getObjectByName(n)!;
        clip.bones.forEach((n, i) =>
          node(n).quaternion.copy(new Quaternion().fromArray(baked.quats, (b + i) * 4)),
        );
        clip.moved.forEach((n, i) => node(n).position.fromArray(baked.positions, (m + i) * 3));
        rig.source.updateMatrixWorld(true);
        const place = (n: string) => node(n).getWorldPosition(new Vector3()).multiplyScalar(scale);
        return { hips: place('Hips'), knee: place('LowerLegR'), foot: place('FootR') };
      };
      const [windup, active, recovery] = clip.spec.seconds;
      const over = windup + active;
      for (let k = 3; k * FRAME < recovery + 0.1; k++) {
        const { hips, knee, foot } = at(over + k * FRAME);
        const where = `${k} frames after the blow`;
        expect.soft(foot.z - hips.z, `foot ahead of the hips (m), ${where}`).toBeLessThan(0.25);
        expect.soft(hips.y - knee.y, `knee below the hips (m), ${where}`).toBeGreaterThan(0.2);
        expect.soft(hips.y, `hips (m), ${where}`).toBeGreaterThan(0.72);
      }
    },
  );
});
