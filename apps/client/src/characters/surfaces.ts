/**
 * Real materials for player characters (issue #151, visual quality bar point 3): every surface
 * the camera sees up close gets albedo, normal and roughness detail from a packed detail map
 * (`tools/optimize-assets/src/character-textures.ts`: RG normal, B roughness, A albedo detail),
 * on top of the colour the appearance tints it with. One `DetailMaterial` class, a
 * `MeshStandardMaterial` with a few shader hooks, covers four kinds of surface:
 *
 * - `skin` and `cloth` are mapped **triplanar** in bind-pose object space (scaled to metres), so
 *   the low-poly sources need no UV layout and the detail sticks to the body as it animates. Skin
 *   adds a wrapped, red-shifted diffuse falloff (a cheap subsurface look), so faces don't look
 *   like plastic under firelight, and a soft hairline where the scalp hair's border lies on it
 *   (`SCALP_LINE`, `scalp.ts`).
 * - `hair` uses the hair-flow coordinates the asset build gives hair pieces: strands run from the
 *   crown down. Its second UV set's u is an edge fade: toward an open edge the hair is cut back
 *   to a clean, antialiased edge. Scalp hair (an opaque mass with sculpted locks over it) is
 *   stylized: the strand map only paints soft streaks into it. Shell layers (`hairShell`,
 *   second UV set = layer) alpha-test against strand height, so facial hair breaks into strands
 *   at its edges. Alpha-to-coverage antialiases every alpha-tested edge under multisampling.
 *   All hair kinds add Kajiya-Kay strand highlights (a sharp light band and a broad
 *   hair-tinted one) along the strand direction, and a soft rim of each light.
 * - `stubble` is a see-through layer whose opacity follows short strands.
 * - `brow` is a see-through card whose opacity follows its strands and a feather value (second UV
 *   set): dense along the middle, fading out at the edges and the tail, so brows read soft.
 * - `eye` is the eye's colour map (sclera, iris with limbal ring, pupil) with an eye shader: the
 *   iris is sampled with parallax (it lies behind the cornea), the upper lid and the corners
 *   shade the eyeball, the sclera gets the skin's wrapped diffuse (it is translucent, so it
 *   never drops to black under firelight), and each light leaves a sharp catchlight on the
 *   cornea where the lids leave the eye open.
 *
 * Which material gets which surface is data on the rig (`RigAppearance.surfaces`, by material
 * name), never keyed on content IDs.
 */
