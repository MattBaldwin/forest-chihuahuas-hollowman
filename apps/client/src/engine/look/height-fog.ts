import {
  Color,
  FogExp2,
  type Material,
  type Object3D,
  type Scene,
  SRGBColorSpace,
  Vector3,
} from 'three';
import { glDebugFlags } from '../debug/gl-debug-flags';
import { kelvinToRgb, PALETTE } from '../palette';
import type { LookSettings } from './look-settings';

/**
 * Exponential height fog that turns amber inside the fire's light radius.
 * It patches the built-in fog chunks of every material under a root (via
 * onBeforeCompile) and drives them from one set of shared uniforms, so a
 * single update retunes the whole scene. `scene.fog` stays a FogExp2 so
 * three.js keeps managing `fogColor` and `fogDensity`.
 */
/**
 * The presence fog's depth (metres of fog) along a view ray (#137): the first `len` metres of
 * the ray from `ro` along the unit vector `rd`, through a sphere of `radius` round `center`. The
 * density inside, `15/8 (1 - r²/R²)²`, falls smoothly to 0 at the rim, so a ray that grazes the
 * rim picks up almost no fog and the sphere never shows a hard silhouette. A ray straight
 * through the centre gets `2R`, as a uniform sphere of density 1 would. The fog shader computes
 * the same (`hfPresenceChord`).
 */
export function presenceFogDepth(
  ro: readonly [number, number, number],
  rd: readonly [number, number, number],
  len: number,
  center: readonly [number, number, number],
  radius: number,
): number {
  const ox = ro[0] - center[0];
  const oy = ro[1] - center[1];
  const oz = ro[2] - center[2];
  const b = ox * rd[0] + oy * rd[1] + oz * rd[2];
  const r2 = radius * radius;
  const h2 = b * b - (ox * ox + oy * oy + oz * oz - r2);
  if (h2 <= 0) return 0;
  const h = Math.sqrt(h2);
  const s0 = Math.max(-h, b);
  const s1 = Math.min(h, len + b);
  if (s1 <= s0) return 0;
  const f = (x: number) => x * (h2 * h2 - (2 / 3) * h2 * x * x + 0.2 * x ** 4);
  return (1.875 * (f(s1) - f(s0))) / (r2 * r2);
}

