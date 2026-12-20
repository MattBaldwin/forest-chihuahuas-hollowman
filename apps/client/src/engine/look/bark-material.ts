import { MeshStandardMaterial } from 'three';

/**
 * A rough bark surface for generated creature meshes (#137). The base colour comes from vertex
 * colours (crevices baked darker); the shader adds fine bark relief the triangle budget cannot
 * carry: long fibrous ridges and knots from 3D noise of the bind-pose position, so the bark
 * stays stuck to the body as it bends. It only bumps the normal and darkens grooves; it never
 * emits light.
 */
export function createBarkMaterial(
  opts: { scale?: number; strength?: number; sheen?: number } = {},
) {
  const scale = opts.scale ?? 1;
  const strength = opts.strength ?? 1;
  const sheen = opts.sheen ?? 0.12;
  const m = new MeshStandardMaterial({
    color: '#ffffff',
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
  });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.barkScale = { value: scale };
    shader.uniforms.barkStrength = { value: strength };
    shader.uniforms.barkSheen = { value: sheen };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBarkRest;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBarkRest = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vBarkRest;
uniform float barkScale;
uniform float barkStrength;
uniform float barkSheen;
float barkHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float barkNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(barkHash(i), barkHash(i + vec3(1, 0, 0)), f.x),
        mix(barkHash(i + vec3(0, 1, 0)), barkHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(barkHash(i + vec3(0, 0, 1)), barkHash(i + vec3(1, 0, 1)), f.x),
        mix(barkHash(i + vec3(0, 1, 1)), barkHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float barkHeight(vec3 p) {
  p *= barkScale;
  // Long fibres along the limbs, cut by finer cracks, with the odd knot.
  float fibre = 1.0 - abs(2.0 * barkNoise(p * vec3(60.0, 9.0, 60.0)) - 1.0);
  float crack = 1.0 - abs(2.0 * barkNoise(p * vec3(140.0, 30.0, 140.0)) - 1.0);
  float knot = smoothstep(0.72, 0.9, barkNoise(p * 14.0));
  return fibre * 0.65 + crack * 0.35 - knot * 0.6;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float barkH = barkHeight(vBarkRest);
diffuseColor.rgb *= mix(0.08, 1.4, pow(clamp(barkH, 0.0, 1.0), 1.6));`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
// Bark is dull: almost none of the 4% sheen of a smooth dielectric, so a flashlight finds dark
// wood rather than a pale, dusty shine.
material.specularColor *= barkSheen;
material.specularF90 *= barkSheen;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 dpdx = dFdx(-vViewPosition);
  vec3 dpdy = dFdy(-vViewPosition);
  float dhx = dFdx(barkH) * 0.008 * barkStrength;
  float dhy = dFdy(barkH) * 0.008 * barkStrength;
  vec3 r1 = cross(dpdy, normal);
  vec3 r2 = cross(normal, dpdx);
  float det = dot(dpdx, r1);
  vec3 grad = sign(det) * (dhx * r1 + dhy * r2);
  normal = normalize(abs(det) * normal - grad);
}`,
      );
  };
  m.customProgramCacheKey = () => 'bark-material';
  return m;
}
