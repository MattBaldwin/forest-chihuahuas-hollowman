import {
  type AnimationMixer,
  Frustum,
  Matrix4,
  OrthographicCamera,
  SkinnedMesh,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { fightStage } from './fixtures/fight-stage';
import { loadRealRig } from './fixtures/real-rig';

/*
 * A body is in the picture or it is not (#310): in the reviewed films a Hollowed's body, arms and
 * clothes went for four frames in the middle of its lunge, at the edge of the picture, and only its
 * hair was left. three judges a skinned part by a sphere measured once, in its first pose.
 */
const EVERY = 23;

function parts(view: CharacterView): SkinnedMesh[] {
  const out: SkinnedMesh[] = [];
  view.root.traverse((o) => {
    if (o instanceof SkinnedMesh) out.push(o);
  });
  return out;
}

const v = new Vector3();
/** How far skin gets out of the sphere its part is judged by (m; below 0: it is all inside). */
function outside(meshes: readonly SkinnedMesh[]): number {
  let most = -Infinity;
  for (const mesh of meshes) {
    // As three's culling does it.
    if (mesh.boundingSphere === null) mesh.computeBoundingSphere();
    const sphere = mesh.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i < mesh.geometry.attributes.position!.count; i += EVERY) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
      most = Math.max(most, v.distanceTo(sphere.center) - sphere.radius);
    }
  }
  return most;
}

/** The parts a picture ending at height `y` (m) would leave out. */
function culled(meshes: readonly SkinnedMesh[], y: number): number {
  const camera = new OrthographicCamera(-50, 50, y + 50, y, -50, 50);
  camera.updateMatrixWorld();
  const frustum = new Frustum().setFromProjectionMatrix(
    new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  return meshes.filter((m) => !frustum.intersectsObject(m)).length;
}

describe.each(BODY_FRAMES)('what is seen of a %s body', (frame) => {
  it('is judged by one sphere that holds it in every clip', async () => {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    const meshes = parts(view);
    view.root.position.set(3, 0.5, -2);
    view.root.scale.setScalar(0.8);
    view.root.updateMatrixWorld(true);
    outside(meshes);
    expect(meshes.length).toBeGreaterThan(3);
    const mixer = view as unknown as {
      mixer: AnimationMixer;
      sphere: { update(): void } | null;
    };
    const clips = [...Object.values(rig.clips), ...Object.values(rig.combatClips ?? {})];
    for (const clip of clips) {
      mixer.mixer.stopAllAction();
      const action = mixer.mixer.clipAction(clip).reset().setEffectiveWeight(1).play();
      action.enabled = true;
      for (let i = 0; i < 8; i++) {
        mixer.mixer.setTime((clip.duration * i) / 8);
        mixer.sphere?.update();
        view.root.updateMatrixWorld(true);
        for (const m of meshes) m.skeleton.update();
        expect.soft(outside(meshes), `${clip.name} ${i}/8`).toBeLessThan(0);
        for (let y = -0.5; y < 3; y += 0.25)
          expect([0, meshes.length], `${clip.name} ${i}/8, ${y} m`).toContain(culled(meshes, y));
      }
    }
    view.dispose();
  });
});

it('and holds everyone in a fight, blows and lunges and all', async () => {
  const stage = await fightStage({ foe: 'enemy.hollowed', foes: [{ ahead: 2.4, right: 0.3 }] });
  let most = -Infinity;
  let blows = 0;
  for (let f = 0; f < 150; f++) {
    stage.input.touchAction('attackLight', f % 14 < 2);
    stage.step();
    for (const s of stage.seen()) {
      if (s.view.character!.swinging) blows++;
      const d = outside(parts(s.view.character!));
      if (d > most) most = d;
    }
  }
  stage.dispose();
  expect(blows).toBeGreaterThan(60);
  expect(most).toBeLessThan(0);
});
