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
import { SHORE_NOISE } from './shore-field';
import { waterNormalPixels, WATER_NORMAL_SIZE } from './water-normals';

/**
 * The daylight glint ceiling (linear, before tone mapping) at a black sky reference; the sky's
 * luminance adds half of itself on top.
 */
const GLINT_DAY_CEILING = 0.3;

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
attribute float waterShore;
varying float vWaterShore;
varying float vWaterDepth;
varying vec2 vWaterFlow;
varying vec3 vWaterWorld;`;

const VERTEX_MAIN = /* glsl */ `#include <fog_vertex>
vWaterDepth = waterDepth;
vWaterShore = waterShore;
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
varying float vWaterShore;
varying vec2 vWaterFlow;
varying vec3 vWaterWorld;
vec3 waterN;
float waterFoam;
float waterStreak;
// 1 by day, 0 at night: from the sky's brightness (the fog colour is a lit-ground match), as the
// glint ceiling reads it.
float waterDay;
// A cheap, stable 1-D hash (no sin(), so it holds at world-scale inputs).
float waterHash( float n ) {
  n = fract( n * 0.1031 );
  n *= n + 33.33;
  n *= n + n;
  return fract( n );
}
float waterShoreN;
float waterEdge;`;

/* Depth tint and the soft edge, on the albedo (before lighting). */
const FRAGMENT_COLOR = /* glsl */ `#include <color_fragment>
// The water's edge: the interpolated distance to the shore, moved up to ±${SHORE_NOISE.toFixed(2)} m by two
// octaves of world-space noise, so the water meets the bank on an irregular line rather than
// along the terrain grid. Nothing is drawn past it.
{
  vec2 sp = vWaterWorld.xz;
  float sn = texture2D( uWaterNormal, sp / 6.1 ).a * 0.55 + texture2D( uWaterNormal, sp / 1.7 + 0.31 ).a * 0.45;
  waterShoreN = vWaterShore + ( sn * 2.0 - 1.0 ) * ${SHORE_NOISE.toFixed(2)};
  // A wide, soft edge: the bank runs on under thin water rather than stopping at a line.
  waterEdge = smoothstep( 0.0, 1.4, waterShoreN );
  if ( waterShoreN <= 0.0 ) discard;
}
{
  #ifdef USE_FOG
    vec3 dayFog = fogColor;
  #else
    vec3 dayFog = vec3( 0.2, 0.22, 0.24 );
  #endif
  waterDay = smoothstep( 0.05, 0.25, dot( mix( dayFog, uSkyHorizon, uSkySet ), vec3( 0.2126, 0.7152, 0.0722 ) ) );
}
float waterDepthC = max( vWaterDepth, 0.0 );
float waterDeep = smoothstep( 0.02, 0.7, waterDepthC );
// The water's own body colour, so it reads as water from above too (the portrait camera looks
// down steeply, where reflection is weak): the zone's water colour darkened to a peaty shallow,
// then towards near-black teal as it deepens. Shallows still let the bed through a little.
diffuseColor.rgb = mix(
  diffuseColor.rgb * 0.4 + vec3( 0.004, 0.016, 0.018 ),
  diffuseColor.rgb * 0.15 + vec3( 0.004, 0.015, 0.02 ),
  waterDeep
);
// Where the sheet meets the rising bank inside the footprint, the interpolated depth (water level
// minus the ground, on the same triangles as the terrain) reaches 0 exactly where the two
// surfaces cross: fade out to it, so that crossing never shows as a straight cut.
waterEdge *= smoothstep( 0.0, 0.09, vWaterDepth );
// At night the body scatters little of a flashlight's beam back (water has almost no diffuse
// colour of its own; what the beam shows is the bed below and its glints), so it never lights
// up as a flat pale disc.
diffuseColor.rgb *= mix( 0.7, 1.0, waterDay );
diffuseColor.a = opacity * waterEdge * mix( 0.76, 0.97, waterDeep );`;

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
  // World metres per pixel here: fine detail fades out where it would turn into an engraved,
  // contour-like pattern (far away, or at a grazing angle).
  float pix = length( fwidth( wp ) );
  float fineFade = 1.0 - smoothstep( 0.005, 0.02, pix );
  // Flow lines: many thin (2-8 cm), short (0.3-1.5 m), wavering streaks of bubbles and broken
  // light along the current, carried downstream with it. Each lies in a lane ~0.15 m across the
  // flow with its own width, offset and length; the lanes are warped by noise so the streaks
  // waver instead of ruling straight lines. Only in faster, deeper mid-channel water.
  waterStreak = 0.0;
  float streakMask = smoothstep( 0.15, 0.6, speed ) * smoothstep( 0.12, 0.4, vWaterDepth )
    * smoothstep( 0.6, 2.2, waterShoreN ) * ( 1.0 - smoothstep( 0.008, 0.025, pix ) );
  if ( streakMask > 0.0 ) {
    vec2 fd = vWaterFlow / max( length( vWaterFlow ), 1e-3 );
    float u = dot( wp, fd ) - t * speed * 0.9;
    float v = dot( wp, vec2( -fd.y, fd.x ) );
    v += ( texture2D( uWaterNormal, vec2( u / 2.7, v / 1.9 ) + 0.71 ).a - 0.5 ) * 0.4;
    float lane = floor( v / 0.15 );
    float across = fract( v / 0.15 ) - 0.5;
    float hw = mix( 0.01, 0.04, waterHash( lane + 3.7 ) ) / 0.15;
    float centre = ( waterHash( lane + 11.3 ) - 0.5 ) * max( 0.0, 1.0 - 2.0 * hw );
    float stroke = 1.0 - smoothstep( hw * 0.3, hw, abs( across - centre ) );
    float period = mix( 0.9, 2.6, waterHash( lane + 23.9 ) );
    float uu = u / period + waterHash( lane + 5.1 ) * 13.0;
    float seg = floor( uu );
    float len = mix( 0.3, 0.6, waterHash( seg * 1.7 + lane * 0.37 ) );
    float fu = fract( uu );
    float along = smoothstep( 0.0, 0.12, fu ) * ( 1.0 - smoothstep( len - 0.12, len, fu ) );
    float present = step( mix( 0.75, 0.4, smoothstep( 0.3, 0.9, speed ) ), waterHash( seg * 3.1 + lane * 7.3 ) );
    waterStreak = stroke * along * present * streakMask;
  }
  // A second, rotated copy at an unrelated scale, carried with the current: on its own the
  // tile's plane waves interfere into ring-like contours (a fingerprint look); blended with a
  // copy they don't line up with, they read as irregular ripples.
  vec2 rw = mat2( 0.8, -0.6, 0.6, 0.8 ) * ( wp - vWaterFlow * t * 0.6 );
  vec4 detail = texture2D( uWaterNormal, rw / 1.37 + vec2( 0.13, 0.41 ) );
  vec2 rippleXY = ( flowTex.xy * 2.0 - 1.0 ) * 0.6 + ( mat2( 0.8, 0.6, -0.6, 0.8 ) * ( detail.xy * 2.0 - 1.0 ) ) * 0.4;
  vec2 slope = rippleXY * ( 0.12 + 0.2 * speed ) * mix( 0.5, 1.0, fineFade )
    + ( wind.xy * 2.0 - 1.0 ) * 0.1 * fineFade;
  // Foam is built as a mask of where it may be (rings, legs, the current against the bank), then
  // broken into fine specks and short dashes along the flow, so it never draws a line or a loop.
  float foamMask = 0.0;
  float waterAnkle = 0.0;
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
    foamMask += env * smoothstep( 0.6, 0.0, age ) * 0.5;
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
    foamMask += exp( -x * x * 0.5 ) * wd.z;
    // Darker, stirred water right round the legs: where they go into the stream.
    waterAnkle = max( waterAnkle, smoothstep( 0.34, 0.1, dist ) * wd.z );
  }
  // Where the current runs against the bank: a band just inside the visible water, only where
  // the flow is fast. Calm water laps the bank without foam.
  float press = smoothstep( 0.2, 0.75, speed );
  foamMask += smoothstep( 0.25, 0.4, waterShoreN ) * ( 1.0 - smoothstep( 0.5, 0.8, waterShoreN ) ) * press * 0.7;
  foamMask = clamp( foamMask, 0.0, 1.0 );
  // Specks and short dashes: a grid of small cells stretched along the flow (9 by 3.5 cm), each
  // holding at most one soft speck at a random spot, size and length. The mask sets how many
  // cells are filled, so foam thins out into scattered specks instead of ending on a line.
  vec2 fd2 = speed > 0.02 ? vWaterFlow / max( length( vWaterFlow ), 1e-3 ) : vec2( 1.0, 0.0 );
  vec2 sq = vec2( ( dot( wp, fd2 ) - t * speed * 0.5 ) / 0.09, dot( wp, vec2( -fd2.y, fd2.x ) ) / 0.035 );
  vec2 sc = floor( sq );
  vec2 sf = fract( sq ) - 0.5;
  float sh = waterHash( sc.x * 7.13 + sc.y * 157.7 );
  vec2 so = ( vec2( waterHash( sh * 91.3 + 1.7 ), waterHash( sh * 53.1 + 4.2 ) ) - 0.5 ) * 0.45;
  // Measured in metres, each turned to its own angle and drawn out to its own length, from round
  // flecks to short dashes, so neighbours never line up as parallel scratches.
  float sa = ( waterHash( sh * 29.3 + 2.9 ) - 0.5 ) * 2.4;
  vec2 sm = mat2( cos( sa ), sin( sa ), -sin( sa ), cos( sa ) ) * ( ( sf - so ) * vec2( 0.09, 0.035 ) );
  sm.x /= mix( 1.0, 2.4, waterHash( sh * 41.7 + 6.3 ) );
  float sr = mix( 0.005, 0.011, waterHash( sh * 17.9 + 8.1 ) );
  float speck = 1.0 - smoothstep( sr * 0.5, sr, length( sm ) );
  waterFoam = speck * step( 1.0 - foamMask * 0.6, sh );
  float speckFade = 1.0 - smoothstep( 0.01, 0.025, pix );
  // Too fine to hold far away: a faint, even lightening there instead of crawling specks.
  waterFoam = mix( waterFoam, foamMask * 0.12, 1.0 - speckFade );
  waterN = normalize( vec3( -slope.x, 1.0, -slope.y ) );
  // The lights see a partly calmed normal and a slightly rough surface: on the full ripple slope a
  // glossy sun highlight picked out every crest, a marbled, engraved pattern rather than glints.
  // By day only: at night the flashlight's and the moon's glints on the full ripples are what make
  // dark water read, and no sun picks out the crests.
  float dayLight = waterDay;
  normal = normalize( ( viewMatrix * vec4( normalize( mix( vec3( 0.0, 1.0, 0.0 ), waterN, mix( 1.0, 0.6, dayLight ) ) ), 0.0 ) ).xyz );
  // Normals that turn faster than a pixel would sparkle and crawl: widen the highlight there.
  // At night a little rougher still: a flashlight held near the eye only mirrors back off a
  // ripple tilted right at you, so a sharp highlight shows almost nowhere. A broader lobe, still
  // shaped by the ripples, gives a broken, moving sheen where the beam falls.
  roughnessFactor = max( max( roughnessFactor, mix( 0.36, 0.24, dayLight ) ), min( 0.5, length( fwidth( waterN ) ) * 3.0 ) );
  waterFoam = clamp( waterFoam, 0.0, 1.0 );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.6, 0.62, 0.6 ), waterFoam * 0.7 );
  diffuseColor.rgb *= 1.0 - 0.45 * waterAnkle;
  // Foam and the stirred water at the legs hold where the water itself shows (never on the
  // see-through edge, where they would sit on dry-looking ground).
  float showing = smoothstep( 0.15, 0.45, waterEdge );
  diffuseColor.a = max( diffuseColor.a, max( waterFoam * 0.7, waterAnkle * 0.8 ) * showing );
}`;

