import {
  type BufferAttribute,
  BoxGeometry,
  type InstancedMesh,
  type InterleavedBuffer,
  type InterleavedBufferAttribute,
  Matrix4,
  MeshBasicMaterial,
  PerspectiveCamera,
} from 'three';
import { createRng } from '@fch/shared';
import { expect, it } from 'vitest';
import { Scatter, SENDS } from '../src/scenes/look-trial/scatter';

type List = BufferAttribute | InterleavedBuffer;
/** What a mesh's lists are, whether it keeps places and tints together or apart. */
const listsOf = (m: InstancedMesh): List[] => {
  const { data } = m.instanceMatrix as unknown as Partial<InterleavedBufferAttribute>;
  const swap = m.geometry.getAttribute('aSwap') as BufferAttribute | undefined;
  return [...(data ? [data] : [m.instanceMatrix, m.instanceColor!]), ...(swap ? [swap] : [])];
};

/** The graphics card: it has only what was sent, and takes it whenever a list is drawn. */
class Card {
  private readonly has = new Map<List, { data: Float32Array; version: number }>();
  sent = 0;
  calls = 0;
  /** Lists it was given for the first time, which are always sent whole. */
  created = 0;
  draw(m: InstancedMesh): void {
    for (const a of listsOf(m)) {
      const array = a.array as Float32Array;
      const mine = this.has.get(a);
      if (!mine) {
        this.has.set(a, { data: array.slice(), version: a.version });
        this.created++;
      } else if (mine.version !== a.version) {
        expect(a.updateRanges.length).toBeGreaterThan(0);
        for (const { start, count } of a.updateRanges) {
          mine.data.set(array.subarray(start, start + count), start);
          this.sent += count * 4;
          this.calls++;
        }
        a.clearUpdateRanges();
        mine.version = a.version;
      }
      const n = m.count * ('stride' in a ? a.stride : a.itemSize);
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

it('put somewhere else, sends it over a few pictures and not all at once', () => {
  const n = 4000;
  const box = new BoxGeometry(0.2, 1, 0.2);
  /** Twelve kinds of plant in a wood, and what `z` metres along it is listed and sent. */
  const wood = () => {
    const rng = createRng('sends/far');
    const scatter = new Scatter(1, 30);
    for (let kind = 0; kind < 12; kind++) {
      const matrices = new Float32Array(n * 16);
      for (let i = 0; i < n; i++)
        new Matrix4()
          .makeTranslation(rng.float(-40, 40), 0, rng.float(-160, 20))
          .toArray(matrices, i * 16);
      scatter.add({
        material: new MeshBasicMaterial(),
        levels: [{ geometry: box, until: 8 + 5 * kind }],
        casters: [{ geometry: box, material: new MeshBasicMaterial() }],
        matrices,
        colors: new Float32Array(n * 3).fill(1),
        cell: 3,
        reach: 1,
      });
    }
    const meshes = scatter.root.children as InstancedMesh[];
    const camera = new PerspectiveCamera(60, 1, 0.1, 200);
    const card = new Card();
    const frame = (z: number, now: number) => {
      camera.position.set(0, 1.6, z);
      camera.updateMatrixWorld();
      scatter.update(camera, now);
      const [sent, calls] = [card.sent, card.calls];
      for (const m of meshes) card.draw(m);
      return { sent: card.sent - sent, calls: card.calls - calls };
    };
    const listed = () =>
      meshes.map((m) => {
        const all = (m.userData.casting as number | undefined) ?? m.count;
        return Array.from({ length: all }, (_, k) => m.instanceMatrix.getComponent(k, 14));
      });
    return { scatter, frame, listed };
  };
  const walker = wood();
  // Behind the loading screen everything goes at once.
  walker.frame(10, 0);
  expect(walker.scatter.owed).toBe(0);
  let now = 0;
  for (const z of [-60, 8, -100]) {
    let pictures = 0;
    do {
      const { sent, calls } = walker.frame(z, ++now / 30);
      pictures++;
      // The last list of a picture may go over.
      expect(sent).toBeLessThan(SENDS.bytes + n * 19 * 4);
      expect(calls).toBeLessThanOrEqual(SENDS.lists + 2);
    } while (walker.scatter.owed && pictures < 30);
    expect(pictures).toBeGreaterThan(1);
    expect(pictures).toBeLessThan(15);
    // And then nothing is missing: all is as for someone who has only just come.
    const guest = wood();
    guest.frame(z, 0);
    expect(walker.listed()).toEqual(guest.listed());
  }
});

/** A crop of 500 things, somewhere in front of a camera at the origin. */
function thicket(name: string) {
  const rng = createRng(name);
  const n = 500;
  const matrices = new Float32Array(n * 16);
  for (let i = 0; i < n; i++)
    new Matrix4()
      .makeTranslation(rng.float(-10, 10), 0, rng.float(-60, -2))
      .toArray(matrices, i * 16);
  const material = new MeshBasicMaterial();
  material.userData.whole = () => material;
  return {
    material,
    levels: [8, 20, 60].map((until) => ({ geometry: new BoxGeometry(0.2, 1, 0.2), until })),
    matrices,
    colors: Float32Array.from({ length: n * 3 }, () => rng.next()),
    cell: 3,
    reach: 1,
  };
}

it('has all that is near in its lists before the first picture, and owes nothing after it', () => {
  const scatter = new Scatter(1, 0);
  for (let kind = 0; kind < 30; kind++) scatter.add(thicket(`sends/start${kind}`));
  const camera = new PerspectiveCamera(60, 1, 0.1, 200);
  camera.position.set(0, 1.6, 0);
  camera.updateMatrixWorld();
  scatter.update(camera, 0);
  const meshes = scatter.root.children as InstancedMesh[];
  // The warm-up sends every list whole, also the empty and hidden ones, just as it stands now.
  const card = new Card();
  for (const m of meshes) card.draw(m);
  expect(card.created).toBe(meshes.length * 2);
  expect(meshes.reduce((sum, m) => sum + m.count, 0)).toBeGreaterThan(3000);
  for (let i = 1; i < 5; i++) {
    scatter.update(camera, i / 30);
    for (const m of meshes) card.draw(m);
  }
  expect([scatter.owed, card.sent]).toEqual([0, 0]);
});

it('gives a tree that fades the place and the tint its list has', () => {
  const scatter = new Scatter(1, 0);
  scatter.add(thicket('sends/fades'));
  const camera = new PerspectiveCamera(60, 1, 0.1, 200);
  camera.position.set(0, 1.6, 0);
  camera.updateMatrixWorld();
  scatter.update(camera, 0);
  let compared = 0;
  for (const m of scatter.root.children as InstancedMesh[])
    for (let k = 0; k < m.count; k += 7) {
      const part = (a: InstancedMesh['instanceMatrix'], size: number) =>
        Array.from({ length: size }, (_, i) => a.getComponent(k, i));
      const place = part(m.instanceMatrix, 16);
      const found = scatter
        .standing(place[12]!, place[14]!)
        .find((t) => t.matrix[12] === place[12] && t.matrix[14] === place[14])!;
      expect([...found.matrix]).toEqual(place);
      expect([...found.color]).toEqual(part(m.instanceColor!, 3));
      compared++;
    }
  expect(compared).toBeGreaterThan(20);
});
