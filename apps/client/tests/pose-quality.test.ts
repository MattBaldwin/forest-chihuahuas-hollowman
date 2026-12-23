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
  walk: { mode: 'WALK', speed: 1.5, vy: 0 },
  jog: { mode: 'WALK', speed: 3.6, vy: 0 },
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
/** Allowed: a centimetre of contact; at most 4 cm of sole sunk or 2 cm lifted. A jog and a run
 * have a flight phase with both feet off the ground (#231): the lowest sole may lift 6 cm and
 * 11 cm there. */
const MAX_PENETRATION = 0.015;
const GROUND = { below: -0.04, above: 0.02 };
const FLIGHT: Record<string, number> = { jog: 0.06, sprint: 0.11 };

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
        expect(high, 'lowest sole').toBeLessThanOrEqual(FLIGHT[gait] ?? GROUND.above);
      }
    },
  );
});

/**
 * The flashlight grip curls the fingers after the mixer. three's mixer skips a bone whose clip
 * value has not changed, so the curl once stacked up frame after frame and the fingers spun
 * round the barrel: the hand "flickered" (#198). Holding still, the fingertips must move no more
 * than the hand they hang from.
 */
describe('held flashlight', () => {
  it('keeps the fingers still on a still hand', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(PLAYER_RIGS.MASCULINE, rig.source, rig.clips);
    const light = new FlashlightHold(createFlashlightModel(8));
    light.bind(view.root.children[0]!);
    const aim = aimFromYawPitch(0, -0.05, new Vector3());
    const names = ['HandR', 'Index4R', 'Middle4R', 'Ring4R', 'Pinky4R', 'Thumb3R'];
    const history = names.map(() => [] as Vector3[]);
    let worst = 0;
    for (let i = 0; i < 20; i++) {
      view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 1 / 30);
      light.update(aim, 0, true, 1 / 30, new Vector3(), new Vector3());
      if (i < 10) continue;
      names.forEach((name, n) => {
        const h = history[n]!;
        h.push(view.root.getObjectByName(name)!.getWorldPosition(new Vector3()));
        // Frame-to-frame acceleration: a steady sway is near 0, a spin is centimetres.
        if (h.length >= 3) {
          const [a, b, c] = h.slice(-3) as [Vector3, Vector3, Vector3];
          worst = Math.max(worst, a.clone().add(c).addScaledVector(b, -2).length());
        }
      });
    }
    expect(worst).toBeLessThan(0.002);
  });
});
