import { DoubleSide, type Material, MeshStandardMaterial, type WebGLRenderer } from 'three';
import { barkMaps, cardAtlas, groundMaps, stoneMaps } from './textures';

/**
 * Materials for vegetation, ground cover and placeholder props: PBR (albedo + normal +
 * roughness) with procedural maps (`textures.ts`), tinted by the content's vertex colours.
 * Models built with `MeshBuilder` carry two geometry groups: 0 = solid (bark or stone),
 * 1 = alpha-tested cards (needles, leaves, fronds, blades), so each takes a pair.
 */
export interface FloraMaterials {
  bark: MeshStandardMaterial;
  stone: MeshStandardMaterial;
  cards: MeshStandardMaterial;
  /** The pair for a tree, shrub or branch model. */
  woody: Material[];
  /** The pair for a rock or leaf-pile model. */
  rocky: Material[];
  dispose(): void;
}

export function createFloraMaterials(renderer?: WebGLRenderer): FloraMaterials {
  const bark = barkMaps();
  const stoneTex = stoneMaps();
  const atlas = cardAtlas();
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  for (const t of [bark.map, bark.normalMap, stoneTex.map, stoneTex.normalMap, atlas])
    t.anisotropy = aniso;
  const barkMat = new MeshStandardMaterial({
    name: 'flora-bark',
    vertexColors: true,
    map: bark.map,
    normalMap: bark.normalMap,
    roughness: 0.93,
  });
  const stone = new MeshStandardMaterial({
    name: 'flora-stone',
    vertexColors: true,
    map: stoneTex.map,
    normalMap: stoneTex.normalMap,
    roughness: 0.86,
  });
  const cards = new MeshStandardMaterial({
    name: 'flora-cards',
    vertexColors: true,
    map: atlas,
    alphaTest: 0.5,
    // Smooth, shimmer-free card edges when the composer multisamples.
    alphaToCoverage: true,
    side: DoubleSide,
    roughness: 0.88,
  });
  return {
    bark: barkMat,
    stone,
    cards,
    woody: [barkMat, cards],
    rocky: [stone, cards],
    dispose() {
      for (const m of [barkMat, stone, cards]) m.dispose();
      for (const t of [bark.map, bark.normalMap, stoneTex.map, stoneTex.normalMap, atlas])
        t.dispose();
    },
  };
}

/** Metres per repeat of the forest-floor texture. */
export const GROUND_TILE = 3;

/**
 * The forest floor: PBR leaf litter over soil (albedo + normal + roughness), tinted by the
 * terrain's vertex colours. Geometry needs UVs in metres / `GROUND_TILE`.
 */
export function createGroundMaterial(renderer?: WebGLRenderer): MeshStandardMaterial {
  const maps = groundMaps();
  const aniso = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  for (const t of [maps.map, maps.normalMap, maps.roughnessMap]) t.anisotropy = aniso;
  const material = new MeshStandardMaterial({
    name: 'forest-floor',
    vertexColors: true,
    map: maps.map,
    normalMap: maps.normalMap,
    roughnessMap: maps.roughnessMap,
    roughness: 1,
  });
  // Dispose the generated maps with the material.
  material.addEventListener('dispose', () => {
    for (const t of [maps.map, maps.normalMap, maps.roughnessMap]) t.dispose();
  });
  return material;
}
