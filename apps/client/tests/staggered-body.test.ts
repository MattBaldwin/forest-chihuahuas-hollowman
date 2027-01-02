import { BODY_FRAMES } from '@fch/protocol';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/*
 * The heaviest blow shows on whoever takes it (#310). A blow that staggered moved the head three
 * centimetres further than a light one, over arms that hung where they were.
 */

const FPS = 30;
const BONES = ['Head', 'Chest', 'Hand.L', 'Hand.R', 'Foot.L', 'Foot.R'] as const;
const up = new Vector3(0, 1, 0);

describe.each(BODY_FRAMES)('a %s body', (frame) => {
  /** How far each bone has gone in every picture after the blow, which comes from ahead (m). */
  async function struck(staggers: boolean) {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    const step = (action: 'NONE' | 'STAGGER' = 'NONE') => {
      view.update({ mode: 'IDLE', speed: 0, vy: 0, action }, 1 / FPS);
      view.root.updateMatrixWorld(true);
    };
    const pose = () =>
      BONES.map((b) =>
        view.body.getObjectByName(b.replace('.', ''))!.getWorldPosition(new Vector3()),
      );
    for (let i = 0; i < 20; i++) step();
    const rest = pose();
    // (As for a bare fist: 0.62 of the strongest.)
    view.struck(0, 1, 0.62, 1);
    if (staggers) view.stumble();
    const pictures: Vector3[][] = [];
    /** In every picture, for each arm: how far its two parts are off level, and off one line (°). */
    const arms: { upper: number; fore: number; bend: number }[][] = [];
    const at = (b: string) => view.body.getObjectByName(b)!.getWorldPosition(new Vector3());
    const deg = (r: number) => (r * 180) / Math.PI;
    for (let i = 1; i <= 45; i++) {
      step(staggers && i < 9 ? 'STAGGER' : 'NONE');
      pictures.push(pose().map((p, b) => p.sub(rest[b]!)));
      arms.push(
        ['L', 'R'].map((s) => {
          const elbow = at(`LowerArm${s}`);
          const upper = elbow.clone().sub(at(`UpperArm${s}`));
          const fore = at(`Hand${s}`).sub(elbow);
          return {
            upper: Math.abs(90 - deg(upper.angleTo(up))),
            fore: Math.abs(90 - deg(fore.angleTo(up))),
            bend: deg(fore.angleTo(upper)),
          };
        }),
      );
    }
    view.dispose();
    const furthest = (b: number, of: (v: Vector3) => number) =>
      Math.max(...pictures.map((p) => of(p[b]!)));
    return { pictures, furthest, arms };
  }

  it('staggered, its head and chest snap back, both arms fly up and it steps', async () => {
    const light = await struck(false);
    const heavy = await struck(true);
    const back = (v: Vector3) => v.z;
    expect(heavy.furthest(0, back), 'head back (m)').toBeGreaterThan(0.33);
    expect(heavy.furthest(0, back)).toBeGreaterThan(light.furthest(0, back) * 1.3);
    expect(heavy.furthest(1, back)).toBeGreaterThan(light.furthest(1, back) * 1.3);
    // A snap: most of it is there within four pictures.
    expect(heavy.pictures[3]![0]!.z).toBeGreaterThan(heavy.furthest(0, back) * 0.8);
    for (const hand of [2, 3]) {
      expect(
        heavy.furthest(hand, (v) => v.y),
        `${BONES[hand]} up (m)`,
      ).toBeGreaterThan(0.25);
      expect(
        light.furthest(hand, (v) => v.y),
        `${BONES[hand]}, light (m)`,
      ).toBeLessThan(heavy.furthest(hand, (v) => v.y) * 0.75);
    }
    const steps = Math.max(heavy.furthest(4, back), heavy.furthest(5, back));
    expect(steps, 'a full step (m)').toBeGreaterThan(0.35);
  });

  it('never with both arms level and straight, like a body nobody has posed', async () => {
    const { arms } = await struck(true);
    for (const [i, both] of arms.entries())
      expect(
        both.every((a) => a.upper < 30 && a.fore < 30 && a.bend < 25),
        `picture ${i}: ${JSON.stringify(both)}`,
      ).toBe(false);
    // At the height of it both elbows are bent.
    for (const a of arms[4]!) expect(a.bend, 'elbow (°)').toBeGreaterThan(30);
  });

  it('and nothing of it leaps, nor stays', async () => {
    const { pictures } = await struck(true);
    let last = BONES.map(() => new Vector3());
    for (const [i, p] of pictures.entries()) {
      for (const [b, now] of p.entries())
        expect(now.distanceTo(last[b]!), `${BONES[b]}, picture ${i} (m)`).toBeLessThan(0.32);
      last = p;
    }
    for (const hand of [2, 3]) expect(last[hand]!.length(), BONES[hand]).toBeLessThan(0.25);
  });
});
