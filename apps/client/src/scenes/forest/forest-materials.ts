import {
  DoubleSide,
  type Material,
  MeshLambertMaterial,
  type MeshLambertMaterialParameters,
  MeshStandardMaterial,
  ShaderChunk,
  type Texture,
  Vector2,
  Vector4,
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
        ? `// No two plants are quite the same green.
    vec3 fchVary = fract( sin( vec3( dot( fchAt, vec2( 12.9, 78.2 ) ), dot( fchAt, vec2( 39.3, 11.1 ) ),
      dot( fchAt, vec2( 73.1, 52.2 ) ) ) ) * 4375.85 ) - 0.5;
    vColor.rgb *= ( 1.0 + 0.16 * fchVary.x ) * vec3( 0.95 + 0.24 * fchVary.y, 0.87, 1.0 + 0.4 * fchVary.z );
    transformed += fchSway.y * fchGust * min( position.y * 3.0, 1.0 ) * vec3(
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

/**
 * A cluster card seen nearly edge-on smears into a streak: let the cards behind it show. Broad
 * leaves (`fchCard.y` over 1) lose the distance boost first: it is strongest on just those cards,
 * and would undo the fade.
 */
const EDGE_FADE = /* glsl */ `
  {
    vec3 fchFace = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
    float fchFacing = abs( dot( fchFace, normalize( vViewPosition ) ) );
    if ( fchCard.y > 1.0 ) diffuseColor.a = min( diffuseColor.a, 1.0 );
    diffuseColor.a *= smoothstep( 0.24 * fchCard.y - 0.02, 0.56 * fchCard.y + 0.02, fchFacing );
  }`;

/**
 * Alpha to coverage with the ramp centred on the cut-out's edge. The built-in one starts at the
 * edge, so where needles are about a pixel wide even solid ones are only partly covered, and the
 * outline breaks into steps.
 */
const EDGE_COVERAGE = ShaderChunk.alphatest_fragment.replace(
  'smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a )',
  'clamp( ( diffuseColor.a - alphaTest ) / max( fwidth( diffuseColor.a ), 1e-3 ) + 0.5, 0.0, 1.0 )',
);

/**
 * The strongest light a lamp throws on leaves. The beam falls off with distance from thousands of
 * units at arm's length to about ninety at 8 m; a fern beside the player burnt out to white. Leaves
 * near a lamp approach this instead, all channels alike, so they keep their hue.
 */
export const LAMP_LIMIT = 18;
/** Extra saturation of lamp-lit leaves at night, against the night grade's muting. */
export const LAMP_RICHNESS = 1.45;

/**
 * What the moon and the night sky make of leaves: how much of their colour stays, and how light
 * they are against the same leaf by day. Plants stand on ground that keeps its colour at night, so
 * they keep theirs, and are darkened to sit in it (paler and greyer, they looked dead). Crowns
 * stand against the sky and go grey.
 */
export const MOONLIT = {
  crown: { colour: 0.3, light: 1 },
  plant: { colour: 0.75, light: 0.7 },
} as const;
/** The grey that moonlit leaves fade towards. */
export const MOON_GREY = [0.85, 1.05, 1] as const;

/**
 * Leaves: light wraps round the crown, and sun behind a leaf glows through it. The moon and the sky
 * at night show leaves muted (`fchMoonlit`, set with the leaf's colour, `MOONLIT`), as eyes see in
 * the dark; a flashlight or the fire shows their own green. Darkening the leaf itself would turn it
 * white in the beam. The moon is the one directional light, so its direction tells it apart.
 */
const LEAF_LIGHT = `vec3 fchMoonlit = vec3( 0.0 );
${ShaderChunk.lights_lambert_pars_fragment
  .replace(
    'reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
    'reflectedLight.indirectDiffuse += irradiance * BRDF_Lambert( fchMoonlit );',
  )
  .replaceAll(
    'directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
    'directDiffuse += irradiance * BRDF_Lambert( fchLeaf );',
  )
  .replace(
    'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
    /* glsl */ `vec3 fchLeaf = material.diffuseColor / ( 1.0 + max( directLight.color.r,
		max( directLight.color.g, directLight.color.b ) ) / ${LAMP_LIMIT.toFixed(1)} );
	fchLeaf = max( mix( vec3( dot( fchLeaf, vec3( 0.3, 0.6, 0.1 ) ) ), fchLeaf,
		mix( ${LAMP_RICHNESS.toFixed(2)}, 1.0, fchDay ) ), 0.0 );
	#if NUM_DIR_LIGHTS > 0
		if ( directLight.direction == directionalLights[ 0 ].direction ) fchLeaf = fchMoonlit;
	#endif
	float dotNL = saturate( ( dot( geometryNormal, directLight.direction ) + 0.35 ) / 1.35 );
	float fchThrough = pow( saturate( dot( - geometryViewDir, directLight.direction ) ), 4.0 );
	reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( fchLeaf )
		* mix( vec3( 0.8 ), vec3( 0.95, 1.2, 0.4 ), fchDay ) * ( 0.16 + 1.1 * fchThrough );`,
  )}`;

/**
 * Bark and ground under a lamp: its light levels off as on leaves (a trunk at arm's length burnt
 * out to white), and wraps a little round the bumps. A flashlight skims the ground, so without
 * that half of every fallen leaf went black beside a cream one, and the litter read as noise.
 * The moon and sun (the one directional light) are left alone.
 */
export const SURFACE_LAMP = { ground: 30, bark: 12, props: 8, wrap: 0.45 } as const;

const surfaceLight = (limit: number) =>
  ShaderChunk.lights_lambert_pars_fragment
    .replace(
      'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );',
      /* glsl */ `float fchDot = dot( geometryNormal, directLight.direction );
	float dotNL = saturate( ( fchDot + ${SURFACE_LAMP.wrap.toFixed(2)} ) / ${(1 + SURFACE_LAMP.wrap).toFixed(2)} );
	float fchLevel = 1.0 / ( 1.0 + max( directLight.color.r,
		max( directLight.color.g, directLight.color.b ) ) / ${limit.toFixed(1)} );
	#if NUM_DIR_LIGHTS > 0
		if ( directLight.direction == directionalLights[ 0 ].direction ) {
			dotNL = saturate( fchDot );
			fchLevel = 1.0;
		}
	#endif`,
    )
    .replace('dotNL * directLight.color', 'dotNL * fchLevel * directLight.color');

