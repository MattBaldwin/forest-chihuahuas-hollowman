import { FLAT_GROUND, initPhysics, PhysicsWorld, type StaticPrimitive } from '@fch/sim';
import { beforeAll, describe, expect, it } from 'vitest';
import { bodiesOf, CABIN, solids } from '../src/scenes/look-trial/building';
import { furnish } from '../src/scenes/look-trial/furnish';

const TICK = 1 / 20;
const plain = solids(CABIN);
const drawn = furnish(CABIN, plain);
const bodies = bodiesOf(CABIN, drawn.solids);
const primitives: StaticPrimitive[] = bodies.map((points) => ({
  shape: { type: 'HULL', points },
  position: { x: 0, y: 0, z: 0 },
}));
type At = readonly [number, number];

/** Walks the points one after another, straight on. How near it came to the last, and its height. */
function walk(
  points: readonly At[],
  speed = 3.6,
  more: readonly StaticPrimitive[] = [],
  /** On to the next point even where they were stopped before this one. */
  goesOn = false,
) {
  const world = new PhysicsWorld(TICK);
  world.addStaticWorld(FLAT_GROUND);
  world.addPrimitives([...primitives, ...more]);
  let [x, z] = points[0]!;
  const inside = Math.abs(x) < 5 && Math.abs(z) < 4.25;
  world.addCharacter(1, { x, y: inside ? CABIN.floor + 0.03 : 0.03, z });
  world.step();
  let [vy, on, y] = [0, true, 0];
  let off = 0;
  for (const [tx, tz] of points.slice(1)) {
    let left = Math.ceil((Math.hypot(tx - x, tz - z) / speed / TICK) * 1.5) + 4;
    while (left-- > 0 && Math.hypot(tx - x, tz - z) > 0.12) {
      const d = Math.hypot(tx - x, tz - z);
      const s = Math.min(d, speed * TICK) / d;
      vy = on ? -1 : vy - 20 * TICK;
      const m = world.moveCharacter(1, { x: (tx - x) * s, y: vy * TICK, z: (tz - z) * s }, on);
      world.step();
      ({ x, y, z, grounded: on } = m);
    }
    off = Math.hypot(tx - x, tz - z);
    if (off > 0.15 && !goesOn) break;
  }
  world.dispose();
  return { off, y, x, z };
}

const roomAt = (x: number, z: number) =>
  CABIN.rooms.find((r) => Math.abs(x - r.x) <= r.hx && Math.abs(z - r.z) <= r.hz)?.id ?? null;
/** A step to either side of a doorway: one point in each of its rooms. */
function sides(d: (typeof CABIN.doorways)[number]): [At, At] {
  const across = CABIN.walls.find(
    (w) => w.from[0] === w.to[0] && w.from[0] === d.x && d.z > w.from[1] && d.z < w.to[1],
  );
  const s = 0.75;
  const pair: [At, At] = across
    ? [
        [d.x - s, d.z],
        [d.x + s, d.z],
      ]
    : [
        [d.x, d.z - s],
        [d.x, d.z + s],
      ];
  return roomAt(...pair[0]) === d.rooms[0] ? pair : [pair[1], pair[0]];
}

