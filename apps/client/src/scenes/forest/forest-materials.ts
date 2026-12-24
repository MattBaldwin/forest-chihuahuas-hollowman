import {
  DoubleSide,
  type Material,
  MeshLambertMaterial,
  type MeshLambertMaterialParameters,
  MeshStandardMaterial,
  ShaderChunk,
  type Texture,
  Vector2,
} from 'three';
import type { ForestAtlas } from './cards';
import type { ForestMaps } from './forest-maps';

/** Shared by every swaying material: seconds of wind, and how much of it is day (0..1). */
export interface ForestWind {
  readonly fchWind: { value: number };
  readonly fchDay: { value: number };
}

/** How far a model bends in the wind (its own units, at height 1) and how much leaves flutter. */
interface Sway {
  bend: number;
  flutter: number;
}

const TREE_SWAY = { bend: 0.0045, flutter: 0.0016 };
const PLANT_SWAY = { bend: 0.05, flutter: 0.012 };

/**
 * Bends a model with height, so bark and leaves move together; leaves flutter on top. The amounts
 * are uniforms, so trees and plants share one program (each program costs a phone a compile).
 */
const swayChunk = (leaves: boolean) => /* glsl */ `#include <begin_vertex>
  {
    #ifdef USE_INSTANCING
      vec2 fchAt = instanceMatrix[3].xz;
    #else
      vec2 fchAt = vec2( 0.0 );
    #endif
    float fchPhase = fchAt.x * 0.13 + fchAt.y * 0.17;
    float fchGust = 0.65 + 0.35 * sin( fchWind * 0.31 + fchPhase * 0.4 );
    float fchBend = position.y * position.y * fchSway.x * fchGust;
    transformed.x += fchBend * sin( fchWind * 1.1 + fchPhase );
    transformed.z += fchBend * sin( fchWind * 0.83 + fchPhase * 1.7 );
    ${
      leaves
        ? `transformed += fchSway.y * fchGust * min( position.y * 3.0, 1.0 ) * vec3(
      sin( fchWind * 2.9 + position.y * 31.0 + fchPhase * 5.0 ),
      sin( fchWind * 3.7 + position.x * 37.0 + fchPhase * 3.0 ),
      sin( fchWind * 3.1 + position.z * 29.0 + fchPhase * 7.0 ) );`
        : ''
    }
  }`;

const SWAY_PARS = '#include <common>\nuniform float fchWind;\nuniform vec2 fchSway;';

/** Mipmaps thin out cut-out leaves; push their alpha back up with distance so crowns stay full. */
const ALPHA_BOOST = /* glsl */ `#include <map_fragment>
  {
    vec2 fchDx = dFdx( vMapUv ) * 1024.0;
    vec2 fchDy = dFdy( vMapUv ) * 1024.0;
    float fchMip = max( 0.0, 0.5 * log2( max( dot( fchDx, fchDx ), dot( fchDy, fchDy ) ) + 1e-6 ) );
    diffuseColor.a *= 1.0 + min( fchMip, 4.0 ) * fchCard.x;
  }`;

/** A cluster card seen nearly edge-on smears into a streak: let the cards behind it show. */
const EDGE_FADE = /* glsl */ `
  {
    vec3 fchFace = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
    float fchFacing = abs( dot( fchFace, normalize( vViewPosition ) ) );
    diffuseColor.a *= mix( 1.0, smoothstep( 0.12, 0.38, fchFacing ), fchCard.y );
  }`;

/** Leaves: light wraps round the crown, and sun behind a leaf glows through it. */
const LEAF_LIGHT = ShaderChunk.lights_lambert_pars_fragment.replace(
  'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
  /* glsl */ `float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35 );
	float fchThrough = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), 4.0 );
	reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor )
		* mix( vec3( 0.8 ), vec3( 0.95, 1.2, 0.4 ), fchDay ) * ( 0.16 + 1.1 * fchThrough );`,
);

function patch(
  material: Material,
  key: string,
  edit: (s: {
    vertexShader: string;
    fragmentShader: string;
    uniforms: Record<string, unknown>;
  }) => void,
) {
  material.onBeforeCompile = (shader) => edit(shader);
  material.customProgramCacheKey = () => key;
}

