import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * An arm on its way back from a blow keeps clear of the one it struck (#372). In a reviewed film it
 * came back at full length over the player's pack, and read as another blow that did nothing.
 */
const FPS = 30;
/** Once the hand is this far from the line from hips to head (m), it has let go of them... */
const OFF = 0.6;
/** ...and comes no nearer than this again (0.16 before): the width of a chest, and a hand's. */
const CLEAR = 0.35;
/** The blow has landed by this phase of the swing. */
const LANDED = 1.15;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('the arm of one who struck (#372)', () => {
  it('comes home without passing over the player', async () => {
    const stage = await fightStage({
      foe: 'enemy.hollowed',
      foes: [
        { ahead: 1.5, right: 0 },
        { ahead: -1.4, right: 0.4 },
        { ahead: 0.4, right: -1.6 },
      ],
      fps: FPS,
    });
    const [palm, hips, head, on] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    const back = new Map<number, { off: boolean; near: number }>();
    const nearest: number[] = [];
    for (let f = -FPS; f < 7 * FPS; f++) {
      if (f === -FPS) stage.input.touchAction('jump', true);
      if (f === 2 - FPS) stage.input.touchAction('jump', false);
      stage.step();
      const seen = stage.seen();
      const me = seen.find((s) => s.id === stage.me)!;
      if (f < 0 || me.action === 'DEFEATED') continue;
      me.view.character!.hipsAt(hips);
      me.view.character!.headAt(head);
      for (const { id, kind, view } of seen) {
        if (kind !== 'ENEMY') continue;
        const { swing, root } = view.character!;
        if (!swing || swing.phase < LANDED) {
          const over = back.get(id);
          if (over?.off) nearest.push(over.near);
          back.delete(id);
          continue;
        }
        const way = back.get(id) ?? { off: false, near: Infinity };
        back.set(id, way);
        palm.setFromMatrixPosition(
          (root.getObjectByName('Middle2R') ?? root.getObjectByName('HandR'))!.matrixWorld,
        );
        const up = on.subVectors(head, hips).dot(palm.clone().sub(hips)) / on.lengthSq();
        const d = palm.distanceTo(on.multiplyScalar(Math.min(1, Math.max(0, up))).add(hips));
        if (d > OFF) way.off = true;
        if (way.off) way.near = Math.min(way.near, d);
      }
    }
    stage.dispose();
    expect(nearest.length).toBeGreaterThan(5);
    expect(Math.min(...nearest), nearest.map((d) => d.toFixed(2)).join(' ')).toBeGreaterThan(CLEAR);
  });
});
