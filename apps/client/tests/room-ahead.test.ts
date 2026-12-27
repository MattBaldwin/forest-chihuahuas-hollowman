import { Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import type { Trunk } from '../src/characters/arm-stop';
import { roomAhead } from '../src/characters/room-ahead';

/** Somebody `ahead` of the origin and `aside` of it, their neck leaning `lean` towards it (m). */
function body(ahead: number, aside = 0, lean = 0, low = 0.8): Trunk {
  const [hips, head] = [new Object3D(), new Object3D()];
  hips.position.set(aside, low, -ahead);
  head.position.set(aside, low + 0.6, -ahead + lean);
  return { hips, head };
}

/** How far a body that lunges can go before its chest is in another's (#310). */
describe('roomAhead', () => {
  const root = new Object3D();
  const me = body(0);
  const room = (...others: Trunk[]) =>
    roomAhead(
      root,
      me,
      others.map((trunk) => ({ trunk })),
    );

  it('is what is left between the two chests', () => {
    expect(room(body(1))).toBeCloseTo(0.67, 1);
    // One who strikes back leans towards the blow.
    expect(room(body(1)) - room(body(1, 0, 0.3))).toBeCloseTo(0.3, 5);
    expect(room(body(2), body(1))).toBe(room(body(1)));
  });

  it('is not limited by who stands beside, behind, or far above', () => {
    expect(room()).toBe(Infinity);
    expect(room(me)).toBe(Infinity);
    expect(room(body(-1))).toBe(Infinity);
    expect(room(body(1, 0.5))).toBe(Infinity);
    expect(room(body(1, 0, 0, 1.5))).toBe(Infinity);
  });
});
