import { BoxGeometry, Matrix4, MeshBasicMaterial, PerspectiveCamera } from 'three';
import { expect, it } from 'vitest';
import { Scatter } from '../src/scenes/look-trial/scatter';
import { thinCover } from '../src/scenes/look-trial/flag';
import { grown, kept, rankAt, THIN } from '../src/scenes/look-trial/thinning';

/** Tufts every 40 cm on a field. */
const field = (thins: boolean) => {
  const spots: [number, number][] = [];
  for (let x = -20; x < 20; x += 0.4) for (let z = -60; z < 4; z += 0.4) spots.push([x, z]);
  const matrices = new Float32Array(spots.length * 16);
  spots.forEach(([x, z], i) => new Matrix4().makeTranslation(x, 0, z).toArray(matrices, i * 16));
  const scatter = new Scatter(1, 0);
  scatter.add({
    material: new MeshBasicMaterial(),
    levels: [{ geometry: new BoxGeometry(0.1, 0.1, 0.1), until: 80 }],
    matrices,
    colors: new Float32Array(spots.length * 3),
    cell: 3,
    reach: 0.2,
    thins,
  });
  const mesh = scatter.root.children[0] as unknown as {
    count: number;
    instanceMatrix: { array: Float32Array };
  };
  const at = (z: number) => {
    const camera = new PerspectiveCamera(60, 1, 0.1, 200);
    camera.position.set(0, 1.6, z);
    camera.updateMatrixWorld();
    scatter.update(camera, z + 100);
    const m = mesh.instanceMatrix.array;
    return new Map(
      Array.from({ length: mesh.count }, (_, i) => {
        const [x, z] = [m[i * 16 + 12]!, m[i * 16 + 14]!];
        return [`${x},${z}`, { x, z }];
      }),
    );
  };
  return { at };
};

it('is only asked for with ?thin=1', () => {
  expect([thinCover('?look=trial&thin=1'), thinCover('?look=trial')]).toEqual([true, false]);
});

it('keeps every plant near, about a third far off, and never lets one appear at once', () => {
  let shows = 0;
  for (let i = 0; i < 500; i++) {
    const rank = rankAt(i * 0.37, i * 0.91);
    expect(grown(rank, THIN.from)).toBe(1);
    shows += grown(rank, THIN.to + 5) / 500;
    // At a run (6 m/s) it takes at least a fifth of a second to come up: never a jump.
    for (let d = THIN.from; d < THIN.to; d += 0.1)
      expect(Math.abs(grown(rank, d + 0.1) - grown(rank, d))).toBeLessThan(0.08);
  }
  expect(shows).toBeGreaterThan(0.25);
  expect(shows).toBeLessThan(0.45);
  expect(kept(0)).toBeGreaterThan(1);
});

it('leaves out only plants that have shrunk to nothing', () => {
  const [all, thin] = [field(false), field(true)];
  for (const z of [0, -0.7, -1.9, -8]) {
    const [every, some] = [all.at(z), thin.at(z)];
    expect(some.size).toBeLessThan(0.75 * every.size);
    for (const [spot, { x, z: there }] of every)
      if (!some.has(spot)) expect(grown(rankAt(x, there), Math.hypot(x, there - z))).toBe(0);
  }
});
