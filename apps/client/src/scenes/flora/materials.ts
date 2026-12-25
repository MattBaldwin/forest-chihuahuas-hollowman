import {
  DoubleSide,
  type Material,
  MeshStandardMaterial,
  ShaderChunk,
  type WebGLRenderer,
} from 'three';
import type { PbrMaps } from '../../engine/lighting/campfire-maps';
import { plant } from '../../engine/look/occluder-fade';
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
  /** The pair for a dead tree or a gatherable's wood. */
  woody: Material[];
  /** The same for bushes, which sink out of the way whole. */
  brush: Material[];
  /** The pair for a rock model. */
  rocky: Material[];
  /** The pair for a drift of leaves: the forest floor's own litter, and loose leaves on it. */
  leafy: Material[];
  /** Give the stones the scanned rock once it has loaded (the campfire's, #259). */
  useRock(maps: PbrMaps): void;
  dispose(): void;
}

/** `litter` is the forest floor's scanned leaf litter; without it (tests) drifts wear the stone. */
export function createFloraMaterials(
  renderer?: WebGLRenderer,
  litter?: Pick<PbrMaps, 'map' | 'normalMap'>,
): FloraMaterials {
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
  // The stone's twin with other maps, so both are one shader program.
  const drift = new MeshStandardMaterial({
    name: 'flora-litter',
    vertexColors: true,
    map: litter?.map ?? stoneTex.map,
    normalMap: litter?.normalMap ?? stoneTex.normalMap,
    roughness: 0.95,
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
  const brush = [barkMat.clone(), cards.clone()];
  for (const m of brush) m.userData.occluderFade = plant(0.95, 0.3, true);
  return {
    bark: barkMat,
    stone,
    cards,
    woody: [barkMat, cards],
    brush,
    rocky: [stone, cards],
    leafy: [drift, cards],
    useRock(maps) {
      // Colour and relief only: a roughness map would need a shader program of its own.
      stone.map = maps.map;
      stone.normalMap = maps.normalMap;
    },
    dispose() {
      for (const m of [barkMat, stone, drift, cards, ...brush]) m.dispose();
      for (const t of [bark.map, bark.normalMap, stoneTex.map, stoneTex.normalMap, atlas])
        t.dispose();
    },
  };
}

/** Metres per repeat of the forest-floor texture (defined with the terrain's UVs). */
export { GROUND_TILE } from '../terrain-data';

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
  antiTile(material);
  // Dispose the generated maps with the material.
  material.addEventListener('dispose', () => {
    for (const t of [maps.map, maps.normalMap, maps.roughnessMap]) t.dispose();
  });
  return material;
}

/**
 * Hide the forest floor's tiling: every map is sampled twice (the second at another scale and
 * rotation) and the two are blended by a low-frequency mask in world space, so no repeat shows at
 * mid-distance. Same textures, two extra lookups per map.
 */
function antiTile(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        vec2 fchUv2(vec2 uv) {
          return mat2(0.799, -0.602, 0.602, 0.799) * uv * 0.613 + vec2(0.37, 0.71);
        }
        float fchMask(vec2 uv) {
          // uv is metres / tile; a slow, wandering blend between the two samples.
          float a = sin(uv.x * 0.37 + sin(uv.y * 0.23) * 2.1);
          float b = sin(uv.y * 0.41 - sin(uv.x * 0.19) * 1.7);
          return smoothstep(-0.45, 0.45, a * 0.6 + b * 0.4);
        }
        vec4 fchSample(sampler2D tex, vec2 uv) {
          return mix(texture2D(tex, uv), texture2D(tex, fchUv2(uv)), fchMask(uv));
        }`,
      )
      .replace(
        '#include <map_fragment>',
        ShaderChunk.map_fragment.replace('texture2D( map, vMapUv )', 'fchSample( map, vMapUv )'),
      )
      .replace(
        '#include <roughnessmap_fragment>',
        ShaderChunk.roughnessmap_fragment.replace(
          'texture2D( roughnessMap, vRoughnessMapUv )',
          'fchSample( roughnessMap, vRoughnessMapUv )',
        ),
      )
      .replace(
        '#include <normal_fragment_maps>',
        ShaderChunk.normal_fragment_maps.replaceAll(
          'texture2D( normalMap, vNormalMapUv )',
          'fchSample( normalMap, vNormalMapUv )',
        ),
      );
  };
  material.customProgramCacheKey = () => 'fch-anti-tile';
}
