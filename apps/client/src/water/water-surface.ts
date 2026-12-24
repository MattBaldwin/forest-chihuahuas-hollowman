/**
 * The water surface (#242): a `MeshStandardMaterial` extended so streams and bogs read as water
 * at a glance, by day and by night, on a phone.
 *
 * - Ripples: a tileable normal map scrolled along the current with two-phase flow mapping (so the
 *   pattern runs downstream without stretching), plus a finer, slowly drifting wind ripple. Still
 *   water (bogs) only gets the wind ripple.
 * - Reflection: Schlick fresnel towards the fog/sky colour, so the water brightens to a sheen at
 *   grazing angles and shows the sky in its ripples. Moonlight and the flashlight glint on it
 *   through the ordinary lighting (low roughness, rippled normals; widened where the normals vary
 *   faster than a pixel, so glints never crawl).
 * - Depth: deep water darkens and turns opaque; shallow water shows the stream bed; the surface
 *   fades out at the bank (per-vertex depth from worldgen), with a faint, broken shoreline.
 * - Wading rings: up to `WATER_RIPPLES` expanding rings (foot plants, splashes) bend the same
 *   normals, so they catch the same light. `addRipple` is fed by `WadingFx` from sim state.
 *
 * Presentation only: every input is world data or the drawn players' positions.
 */
import {
  Color,
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector2,
  Vector4,
  type WebGLRenderer,
} from 'three';
import { waterNormalPixels, WATER_NORMAL_SIZE } from './water-normals';

/** Wading rings alive at once (oldest replaced first). */
export const WATER_RIPPLES = 12;
/** Seconds a ring lives. */
export const RIPPLE_LIFE = 2.2;
/** Players standing in water whose legs break the surface (a foam collar each). */
export const WATER_WADERS = 4;

export interface WaterSurface {
  readonly material: MeshStandardMaterial;
  /** Advance the water's clock (seconds of game time). */
  update(time: number): void;
  /**
   * What the water reflects: the sky's colours (live objects the sky updates in place, so this
   * is called once). Without it the water reflects the fog colour.
   */
  setSky(colours: { zenith: Color; horizon: Color; cloud: Color }): void;
  /** Start an expanding ring at (x, z), drifting with the current. `strength` ~0.3..1.5. */
  addRipple(x: number, z: number, strength: number, driftX?: number, driftZ?: number): void;
  /**
   * Where wading players' legs break the surface this frame: slot `i` at (x, z) with
   * `strength` 0..1 (0 clears the slot). Slots past `WATER_WADERS` are ignored.
   */
  setWader(i: number, x: number, z: number, strength: number): void;
  /** Rings alive now (tests, captures). */
  liveRipples(): number;
  dispose(): void;
}

const VERTEX_PARS = /* glsl */ `#include <common>
attribute float waterDepth;
attribute vec2 waterFlow;
varying float vWaterDepth;
varying vec2 vWaterFlow;
varying vec3 vWaterWorld;`;

const VERTEX_MAIN = /* glsl */ `#include <fog_vertex>
vWaterDepth = waterDepth;
vWaterFlow = waterFlow;
vWaterWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`;

const FRAGMENT_PARS = /* glsl */ `#include <common>
#define WATER_RIPPLES ${WATER_RIPPLES}
#define WATER_WADERS ${WATER_WADERS}
uniform vec4 uWaders[ WATER_WADERS ];
uniform sampler2D uWaterNormal;
uniform float uWaterTime;
uniform vec4 uRipples[ WATER_RIPPLES ];
uniform vec2 uRippleDrift[ WATER_RIPPLES ];
uniform vec3 uSkyZenith;
uniform vec3 uSkyHorizon;
uniform vec3 uSkyCloud;
uniform float uSkySet;
varying float vWaterDepth;
varying vec2 vWaterFlow;
varying vec3 vWaterWorld;
vec3 waterN;
float waterFoam;`;

/* Depth tint and the soft edge, on the albedo (before lighting). */
const FRAGMENT_COLOR = /* glsl */ `#include <color_fragment>
float waterDepthC = max( vWaterDepth, 0.0 );
float waterDeep = smoothstep( 0.05, 1.1, waterDepthC );
// Shallow water shows the bed through it (the ground drawn below), darkened as a wet bed is and
// tinted a peaty brown-green; deep water is dark and dense. Water always reads darker than the
// dry bank, with the sky's streaks on top: that contrast, not brightness, is what says water.
diffuseColor.rgb = mix( diffuseColor.rgb * 0.62 + vec3( 0.012, 0.012, 0.006 ), diffuseColor.rgb * 0.32, waterDeep );
diffuseColor.a = opacity * smoothstep( 0.0, 0.1, vWaterDepth ) * mix( 0.8, 0.97, waterDeep );`;

