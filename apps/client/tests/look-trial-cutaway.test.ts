import { InstancedMesh, MeshBasicMaterial, PerspectiveCamera, Vector3, Vector4 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { CABIN, greyBuilding, type Solid, solids } from '../src/scenes/look-trial/building';
import { Cutaway, frame, goes, Sight, startAt } from '../src/scenes/look-trial/cutaway';

const all: Solid[] = solids(CABIN);
type At = readonly [x: number, y: number, z: number];
const span = ({ points }: Solid, k: number) => {
  const along = points.filter((_, i) => i % 3 === k);
  return [Math.min(...along), Math.max(...along)] as const;
};
/** How many of a line's points between two spots lie in a box round a solid. */
function inside(s: Solid, a: At, b: At): number {
  const box = [0, 1, 2].map((k) => span(s, k));
  let n = 0;
  for (let i = 0; i <= 200; i++)
    if (
      box.every(([lo, hi], k) => {
        const v = a[k]! + ((b[k]! - a[k]!) * i) / 200;
        return v > lo + 0.01 && v < hi - 0.01;
      })
    )
      n++;
  return n;
}
/** Every spot in the rooms a step off the walls, and the camera all round it. */
const SPOTS = CABIN.rooms.flatMap((r) =>
  [-1, 0, 1].flatMap((a) =>
    [-1, 0, 1].map((b) => ({
      room: r.id,
      chest: [r.x + a * (r.hx - 0.5), 1.26, r.z + b * (r.hz - 0.5)] as At,
    })),
  ),
);
const AROUND = Array.from({ length: 48 }, (_, i) => (i / 48) * 2 * Math.PI);
const eyeOf = ([x, , z]: At, a: number, far = 3.3): At => [
  x + Math.sin(a) * far,
  2.95,
  z + Math.cos(a) * far,
];
const xyz = ([x, y, z]: At) => ({ x, y, z });

const sightAt = (chest: At, eye: At) => {
  const sight = new Sight(CABIN, all);
  return sight.view(sight.roomAt(xyz(chest)), xyz(chest), xyz(eye));
};

describe('what a building leaves out of the picture (#485)', () => {
  it('has no wall, roof or high furniture between the camera and the player, wherever they stand', () => {
    for (const { room, chest } of SPOTS)
      for (const a of AROUND) {
        const eye = eyeOf(chest, a);
        const { drawn } = sightAt(chest, eye);
        // Head, chest and knees.
        for (const y of [1.75, 1.26, 0.6])
          for (const [i, s] of all.entries()) {
            if (!drawn[i] || s.kind === 'floor' || s.kind === 'roof') continue;
            if (s.kind === 'furniture' && span(s, 1)[1] < 1.2) continue;
            expect(
              inside(s, eye, [chest[0], y, chest[2]]),
              `${room} ${chest.join()} from ${a.toFixed(2)}: ${s.kind} ${s.id ?? i}`,
            ).toBe(0);
          }
      }
  });

  it('keeps every wall of the room but those the camera is at or outside of', () => {
    for (const r of CABIN.rooms) {
      const chest: At = [r.x, 1.26, r.z];
      // So near that it is in the room: all of it is there, and no dark round it.
      const { drawn, from } = sightAt(chest, eyeOf(chest, 0.6, 1));
      expect(from).toBeNull();
      all.forEach((s, i) => expect(drawn[i], `${r.id} ${s.kind}`).toBe(true));
    }
  });

  it('never starts the picture behind the player or within their room', () => {
    for (const { room, chest } of SPOTS) {
      const r = CABIN.rooms.find((o) => o.id === room)!;
      for (const a of AROUND) {
        const { from } = sightAt(chest, eyeOf(chest, a));
        if (!from) continue;
        for (const s of [-1, 1])
          for (const t of [-1, 1])
            // To the inside of its walls.
            expect(
              from.nx * (r.x + s * (r.hx - 0.13)) + from.nz * (r.z + t * (r.hz - 0.13)),
            ).toBeGreaterThan(from.d);
      }
    }
  });

  it('moves where the picture starts without a jump as the camera goes round', () => {
    for (const { chest } of SPOTS) {
      let was: { nx: number; nz: number } | null = null;
      for (let i = 0; i <= 720; i++) {
        const a = (i / 720) * 2 * Math.PI;
        const { from } = sightAt(chest, eyeOf(chest, a));
        if (was && from) expect(Math.hypot(from.nx - was.nx, from.nz - was.nz)).toBeLessThan(0.12);
        was = from;
      }
    }
  });

  it('is all there from outside, and out of the way of who has just left it', () => {
    const door = CABIN.doorways.find((d) => d.rooms[1] === null)!;
    const sight = new Sight(CABIN, all);
    const before = sight.view(-1, { x: door.x, y: 1.1, z: 6 }, { x: door.x, y: 2.8, z: 10 });
    all.forEach((s, i) => expect(before.drawn[i]).toBe(true));
    const left = sight.view(-1, { x: door.x, y: 1.1, z: 6 }, { x: door.x, y: 2.8, z: 2 });
    all.forEach((s, i) => expect(left.drawn[i]).toBe(s.kind === 'floor'));
  });
});

describe('a picture that starts at a plane', () => {
  it('moves nothing in it, and leaves out just what lies before the plane', () => {
    const camera = new PerspectiveCamera(74, 0.46, 0.1, 300);
    camera.setViewOffset(0.92, 2, 0.05, -0.1, 0.92, 2);
    const points = [
      [0.3, -0.5, -2],
      [-0.4, 0.2, -3.2],
      [1, 1, -9],
      [-20, 5, -90],
      [3, -2, -280],
    ].map((p) => new Vector3(...(p as [number, number, number])));
    const plain = points.map((p) => p.clone().applyMatrix4(camera.projectionMatrix));
    const plane = new Vector4(0.2, 0, -1, -3).divideScalar(Math.hypot(0.2, 1));
    startAt(camera, plane);
    points.forEach((p, i) => {
      const at = p.clone().applyMatrix4(camera.projectionMatrix);
      expect(at.x).toBeCloseTo(plain[i]!.x, 6);
      expect(at.y).toBeCloseTo(plain[i]!.y, 6);
      const kept = plane.x * p.x + plane.y * p.y + plane.z * p.z + plane.w > 0;
      expect(at.z > -1, `${i}`).toBe(kept);
      expect(at.z).toBeLessThan(1);
    });
  });
});

describe('furniture in the way', () => {
  it('goes from the side of the player to the edge of the picture, and never in one step', () => {
    for (const [l, r, at] of [
      [0.6, 1, 0.42],
      [0, 0.35, 0.42],
      [0.3, 0.9, 0.42],
    ] as const) {
      expect(goes(l, r, at, 0)).toEqual([l, r]);
      const [a, b] = goes(l, r, at, 1);
      expect(b - a).toBeCloseTo(0);
      let was = goes(l, r, at, 0);
      for (let i = 1; i <= 11; i++) {
        const now = goes(l, r, at, Math.min(1, i / 10.5));
        expect(was[1] - was[0] - (now[1] - now[0])).toBeLessThan((r - l) * 0.15);
        expect(l + r > at * 2 ? now[1] === r : now[0] === l).toBe(true);
        was = now;
      }
    }
  });

  it('is told apart from what is beyond a wall, and only high things are in the way', () => {
    const sight = new Sight(CABIN, all);
    let n = 0;
    for (const { chest } of SPOTS)
      for (const a of AROUND) {
        const eye = eyeOf(chest, a);
        const { inWay, drawn } = sight.view(sight.roomAt(xyz(chest)), xyz(chest), xyz(eye));
        for (const i of inWay) {
          expect(drawn[i]).toBe(false);
          expect(sight.tall.has(i)).toBe(true);
          n++;
        }
      }
    expect(n).toBeGreaterThan(0);
  });
});

describe('a room that opens from its doorway', () => {
  it('opens from the whole outline of the doorway to all sides, and never in one step', () => {
    const door = [0.3, 0.62, 0.25, 0.55] as const;
    expect(frame(door, 0)).toEqual(door);
    frame(door, 1).forEach((e, i) => expect(e).toBeCloseTo(i % 2));
    let was = frame(door, 0);
    // Thirty pictures a second, 0.35 s.
    for (let i = 1; i <= 11; i++) {
      const now = frame(door, Math.min(1, i / 10.5));
      now.forEach((e, k) => {
        expect(Math.abs(e - was[k]!)).toBeLessThan(0.08);
        expect(k % 2 ? e >= was[k]! : e <= was[k]!).toBe(true);
      });
      was = now;
    }
  });

  it('knows when its walls are between two spots, for the rings that must not show through them', () => {
    const parts = greyBuilding(all);
    for (const g of parts) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
    const mesh = new InstancedMesh(mergeGeometries(parts), new MeshBasicMaterial(), 1);
    const cabin = new Cutaway(CABIN, all, parts, mesh, { x: 0, y: 0, z: 0, yaw: 0 });
    const [a, b] = CABIN.rooms as [(typeof CABIN.rooms)[0], (typeof CABIN.rooms)[0]];
    expect(cabin.parts(a, { x: a.x + 1, z: a.z - 1 })).toBe(false);
    expect(cabin.parts(a, b)).toBe(true);
    expect(cabin.parts(a, { x: 30, z: 0 })).toBe(true);
    expect(cabin.parts({ x: 30, z: 0 }, { x: -30, z: 0 })).toBe(false);
  });

  it('has no wall before who stands at a doorway, however they came there and wherever one looks from', () => {
    const parts = greyBuilding(all);
    for (const g of parts) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
    const mesh = new InstancedMesh(mergeGeometries(parts), new MeshBasicMaterial(), 1);
    const sight = new Sight(CABIN, all);
    const walls = all.flatMap((s, i) => (s.kind === 'wall' || s.kind === 'inner' ? [i] : []));
    const house = new Cutaway(CABIN, all, parts, mesh, { x: 0, y: 0, z: 0, yaw: 0 });
    const camera = new PerspectiveCamera(60, 0.5, 0.1, 50);
    let clock = 0;
    for (const [i, d] of CABIN.doorways.entries()) {
      const [ax, az] = sight.doorway(d)!.away;
      for (const along of [-0.46, -0.3, 0.3, 0.46])
        for (const across of Math.abs(along) > 0.43 ? [-0.57, 0, 0.57] : [-0.24, 0, 0.24])
          // From either side, or along the wall.
          for (const way of [-1, 1]) {
            const x = d.x + ax * along + az * across;
            const z = d.z + az * along + ax * across;
            // A gap in time, and the building starts afresh.
            clock += 10;
            let held = 0;
            for (let n = 0; n < 110; n++) {
              // They come the last 30 cm, and stand; then the camera goes round them once.
              const left = Math.max(0, 9 - n) * 0.035 * way;
              const chest: At = [x - ax * left, 1.26, z - az * left];
              const eye = eyeOf(chest, (Math.max(0, n - 30) / 80) * 2 * Math.PI + (way + 1) / 2);
              camera.position.set(...eye);
              camera.lookAt(...chest);
              house.update(camera, xyz(chest), clock + n / 30);
              if (n < 30) continue;
              const { drawn } = sight.view(house.shown, xyz(chest), xyz(eye));
              const hid = walls.some((k) => drawn[k] && inside(all[k]!, eye, chest));
              held = hid ? held + 1 : 0;
              expect(held, `${i} ${along} ${across} ${way} at ${n}`).toBeLessThan(2);
            }
          }
    }
  });
});
