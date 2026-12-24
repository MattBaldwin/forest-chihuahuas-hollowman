/**
 * The relaxed stance and the way in and out of it (#257), on the real bodies as the client plays
 * them: the player stands on nearly straight legs with the weight on one of them, feet still, and
 * blends into the other states without a hop. The flashlight arm stays by the body in a gait.
 */
import { type Object3D, PropertyBinding, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES, BODY_TYPES, type BodyFrame, DEFAULT_APPEARANCE } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import { FlashlightHold } from '../src/characters/flashlight-hold';
import { RELAXED_STANCE } from '../src/characters/gait';
import type { LocomotionInput } from '../src/characters/locomotion';
import { aimFromYawPitch } from '../src/characters/player-flashlight';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel } from '../src/engine/lighting/flashlight-model';
import { armPenetration } from './fixtures/pose-checks';
import { loadRealRig } from './fixtures/real-rig';

const FPS = 60;
const DEG = 180 / Math.PI;
const STATES: Record<string, LocomotionInput> = {
  idle: { mode: 'IDLE', speed: 0, vy: 0 },
  walk: { mode: 'WALK', speed: 1.5, vy: 0 },
  jog: { mode: 'WALK', speed: 3.6, vy: 0 },
  run: { mode: 'SPRINT', speed: 6.4, vy: 0 },
  crouch: { mode: 'CROUCH', speed: 0, vy: 0 },
};

async function makeView(frame: BodyFrame): Promise<CharacterView> {
  const rig = await loadRealRig(frame);
  return new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
}

/** A bone's world position. `view.root` must have its matrices up to date. */
function at(view: CharacterView, name: string): Vector3 {
  const bone = view.root.getObjectByName(PropertyBinding.sanitizeNodeName(name)) as Object3D;
  return bone.getWorldPosition(new Vector3());
}

/** The bend at the middle joint of a limb (degrees, 0 straight). */
function bend(view: CharacterView, a: string, b: string, c: string): number {
  const joint = at(view, b);
  return joint.clone().sub(at(view, a)).angleTo(at(view, c).sub(joint)) * DEG;
}

function play(view: CharacterView, state: string, seconds: number, each?: () => void): void {
  for (let i = 0; i < Math.round(seconds * FPS); i++) {
    view.update(STATES[state]!, 1 / FPS);
    if (!each) continue;
    view.root.updateMatrixWorld(true);
    each();
  }
}