/* Flow-mapped ripples, wind ripples, wading rings and the shoreline: the shading normal. */
const FRAGMENT_NORMAL = /* glsl */ `#include <normal_fragment_maps>
{
  vec2 wp = vWaterWorld.xz;
  float t = uWaterTime;
  // Two-phase flow mapping: two copies of the ripples, each dragged downstream for a 3 s cycle
  // and faded out as it resets, half a cycle apart.
  float ph0 = fract( t / 3.0 );
  float ph1 = fract( t / 3.0 + 0.5 );
  float swap = abs( ph0 - 0.5 ) * 2.0;
  vec2 drift = vWaterFlow * 3.0;
  vec4 a0 = texture2D( uWaterNormal, ( wp - drift * ph0 ) / 2.4 );
  vec4 a1 = texture2D( uWaterNormal, ( wp - drift * ph1 ) / 2.4 + vec2( 0.37, 0.61 ) );
  vec4 flowTex = mix( a0, a1, swap );
  vec4 wind = texture2D( uWaterNormal, wp / 0.85 + t * vec2( 0.023, -0.017 ) );
  float speed = clamp( length( vWaterFlow ), 0.0, 1.2 );
  vec2 slope = ( flowTex.xy * 2.0 - 1.0 ) * ( 0.22 + 0.28 * speed )
    + ( wind.xy * 2.0 - 1.0 ) * 0.1;
  waterFoam = 0.0;
  for ( int i = 0; i < WATER_RIPPLES; i++ ) {
    vec4 r = uRipples[ i ];
    float age = t - r.z;
    if ( r.w <= 0.0 || age < 0.0 || age > ${RIPPLE_LIFE.toFixed(2)} ) continue;
    vec2 dv = wp - ( r.xy + uRippleDrift[ i ] * age );
    float dist = length( dv );
    float radius = 0.1 + age * ( 0.48 + 0.14 * r.w );
    float width = 0.07 + age * 0.06;
    float x = ( dist - radius ) / width;
    if ( abs( x ) > 3.0 ) continue;
    float life = 1.0 - age / ${RIPPLE_LIFE.toFixed(2)};
    float env = exp( -x * x ) * life * life * min( r.w, 1.6 );
    // A small train of crests round the ring: the radial slope of sin(k (d - r)) under the envelope.
    slope += ( dv / max( dist, 1e-3 ) ) * cos( x * 2.6 ) * env * 1.1;
    waterFoam += env * smoothstep( 0.8, 0.0, age ) * 0.9;
  }
  // A collar of broken water where each wader's legs cut the surface, and the small standing
  // waves round it.
  for ( int i = 0; i < WATER_WADERS; i++ ) {
    vec4 wd = uWaders[ i ];
    if ( wd.z <= 0.0 ) continue;
    vec2 dv = wp - wd.xy;
    float dist = length( dv );
    if ( dist > 0.9 ) continue;
    float x = ( dist - 0.2 ) / 0.08;
    slope += ( dv / max( dist, 1e-3 ) ) * sin( ( dist - 0.2 ) * 30.0 ) * exp( -dist * 3.5 ) * 0.5 * wd.z;
    waterFoam += exp( -x * x ) * wd.z * ( 0.45 + 0.55 * smoothstep( 0.3, 0.7, wind.a ) );
  }
  // The shoreline: a thin, broken line of scum where the water laps the bank.
  float shore = smoothstep( -0.01, 0.02, vWaterDepth ) * ( 1.0 - smoothstep( 0.03, 0.11, vWaterDepth ) );
  waterFoam += shore * ( 0.25 + 0.75 * smoothstep( 0.35, 0.75, wind.a ) ) * 0.75;
  waterN = normalize( vec3( -slope.x, 1.0, -slope.y ) );
  normal = normalize( ( viewMatrix * vec4( waterN, 0.0 ) ).xyz );
  // Normals that turn faster than a pixel would sparkle and crawl: widen the highlight there.
  roughnessFactor = max( roughnessFactor, min( 0.5, length( fwidth( waterN ) ) * 3.0 ) );
  waterFoam = clamp( waterFoam, 0.0, 1.0 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.66, 0.67, 0.63 ), waterFoam * 0.75 );
  diffuseColor.a = max( diffuseColor.a, waterFoam * 0.7 );
}`;

