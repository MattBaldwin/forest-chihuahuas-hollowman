import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/**
 * A Hollowed strikes with the same hand from the same place every two seconds, and the player's body
 * gave way in the same pictures each time (#440). Now it does so another way: thrown back, or round.
 */
const TOLD = 3;
/** Hits the ways of giving way are told apart over, and the pictures after each (30 a second). */
const PICTURES = 6;

it('hit from the same side again, the player gives way another way', async () => {
  const stage = await fightStage({
    foe: 'enemy.hollowed',
    foes: [{ ahead: 1.6, right: 0 }],
    fps: 30,
    weapon: null,
  });
  const head = new Vector3();
  const neutral = new Vector3();
  const reels: Vector3[][] = [];
  let watched = false;
  for (let f = -30; f < 400 && (reels.length < TOLD || reels.at(-1)!.length < PICTURES); f++) {
    stage.input.touchAction('jump', f < -28);
    stage.step();
    const { view } = stage.seen().find((s) => s.id === stage.me)!;
    const character = view.character!;
    if (!watched) {
      watched = true;
      const struck = character.struck.bind(character);
      character.struck = (...blow) => {
        reels.push([]);
        neutral.copy(head);
        struck(...blow);
      };
    }
    view.root.worldToLocal(view.root.getObjectByName('Head')!.getWorldPosition(head));
    const last = reels.at(-1);
    if (last && last.length < PICTURES) last.push(head.clone().sub(neutral));
  }
  stage.dispose();
  expect(reels).toHaveLength(TOLD);
  // Never towards whoever struck, and each somewhere else than the others.
  const ends = reels.map((r) => r.at(-1)!);
  for (const end of ends) expect(end.z, 'back (m)').toBeGreaterThan(0.03);
  for (let i = 0; i < TOLD; i++)
    for (let j = 0; j < i; j++)
      expect(ends[i]!.distanceTo(ends[j]!), `heads after hits ${j} and ${i}`).toBeGreaterThan(0.1);
});
