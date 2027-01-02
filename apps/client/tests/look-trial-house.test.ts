import {
  type BufferGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { CABIN, solids, underRoof } from '../src/scenes/look-trial/building';
import { Cutaway, Sight } from '../src/scenes/look-trial/cutaway';
import { furnish } from '../src/scenes/look-trial/furnish';
import { daylight } from '../src/scenes/look-trial/house-look';

const all = solids(CABIN);
const made = furnish(CABIN, all);
const corners = (g: BufferGeometry, t: number) => {
  const [p, n, i] = [g.getAttribute('position'), g.getAttribute('normal'), g.getIndex()!];
  const v = [0, 1, 2].map((k) => i.getX(t + k));
  return [p, n].map((a) => v.map((k) => new Vector3().fromBufferAttribute(a, k)));
};

describe('a furnished building (#485)', () => {
  it('is the same every time', () => {
    const again = furnish(CABIN, all);
    expect(again.parts.length).toBe(made.parts.length);
    again.parts.forEach((g, i) => {
      expect(g.getAttribute('position').array).toEqual(
        made.parts[i]!.getAttribute('position').array,
      );
    });
  });

  it('has each thing the right side out: of a face only its front is drawn', () => {
    for (const [i, g] of made.parts.entries()) {
      let [right, wrong] = [0, 0];
      for (let t = 0; t < g.getIndex()!.count; t += 3) {
        const [[a, b, c], n] = corners(g, t) as [[Vector3, Vector3, Vector3], Vector3[]];
        const face = b.clone().sub(a).cross(c.clone().sub(a));
        const size = face.length();
        if (size < 1e-7) continue;
        const way = n.reduce((s, q) => s.add(q), new Vector3()).dot(face);
        if (way > 0) right += size;
        else wrong += size;
      }
      // Blades of grass show both their sides, with one normal.
      const grass = made.solids[i]!.kind === 'trim' && wrong > 0 && Math.abs(right - wrong) < right;
      if (!grass) expect(wrong / (right + wrong), made.solids[i]!.id ?? `${i}`).toBeLessThan(0.02);
    }
  });

  it('has round things closed to the outside: one saw into plates and mugs from below', () => {
    let closed = 0;
    for (const [i, g] of made.parts.entries()) {
      // Each piece whose faces share their corners by itself.
      const index = g.getIndex()!;
      const of = Array.from({ length: g.getAttribute('position').count }, (_, k) => k);
      const top = (k: number): number => (of[k] === k ? k : (of[k] = top(of[k]!)));
      for (let t = 0; t < index.count; t += 3)
        for (const k of [1, 2]) of[top(index.getX(t + k))] = top(index.getX(t));
      const pieces = new Map<number, number[]>();
      for (let t = 0; t < index.count; t += 3) {
        const k = top(index.getX(t));
        pieces.set(k, [...(pieces.get(k) ?? []), t]);
      }
      for (const piece of pieces.values()) {
        if (piece.length < 60) continue;
        const faces = piece.map((t) => corners(g, t)[0] as [Vector3, Vector3, Vector3]);
        // Only what is closed has an outside: each of its edges is in two faces.
        const edges = new Map<string, number>();
        for (const f of faces) {
          const name = f.map((p) =>
            p
              .toArray()
              .map((q) => Math.round(q * 1e5))
              .join(),
          );
          if (new Set(name).size < 3) continue;
          for (const k of [0, 1, 2]) {
            const edge = [name[k]!, name[(k + 1) % 3]!].sort().join('/');
            edges.set(edge, (edges.get(edge) ?? 0) + 1);
          }
        }
        if ([...edges.values()].some((n) => n !== 2)) continue;
        closed++;
        const mid = faces.reduce((m, f) => m.add(f[0]), new Vector3()).divideScalar(faces.length);
        const volume = faces.reduce((v, f) => {
          const [a, b, c] = f.map((p) => p.clone().sub(mid)) as [Vector3, Vector3, Vector3];
          return v + a.dot(b.cross(c)) / 6;
        }, 0);
        expect(volume, made.solids[i]!.id ?? `${i}`).toBeGreaterThan(0);
      }
    }
    expect(closed).toBeGreaterThan(15);
  });

  it('keeps all in the room: nothing goes through the floor or stands out of the walls', () => {
    const x = Math.max(...CABIN.walls.flatMap((w) => [w.from[0], w.to[0]]));
    const z = Math.max(...CABIN.walls.flatMap((w) => [w.from[1], w.to[1]]));
    made.solids.forEach((s, i) => {
      if (!s.id) return;
      const g = made.parts[i]!;
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      if (CABIN.yard?.some((f) => f.id === s.id)) {
        // On the ground before its wall, clear of it, and no further out than the doorstep.
        expect(Math.abs(min.y), s.id).toBeLessThan(0.01);
        expect(min.z, s.id).toBeGreaterThan(z + 0.12);
        expect(max.z, s.id).toBeLessThan(z + 0.9);
        return;
      }
      expect(min.y, s.id).toBeGreaterThan(CABIN.floor - 0.01);
      expect(Math.max(max.x, -min.x), s.id).toBeLessThan(x - 0.05);
      expect(Math.max(max.z, -min.z), s.id).toBeLessThan(z - 0.05);
    });
  });

  it('stays within what a building may cost', () => {
    const triangles = made.parts.reduce((n, g) => n + g.getIndex()!.count / 3, 0);
    expect(triangles).toBeLessThan(32_000);
  });

  it('has shade under the legs of things and none where nothing stands', () => {
    const { map, to } = made.rests;
    const { data, width, height } = map.image as {
      data: Uint8Array;
      width: number;
      height: number;
    };
    const at = (x: number, z: number) =>
      data[
        Math.floor((z + to.y) * to.w * height) * width + Math.floor((x + to.x) * to.z * width)
      ]! / 255;
    const table = CABIN.furniture.find((f) => f.id === 'table')!;
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        expect(at(table.x + a * (table.hx - 0.1), table.z + b * (table.hz - 0.09))).toBeLessThan(
          0.45,
        );
    // Under its middle a weaker one, and in the open floor none.
    expect(at(table.x, table.z)).toBeGreaterThan(0.45);
    expect(at(table.x, table.z)).toBeLessThan(0.85);
    expect(at(0, 3.6)).toBeGreaterThan(0.97);
  });

  it('gives each room the light of its own openings', () => {
    const lights = daylight(CABIN);
    CABIN.rooms.forEach((r, i) => {
      expect(lights[i]!.length, r.id).toBeGreaterThan(1);
      for (const l of lights[i]!) {
        expect(Math.abs(l.at[0] - r.x)).toBeLessThan(r.hx + 1e-6);
        expect(Math.abs(l.at[2] - r.z)).toBeLessThan(r.hz + 1e-6);
      }
    });
    // Only the front room has a hole in its roof.
    expect(lights.map((ls) => ls.filter((l) => l.to[1] < 0).length)).toEqual([1, 0, 0]);
  });

  it('has a tight roof, and broken boards only in its hole', () => {
    const span = (g: BufferGeometry) => {
      g.computeBoundingBox();
      return g.boundingBox!;
    };
    const roof = made.solids.flatMap((s, i) => (s.kind === 'roof' ? [span(made.parts[i]!)] : []));
    const [hole] = CABIN.roof.holes!;
    // Every piece that ends beside another goes a hair past its edge, so that no sky shows between.
    for (const x of [hole!.x - hole!.hx, hole!.x + hole!.hx]) {
      const left = roof.filter((b) => b.min.z < 0 && b.max.x > x - 0.01 && b.max.x < x + 0.01);
      const right = roof.filter((b) => b.min.z < 0 && b.min.x > x - 0.01 && b.min.x < x + 0.01);
      // The next hole's two on one side, its own two on the other.
      expect(left.length + right.length).toBe(4);
      for (const b of left) expect(b.max.x).toBeGreaterThan(x + 0.002);
      for (const b of right) expect(b.min.x).toBeLessThan(x - 0.002);
    }
    const ends = made.solids.flatMap((s, i) =>
      s.kind === 'trim' && s.half && s.rafter === undefined ? [made.parts[i]!] : [],
    );
    // With a half of the roof go also the boards along its eaves and the stove's pipe.
    const short = ends
      .map(span)
      .filter((b) => Math.abs((b.min.x + b.max.x) / 2 - hole!.x) < 0.1 && b.max.x < 3);
    expect(short.length).toBe(1);
    const { min, max } = short[0]!;
    expect(min.x).toBeGreaterThan(hole!.x - hole!.hx - 0.03);
    expect(max.x).toBeLessThan(hole!.x + hole!.hx + 0.03);
    expect(min.z).toBeGreaterThan(hole!.z - hole!.hz - 0.01);
    expect(max.z).toBeLessThan(hole!.z + hole!.hz + 0.01);
  });

  it('shows no end of a wall where the next piece goes on from it', () => {
    const jambs = CABIN.walls.flatMap((w) =>
      (w.openings ?? []).flatMap((o) => {
        const k = w.from[0] === w.to[0] ? 2 : 0;
        const mid = w.from[k / 2]! + o.at;
        return [-1, 1].map((e) => ({ k, at: mid + (e * o.w) / 2, line: w.from[1 - k / 2]! }));
      }),
    );
    let ends = 0;
    for (const [i, s] of made.solids.entries()) {
      if (s.kind !== 'wall' && s.kind !== 'inner') continue;
      const g = made.parts[i]!;
      g.computeBoundingBox();
      const size = g.boundingBox!.getSize(new Vector3());
      const k = size.x > size.z ? 0 : 2;
      const line = g.boundingBox!.getCenter(new Vector3()).getComponent(2 - k);
      for (let t = 0; t < g.getIndex()!.count; t += 3) {
        const [[a, b, c], [n]] = corners(g, t) as [[Vector3, Vector3, Vector3], [Vector3]];
        if (Math.abs(n.getComponent(k)) < 0.5) continue;
        if (b.clone().sub(a).cross(c.clone().sub(a)).length() < 1e-6) continue;
        const at = a.getComponent(k);
        if (Math.abs(at) > (k ? 4.3 : 5.05)) continue;
        ends++;
        expect(
          jambs.some(
            (j) => j.k === k && Math.abs(j.at - at) < 0.01 && Math.abs(j.line - line) < 0.01,
          ),
          `${k} ${at} ${line}`,
        ).toBe(true);
      }
    }
    // Two triangles at least to each side of each opening.
    expect(ends).toBeGreaterThanOrEqual(2 * jambs.length);
  });

  it('draws the rafters round the lens up into the boards, bit by bit, and lets them hang again', () => {
    const { solids: all, parts } = furnish(CABIN, solids(CABIN));
    const mesh = new InstancedMesh(mergeGeometries(parts), new MeshBasicMaterial(), 1);
    const house = new Cutaway(CABIN, all, parts, mesh, { x: 0, y: 0, z: 0, yaw: 0 });
    const at = mesh.geometry.getAttribute('position');
    const before = Float32Array.from(at.array);
    const camera = new PerspectiveCamera(60, 0.5, 0.1, 50);
    const rafters = all.flatMap((s, i) => (s.rafter === undefined ? [] : [{ i, x: s.rafter }]));
    expect(rafters.length).toBeGreaterThan(8);
    let n = 0;
    const starts = parts.map(
      (g) => (n += g.getAttribute('position').count) - g.getAttribute('position').count,
    );
    /** How far each hangs under the boards (m). */
    const hangs = () =>
      rafters.map(({ i }) => {
        let most = 0;
        for (let k = 0; k < parts[i]!.getAttribute('position').count; k++)
          most = Math.max(
            most,
            underRoof(CABIN, at.getZ(starts[i]! + k)) - at.getY(starts[i]! + k),
          );
        return most;
      });
    // As upright: right under the roof, along the room.
    const z = -2.7;
    const y = underRoof(CABIN, z) - 0.13;
    let last: number[] | null = null;
    for (let n = 0; n < 200; n++) {
      const x = -4.6 + n * 0.025;
      camera.position.set(x, y, z);
      house.update(camera, { x: x + 1, y: 1.3, z: 0 }, n / 30);
      const now = hangs();
      rafters.forEach((r, k) => {
        if (Math.abs(r.x - x) < 0.4) expect(now[k]).toBeLessThan(0.005);
        if (Math.abs(r.x - x) > 1.7) expect(now[k]).toBeGreaterThan(0.14);
        if (last) expect(Math.abs(now[k]! - last[k]!)).toBeLessThan(0.01);
      });
      last = now;
    }
    // Sideways the camera is lower.
    camera.position.set(0, y - 0.8, z);
    house.update(camera, { x: 1, y: 1.3, z: 0 }, 10);
    expect(at.array).toEqual(before);
  });

  it('draws the lamp up as well before the lens can run into it', () => {
    const { solids: all, parts } = furnish(CABIN, solids(CABIN));
    const mesh = new InstancedMesh(mergeGeometries(parts), new MeshBasicMaterial(), 1);
    const house = new Cutaway(CABIN, all, parts, mesh, { x: 0, y: 0, z: 0, yaw: 0 });
    const i = all.findIndex((s) => s.hangs);
    const [x, z] = all[i]!.hangs!;
    const at = mesh.geometry.getAttribute('position');
    const first = parts.slice(0, i).reduce((n, g) => n + g.getAttribute('position').count, 0);
    const { count } = parts[i]!.getAttribute('position');
    const low = () => Math.min(...Array.from({ length: count }, (_, k) => at.getY(first + k)));
    const end = low();
    const camera = new PerspectiveCamera(60, 0.5, 0.1, 50);
    let last = end;
    for (let n = 0; n <= 100; n++) {
      const off = 2.5 - n * 0.025;
      camera.position.set(x, end + 0.2, z + off);
      house.update(camera, { x, y: 1.3, z: z - 1 }, n / 30);
      if (off > 1.9) expect(low()).toBe(end);
      if (off < 0.75) expect(low()).toBeGreaterThan(underRoof(CABIN, 0) - 0.1);
      expect(Math.abs(low() - last)).toBeLessThan(0.05);
      last = low();
    }
  });

  it('keeps what hangs on a wall across when a wall in the middle of the house is out of it', () => {
    const { solids: all } = furnish(CABIN, solids(CABIN));
    const sight = new Sight(CABIN, all);
    const bedroom = CABIN.rooms.findIndex((r) => r.id === 'bedroom');
    const { past, drawn } = sight.view(
      bedroom,
      { x: 3.9, y: 1.3, z: 1.2 },
      { x: 1.6, y: 3, z: -0.35 },
    );
    expect([...past]).toEqual(['z-']);
    const east = all.flatMap((s, i) =>
      s.wall?.[0] === 'x' && s.wall[1] === 5 && !s.out ? [drawn[i]] : [],
    );
    expect(east.length).toBeGreaterThan(1);
    // The picture, the boards and the shelf; what is fixed to it in the store is out with that room.
    expect(east.some((d) => d)).toBe(true);
  });

  it('draws nothing on the outside of its walls for who is in it, and all of it for who is not', () => {
    const { solids: all } = furnish(CABIN, solids(CABIN));
    const sight = new Sight(CABIN, all);
    const outside = all.flatMap((s, i) => (s.out ? [i] : []));
    // Two door leaves, a lamp, ivy and the boards at the corners.
    expect(outside.length).toBeGreaterThan(10);
    const eye = { x: -2.5, y: 2.8, z: -2.8 };
    const within = sight.view(2, { x: 1.2, y: 1.3, z: -3.1 }, eye).drawn;
    for (const i of outside) expect(within[i]).toBe(false);
    const without = sight.view(-1, { x: -1.4, y: 1.3, z: 8 }, { x: -1.4, y: 3, z: 11 }).drawn;
    for (const i of outside) expect(without[i]).toBe(true);
  });

  it('shows in a room no rafter of the next one whose wall is out of the picture', () => {
    const { solids: all } = furnish(CABIN, solids(CABIN));
    const sight = new Sight(CABIN, all);
    const store = CABIN.rooms.findIndex((r) => r.id === 'store');
    const { past, drawn } = sight.view(
      store,
      { x: 1.2, y: 1.3, z: -2.7 },
      { x: -2, y: 3.3, z: -2.7 },
    );
    expect([...past]).toEqual(['x-']);
    const shown = all.filter((s, i) => s.rafter !== undefined && drawn[i]);
    expect(shown.length).toBeGreaterThan(2);
    for (const s of shown) expect(s.rafter).toBeGreaterThan(0.8);
  });
});
