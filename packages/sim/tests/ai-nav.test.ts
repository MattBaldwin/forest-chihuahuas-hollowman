import { describe, expect, it } from 'vitest';
import { NavGrid, SOLID, type GroundQueries } from '../src/ai/nav/grid';
import { FootprintIndex, footprintOf } from '../src/ai/nav/obstacles';
import { findPath } from '../src/ai/nav/path';
import { axisAngle, type StaticPrimitive } from '../src/physics/static-world';

const trunk = (x: number, z: number, radius = 0.4): StaticPrimitive => ({
  shape: { type: 'CYLINDER', halfHeight: 4, radius },
  position: { x, y: 4, z },
});

function grid(primitives: StaticPrimitive[], ground: GroundQueries | null = null): NavGrid {
  return new NavGrid({
    obstacles: new FootprintIndex(primitives),
    ground,
    cell: 0.5,
    chunkCells: 64,
    clearance: 0.3,
    maxSlope: 1,
  });
}

/** Trunks every metre along x = 0 from z = -20 to z = 20, except a gap at z = 12. */
function wallWithGap(): StaticPrimitive[] {
  const out: StaticPrimitive[] = [];
  for (let z = -20; z <= 20; z++) if (Math.abs(z - 12) > 1) out.push(trunk(0, z));
  return out;
}