function leafMaterial(
  name: string,
  map: Texture | null,
  sway: Sway,
  wind: ForestWind,
  edgeOn = false,
) {
  const params: MeshLambertMaterialParameters = {
    name,
    vertexColors: true,
    alphaTest: 0.42,
    alphaToCoverage: true,
    side: DoubleSide,
  };
  if (map) params.map = map;
  const m = new MeshLambertMaterial(params);
  const fchSway = { value: new Vector2(sway.bend, sway.flutter) };
  // How much distance thickens the cut-outs, and whether cards fade when seen edge-on.
  const fchCard = { value: new Vector2(sway === PLANT_SWAY ? 0.1 : 0.28, edgeOn ? 1 : 0) };
  patch(m, `fch-leaf/${map ? 1 : 0}`, (shader) => {
    Object.assign(shader.uniforms, wind, { fchSway, fchCard });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', SWAY_PARS)
      .replace('#include <begin_vertex>', swayChunk(true));
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec2 fchCard;\nuniform float fchDay;',
      )
      // Moonlight takes the colour out of leaves.
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb = mix(
          dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 0.85, 1.05, 1.0 ),
          diffuseColor.rgb, 0.3 + 0.7 * fchDay );`,
      )
      .replace('#include <lights_lambert_pars_fragment>', LEAF_LIGHT)
      // Cards carry the crown's normal, so both faces are lit the same way.
      .replace(
        '#include <normal_fragment_begin>',
        '#include <normal_fragment_begin>\n  normal = normalize( vNormal );',
      );
    if (map)
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        ALPHA_BOOST + EDGE_FADE,
      );
  });
  return m;
}

export interface ForestMaterials {
  readonly wind: ForestWind;
  readonly bark: MeshLambertMaterial;
  readonly leaves: Readonly<Record<ForestAtlas, MeshLambertMaterial>>;
  /** Stems and caps of ground cover (plain vertex colour). */
  readonly stem: MeshLambertMaterial;
  /** What people left: site props under a film of grime (canvas, paint, cloth, wood). */
  readonly weathered: MeshStandardMaterial;
  dispose(): void;
}

/** Materials for the living forest. Without maps (tests) surfaces are plain vertex colours. */
export function createForestMaterials(maps: ForestMaps | null): ForestMaterials {
  const wind: ForestWind = { fchWind: { value: 0 }, fchDay: { value: 1 } };
  // Bark and stems are one program: `fchPlain` turns the bark scan off for smooth stems and caps.
  const solid = (name: string, sway: Sway, plain: number) => {
    const m = new MeshLambertMaterial({ name, vertexColors: true });
    if (maps) {
      m.map = maps.bark.map;
      m.normalMap = maps.bark.normalMap;
    }
    const fchSway = { value: new Vector2(sway.bend, sway.flutter) };
    const fchPlain = { value: plain };
    patch(m, 'fch-solid', (shader) => {
      Object.assign(shader.uniforms, wind, { fchSway, fchPlain });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', SWAY_PARS)
        .replace('#include <begin_vertex>', swayChunk(false));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float fchPlain;')
        .replace(
          '#include <map_fragment>',
          `vec4 fchTint = diffuseColor;
          #include <map_fragment>
          diffuseColor = mix( diffuseColor, fchTint, fchPlain );`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `vec3 fchSmooth = normal;
          #include <normal_fragment_maps>
          normal = normalize( mix( normal, fchSmooth, fchPlain ) );`,
        );
    });
    return m;
  };
  const bark = solid('forest-bark', TREE_SWAY, 0);
  const stem = solid('forest-stem', PLANT_SWAY, 1);
  const weathered = new MeshStandardMaterial({
    name: 'site-weathered',
    vertexColors: true,
    roughness: 0.92,
  });
  if (maps) {
    weathered.map = maps.ash.map;
    patch(weathered, 'fch-weathered', (shader) => {
      // Only the scan's light and dark: it streaks and stains the prop's own colour.
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `float fchGrime = dot( texture2D( map, vMapUv ).rgb, vec3( 0.3, 0.6, 0.1 ) );
        diffuseColor.rgb *= 0.68 + 0.5 * smoothstep( 0.02, 0.42, fchGrime );`,
      );
    });
  }
  const leaves = {
    canopy: leafMaterial('forest-canopy', maps?.canopy ?? null, TREE_SWAY, wind, true),
    needles: leafMaterial('forest-needles', maps?.needles ?? null, TREE_SWAY, wind),
    undergrowth: leafMaterial('forest-undergrowth', maps?.undergrowth ?? null, PLANT_SWAY, wind),
  };
  return {
    wind,
    bark,
    leaves,
    stem,
    weathered,
    dispose() {
      for (const m of [bark, stem, weathered, ...Object.values(leaves)]) m.dispose();
    },
  };
}

/**
 * The forest floor (#259): moss, leaf litter and ash scans blended by the terrain's `splat`
 * weights (x moss, y litter, z ash, w bare: rock, trail or wet earth in the vertex colour). The
 * blend follows the scans' own light and dark, so moss breaks up into clumps between the leaves
 * instead of cross-fading.
 */
export function createForestFloor(maps: ForestMaps): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    name: 'forest-floor',
    vertexColors: true,
    map: maps.moss.map,
    normalMap: maps.moss.normalMap,
    roughness: 0.94,
  });
  const extra = {
    fchLitter: { value: maps.litter.map },
    fchLitterN: { value: maps.litter.normalMap },
    fchAsh: { value: maps.ash.map },
    fchAshN: { value: maps.ash.normalMap },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, extra);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 splat;\nvarying vec4 vSplat;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSplat = splat;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        varying vec4 vSplat;
        uniform sampler2D fchLitter;
        uniform sampler2D fchLitterN;
        uniform sampler2D fchAsh;
        uniform sampler2D fchAshN;
        vec3 fchWeights = vec3( 0.0 );
        const mat2 FCH_TURN = mat2( 0.799, -0.602, 0.602, 0.799 );
        float fchMask( vec2 uv ) {
          float a = sin( uv.x * 0.37 + sin( uv.y * 0.23 ) * 2.1 );
          float b = sin( uv.y * 0.41 - sin( uv.x * 0.19 ) * 1.7 );
          return smoothstep( -0.45, 0.45, a * 0.6 + b * 0.4 );
        }
        // Two samples at different scales and turns hide the tiling.
        vec3 fchFloor( sampler2D tex, vec2 uv, float mask, vec2 dx, vec2 dy ) {
          vec3 a = textureGrad( tex, uv, dx, dy ).rgb;
          vec3 b = textureGrad( tex, FCH_TURN * uv * 0.613 + vec2( 0.37, 0.71 ), dx * 0.613, dy * 0.613 ).rgb;
          return mix( a, b, mask );
        }`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        vec2 fchDx = dFdx( vMapUv );
        vec2 fchDy = dFdy( vMapUv );
        float fchM = fchMask( vMapUv );
        vec3 fchA = vec3( 0.0 );
        vec3 fchB = vec3( 0.0 );
        vec3 fchC = vec3( 0.0 );
        if ( vSplat.x > 0.004 ) fchA = fchFloor( map, vMapUv, fchM, fchDx, fchDy );
        if ( vSplat.y > 0.004 ) fchB = fchFloor( fchLitter, vMapUv, fchM, fchDx, fchDy );
        if ( vSplat.z > 0.004 ) fchC = fchFloor( fchAsh, vMapUv, fchM, fchDx, fchDy );
        const vec3 fchL = vec3( 0.3, 0.6, 0.1 );
        // Height blend: the lighter (higher) parts of each scan win at its edges.
        vec3 fchH = vSplat.xyz * 1.4 + sqrt( vec3( dot( fchA, fchL ), dot( fchB, fchL ), dot( fchC, fchL ) ) ) * 0.9;
        fchH *= step( 0.004, vSplat.xyz );
        float fchTop = max( fchH.x, max( fchH.y, fchH.z ) ) - 0.28;
        fchWeights = max( fchH - fchTop, 0.0 );
        fchWeights /= max( fchWeights.x + fchWeights.y + fchWeights.z, 1e-4 );
        // The living floor: moss and small leaves, greener than the autumn scan.
        fchA *= vec3( 0.7, 1.0, 0.5 );
        vec3 fchCol = fchA * fchWeights.x + fchB * fchWeights.y + fchC * fchWeights.z;
        // Bare ground keeps the scan's detail under the terrain's own colour.
        float fchDetail = 0.45 + 1.5 * sqrt( dot( fchCol, fchL ) );
        diffuseColor.rgb = fchCol;
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        float fchLum = max( dot( vColor.rgb, fchL ), 0.01 );
        diffuseColor.rgb = mix(
          diffuseColor.rgb * mix( vec3( 1.0 ), vColor.rgb / fchLum, 0.45 ),
          vColor.rgb * fchDetail * 1.25,
          vSplat.w );
        // Past where the undergrowth is drawn, the living floor takes its colour.
        float fchFar = smoothstep( 14.0, 40.0, length( vViewPosition ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.05, 0.085, 0.022 ),
          fchFar * ( vSplat.x * 0.55 + vSplat.y * 0.4 ) * ( 1.0 - vSplat.w ) );`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        ShaderChunk.normal_fragment_maps.replaceAll(
          'texture2D( normalMap, vNormalMapUv ).xyz',
          `( fchWeights.x * texture2D( normalMap, vNormalMapUv ).xyz
            + fchWeights.y * texture2D( fchLitterN, vNormalMapUv ).xyz
            + fchWeights.z * texture2D( fchAshN, vNormalMapUv ).xyz )`,
        ),
      );
  };
  m.customProgramCacheKey = () => 'fch-forest-floor';
  return m;
}