/*
 * Glints, after the lights: the sun's or moon's highlight on the ripples, soft-clipped below a
 * ceiling set by how bright the sky is. In daylight a glint stays a bright sheen and never clips
 * to white (the sky's own brightness is the reference, whatever the weather); at night the dark
 * sky leaves the ceiling high, so moon and flashlight glints still sparkle on black water.
 */
const FRAGMENT_GLINT = /* glsl */ `#include <lights_fragment_end>
{
  #ifdef USE_FOG
    vec3 glintFog = fogColor;
  #else
    vec3 glintFog = vec3( 0.2, 0.22, 0.24 );
  #endif
  float skyL = dot( mix( glintFog, uSkyHorizon, uSkySet ), vec3( 0.2126, 0.7152, 0.0722 ) );
  float ceilingS = mix( 3.0, ${GLINT_DAY_CEILING.toFixed(2)} + skyL * 0.5, smoothstep( 0.05, 0.25, skyL ) );
  float peak = max( max( reflectedLight.directSpecular.r, reflectedLight.directSpecular.g ), reflectedLight.directSpecular.b );
  reflectedLight.directSpecular *= 1.0 / ( 1.0 + peak / ceilingS );
}`;

/* Fresnel reflection of the sky/fog, after lighting. */
const FRAGMENT_REFLECT = /* glsl */ `{
  vec3 waterV = normalize( cameraPosition - vWaterWorld );
  float cosT = clamp( dot( waterN, waterV ), 0.0, 1.0 );
  // A little more than Schlick's 2% looking straight down: the sky's streaks show even from the
  // follow camera above a player standing in the water.
  float waterNight = 1.0 - waterDay;
  // At night more of what reaches the eye off dark water is the sky's reflection, the only light
  // there is: a higher floor, so a soft sheen outlines the stream by moonlight.
  float fresnel = mix( 0.15, 0.32, waterNight ) + mix( 0.85, 0.68, waterNight ) * pow( 1.0 - cosT, 5.0 );
  // The reflected ray: low, it meets the dark treeline and the far bank; higher, the pale band
  // above the trees and then the sky. The ripples swing it between the two, which is what makes
  // water read as water: streaks of sky broken by dark.
  // Along a partly calmed normal: the full ripple slope swings the ray across the whole dark-to-sky
  // ramp, which etched every ripple as a fine contour line (an engraved, fingerprint look).
  vec3 waterR = reflect( -waterV, normalize( mix( vec3( 0.0, 1.0, 0.0 ), waterN, 0.55 ) ) );
  #ifdef USE_FOG
    vec3 waterFog = fogColor;
  #else
    vec3 waterFog = vec3( 0.2, 0.22, 0.24 );
  #endif
  vec3 horizon = mix( waterFog, uSkyHorizon, uSkySet );
  vec3 high = mix( waterFog * 1.1, mix( uSkyZenith, uSkyCloud, 0.5 ), uSkySet );
  // The sky is several times brighter than the ground it lights (the fog colour is a lit-ground
  // match), so even a few per cent of it reflected reads as a sheen on the water.
  // A gradient across the whole band (brighter low, dimmer overhead), so every ripple swings the
  // reflection between light and shade, not only those that reach the treeline.
  vec3 waterSky = mix( horizon * 1.15, high, smoothstep( 0.25, 0.75, waterR.y ) )
    * ( 1.25 * mix( 1.3, 0.75, smoothstep( 0.2, 0.95, waterR.y ) ) );
  vec3 waterRefl = mix( horizon * 0.22, waterSky, smoothstep( 0.06, 0.32, waterR.y ) );
  // The forest overhead, reflected: where the reflected ray climbs into the canopy, broken dark
  // patches of leaves and boughs against the pale sky. Sampled where that ray meets a canopy
  // ~9 m up, so the pattern slides with parallax as the camera moves, like a real reflection.
  // Looked up along a calmer normal (the ripples only nudge it), so the patches stay soft shapes
  // instead of the ripples drawing fine contour lines across them.
  vec3 calmR = reflect( -waterV, normalize( mix( vec3( 0.0, 1.0, 0.0 ), waterN, 0.35 ) ) );
  vec2 canopyAt = vWaterWorld.xz + calmR.xz / max( calmR.y, 0.15 ) * 9.0;
  float canopy = smoothstep( 0.25, 0.8, texture2D( uWaterNormal, canopyAt / 4.5 + 0.17 ).a )
    * smoothstep( 0.12, 0.35, calmR.y ) * ( 1.0 - smoothstep( 0.8, 0.98, calmR.y ) );
  waterRefl = mix( waterRefl, horizon * 0.2, canopy * 0.75 );
  float edge = waterEdge;
  outgoingLight = mix( outgoingLight, waterRefl, fresnel * 0.9 * ( 1.0 - waterFoam * 0.6 ) );
  // Looking down into it near the feet, the bed shows through, most where the reflection is
  // weakest; by day the body's own colour carries it.
  diffuseColor.a *= mix( 1.0, 0.55 + 0.45 * fresnel, waterNight );
  // Flow lines: a faint lift towards the reflected sky, tinted by it, not painted white.
  outgoingLight = mix( outgoingLight, waterSky * 0.85 + outgoingLight * 0.3, waterStreak * 0.22 );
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
      .replace('#include <lights_fragment_end>', FRAGMENT_GLINT)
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