describe('enemy navigation (#44)', () => {
  it('lays trunks, logs and boxes on the ground as footprints', () => {
    expect(footprintOf(trunk(3, 4))).toMatchObject({ ax: 3, az: 4, bx: 3, bz: 4, radius: 0.4 });
    // A log: a capsule lying along X.
    const log = footprintOf({
      shape: { type: 'CAPSULE', halfHeight: 2, radius: 0.3 },
      position: { x: 0, y: 0.3, z: 0 },
      rotation: axisAngle(0, 0, 1, Math.PI / 2),
    });
    expect(Math.abs(log.ax - log.bx)).toBeCloseTo(4);
    expect(log.az).toBeCloseTo(0);
    const g = grid([trunk(5, 5)]);
    expect(g.walkableAt(5, 5, 0)).toBe(false);
    // A cell whose centre is 0.65 m from a trunk's: outside its 0.4 m radius, inside the clearance.
    expect(grid([trunk(5.1, 5.25)]).walkableAt(5.75, 5.25, 0)).toBe(false);
    expect(g.walkableAt(6.5, 5, 0)).toBe(true);
  });

  it('keeps a box’s corners, whichever way it is turned (#315)', () => {
    const [hx, hz] = [1.1, 0.9];
    for (const turn of [0, 0.6, Math.PI / 4, 2.5]) {
      const g = grid([
        {
          shape: { type: 'BOX', halfExtents: { x: hx, y: 0.5, z: hz } },
          position: { x: 7.9, y: 0.5, z: 5 },
          rotation: axisAngle(0, 1, 0, turn),
        },
      ]);
      for (let cx = 8; cx < 24; cx++) {
        for (let cz = 2; cz < 18; cz++) {
          const p = g.centre(cx, cz);
          const [dx, dz] = [p.x - 7.9, p.z - 5];
          // Into the box's own frame.
          const u = Math.abs(dx * Math.cos(turn) - dz * Math.sin(turn)) - hx;
          const v = Math.abs(dx * Math.sin(turn) + dz * Math.cos(turn)) - hz;
          const gap = Math.hypot(Math.max(0, u), Math.max(0, v));
          expect(g.walkable(cx, cz, 0), `turn ${turn}, cell ${cx},${cz}`).toBe(gap >= 0.3);
        }
      }
    }
  });

  it('builds only the chunks it is asked about', () => {
    const g = grid([]);
    expect(g.builtChunks).toBe(0);
    g.walkableAt(1, 1, 0);
    expect(g.builtChunks).toBe(1);
    g.walkableAt(2, 2, 0);
    expect(g.builtChunks).toBe(1);
    g.walkableAt(500, 500, 0);
    expect(g.builtChunks).toBe(2);
  });

  it('sees that a wall of trunks blocks the straight line, and finds the gap', () => {
    const g = grid(wallWithGap());
    expect(g.lineClear(-5, 0, 5, 0, 0)).toBe(false);
    expect(g.lineClear(-5, -10, -5, 10, 0)).toBe(true);
    const path = findPath(g, { x: -5, z: 0 }, { x: 5, z: 0 }, 0, 2000)!;
    expect(path.complete).toBe(true);
    // Through the gap at z ≈ 12, and every leg walkable.
    expect(path.points.some((p) => Math.abs(p.x) < 1.5 && Math.abs(p.z - 12) < 1.5)).toBe(true);
    let from = { x: -5, z: 0 };
    for (const p of path.points) {
      expect(g.lineClear(from.x, from.z, p.x, p.z, 0)).toBe(true);
      from = p;
    }
    expect(path.points.at(-1)).toEqual({ x: 5, z: 0 });
  });

  it('keeps out of water deeper than it wades, and wades what it may', () => {
    // A river along x ∈ [-2, 2], 1 m deep, with a 0.3 m ford at z ∈ [8, 10].
    const ground: GroundQueries = {
      waterDepthAt: (x, z) => (Math.abs(x) <= 2 ? (z >= 8 && z <= 10 ? 0.3 : 1) : 0),
      slopeAt: () => 0,
      isInBounds: () => true,
    };
    const g = grid([], ground);
    const shallow = findPath(g, { x: -6, z: 0 }, { x: 6, z: 0 }, 0.5, 4000)!;
    expect(shallow.complete).toBe(true);
    expect(shallow.points.some((p) => p.z > 6)).toBe(true); // by the ford
    const swimmer = findPath(g, { x: -6, z: 0 }, { x: 6, z: 0 }, 2, 4000)!;
    expect(swimmer.points).toEqual([{ x: 6, z: 0 }]); // straight across
    const dry = findPath(g, { x: -6, z: 0 }, { x: 6, z: 0 }, 0, 4000)!;
    expect(dry.complete).toBe(false); // nowhere to cross dry
    expect(g.value(0, 0)).not.toBe(SOLID);
  });

  it('stops at its node budget and heads for the closest cell it reached', () => {
    // A closed ring of trunks around the goal: unreachable.
    const ring: StaticPrimitive[] = [];
    for (let a = 0; a < 64; a++) {
      ring.push(
        trunk(20 + 3 * Math.cos((a / 64) * 2 * Math.PI), 3 * Math.sin((a / 64) * 2 * Math.PI)),
      );
    }
    const path = findPath(grid(ring), { x: 0, z: 0 }, { x: 20, z: 0 }, 0, 500)!;
    expect(path.complete).toBe(false);
    expect(path.expanded).toBeLessThanOrEqual(500);
    const end = path.points.at(-1)!;
    expect(end.x).toBeGreaterThan(10); // moved towards the goal
  });

  it('finds a way across chunk edges, through a gap in a wall that lies on one', () => {
    // Chunks are 32 m (64 cells of 0.5 m): the trip crosses x = -32, 0 and 32, and the wall of
    // trunks stands on the x = 0 edge, with its gap at z = 12.
    const g = grid(wallWithGap());
    const path = findPath(g, { x: -40, z: 0 }, { x: 40, z: 0 }, 0, 20_000)!;
    expect(path.complete).toBe(true);
    expect(path.points.at(-1)).toEqual({ x: 40, z: 0 });
    // Every leg is walkable, and the way crosses the wall through its gap.
    let from = { x: -40, z: 0 };
    let crossedAt: number | null = null;
    for (const p of path.points) {
      expect(g.lineClear(from.x, from.z, p.x, p.z, 0)).toBe(true);
      if (from.x < 0 && p.x >= 0) crossedAt = from.z + ((p.z - from.z) * -from.x) / (p.x - from.x);
      from = p;
    }
    expect(crossedAt).not.toBeNull();
    expect(Math.abs(crossedAt! - 12)).toBeLessThan(1.5);
    expect(g.builtChunks).toBeGreaterThanOrEqual(3);
  });
});
