import type { DataTexture, Texture } from 'three';
import { describe, expect, it } from 'vitest';
import {
  barkPixels,
  cardAtlasPixels,
  groundPixels,
  stonePixels,
  type TexturePixels,
} from '../src/scenes/flora/texture-pixels';
import {
  barkMaps,
  cardAtlas,
  groundMaps,
  liveTextureCount,
  provideTexturePixels,
  releaseTexturePixels,
  restoreTextures,
  stoneMaps,
} from '../src/scenes/flora/textures';

const data = (t: { image: unknown }) => (t.image as { data: Uint8Array | null }).data;

/** A full set of pixels at small sizes: the same code paths as the game's, much faster. */
const small = (): TexturePixels => ({
  bark: barkPixels(32),
  stone: stonePixels(32),
  atlas: cardAtlasPixels(64),
  ground: groundPixels(32),
});

/** What three.js calls after uploading a texture to the GPU. */
const upload = (t: Texture) => (t as DataTexture).onUpdate?.(t);

describe('procedural textures', () => {
  it('use pixels provided by the world worker, once', () => {
    const pixels = small();
    provideTexturePixels(pixels);
    const bark = barkMaps(32);
    const stone = stoneMaps(32);
    const atlas = cardAtlas(64);
    const ground = groundMaps(32);
    expect(data(bark.map)).toBe(pixels.bark.map);
    expect(data(stone.normalMap)).toBe(pixels.stone.normalMap);
    expect(data(atlas)).toBe(pixels.atlas.map);
    expect(data(ground.roughnessMap)).toBe(pixels.ground.roughnessMap);
    // Shared while alive.
    expect(barkMaps(32)).toBe(bark);
    for (const t of [bark.map, bark.normalMap]) t.dispose();
    // A new set after disposal, generated here: the provided pixels were used up.
    const again = barkMaps(32);
    expect(again).not.toBe(bark);
    expect(data(again.map)).not.toBe(pixels.bark.map);
    expect(data(again.map)).toEqual(pixels.bark.map);
    for (const t of [again.map, again.normalMap, stone.map, stone.normalMap, atlas]) t.dispose();
    for (const t of [ground.map, ground.normalMap, ground.roughnessMap]) t.dispose();
  });

  it('drop their pixels once uploaded, and are forgotten when disposed', () => {
    const atlas = cardAtlas(64) as DataTexture;
    expect(data(atlas)).toBeInstanceOf(Uint8Array);
    upload(atlas);
    expect(data(atlas)).toBeNull();
    expect(cardAtlas(64)).toBe(atlas);
    atlas.dispose();
    const next = cardAtlas(64);
    expect(next).not.toBe(atlas);
    expect(data(next)).toHaveLength(64 * 64 * 4);
    next.dispose();
  });

  it('ignore provided pixels of another size', () => {
    provideTexturePixels(small());
    const stone = stoneMaps(16);
    expect((stone.map.image as { width: number }).width).toBe(16);
    stone.map.dispose();
    stone.normalMap.dispose();
    releaseTexturePixels();
  });

  it('forget provided pixels no texture took', () => {
    const pixels = small();
    provideTexturePixels(pixels);
    releaseTexturePixels();
    const bark = barkMaps(32);
    expect(data(bark.map)).not.toBe(pixels.bark.map); // generated here instead
    bark.map.dispose();
    bark.normalMap.dispose();
  });
});

describe('after a lost WebGL context (#161)', () => {
  it('get their pixels back from the texture worker and upload again', async () => {
    const before = liveTextureCount();
    const bark = barkMaps(32);
    const ground = groundMaps(32);
    const textures = [bark.map, bark.normalMap, ground.map, ground.normalMap, ground.roughnessMap];
    for (const t of textures) upload(t);
    expect(textures.every((t) => data(t) === null)).toBe(true);
    const versions = textures.map((t) => t.version);

    const fresh = small();
    await restoreTextures(() => Promise.resolve(fresh));
    expect(data(bark.map)).toBe(fresh.bark.map);
    expect(data(ground.roughnessMap)).toBe(fresh.ground.roughnessMap);
    // needsUpdate: three.js uploads them again, then frees them again.
    expect(textures.every((t, i) => t.version > versions[i]!)).toBe(true);
    upload(bark.map);
    expect(data(bark.map)).toBeNull();

    for (const t of textures) t.dispose();
    expect(liveTextureCount()).toBe(before);
  });

  it('regenerate here when the worker fails or has another size', async () => {
    const atlas = cardAtlas(64);
    const stone = stoneMaps(16);
    for (const t of [atlas, stone.map, stone.normalMap]) upload(t);
    await restoreTextures(() => Promise.reject(new Error('worker gone')));
    expect(data(atlas)).toEqual(cardAtlasPixels(64).map);
    expect(data(stone.normalMap)).toEqual(stonePixels(16).normalMap);

    for (const t of [atlas, stone.map, stone.normalMap]) upload(t);
    await restoreTextures(() => Promise.resolve(small())); // stone is 32 there, not 16
    expect(data(stone.map)).toEqual(stonePixels(16).map);
    expect(data(atlas)).toEqual(cardAtlasPixels(64).map);
    for (const t of [atlas, stone.map, stone.normalMap]) t.dispose();
  });

  it('leave textures disposed while waiting alone', async () => {
    const bark = barkMaps(32);
    upload(bark.map);
    let answer: (p: TexturePixels) => void = () => undefined;
    const restoring = restoreTextures(() => new Promise((resolve) => (answer = resolve)));
    bark.map.dispose();
    bark.normalMap.dispose();
    answer(small());
    await restoring;
    expect(data(bark.map)).toBeNull();
  });
});
