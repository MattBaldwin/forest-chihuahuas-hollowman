import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { stickToBones } from '../src/characters/stick-reach';
import { fightStage } from './fixtures/fight-stage';
import { atPause } from './fixtures/paced';

/*
 * A blow cut short (#310). The player's forehand landed on two Hollowed in the tick a third's heavy
 * blow staggered them: the drawn stick stayed on the first, and the hit on the second waited for a
 * stick that never came round. It was shown five pictures later, as the next swing began, with its
 * flash a metre from the stick. Those the stick will not get to now are shown at once, on the skin
 * facing the player, and without the flash, which belongs where a weapon is.
 */
const FPS = 30;
/** A flash is on the stick: this near the bones of whom it hit (m). */
const ON_STICK = 0.35;

interface Hit {
  readonly on: number;
  readonly told: number;
  shown: number | null;
  flashed: boolean;
  stick: number;
}

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a blow cut short by a stagger', () => {
  it('those it hit beyond the stick are shown as it is cut short, never with a flash off the stick', async () => {
    const stage = await fightStage({
      foe: 'enemy.hollowed',
      foes: [
        { ahead: 2.4, right: 0 },
        { ahead: 2.6, right: 1.8 },
        { ahead: 2.6, right: -1.8 },
      ],
      fps: FPS,
      simContent: atPause(900),
    });
    const presenter = stage.presenter as unknown as {
      damaged(e: object): void;
      flashAt(at: Vector3, ...rest: unknown[]): void;
    };
    let f = -FPS;
    const hits = new Map<object, Hit>();
    /** When the player was staggered, by the authority's word. */
    const staggered: number[] = [];
    stage.session.onEvents((events) => {
      for (const e of events) {
        if (e.type === 'ENTITY_DAMAGED' && e.sourceId === stage.me && e.amount > 0)
          hits.set(e, { on: e.entityId, told: f, shown: null, flashed: false, stick: Infinity });
        if (e.type === 'ENTITY_STAGGERED' && e.entityId === stage.me) staggered.push(f);
      }
    });
    const { damaged, flashAt } = presenter;
    let showing: Hit | undefined;
    presenter.damaged = (e) => {
      showing = hits.get(e);
      if (showing) showing.shown = f;
      damaged.call(presenter, e);
      showing = undefined;
    };
    presenter.flashAt = (at, ...rest) => {
      flashAt.call(presenter, at, ...rest);
      if (showing) showing.flashed = true;
    };
    const taps = [1.02, 1.36, 1.76, 2.22, 3.62, 3.92, 4.22, 4.56];
    const [a, b, on, body] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
    for (; f < 5 * FPS; f++) {
      const press = (action: 'jump' | 'attackLight' | 'dodge', times: readonly number[]) => {
        if (times.some((t) => Math.round(t * FPS) === f)) stage.input.touchAction(action, true);
        if (times.some((t) => Math.round(t * FPS) === f - 2))
          stage.input.touchAction(action, false);
      };
      press('jump', [-1]);
      press('attackLight', taps);
      press('dodge', [2.8]);
      stage.step();
      const seen = stage.seen();
      const mine = seen.find((s) => s.id === stage.me)!.view.character!;
      mine.weaponAt(0, a);
      mine.weaponAt(1, b);
      for (const hit of hits.values()) {
        if (hit.shown !== f) continue;
        const them = seen.find((s) => (s.id as number) === hit.on)!.view.character!;
        hit.stick = stickToBones(them.trunk!, a, b, on, body);
      }
    }
    stage.dispose();

    // The fight has such a blow: one the player lands as they are staggered, on someone the stick is not on.
    const cut = [...hits.values()].filter((h) =>
      staggered.some((s) => s >= h.told && h.shown !== null && s <= h.shown),
    );
    expect(cut.length, 'blows cut short by a stagger').toBeGreaterThan(0);
    for (const h of cut) {
      const what = `told at ${h.told}, on ${h.on}`;
      const by = staggered.find((s) => s >= h.told)!;
      // Shown no later than the picture after the stagger is told of.
      expect(h.shown! - by, `${what}: pictures after the stagger`).toBeLessThanOrEqual(1);
      if (h.flashed)
        expect(h.stick, `${what}: flashed this far off the stick`).toBeLessThan(ON_STICK);
    }
    expect(
      cut.some((h) => !h.flashed),
      'one the stick never got to is shown without a flash',
    ).toBe(true);
  });
});
