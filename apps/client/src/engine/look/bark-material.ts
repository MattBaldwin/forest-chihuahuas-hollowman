import {
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  TextureLoader,
} from 'three';

/** PBR bark maps (albedo, OpenGL-convention normal, roughness) for generated creature meshes. */
export interface BarkMaps {
  readonly albedo: Texture;
  readonly normal: Texture;
  readonly roughness: Texture;
  /** Resolves once all three images have loaded (look-dev captures wait for it). */
  readonly ready: Promise<void>;
}

const BARK_DIR = `${import.meta.env.BASE_URL}assets/core/textures/`;
const HOLLOWMAN_BARK = {
  albedo: 'hollowman-bark-albedo.jpg',
  normal: 'hollowman-bark-normal.jpg',
  roughness: 'hollowman-bark-roughness.jpg',
} as const;
let hollowmanMaps: BarkMaps | null = null;

function prepare(t: Texture, color: boolean): Texture {
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = 8;
  if (color) t.colorSpace = SRGBColorSpace;
  return t;
}

/**
 * The Hollowman's bark maps (CC0, Poly Haven "Bark Willow 02"; see ASSETS.md), loaded once and
 * shared. Without a DOM (unit tests) the textures stay empty and `ready` resolves at once.
 */
export function hollowmanBarkMaps(): BarkMaps {
  if (hollowmanMaps) return hollowmanMaps;
  const textures = {
    albedo: prepare(new Texture(), true),
    normal: prepare(new Texture(), false),
    roughness: prepare(new Texture(), false),
  };
  let ready = Promise.resolve();
  if (typeof document !== 'undefined') {
    const loader = new TextureLoader();
    ready = Promise.all(
      (Object.keys(HOLLOWMAN_BARK) as (keyof typeof HOLLOWMAN_BARK)[]).map(async (key) => {
        const image = (await loader.loadAsync(BARK_DIR + HOLLOWMAN_BARK[key])).image;
        // Fill the shared texture in place, so materials made before the load pick it up.
        textures[key].image = image;
        textures[key].needsUpdate = true;
      }),
    ).then(() => undefined);
  }
  hollowmanMaps = { ...textures, ready };
  return hollowmanMaps;
}

/**
 * A PBR bark surface for generated creature meshes (#137). The mesh has no UVs, so the albedo,
 * normal and roughness maps are projected triplanar in bind-pose space: the bark stays stuck to
 * the body as it bends, and the per-fragment normal is carried into view space by the same
 * skinning matrix as the vertex normal. Vertex colours keep the art-directed tint and the baked
 * crevice darkening. The albedo map adds the detail around that tint, normalised by the map's own
 * average (read from its smallest mip), so the overall darkness stays where art direction put
 * it. It never emits light.
 */