export class HeightFog {
  readonly fog: FogExp2;
  readonly uniforms = {
    hfFalloff: { value: 0.35 },
    hfBaseHeight: { value: 0 },
    hfFirePos: { value: new Vector3() },
    hfFireRadius: { value: 8 },
    hfFireTint: { value: 0.6 },
    hfFireColor: { value: new Color() },
    /** A creature's presence (#137): a sphere of thicker fog around it. Density 0 = none. */
    hfPresencePos: { value: new Vector3() },
    hfPresenceRadius: { value: 1 },
    hfPresenceDensity: { value: 0 },
  };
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
    const { r, g, b } = kelvinToRgb(look.fire.kelvin);
    u.hfFireColor.value.setRGB(r, g, b).multiplyScalar(f.brightness * 1.6);
  }

  /**
   * Thicken the fog in a sphere around a creature (`presence` content: `fogDensity` per metre
   * of view ray inside `fogRadius`). Pass density 0 to clear it.
   */
  setPresence(center: Vector3, radius: number, density: number): void {
    this.uniforms.hfPresencePos.value.copy(center);
    this.uniforms.hfPresenceRadius.value = radius;
    this.uniforms.hfPresenceDensity.value = density;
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
    const previous = material.onBeforeCompile.bind(material);
    material.onBeforeCompile = (shader, renderer) => {
      previous(shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <fog_pars_vertex>',
          '#include <fog_pars_vertex>\n#ifdef USE_FOG\nvarying vec3 vHfWorld;\n#endif',
        )
        .replace('#include <fog_vertex>', HF_VERTEX);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <fog_pars_fragment>', HF_PARS_FRAGMENT)
        .replace('#include <fog_fragment>', HF_FRAGMENT);
    };
    const previousKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${previousKey()}|hfog`;
    material.needsUpdate = true;
  }
}

const HF_VERTEX = /* glsl */ `#include <fog_vertex>
#ifdef USE_FOG
  vec4 hfWorld = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    hfWorld = instanceMatrix * hfWorld;
  #endif
  vHfWorld = ( modelMatrix * hfWorld ).xyz;
#endif`;

const HF_PARS_FRAGMENT = /* glsl */ `#include <fog_pars_fragment>
#ifdef USE_FOG
  varying vec3 vHfWorld;
  uniform float hfFalloff;
  uniform float hfBaseHeight;
  uniform vec3 hfFirePos;
  uniform float hfFireRadius;
  uniform float hfFireTint;
  uniform vec3 hfFireColor;
  uniform vec3 hfPresencePos;
  uniform float hfPresenceRadius;
  uniform float hfPresenceDensity;
  // Fog depth (metres) along the first 'len' metres of the view ray from the presence sphere,
  // whose density 15/8 (1 - r²/R²)² falls smoothly to 0 at the rim, so the sphere has no
  // visible silhouette. Mirrors presenceFogDepth() in height-fog.ts.
  float hfPresenceF( float s, float h2 ) {
    float s2 = s * s;
    return s * ( h2 * h2 - 2.0 / 3.0 * h2 * s2 + 0.2 * s2 * s2 );
  }
  float hfPresenceChord( vec3 ro, vec3 rd, float len ) {
    vec3 oc = ro - hfPresencePos;
    float b = dot( oc, rd );
    float r2 = hfPresenceRadius * hfPresenceRadius;
    float h2 = b * b - ( dot( oc, oc ) - r2 );
    if ( h2 <= 0.0 ) return 0.0;
    float h = sqrt( h2 );
    // s: distance along the ray from the point nearest the centre.
    float s0 = max( -h, b );
    float s1 = min( h, len + b );
    if ( s1 <= s0 ) return 0.0;
    return 1.875 * ( hfPresenceF( s1, h2 ) - hfPresenceF( s0, h2 ) ) / ( r2 * r2 );
  }
  float hfFireWeight( vec3 p ) {
    return 1.0 - smoothstep( hfFireRadius * 0.35, hfFireRadius, distance( p.xz, hfFirePos.xz ) );
  }
#endif`;

/* Analytic exponential height fog along the view ray, then an amber tint
   weighted towards the far end of the ray inside the fire radius. */
const HF_FRAGMENT = /* glsl */ `#ifdef USE_FOG
  vec3 hfRay = vHfWorld - cameraPosition;
  float hfDist = length( hfRay );
  float hfY0 = max( cameraPosition.y - hfBaseHeight, 0.0 );
  float hfDy = hfRay.y * hfFalloff;
  float hfShape = abs( hfDy ) > 1e-3 ? ( 1.0 - exp( -hfDy ) ) / hfDy : 1.0;
  float hfAmount = hfDist * exp( -hfFalloff * hfY0 ) * hfShape;
  // A creature's presence: extra fog along the part of the ray inside its sphere, heaviest
  // low down, where the moonlit mist pools.
  float hfPresence = 0.0;
  if ( hfPresenceDensity > 0.0 && hfDist > 1e-3 ) {
    vec3 hfDir = hfRay / hfDist;
    float hfChord = hfPresenceChord( cameraPosition, hfDir, hfDist );
    float hfMidY = max( vHfWorld.y - hfBaseHeight, 0.0 );
    hfPresence = hfPresenceDensity * hfChord * exp( -0.35 * hfMidY );
  }
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( -fogDensity * hfAmount - hfPresence );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, hfDist );
  #endif
  // Mostly where the fogged point is, a little where the camera stands: fog around the fire
  // glows amber while the treeline beyond stays cold even when you look from the camp.
  float hfAmber = ( 0.8 * hfFireWeight( vHfWorld ) + 0.2 * hfFireWeight( cameraPosition ) ) * hfFireTint;
  vec3 hfColor = mix( fogColor, hfFireColor, clamp( hfAmber, 0.0, 1.0 ) );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, hfColor, clamp( fogFactor, 0.0, 1.0 ) );
#endif`;
