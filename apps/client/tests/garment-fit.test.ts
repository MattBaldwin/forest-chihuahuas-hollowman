/**
 * The trouser top stays under the shirt in motion (#260), on the real bodies as the client plays
 * them: it is tucked in the bind pose by the asset build, and must not poke out when a pose bends.
 */
import { type Object3D, type SkinnedMesh, Triangle, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import type { LocomotionInput } from '../src/characters/locomotion';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

const STATES: Record<string, LocomotionInput> = {
  idle: { mode: 'IDLE', speed: 0, vy: 0 },
  walk: { mode: 'WALK', speed: 1.5, vy: 0 },
  run: { mode: 'SPRINT', speed: 6.4, vy: 0 },
  crouch: { mode: 'CROUCH', speed: 0, vy: 0 },
  sneak: { mode: 'CROUCH', speed: 1.2, vy: 0 },
};
/** How far the trousers may stand proud of the shirt (metres). */
const PROUD = 0.003;

function garment(root: Object3D, material: string): SkinnedMesh {
  let found: SkinnedMesh | undefined;
  root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (mesh.isSkinnedMesh && (mesh.material as { name: string }).name === material) found = mesh;
  });
  if (!found) throw new Error(`No ${material}`);
  return found;
}

const posed = (mesh: SkinnedMesh): Vector3[] => {
  mesh.skeleton.update();
  return Array.from({ length: mesh.geometry.getAttribute('position').count }, (_, i) =>
    mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld),
  );
};

/** How far `p` lies outside the shirt, straight out from the nearest cloth (metres; 0 if under). */
function proud(p: Vector3, shirt: readonly Triangle[]): number {
  const c = new Vector3();
  const n = new Vector3();
  let near = Infinity;
  let out = 0;
  for (const t of shirt) {
    const d = t.closestPointToPoint(p, c).distanceTo(p);
    if (d >= near) continue;
    near = d;
    // Off the hem's edge the nearest point is not straight below: that is not poking through.
    const along = t.getNormal(n).dot(c.subVectors(p, c));
    out = along > 0.9 * d ? along : 0;
  }
  return out;
}

describe.each(BODY_FRAMES)('%s body', (frame) => {
  it('keeps the trousers under the shirt standing, moving and crouching', async () => {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
    view.root.updateMatrixWorld(true);
    const [top, bottom] = [garment(view.root, 'Top'), garment(view.root, 'Bottom')];
    const rest = posed(bottom);
    const hem = Math.min(...posed(top).map((p) => p.y));
    const covered = rest.flatMap((p, i) => (p.y > hem + 0.005 ? [i] : []));
    expect(covered.length).toBeGreaterThan(10);
    // The masculine shirt is closed underneath: passing down through that lid is not showing.
    const flat = posed(top);
    const all = [...top.geometry.index!.array];
    const index = all.filter((_, i) => {
      const t = i - (i % 3);
      const [a, b, c] = [flat[all[t]!]!, flat[all[t + 1]!]!, flat[all[t + 2]!]!];
      return new Triangle(a, b, c).getNormal(new Vector3()).y > -0.6;
    });
    const worst: Record<string, number> = {};
    for (const [state, input] of Object.entries(STATES)) {
      let most = 0;
      for (let i = 0; i < 100; i++) {
        view.update(input, 1 / 60);
        if (i < 40 || i % 10) continue;
        view.root.updateMatrixWorld(true);
        const cloth = posed(top);
        const shirt: Triangle[] = [];
        for (let t = 0; t < index.length; t += 3)
          shirt.push(new Triangle(cloth[index[t]!], cloth[index[t + 1]!], cloth[index[t + 2]!]));
        const legs = posed(bottom);
        for (const v of covered) most = Math.max(most, proud(legs[v]!, shirt));
      }
      worst[state] = Math.round(most * 1e4) / 1e4;
    }
    for (const [state, d] of Object.entries(worst)) expect(d, state).toBeLessThan(PROUD);
  });
});