import {
  Color,
  DoubleSide,
  Vector2,
  Vector4,
  SkinnedMesh,
  SRGBColorSpace,
  Vector3,
  MeshStandardMaterial,
  ShaderChunk,
  RepeatWrapping,
  type Texture,
  type Material,
  Mesh,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { HELD_LIGHT_PARS, heldLightUniforms } from '../engine/lighting/held-light';

export type SurfaceKind = 'skin' | 'cloth' | 'hair' | 'hairShell' | 'stubble' | 'brow' | 'eye';

/** How one material of a rig is surfaced. */
export interface SurfaceSpec {
  kind: SurfaceKind;
  /** Asset ref of the packed detail map (`textures/…-detail`). */
  detail: string;
  /** Metres covered by one tile of the detail map (triplanar kinds). */
  tile?: number;
  /** Strength of the detail normal. */
  normalScale: number;
  /** Base roughness, and how far the map's roughness replaces it (0..1). */
  roughness: number;
  roughnessDetail: number;
  /** How strongly the map's albedo detail modulates the tinted colour (0..1). */
  albedoDetail: number;
  /**
   * How far the reflection follows the surface's own colour (0 when omitted). A plain surface
   * reflects 4% of any light, which is more than a near-black one scatters: it turns grey (#262).
   */
  metalness?: number;
  /**
   * A second, larger detail layer (triplanar kinds): cloth folds over the weave, so garments read
   * as cloth from further away than the weave resolves.
   */
  macro?: { detail: string; tile: number; normalScale: number };
  /** How far light wraps past the terminator, per channel (`skin`), when not `SKIN_WRAP`. */
  wrap?: readonly [number, number, number];
  /** The strand highlight (hair kinds), when not the default `HAIR_HIGHLIGHT`. */
  sheen?: HairSheen;
  /**
   * Scalp hair (agent's choice, issue #151): its open border is where it meets the scalp, and
   * the skin under and just beyond it is shaded as a soft hairline (see `SCALP_LINE`).
   */
  scalp?: boolean;
  /**
   * On the LOW preset, the share of this surface's triangles kept (0..1; agent's choice, #151):
   * its index buffer is simplified at load with the mesh's border locked (`low-detail.ts`).
   */
  lowDetail?: number;
}

/** A hair kind's strand highlight (see `HAIR_HIGHLIGHT`). */
export interface HairSheen {
  /** Shift along the normal of the sharp primary and the broad, hair-tinted secondary. */
  shift: readonly [number, number];
  exponent: readonly [number, number];
  strength: readonly [number, number];
  /** A gentle rim of each light where the hair turns away from the viewer. */
  rim: number;
  /**
   * How far the shift wanders over the hair, slowly (bands some centimetres across), so the
   * highlight breaks into broad, painted patches instead of a ruled line.
   */
  wander: number;
}

/**
 * Per-channel wrap for skin's direct diffuse (agent's choice): light reaches further past the
 * terminator in red than in green and blue, like light scattered under skin.
 */
export const SKIN_WRAP = [0.5, 0.24, 0.16] as const;

const VERTEX_PARS = /* glsl */ `
varying vec3 vFchPos;
varying vec3 vFchNormal;
varying vec2 vFchUv;
varying float vFchLayer;
uniform float uFchTile;
#ifndef USE_UV1
  attribute vec2 uv1;
#endif
// Sculpted hair carries its strand direction per vertex (smooth across triangles); other meshes
// have none, and read the default (0, 0, 0, 1).
#ifndef USE_TANGENT
  attribute vec4 tangent;
#endif
varying vec3 vFchFlow;
`;

const VERTEX_MAIN = /* glsl */ `
// Bind-pose position in tiles (uFchTile is one tile in this mesh's own units, see
// \`meshUnitScale\`), so detail sticks to the body however it moves.
vFchPos = position / uFchTile;
vFchNormal = normal;
vFchUv = uv;
vFchLayer = uv1.x;
vFchFlow = ( modelViewMatrix * vec4( tangent.xyz, 0.0 ) ).xyz;
`;

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vFchPos;
varying vec3 vFchNormal;
varying vec2 vFchUv;
varying float vFchLayer;
varying vec3 vFchFlow;
// The strand direction (view space) where hair is shaded: set with the normal, read by the
// lights' anisotropic highlight.
vec3 fchStrandDir = vec3( 0.0, 1.0, 0.0 );
// How open the eye is where it is shaded (1 in the open eye, less under the lids and in the
// corners): scales the eye's catchlight.
float fchLid = 1.0;
// The strand map where hair is shaded (1 elsewhere): breaks the fill's sheen into strands.
float fchStrandMask = 1.0;
uniform sampler2D uFchDetail;
uniform float uFchNormalScale;
uniform float uFchRoughness;
uniform float uFchRoughnessDetail;
uniform float uFchAlbedoDetail;
uniform vec3 uFchWrap;
uniform float uFchTile;
uniform float uFchUnitScale;
uniform sampler2D uFchMacro;
uniform float uFchMacroRatio;
uniform float uFchMacroNormalScale;
${HELD_LIGHT_PARS}
#ifdef FCH_HAIR
  uniform vec2 uFchHairShift;
  uniform vec2 uFchHairExponent;
  uniform vec2 uFchHairStrength;
  uniform float uFchHairRim;
  uniform float uFchHairWander;
#endif
#ifdef FCH_SKIN
  // The scalp hair's border (see SCALP_LINE): points in this mesh's position units; w is 0 where
  // a new loop starts, else 1 (a segment from the point before).
  uniform vec4 uFchScalp[ SCALP_POINTS ];
  uniform int uFchScalpCount;
  // Where the border's hairline can reach: centre and radius (position units).
  uniform vec4 uFchScalpBounds;
  // Metres per position unit, and the hair's colour (linear).
  uniform float uFchScalpScale;
  uniform vec3 uFchScalpColor;
#endif

// Tangent frame from screen-space derivatives (as three's getTangentFrame): works for any
// mapping, including triplanar projections on a skinned, deforming mesh.
vec3 fchPerturb( vec3 eyePos, vec3 surfNormal, vec4 texel, vec2 uv, float strength ) {
  vec3 mapN = vec3( ( texel.rg * 2.0 - 1.0 ) * strength, 0.0 );
  mapN.z = sqrt( saturate( 1.0 - dot( mapN.xy, mapN.xy ) ) );
  vec3 q0 = dFdx( eyePos );
  vec3 q1 = dFdy( eyePos );
  vec2 st0 = dFdx( uv );
  vec2 st1 = dFdy( uv );
  vec3 q1perp = cross( q1, surfNormal );
  vec3 q0perp = cross( surfNormal, q0 );
  vec3 T = q1perp * st0.x + q0perp * st1.x;
  vec3 B = q1perp * st0.y + q0perp * st1.y;
  float det = max( dot( T, T ), dot( B, B ) );
  float s = det == 0.0 ? 0.0 : inversesqrt( det );
  return normalize( mat3( T * s, B * s, surfNormal ) * mapN );
}
`;

/** Sample the detail map: triplanar for skin and cloth, along hair flow for hair. */
const FRAGMENT_SAMPLE = /* glsl */ `
#ifdef FCH_EYE
  {
    // The iris lies behind the cornea: sample it shifted against the view (parallax), so it
    // keeps its depth as the eye turns. Tangent frame from screen derivatives (as fchPerturb).
    vec3 fchQ0 = dFdx( - vViewPosition );
    vec3 fchQ1 = dFdy( - vViewPosition );
    vec2 fchSt0 = dFdx( vMapUv );
    vec2 fchSt1 = dFdy( vMapUv );
    vec3 fchN = normalize( vNormal );
    vec3 fchT = cross( fchQ1, fchN ) * fchSt0.x + cross( fchN, fchQ0 ) * fchSt1.x;
    vec3 fchB = cross( fchQ1, fchN ) * fchSt0.y + cross( fchN, fchQ0 ) * fchSt1.y;
    float fchDet = max( dot( fchT, fchT ), dot( fchB, fchB ) );
    float fchS = fchDet == 0.0 ? 0.0 : inversesqrt( fchDet );
    vec3 fchV = normalize( vViewPosition );
    vec2 fchR = vMapUv - 0.5;
    float fchIris = 1.0 - smoothstep( EYE_IRIS - 0.02, EYE_IRIS + 0.01, length( fchR ) );
    vec2 fchOff = vec2( dot( fchV, fchT ), dot( fchV, fchB ) ) * fchS / max( dot( fchV, fchN ), 0.3 );
    vec4 fchEye = texture2D( map, vMapUv - fchOff * EYE_DEPTH * fchIris );
    diffuseColor.rgb = diffuse * fchEye.rgb;
    // The upper lid shades the top of the eyeball, the corners sit deeper in the socket: the
    // eye reads as a wet ball in its socket instead of a flat disc (or a dark hole).
    fchLid = mix( 0.42, 1.0, smoothstep( 0.3, 0.47, vMapUv.y ) ) *
      mix( 0.65, 1.0, 1.0 - smoothstep( 0.22, 0.42, abs( fchR.x ) ) );
    diffuseColor.rgb *= fchLid;
  }
#endif
#ifdef FCH_TRIPLANAR
  vec3 fchW = pow( abs( normalize( vFchNormal ) ), vec3( 4.0 ) );
  fchW /= dot( fchW, vec3( 1.0 ) );
  vec2 fchUvX = vFchPos.zy;
  vec2 fchUvY = vFchPos.xz;
  vec2 fchUvZ = vFchPos.xy;
  vec4 fchX = texture2D( uFchDetail, fchUvX );
  vec4 fchY = texture2D( uFchDetail, fchUvY );
  vec4 fchZ = texture2D( uFchDetail, fchUvZ );
  vec4 fchD = fchX * fchW.x + fchY * fchW.y + fchZ * fchW.z;
  diffuseColor.rgb *= mix( 1.0, fchD.a * 2.0, uFchAlbedoDetail );
  #ifdef FCH_MACRO
    vec4 fchMX = texture2D( uFchMacro, fchUvX * uFchMacroRatio );
    vec4 fchMY = texture2D( uFchMacro, fchUvY * uFchMacroRatio );
    vec4 fchMZ = texture2D( uFchMacro, fchUvZ * uFchMacroRatio );
    diffuseColor.rgb *= ( fchMX.a * fchW.x + fchMY.a * fchW.y + fchMZ.a * fchW.z ) * 2.0;
  #endif
  #ifdef FCH_SKIN
    // A soft hairline: the skin under and just beyond the hair's border takes on the hair's
    // colour and darkens (fine hair and shadow there), and is occluded right at the contact, so
    // the hair sits on the scalp instead of being cut out of it.
    if ( uFchScalpCount > 1 ) {
      vec3 fchP = vFchPos * uFchTile;
      vec3 fchO = fchP - uFchScalpBounds.xyz;
      if ( dot( fchO, fchO ) < uFchScalpBounds.w * uFchScalpBounds.w ) {
        float fchD2 = 1e20;
        for ( int i = 1; i < SCALP_POINTS; i++ ) {
          if ( i >= uFchScalpCount ) break;
          vec4 fchB = uFchScalp[ i ];
          if ( fchB.w < 0.5 ) continue;
          vec3 fchA = uFchScalp[ i - 1 ].xyz;
          vec3 fchAB = fchB.xyz - fchA;
          vec3 fchAP = fchP - fchA;
          float fchT = clamp( dot( fchAP, fchAB ) / max( dot( fchAB, fchAB ), 1e-12 ), 0.0, 1.0 );
          vec3 fchE = fchAP - fchAB * fchT;
          fchD2 = min( fchD2, dot( fchE, fchE ) );
        }
        float fchD = sqrt( fchD2 ) * uFchScalpScale;
        float fchBand = 1.0 - smoothstep( 0.0, SCALP_WIDTH, fchD );
        float fchContact = 1.0 - smoothstep( 0.0, SCALP_CONTACT, fchD );
        vec3 fchTinted = mix( diffuseColor.rgb, uFchScalpColor, SCALP_TINT ) * SCALP_DARKEN;
        diffuseColor.rgb = mix( diffuseColor.rgb, fchTinted, fchBand ) *
          ( 1.0 - SCALP_OCCLUSION * fchContact );
      }
    }
  #endif
#else
  vec4 fchD = texture2D( uFchDetail, vFchUv );
  float fchStrand = fchD.a;
  fchStrandMask = fchStrand;
  #if defined( FCH_STUBBLE )
    diffuseColor.a *= smoothstep( 0.15, 0.55, fchStrand );
  #elif defined( FCH_BROW )
    // Soft hair over skin: a dense middle that feathers out, broken up by its strands.
    diffuseColor.a *= 0.9 * ( 1.0 - smoothstep( 0.05, 1.0, vFchLayer ) ) *
      mix( 0.25, 1.0, smoothstep( 0.2, 0.75, fchStrand ) );
    diffuseColor.rgb *= mix( 1.0, 0.6 + 0.6 * fchStrand, uFchAlbedoDetail );
  #else
    #ifdef FCH_HAIRLINE
      // Painted feel (art direction: stylized): soft streaks, strong enough that the mass reads
      // as strands, not a dome, from behind (#211).
      diffuseColor.rgb *= mix( 1.0, 0.68 + 0.5 * fchStrand, uFchAlbedoDetail );
    #else
      // Gaps between strands sit deeper in the hair: darker.
      diffuseColor.rgb *= mix( 1.0, 0.45 + 0.75 * fchStrand, uFchAlbedoDetail );
    #endif
    #ifdef FCH_HAIRLINE
      // Toward an open edge (the hairline, the nape) the mass is cut back to a clean line
      // partway across its edge triangles (alpha test, antialiased by alpha-to-coverage). A
      // gradient there showed as translucent steps. vFchLayer is the edge fade (0 inside).
      diffuseColor.a = saturate( 1.2 - vFchLayer * 1.5 );
      // A strand-broken outline (#211): where the mass turns away from the viewer, the gaps
      // between strands open (alpha-tested, so antialiased by alpha-to-coverage), and only
      // the thicker strands reach the silhouette. Seen from behind, the head is no longer a
      // smooth dark dome.
      float fchEdge = smoothstep( HAIR_EDGE.x, HAIR_EDGE.y,
        1.0 - abs( dot( normalize( vNormal ), normalize( vViewPosition ) ) ) );
      diffuseColor.a = min( diffuseColor.a,
        0.5 + ( fchStrand - fchEdge * HAIR_EDGE.z + 0.12 ) * 5.0 );
    #endif
  #endif
  #ifdef FCH_SHELL
    // Each shell keeps only strands taller than its layer; tips thin out toward the outside.
    diffuseColor.a = 0.5 + ( fchStrand - vFchLayer * 0.8 ) * 6.0;
    diffuseColor.rgb *= 1.0 + vFchLayer * 0.25;
  #endif
#endif
`;

const FRAGMENT_ROUGHNESS = /* glsl */ `
roughnessFactor = mix( uFchRoughness, fchD.b, uFchRoughnessDetail );
`;

const FRAGMENT_NORMAL = /* glsl */ `
#ifdef FCH_TRIPLANAR
  #ifdef FCH_MACRO
    normal = normalize(
      fchPerturb( - vViewPosition, normal, fchMX, fchUvX, uFchMacroNormalScale ) * fchW.x +
      fchPerturb( - vViewPosition, normal, fchMY, fchUvY, uFchMacroNormalScale ) * fchW.y +
      fchPerturb( - vViewPosition, normal, fchMZ, fchUvZ, uFchMacroNormalScale ) * fchW.z
    );
  #endif
  normal = normalize(
    fchPerturb( - vViewPosition, normal, fchX, fchUvX, uFchNormalScale ) * fchW.x +
    fchPerturb( - vViewPosition, normal, fchY, fchUvY, uFchNormalScale ) * fchW.y +
    fchPerturb( - vViewPosition, normal, fchZ, fchUvZ, uFchNormalScale ) * fchW.z
  );
#else
  normal = fchPerturb( - vViewPosition, normal, fchD, vFchUv, uFchNormalScale );
#endif
#ifdef FCH_HAIR
  {
    // Strands run along v: the surface direction in which v grows. Per vertex where the mesh
    // has it (smooth), else from screen derivatives (as fchPerturb's B; flat per triangle).
    vec3 fchFlow = vFchFlow - normal * dot( vFchFlow, normal );
    vec3 fchQ0 = dFdx( - vViewPosition );
    vec3 fchQ1 = dFdy( - vViewPosition );
    vec2 fchSt0 = dFdx( vFchUv );
    vec2 fchSt1 = dFdy( vFchUv );
    vec3 fchB = cross( fchQ1, normal ) * fchSt0.y + cross( normal, fchQ0 ) * fchSt1.y;
    fchB -= normal * dot( fchB, normal );
    if ( dot( fchFlow, fchFlow ) > 1e-8 ) fchStrandDir = normalize( fchFlow );
    else if ( dot( fchB, fchB ) > 1e-12 ) fchStrandDir = normalize( fchB );
  }
#endif
`;

/** Skin: wrapped, red-shifted direct diffuse in place of three's plain N·L. */
const SKIN_DIFFUSE_FROM = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
const SKIN_DIFFUSE_TO = /* glsl */ `
#if defined( FCH_SKIN ) || defined( FCH_EYE )
  float fchNL = dot( geometryNormal, directLight.direction );
  vec3 fchWrapped = saturate( ( vec3( fchNL ) + uFchWrap ) / ( 1.0 + uFchWrap ) ) * directLight.color;
  reflectedLight.directDiffuse += fchWrapped * diffuseBRDF * ( 1.0 - F );
#elif defined( FCH_CLOTH )
  {
    // Cloth (#211): a soft wrap past the terminator, so the fire's light rolls off a garment
    // instead of stopping at a hard edge on the low-poly folds, and a fabric sheen at grazing
    // angles in the garment's own hue. Fibres standing off the weave catch light at the
    // silhouette; at night that edge is what separates a garment from the skin next to it and
    // from the other garments.
    float fchNL = dot( geometryNormal, directLight.direction );
    float fchReach = saturate( ( fchNL + CLOTH_WRAP ) / ( 1.0 + CLOTH_WRAP ) );
    reflectedLight.directDiffuse += fchReach * directLight.color * diffuseBRDF * ( 1.0 - F );
    float fchEdge = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), CLOTH_SHEEN_POWER );
    float fchTone = max( max( material.diffuseColor.r, material.diffuseColor.g ),
      max( material.diffuseColor.b, 1e-3 ) );
    vec3 fchHue = material.diffuseColor / fchTone;
    // Never more than the cloth itself reflects (#262).
    float fchSheen = min( CLOTH_SHEEN, fchTone * RECIPROCAL_PI );
    reflectedLight.directSpecular += directLight.color * fchReach * fchEdge * fchSheen *
      mix( vec3( 1.0 ), fchHue, CLOTH_SHEEN_HUE );
  }
