import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;

/**
 * A chain of punches whose hits the authority tells of `late` pictures later: when it told, and
 * when each was shown.
 */
async function chain(late: number, ahead: number) {
  const stage = await fightStage({ foes: [{ ahead, right: 0 }], fps: FPS, weapon: null });
  const presenter = stage.presenter as unknown as {
    handle(e: readonly SimEvent[]): void;
    damaged(e: SimEvent): void;
  };
  const { handle, damaged } = presenter;
  const post: { at: number; events: readonly SimEvent[] }[] = [];
  const told: number[] = [];
  const shown: number[] = [];
  let picture = 0;
  presenter.handle = (events) => void post.push({ at: picture + late, events });
  presenter.damaged = (e) => {
    shown.push(picture);
    damaged.call(presenter, e);
  };
  const taps = [0.3, 0.62, 0.95].map((t) => Math.round(t * FPS));
  for (let f = -FPS; f < 2.5 * FPS; f++) {
    picture = f;
    while (post[0] && post[0].at <= f) {
      const { events } = post.shift()!;
      for (const e of events) if (e.type === 'ENTITY_DAMAGED') told.push(f);
      handle.call(presenter, events);
    }
    stage.input.touchAction('jump', f < 2 - FPS);
    stage.input.touchAction(
      'attackLight',
      taps.some((t) => f >= t && f < t + 2),
    );
    stage.step();
  }
  stage.dispose();
  return { told, shown };
}

describe('the word of a hit comes late', () => {
  it.each([
    [3, 1.6],
    [5, 1.6],
    [5, 2],
    [6, 2],
    [3, 1.2],
    [5, 1.2],
    [5, 1.3],
    [6, 1.3],
  ])('%i pictures, at %s m: it is not kept for the next blow', async (late, ahead) => {
    const { told, shown } = await chain(late, ahead);
    expect(told.length).toBe(3);
    expect(shown.length).toBe(3);
    // The fist is there by then.
    for (const [i, at] of shown.entries()) expect(at - told[i]!).toBeLessThanOrEqual(1);
  });
});
