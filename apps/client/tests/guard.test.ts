import { DEFAULT_APPEARANCE, type SimEvent } from '@fch/protocol';
import { Vector3 } from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
const DOWN = 10;
const UP = 100;
/** On guard by so long after the press, and relaxed so long after letting go (frames). */
const RAISED = 9;
const LOWERED = 24;
/** No hand or end of the weapon goes further than this from one frame to the next, metres. */
const HAND_STEP = 0.2;
const TIP_STEP = 0.42;

/**
 * Block has a button of its own: while it is held the weapon is held across the body, in front
 * (#310). The arms once hung as before, the club behind the back, and nothing noticed.
 */
describe('holding block', () => {
  // The models load here, not on the first case's time.
  beforeAll(async () =>
    (
      await fightStage({ foe: 'enemy.hollowed', foes: [{ ahead: 2, right: 0 }], fps: 30 })
    ).dispose(),
  );

  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['MASCULINE', true],
    ['MASCULINE', false],
    ['FEMININE', true],
    ['FEMININE', false],
  ] as const)('%s, flashlight on: %s: the weapon is held across the body', async (frame, light) => {
    const stage = await fightStage({
      foe: 'enemy.hollowed',
      foes: [{ ahead: 2, right: 0.2 }],
      fps: FPS,
      appearance: { ...DEFAULT_APPEARANCE, bodyFrame: frame },
    });
    let caught = 0;
    stage.session.onEvents((es) => {
      for (const e of es as readonly SimEvent[])
        if (e.type === 'ENTITY_DAMAGED' && e.entityId === stage.me && e.blocked) caught++;
    });
    const flashes: Vector3[] = [];
    vi.spyOn(
      stage.presenter as unknown as { flashAt: (at: Vector3) => void },
      'flashAt',
    ).mockImplementation((at: Vector3) => void flashes.push(at.clone()));
    const now = [0, 1, 2, 3].map(() => new Vector3());
    const was = now.map((v) => v.clone());
    let lowest = Infinity;
    let highest = -Infinity;
    for (let f = -30; f < UP + LOWERED + 10; f++) {
      if (f === -30) stage.input.touchAction('jump', true);
      if (f === -28) stage.input.touchAction('jump', false);
      if (f === -20 && !light) stage.input.touchAction('flashlight', true);
      if (f === -18 && !light) stage.input.touchAction('flashlight', false);
      if (f === DOWN) stage.input.touchAction('block', true);
      if (f === UP) stage.input.touchAction('block', false);
      flashes.length = 0;
      const before = caught;
      stage.step();
      const me = stage.seen().find((s) => s.id === stage.me)!.view.character!;
      me.root.updateWorldMatrix(true, true);
      me.boneWorldPosition('Hand.R', now[0]!);
      me.boneWorldPosition('Hand.L', now[1]!);
      expect(me.weaponAt(0, now[2]!)).toBe(true);
      me.weaponAt(1, now[3]!);
      // A blow it catches meets the club, not the body behind it.
      if (caught > before)
        for (const at of flashes) {
          const along = now[3]!.clone().sub(now[2]!);
          const t = at.clone().sub(now[2]!).dot(along) / along.lengthSq();
          expect(at.distanceTo(now[2]!.clone().addScaledVector(along, t))).toBeLessThan(0.15);
        }
      const [right, left, fist, tip] = now.map((v) => me.root.worldToLocal(v));
      if (f > DOWN)
        for (const [i, p] of now.entries())
          expect(
            p.distanceTo(was[i]!),
            `frame ${f}, ${['right', 'left', 'fist', 'tip'][i]}`,
          ).toBeLessThan(i === 3 ? TIP_STEP : HAND_STEP);
      now.forEach((v, i) => was[i]!.copy(v));
      if (f >= DOWN + RAISED && f < UP) {
        const at = `frame ${f}`;
        lowest = Math.min(lowest, right!.y);
        highest = Math.max(highest, right!.y);
        // Up in front of the chest, never hanging, never behind it ...
        expect(right!.y, at).toBeGreaterThan(0.95);
        expect(Math.max(fist!.z, tip!.z), at).toBeLessThan(-0.05);
        // ... and across: from its own side to the other, the tip up.
        expect(fist!.x, at).toBeGreaterThan(0.05);
        expect(tip!.x, at).toBeLessThan(-0.05);
        expect(tip!.y, at).toBeGreaterThan(fist!.y);
        if (!light) expect(left!.y, at).toBeGreaterThan(0.95);
      }
      // Down again.
      if (f >= UP + LOWERED) expect(right!.y, `frame ${f}`).toBeLessThan(0.95);
    }
    expect(caught).toBeGreaterThan(0);
    // The blows show in it: it is driven down, and comes back.
    expect(highest - lowest).toBeGreaterThan(0.06);
    stage.dispose();
  });
});
