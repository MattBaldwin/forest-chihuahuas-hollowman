import { describe, expect, it } from 'vitest';
import { NavGrid } from '../src/ai/nav/grid';
import { FootprintIndex } from '../src/ai/nav/obstacles';
import { crossesKeepOut, findPath, insideKeepOut } from '../src/ai/nav/path';

/** Open flat ground: nothing in the way but the fire's keep-out (#52). */
function open(): NavGrid {
  return new NavGrid({
    obstacles: new FootprintIndex([]),
    ground: null,
    cell: 0.5,
    chunkCells: 64,
    clearance: 0.3,
    maxSlope: 1,
  });
}

const FIRE = { x: 0, z: 0, r: 6 };

describe('paths round the camp fire (#52)', () => {
  it('go round the keep-out, never through it', () => {
    const g = open();
    const path = findPath(g, { x: -12, z: 0.2 }, { x: 12, z: -0.2 }, 0, 8000, FIRE)!;
    expect(path.complete).toBe(true);
    let from = { x: -12, z: 0.2 };
    for (const p of path.points) {
      expect(insideKeepOut(FIRE, p.x, p.z)).toBe(false);
      expect(crossesKeepOut(FIRE, from.x, from.z, p.x, p.z)).toBe(false);
      from = p;
    }
    // Without it, straight across.
    const straight = findPath(g, { x: -12, z: 0.2 }, { x: 12, z: -0.2 }, 0, 8000)!;
    expect(straight.points).toHaveLength(1);
  });

  it('never end inside it: a goal there is not reached', () => {
    const g = open();
    const path = findPath(g, { x: -12, z: 0 }, { x: 1, z: 1 }, 0, 8000, FIRE)!;
    expect(path.complete).toBe(false);
    for (const p of path.points) expect(insideKeepOut(FIRE, p.x, p.z)).toBe(false);
  });

  it('let one caught inside path out of it', () => {
    const g = open();
    const path = findPath(g, { x: 2, z: 0 }, { x: 12, z: 0 }, 0, 8000, FIRE)!;
    expect(path.complete).toBe(true);
    expect(path.points.at(-1)).toEqual({ x: 12, z: 0 });
  });
});
