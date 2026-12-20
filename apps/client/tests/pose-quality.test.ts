/**
 * Pose quality on the real player bodies (#198): in every grounded gait, with and without the
 * flashlight raised, the soles stay on the ground and the arms, hands and flashlight stay out of
 * the torso and thighs. The models are skinned on the CPU in Node, a few frames a second.
 */
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import { FlashlightHold } from '../src/characters/flashlight-hold';
import type { LocomotionInput } from '../src/characters/locomotion';
import { aimFromYawPitch } from '../src/characters/player-flashlight';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel } from '../src/engine/lighting/flashlight-model';
import { armPenetration } from './fixtures/pose-checks';
import { loadRealRig } from './fixtures/real-rig';

const GAITS: Record<string, LocomotionInput> = {
  idle: { mode: 'IDLE', speed: 0, vy: 0 },
  walk: { mode: 'WALK', speed: 3.6, vy: 0 },
  sprint: { mode: 'SPRINT', speed: 6.4, vy: 0 },
  crouchIdle: { mode: 'CROUCH', speed: 0, vy: 0 },
  crouchWalk: { mode: 'CROUCH', speed: 1.7, vy: 0 },
};
/** Sampled at 10 fps for 1.2 s, after 0.5 s to blend in. */
const DT = 0.1;
const SETTLE = 5;
const FRAMES = 12;
/** Cloth thickness: closer than this is touching, not clipping. */
const SKIN = 0.01;
/** Allowed: a centimetre of contact; at most 4 cm of sole sunk or 2 cm lifted (5 cm in a
 * sprint, whose stride has a moment with both feet off the ground). */
const MAX_PENETRATION = 0.015;
const GROUND = { below: -0.04, above: 0.02 };
const FLIGHT = new Set(['sprint']);

describe.each(BODY_FRAMES)('%s body', (frame) => {
  it.each(Object.keys(GAITS))(
    '%s: grounded, arms and flashlight clear of the body',
    async (gait) => {
      const rig = await loadRealRig(frame);
      for (const hold of [false, true]) {
        const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
        const light = new FlashlightHold(createFlashlightModel(8));
        light.bind(view.root.children[0]!);
        const aim = aimFromYawPitch(0, -0.1, new Vector3());
        const props = light.model.root.children.filter((o) => 'geometry' in o) as never[];
        let deepest = 0;
        let low = Infinity;
        let high = -Infinity;
        for (let i = 0; i < SETTLE + FRAMES; i++) {
          view.update(GAITS[gait]!, DT);
          light.update(aim, 0, hold, DT, new Vector3(), new Vector3());
          if (i < SETTLE) continue;
          deepest = Math.max(deepest, armPenetration(view.root, SKIN, hold ? props : []));
          const gap = view.groundClearance();
          low = Math.min(low, gap);
          high = Math.max(high, gap);
        }
        expect(deepest, `${hold ? 'holding' : 'arms free'}: deepest clip`).toBeLessThanOrEqual(
          MAX_PENETRATION,
        );
        expect(low, 'lowest sole').toBeGreaterThanOrEqual(GROUND.below);
        expect(high, 'lowest sole').toBeLessThanOrEqual(FLIGHT.has(gait) ? 0.05 : GROUND.above);
      }
    },
  );
});