/**
 * The same ceiling for campsite props, which are shaded as standard materials: a mirror or a cooler
 * lid at arm's length burnt out to white and hazed the whole picture.
 */
const PROP_LIGHT = (() => {
  const chunk = ShaderChunk.lights_physical_pars_fragment;
  const at = chunk.indexOf('void RE_Direct_Physical( const in IncidentLight directLight,');
  if (at < 0) throw new Error('site-weathered: direct light hook not found');
  const body = chunk.indexOf('{', at) + 1;
  return (
    chunk.slice(0, at) +
    chunk.slice(at, body).replace('IncidentLight directLight', 'IncidentLight fchLight') +
    /* glsl */ `
	IncidentLight directLight = fchLight;
	float fchLevel = 1.0 / ( 1.0 + max( fchLight.color.r,
		max( fchLight.color.g, fchLight.color.b ) ) / ${SURFACE_LAMP.props.toFixed(1)} );
	#if NUM_DIR_LIGHTS > 0
		if ( fchLight.direction == directionalLights[ 0 ].direction ) fchLevel = 1.0;
	#endif
	directLight.color *= fchLevel;` +
    chunk.slice(body)
  );
})();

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
  /** How soon a card seen edge-on fades out (0 never, 1 early). */
  edgeOn = 0,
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
  // How much distance thickens the cut-outs, whether cards fade when seen edge-on, and `MOONLIT`.
  const plant = sway === PLANT_SWAY;
  const moon = plant ? MOONLIT.plant : MOONLIT.crown;
  const fchCard = { value: new Vector4(plant ? 0.1 : 0.28, edgeOn, moon.colour, moon.light) };
  patch(m, `fch-leaf/${map ? 1 : 0}`, (shader) => {
    Object.assign(shader.uniforms, wind, { fchSway, fchCard });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', SWAY_PARS)
      .replace('#include <begin_vertex>', swayChunk(true));
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec4 fchCard;\nuniform float fchDay;',
      )
      // Moonlight takes the colour out of leaves (see LEAF_LIGHT).
      .replace(
        '#include <color_fragment>',
        `diffuseColor.rgb *= clamp( vColor.rgb, 0.0, 1.0 );
        fchMoonlit = mix(
          dot( diffuseColor.rgb, vec3( 0.3, 0.6, 0.1 ) ) * vec3( ${MOON_GREY.map((c) => c.toFixed(2)).join(', ')} ),
          diffuseColor.rgb, mix( fchCard.z, 1.0, fchDay ) ) * mix( fchCard.w, 1.0, fchDay );`,
      )
      .replace('#include <alphatest_fragment>', EDGE_COVERAGE)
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
        .replace('#include <lights_lambert_pars_fragment>', surfaceLight(SURFACE_LAMP.bark))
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
      // Of the scan, only its light and dark: it streaks and stains the prop's own colour.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_physical_pars_fragment>', PROP_LIGHT)
        .replace(
          '#include <map_fragment>',
          `float fchGrime = dot( texture2D( map, vMapUv ).rgb, vec3( 0.3, 0.6, 0.1 ) );
        diffuseColor.rgb *= 0.68 + 0.5 * smoothstep( 0.02, 0.42, fchGrime );`,
        );
    });
  }
  const leaves = {
    canopy: leafMaterial('forest-canopy', maps?.canopy ?? null, TREE_SWAY, wind, 1.4),
    needles: leafMaterial('forest-needles', maps?.needles ?? null, TREE_SWAY, wind, 0.55),
    undergrowth: leafMaterial(
      'forest-undergrowth',
      maps?.undergrowth ?? null,
      PLANT_SWAY,
      wind,
      0.4,
    ),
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

/** The moss scan's tint and the floor scans' brightness, shared with the tests. */
export const MOSS_TINT = [0.7, 1, 0.5] as const;
export const FLOOR_LIGHT = 0.78;

/**
 * The forest floor (#259): moss, leaf litter and ash scans blended by the terrain's `splat`
 * weights (x moss, y litter, z ash, w bare: rock, trail or wet earth in the vertex colour). The
 * blend follows the scans' own light and dark, so moss breaks up into clumps between the leaves
 * instead of cross-fading.
 *
 * `simple` (the Low preset) is one plain lookup per scan: no second sample, no bumps.
 */
export function createForestFloor(maps: ForestMaps, simple = false): MeshLambertMaterial {
  // Matte ground: Lambert shading looks the same as the physical model here for far less work on
  // the pixels, and the ground covers more of an upright phone's screen than anything else.
  const m = new MeshLambertMaterial({
    name: 'forest-floor',
    vertexColors: true,
    map: maps.moss.map,
    normalMap: simple ? null : maps.moss.normalMap,
  });
  const extra = {
    fchLitter: { value: maps.litter.map },
    fchLitterN: { value: maps.litter.normalMap },
    fchAsh: { value: maps.ash.map },
  };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, extra);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec4 splat;\ncentroid varying vec4 vSplat;',
      )
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSplat = splat;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_lambert_pars_fragment>', surfaceLight(SURFACE_LAMP.ground))
      .replace(
        '#include <common>',
        /* glsl */ `#include <common>
        centroid varying vec4 vSplat;
        uniform sampler2D fchLitter;
        uniform sampler2D fchLitterN;
        uniform sampler2D fchAsh;
        vec3 fchWeights = vec3( 0.0 );
        // Broad drifts of light and dark, which hide the scan's tiling without a second lookup.
        float fchMask( vec2 uv ) {
          float a = sin( uv.x * 0.37 + sin( uv.y * 0.23 ) * 2.1 );
          float b = sin( uv.y * 0.41 - sin( uv.x * 0.19 ) * 1.7 );
          return a * 0.6 + b * 0.4;
        }`,
      )
      .replace(
        '#include <map_fragment>',
        /* glsl */ `
        // At the edge of a ridge seen edge-on, multisampling reads varyings from outside the
        // triangle: unbounded there, one such pixel blooms into a glowing ball. Keep them in range.
        vec4 fchSplat = clamp( vSplat, 0.0, 1.0 );
        vec3 fchTone = clamp( vColor.rgb, 0.0, 1.0 );
        // One lookup per scan: the ground covers more of the screen than anything else.
        vec3 fchA = texture2D( map, vMapUv ).rgb * ( 1.0 + 0.22 * fchMask( vMapUv ) );
        vec3 fchB = texture2D( fchLitter, vMapUv ).rgb;
        vec3 fchC = texture2D( fchAsh, vMapUv ).rgb;
        const vec3 fchL = vec3( 0.3, 0.6, 0.1 );
        // Height blend: the lighter (higher) parts of each scan win at its edges.
        vec3 fchH = fchSplat.xyz * 1.4 + sqrt( vec3( dot( fchA, fchL ), dot( fchB, fchL ), dot( fchC, fchL ) ) ) * 0.9;
        fchH *= step( 0.004, fchSplat.xyz );
        float fchTop = max( fchH.x, max( fchH.y, fchH.z ) ) - 0.28;
        fchWeights = max( fchH - fchTop, 0.0 );
        fchWeights /= max( fchWeights.x + fchWeights.y + fchWeights.z, 1e-4 );
        // The living floor: moss and small leaves, greener than the autumn scan.
        fchA *= vec3( ${MOSS_TINT.map((c) => c.toFixed(2)).join(', ')} );
        // Late summer: this year's fallen leaves are few, last year's are olive and soil.
        fchB *= vec3( 0.68, 0.9, 0.72 );
        vec3 fchCol = fchA * fchWeights.x + fchB * fchWeights.y + fchC * fchWeights.z;
        // Bare ground keeps the scan's detail under the terrain's own colour.
        float fchDetail = 0.45 + 1.5 * sqrt( dot( fchCol, fchL ) );
        diffuseColor.rgb = fchCol * ${FLOOR_LIGHT.toFixed(2)};
        `,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        float fchLum = max( dot( fchTone, fchL ), 0.01 );
        diffuseColor.rgb = mix(
          diffuseColor.rgb * mix( vec3( 1.0 ), fchTone / fchLum, 0.45 ),
          fchTone * fchDetail * 1.25,
          fchSplat.w );
        // Past where the undergrowth is drawn, the living floor takes its colour, banks included:
        // pale scan or rock out there reads as a bare line where the plants stop.
        float fchFar = smoothstep( 12.0, 44.0, length( vViewPosition ) );
        float fchTint = 0.45 + 6.0 * min( dot( diffuseColor.rgb, fchL ), 0.15 );
        diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.032, 0.062, 0.014 ) * fchTint,
          0.88 * fchFar * ( 1.0 - fchSplat.z ) * ( 1.0 - 0.45 * fchSplat.w ) );`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        ShaderChunk.normal_fragment_maps.replaceAll(
          'texture2D( normalMap, vNormalMapUv ).xyz',
          // The litter's bumps stand for every scan: they are what a low light catches.
          'texture2D( fchLitterN, vNormalMapUv ).xyz',
        ),
      );
  };
  m.customProgramCacheKey = () => `fch-forest-floor/${simple}`;
  return m;
}