#else
  ${SKIN_DIFFUSE_FROM}
#endif
#ifdef FCH_EYE
  {
    // The cornea's catchlight: a small, sharp reflection of each light on the wet eye, where
    // the lids leave it open.
    vec3 fchH = normalize( directLight.direction + geometryViewDir );
    float fchSpec = pow( saturate( dot( geometryNormal, fchH ) ), EYE_GLINT.x ) * EYE_GLINT.y;
    reflectedLight.directSpecular += directLight.color * fchSpec * smoothstep( 0.6, 1.0, fchLid );
  }
#endif
#ifdef FCH_HAIR
  {
    // Hair is not a smooth dielectric surface: three's GGX lobe (added just above) put a round,
    // white, plastic-looking hotspot on the hair mass under the fire and the flashlight (#211).
    // Keep only a trace of it; the strand highlights below are the hair's specular.
    reflectedLight.directSpecular -= irradiance * specularBRDF * material.multiScatteringCompensation *
      ( 1.0 - HAIR_GGX_KEEP );
    // Kajiya-Kay highlights along the strands: a sharp, light-coloured one shifted toward the
    // tips and a broad one tinted by the hair, shifted toward the roots, so hair has the
    // characteristic band of light across it instead of a plastic spot.
    vec3 fchH = normalize( directLight.direction + geometryViewDir );
    // The shift wanders slowly over the hair (bind pose, metres): broad patches, no streaks.
    vec3 fchWp = vFchPos * uFchTile * uFchUnitScale;
    float fchWander = uFchHairWander *
      sin( dot( fchWp, vec3( 23.0, 31.0, 17.0 ) ) ) * sin( dot( fchWp, vec3( -19.0, 13.0, 29.0 ) ) + 1.3 );
    vec3 fchT1 = normalize( fchStrandDir + geometryNormal * ( uFchHairShift.x + fchWander ) );
    vec3 fchT2 = normalize( fchStrandDir + geometryNormal * ( uFchHairShift.y + fchWander ) );
    float fchTH1 = dot( fchT1, fchH );
    float fchTH2 = dot( fchT2, fchH );
    float fchS1 = pow( sqrt( max( 0.0, 1.0 - fchTH1 * fchTH1 ) ), uFchHairExponent.x );
    float fchS2 = pow( sqrt( max( 0.0, 1.0 - fchTH2 * fchTH2 ) ), uFchHairExponent.y );
    float fchLit = smoothstep( -0.1, 0.4, dot( geometryNormal, directLight.direction ) );
    reflectedLight.directSpecular += directLight.color * fchLit *
      ( fchS1 * uFchHairStrength.x + fchS2 * uFchHairStrength.y * material.diffuseColor );
    // A soft rim where the hair turns away from the viewer, on the side the light reaches.
    float fchRim = pow( 1.0 - saturate( dot( geometryNormal, geometryViewDir ) ), 3.0 ) *
      saturate( dot( geometryNormal, directLight.direction ) + 0.5 );
    reflectedLight.directSpecular += directLight.color * fchRim * uFchHairRim;
  }
