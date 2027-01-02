import { describe, expect, it } from 'vitest';
import { CABIN, type Solid, solids, underRoof } from '../src/scenes/look-trial/building';
import { Sight } from '../src/scenes/look-trial/cutaway';
import { type Face, leaves, LENS, reaches, shell } from '../src/scenes/look-trial/shell';

const all: Solid[] = solids(CABIN);
type At = readonly [x: number, y: number, z: number];
const xyz = ([x, y, z]: At) => ({ x, y, z });
const SPOTS = CABIN.rooms.flatMap((r, room) =>
  [-1, 0, 1].flatMap((a) =>
    [-1, 0, 1].map((b) => ({
      room,
      chest: [r.x + a * (r.hx - 0.5), 1.26, r.z + b * (r.hz - 0.5)] as At,
    })),
  ),
);
/** Where the camera is from someone who turns: 3.8 m off, and high. */
const AROUND = Array.from({ length: 24 }, (_, i) => (i / 24) * 2 * Math.PI);
const eyeOf = ([x, , z]: At, a: number): At => [x + Math.sin(a) * 3.7, 3, z + Math.cos(a) * 3.7];

/** How far along `way` from `eye` a flat convex piece is met, or null. */
function meets(f: Face, eye: At, way: At): number | null {
  const sub = (p: readonly number[], q: readonly number[]) =>
    p.map((v, k) => v - q[k]!) as number[];
  const cross = (p: number[], q: number[]) =>
    [0, 1, 2].map(
      (k) => p[(k + 1) % 3]! * q[(k + 2) % 3]! - p[(k + 2) % 3]! * q[(k + 1) % 3]!,
    ) as number[];
  const dot = (p: readonly number[], q: readonly number[]) =>
    p.reduce((s, v, k) => s + v * q[k]!, 0);
  // Its own normal as drawn: set back, it has turned.
  const n = f.at
    .map((p, i) => cross(p as never as number[], f.at[(i + 1) % f.at.length] as never as number[]))
    .reduce((s, c) => s.map((v, k) => v + c[k]!));
  const along = dot(n, way);
  if (Math.abs(along) < 1e-9) return null;
  const t = dot(n, sub(f.at[0]!, eye)) / along;
  if (t <= 0) return null;
  const at = eye.map((v, k) => v + way[k]! * t);
  // 1 mm of grace at the seams.
  const in1 = f.at.every((p, i) => {
    const edge = sub(f.at[(i + 1) % f.at.length]!, p);
    return dot(cross(edge, sub(at, p)), n) / Math.hypot(...n) >= -1e-3 * Math.hypot(...edge);
  });
  return in1 ? t : null;
}

describe('a room that goes on to where the camera is (#485)', () => {
  it('leaves no gap: whichever way the camera looks there is the room or what it goes on as', () => {
    for (const { room, chest } of SPOTS)
      for (const a of AROUND) {
        const eye = eyeOf(chest, a);
        const sight = new Sight(CABIN, all);
        const view = sight.view(room, xyz(chest), xyz(eye));
        if (!view.past.size) continue;
        const faces = sight.beyond(room, view, xyz(eye));
        const r = CABIN.rooms[room]!;
        for (let i = -4; i <= 4; i++)
          for (let j = -4; j <= 4; j++) {
            // The way it looks, 37 degrees up and down and 45 to the sides.
            const [h, e] = [a + Math.PI + (i / 4) * 0.78, -0.35 + (j / 4) * 0.64];
            const way: At = [Math.sin(h) * Math.cos(e), Math.sin(e), Math.cos(h) * Math.cos(e)];
            const room1 = Array.from({ length: 300 }, (_, k) =>
              eye.map((v, q) => v + (way[q]! * k) / 20),
            ).some(
              ([x, y, z]) =>
                Math.abs(x! - r.x) < r.hx + 0.05 &&
                Math.abs(z! - r.z) < r.hz + 0.05 &&
                y! > CABIN.floor &&
                y! < (view.above * z! > 0 ? 99 : underRoof(CABIN, z!)),
            );
            if (room1) continue;
            expect(
              faces.some((f) => meets(f, eye, way) !== null),
              `${r.id} ${chest.join()} from ${a.toFixed(2)}, ${i} ${j}`,
            ).toBe(true);
          }
      }
  });

  it('never stands before the player, in a doorway or anywhere else', () => {
    const doors = CABIN.doorways.map((d) => ({
      room: CABIN.rooms.findIndex((r) => r.id === d.rooms[0]),
      chest: [d.x, 1.26, d.z] as At,
    }));
    for (const { room, chest } of [...SPOTS, ...doors])
      for (const a of AROUND) {
        const eye = eyeOf(chest, a);
        const sight = new Sight(CABIN, all);
        const faces = sight.beyond(room, sight.view(room, xyz(chest), xyz(eye)), xyz(eye));
        for (const y of [0.3, 1.2, 1.9]) {
          const way: At = [chest[0] - eye[0], y - eye[1], chest[2] - eye[2]];
          for (const f of faces) {
            const t = meets(f, eye, way);
            expect(
              t === null || t > 1,
              `${chest.join()} from ${a.toFixed(2)}, ${y}: ${f.kind} at ${t?.toFixed(2)}`,
            ).toBe(true);
          }
        }
      }
  });

  it('is drawn in front of all the wood outside', () => {
    for (const { room, chest } of SPOTS)
      for (const a of AROUND) {
        const eye = eyeOf(chest, a);
        const sight = new Sight(CABIN, all);
        const view = sight.view(room, xyz(chest), xyz(eye));
        if (!view.from) continue;
        const { nx, nz, d } = view.from;
        for (const f of sight.beyond(room, view, xyz(eye)))
          for (const [x, , z] of f.at)
            if (nx * x + nz * z < d - 1e-6)
              // Only what is behind the camera stays before the start of the picture.
              expect(nx * x + nz * z).toBeLessThan(nx * eye[0] + nz * eye[2] + 0.03);
      }
  });
});

