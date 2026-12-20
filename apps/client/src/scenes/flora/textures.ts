import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  RGBAFormat,
  SRGBColorSpace,
  type Texture,
  UnsignedByteType,
} from 'three';
import {
  barkPixels,
  cardAtlasPixels,
  groundPixels,
  stonePixels,
  type TexturePixels,
} from './texture-pixels';

export { CARD, cardRect, type CardCell } from './texture-pixels';

/**
 * Procedural textures for vegetation, the forest floor and placeholder props (see
 * `texture-pixels.ts` for what they look like). They are generated in code, so they add nothing
 * to the download budget and need no third-party licence (ASSETS.md).
 *
 * In the game the world worker generates the pixels off the main thread and the game scene hands
 * them over with `provideTexturePixels` before it builds its views (#161); without them (look-dev,
 * tests) they are generated here on first use.
 *
 * A texture is built once and shared by every view that asks for it while it lives (the terrain's
 * logs and the trees share the bark). Its pixels are dropped as soon as three.js has uploaded
 * them, so only the GPU copy remains, and a disposed texture is forgotten: the next game builds
 * a new one.
 */

let provided: Partial<TexturePixels> = {};

/** Pixels generated elsewhere (the world worker), used by the next textures built here. */
export function provideTexturePixels(pixels: TexturePixels): void {
  provided = { ...pixels };
}

/**
 * Forget provided pixels no texture took. Every set is a view onto the one buffer the worker
 * transferred, so a single leftover set would keep all of it alive. Call once the views are built.
 */
export function releaseTexturePixels(): void {
  provided = {};
}

/** The generator behind each provided set, to rebuild pixels after a lost WebGL context. */
const GENERATORS: { [K in keyof TexturePixels]: (size?: number) => TexturePixels[K] } = {
  bark: barkPixels,
  stone: stonePixels,
  atlas: cardAtlasPixels,
  ground: groundPixels,
};

/** A live texture and where its pixels come from, so they can be rebuilt (`restoreTextures`). */
interface LiveTexture {
  texture: DataTexture;
  key: keyof TexturePixels;
  field: 'map' | 'normalMap' | 'roughnessMap';
  size: number;
}
const live = new Set<LiveTexture>();

/**
 * Give every live texture its pixels again after the WebGL context was lost and restored. three.js
 * re-uploads each texture from `image.data` after a restore, and ours were freed after the first
 * upload. `source` supplies a fresh set (the texture worker, off the main thread); any texture it
 * cannot serve (no source, a failure, another size) is regenerated here. Until the pixels arrive
 * the textures draw black. A restore is rare, and a frame or two of black is better than a reload.
 */
export async function restoreTextures(source?: () => Promise<TexturePixels>): Promise<void> {
  if (live.size === 0) return;
  let fresh: Partial<TexturePixels> = {};
  if (source) {
    try {
      fresh = await source();
    } catch {
      fresh = {};
    }
  }
  const local = new Map<string, Record<string, unknown>>();
  for (const entry of [...live]) {
    if (!live.has(entry)) continue; // disposed while waiting
    let set = fresh[entry.key] as unknown as Record<string, unknown> & { size: number };
    if (!set || set.size !== entry.size) {
      const id = `${entry.key}:${entry.size}`;
      let made = local.get(id);
      if (!made) {
        made = GENERATORS[entry.key](entry.size) as unknown as Record<string, unknown>;
        local.set(id, made);
      }
      set = made as Record<string, unknown> & { size: number };
    }
    (entry.texture.image as { data: Uint8Array | null }).data = set[entry.field] as Uint8Array;
    entry.texture.needsUpdate = true;
  }
}

/** Live procedural textures (tests). */
export function liveTextureCount(): number {
  return live.size;
}

/** Take provided pixels for `key` (once), if they match the requested size. */
function take<K extends keyof TexturePixels>(
  key: K,
  size: number | undefined,
): TexturePixels[K] | undefined {
  const p = provided[key];
  delete provided[key];
  return p && (size === undefined || p.size === size) ? p : undefined;
}

/**
 * One live set of textures per size. The entry is dropped when any of its textures is disposed,
 * so the next caller builds a new set rather than getting one whose pixels are gone.
 */
function shared<T extends object>(
  build: (size?: number) => T,
  textures: (value: T) => Texture[],
): (size?: number) => T {
  const cache = new Map<number | undefined, T>();
  return (size?: number) => {
    let value = cache.get(size);
    if (value === undefined) {
      const built = build(size);
      value = built;
      cache.set(size, built);
      for (const t of textures(built))
        t.addEventListener('dispose', () => {
          if (cache.get(size) === built) cache.delete(size);
        });
    }
    return value;
  };
}

function makeTexture(
  data: Uint8Array,
  size: number,
  color: boolean,
  repeat: boolean,
  source: Pick<LiveTexture, 'key' | 'field'>,
): Texture {
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  const entry: LiveTexture = { texture: t, size, ...source };
  live.add(entry);
  t.addEventListener('dispose', () => live.delete(entry));
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  // Once uploaded, the GPU holds the texture: free the JS copy (up to 4 MB per map).
  t.onUpdate = () => {
    (t.image as { data: Uint8Array | null }).data = null;
  };
  t.needsUpdate = true;
  return t;
}

export interface SurfaceMaps {
  map: Texture;
  normalMap: Texture;
}

export interface GroundMaps extends SurfaceMaps {
  roughnessMap: Texture;
}

const surfaceTextures = (m: SurfaceMaps) => [m.map, m.normalMap];

/** Furrowed bark: vertical ridges broken into plates (u around the trunk, v up it). */
export const barkMaps = shared((size?: number): SurfaceMaps => {
  const p = take('bark', size) ?? barkPixels(size);
  return {
    map: makeTexture(p.map, p.size, true, true, { key: 'bark', field: 'map' }),
    normalMap: makeTexture(p.normalMap, p.size, false, true, { key: 'bark', field: 'normalMap' }),
  };
}, surfaceTextures);

/** Weathered stone: lumpy, pitted, lichen-flecked. */
export const stoneMaps = shared((size?: number): SurfaceMaps => {
  const p = take('stone', size) ?? stonePixels(size);
  return {
    map: makeTexture(p.map, p.size, true, true, { key: 'stone', field: 'map' }),
    normalMap: makeTexture(p.normalMap, p.size, false, true, { key: 'stone', field: 'normalMap' }),
  };
}, surfaceTextures);

/** The card atlas (needle sprays, dead leaves, fern fronds, grass blades; see `CARD`). */
export const cardAtlas = shared(
  (size?: number): Texture => {
    const p = take('atlas', size) ?? cardAtlasPixels(size);
    return makeTexture(p.map, p.size, true, false, { key: 'atlas', field: 'map' });
  },
  (t) => [t],
);

/** The late-autumn forest floor: leaf litter over soil (albedo, normal and roughness). */
export const groundMaps = shared(
  (size?: number): GroundMaps => {
    const p = take('ground', size) ?? groundPixels(size);
    return {
      map: makeTexture(p.map, p.size, true, true, { key: 'ground', field: 'map' }),
      normalMap: makeTexture(p.normalMap, p.size, false, true, {
        key: 'ground',
        field: 'normalMap',
      }),
      roughnessMap: makeTexture(p.roughnessMap, p.size, false, true, {
        key: 'ground',
        field: 'roughnessMap',
      }),
    };
  },
  (m) => [m.map, m.normalMap, m.roughnessMap],
);
