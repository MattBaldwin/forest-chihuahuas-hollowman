import {
  type BufferAttribute,
  BoxGeometry,
  type InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  PerspectiveCamera,
} from 'three';
import { createRng } from '@fch/shared';
import { expect, it } from 'vitest';
import { Scatter } from '../src/scenes/look-trial/scatter';

/** The graphics card: it has only what was sent, and takes it whenever a list is drawn. */
class Card {
  private readonly has = new Map<BufferAttribute, { data: Float32Array; version: number }>();
  sent = 0;
  draw(m: InstancedMesh): void {
    for (const a of [
      m.instanceMatrix,
      m.instanceColor!,
      m.geometry.getAttribute('aSwap') as BufferAttribute,
    ]) {
      const array = a.array as Float32Array;
      const mine = this.has.get(a);
      if (!mine) this.has.set(a, { data: array.slice(), version: a.version });
      else if (mine.version !== a.version) {
        expect(a.updateRanges.length).toBeGreaterThan(0);
        for (const { start, count } of a.updateRanges) {
          mine.data.set(array.subarray(start, start + count), start);
          this.sent += count * 4;
        }
        a.clearUpdateRanges();
        mine.version = a.version;
      }
      const n = m.count * a.itemSize;
      expect(this.has.get(a)!.data.subarray(0, n)).toEqual(array.subarray(0, n));
    }
  }
}

it.each([false, true])('sends only what changed, and never too little (near first: %s)', (near) => {
  const rng = createRng('sends');
  const n = 3000;
  const matrices = new Float32Array(n * 16);
  for (let i = 0; i < n; i++)
    new Matrix4()
      .makeTranslation(rng.float(-40, 40), 0, rng.float(-60, 20))
      .toArray(matrices, i * 16);
  const scatter = new Scatter(1, 0);
  scatter.add({
    material: new MeshBasicMaterial(),
    levels: [8, 20, 60].map((until) => ({ geometry: new BoxGeometry(0.2, 1, 0.2), until })),
    matrices,
    colors: Float32Array.from({ length: n * 3 }, () => rng.next()),
    cell: 3,
    reach: 1,
  });
  scatter.drawNearFirst(near);
  const card = new Card();
  const camera = new PerspectiveCamera(60, 1, 0.1, 200);
  let whole = 0;
  for (let i = 0; i < 400; i++) {
    camera.position.set(Math.sin(i * 0.01) * 4, 1.6, 8 - i * 0.08);
    camera.rotation.set(0, i < 200 ? 0 : Math.sin(i * 0.013) * 1.2, 0);
    camera.updateMatrixWorld();
    scatter.update(camera, i / 30);
    // Straight on, most of what is in view stays where it was in its list.
    if (i === 200) expect(card.sent).toBeLessThan(0.4 * whole);
    for (const m of scatter.root.children as InstancedMesh[]) {
      // Now and then a list is not drawn: what it missed has to come with the next.
      if (!m.visible || rng.next() < 0.2) continue;
      card.draw(m);
      whole += m.count * 80;
    }
  }
  expect(card.sent).toBeGreaterThan(0);
});