describe('a picture held sideways (#485)', () => {
  it('starts at a plane only if every line of sight gets to it, and else hides the wood at the lens', () => {
    const along = [-1, 0, 0] as const;
    expect(reaches({ nx: -1, nz: 0 }, [along, [-0.5, 0, 0.87]])).toBe(true);
    expect(reaches({ nx: -1, nz: 0 }, [along, [0.1, 0, 0.99]])).toBe(false);
    for (const { room, chest } of SPOTS)
      for (const a of AROUND) {
        const eye = eyeOf(chest, a);
        const sight = new Sight(CABIN, all);
        const view = sight.view(room, xyz(chest), xyz(eye));
        if (!view.open.length) continue;
        const looks: At = [-Math.sin(a) * 0.94, -0.342, -Math.cos(a) * 0.94];
        for (const f of sight.beyond(room, view, xyz(eye), looks))
          for (const p of f.at) {
            // Over the open side it is right before the lens or behind it.
            if (!view.open.some(([x, z, k]) => x * p[0] + z * p[2] > k + 1e-6)) continue;
            const off = p.reduce((s, v, k) => s + (v - eye[k]!) * looks[k]!, 0);
            expect(off).toBeLessThan(0.15);
          }
      }
  });

  it('takes over from a wall where that stands, with its doorways and windows shut by then', () => {
    const hull = { x: 5, z: 4.25 };
    const near = new Set<string>();
    for (const r of CABIN.rooms)
      for (const axis of ['x', 'z'] as const)
        for (const s of [1, -1]) {
          const k = s * r[axis] + (axis === 'x' ? r.hx : r.hz);
          const wall = CABIN.walls.find((w) =>
            [w.from, w.to].every((p) => Math.abs(p[axis === 'x' ? 0 : 1] - s * k) < 1e-6),
          )!;
          const face = k - wall.t / 2;
          const side = `${axis}${s > 0 ? '+' : '-'}`;
          const eye = { x: r.x, y: 2.5, z: r.z, [axis]: s * (k - LENS + 1e-4) };
          const who = { x: r.x, z: r.z };
          const faces = shell(CABIN, r, eye, new Set([side]), 0, hull);
          const i = axis === 'x' ? 0 : 2;
          const stands = faces.filter((f) => f.n[i] === -s && f.kind !== 'floor' && f.n[1] === 0);
          expect(stands.length, `${r.id} ${side}`).toBeGreaterThan(0);
          // A thumb's breadth, and moving from there on: no step.
          for (const f of stands) expect(Math.abs(s * f.at[0]![i]! - face)).toBeLessThan(0.02);
          const open = (wall.openings ?? []).length;
          const shut = leaves(CABIN, r, eye, who, near, hull).filter((f) => f.n[i] === -s);
          if (open && shut.length)
            for (const f of shut) {
              const along = f.at.map((p) => p[2 - i]!);
              expect(Math.max(...along) - Math.min(...along)).toBeGreaterThan(1.09);
            }
          // Half a metre before it they are open.
          const off = { ...eye, [axis]: s * (k - LENS - 0.5) };
          expect(leaves(CABIN, r, off, who, near, hull).filter((f) => f.n[i] === -s)).toEqual([]);
        }
  });

  it('leaves a doorway open for whoever stands in it', () => {
    const r = CABIN.rooms[0]!;
    const door = CABIN.doorways.find((d) => d.id === 'front-bedroom')!;
    const shut = leaves(CABIN, r, { x: door.x - LENS, z: 4 }, door, new Set(), { x: 5, z: 4.25 });
    for (const f of shut) for (const p of f.at) expect(Math.abs(p[2] - door.z)).toBeGreaterThan(1);
  });
});