#endif
`;

/**
 * Cloth shading (agent's choice, #211): how far direct light wraps past the terminator, and the
 * strength, edge exponent and garment-hue share of the grazing fabric sheen. The strength is a
 * reflectance over π, like the diffuse term's: without the π (0.45, #260) the sheen of dark
 * trousers was many times brighter than the cloth, and drew a pale outline down the legs. It is the
 * most a pale garment gets: a darker one gets no more than its own diffuse reflection (#262), or a
 * raised thigh in the crouch turned grey-white and the legs still had bright edges at night.
 */
export const CLOTH_LIGHT = { wrap: 0.35, sheen: 0.45 / Math.PI, power: 3, hue: 0.75 } as const;

/**
 * A soft ceiling on each light that reaches a character (agent's choice, #260), in the units of
 * three's `directLight.color`. Another player's flashlight (2000 cd) lights a body a few metres
 * away hundreds of times more strongly than the night's exposure can show, so dark trousers came
 * out white, with a bloom halo. An eye or a camera would adapt; here the light itself levels off:
 * unchanged up to `knee` (the moon, and the fire from a few steps away), then easing towards
 * `max`, where even pale cloth stays under the bloom threshold and colours keep their hue.
 */
export const CHARACTER_LIGHT = { knee: 1.6, max: 3.2 } as const;

/** What `CHARACTER_LIGHT` makes of a light of strength `x`: the shader's curve, for tests. */
export function characterLight(x: number): number {
  const { knee, max } = CHARACTER_LIGHT;
  return x <= knee ? x : knee + (max - knee) * (1 - Math.exp(-(x - knee) / (max - knee)));
}

/** three's direct-light function: its light is levelled off before anything is shaded by it. */
export const DIRECT_LIGHT_PARAMETER =
  'void RE_Direct_Physical( const in IncidentLight directLight,';
const LIGHT_CEILING = /* glsl */ `
IncidentLight fchLevelled( const in IncidentLight light ) {
  IncidentLight l = light;
  float m = max( l.color.r, max( l.color.g, l.color.b ) );
  if ( m > CHAR_LIGHT_KNEE ) {
    float span = CHAR_LIGHT_MAX - CHAR_LIGHT_KNEE;
    l.color *= ( CHAR_LIGHT_KNEE + span * ( 1.0 - exp( ( CHAR_LIGHT_KNEE - m ) / span ) ) ) / m;
  }
  return l;
}
`;

/** Level off every direct light in three's physical lights chunk (see `CHARACTER_LIGHT`). */
function levelLights(chunk: string): string {
  const at = chunk.indexOf(DIRECT_LIGHT_PARAMETER);
  if (at < 0) throw new Error('DetailMaterial: direct light hook not found');
  const body = chunk.indexOf('{', at) + 1;
  return (
    chunk.slice(0, at) +
    LIGHT_CEILING +
    chunk.slice(at, body).replace('IncidentLight directLight', 'IncidentLight fchLight') +
    '\n\tIncidentLight directLight = fchLevelled( fchLight );' +
    chunk.slice(body)
  );
}

/**
 * The character fill (agent's choice, #211): a faint, cool light from the viewer's side on
 * characters only, linear RGB. At night the fire and the lantern light the side of the player
 * that faces away from a camera behind them, and the scene's ambient is close to black, so the
 * back the player looks at all game was a flat black shape (about 5/255 on a phone). Film and
 * games light characters with a fill for this; it lifts them just out of black, strongest
 * where a surface faces the camera so the silhouette still falls off, and leaves the scene as
 * dark as before. Ambient occlusion still darkens the creases.
 */
export const CHARACTER_FILL = { color: [0.03, 0.036, 0.05], facing: 0.65 } as const;

const FILL = /* glsl */ `
{
  float fchFacing = 1.0 - CHAR_FILL_FACING + CHAR_FILL_FACING * saturate( dot( normal, geometryViewDir ) );
  reflectedLight.indirectDiffuse += material.diffuseColor * CHAR_FILL * fchFacing;
  // A lit flashlight's spill on the hand that holds it (engine/lighting/held-light.ts).
  reflectedLight.indirectDiffuse += material.diffuseColor *
    fchHeldSpill( - vViewPosition, normal, geometryViewDir );
  #ifdef FCH_HAIR
    // The fill's strand highlight (#211): a soft band across the hair from the viewer's side
    // and above, so the back of the head shows its strands instead of a flat dark dome. It is
    // the fill's cool colour, and faint.
    vec3 fchFL = normalize( geometryViewDir + vec3( 0.0, HAIR_FILL_SHEEN_UP, 0.0 ) );
    vec3 fchFH = normalize( fchFL + geometryViewDir );
    vec3 fchFT = normalize( fchStrandDir + normal * HAIR_FILL_SHEEN_SHIFT );
    float fchFTH = dot( fchFT, fchFH );
    float fchFS = pow( sqrt( max( 0.0, 1.0 - fchFTH * fchFTH ) ), HAIR_FILL_SHEEN_EXPONENT );
    reflectedLight.indirectSpecular += HAIR_FILL_SHEEN * fchFS *
      mix( 0.2, 1.5, smoothstep( 0.25, 0.8, fchStrandMask ) ) *
      mix( vec3( 1.0 ), material.diffuseColor * 4.0, 0.5 );
  #endif
}
`;

/**
 * The hair's fill highlight (agent's choice, #211): its colour (linear, the fill's cool tint),
 * the band's tightness, its shift along the normal, and how far above the viewer it comes from.
 */
export const HAIR_FILL_SHEEN = {
  color: [0.05, 0.056, 0.07],
  exponent: 26,
  shift: -0.08,
  up: 0.55,
} as const;

/**
 * The scalp hair's strand-broken outline (agent's choice, #211): the edge factor ramps from x to
 * y over 1 − |N·V|, and z is how much of the strand map the very edge cuts away.
 */
export const HAIR_EDGE = [0.5, 0.92, 0.75] as const;

/**
 * How much of the standard GGX specular lobe hair keeps (agent's choice, #211): the strand
 * highlights replace it, so the hair mass never shows a round, plastic hotspot.
 */
export const HAIR_GGX_KEEP = 0.1;

/** The GGX specular term `SKIN_DIFFUSE_TO` takes back out of hair (it must precede the hook). */
export const GGX_SPECULAR_LINE =
  'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;';

/** The shader text each hook expects to find in three's chunks (checked by the tests). */
export const SHADER_HOOKS = {
  vertexPars: '#include <common>',
  vertexMain: '#include <begin_vertex>',
  fragmentPars: '#include <common>',
  fragmentSample: '#include <map_fragment>',
  fragmentRoughness: '#include <roughnessmap_fragment>',
  fragmentNormal: '#include <normal_fragment_maps>',
  fill: '#include <aomap_fragment>',
  skinDiffuse: SKIN_DIFFUSE_FROM,
  ggxSpecular: GGX_SPECULAR_LINE,
} as const;

function inject(source: string, hook: string, code: string, before = false): string {
  if (!source.includes(hook)) throw new Error(`DetailMaterial: shader hook not found: ${hook}`);
  return source.replace(hook, before ? `${code}\n${hook}` : `${hook}\n${code}`);
}

/** Kinds shaded as hair, with the strand highlight. */
export const isHairKind = (kind: SurfaceKind): boolean => kind === 'hair' || kind === 'hairShell';

/**
 * The strand highlights (agent's choice, issue #151): shift along the normal, exponent and
 * strength of the sharp primary and the broad, hair-tinted secondary.
 */
export const HAIR_HIGHLIGHT: HairSheen = {
  shift: [0.12, -0.18],
  exponent: [90, 24],
  strength: [0.04, 0.12],
  rim: 0.08,
  wander: 0,
};

/**
 * The soft hairline on the skin (agent's choice, issue #151): how many border points the skin
 * shader takes; the band (metres) over which the skin turns toward the hair's colour, how far
 * (0..1) and how much darker; and the contact occlusion's reach (metres) and depth.
 */
export const SCALP_LINE = {
  points: 48,
  width: 0.01,
  tint: 0.6,
  darken: 0.66,
  contact: 0.004,
  occlusion: 0.35,
} as const;

/**
 * Eye shading (agent's choice, issue #151): the iris radius in the eye map's uv, how deep the
 * iris lies behind the cornea (uv units of parallax), and the cornea catchlight's exponent and
 * strength.
 */
export const EYE = { iris: 0.26, depth: 0.035, glint: [900, 5] as [number, number] } as const;

const glslVec2 = (v: readonly [number, number]) =>
  `vec2( ${v.map((x) => x.toFixed(4)).join(', ')} )`;

/** Patch a standard-material shader for a surface kind. Exported for tests. */
export function patchShader(
  shader: { vertexShader: string; fragmentShader: string },
  kind: SurfaceKind,
  lightsChunk: string,
  macro = false,
): void {
  const defines = [
    macro && (kind === 'skin' || kind === 'cloth') ? 'FCH_MACRO' : '',
    kind === 'skin' || kind === 'cloth' ? 'FCH_TRIPLANAR' : '',
    kind === 'skin' ? 'FCH_SKIN' : '',
    `CHAR_FILL vec3( ${CHARACTER_FILL.color.map((c) => c.toFixed(4)).join(', ')} )`,
    `CHAR_FILL_FACING ${CHARACTER_FILL.facing.toFixed(3)}`,
    `CHAR_LIGHT_KNEE ${CHARACTER_LIGHT.knee.toFixed(3)}`,
    `CHAR_LIGHT_MAX ${CHARACTER_LIGHT.max.toFixed(3)}`,
    kind === 'cloth' ? 'FCH_CLOTH' : '',
    kind === 'cloth' ? `CLOTH_WRAP ${CLOTH_LIGHT.wrap.toFixed(3)}` : '',
    kind === 'cloth' ? `CLOTH_SHEEN ${CLOTH_LIGHT.sheen.toFixed(3)}` : '',
    kind === 'cloth' ? `CLOTH_SHEEN_POWER ${CLOTH_LIGHT.power.toFixed(3)}` : '',
    kind === 'cloth' ? `CLOTH_SHEEN_HUE ${CLOTH_LIGHT.hue.toFixed(3)}` : '',
    kind === 'hairShell' ? 'FCH_SHELL' : '',
    kind === 'hair' ? 'FCH_HAIRLINE' : '',
    isHairKind(kind) ? 'FCH_HAIR' : '',
    isHairKind(kind) ? `HAIR_GGX_KEEP ${HAIR_GGX_KEEP.toFixed(3)}` : '',
    isHairKind(kind)
      ? `HAIR_FILL_SHEEN vec3( ${HAIR_FILL_SHEEN.color.map((c) => c.toFixed(4)).join(', ')} )`
      : '',
    isHairKind(kind) ? `HAIR_FILL_SHEEN_EXPONENT ${HAIR_FILL_SHEEN.exponent.toFixed(3)}` : '',
    isHairKind(kind) ? `HAIR_FILL_SHEEN_SHIFT ${HAIR_FILL_SHEEN.shift.toFixed(3)}` : '',
    isHairKind(kind) ? `HAIR_FILL_SHEEN_UP ${HAIR_FILL_SHEEN.up.toFixed(3)}` : '',
    kind === 'hair' ? `HAIR_EDGE vec3( ${HAIR_EDGE.map((c) => c.toFixed(3)).join(', ')} )` : '',
    kind === 'stubble' ? 'FCH_STUBBLE' : '',
    kind === 'brow' ? 'FCH_BROW' : '',
    kind === 'eye' ? 'FCH_EYE' : '',
    kind === 'eye' ? `EYE_IRIS ${EYE.iris.toFixed(4)}` : '',
    kind === 'eye' ? `EYE_DEPTH ${EYE.depth.toFixed(4)}` : '',
    kind === 'eye' ? `EYE_GLINT ${glslVec2(EYE.glint)}` : '',
    kind === 'skin' ? `SCALP_POINTS ${SCALP_LINE.points}` : '',
    kind === 'skin' ? `SCALP_WIDTH ${SCALP_LINE.width.toFixed(4)}` : '',
    kind === 'skin' ? `SCALP_TINT ${SCALP_LINE.tint.toFixed(3)}` : '',
    kind === 'skin' ? `SCALP_DARKEN ${SCALP_LINE.darken.toFixed(3)}` : '',
    kind === 'skin' ? `SCALP_CONTACT ${SCALP_LINE.contact.toFixed(4)}` : '',
    kind === 'skin' ? `SCALP_OCCLUSION ${SCALP_LINE.occlusion.toFixed(3)}` : '',
  ]
    .filter(Boolean)
    .map((d) => `#define ${d}`)
    .join('\n');
  let v = inject(shader.vertexShader, SHADER_HOOKS.vertexPars, VERTEX_PARS);
  v = inject(v, SHADER_HOOKS.vertexMain, VERTEX_MAIN);
  let f = inject(shader.fragmentShader, SHADER_HOOKS.fragmentPars, `${defines}\n${FRAGMENT_PARS}`);
  f = inject(f, SHADER_HOOKS.fragmentSample, FRAGMENT_SAMPLE);
  f = inject(f, SHADER_HOOKS.fragmentRoughness, FRAGMENT_ROUGHNESS);
  f = inject(f, SHADER_HOOKS.fragmentNormal, FRAGMENT_NORMAL);
  f = inject(f, SHADER_HOOKS.fill, FILL, true);
  if (kind === 'skin' || kind === 'cloth' || kind === 'eye' || isHairKind(kind)) {
    // The lights chunk is included by name; expand it so its diffuse term can be replaced (skin)
    // (skin, cloth) or followed by the strand highlight (hair).
    if (!lightsChunk.includes(SKIN_DIFFUSE_FROM)) {
      throw new Error('DetailMaterial: skin diffuse hook not found');
    }
    if (!lightsChunk.includes(GGX_SPECULAR_LINE)) {
      throw new Error('DetailMaterial: specular hook not found');
    }
    f = f.replace(
      '#include <lights_physical_pars_fragment>',
      levelLights(lightsChunk.replace(SKIN_DIFFUSE_FROM, SKIN_DIFFUSE_TO)),
    );
  }
  shader.vertexShader = v;
  shader.fragmentShader = f;
}

