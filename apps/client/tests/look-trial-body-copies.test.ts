import { readFileSync } from 'node:fs';
import { type Mesh, type MeshStandardMaterial, Texture } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { readBody } from '../src/scenes/look-trial/body';
import { TrialPlayer } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';

/* A friend who fades near the camera does not take the player with them (#310). */
describe("the look trial's body", () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fades by itself: every character has its own copy, of one program', async () => {
    // Built as the playable's look-trial tests build it: there `load()` also fetches the painted
    // textures (KTX2, #326), which need a browser; two blank ones stand in for them.
    const bin = readFileSync(new URL('../src/scenes/look-trial/body.bin', import.meta.url));
    const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
    const trial = new Dressed(readBody(new Uint8Array(bin).buffer), {
      color: new Texture(),
      relief: new Texture(),
    });
    const rig = await loadRealRig('FEMININE');
    const loaded = { ...rig, clips: rig.clips } as never;
    const { FEMININE } = trial.dress({ FEMININE: loaded, MASCULINE: loaded });
    const views = [0, 1].map(() => {
      const view = new CharacterView(PLAYER_RIGS.FEMININE, FEMININE.source, FEMININE.clips);
      view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: 'FEMININE' });
      return view;
    });
    const skin = (v: CharacterView) =>
      (v.body.getObjectByName('TrialPlayer') as Mesh).material as MeshStandardMaterial;
    const [friend, player] = [skin(views[0]!), skin(views[1]!)];
    expect(friend.customProgramCacheKey()).toBe(player.customProgramCacheKey());
    const solid = player.customProgramCacheKey();
    views[0]!.setOpacity(0.3);
    expect(friend.opacity).toBeCloseTo(0.3);
    expect(player.opacity).toBe(1);
    expect(player.transparent).toBe(false);
    expect(player.customProgramCacheKey()).toBe(solid);
    for (const v of views) v.dispose();
    trial.dispose();
  });
});
