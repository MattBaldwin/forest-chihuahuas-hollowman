import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';
import { skinDepth } from './fixtures/skin-depth';

/*
 * Claws stop at the skin they hurt (#378): as posed on the frame of the damage, neither hand nor
 * forearm is in the body, and no gap shows. Against every vertex of both bodies, so only the first
 * blows of a fight are looked at.
 */
const DEEPEST = 0.011;
const WIDEST = 0.02;
const FROM_AFAR = [
  { ahead: 2.4, right: 0 },
  { ahead: 2.6, right: 1.6 },
  { ahead: 2.6, right: -1.6 },
];
const KINDS = [
  { foe: 'enemy.hollowed', foes: FROM_AFAR },
  // As the game draws them both: its claws are part of the hand there, and it has a shirt and a pack (#440).
  { foe: 'enemy.hollowed', foes: FROM_AFAR, trial: true },
  { foe: 'enemy.rattler', foes: FROM_AFAR },
  {
    foe: 'enemy.bark-skin',
    foes: [
      { ahead: 1.35, right: 0 },
      { ahead: 0.4, right: 1.6 },
      { ahead: 0.4, right: -1.6 },
    ],
  },
];
const BLOWS = 2;
const LONGEST = 90;

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe.each(KINDS)('$foe strikes, its own sculpt: $trial', ({ foe, foes, trial = false }) => {
  it.each(BODY_FRAMES)('its hand comes to rest on the skin, %s body', async (bodyFrame) => {
    const stage = await fightStage({
      foe,
      foes,
      trial,
      appearance: { ...DEFAULT_APPEARANCE, bodyFrame },
    });
    const by: number[] = [];
    stage.session.onEvents((events) => {
      for (const e of events)
        if (e.type === 'ENTITY_DAMAGED' && e.entityId === stage.me && e.sourceId !== undefined)
          by.push(e.sourceId as number);
    });
    let blows = 0;
    for (let f = -30; f < LONGEST && blows < BLOWS; f++) {
      if (f === -30) stage.input.touchAction('jump', true);
      if (f === -28) stage.input.touchAction('jump', false);
      by.length = 0;
      stage.step();
      if (by.length === 0) continue;
      const seen = stage.seen();
      const me = seen.find((s) => s.id === stage.me)!;
      for (const s of seen.filter((x) => by.includes(x.id as number))) {
        blows++;
        const deep = skinDepth(s.view.character!.body, me.view.character!.body, [
          'hand',
          'forearm',
        ]);
        const at = `blow ${blows}, frame ${f}`;
        expect.soft(deep.hand, `${at}: hand in ${deep.met.hand} (m)`).toBeLessThan(DEEPEST);
        expect.soft(deep.forearm, `${at}: forearm (m)`).toBeLessThan(DEEPEST);
        if (deep.hand === 0) expect.soft(deep.gap, `${at}: gap (m)`).toBeLessThan(WIDEST);
      }
    }
    stage.dispose();
    expect(blows).toBeGreaterThanOrEqual(BLOWS);
  });
});