describe.each(BODY_FRAMES)('%s body', (frame) => {
  it('stands at ease: knees 5 to 10 degrees, weight on one leg, feet still', async () => {
    const view = await makeView(frame);
    play(view, 'idle', 1);
    view.root.updateMatrixWorld(true);
    const feet = ['Foot.L', 'Foot.R'].map((n) => at(view, n));
    const middle = (feet[0]!.x + feet[1]!.x) / 2;
    // The model is drawn facing -Z, so its left is -X here.
    const left = Math.sign(feet[0]!.x - middle);
    let slide = 0;
    let breath = { low: Infinity, high: -Infinity };
    play(view, 'idle', RELAXED_STANCE.seconds, () => {
      for (const s of ['L', 'R']) {
        const knee = bend(view, `UpperLeg.${s}`, `LowerLeg.${s}`, `Foot.${s}`);
        expect(knee, `${s} knee (°)`).toBeGreaterThan(5);
        expect(knee, `${s} knee (°)`).toBeLessThan(10.5);
      }
      const hips = (at(view, 'UpperLeg.L').x + at(view, 'UpperLeg.R').x) / 2;
      expect((hips - middle) * left, 'hips towards the left foot (m)').toBeGreaterThan(0.005);
      feet.forEach((f, i) => {
        slide = Math.max(slide, f.distanceTo(at(view, i ? 'Foot.R' : 'Foot.L')));
      });
      const shoulder = at(view, 'UpperArm.L').y;
      breath = { low: Math.min(breath.low, shoulder), high: Math.max(breath.high, shoulder) };
      expect(Math.abs(view.groundClearance()), 'soles on the ground (m)').toBeLessThan(0.01);
    });
    expect(slide, 'foot movement over the loop (m)').toBeLessThan(0.003);
    // It breathes, gently.
    expect(breath.high - breath.low, 'shoulders rise (m)').toBeGreaterThan(0.002);
    expect(breath.high - breath.low, 'shoulders rise (m)').toBeLessThan(0.015);
    view.dispose();
  });

  it.each(BODY_TYPES)('hangs the arms clear of a %s build', async (bodyType) => {
    const view = await makeView(frame);
    view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: frame, bodyType });
    for (const state of ['idle', 'walk']) {
      let deepest = 0;
      let frames = 0;
      play(view, state, 1.5, () => {
        if (frames++ >= FPS / 2 && frames % 6 === 0)
          deepest = Math.max(deepest, armPenetration(view.root));
      });
      expect(deepest, `${state}: deepest clip (m)`).toBeLessThanOrEqual(0.005);
    }
    view.dispose();
  });

  it.each(['walk', 'jog', 'run', 'crouch'])(
    'blends into and out of %s without a hop',
    async (to) => {
      const view = await makeView(frame);
      const height = (state: string, seconds: number) => {
        let low = Infinity;
        let high = -Infinity;
        play(view, state, seconds, () => {
          const y = at(view, 'Hips').y;
          low = Math.min(low, y);
          high = Math.max(high, y);
        });
        return { low, high };
      };
      play(view, 'idle', 1);
      const standing = height('idle', 1);
      const into = height(to, 1);
      const moving = height(to, 2);
      const out = height('idle', 1);
      // Between two states the hips stay within the heights those states have themselves.
      const high = Math.max(standing.high, moving.high);
      const low = Math.min(standing.low, moving.low);
      for (const blend of [into, out]) {
        expect(blend.high - high, 'above both states (m)').toBeLessThan(0.015);
        expect(low - blend.low, 'below both states (m)').toBeLessThan(0.015);
      }
      view.dispose();
    },
  );

  it('walks level: the hips rise and fall under 6 cm', async () => {
    const view = await makeView(frame);
    play(view, 'walk', 1);
    let low = Infinity;
    let high = -Infinity;
    play(view, 'walk', 2, () => {
      const y = at(view, 'Hips').y;
      low = Math.min(low, y);
      high = Math.max(high, y);
    });
    expect(high - low).toBeLessThan(0.06);
    view.dispose();
  });

  it.each(['idle', 'walk', 'jog', 'run'])(
    'holds the flashlight by the body while in %s: elbow in, bent, clear of hip and thigh',
    async (state) => {
      const view = await makeView(frame);
      const light = new FlashlightHold(createFlashlightModel(8));
      light.bind(view.root.children[0]!);
      const aim = aimFromYawPitch(0, -0.1, new Vector3());
      const props = light.model.root.children.filter((o) => 'geometry' in o) as never[];
      let flare = 0;
      const elbow = { low: 180, high: 0 };
      let deepest = 0;
      for (let i = 0; i < 90; i++) {
        view.update(STATES[state]!, 1 / 30);
        light.update(aim, 0, true, 1 / 30, new Vector3(), new Vector3());
        if (i < 30) continue;
        view.root.updateMatrixWorld(true);
        // Seen from behind: how far the elbow stands out past its shoulder, from the vertical.
        const shoulder = at(view, 'UpperArm.R');
        const joint = at(view, 'LowerArm.R');
        const out = Math.abs(joint.x) - Math.abs(shoulder.x);
        flare = Math.max(flare, Math.atan2(out, shoulder.y - joint.y) * DEG);
        const angle = bend(view, 'UpperArm.R', 'LowerArm.R', 'Hand.R');
        elbow.low = Math.min(elbow.low, angle);
        elbow.high = Math.max(elbow.high, angle);
        if (i % 3 === 0) deepest = Math.max(deepest, armPenetration(view.root, 0, props));
      }
      expect(flare, 'elbow out from the shoulder (°)').toBeLessThan(20);
      expect(elbow.low, 'elbow bend (°)').toBeGreaterThan(20);
      expect(elbow.high, 'elbow bend (°)').toBeLessThan(60);
      expect(deepest, 'hand or flashlight in the body (m)').toBeLessThan(0.005);
      view.dispose();
    },
  );
});