describe('the cabin to go into (#485)', () => {
  beforeAll(() => initPhysics());

  it('has every doorway where a wall is open, between the rooms it names', () => {
    for (const d of CABIN.doorways) {
      const [a, b] = sides(d);
      expect([roomAt(...a), roomAt(...b)], d.id).toEqual([...d.rooms]);
      for (const way of [
        [a, b],
        [b, a],
      ] as const)
        for (const speed of [3.6, 6.4]) expect(walk(way, speed).off, d.id).toBeLessThan(0.15);
    }
  });

  it('has every doorway open at an angle as well, and along either side of it', () => {
    for (const d of CABIN.doorways) {
      const [a, b] = sides(d);
      const [ux, uz] = [(b[0] - a[0]) / 1.5, (b[1] - a[1]) / 1.5];
      // Both ways, from up to 0.45 m beside its middle to as much on the other side.
      for (const [p, q] of [
        [a, b],
        [b, a],
      ] as const)
        for (const s of [-0.45, 0.45])
          expect(
            walk([
              [p[0] - uz * s, p[1] + ux * s],
              [d.x, d.z],
              [q[0] + uz * s, q[1] - ux * s],
            ]).off,
            `${d.id} ${s}`,
          ).toBeLessThan(0.15);
    }
  });

  it('draws nothing from the knee up that one walks through', () => {
    const all = bodies.map((points) =>
      [0, 1, 2].map((k) => {
        const v = points.filter((_, i) => i % 3 === k);
        return [Math.min(...v), Math.max(...v)] as const;
      }),
    );
    // The floor is under everything: behind a thing is only what stands as high as a knee itself.
    const boxes = all.filter((b) => b[1]![1] > CABIN.floor + 0.3);
    drawn.parts.forEach((part, k) => {
      if (drawn.solids[k]!.kind === 'curtain') return;
      const p = part.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const at = [p.getX(i), p.getY(i), p.getZ(i)];
        if (at[1]! < CABIN.floor + 0.3 || at[1]! > CABIN.floor + 1.6) continue;
        const gap = Math.min(
          ...boxes
            .filter((b) => b[1]![0] < at[1]! + 0.2)
            .map((b) =>
              Math.hypot(...[0, 2].map((a) => Math.max(b[a]![0] - at[a]!, at[a]! - b[a]![1], 0))),
            ),
        );
        // Within: a handle, a coat on its hook, ivy. Over: a blanket that hangs from a bed.
        expect(
          gap,
          `${k} ${drawn.solids[k]!.id ?? ''} ${at.map((v) => v.toFixed(2)).join()}`,
        ).toBeLessThan(0.23);
      }
    });
  });

  it('is entered from the ground before its door, onto its floor', () => {
    const door = CABIN.doorways.find((d) => d.rooms[1] === null)!;
    const end = walk([
      [door.x, door.z + 4],
      [door.x, door.z - 1],
    ]);
    expect(end.off).toBeLessThan(0.15);
    expect(end.y).toBeGreaterThan(CABIN.floor - 0.02);
    expect(end.y).toBeLessThan(CABIN.floor + 0.06);
  });

  it('lets nobody out through a wall, a window or a closed corner', () => {
    // With every door shut, or they would walk out by those.
    const shut: StaticPrimitive[] = CABIN.doorways.map((d) => ({
      shape: { type: 'BOX', halfExtents: { x: 0.6, y: 1.2, z: 0.6 } },
      position: { x: d.x, y: 1.2, z: d.z },
    }));
    for (const r of CABIN.rooms)
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * 2 * Math.PI;
        const end = walk(
          [
            [r.x, r.z],
            [r.x + 9 * Math.cos(a), r.z + 9 * Math.sin(a)],
          ],
          6.4,
          shut,
        );
        expect(Math.abs(end.x) < 5 && Math.abs(end.z) < 4.25, `${r.id} at ${i}`).toBe(true);
      }
  });

  it('has a hiding place in every room, and all there is to do within reach on foot', () => {
    expect(new Set(CABIN.hides.map((h) => h.room))).toEqual(new Set(CABIN.rooms.map((r) => r.id)));
    const { socket, chest } = CABIN;
    const spots = [
      ...CABIN.hides.map((h) => ({ room: h.room, at: h.stand })),
      { room: socket.room, at: [socket.x, socket.z] as const },
      { room: chest.room, at: [chest.x, chest.z] as const },
    ];
    for (const { room, at } of spots) {
      expect(roomAt(...at)).toBe(room);
      const ways = CABIN.doorways.filter((d) => d.rooms.includes(room));
      // From at least one doorway straight on, without a step round anything.
      const offs = ways.map((d) => {
        const [a, b] = sides(d);
        return walk([d.rooms[0] === room ? a : b, at]).off;
      });
      expect(Math.min(...offs), `${room} ${at.join()}`).toBeLessThan(0.15);
    }
  });

  it('lets one go from every doorway of a room to all in it, never turning more than a quarter', () => {
    const spots = [
      ...CABIN.hides.map((h) => ({ id: h.form, room: h.room, at: h.stand })),
      { id: 'crank', room: CABIN.socket.room, at: [CABIN.socket.x, CABIN.socket.z] as const },
      { id: 'chest', room: CABIN.chest.room, at: [CABIN.chest.x, CABIN.chest.z] as const },
    ];
    for (const { id, room, at } of spots)
      for (const d of CABIN.doorways.filter((o) => o.rooms.includes(room))) {
        const [a, b] = sides(d);
        const [from, to] = d.rooms[0] === room ? [b, a] : [a, b];
        const way: At = [(to[0] - from[0]) / 1.5, (to[1] - from[1]) / 1.5];
        const ahead = (p: At, q: At) => (q[0] - p[0]) * way[0] + (q[1] - p[1]) * way[1] > -1e-6;
        // Just through the doorway; then straight on, or by one corner.
        const start: At = [d.x + way[0] * 0.1, d.z + way[1] * 0.1];
        const r = CABIN.rooms.find((o) => o.id === room)!;
        const corners = [-0.7, -0.35, 0, 0.35, 0.7].flatMap((u) =>
          [-0.7, -0.35, 0, 0.35, 0.7].map((v): At => [r.x + u * r.hx, r.z + v * r.hz]),
        );
        const routes: At[][] = [
          [from, start, at],
          ...corners
            .filter((c) => ahead(start, c) && ahead(c, at))
            .sort(
              (p, q) =>
                Math.hypot(p[0] - at[0], p[1] - at[1]) +
                Math.hypot(p[0] - start[0], p[1] - start[1]) -
                Math.hypot(q[0] - at[0], q[1] - at[1]) -
                Math.hypot(q[0] - start[0], q[1] - start[1]),
            )
            .map((c) => [from, start, c, at]),
        ].filter((w) => w.every((p, i) => !i || ahead(w[i - 1]!, p)));
        expect(
          routes.some((w) => walk(w).off < 0.15),
          `${id} from ${d.id}`,
        ).toBe(true);
      }
  });

  it('holds nobody behind a door that stands open', () => {
    const leaves = drawn.solids.filter((s) => s.body);
    expect(leaves).toHaveLength(2);
    for (const { body } of leaves) {
      const mid = [0, 2].map((k) => {
        const v = body!.filter((_, i) => i % 3 === k);
        return (Math.min(...v) + Math.max(...v)) / 2;
      }) as [number, number];
      // At it from all sides, as far as they get, and back the way they came.
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * 2 * Math.PI;
        const from: At = [mid[0] + 2.6 * Math.cos(a), mid[1] + 2.6 * Math.sin(a)];
        if (Math.abs(from[0]) < 5.6 && Math.abs(from[1]) < 4.85) continue;
        for (const speed of [3.6, 6.4]) {
          const there = walk([from, mid], speed);
          const back = walk([from, mid, from], speed, [], true);
          expect(there.off, `${i} walks through it`).toBeGreaterThan(0.2);
          expect(back.off, `${i} comes back`).toBeLessThan(0.15);
        }
      }
    }
  });

  it('leaves two ways out of every room', () => {
    for (const r of CABIN.rooms)
      expect(CABIN.doorways.filter((d) => d.rooms.includes(r.id)).length).toBeGreaterThan(1);
  });
});
