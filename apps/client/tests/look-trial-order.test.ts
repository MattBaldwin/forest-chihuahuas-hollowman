import {
  BoxGeometry,
  type InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PerspectiveCamera,
} from 'three';
import { expect, it } from 'vitest';
import { nearFirst } from '../src/scenes/look-trial/flag';
import { LAST, Scatter } from '../src/scenes/look-trial/scatter';

const wood = (nearFirst: boolean) => {
  const spots: [number, number][] = [];
  for (let x = -40; x < 40; x += 2.5) for (let z = -70; z < 10; z += 2.5) spots.push([x, z]);
  const matrices = new Float32Array(spots.length * 16);
  spots.forEach(([x, z], i) => new Matrix4().makeTranslation(x, 0, z).toArray(matrices, i * 16));
  const scatter = new Scatter(1, 0);
  scatter.drawNearFirst(nearFirst);
  const box = () => new BoxGeometry(0.4, 3, 0.4);
  // Three crops more than are put in order in one picture.
  for (let i = 0; i < 6; i++)
    scatter.add({
      material: new MeshBasicMaterial(),
      levels: [
        { geometry: box(), until: 15 },
        { geometry: box(), until: 80 },
      ],
      matrices,
      colors: new Float32Array(spots.length * 3),
      cell: 3,
      reach: 1,
    });
  const camera = new PerspectiveCamera(60, 1, 0.1, 200);
  const meshes = scatter.root.children as InstancedMesh[];
  const look = (z: number, now: number) => {
    camera.position.set(0, 1.6, z);
    camera.updateMatrixWorld();
    scatter.update(camera, now);
  };
  const spotsOf = (m: InstancedMesh) =>
    Array.from({ length: m.count }, (_, i) => {
      const a = m.instanceMatrix;
      return [a.getComponent(i, 12), a.getComponent(i, 14)] as const;
    });
  return { look, meshes, spotsOf, scatter };
};
/** How far each next one may be nearer than the one before: they are in order cell by cell. */
const CELL = 2 * Math.hypot(3, 3);

it('is only asked for with ?order=near', () => {
  expect([nearFirst('?order=near'), nearFirst('?look=trial')]).toEqual([true, false]);
});

it('lists the same plants, the nearest first, also after a walk', () => {
  const [plain, near] = [wood(false), wood(true)];
  for (let i = 0; i <= 60; i++) for (const w of [plain, near]) w.look(8 - i * 0.2, 10 + i / 30);
  for (let i = 0; i < 40; i++) for (const w of [plain, near]) w.look(-4 - i * 1e-3, 12 + i / 30);
  near.meshes.forEach((m, i) => {
    const [mine, theirs] = [near.spotsOf(m), plain.spotsOf(plain.meshes[i]!)];
    expect(mine.length).toBeGreaterThan(20);
    expect(mine.map(String).sort()).toEqual(theirs.map(String).sort());
    let far = 0;
    for (const [x, z] of mine) {
      const d = Math.hypot(x, z + 4);
      expect(d).toBeGreaterThan(far - CELL);
      far = Math.max(far, d);
    }
  });
});

it('draws the models used close by before those used far off, and both before the ground', () => {
  const { look, meshes } = wood(true);
  look(0, 1);
  for (let i = 0; i < meshes.length; i += 2)
    expect(meshes[i]!.renderOrder).toBeLessThan(meshes[i + 1]!.renderOrder);
  expect(Math.max(...meshes.map((m) => m.renderOrder))).toBeLessThan(LAST);
  const plain = wood(false);
  plain.look(0, 1);
  expect(plain.meshes.every((m) => m.renderOrder === 0)).toBe(true);
});

it('can be switched while standing still', () => {
  const [plain, near] = [wood(false), wood(true)];
  const lists = (w: typeof plain) => w.meshes.map((m) => w.spotsOf(m).map(String));
  plain.look(0, 1);
  near.look(0, 1);
  const [was, sorted] = [lists(plain), lists(near)];
  expect(was).not.toEqual(sorted);
  plain.scatter.drawNearFirst(true);
  near.scatter.drawNearFirst(false);
  plain.look(0, 1.1);
  near.look(0, 1.1);
  expect(lists(plain)).toEqual(sorted);
  expect(lists(near)).toEqual(was);
  expect(near.meshes.every((m) => m.renderOrder === 0)).toBe(true);
});
