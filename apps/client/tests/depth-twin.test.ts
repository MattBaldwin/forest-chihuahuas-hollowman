import type { SkinnedMesh } from 'three';
import { expect, it, vi } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/*
 * A faded body draws its depth first, from a twin on the same geometry. A body that picks its level
 * of detail as it is drawn has to pick the twin's too: drawn coarse under a fine one, the twin hid
 * whole triangles of it, and one saw torn cloth and the inside of a head (#372).
 */
it('a faded body and its depth are drawn at the same level of detail', async () => {
  const rig = await loadRealRig('FEMININE');
  const view = new CharacterView(PLAYER_RIGS.FEMININE, rig.source, rig.clips);
  const bodies: SkinnedMesh[] = [];
  view.root.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.visible) bodies.push(mesh);
  });
  const picks = vi.fn();
  for (const mesh of bodies) {
    mesh.onBeforeRender = function (this: SkinnedMesh) {
      picks(this);
    };
  }
  view.setOpacity(0.5);
  let twins = 0;
  view.root.traverse((o) => {
    if (o.userData.fchDepthTwin !== true) return;
    const twin = o as SkinnedMesh;
    // The skinned bodies (the rigid parts riding their bones have twins too since #397, and no
    // level of detail of their own).
    const body = bodies.find((b) => `${b.name}_depth` === twin.name);
    if (!body) return;
    twins++;
    (twin.onBeforeRender as () => void)();
    expect(picks).toHaveBeenLastCalledWith(body);
  });
  expect(twins).toBeGreaterThan(0);
});
