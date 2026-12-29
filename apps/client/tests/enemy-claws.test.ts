import type { EntityId, SimEvent } from '@fch/protocol';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * A creature's blow is seen where and when it hurts (#310): as the damage shows, the claws are at
 * the body they hit, and so is the flash. In reviewed films the flash came with the arm still by the
 * creature's side, and hung in the air between the two.
 */

const FPS = 30;

interface Touch {
  who: EntityId;
  /** Nearest the claws come to the middle of the body, level (m), on the frame of the damage. */
  claws: number;
  /** The same for the flash (a leg may be a stride from there). */
  flash: number;
  /** From the palm of the hand that strikes to the flash (m). */
  apart: number;
  /** How long the arm had been seen to move (s). */
  warned: number;
}

async function touches(foe: string, foes: { ahead: number; right: number }[]): Promise<Touch[]> {
  const stage = await fightStage({ foe, foes, fps: FPS });
  const hits: (SimEvent & { type: 'ENTITY_DAMAGED' })[] = [];
  const began = new Map<EntityId, number>();
  let frame = 0;
  stage.session.onEvents((events) => {
    for (const e of events as readonly SimEvent[]) {
      if (e.type === 'ENTITY_DAMAGED' && e.entityId === stage.me) hits.push(e);
      if (e.type === 'ATTACK_STARTED') began.set(e.entityId, frame);
    }
  });
  const flashes = vi.spyOn(
    stage.presenter as unknown as { flashAt: (at: Vector3) => void },
    'flashAt',
  );
  const at: Vector3[] = [];
  flashes.mockImplementation((p: Vector3) => void at.push(p.clone()));
  const out: Touch[] = [];
  const hand = new Vector3();
  for (; frame < 8 * FPS; frame++) {
    if (frame === 0) stage.input.touchAction('jump', true);
    if (frame === 2) stage.input.touchAction('jump', false);
    hits.length = at.length = 0;
    stage.step();
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)!.view.root.position;
    hits.forEach((e, i) => {
      const from = seen.find((s) => s.id === e.sourceId)!.view.character!;
      const claws = ['HandR', 'HandL'].map((h) => {
        from.body.getObjectByName(h)!.getWorldPosition(hand);
        return Math.hypot(hand.x - me.x, hand.z - me.z);
      });
      out.push({
        who: e.sourceId!,
        claws: Math.min(...claws),
        flash: Math.hypot(at[i]!.x - me.x, at[i]!.z - me.z),
        apart: from.palmAt(hand).distanceTo(at[i]!),
        warned: (frame - began.get(e.sourceId!)!) / FPS,
      });
    });
  }
  stage.dispose();
  return out;
}

// The bodies and the content are read once, before the clock of the first test starts.
beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('claws', () => {
  it.each([
    ['enemy.hollowed', 0.45, 0.4, 0.12],
    // Knee-high, with arms to match: the bodies already touch, and it scratches at the shins.
    // (It does not step in yet, and may fall a hand's breadth short: #369.)
    ['enemy.rattler', 0.3, 0.8, 0.3],
  ] as const)(
    '%s: on the body as the damage shows, after a warning',
    async (foe, warning, near, short) => {
      const all = await touches(foe, [
        { ahead: 2.2, right: 0 },
        { ahead: 2.4, right: 1.6 },
      ]);
      expect(all.length).toBeGreaterThan(3);
      for (const t of all) {
        expect(t.claws, JSON.stringify(t)).toBeLessThan(near);
        expect(t.flash, JSON.stringify(t)).toBeLessThan(0.45);
        expect(t.apart, JSON.stringify(t)).toBeLessThan(short);
        expect(t.warned, JSON.stringify(t)).toBeGreaterThanOrEqual(warning);
      }
    },
  );
});