/** A standard PBR material with packed surface detail (see the module comment). */
export class DetailMaterial extends MeshStandardMaterial {
  /** Marks the class for `instanceof`-free checks across module copies. */
  readonly isDetailMaterial = true;
  surface: SurfaceSpec;
  detailMap: Texture | null;
  /** The macro layer's map, when the surface has one. */
  macroMap: Texture | null = null;
  /** Metres per unit of the mesh's position attribute (quantized meshes have their own units). */
  unitScale = 1;
  /**
   * The scalp hair's border on this skin (`setScalpLine`), shared with the shader by reference,
   * so a new hairstyle or hair colour needs no recompile.
   */
  readonly scalp = {
    points: { value: new Float32Array(SCALP_LINE.points * 4) },
    count: { value: 0 },
    bounds: { value: new Vector4() },
    color: { value: new Color() },
  };

  constructor(surface: SurfaceSpec, detailMap: Texture | null = null) {
    super();
    this.surface = surface;
    this.detailMap = detailMap;
    this.applySurface();
  }

  private applySurface(): void {
    const s = this.surface;
    this.roughness = s.roughness;
    this.metalness = s.metalness ?? 0;
    if (s.kind === 'hairShell') {
      this.alphaTest = 0.5;
      this.alphaToCoverage = true;
      // Strands are seen from inside the shells too.
      this.side = DoubleSide;
    }
    if (s.kind === 'hair') {
      // The edge cut (see FCH_HAIRLINE): three sharpens alpha-to-coverage over the pixel
      // footprint when alphaTest is set, so the cut is a crisp, antialiased line.
      this.alphaTest = 0.5;
      this.alphaToCoverage = true;
    }
    if (s.kind === 'stubble' || s.kind === 'brow') {
      this.transparent = true;
      this.depthWrite = false;
    }
    if (s.kind === 'eye' && this.detailMap) {
      this.detailMap.colorSpace = SRGBColorSpace;
      this.map = this.detailMap;
    }
  }

