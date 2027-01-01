/**
 * Ground contact on uneven ground (#198, #262): the body comes up faster while a sole is below the
 * ground than it settles down, on every surface and at every frame rate, and only then.
 */
import { Group } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES, type BodyFrame } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import { GAITS } from '../src/characters/gait';
import { findSoles } from '../src/characters/ground-contact';
import type { LocomotionInput } from '../src/characters/locomotion';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

const INPUTS: Record<string, LocomotionInput> = {
  sneak: { mode: 'CROUCH', speed: GAITS.sneak.speed, vy: 0 },
  walk: { mode: 'WALK', speed: GAITS.walk.speed, vy: 0 },
  jog: { mode: 'WALK', speed: GAITS.jog.speed, vy: 0 },
  run: { mode: 'SPRINT', speed: GAITS.run.speed, vy: 0 },
};

type Ground = (x: number, z: number) => number;

async function travel(
  frame: BodyFrame,
  input: LocomotionInput,
  ground: Ground,
  fps: number,
  seconds: number,
) {
  const rig = await loadRealRig(frame);
  const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
  view.groundAt = ground;
  const parent = new Group();
  parent.add(view.root);
  const out: { gap: number; offset: number; z: number }[] = [];
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    view.root.position.z -= input.speed / fps;
    view.root.position.y = ground(0, view.root.position.z);
    view.update(input, 1 / fps);
    parent.updateMatrixWorld(true);
    out.push({
      gap: view.groundClearance(),
      offset: view.groundOffset,
      z: view.root.position.z,
    });
  }
  view.dispose();
  return out;
}

