import { Vector3 } from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { stickToBones } from '../src/characters/stick-reach';
import { fightStage } from './fixtures/fight-stage';

/*
 * A stick on its way to one enemy goes by through another (#310): the sim hits only the first, and the
 * second stood there as if it were air. Whoever a weapon goes through gives a little, and takes no harm.
 */
const FPS = 30;
const TAPS = [0.4, 0.8, 1.2, 2.2, 2.6, 3, 4, 4.4, 4.8, 5.6, 6];
/** Nearer to the bones of a trunk than this (m) a stick is well inside. */
const INSIDE = 0.12;
/** So many pictures on, the head is so far from where it was without it (m): seen, and no blow. */
const SOON = 4;
const GIVES = [0.06, 0.25] as const;

afterEach(() => vi.restoreAllMocks());

/** The heads of whoever a stick goes through, over the next pictures; and every harm done. */
async function fight(): Promise<{ heads: Vector3[]; harm: string[] }> {
  const stage = await fightStage({
    fps: FPS,
    foes: [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    foe: 'enemy.hollowed',
    weapon: 'item.stick',
    assist: true,
  });
  const harm: string[] = [];
  stage.session.onEvents((events) => {
    for (const e of events)
      if (e.type === 'ENTITY_DAMAGED') harm.push(`${e.entityId} by ${e.sourceId}: ${e.health}`);
  });
  const [grip, tip, on, body] = Array.from({ length: 4 }, () => new Vector3());
  const taps = TAPS.map((t) => Math.round(t * FPS));
  const heads: Vector3[] = [];
  let through = -1;
  while (stage.t < 7) {
    const picture = Math.round(stage.t * FPS);
    if (taps.includes(picture)) stage.input.touchAction('attackLight', true);
    if (taps.includes(picture - 2)) stage.input.touchAction('attackLight', false);
    stage.step();
    const seen = stage.seen();
    const head = new Vector3();
    if (heads.length < SOON && seen.find((s) => s.id === through)?.view.character?.headAt(head))
      heads.push(head);
    const me = seen.find((s) => s.id === stage.me)?.view.character;
    const aim = me?.strikesAt;
    if (through >= 0 || aim === undefined) continue;
    if (!me!.weaponAt(0, grip!) || !me!.weaponAt(1, tip!)) continue;
    for (const s of seen) {
      const trunk = s.view.character?.trunk;
      if (s.id === stage.me || s.id === aim || s.action === 'DEFEATED' || !trunk) continue;
      if (stickToBones(trunk, grip!, tip!, on!, body!) < INSIDE) through = s.id;
    }
  }
  stage.dispose();
  return { heads, harm };
}

it('whoever a stick goes through on its way to another gives', async () => {
  const shown = await fight();
  vi.spyOn(CharacterView.prototype, 'brushed').mockImplementation(() => undefined);
  const without = await fight();
  expect(without.heads).toHaveLength(SOON);
  const moved = Math.max(...without.heads.map((v, i) => v.distanceTo(shown.heads[i]!)));
  expect(moved, 'metres').toBeGreaterThan(GIVES[0]);
  expect(moved, 'metres').toBeLessThan(GIVES[1]);
  expect(shown.harm).toEqual(without.harm);
});
