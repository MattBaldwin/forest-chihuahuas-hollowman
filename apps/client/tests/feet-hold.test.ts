/**
 * The player's feet, as they are drawn (#440). Seen in film: struck out of a blow of his own, the foot he
 * stood on hopped and turned in one picture; and it came in over the ground by 20 cm in another, as the
 * next blow began. The first was an older hit, whose step had waited behind his blow and then put the
 * feet where they had been at that time. The second was a leg next to flat and three centimetres short.
 */
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
/** No foot goes further than this in one of these pictures, whatever it is about to do (m). */
const HOLDS = 0.1;
/** ... nor one on the ground, as the next blow begins: its ankle is no higher than this (m). */
const BEGINS = 0.08;
const STANDS = 0.035;
/** ... nor is the one behind dragged further than this as a fist lands. */
const COMES_ALONG = 0.18;

const FIGHTS: readonly (readonly [
  string,
  string | null,
  readonly { ahead: number; right: number }[],
  readonly number[],
])[] = [
  [
    's1',
    'item.stick',
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    [
      0.44, 0.84, 1.16, 1.56, 1.96, 2.28, 3.58, 3.98, 4.38, 4.78, 5.18, 5.58, 5.98, 7.28, 8.58,
      8.98,
    ],
  ],
  [
    's3',
    'item.stick',
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    [0.58, 0.98, 1.98, 2.38, 3.18, 3.98, 4.98, 5.38, 6.18, 6.98, 7.38, 7.78, 8.18, 8.58, 8.9],
  ],
  [
    's5',
    'item.stick',
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    [0.38, 1.18, 1.58, 2.88, 4.18, 4.98, 5.38, 5.78, 6.18, 6.98, 8.28],
  ],
  [
    's6',
    'item.stick',
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    [
      0.43, 1.43, 1.83, 2.23, 2.55, 2.87, 4.17, 4.57, 4.97, 5.97, 6.97, 7.37, 7.69, 8.09, 8.49,
      8.89,
    ],
  ],
  [
    's8',
    'item.stick',
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    [0.64, 1.64, 2.94, 3.26, 3.66, 4.66, 5.06, 5.86, 6.26, 6.66, 7.06, 7.86, 8.86],
  ],
  [
    's9',
    'item.stick',
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    [
      0.43, 0.75, 1.15, 1.47, 2.27, 2.67, 3.07, 3.47, 3.87, 4.87, 5.19, 5.99, 6.39, 7.19, 7.59,
      7.91, 8.23, 8.55, 8.87,
    ],
  ],
  [
    'b6',
    null,
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    [0.54, 1.54, 2.34, 3.34, 4.14, 4.46, 4.78, 5.1, 6.4, 7.4, 7.72, 8.52],
  ],
  [
    'b8',
    null,
    [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ],
    [0.46, 1.26, 2.06, 2.38, 2.7, 3.02, 4.02, 4.42, 5.42, 6.22, 7.02, 8.32],
  ],
];

describe('the feet of one who fights', () => {
  beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

  let struck = 0;
  let begun = 0;
  it.each(FIGHTS)('stay where they stand: %s', async (_, weapon, foes, taps) => {
    const stage = await fightStage({
      fps: FPS,
      foe: 'enemy.hollowed',
      foes: [...foes],
      weapon,
      assist: true,
    });
    const presses = taps.map((t) => Math.round(t * FPS));
    const was = [new Vector3(), new Vector3()];
    let before: { phase: number; motion: string } | null = null;
    let action = 'NONE';
    while (stage.t < 9) {
      const f = Math.round(stage.t * FPS);
      if (presses.includes(f)) stage.input.touchAction('attackLight', true);
      if (presses.includes(f - 2)) stage.input.touchAction('attackLight', false);
      stage.step();
      const me = stage.seen().find((s) => s.id === stage.me)!;
      const swing = me.view.character!.swing;
      const now = swing ? { phase: swing.phase, motion: swing.motion } : null;
      me.view.root.updateWorldMatrix(true, true);
      const moved = ['FootL', 'FootR'].map((n, i) => {
        const at = me.view.root.getObjectByName(n)!.getWorldPosition(new Vector3());
        const by = Math.hypot(at.x - was[i]!.x, at.z - was[i]!.z);
        // (Its ankle is this low over the sole.)
        const stands = Math.max(at.y, was[i]!.y) - me.view.root.position.y < STANDS;
        was[i]!.copy(at);
        return { by, stands };
      });
      const most = Math.max(...moved.map((m) => m.by));
      const slid = Math.max(...moved.map((m) => (m.stands ? m.by : 0)));
      const cutOff = before !== null && action !== 'STAGGER' && me.action === 'STAGGER';
      const next = before !== null && now !== null && before.phase >= 1 && now.phase < 1;
      const lands =
        weapon === null && before !== null && before.phase < 1 && (now?.phase ?? 0) >= 1;
      if (cutOff) struck++;
      if (next) begun++;
      if (cutOff) expect.soft(most, `struck out of ${before!.motion}, ${f}`).toBeLessThan(HOLDS);
      // (With bare fists a step is this low over the ground itself.)
      if (next && weapon) expect.soft(slid, `${now!.motion} begins, ${f}`).toBeLessThan(BEGINS);
      if (lands) expect.soft(most, `${now!.motion} lands, ${f}`).toBeLessThan(COMES_ALONG);
      before = now;
      action = me.action;
    }
    stage.dispose();
  });

  it('(and it was asked often enough)', () => {
    expect(struck).toBeGreaterThan(3);
    expect(begun).toBeGreaterThan(8);
  });
});
