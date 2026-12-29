import { Mesh, type Material, type Object3D } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/* An enemy who is to fade over the fallen player has its see-through look built beforehand (#372). */
describe('ready to fade', () => {
  it('builds both looks, the see-through one last, and stands as it stood', async () => {
    const rig = await loadRealRig('FEMININE');
    const view = new CharacterView(PLAYER_RIGS.FEMININE, rig.source, rig.clips);
    const drawn = () => {
      const all: Material[] = [];
      view.body.traverse((o: Object3D) => {
        if (o instanceof Mesh && o.visible && o.userData.fchDepthTwin !== true)
          all.push(...[(o as Mesh).material].flat());
      });
      return all;
    };
    const keys = () => drawn().map((m) => `${m.customProgramCacheKey()} ${m.transparent}`);
    const before = keys();
    const built: string[][] = [];
    view.readyToFade(() => built.push(keys()));
    // Three keeps the uniforms of the look built last: were that the solid one, a fade would show nothing.
    expect(built).toHaveLength(2);
    expect(built[0]).toEqual(before);
    for (const k of built[1]!) expect(k).toMatch(/\|ghost true$/);
    expect(keys()).toEqual(before);
    expect(view.opacity).toBe(1);

    // One already see-through is left as it is.
    view.setOpacity(0.5);
    view.readyToFade(() => built.push([]));
    expect(built).toHaveLength(2);
    view.dispose();
  });
});
