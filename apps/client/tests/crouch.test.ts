/**
 * The crouch on the real bodies (#262). The one before it met a knee angle and still read as a
 * torso on short shins from behind: the feet were level, so the thighs vanished behind the back.
 * So this holds the whole shape: the knees, the stagger, the lean, a narrow track, feet that
 * travel forward and not sideways, hips that stay level, a flashlight clear of the knee, soles on
 * the ground through every blend, and a figure the play camera keeps in view.
 */
import { PropertyBinding, type SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES, type BodyFrame } from '@fch/protocol';
import { DEFAULT_MOVEMENT } from '@fch/sim';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { CharacterView } from '../src/characters/character-view';
import { FlashlightHold } from '../src/characters/flashlight-hold';
import { GAITS } from '../src/characters/gait';
import type { LocomotionInput } from '../src/characters/locomotion';
import { aimFromYawPitch } from '../src/characters/player-flashlight';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel } from '../src/engine/lighting/flashlight-model';
import { loadRealRig } from './fixtures/real-rig';

const DEG = 180 / Math.PI;
const DT = 1 / 60;
const UP = new Vector3(0, 1, 0);
const IDLE: LocomotionInput = { mode: 'IDLE', speed: 0, vy: 0 };
const CROUCH: LocomotionInput = { mode: 'CROUCH', speed: 0, vy: 0 };
const SNEAK: LocomotionInput = { mode: 'CROUCH', speed: GAITS.sneak.speed, vy: 0 };
const RUN: LocomotionInput = { mode: 'SPRINT', speed: GAITS.run.speed, vy: 0 };
const SIDES = ['L', 'R'] as const;

async function make(frame: BodyFrame, fps = 60) {
  const dt = 1 / fps;
  const rig = await loadRealRig(frame);
  const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
  const light = new FlashlightHold(createFlashlightModel(8));
  light.bind(view.root.children[0]!);
  const aim = aimFromYawPitch(0, -0.1, new Vector3());
  const lens = new Vector3();
  const at = (name: string) =>
    view.root
      .getObjectByName(PropertyBinding.sanitizeNodeName(name))!
      .getWorldPosition(new Vector3());
  return {
    view,
    lens,
    at,
    /** Play `input` for `seconds`, calling `each` after every frame. */
    play(input: LocomotionInput, seconds: number, each?: () => void) {
      for (let i = 0; i < Math.round(seconds * fps); i++) {
        view.update(input, dt);
        light.update(aim, 0, true, dt, lens, new Vector3());
        view.root.updateMatrixWorld(true);
        each?.();
      }
    },
    knee(side: string) {
      const j = at(`LowerLeg.${side}`);
      const thigh = j.clone().sub(at(`UpperLeg.${side}`));
      return thigh.angleTo(at(`Foot.${side}`).sub(j)) * DEG;
    },
    lean: () => at('Neck').sub(at('Hips')).angleTo(UP) * DEG,
    hips: () => (at('UpperLeg.L').y + at('UpperLeg.R').y) / 2,
    /** Out from the midline, for a foot or a knee. The body faces -Z, its left towards -X. */
    out: (bone: string, side: string) => at(`${bone}.${side}`).x * (side === 'L' ? -1 : 1),
  };
}

