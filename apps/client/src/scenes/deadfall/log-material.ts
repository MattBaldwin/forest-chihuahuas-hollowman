import { Color, FrontSide, MeshStandardMaterial, type Texture } from 'three';
import { setLampCeiling } from '../../engine/look/lamp-ceiling';
import type { PbrMaps } from '../../engine/lighting/campfire-maps';
import { barkMaps } from '../flora/textures';

/** Moss: dull olive, from the fallen-hardwood node's palette (late summer, #258). */
const MOSS = new Color('#4f5c30');
/** Lichen flecks: pale grey-green. */
const LICHEN = new Color('#8f9a86');

/**
 * The deadfall log material (#247): scanned PBR bark, with moss on the top and damp darkening
 * on the ground side worked out in world space (so a log's roll and pitch never put moss
 * underneath), lichen flecks on the flanks, and bare wood on sawn and snapped ends.
 *
 * Per vertex: `wood` (1 = end grain or splinters, drawn in the vertex colour without the
 * bark texture). Per instance: `instanceLog` = (moss amount 0..1, bark tint).
 */
export interface LogMaterial {
  material: MeshStandardMaterial;
  /** Swap in the scanned bark (albedo, normal, roughness) once it has loaded. */
  useBark(maps: PbrMaps): void;
  dispose(): void;
}

