import type { Texture } from 'three';
import {
  Color,
  DataTexture,
  FogExp2,
  type Material,
  MathUtils,
  type Object3D,
  type Scene,
  RGFormat,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
} from 'three';
import { glDebugFlags } from '../debug/gl-debug-flags';
import { kelvinToRgb, PALETTE } from '../palette';
import {
  applyLampCeiling,
  expectLampCeiling,
  LAMP_PARS_FRAGMENT,
  levelLamps,
} from './lamp-ceiling';
import type { LookSettings } from './look-settings';
import { MOON_DIRECTION } from './night-sky';

/** Where the forest's canopy closes over the ground (see `scenes/forest/canopy-shade.ts`). */
export interface CanopyShadeMap {
  /** R = shade (0..1), G = ground height. */
  texture: Texture;
  /** World x and z of the texture's corner, and 1 / its side in metres. */
  rect: readonly [number, number, number];
  /** Ground height at G = 0 and the metres G spans. */
  heights: readonly [number, number];
}

function openSky(): DataTexture {
  const t = new DataTexture(new Uint8Array([0, 0]), 1, 1, RGFormat);
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/**
 * How much more night sky light the forest gets away from the camp fire: close to the viewer, and
 * far off (#259 review: on a phone, the player's legs and the ground they walked on were lost in
 * the trees' shadows). Only the sky's light is raised: the moon, lamps and the fog are unchanged,
 * and it fades with distance, so it stays black between the far trunks. The owner-view captures
 * measure it (`scripts/owner-view-shots.ts`).
 */
export const NIGHT_FILL = { near: 6, far: 1 } as const;

/**
 * Exponential height fog that turns amber inside the fire's light radius.
 * It patches the built-in fog chunks of every material under a root (via
 * onBeforeCompile) and drives them from one set of shared uniforms, so a
 * single update retunes the whole scene. `scene.fog` stays a FogExp2 so
 * three.js keeps managing `fogColor` and `fogDensity`. The same patch levels off lamps
 * (`lamp-ceiling.ts`).
 */
export class HeightFog {
  readonly fog: FogExp2;
  readonly uniforms = {
    hfFalloff: { value: 0.35 },
    hfBaseHeight: { value: 0 },
    hfFirePos: { value: new Vector3() },
    hfFireRadius: { value: 8 },
    hfFireTint: { value: 0.6 },
    hfFireColor: { value: new Color() },
    /** Daylight 0..1: haze and canopy shade fade in with it, so night is untouched. */
    hfDay: { value: 0 },
    hfHazeColor: { value: new Color() },
    hfHazeDistance: { value: 200 },
    hfSunDir: { value: MOON_DIRECTION.clone() },
    hfSunColor: { value: new Color() },
    hfShade: { value: 0 },
    hfShadeMap: { value: openSky() as Texture },
    hfShadeRect: { value: new Vector4(0, 0, 0, 0) },
    hfShadeHeight: { value: new Vector2(0, 1) },
    hfNightFill: { value: new Vector2(NIGHT_FILL.near, NIGHT_FILL.far) },
  };
  private readonly noShade = this.uniforms.hfShadeMap.value;
  private readonly patched = new WeakSet<Material>();

  constructor(scene: Scene) {
    this.fog = new FogExp2(PALETTE.fog, 0.04);
    scene.fog = this.fog;
  }

  /** Apply look settings; `fireStrength` (0..1) scales the amber with the fire's current output. */
  update(look: LookSettings, firePosition: Vector3, fireRadius: number, fireStrength = 1): void {
    const f = look.fog;
    // `?debug=gl&nofog` clears the fog to bisect a broken frame (#191).
    this.fog.density = glDebugFlags().nofog ? 0 : f.density;
    this.fog.color
      .setRGB(f.color.r, f.color.g, f.color.b, SRGBColorSpace)
      .multiplyScalar(f.brightness);
    const u = this.uniforms;
    u.hfFalloff.value = f.heightFalloff;
    u.hfBaseHeight.value = f.baseHeight;
    u.hfFirePos.value.copy(firePosition);
    u.hfFireRadius.value = fireRadius;
    u.hfFireTint.value = f.fireTint * fireStrength;
    const day = look.day;
    u.hfDay.value = glDebugFlags().nofog ? 0 : look.sky.daylight;
    u.hfHazeColor.value
      .setRGB(day.haze.r, day.haze.g, day.haze.b, SRGBColorSpace)
      .multiplyScalar(day.hazeBrightness);
    u.hfHazeDistance.value = day.hazeDistance;
    u.hfSunColor.value
      .setRGB(day.sunColor.r, day.sunColor.g, day.sunColor.b, SRGBColorSpace)
      .multiplyScalar(day.sunGlow);
    u.hfShade.value = day.shade;
    const { r, g, b } = kelvinToRgb(look.fire.kelvin);
    u.hfFireColor.value.setRGB(r, g, b).multiplyScalar(f.brightness * 1.6);
  }

  /**
   * The colour that far-off things fade into for a viewer at `camera`: the fog, with the share of
   * the fire's amber the shader gives fog seen from near the fire. The painted treeline uses it, so
   * no gap between the last real trees shows a different colour (#259).
   */
  farColor(camera: Vector3, out: Color): Color {
    const u = this.uniforms;
    const near =
      1 -
      MathUtils.smoothstep(
        Math.hypot(camera.x - u.hfFirePos.value.x, camera.z - u.hfFirePos.value.z),
        u.hfFireRadius.value * 0.35,
        u.hfFireRadius.value,
      );
    const amber = Math.min(1, CAMERA_AMBER * near * u.hfFireTint.value);
    return out.copy(this.fog.color).lerp(u.hfFireColor.value, amber);
  }

  /** Darken daylight under closed canopy by this map (null = open sky everywhere). */
  setCanopyShade(map: CanopyShadeMap | null): void {
    const u = this.uniforms;
    u.hfShadeMap.value = map?.texture ?? this.noShade;
    if (map) u.hfShadeRect.value.set(map.rect[0], map.rect[1], map.rect[2], 0);
    if (map) u.hfShadeHeight.value.set(map.heights[0], map.heights[1]);
  }

  /** Patch every material under `root` (idempotent). */
  applyTo(root: Object3D): void {
    root.traverse((o) => {
      const m = (o as { material?: Material | Material[] }).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) this.patch(mat);
    });
  }

  patch(material: Material): void {
    if (this.patched.has(material) || !(material as { fog?: boolean }).fog) return;
    this.patched.add(material);
    expectLampCeiling(material);
    const previous = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      previous(shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <fog_pars_vertex>', HF_PARS_VERTEX)
        .replace('#include <fog_vertex>', HF_VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <fog_pars_fragment>', HF_PARS_FRAGMENT)
        .replace('#include <fog_fragment>', HF_FRAGMENT)
        .replace('#include <lights_fragment_begin>', HF_LIGHTS)
        .replace('#include <lights_fragment_end>', HF_LIGHTS_END);
      applyLampCeiling(material, shader);
    };
    const previousKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${previousKey()}|hfog`;
    material.needsUpdate = true;
  }
}

const HF_PARS_VERTEX = /* glsl */ `#include <fog_pars_vertex>
#ifdef USE_FOG
  varying vec3 vHfWorld;
  // How closed the canopy above is (0..1).
  centroid varying float vHfShade;
  uniform sampler2D hfShadeMap;
  uniform vec4 hfShadeRect;
  uniform vec2 hfShadeHeight;
#endif`;

const HF_VERTEX = /* glsl */ `#include <fog_vertex>
#ifdef USE_FOG
  vec4 hfWorld = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    hfWorld = instanceMatrix * hfWorld;
  #endif
  vHfWorld = ( modelMatrix * hfWorld ).xyz;
  // Closed canopy shades what is under it, not the crowns themselves.
  vec2 hfMap = textureLod( hfShadeMap, ( vHfWorld.xz - hfShadeRect.xy ) * hfShadeRect.z, 0.0 ).rg;
  float hfAbove = vHfWorld.y - ( hfShadeHeight.x + hfMap.y * hfShadeHeight.y );
  // Where the canopy is closed tight the dark climbs the trees, so from afar the stand is a gap.
  float hfDeep = smoothstep( 0.8, 0.97, hfMap.x );
  vHfShade = smoothstep( 0.35, 0.97, hfMap.x )
    * ( 1.0 - smoothstep( 4.0 + 5.0 * hfDeep, 14.0 + 12.0 * hfDeep, hfAbove ) );
#endif`;

/**
 * The least light by day on anything in the world, as light from the sky above (#259 review: shaded
 * sides of boulders and log ends were solid black). It only lifts what is darker than this. Deep in
 * closed thickets it eases off with distance: the dark places are meant to be dark.
 */
export const DAY_FLOOR = { light: 0.1, thicket: 0.15 } as const;

/* Under closed canopy: far less sky light, and beyond the shadow map's reach, no sun. */
const HF_LIGHTS = /* glsl */ levelLamps().replace(
  'getDirectionalLightInfo( directionalLight, directLight );',
  `getDirectionalLightInfo( directionalLight, directLight );
		#ifdef USE_FOG
			directLight.color *= 1.0 - hfDay * hfShade * clamp( vHfShade, 0.0, 1.0 ) * mix( 0.55, 1.0, smoothstep( 14.0, 28.0, distance( vHfWorld, cameraPosition ) ) );
		#endif`,
);
const HF_LIGHTS_END = /* glsl */ `#include <lights_fragment_end>
#if defined( USE_FOG ) && defined( RE_IndirectDiffuse )
  // The eye makes out what is close by; a few steps further in there is nothing to see.
  float hfEye = distance( vHfWorld, cameraPosition );
  float hfClosed = clamp( vHfShade, 0.0, 1.0 );
  reflectedLight.indirectDiffuse *= max( 0.0, 1.0 - hfDay * hfShade * hfClosed * mix( 0.45, 1.12, smoothstep( 3.0, 24.0, hfEye ) ) );
  // At night, eyes used to the dark make out the ground and the figure close by (NIGHT_FILL).
  reflectedLight.indirectDiffuse *= 1.0 + ( 1.0 - hfDay ) * ( 1.0 - hfFireWeight( vHfWorld ) )
    * mix( hfNightFill.x, hfNightFill.y, smoothstep( 5.0, 22.0, hfEye ) );
  float hfUp = inverseTransformDirection( normal, viewMatrix ).y * 0.5 + 0.5;
  float hfThicket = smoothstep( 0.75, 1.0, hfClosed ) * smoothstep( 5.0, 20.0, hfEye );
  reflectedLight.indirectDiffuse = max( reflectedLight.indirectDiffuse, diffuseColor.rgb * hfDay
    * ( 0.45 + 0.55 * hfUp ) * mix( ${DAY_FLOOR.light.toFixed(3)}, ${(DAY_FLOOR.light * DAY_FLOOR.thicket).toFixed(3)}, hfThicket ) );
#endif`;

const HF_PARS_FRAGMENT = /* glsl */ `#include <fog_pars_fragment>${LAMP_PARS_FRAGMENT}
#ifdef USE_FOG
  varying vec3 vHfWorld;
  centroid varying float vHfShade;
  uniform float hfDay;
  uniform float hfShade;
  uniform vec2 hfNightFill;
  uniform vec3 hfHazeColor;
  uniform float hfHazeDistance;
  uniform vec3 hfSunDir;
  uniform vec3 hfSunColor;
  uniform float hfFalloff;
  uniform float hfBaseHeight;
  uniform vec3 hfFirePos;
  uniform float hfFireRadius;
  uniform float hfFireTint;
  uniform vec3 hfFireColor;
  float hfFireWeight( vec3 p ) {
    return 1.0 - smoothstep( hfFireRadius * 0.35, hfFireRadius, distance( p.xz, hfFirePos.xz ) );
  }
#endif`;

/** How much of the fire's amber in the fog depends on where the camera stands, not the fogged point. */
const CAMERA_AMBER = 0.2;

/* Analytic exponential height fog along the view ray, then an amber tint
   weighted towards the far end of the ray inside the fire radius. */
const HF_FRAGMENT = /* glsl */ `#ifdef USE_FOG
  vec3 hfRay = vHfWorld - cameraPosition;
  float hfDist = length( hfRay );
  float hfY0 = max( cameraPosition.y - hfBaseHeight, 0.0 );
  float hfDy = hfRay.y * hfFalloff;
  float hfShape = abs( hfDy ) > 1e-3 ? ( 1.0 - exp( -hfDy ) ) / hfDy : 1.0;
  float hfAmount = hfDist * exp( -hfFalloff * hfY0 ) * hfShape;
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( -fogDensity * hfAmount );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, hfDist );
  #endif
  // Mostly where the fogged point is, a little where the camera stands: fog around the fire
  // glows amber while the treeline beyond stays cold even when you look from the camp.
  float hfAmber = ( ${(1 - CAMERA_AMBER).toFixed(2)} * hfFireWeight( vHfWorld ) + ${CAMERA_AMBER.toFixed(2)} * hfFireWeight( cameraPosition ) ) * hfFireTint;
  vec3 hfColor = mix( fogColor, hfFireColor, clamp( hfAmber, 0.0, 1.0 ) );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hfColor, clamp( fogFactor, 0.0, 1.0 ) );
  // Day: clear air. Distance pales by depth, warmer towards the sun, and the dark places stay
  // dark holes in it.
  float hfSun = pow( max( dot( hfRay / max( hfDist, 1e-3 ), hfSunDir ), 0.0 ), 5.0 );
  float hfHaze = 1.0 - exp( - pow( hfDist / hfHazeDistance, 1.5 ) );
  hfHaze *= hfDay * ( 1.0 - 0.92 * clamp( hfDay * hfShade * vHfShade * 1.2, 0.0, 1.0 ) );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hfHazeColor + hfSunColor * hfSun, hfHaze );
#endif`;
