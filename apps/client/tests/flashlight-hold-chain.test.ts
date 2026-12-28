/**
 * The held flashlight works out only its hand's chain of world matrices each frame (#412), not the
 * whole body's: the pose is the same as with the whole body brought up to date first, as before.
 */
import { type Bone, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import { FlashlightHold } from '../src/characters/flashlight-hold';
import type { LocomotionInput } from '../src/characters/locomotion';
import { aimFromYawPitch } from '../src/characters/player-flashlight';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel } from '../src/engine/lighting/flashlight-model';
import { loadRealRig } from './fixtures/real-rig';

const WALK: LocomotionInput = { mode: 'WALK', speed: 3.6, vy: 0 };

describe.each(BODY_FRAMES)('%s body', (frame) => {
  it('holds the light as it did when the whole body was worked out first', async () => {
    const rig = await loadRealRig(frame);
    const pose = async (wholeBody: boolean) => {
      const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
      const light = new FlashlightHold(createFlashlightModel(8));
      light.bind(view.root.children[0]!);
      for (let i = 0; i < 20; i++) {
        view.root.rotation.y = i * 0.3; // the body turns while it walks
        view.root.scale.setScalar(1 + i * 0.01); // and its size, as an appearance can
        view.update(WALK, 0.05);
        if (wholeBody) view.root.updateMatrixWorld(true);
        const aim = aimFromYawPitch(i * 0.2, -0.5 + i * 0.05, new Vector3());
        light.update(aim, view.root.rotation.y, true, 0.05, new Vector3(), new Vector3());
      }
      view.root.updateMatrixWorld(true);
      const bones: number[] = [];
      view.root.traverse((o) => {
        if ((o as Bone).isBone) bones.push(...o.quaternion.toArray(), ...o.position.toArray());
      });
      return [...bones, ...light.model.root.matrixWorld.elements];
    };
    const now = await pose(false);
    const before = await pose(true);
    expect(now.length).toBe(before.length);
    now.forEach((v, i) => expect(v).toBeCloseTo(before[i]!, 6));
  });
});
