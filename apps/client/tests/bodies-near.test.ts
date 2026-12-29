import type { EntityState } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { BodiesNear } from '../src/net/bodies-near';

const enemy = (x: number, action = 'NONE'): EntityState =>
  ({
    kind: 'ENEMY',
    transform: { x, y: 0, z: 0, yaw: 0 },
    combat: { health: 1, healthMax: 1, action, phase: 'NONE' },
  }) as EntityState;

describe('who the local player can bump into (#331)', () => {
  it('living enemies near by, but none the sim lets players pass through', () => {
    const near = new BodiesNear((id) => id === 3);
    const all: [number, EntityState][] = [
      [2, enemy(1)],
      [3, enemy(2)],
      [4, enemy(3, 'DEFEATED')],
      [5, enemy(30)],
      // No obstacle to anyone, in the sim either (`passableKind`).
      [6, { ...enemy(4), kind: 'CHIHUAHUA' }],
    ];
    expect(near.read(all, { x: 0, z: 0 }).map((b) => b.x)).toEqual([1]);
  });
});