  override onBeforeCompile(shader: WebGLProgramParametersWithUniforms): void {
    const s = this.surface;
    shader.uniforms.uFchDetail = { value: this.detailMap };
    shader.uniforms.uFchTile = { value: (s.tile ?? 1) / this.unitScale };
    shader.uniforms.uFchNormalScale = { value: s.normalScale };
    shader.uniforms.uFchRoughness = { value: s.roughness };
    shader.uniforms.uFchRoughnessDetail = { value: s.roughnessDetail };
    shader.uniforms.uFchAlbedoDetail = { value: s.albedoDetail };
    shader.uniforms.uFchWrap = { value: s.wrap ?? SKIN_WRAP };
    shader.uniforms.uFchUnitScale = { value: this.unitScale };
    const sheen = s.sheen ?? HAIR_HIGHLIGHT;
    shader.uniforms.uFchHairShift = { value: new Vector2(...sheen.shift) };
    shader.uniforms.uFchHairExponent = { value: new Vector2(...sheen.exponent) };
    shader.uniforms.uFchHairStrength = { value: new Vector2(...sheen.strength) };
    shader.uniforms.uFchHairRim = { value: sheen.rim };
    shader.uniforms.uFchHairWander = { value: sheen.wander };
    shader.uniforms.uFchScalp = this.scalp.points;
    shader.uniforms.uFchScalpCount = this.scalp.count;
    shader.uniforms.uFchScalpBounds = this.scalp.bounds;
    shader.uniforms.uFchScalpScale = { value: this.unitScale };
    shader.uniforms.uFchScalpColor = this.scalp.color;
    shader.uniforms.uFchHeld = heldLightUniforms.uFchHeld;
    shader.uniforms.uFchHeldCount = heldLightUniforms.uFchHeldCount;
    shader.uniforms.uFchMacro = { value: this.macroMap };
    shader.uniforms.uFchMacroRatio = { value: s.macro ? (s.tile ?? 1) / s.macro.tile : 1 };
    shader.uniforms.uFchMacroNormalScale = { value: s.macro?.normalScale ?? 0 };
    patchShader(
      shader,
      s.kind,
      ShaderChunk.lights_physical_pars_fragment,
      Boolean(s.macro && this.macroMap),
    );
  }

