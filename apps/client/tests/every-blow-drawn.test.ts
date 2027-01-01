/**
 * Every blow a player can strike is the whole body's (#310): with each thing they can get that goes
 * in the hand that strikes, and with nothing in it. Anything else falls back to a stock clip that has
 * neither a wind-up nor a hit. (The fists did, and no film showed it: they all had the stick. Nor is
 * it enough that content names a motion: the heavy blows had one, and were drawn by the stock clip.)
 */
import { type ContentRegistry, ItemType, movesetMove, MovesetType } from '@fch/content';
import { DEFAULT_COMBAT } from '@fch/sim';
import { describe, expect, it } from 'vitest';
import { BlowBody } from '../src/characters/blow-body';
import { gameContent } from '../src/content';
import { ITEM_HOLDS } from '../src/items/hold';
import { ITEM_MODELS } from '../src/items/registry';
import { fightStage } from './fixtures/fight-stage';

const content = gameContent();
/** Found, made, dropped or started with: whatever in content names an item. */
const obtainable = (from: ContentRegistry): Set<string> => {
  const items = new Set<string>(from.all(ItemType).map((i) => i.id));
  const found = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (items.has(v)) found.add(v);
    } else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  };
  for (const type of from.typeNames()) if (type !== 'item') from.all(type).forEach(walk);
  return found;
};
const weapons = content
  .all(ItemType)
  .filter((i) => i.equipSlot === 'MAIN_HAND')
  .map((i) => ({ id: i.id, moveset: i.moveset ?? DEFAULT_COMBAT.unarmedMoveset }));
const got = weapons.filter((w) => obtainable(content).has(w.id));

const movesOf = (id: string) => {
  const def = content.require(MovesetType, id);
  return [
    ...[def.light, ...def.chain].map((_, i) => ['LIGHT', i] as const),
    ['HEAVY', 0] as const,
  ].map(([kind, i]) => ({ kind, i, motion: movesetMove(def, kind, i).motion }));
};
const old = (moveset: string) =>
  movesOf(moveset).filter((m) => m.motion === undefined || !BlowBody.knows(m.motion));

describe('every blow a player can strike', () => {
  it('knows what a player can get', () => {
    expect(got.map((w) => w.id)).toEqual(expect.arrayContaining(['item.stick', 'item.rock']));
  });

  // The rock had none: its blow was played with a hand that looked empty.
  it.each(got)('shows $id in the hand', ({ id }) => {
    const { asset } = content.require(ItemType, id);
    expect(ITEM_MODELS.has(asset), 'has a model').toBe(true);
    expect(ITEM_HOLDS.has(asset), 'has a hold (`items/holds`)').toBe(true);
  });

  it.each([{ id: null, moveset: DEFAULT_COMBAT.bareHandsMoveset }, ...got])(
    'has a plan with $id',
    ({ moveset }) => expect(old(moveset)).toEqual([]),
  );

  it.each([{ id: null, moveset: DEFAULT_COMBAT.bareHandsMoveset }, ...got])(
    'is played as one, light and heavy, with $id',
    async ({ id, moveset }) => {
      for (const kind of ['LIGHT', 'HEAVY'] as const) {
        const stage = await fightStage({ weapon: id, foes: [{ ahead: 1.3, right: 0 }] });
        const button = kind === 'LIGHT' ? 'attackLight' : 'attackHeavy';
        const played = new Set<string>();
        let stock = 0;
        for (let f = 0; f < 70; f++) {
          if (f % 6 === 0 && (kind === 'LIGHT' || f === 6)) stage.input.touchAction(button, true);
          if (f % 6 === 2) stage.input.touchAction(button, false);
          stage.step();
          const me = stage.seen().find((s) => s.id === stage.me)!;
          if (me.action !== `${kind}_ATTACK`) continue;
          const view = me.view.character!;
          const { motion } = view.swing ?? {};
          if (view.fromItsFeet && motion !== undefined) played.add(motion);
          else stock++;
        }
        stage.dispose();
        expect(stock, `${kind}: pictures of a stock clip`).toBe(0);
        const wants = movesOf(moveset).filter((m) => m.kind === kind);
        expect([...played].sort()).toEqual(wants.map((m) => m.motion).sort());
      }
    },
  );

  // The maul needs both hands first: once it can be had again, the tests above ask for its blows.
  it('leaves none but what no player can get', () => {
    expect(weapons.filter((w) => old(w.moveset).length > 0).map((w) => w.id)).toEqual([
      'item.splitting-maul',
    ]);
    expect(got.map((w) => w.id)).not.toContain('item.splitting-maul');
  });
});
