/**
 * The trousers cover the shoes' collars however the foot bends (#262): on the shipped bodies the
 * ankle used to show, by four centimetres standing still and more in a stride.
 */
import { type Object3D, type SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { BodyFrame } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import type { LocomotionInput } from '../src/characters/locomotion';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

const GAITS: Record<string, LocomotionInput> = {
  idle: { mode: 'WALK', speed: 0, vy: 0 },
  walk: { mode: 'WALK', speed: 2, vy: 0 },
  jog: { mode: 'WALK', speed: 3.6, vy: 0 },
  run: { mode: 'WALK', speed: 5, vy: 0 },
  sprint: { mode: 'SPRINT', speed: 7, vy: 0 },
  back: { mode: 'WALK', speed: 1.4, vy: 0, heading: Math.PI },
  strafe: { mode: 'WALK', speed: 1.4, vy: 0, heading: Math.PI / 2 },
  crouch: { mode: 'CROUCH', speed: 0, vy: 0 },
  sneak: { mode: 'CROUCH', speed: 1.7, vy: 0 },
};

/** The parts of the drawn mesh with a material, whatever three.js split them into. */
function part(root: Object3D, material: string): SkinnedMesh {
  let found: SkinnedMesh | undefined;
  root.traverse((o) => {
    const m = o as SkinnedMesh;
    if (m.isSkinnedMesh && (m.material as { name: string }).name === material) found = m;
  });
  if (!found) throw new Error(`No ${material}`);
  return found;
}

const vertices = (mesh: SkinnedMesh): Vector3[] =>
  Array.from({ length: mesh.geometry.getAttribute('position').count }, (_, i) =>
    mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld),
  );
const flat = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);
const closest = (ids: number[], cost: (i: number) => number) =>
  ids.reduce((best, i) => (cost(i) < cost(best) ? i : best));

/** The vertices on a mesh's open edges. */
function rim(mesh: SkinnedMesh, at: Vector3[]): number[] {
  const index = mesh.geometry.index!;
  const key = (i: number) =>
    at[i]!.toArray()
      .map((v) => Math.round(v * 1e4))
      .join();
  const open = new Map<string, number[]>();
  for (let t = 0; t < index.count; t++) {
    const a = index.getX(t);
    const b = index.getX(t % 3 === 2 ? t - 2 : t + 1);
    if (!open.delete(`${key(b)}|${key(a)}`)) open.set(`${key(a)}|${key(b)}`, [a, b]);
  }
  return [...new Set([...open.values()].flat())];
}

describe.each<BodyFrame>(['MASCULINE', 'FEMININE'])('%s shoes', (frame) => {
  it('stay under the trousers in every gait', async () => {
    const rig = await loadRealRig(frame);
    // Standing in the bind pose: which vertices are the collar, the hem, and the cuff above it.
    const rest = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
    rest.root.updateMatrixWorld(true);
    const [shoe, cloth] = ['Shoes', 'Bottom'].map((m) => vertices(part(rest.root, m))) as [
      Vector3[],
      Vector3[],
    ];
    const shoeRim = rim(part(rest.root, 'Shoes'), shoe);
    rest.dispose();
    // The leather is also open where it meets the sole, the toe cap and the heel, lower down.
    const collar = shoeRim.filter((i) => shoe[i]!.y > 0.09);
    expect(collar.length).toBeGreaterThanOrEqual(36);
    const pairs = collar.map((c) => {
      const p = shoe[c]!;
      const leg = cloth.flatMap((q, i) => (q.x * p.x > 0 && q.y < 0.16 ? [i] : []));
      const hem = closest(leg, (i) => flat(cloth[i]!, p) + cloth[i]!.y);
      const cuff = closest(
        leg.filter((i) => cloth[i]!.y > cloth[hem]!.y + 0.04),
        (i) => flat(cloth[i]!, cloth[hem]!),
      );
      return { c, hem, cuff };
    });

    for (const [name, input] of Object.entries(GAITS)) {
      const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
      const [shoes, trousers] = [part(view.root, 'Shoes'), part(view.root, 'Bottom')];
      let worst = Infinity;
      const [c, h, u] = [new Vector3(), new Vector3(), new Vector3()];
      const put = (mesh: SkinnedMesh, i: number, out: Vector3) =>
        mesh.getVertexPosition(i, out).applyMatrix4(mesh.matrixWorld);
      for (let i = 0; i < 120; i++) {
        view.update(input, 1 / 60);
        if (i < 40 || i % 2) continue;
        view.root.updateMatrixWorld(true);
        for (const p of pairs) {
          put(shoes, p.c, c);
          put(trousers, p.hem, h);
          // Up the trouser leg, as it bends: how far the collar reaches in past the hem.
          put(trousers, p.cuff, u).sub(h).normalize();
          worst = Math.min(worst, c.sub(h).dot(u));
        }
      }
      view.dispose();
      expect(worst, `${name}: hem over collar (m)`).toBeGreaterThan(0.005);
    }
  }, 60_000);
});
