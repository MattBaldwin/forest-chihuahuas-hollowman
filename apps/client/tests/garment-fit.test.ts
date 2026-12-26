/**
 * The trouser top stays under the shirt in motion (#260), on the real bodies as the client plays
 * them: it is tucked in the bind pose by the asset build, and must not poke out when a pose bends.
 */
import { type Object3D, type SkinnedMesh, Triangle, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import type { LocomotionInput } from '../src/characters/locomotion';
import { DODGE_TRAVEL } from '../src/characters/dodge-travel';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

const still = { mode: 'IDLE', speed: 0, vy: 0 } as const;
/** Every movement and combat clip a player can play (a revive blends from `down` to standing). */
const STATES: Record<
  string,
  { input: LocomotionInput; after?: LocomotionInput; hit?: 'LIGHT' | 'HEAVY' }
> = {
  idle: { input: still },
  walk: { input: { mode: 'WALK', speed: 1.5, vy: 0 } },
  jog: { input: { mode: 'WALK', speed: 3.6, vy: 0 } },
  run: { input: { mode: 'SPRINT', speed: 6.4, vy: 0 } },
  sidestep: { input: { mode: 'WALK', speed: 1.25, vy: 0, heading: Math.PI / 2 } },
  backpedal: { input: { mode: 'WALK', speed: 1.3, vy: 0, heading: Math.PI } },
  crouch: { input: { mode: 'CROUCH', speed: 0, vy: 0 } },
  sneak: { input: { mode: 'CROUCH', speed: 1.2, vy: 0 } },
  jump: { input: { mode: 'AIRBORNE', speed: 2, vy: 3 } },
  fall: { input: { mode: 'AIRBORNE', speed: 2, vy: -3 } },
  lightAttack: { input: { ...still, action: 'LIGHT_ATTACK' } },
  heavyAttack: { input: { ...still, action: 'HEAVY_ATTACK' } },
  block: { input: { ...still, action: 'BLOCK' } },
  dodge: { input: { ...still, action: 'DODGE' } },
  stagger: { input: { ...still, action: 'STAGGER' } },
  // Struck from the front, turned by the blow; the heavy one makes it stumble.
  struck: { input: still, hit: 'LIGHT' },
  stumble: { input: still, hit: 'HEAVY' },
  down: { input: { ...still, action: 'DEFEATED' }, after: still },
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
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    view.dodgeTravel = DODGE_TRAVEL;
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
    for (const [state, { input, after, hit }] of Object.entries(STATES)) {
      let most = 0;
      // From standing each time, so a clip that plays once starts at its beginning.
      for (let i = 0; i < 60; i++) view.update(still, 1 / 60);
      const before = view.boneWorldPosition('Head', new Vector3())!;
      if (hit) view.struck(0.4, 1, 1, 1);
      if (hit === 'HEAVY') view.stumble();
      for (let i = 0; i < 150; i++) {
        view.update(after && i >= 120 ? after : input, 1 / 60);
        // A dodge is the legs' and spine's own (`dodge-step.ts`), like a stagger.
        if (i === 10 && input.action && input.action !== 'DODGE')
          expect(view.combatLayer.weight, `${state} plays`).toBeGreaterThan(0.5);
        if (i % 5) continue;
        view.root.updateMatrixWorld(true);
        if (i === 5 && (hit || input.action === 'DODGE')) {
          const head = view.boneWorldPosition('Head', new Vector3())!;
          expect(head.distanceTo(before), `${state} plays`).toBeGreaterThan(0.01);
        }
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
