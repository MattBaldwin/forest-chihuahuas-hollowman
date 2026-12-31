/**
 * What blood on the ground does with the light (#310). Lit like anything else it took the light's
 * colour: under the sun the dark red of a pool was a black hole in the meadow, by the moon and in a
 * torch's beam too. Here the light decides only how bright the blood is, never its hue, up to a
 * ceiling; and it is a stain: the ground shows through it, more so where soil or a blade stands out
 * of its thin edge.
 */
import type { MeshStandardMaterial } from 'three';

/** The most it covers of the ground under it: the rest shows through, so no pool is a hole. */
const COVERS = 0.82;
/** Of the light on it, how much it gives back at the most. */
const BRIGHTEST = 1.6;
/** Mostly the red in the light, as for any red thing. */
const WEIGHTS = [0.72, 0.23, 0.05] as const;
/** A wet glint, tinted, so that it never turns to milk; no brighter than this. */
const GLINT = [0.12, 0.03, 0.02] as const;

const vec = (v: readonly number[]) => `vec3( ${v.map((n) => n.toFixed(3)).join(', ')} )`;

const STAINS = /* glsl */ `#include <map_fragment>
  float bloodSoil = bloodNoise( vBloodAt * 34.0 ) * 0.6 + bloodNoise( vBloodAt.yx * vec2( 120.0, 71.0 ) ) * 0.4;
  float bloodThick = diffuseColor.a;
  diffuseColor.a = ${COVERS.toFixed(3)} * smoothstep( 0.0, 0.34, bloodThick - 0.16 - ( bloodSoil - 0.35 ) * 0.62 * ( 1.0 - bloodThick * 0.75 ) );
  // (White to the lights: what comes back is how much falls on it.)
  vec3 bloodColor = vColor.rgb * diffuseColor.rgb;
  diffuseColor.rgb = vec3( 1.0 );`;

const LIT = /* glsl */ `
  float bloodLight = dot( totalDiffuse, ${vec(WEIGHTS)} );
  float bloodShine = dot( totalSpecular, ${vec(WEIGHTS)} );
  outgoingLight = bloodColor * ( ${BRIGHTEST.toFixed(3)} * bloodLight / ( ${BRIGHTEST.toFixed(3)} + bloodLight ) )
    + ${vec(GLINT)} * bloodShine / ( 0.2 + bloodShine );
  #include <opaque_fragment>`;

/** Makes `m`, the lit material of the marks on the ground, blood. */
export function asBlood<M extends MeshStandardMaterial>(m: M): M {
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vBloodAt;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vBloodAt = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vBloodAt;
        float bloodHash( vec2 p ) {
          vec3 q = fract( vec3( p.xyx ) * 0.1031 );
          q += dot( q, q.yzx + 33.33 );
          return fract( ( q.x + q.y ) * q.z );
        }
        float bloodNoise( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( bloodHash( i ), bloodHash( i + vec2( 1.0, 0.0 ) ), f.x ),
            mix( bloodHash( i + vec2( 0.0, 1.0 ) ), bloodHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
        }`,
      )
      .replace('#include <map_fragment>', STAINS)
      .replace('#include <color_fragment>', '')
      .replace('#include <opaque_fragment>', LIT);
  };
  m.customProgramCacheKey = () => 'ground-blood';
  return m;
}
