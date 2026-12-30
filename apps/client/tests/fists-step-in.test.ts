import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * Bare hands at somebody just out of reach (#310). He was turned to them at every tap, stood there,
 * and struck the air: a fist reaches 1.4 m, and the thumb's help turned him to anybody within 3.
 */
const FPS = 30;
const TAPS = [6, 18, 30];

/**
 * Three taps at one who stands `away` from the player (m), who looks `aside` of them (rad).
 * `faces`: where the first blow goes (0: to them).
 */
async function taps(away: number, aside = 0) {
  const stage = await fightStage({
    foes: [{ ahead: away, right: 0 }],
    fps: FPS,
    weapon: null,
    assist: true,
    light: false,
  });
  const presenter = stage.presenter as unknown as { damaged(e: { sourceId: unknown }): void };
  const { damaged } = presenter;
  let hits = 0;
  presenter.damaged = (e) => {
    if (e.sourceId === stage.me) hits++;
    damaged.call(presenter, e);
  };
  const at = () => stage.seen().find((s) => s.id === stage.me)!.view.root;
  let from = at().position.clone();
  let faces = 0;
  for (let f = -FPS; f < 2 * FPS; f++) {
    stage.input.state.look.yaw = aside;
    if (f === 0) from = at().position.clone();
    stage.input.touchAction(
      'attackLight',
      TAPS.some((t) => f >= t && f < t + 2),
    );
    stage.step();
    if (f === TAPS[0]! + 6) faces = at().rotation.y;
  }
  const moved = at().position.distanceTo(from);
  stage.dispose();
  return { hits, moved, faces };
}

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('a punch at somebody just out of reach', () => {
  it.each([1.6, 1.8, 2])('steps in to them, and lands (%s m)', async (away) => {
    const { hits, moved } = await taps(away);
    expect(hits).toBe(3);
    // About a metre off, where a fist is at home: never on top of them.
    expect(away - moved).toBeGreaterThan(0.95);
  });

  it('stands where it is for somebody already near', async () => {
    const { hits, moved } = await taps(1);
    expect(hits).toBe(3);
    expect(moved).toBeLessThan(0.05);
  });

  it('turns to one at the side it can step to, and to nobody it cannot', async () => {
    const near = await taps(1.8, 1.5);
    expect(Math.abs(near.faces)).toBeLessThan(0.05);
    expect(near.hits).toBe(3);
    const far = await taps(2.6, 1.5);
    // It goes where he looks.
    expect(far.faces).toBeCloseTo(1.5, 1);
    expect(far.hits).toBe(0);
    // A missed tap is a blow all the same, and carries nobody off.
    expect(far.moved).toBeLessThan(0.35);
  });
});