/* Fresnel reflection of the sky/fog, after lighting. */
const FRAGMENT_REFLECT = /* glsl */ `{
  vec3 waterV = normalize( cameraPosition - vWaterWorld );
  float cosT = clamp( dot( waterN, waterV ), 0.0, 1.0 );
  // A little more than Schlick's 2% looking straight down: the sky's streaks show even from the
  // follow camera above a player standing in the water.
  float fresnel = 0.07 + 0.93 * pow( 1.0 - cosT, 5.0 );
  // The reflected ray: low, it meets the dark treeline and the far bank; higher, the pale band
  // above the trees and then the sky. The ripples swing it between the two, which is what makes
  // water read as water: streaks of sky broken by dark.
  vec3 waterR = reflect( -waterV, waterN );
  #ifdef USE_FOG
    vec3 waterFog = fogColor;
  #else
    vec3 waterFog = vec3( 0.2, 0.22, 0.24 );
  #endif
  vec3 horizon = mix( waterFog, uSkyHorizon, uSkySet );
  vec3 high = mix( waterFog * 1.1, mix( uSkyZenith, uSkyCloud, 0.5 ), uSkySet );
  vec3 waterSky = mix( horizon * 1.15, high, smoothstep( 0.25, 0.75, waterR.y ) );
  vec3 waterRefl = mix( horizon * 0.22, waterSky, smoothstep( 0.06, 0.32, waterR.y ) );
  float edge = smoothstep( 0.0, 0.1, vWaterDepth );
  outgoingLight = mix( outgoingLight, waterRefl, fresnel * 0.9 * ( 1.0 - waterFoam * 0.6 ) );
  // What the water reflects is opaque: grazing views of even shallow water read as a sheet.
  diffuseColor.a = max( diffuseColor.a, fresnel * 0.95 * edge );
}
#include <opaque_fragment>`;

function normalTexture(renderer?: WebGLRenderer): DataTexture {
  const tex = new DataTexture(
    waterNormalPixels(),
    WATER_NORMAL_SIZE,
    WATER_NORMAL_SIZE,
    RGBAFormat,
    UnsignedByteType,
  );
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  tex.needsUpdate = true;
  return tex;
}

export function createWaterSurface(renderer?: WebGLRenderer): WaterSurface {
  const normals = normalTexture(renderer);
  const ripples = Array.from({ length: WATER_RIPPLES }, () => new Vector4(0, 0, -1e4, 0));
  const drift = Array.from({ length: WATER_RIPPLES }, () => new Vector2());
  const waders = Array.from({ length: WATER_WADERS }, () => new Vector4());
  const uniforms = {
    uWaterNormal: { value: normals },
    uWaterTime: { value: 0 },
    uRipples: { value: ripples },
    uRippleDrift: { value: drift },
    uWaders: { value: waders },
    uSkyZenith: { value: new Color(0.05, 0.06, 0.08) },
    uSkyHorizon: { value: new Color(0.1, 0.11, 0.12) },
    uSkyCloud: { value: new Color(0.08, 0.09, 0.1) },
    uSkySet: { value: 0 },
  };
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.16,
    metalness: 0,
    transparent: true,
    opacity: 1,
  });
  material.name = 'water';
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', VERTEX_PARS)
      .replace('#include <fog_vertex>', VERTEX_MAIN);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', FRAGMENT_PARS)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
      .replace('#include <opaque_fragment>', FRAGMENT_REFLECT);
  };
  material.customProgramCacheKey = () => 'water-242';
  let next = 0;
  return {
    material,
    update(time) {
      uniforms.uWaterTime.value = time;
    },
    setSky(colours) {
      uniforms.uSkyZenith.value = colours.zenith;
      uniforms.uSkyHorizon.value = colours.horizon;
      uniforms.uSkyCloud.value = colours.cloud;
      uniforms.uSkySet.value = 1;
    },
    addRipple(x, z, strength, driftX = 0, driftZ = 0) {
      ripples[next]!.set(x, z, uniforms.uWaterTime.value, strength);
      drift[next]!.set(driftX, driftZ);
      next = (next + 1) % WATER_RIPPLES;
    },
    setWader(i, x, z, strength) {
      waders[i]?.set(x, z, strength, 0);
    },
    liveRipples() {
      const t = uniforms.uWaterTime.value;
      return ripples.filter((r) => r.w > 0 && t - r.z >= 0 && t - r.z <= RIPPLE_LIFE).length;
    },
    dispose() {
      material.dispose();
      normals.dispose();
    },
  };
}
