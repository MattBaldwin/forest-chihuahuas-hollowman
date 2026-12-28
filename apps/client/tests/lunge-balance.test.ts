import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import type { BodySkin } from '../src/characters/body-skin';
import { findSoles } from '../src/characters/ground-contact';
import { fightStage } from './fixtures/fight-stage';
import { loadRealRig } from './fixtures/real-rig';

/*
 * What the review of the pose films found in a three-blow chain (#310, #378): hips far ahead of both
 * feet, a planted foot dragged along, and the stick through the man it struck. Played as the game
 * plays it.
 */
const FPS = 30;
const TAPS = [0.8, 1.2, 1.6, 3, 3.4, 3.8, 5.4, 5.8, 6.2];
const DODGE = 2.4;
/** The hips are no further than this from the middle of the feet as a blow lands (m). It was 0.28. */
const OFF_BALANCE = 0.2;
/** A sole on the ground goes no further than this in a frame of a lunge (m). It was 0.1. */
const SLIDES = 0.05;
const ON_GROUND = 0.015;
/** In a lunge the hips go up or down no faster than this (m in a frame): rising with an overhead. It was 0.13. */
const DIPS = 0.085;

interface Skin {
  legsOnly: boolean;
}

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a chain of three blows', () => {
  it('stands over its feet, keeps them still, and stops the stick at the skin', async () => {
    const rig = await loadRealRig('MASCULINE');
    const soles = findSoles(rig.source, ['FootL', 'FootR'])!;
    const stage = await fightStage({
      foes: [
        { ahead: 2, right: 0 },
        { ahead: 2.4, right: 1.6 },
      ],
      foe: 'enemy.hollowed',
    });
    const hit: number[] = [];
    stage.session.onEvents((events) => {
      for (const e of events)
        if (e.type === 'ENTITY_DAMAGED' && e.sourceId === stage.me) hit.push(e.entityId as number);
    });
    const at = (f: number, t: number) => Math.round(t * FPS) === f;
    let was: Vector3[][] | null = null;
    let hipsWere: number | null = null;
    let landed = 0;
    let inOwnLegs = 0;
    for (let f = -FPS; f < 8 * FPS; f++) {
      for (const [action, times] of [
        ['jump', [-1]],
        ['attackLight', TAPS],
        ['dodge', [DODGE]],
      ] as const) {
        if (times.some((t) => at(f, t))) stage.input.touchAction(action, true);
        if (times.some((t) => at(f - 2, t))) stage.input.touchAction(action, false);
      }
      hit.length = 0;
      stage.step();
      const seen = stage.seen();
      const me = seen.find((s) => s.id === stage.me)!;
      const { body, swing } = me.view.character!;
      body.updateWorldMatrix(true, true);
      const place = (n: string) => body.getObjectByName(n)!.getWorldPosition(new Vector3());
      const frame = `frame ${f}, ${swing?.motion} ${swing?.phase.toFixed(2)}`;

      const now = ['FootL', 'FootR'].map((n, i) =>
        soles.points[i]!.map((p) => body.getObjectByName(n)!.localToWorld(p.clone())),
      );
      const lunges = swing !== null && swing.motion !== 'forehand' && swing.phase < 2.3;
      if (lunges && was)
        now.forEach((ends, i) => {
          // The end of the sole that carries it, on this frame and the last.
          const k = [0, 1].sort(
            (a, b) => Math.max(ends[a]!.y, was![i]![a]!.y) - Math.max(ends[b]!.y, was![i]![b]!.y),
          )[0]!;
          const [p, q] = [ends[k]!, was![i]![k]!];
          const ground = me.view.root.position.y;
          // (Drawing back, it steps.)
          if (swing.phase < 1 || Math.max(p.y, q.y) - ground > ON_GROUND) return;
          const goes = Math.hypot(p.x - q.x, p.z - q.z);
          expect.soft(goes, `${frame}: ${i ? 'right' : 'left'} sole slides`).toBeLessThan(SLIDES);
        });
      was = now;
      const high = place('Hips').y - me.view.root.position.y;
      if (lunges && hipsWere !== null)
        expect.soft(Math.abs(high - hipsWere), `${frame}: hips dip`).toBeLessThan(DIPS);
      hipsWere = high;

      const [a, b, p] = [new Vector3(), new Vector3(), new Vector3()];
      me.view.character!.weaponAt(0, a);
      me.view.character!.weaponAt(1, b);
      const inside = (skin: BodySkin, legs: boolean) => {
        skin.pose();
        (skin as unknown as Skin).legsOnly = legs;
        let n = 0;
        for (let i = 5; i <= 20; i++) if (skin.holds(p.copy(a).lerp(b, i / 20))) n++;
        (skin as unknown as Skin).legsOnly = false;
        return n;
      };
      if (f >= 0 && inside(me.view.character!.trunk!.skin!, true) > 0) inOwnLegs++;
      if (!swing) continue;
      for (const s of seen.filter((x) => hit.includes(x.id as number))) {
        landed++;
        const [hips, l, r] = [place('Hips'), place('FootL'), place('FootR')];
        const off = Math.hypot(hips.x - (l.x + r.x) / 2, hips.z - (l.z + r.z) / 2);
        if (swing.motion === 'backhand')
          expect.soft(off, `${frame}: hips from between the feet`).toBeLessThan(OFF_BALANCE);
        // Twentieths of the stick, of which nearly half were in him.
        const deep = inside(s.view.character!.trunk!.skin!, false);
        expect.soft(deep, `${frame}: stick in the one it hits`).toBeLessThanOrEqual(3);
      }
    }
    stage.dispose();
    expect(landed).toBeGreaterThanOrEqual(4);
    // Coming home after the blow it hung through its own thigh for 12 frames.
    expect(inOwnLegs).toBeLessThanOrEqual(6);
  });
});
