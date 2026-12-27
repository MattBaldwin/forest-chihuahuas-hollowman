import { BODY_FRAMES } from '@fch/protocol';
import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/* No gait turns an arm over in a frame (#310): a runner's stick used to flip twice a stride. */
const DEG = 180 / Math.PI;

describe.each(BODY_FRAMES)('arms of a moving %s body', (frame) => {
  it.each([
    ['WALK', 1.4],
    ['WALK', 3.6],
    ['SPRINT', 5.6],
    ['CROUCH', 1.5],
  ] as const)(
    '%s at %s m/s: no joint turns more than 15 degrees in a 60 Hz frame',
    async (mode, speed) => {
      const rig = await loadRealRig(frame);
      const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
      const names = ['UpperArm', 'LowerArm', 'Hand'].flatMap((n) => [`${n}L`, `${n}R`]);
      const joints = names.map((n) => view.body.getObjectByName(n)!);
      const last = joints.map(() => new Quaternion());
      for (let i = 0; i < 150; i++) {
        view.update({ mode, speed, vy: 0 }, 1 / 60);
        joints.forEach((j, k) => {
          const turned = j.quaternion.angleTo(last[k]!) * DEG;
          last[k]!.copy(j.quaternion);
          // Once the gait has settled.
          if (i > 40) expect(turned, `${names[k]}, frame ${i}`).toBeLessThan(15);
        });
      }
      view.dispose();
    },
  );
});
