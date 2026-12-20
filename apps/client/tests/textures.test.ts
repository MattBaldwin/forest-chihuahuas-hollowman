import type { DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import { generateTexturePixels } from '../src/scenes/flora/texture-pixels';
import {
  barkMaps,
  cardAtlas,
  groundMaps,
  provideTexturePixels,
  stoneMaps,
} from '../src/scenes/flora/textures';

const data = (t: { image: unknown }) => (t.image as { data: Uint8Array | null }).data;

describe('procedural textures', () => {
  it('use pixels provided by the world worker, once', () => {
    const pixels = generateTexturePixels();
    provideTexturePixels(pixels);
    const bark = barkMaps();
    expect(data(bark.map)).toBe(pixels.bark.map);
    expect(data(stoneMaps().normalMap)).toBe(pixels.stone.normalMap);
    expect(data(cardAtlas())).toBe(pixels.atlas.map);
    expect(data(groundMaps().roughnessMap)).toBe(pixels.ground.roughnessMap);
    // Shared while alive.
    expect(barkMaps()).toBe(bark);
    for (const t of [bark.map, bark.normalMap]) t.dispose();
    // A new set after disposal, generated here: the provided pixels were used up.
    const again = barkMaps();
    expect(again).not.toBe(bark);
    expect(data(again.map)).not.toBe(pixels.bark.map);
    expect(data(again.map)).toEqual(pixels.bark.map);
  }, 30_000);

  it('drop their pixels once uploaded, and are forgotten when disposed', () => {
    const atlas = cardAtlas(64) as DataTexture;
    expect(data(atlas)).toBeInstanceOf(Uint8Array);
    // What three.js calls after uploading a texture to the GPU.
    atlas.onUpdate?.(atlas);
    expect(data(atlas)).toBeNull();
    expect(cardAtlas(64)).toBe(atlas);
    atlas.dispose();
    const next = cardAtlas(64);
    expect(next).not.toBe(atlas);
    expect(data(next)).toHaveLength(64 * 64 * 4);
  });

  it('ignore provided pixels of another size', () => {
    provideTexturePixels(generateTexturePixels());
    const small = stoneMaps(32);
    expect((small.map.image as { width: number }).width).toBe(32);
  }, 30_000);
});