export function createLogMaterial(moss: Texture | null = null): LogMaterial {
  const fallback = barkMaps();
  const m = new MeshStandardMaterial({
    name: 'deadfall-log',
    // The procedural bark is pale and is toned down; the scanned one is already dark.
    color: '#8c7b69',
    roughness: 0.92,
    map: fallback.map,
    normalMap: fallback.normalMap,
    vertexColors: true,
    // Cast from the light-facing side. By default three draws a caster's back faces into the
    // shadow map, which for a round log is its underside; the key light's normal bias then lifts
    // the ground's shadow lookup inside the log, in front of that surface, and a lit strip
    // opened between the log and its shadow, so the log looked like it floated. From the
    // front faces, everything under the log is shadowed; the same normal bias keeps the lit top
    // free of acne.
    shadowSide: FrontSide,
  });
  // Pale, weathered wood: a little under other props, so its grain holds in the beam.
  setLampCeiling(m, { knee: 2, max: 4.5 });
  const uniforms = {
    ...(moss ? { uMossMap: { value: moss } } : {}),
    uMoss: { value: MOSS.clone() },
    uLichen: { value: LICHEN.clone() },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float wood;
        attribute vec2 instanceLog;
        varying float vWood;
        varying vec2 vLog;
        varying vec3 vLogPos;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vec4 logPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          logPos = instanceMatrix * logPos;
          vLog = instanceLog;
        #else
          vLog = vec2(0.5, 1.0);
        #endif
        vLogPos = (modelMatrix * logPos).xyz;
        vWood = wood;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${moss ? 'uniform sampler2D uMossMap;' : ''}
        uniform vec3 uMoss;
        uniform vec3 uLichen;
        varying float vWood;
        varying vec2 vLog;
        varying vec3 vLogPos;
        float logHash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        float logNoise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(logHash(i), logHash(i + vec3(1.0, 0.0, 0.0)), f.x),
                mix(logHash(i + vec3(0.0, 1.0, 0.0)), logHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
            mix(mix(logHash(i + vec3(0.0, 0.0, 1.0)), logHash(i + vec3(1.0, 0.0, 1.0)), f.x),
                mix(logHash(i + vec3(0.0, 1.0, 1.0)), logHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
            f.z);
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `// Which way this point of the log faces, in the world: up is where moss grows.
        vec3 logN = inverseTransformDirection(normalize(vNormal), viewMatrix);
        // Bent and layered, off the world's axes: a cell of plain noise ends in a straight line, and
        // on a log lying along an axis that cut the moss off square.
        vec3 logAt = vec3(0.8 * vLogPos.x + 0.6 * vLogPos.z, vLogPos.y, 0.8 * vLogPos.z - 0.6 * vLogPos.x);
        logAt += 0.3 * vec3(logNoise(logAt.yzx * 5.3), logNoise(logAt.zxy * 5.3 + 9.1), logNoise(logAt * 5.3 + 4.7));
        float logBroad = 0.68 * logNoise(logAt * 2.7) + 0.32 * logNoise(logAt * 7.9 + 2.3);
        float logFine = logNoise(vLogPos * 13.0 + 3.7);
        float logUp = logN.y + (logBroad - 0.5) * 1.1;
        // More moss lowers the line it grows down to; patchy at its edge.
        float mossLine = 0.92 - vLog.x * 0.6;
        float mossMask = smoothstep(mossLine, mossLine + 0.22, logUp) * (1.0 - vWood);
        float lichenMask = step(0.86, logFine) * smoothstep(-0.3, 0.2, logN.y) * (1.0 - mossMask)
          * (1.0 - vWood) * 0.8;
        // The ground side stays damp and dark.
        float dampMask = smoothstep(0.1, -0.75, logN.y);
        // The scanned bark is dark: lifted a little so it reads in the fog.
        vec3 barkColor = diffuseColor.rgb * vColor.rgb * vLog.y * 1.25;
        // The scan is a living pine's red bark: a fallen log has weathered to grey-brown.
        float barkGrain = dot(barkColor, vec3(0.3, 0.6, 0.1));
        barkColor = mix(vec3(barkGrain) * vec3(1.16, 0.98, 0.76), barkColor, 0.3);
        vec3 mossColor = uMoss * (0.6 + 0.8 * logFine) * (0.75 + 0.5 * logBroad);
        ${
          moss
            ? `// The forest floor's own moss scan, laid over the log from above.
        float mossScan = dot(texture2D(uMossMap, vLogPos.xz * 0.75 + vLogPos.y * 0.4).rgb,
          vec3(0.3, 0.6, 0.1));
        mossColor = uMoss * (0.25 + 1.5 * smoothstep(0.0, 0.16, mossScan)) * (0.75 + 0.5 * logBroad);
        // It thins out along the ridges of the bark instead of ending in a soft line.
        mossMask = smoothstep(0.25, 0.75, mossMask + (smoothstep(0.01, 0.12, mossScan) - 0.5) * 0.7);`
            : ''
        }
        barkColor = mix(barkColor, mossColor, mossMask);
        // Lichen lets the bark's grain through.
        barkColor = mix(barkColor, uLichen * (0.35 + 2.2 * barkGrain), lichenMask * 0.6);
        // Bare wood: the vertex colour alone (the bark texture does not reach end grain).
        // The darkest growth rings are lifted: from a few steps off they ran together into black.
        vec3 woodColor = mix(vColor.rgb, vec3(0.2, 0.15, 0.1), 0.35) * (0.8 + 0.35 * logFine);
        diffuseColor.rgb = mix(barkColor, woodColor, vWood) * (1.0 - 0.5 * dampMask);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.97, mossMask);
        roughnessFactor = mix(roughnessFactor, 0.86, vWood);
        roughnessFactor *= 1.0 - 0.22 * dampMask;`,
      )
      // In deep shade by day the canopy leaves almost no sky light, and a log went flat black.
      // Light still filters down from above: it shows the round of the log and the bark's relief.
      .replace(
        '#include <aomap_fragment>',
        `#include <aomap_fragment>
        #ifdef USE_FOG
        {
          float logSky = inverseTransformDirection(normal, viewMatrix).y * 0.5 + 0.5;
          // A cut end stands upright and is often turned from the light altogether: pale bare wood
          // is the last thing to go black, so it gets as much as the log's top, in any shade.
          logSky = mix(logSky, max(logSky, 0.85), vWood);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * hfDay
            * max(clamp(vHfShade, 0.0, 1.0), 0.6 * vWood) * (1.0 + 0.8 * vWood)
            * vec3(0.2, 0.23, 0.2) * (0.12 + 0.88 * logSky * logSky);
        }
        #endif`,
      );
  };
  m.customProgramCacheKey = () => (moss ? 'deadfall-log-moss' : 'deadfall-log');
  return {
    material: m,
    useBark(maps) {
      m.map = maps.map;
      m.normalMap = maps.normalMap;
      m.roughnessMap = maps.roughnessMap ?? null;
      m.color.set(maps.roughnessMap ? '#ffffff' : '#8c7b69');
      m.roughness = maps.roughnessMap ? 1 : 0.92;
      m.needsUpdate = true;
    },
    dispose() {
      m.dispose();
    },
  };
}