describe.each(BODY_FRAMES)('%s on uneven ground', (frame) => {
  describe.each([30, 60])('at %d fps', (fps) => {
    it.each([
      ['up', -0.35],
      ['down', 0.35],
    ])('a 19° slope %s: no gait sinks into it', async (_, grade) => {
      for (const [name, input] of Object.entries(INPUTS)) {
        const frames = await travel(frame, input, (_x, z) => z * grade, fps, 3);
        const settled = frames.slice(fps);
        const low = Math.min(...settled.map((f) => f.gap));
        expect(low, `${name}: lowest sole (m)`).toBeGreaterThan(-0.05);
      }
    });

    it('a 20 cm step up: the soles come out of it within a tenth of a second', async () => {
      const step = -4;
      for (const input of [INPUTS.sneak!, INPUTS.jog!]) {
        const frames = await travel(frame, input, (_x, z) => (z < step ? 0.2 : 0), fps, 4);
        const over = frames.filter((f) => f.z < step - 0.1 * input.speed - 0.45);
        expect(over.length).toBeGreaterThan(fps / 4);
        expect(Math.min(...over.map((f) => f.gap)), 'lowest sole (m)').toBeGreaterThan(-0.04);
      }
    });
  });

  it('stands on what the simulation has it on, not sunk to the terrain under that (#483)', async () => {
    const rig = await loadRealRig(frame);
    for (const grade of [0, 0.3])
      for (const high of [0, 0.2, 0.3, 0.54, 0.9]) {
        const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
        view.groundAt = (_x, z) => z * grade;
        // The round foot of the simulation's body hangs a little above a slope.
        const hang = 0.02 + 0.35 * (Math.hypot(1, grade) - 1);
        view.root.position.y = high + hang;
        for (let i = 0; i < 60; i++) view.update({ mode: 'WALK', speed: 0, vy: 0 }, 1 / 60);
        expect(
          view.root.position.y + view.groundOffset,
          `${high} up, grade ${grade}`,
        ).toBeGreaterThan(high - 0.09 * (grade ? 1 : 0) - 0.03);
        expect(Math.abs(view.groundClearance()), `${high} up, grade ${grade}`).toBeLessThan(0.02);
        view.dispose();
      }
  });

  it.each([-0.3, -0.15, 0.15, 0.3])(
    'a still crouch has both feet on a slope of %d, and level ground leaves it alone',
    async (grade) => {
      const rig = await loadRealRig(frame);
      const soles = findSoles(rig.source, ['Foot.L', 'Foot.R'])!;
      const heights = (slope: number) => {
        const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
        const ground: Ground = (_x, z) => z * slope;
        view.groundAt = ground;
        for (let i = 0; i < 90; i++) view.update({ mode: 'CROUCH', speed: 0, vy: 0 }, 1 / 60);
        view.root.updateMatrixWorld(true);
        const out = soles.feet.map((name, f) => {
          const bone = view.root.getObjectByName(name)!;
          return Math.min(
            ...soles.points[f]!.map((q) => {
              const p = q.clone().applyMatrix4(bone.matrixWorld);
              return p.y - ground(p.x, p.z);
            }),
          );
        });
        view.dispose();
        return out;
      };
      for (const h of [...heights(grade), ...heights(0)]) expect(Math.abs(h)).toBeLessThan(0.01);
    },
  );

  it('settles the same at 30 and 60 fps', async () => {
    const sunkAfter = async (fps: number) => {
      const rig = await loadRealRig(frame);
      const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
      let height = 0;
      view.groundAt = () => height;
      const idle: LocomotionInput = { mode: 'IDLE', speed: 0, vy: 0 };
      for (let i = 0; i < fps; i++) view.update(idle, 1 / fps);
      const before = view.groundOffset;
      height = 0.1;
      const gone: number[] = [];
      for (let i = 0; i < fps / 5; i++) {
        view.update(idle, 1 / fps);
        if (((i + 1) * 30) % fps === 0) gone.push(view.groundOffset - before);
      }
      view.dispose();
      return gone;
    };
    const [slow, fast] = [await sunkAfter(30), await sunkAfter(60)];
    expect(fast).toHaveLength(slow.length);
    slow.forEach((v, i) => expect(v).toBeCloseTo(fast[i]!, 2));
  });

  it('lands from a jump on its feet, without sinking or bouncing', async () => {
    const rig = await loadRealRig(frame);
    for (const fps of [30, 60]) {
      const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
      view.groundAt = () => 0;
      let vy = 5;
      let y = 0;
      while (y >= 0) {
        view.root.position.y = y;
        view.update({ mode: 'AIRBORNE', speed: 0, vy }, 1 / fps);
        y += vy / fps;
        vy -= 15 / fps;
      }
      view.root.position.y = 0;
      const gaps: number[] = [];
      for (let i = 0; i < fps / 2; i++) {
        view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 1 / fps);
        gaps.push(view.groundClearance());
      }
      // The first frames bring the feet down; after a tenth of a second they are planted.
      const after = gaps.slice(Math.round(fps / 10));
      expect(Math.min(...after), 'lowest sole (m)').toBeGreaterThan(-0.03);
      expect(Math.max(...after), 'lowest sole (m)').toBeLessThan(0.05);
      view.dispose();
    }
  });
});

describe('soles', () => {
  it('come up faster than they go down', async () => {
    const rig = await loadRealRig('MASCULINE');
    const idle: LocomotionInput = { mode: 'IDLE', speed: 0, vy: 0 };
    const moved = (to: number) => {
      const view = new CharacterView(PLAYER_RIGS.MASCULINE, rig.source, rig.clips);
      let height = 0;
      view.groundAt = () => height;
      for (let i = 0; i < 120; i++) view.update(idle, 1 / 60);
      const before = view.groundOffset;
      height = to;
      view.update(idle, 1 / 60);
      const share = (view.groundOffset - before) / to;
      view.dispose();
      return share;
    };
    expect(moved(0.1)).toBeCloseTo(1 - Math.exp(-1), 1);
    expect(moved(-0.1)).toBeCloseTo(1 - Math.exp(-0.5), 1);
  });
});