export function createBarkMaterial(
  opts: {
    maps?: BarkMaps;
    /** Texture repeats per metre. */
    tile?: number;
    /** 0 = flat colour, 1 = the photo's full contrast. */
    detail?: number;
    /** Exponent on the photo's detail: above 1 pushes the grooves toward black. */
    contrast?: number;
    /** Linear multiply on the albedo: the photo is pale grey, he is dark, damp, brown-black bark. */
    tint?: readonly [number, number, number];
    /** Normal-map strength. */
    strength?: number;
    sheen?: number;
    roughness?: readonly [number, number];
    /**
     * Lit radiance where highlights start to roll off. A point-blank flashlight on dark bark
     * should read as damp wood with its grooves intact, not as a white cutout.
     */
    knee?: number;
    /** Exponent of the roll-off above the knee (1 = none). */
    rolloff?: number;
  } = {},
) {
  const maps = opts.maps ?? hollowmanBarkMaps();
  const m = new MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
  });
  const range = opts.roughness ?? [0.5, 0.92];
  const uniforms = {
    barkAlbedo: { value: maps.albedo },
    barkNormal: { value: maps.normal },
    barkRough: { value: maps.roughness },
    barkTile: { value: opts.tile ?? 1.6 },
    barkDetail: { value: opts.detail ?? 1.3 },
    barkContrast: { value: opts.contrast ?? 1.8 },
    barkTint: { value: [...(opts.tint ?? [0.5, 0.4, 0.31])] },
    barkStrength: { value: opts.strength ?? 1.2 },
    barkSheen: { value: opts.sheen ?? 0.3 },
    barkRoughRange: { value: [range[0], range[1]] },
    barkKnee: { value: opts.knee ?? 0.012 },
    barkRolloff: { value: opts.rolloff ?? 0.32 },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBarkRest;
varying vec3 vBarkRestN;
varying mat3 vBarkToView;`,
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBarkRest = position;')
      .replace(
        '#include <beginnormal_vertex>',
        '#include <beginnormal_vertex>\nvBarkRestN = objectNormal;',
      )
      .replace(
        '#include <skinnormal_vertex>',
        `#include <skinnormal_vertex>
#ifdef USE_SKINNING
vBarkToView = normalMatrix * mat3( skinMatrix );
#else
vBarkToView = normalMatrix;
#endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBarkRest;
varying vec3 vBarkRestN;
varying mat3 vBarkToView;
uniform sampler2D barkAlbedo;
uniform sampler2D barkNormal;
uniform sampler2D barkRough;
uniform float barkTile;
uniform float barkDetail;
uniform float barkContrast;
uniform vec3 barkTint;
uniform float barkStrength;
uniform float barkSheen;
uniform vec2 barkRoughRange;
uniform float barkKnee;
uniform float barkRolloff;
vec3 barkTriplanar(sampler2D map, vec2 uvX, vec2 uvY, vec2 uvZ, vec3 w) {
  return texture2D(map, uvX).rgb * w.x + texture2D(map, uvY).rgb * w.y + texture2D(map, uvZ).rgb * w.z;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 barkN = normalize(vBarkRestN);
vec3 barkW = pow(abs(barkN), vec3(4.0));
barkW /= barkW.x + barkW.y + barkW.z;
vec3 barkP = vBarkRest * barkTile;
vec2 barkUvX = barkP.zy;
vec2 barkUvY = barkP.xz;
vec2 barkUvZ = barkP.xy;
// The bark's darkening tint and grooves are applied after the highlight roll-off (below), so the
// roll-off only tames the beam and never squeezes the dark tint or the groove contrast.
vec3 barkMul;
{
  vec3 albedo = barkTriplanar(barkAlbedo, barkUvX, barkUvY, barkUvZ, barkW);
  vec3 mean = textureLod(barkAlbedo, vec2(0.5), 16.0).rgb;
  vec3 detail = pow(clamp(albedo / max(mean, vec3(1e-3)), 0.0, 3.0), vec3(barkContrast));
  barkMul = barkTint * mix(vec3(1.0), detail, barkDetail);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(barkRoughRange.x, barkRoughRange.y,
  barkTriplanar(barkRough, barkUvX, barkUvY, barkUvZ, barkW).r);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
// Damp bark: a faint wet sheen, well under the 4% of a smooth dielectric, so a flashlight
// finds dark wood rather than a pale, dusty shine.
material.specularColor *= barkSheen;
material.specularF90 *= barkSheen;`,
      )
      .replace(
        '#include <opaque_fragment>',
        `// Soft highlight roll-off: unchanged in dim light, compressed (never clipped) under a
// point-blank beam, so the bark keeps its grooves and dark, damp look.
float barkLum = dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722));
if (barkLum > barkKnee) {
  // A power curve keeps the ratio between lit ridges and grooves, and the hue; a hard shoulder
  // would flatten every lit fragment to the same grey.
  outgoingLight *= barkKnee * pow(barkLum / barkKnee, barkRolloff) / barkLum;
}
outgoingLight *= barkMul;
#include <opaque_fragment>`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  // Triplanar normal mapping with a whiteout blend, in bind-pose space, then into view space.
  vec3 tx = texture2D(barkNormal, barkUvX).xyz * 2.0 - 1.0;
  vec3 ty = texture2D(barkNormal, barkUvY).xyz * 2.0 - 1.0;
  vec3 tz = texture2D(barkNormal, barkUvZ).xyz * 2.0 - 1.0;
  tx.xy *= barkStrength;
  ty.xy *= barkStrength;
  tz.xy *= barkStrength;
  tx = vec3(tx.xy + barkN.zy, abs(tx.z) * barkN.x);
  ty = vec3(ty.xy + barkN.xz, abs(ty.z) * barkN.y);
  tz = vec3(tz.xy + barkN.xy, abs(tz.z) * barkN.z);
  vec3 rest = normalize(tx.zyx * barkW.x + ty.xzy * barkW.y + tz.xyz * barkW.z);
  vec3 bumped = normalize(vBarkToView * rest);
  #ifdef DOUBLE_SIDED
  bumped *= faceDirection;
  #endif
  // Fade the bark relief out where the surface turns edge-on, so the silhouette never picks up
  // black flecks from normals tipped away from the eye.
  float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  normal = normalize(mix(normal, bumped, smoothstep(0.05, 0.4, facing)));
}`,
      );
  };
  m.customProgramCacheKey = () => 'bark-material-pbr';
  return m;
}
