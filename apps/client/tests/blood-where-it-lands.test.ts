import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CombatPresenter } from '../src/combat-fx/combat-presenter';
import { fightStage } from './fixtures/fight-stage';
import { fromSkin } from './fixtures/skin-depth';

/*
 * A fist that stops in the air draws no blood (#310): in the picture a hit shows in, the knuckles are
 * at the skin, whoever comes, reels or stands beside them. An uppercut drew blood a hand's length off.
 */
const FPS = 30;
/** From the wrist to the knuckles (m). */
const KNUCKLES = 0.09;
/** The knuckles are no further from the skin (m); on it, their middle is some 4 cm off. */
const AT_IT = 0.16;
const CHAINS = [0.4, 0.72, 1.05, 2.1, 2.45, 2.8];

describe.each([
  ['one Hollowed', 'enemy.hollowed', [{ ahead: 1.6, right: 0 }]],
  [
    'two Hollowed',
    'enemy.hollowed',
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
  ],
  [
    'two Rattlers',
    'enemy.rattler',
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
  ],
] as const)('fists at %s', (_, foe, foes) => {
  it.each([0, 0.1, 0.15, 0.3])(
    'begun %f s later: the fist is where the blood is',
    async (later) => {
      const stage = await fightStage({
        foe,
        foes: [...foes],
        fps: FPS,
        weapon: null,
        assist: true,
      });
      // What a hit shows, it shows from there: in the picture the weapon arrives in, not the sim's word.
      const presenter = stage.presenter as unknown as {
        damaged(e: Parameters<CombatPresenter['handle']>[0][number]): void;
      };
      const shows = presenter.damaged.bind(presenter);
      const fist = new Vector3();
      const way = new Vector3();
      let blows = 0;
      let f = -FPS;
      presenter.damaged = (e) => {
        if (e.type === 'ENTITY_DAMAGED' && e.sourceId === stage.me) {
          blows++;
          const me = stage.seen().find((s) => s.id === stage.me)!.view;
          const them = stage.seen().find((s) => s.id === e.entityId)!.view;
          const hand = me.root.getObjectByName('HandR')!;
          hand.updateWorldMatrix(true, false);
          way.set(0, 1, 0).transformDirection(hand.matrixWorld);
          hand.getWorldPosition(fist).addScaledVector(way, KNUCKLES);
          expect
            .soft(fromSkin(fist, them.character!.body), `picture ${f}: from the skin (m)`)
            .toBeLessThan(AT_IT);
        }
        shows(e);
      };
      for (; f < 4 * FPS; f++) {
        // (The first press brings them.)
        stage.input.touchAction('jump', f < 2 - FPS);
        const t = f / FPS - later;
        stage.input.touchAction(
          'attackLight',
          CHAINS.some((at) => t >= at && t < at + 0.07),
        );
        stage.step();
      }
      stage.dispose();
      expect(blows).toBeGreaterThan(2);
    },
  );
});
