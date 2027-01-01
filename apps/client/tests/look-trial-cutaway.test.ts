import { PerspectiveCamera, Vector3, Vector4 } from 'three';
import { describe, expect, it } from 'vitest';
import { CABIN, type Solid, solids } from '../src/scenes/look-trial/building';
import { Sight, startAt } from '../src/scenes/look-trial/cutaway';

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
