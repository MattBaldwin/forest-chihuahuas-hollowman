import { describe, expect, it } from 'vitest';
import { NavGrid } from '../src/ai/nav/grid';
import { FootprintIndex } from '../src/ai/nav/obstacles';
import { findPath } from '../src/ai/nav/path';
import type { StaticPrimitive } from '../src/physics/static-world';

/*
 * A body pressed against a trunk stands in a cell the grid calls solid (the trunk's clearance).
 * Its path must not start on the far side of the trunk (#393: a Hollowed out in the wood stood
 * 230 s against a trunk, every path it found starting behind it).
 */

const TRUNK = { x: 0.13, z: -0.21, r: 0.45 };

function grid(): NavGrid {
  const trunk: StaticPrimitive = {
    shape: { type: 'CYLINDER', halfHeight: 4, radius: TRUNK.r },
    position: { x: TRUNK.x, y: 4, z: TRUNK.z },
  };
  return new NavGrid({
    obstacles: new FootprintIndex([trunk]),
    ground: null,
    cell: 0.5,
    chunkCells: 64,
    clearance: 0.3,
    maxSlope: 1,
  });
}

/** How close the straight line from `a` to `b` comes to the trunk's centre. */
function closest(a: { x: number; z: number }, b: { x: number; z: number }): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const len2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((TRUNK.x - a.x) * dx + (TRUNK.z - a.z) * dz) / len2));
  return Math.hypot(a.x + dx * t - TRUNK.x, a.z + dz * t - TRUNK.z);
}

describe('a path from against a trunk', () => {
  it('first heads somewhere it can go, not through the trunk', () => {
    const g = grid();
    const through: string[] = [];
    // Bodies all round the trunk, just inside its clearance, each going somewhere 12 m off.
    for (let k = 0; k < 32; k++) {
      const a = (k * Math.PI) / 16;
      const from = { x: TRUNK.x + Math.cos(a) * 0.62, z: TRUNK.z + Math.sin(a) * 0.62 };
      for (let j = 0; j < 8; j++) {
        const b = (j * Math.PI) / 4;
        const to = { x: from.x + Math.cos(b) * 12, z: from.z + Math.sin(b) * 12 };
        const path = findPath(g, from, to, 0, 4000)!;
        expect(path.points.length).toBeGreaterThan(0);
        // A body 0.35 m round cannot pass closer than this to the trunk's centre.
        if (closest(from, path.points[0]!) < TRUNK.r + 0.1) through.push(`${k}/${j}`);
      }
    }
    expect(through).toEqual([]);
  });
});