  override customProgramCacheKey(): string {
    return `fch-detail-${this.surface.kind}${this.surface.macro && this.macroMap ? '-macro' : ''}`;
  }

  override copy(source: MeshStandardMaterial): this {
    super.copy(source);
    if ((source as Partial<DetailMaterial>).isDetailMaterial) {
      const d = source as DetailMaterial;
      this.surface = d.surface;
      this.detailMap = d.detailMap;
      this.unitScale = d.unitScale;
      this.macroMap = d.macroMap;
      this.scalp.points.value.set(d.scalp.points.value);
      this.scalp.count.value = d.scalp.count.value;
      this.scalp.bounds.value.copy(d.scalp.bounds.value);
      this.scalp.color.value.copy(d.scalp.color.value);
    }
    return this;
  }

  override clone(): this {
    return new (this.constructor as new (s: SurfaceSpec) => this)(this.surface).copy(this);
  }
}

/** Set a detail map up for tiling and sharp minification. */
export function prepareDetailMap(texture: Texture): Texture {
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  // three clamps this to what the GPU supports.
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

type Tinted = Material & { color?: { copy(c: unknown): unknown }; name: string };

/**
 * Metres per unit of a mesh's position attribute, in its current (bind) pose. Compressed meshes
 * store positions quantized, with the scale in their node or skin, so object-space units differ
 * from mesh to mesh; triplanar detail must tile in metres on every one.
 */
export function meshUnitScale(mesh: Mesh): number {
  const pos = mesh.geometry.getAttribute('position');
  if (!pos || pos.count < 2) return 1;
  mesh.updateWorldMatrix(true, false);
  if (mesh instanceof SkinnedMesh) mesh.skeleton.update();
  // The two vertices furthest apart along x, y or z: a long, stable baseline.
  let best = { d: 0, a: 0, b: 0 };
  for (let axis = 0; axis < 3; axis++) {
    let lo = 0;
    let hi = 0;
    for (let i = 1; i < pos.count; i++) {
      if (pos.getComponent(i, axis) < pos.getComponent(lo, axis)) lo = i;
      if (pos.getComponent(i, axis) > pos.getComponent(hi, axis)) hi = i;
    }
    const d = pos.getComponent(hi, axis) - pos.getComponent(lo, axis);
    if (d > best.d) best = { d, a: lo, b: hi };
  }
  const world = (i: number) => {
    const v = new Vector3().fromBufferAttribute(pos, i);
    if (mesh instanceof SkinnedMesh) mesh.applyBoneTransform(i, v);
    return v.applyMatrix4(mesh.matrixWorld);
  };
  const local = new Vector3()
    .fromBufferAttribute(pos, best.a)
    .distanceTo(new Vector3().fromBufferAttribute(pos, best.b));
  return local > 0 ? world(best.a).distanceTo(world(best.b)) / local : 1;
}

/**
 * Replace the materials of a loaded rig model with detail materials, by material name (once per
 * model: clones share the result). Colour, vertex colours and transparency carry over; the
 * appearance tints them per character afterwards.
 */
export function applySurfaces(
  model: Object3D,
  surfaces: Readonly<Record<string, SurfaceSpec>>,
  maps: ReadonlyMap<string, Texture>,
): void {
  const replaced = new Set<Material>();
  // One material per mesh: each mesh has its own units (see `meshUnitScale`).
  const swap = (m: Material, unitScale: number): Material => {
    const spec = surfaces[m.name];
    if (!spec || (m as Partial<DetailMaterial>).isDetailMaterial) return m;
    replaced.add(m);
    {
      const d = new DetailMaterial(spec, maps.get(spec.detail) ?? null);
      d.unitScale = unitScale;
      if (spec.macro) d.macroMap = maps.get(spec.macro.detail) ?? null;
      d.name = m.name;
      const color = (m as Tinted).color;
      if (color) d.color.copy(color as never);
      d.opacity = m.opacity;
      // Painted skin (lips, flush, lash line) rides on vertex colours where a mesh has them.
      d.vertexColors = (m as Partial<MeshStandardMaterial>).vertexColors ?? false;
      if (spec.kind !== 'hairShell') d.side = m.side;
      if (m.transparent) d.transparent = true;
      return d;
    }
  };
  model.updateWorldMatrix(true, true);
  model.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const scale = meshUnitScale(node);
    node.material = Array.isArray(node.material)
      ? node.material.map((m) => swap(m, scale))
      : swap(node.material, scale);
  });
  for (const old of replaced) old.dispose();
}
