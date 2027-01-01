import type { EntityId } from '@fch/protocol';
import { Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import type { LocomotionInput } from '../src/characters/locomotion';
import { CoveredGround } from '../src/scenes/covered-ground';
import { type DrawSource, EntityDrawer } from '../src/scenes/entity-drawer';

/** The speeds the legs get from someone who wants `wanted` and covers `real(t)` metres a second. */
function strides(wanted: number, real: (t: number) => number, fps: number, seconds = 1): number[] {
  const covered = new CoveredGround();
  let x = 0;
  return Array.from({ length: seconds * fps }, (_, i) => {
    x += real(i / fps) / fps;
    return covered.speed(wanted, x, 0, 1 / fps);
  });
}

describe('the ground a figure covers', () => {
  it.each([20, 30, 60, 120])(
    'leaves a free walk and run exactly as they were, at %d fps',
    (fps) => {
      for (const speed of [0, 0.2, 1.6, 3.6, 6])
        expect(new Set(strides(speed, () => speed, fps))).toEqual(new Set([speed]));
      // A frame or two that is short of ground (a correction, a late picture) changes nothing.
      const uneven = strides(3.6, (t) => 3.6 * (Math.round(t * fps) % 2 ? 1.12 : 0.88), fps);
      expect(Math.min(...uneven)).toBe(3.6);
    },
  );

  it.each([20, 30, 60, 120])('lets the legs stop within a quarter of a second at %d fps', (fps) => {
    const held = strides(6, (t) => (t < 0.5 ? 6 : 0.1), fps);
    expect(held[Math.floor(0.5 * fps) - 1]).toBe(6);
    expect(Math.max(...held.slice(Math.ceil(0.75 * fps)))).toBe(0);
    // Free again, they run again as soon.
    const freed = strides(6, (t) => (t < 0.5 ? 0 : 6), fps);
    expect(Math.min(...freed.slice(Math.ceil(0.75 * fps)))).toBe(6);
  });

  it.each([30, 60, 120])('stops the legs at once up against something, at %d fps', (fps) => {
    const held = strides(3.6, (t) => (t < 0.5 ? 3.6 : 0), fps);
    expect(Math.max(...held.slice(Math.ceil(0.59 * fps)))).toBe(0);
  });

  it('gives someone sliding along a wall the steps of the ground they cover', () => {
    const slow = strides(6, () => 3, 60).at(-1)!;
    expect(slow).toBeGreaterThan(2.5);
    expect(slow).toBeLessThan(3.6);
  });

  it('steps along something it is shoved past, at a run too', () => {
    const slow = strides(6.4, () => 0.8, 60).at(-1)!;
    expect(slow).toBeGreaterThan(0.75);
    expect(slow).toBeLessThan(0.9);
  });

  it('holds for everybody drawn: the player and enemies, each for themselves', () => {
    const drawer = new EntityDrawer();
    const [me, free, held] = [1, 2, 3] as unknown as EntityId[];
    const got = new Map<EntityId, number>();
    const x = new Map([
      [me!, 0],
      [free!, 0],
      [held!, 0],
    ]);
    for (const id of [me!, free!, held!])
      drawer.add(id, {
        root: new Object3D(),
        update: (input: LocomotionInput) => void got.set(id, input.speed),
      });
    const at = (id: EntityId) => ({ x: x.get(id)!, y: 0, z: 0, yaw: 0 });
    const source = {
      welcome: { entityId: me! },
      prediction: {
        render: () => ({
          transform: at(me!),
          mode: 'GROUND',
          speed: 6,
          vy: 0,
          heading: 0,
          action: 'NONE',
        }),
      },
      mirror: { get: () => ({ velocity: { x: 3, y: 0, z: 0 } }) },
      transformInto: (id: EntityId) => at(id),
    } as unknown as DrawSource;
    const run = (seconds: number) => {
      for (let i = 0; i < seconds * 60; i++) {
        x.set(free!, x.get(free!)! + 3 / 60);
        drawer.draw(source, 1, 1 / 60);
      }
    };
    run(0.5);
    expect([...got.values()]).toEqual([0, 3, 0]);
    drawer.remove(me!); // the last one takes the gap, with its own history
    got.clear();
    run(1 / 60);
    expect([got.get(free!), got.get(held!)]).toEqual([3, 0]);
  });
});