describe.each(BODY_FRAMES)('%s crouch', (frame) => {
  it('stands low with bent knees, one foot ahead, on a narrow base', async () => {
    const c = await make(frame);
    c.play(IDLE, 1);
    const standing = c.hips();
    c.play(CROUCH, 1.5);
    for (const side of SIDES) {
      expect(c.out('Foot', side), 'foot from the midline (m)').toBeGreaterThan(0.09);
      expect(c.out('Foot', side), 'foot from the midline (m)').toBeLessThan(0.14);
      // Apart, but no squat with the knees flung wide.
      expect(c.out('LowerLeg', side), 'knee from the midline (m)').toBeLessThan(0.25);
    }
    // The leg that carries the weight.
    expect(c.knee('R')).toBeGreaterThanOrEqual(90);
    expect(c.knee('R')).toBeLessThanOrEqual(110);
    expect(standing - c.hips(), 'hips lowered (m)').toBeGreaterThan(0.25);
    expect(c.at('Foot.R').z - c.at('Foot.L').z, 'left foot ahead (m)').toBeGreaterThan(0.3);
    expect(c.lean()).toBeGreaterThan(25);
    expect(c.lean()).toBeLessThan(35);
    // The free hand is in front of the thigh: inside the elbow, ahead of the hips.
    expect(c.out('Hand', 'L')).toBeLessThan(c.out('LowerArm', 'L'));
    expect(c.at('Hips').z - c.at('Hand.L').z).toBeGreaterThan(0.2);
    c.view.dispose();
  });

  it('sneaks forward: level hips, feet on their own lines, no knees flung out', async () => {
    const c = await make(frame);
    c.play(SNEAK, 1.5);
    const range = () => ({ lo: Infinity, hi: -Infinity });
    const add = (r: { lo: number; hi: number }, v: number) => {
      r.lo = Math.min(r.lo, v);
      r.hi = Math.max(r.hi, v);
    };
    const [hips, lean, knees, sole] = [range(), range(), range(), range()];
    const feet = { L: range(), R: range() };
    const travel = { L: range(), R: range() };
    let kneeOut = 0;
    c.play(SNEAK, 2, () => {
      add(hips, c.hips());
      add(lean, c.lean());
      add(sole, c.view.groundClearance());
      for (const side of SIDES) {
        add(knees, c.knee(side));
        add(feet[side], c.out('Foot', side));
        add(travel[side], c.at(`Foot.${side}`).z);
        kneeOut = Math.max(kneeOut, c.out('LowerLeg', side));
      }
    });
    expect(hips.hi - hips.lo, 'hip bob (m)').toBeLessThan(0.05);
    expect(lean.lo).toBeGreaterThan(25);
    expect(lean.hi).toBeLessThan(35);
    // A step straightens one knee and folds the other; neither ever stands up or kneels.
    expect(knees.lo).toBeGreaterThan(55);
    expect(knees.hi).toBeLessThan(130);
    expect(sole.lo, 'lowest sole (m)').toBeGreaterThan(-0.015);
    expect(sole.hi, 'lowest sole (m)').toBeLessThan(0.015);
    for (const side of SIDES) {
      expect(feet[side].lo, 'foot from the midline (m)').toBeGreaterThan(0.08);
      expect(feet[side].hi, 'foot from the midline (m)').toBeLessThan(0.13);
      expect(feet[side].hi - feet[side].lo, 'sideways foot travel (m)').toBeLessThan(0.02);
      expect(travel[side].hi - travel[side].lo, 'forward foot travel (m)').toBeGreaterThan(0.6);
    }
    expect(kneeOut, 'knee from the midline (m)').toBeLessThan(0.27);
    c.view.dispose();
  });

  it('holds the flashlight clear of the knee', async () => {
    const c = await make(frame);
    let nearest = Infinity;
    for (const input of [CROUCH, SNEAK]) {
      c.play(input, 1.5);
      c.play(input, 1, () => {
        nearest = Math.min(nearest, c.lens.distanceTo(c.at('LowerLeg.R')));
      });
    }
    expect(nearest, 'lens to the knee joint (m)').toBeGreaterThan(0.25);
    c.view.dispose();
  });

  // Before #262 the soles sank up to 3 cm on the way into a crouch and 7.5 cm out of a sneak,
  // and standing up moved the hips by up to 10.7 cm in one frame at 60 fps.
  describe.each([30, 60])('at %d fps', (fps) => {
    it.each([
      ['idle to crouch', IDLE, CROUCH, 0.02, 0.05],
      ['crouch to idle', CROUCH, IDLE, 0.02, 0.082],
      ['crouch to sneak', CROUCH, SNEAK, 0.01, 0.03],
      ['sneak to crouch', SNEAK, CROUCH, 0.02, 0.05],
      ['run to sneak', RUN, SNEAK, 0.032, 0.082],
      ['sneak to run', SNEAK, RUN, 0.032, 0.082],
      ['run to crouch', RUN, CROUCH, 0.032, 0.082],
      ['crouch to run', CROUCH, RUN, 0.032, 0.082],
    ])('%s: soles on the ground, no jump of the hips', async (_, from, to, sink, step) => {
      // Whatever moment of its loop the first pose is left at.
      for (const seconds of [1.5, 1.6, 1.7, 1.8, 1.9]) {
        const c = await make(frame, fps);
        c.play(from, seconds);
        let low = Infinity;
        let jump = 0;
        let hips = c.at('Hips').y;
        c.play(to, 0.7, () => {
          low = Math.min(low, c.view.groundClearance());
          jump = Math.max(jump, Math.abs(c.at('Hips').y - hips));
          hips = c.at('Hips').y;
        });
        expect(low, 'lowest sole (m)').toBeGreaterThan(-sink);
        // A frame at 30 fps covers twice the time.
        expect(jump, 'hips in one frame (m)').toBeLessThan((step * 60) / fps + 0.01);
        c.view.dispose();
      }
    });
  });

  it.each([
    ['portrait', 390 / 844],
    ['landscape', 844 / 390],
  ])('stays whole in the play camera, head to feet: %s', async (_, aspect) => {
    const c = await make(frame);
    const cam = new ThirdPersonCamera();
    cam.setAspect(aspect);
    c.play(CROUCH, 1.5);
    for (let i = 0; i < 120; i++)
      cam.update({ focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side: 1 }, DT);
    cam.camera.updateMatrixWorld(true);
    for (const bone of ['Head', 'Hips', 'Foot.L', 'Foot.R', 'Hand.L', 'Hand.R']) {
      const p = c.at(bone).project(cam.camera);
      expect(Math.abs(p.x), `${bone} across`).toBeLessThan(0.9);
      expect(Math.abs(p.y), `${bone} up`).toBeLessThan(0.95);
    }
    c.view.dispose();
  });

  it.each(BODY_FRAMES)(
    'is as tall as the body that gets hit, within 5 cm (#333): %s',
    async (frame) => {
      const c = await make(frame);
      const { crouchHeight } = DEFAULT_MOVEMENT;
      const point = new Vector3();
      /** The highest point of the drawn body, hair and all, above the ground. */
      const top = () => {
        let y = 0;
        c.view.root.updateMatrixWorld(true);
        c.view.root.traverse((o) => {
          const mesh = o as SkinnedMesh;
          if (!mesh.isSkinnedMesh) return;
          const n = mesh.geometry.getAttribute('position').count;
          for (let i = 0; i < n; i += 3)
            y = Math.max(y, mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld).y);
        });
        return y;
      };
      for (const input of [CROUCH, SNEAK]) {
        c.play(input, 1);
        for (let i = 0; i < 8; i++) {
          c.play(input, 0.1);
          expect(Math.abs(top() - crouchHeight), `${input.speed} m/s: ${top()}`).toBeLessThan(0.05);
        }
      }
    },
  );
});
