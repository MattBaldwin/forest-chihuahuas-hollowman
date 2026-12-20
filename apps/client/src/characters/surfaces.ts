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
 *   like plastic under firelight.
 * - `hair` uses the hair-flow coordinates the asset build gives hair pieces: strands run from the
 *   crown down. Its second UV set's u is a hairline fade: toward an open edge the hair thins out
 *   through its strands. Shell layers (`hairShell`, second UV set = layer) alpha-test against
 *   strand height, so facial hair breaks into strands at its edges. Scalp hair is drawn with
 *   cards (`hairCard`, second UV set = along 0..1 root to tip, across -1..1): each card thins
 *   toward its edges and tip, each strand ending at its own length (one clump of the card map
 *   per card, with coverage-preserving mip scales). Alpha-to-coverage softens every
 *   alpha-tested edge under multisampling. All hair kinds add Kajiya-Kay strand
 *   highlights (a sharp light band and a broad hair-tinted one) along the strand direction.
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
  DoubleSide,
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
import cardCoverage from './hair-card-coverage.generated.json';

/**
 * The hair-card map's coverage-preserving alpha scale per mip level, and the alpha cutoff it
 * was computed for (`pnpm assets:character-textures` writes both with the map).
 */
export const HAIR_CARD_COVERAGE: { cutoff: number; scales: readonly number[] } = cardCoverage;

export type SurfaceKind =
  'skin' | 'cloth' | 'hair' | 'hairShell' | 'hairCard' | 'stubble' | 'brow' | 'eye';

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
   * A second, larger detail layer (triplanar kinds): cloth folds over the weave, so garments read
   * as cloth from further away than the weave resolves.
   */
  macro?: { detail: string; tile: number; normalScale: number };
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
varying vec2 vFchCard;
uniform float uFchTile;
#ifndef USE_UV1
  attribute vec2 uv1;
#endif
`;

const VERTEX_MAIN = /* glsl */ `
// Bind-pose position in tiles (uFchTile is one tile in this mesh's own units, see
// \`meshUnitScale\`), so detail sticks to the body however it moves.
vFchPos = position / uFchTile;
vFchNormal = normal;
vFchUv = uv;
vFchLayer = uv1.x;
vFchCard = uv1;
`;

const FRAGMENT_PARS = /* glsl */ `
varying vec3 vFchPos;
varying vec3 vFchNormal;
varying vec2 vFchUv;
varying float vFchLayer;
varying vec2 vFchCard;
// The strand direction (view space) where hair is shaded: set with the normal, read by the
// lights' anisotropic highlight.
vec3 fchStrandDir = vec3( 0.0, 1.0, 0.0 );
// Each card strand's own offset (-0.5..0.5) for its highlight; 0 elsewhere.
float fchStrandVar = 0.0;
// How open the eye is where it is shaded (1 in the open eye, less under the lids and in the
// corners): scales the eye's catchlight.
float fchLid = 1.0;
uniform sampler2D uFchDetail;
uniform float uFchNormalScale;
uniform float uFchRoughness;
uniform float uFchRoughnessDetail;
uniform float uFchAlbedoDetail;
uniform vec3 uFchWrap;
uniform sampler2D uFchMacro;
uniform float uFchMacroRatio;
uniform float uFchMacroNormalScale;
#ifdef FCH_CARD
  uniform float uFchCoverage[ FCH_COVERAGE_LEVELS ];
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
#else
  vec4 fchD = texture2D( uFchDetail, vFchUv );
  float fchStrand = fchD.a;
  #if defined( FCH_STUBBLE )
    diffuseColor.a *= smoothstep( 0.15, 0.55, fchStrand );
  #elif defined( FCH_BROW )
    // Soft hair over skin: a dense middle that feathers out, broken up by its strands.
    diffuseColor.a *= 0.9 * ( 1.0 - smoothstep( 0.05, 1.0, vFchLayer ) ) *
      mix( 0.25, 1.0, smoothstep( 0.2, 0.75, fchStrand ) );
    diffuseColor.rgb *= mix( 1.0, 0.6 + 0.6 * fchStrand, uFchAlbedoDetail );
  #elif defined( FCH_CARD )
    // A card shows one whole clump of its map (root at v = 0, tip at v = 1): A is coverage, B a
    // tone per strand. Minified, coverage is scaled up by the mip level's coverage-preserving
    // factor (Castaño; computed with the map), so distant hair keeps its density.
    vec2 fchTexels = vFchUv * vec2( textureSize( uFchDetail, 0 ) );
    vec2 fchDx = dFdx( fchTexels );
    vec2 fchDy = dFdy( fchTexels );
    float fchPMax = max( length( fchDx ), length( fchDy ) );
    float fchPMin = max( min( length( fchDx ), length( fchDy ) ), 1e-6 );
    // The level the hardware samples with anisotropic filtering (up to 8 taps).
    float fchLod = clamp( log2( fchPMax / min( fchPMax / fchPMin, 8.0 ) ), 0.0,
      float( FCH_COVERAGE_LEVELS - 1 ) );
    int fchL0 = int( floor( fchLod ) );
    int fchL1 = min( fchL0 + 1, FCH_COVERAGE_LEVELS - 1 );
    // Roots fade in over the first part of the card: a card that starts partway down the hair
    // blends into the clumps above it instead of starting with a straight edge.
    diffuseColor.a = fchStrand * smoothstep( 0.0, 0.3, vFchCard.x ) *
      mix( uFchCoverage[ fchL0 ], uFchCoverage[ fchL1 ], fract( fchLod ) );
    diffuseColor.rgb *= mix( 1.0, 0.55 + 0.9 * fchD.b, uFchAlbedoDetail );
    fchStrandVar = fchD.b - 0.5;
    // Roots sit deeper in the hair than tips: a little darker.
    diffuseColor.rgb *= 0.8 + 0.2 * smoothstep( 0.0, 0.45, vFchCard.x );
  #else
    // Gaps between strands sit deeper in the hair: darker.
    diffuseColor.rgb *= mix( 1.0, 0.45 + 0.75 * fchStrand, uFchAlbedoDetail );
    #ifdef FCH_HAIRLINE
      // Toward an open edge (the hairline, the nape, a lock's end) the under-layer fades out
      // softly: a gradient, unevened a little by the strands, resolved by alpha-to-coverage
      // without an alpha test. (Cutting it per strand drew a comb of blunt strand ends.) The
      // cards over it give the edge its locks. vFchLayer is the edge fade (0 away from edges).
      diffuseColor.a = saturate( 1.0 - vFchLayer * 1.25 + ( fchStrand - 0.4 ) * 0.35 );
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
    // Strands run along v: the surface direction in which v grows (as fchPerturb's B).
    vec3 fchQ0 = dFdx( - vViewPosition );
    vec3 fchQ1 = dFdy( - vViewPosition );
    vec2 fchSt0 = dFdx( vFchUv );
    vec2 fchSt1 = dFdy( vFchUv );
    vec3 fchB = cross( fchQ1, normal ) * fchSt0.y + cross( normal, fchQ0 ) * fchSt1.y;
    fchB -= normal * dot( fchB, normal );
    if ( dot( fchB, fchB ) > 1e-12 ) fchStrandDir = normalize( fchB );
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
    // Kajiya-Kay highlights along the strands: a sharp, light-coloured one shifted toward the
    // tips and a broad one tinted by the hair, shifted toward the roots, so hair has the
    // characteristic band of light across it instead of a plastic spot.
    vec3 fchH = normalize( directLight.direction + geometryViewDir );
    // On cards every strand shifts its highlight a little and has its own strength, so the
    // band of light breaks into strands instead of lighting a card's whole rectangle evenly.
    float fchShift = fchStrandVar * 0.4;
    vec3 fchT1 = normalize( fchStrandDir + geometryNormal * ( HAIR_SHIFT.x + fchShift ) );
    vec3 fchT2 = normalize( fchStrandDir + geometryNormal * ( HAIR_SHIFT.y + fchShift ) );
    float fchTH1 = dot( fchT1, fchH );
    float fchTH2 = dot( fchT2, fchH );
    float fchS1 = pow( sqrt( max( 0.0, 1.0 - fchTH1 * fchTH1 ) ), HAIR_EXPONENT.x );
    float fchS2 = pow( sqrt( max( 0.0, 1.0 - fchTH2 * fchTH2 ) ), HAIR_EXPONENT.y );
    float fchLit = smoothstep( -0.1, 0.4, dot( geometryNormal, directLight.direction ) );
    fchLit *= 1.0 + fchStrandVar * 1.6;
    reflectedLight.directSpecular += directLight.color * fchLit *
      ( fchS1 * HAIR_STRENGTH.x + fchS2 * HAIR_STRENGTH.y * material.diffuseColor );
  }
#endif
`;

/** The shader text each hook expects to find in three's chunks (checked by the tests). */
export const SHADER_HOOKS = {
  vertexPars: '#include <common>',
  vertexMain: '#include <begin_vertex>',
  fragmentPars: '#include <common>',
  fragmentSample: '#include <map_fragment>',
  fragmentRoughness: '#include <roughnessmap_fragment>',
  fragmentNormal: '#include <normal_fragment_maps>',
  skinDiffuse: SKIN_DIFFUSE_FROM,
} as const;

function inject(source: string, hook: string, code: string, before = false): string {
  if (!source.includes(hook)) throw new Error(`DetailMaterial: shader hook not found: ${hook}`);
  return source.replace(hook, before ? `${code}\n${hook}` : `${hook}\n${code}`);
}

/** Kinds shaded as hair, with the strand highlight. */
export const isHairKind = (kind: SurfaceKind): boolean =>
  kind === 'hair' || kind === 'hairShell' || kind === 'hairCard';

/**
 * The strand highlights (agent's choice, issue #151): shift along the normal, exponent and
 * strength of the sharp primary and the broad, hair-tinted secondary.
 */
export const HAIR_HIGHLIGHT = {
  shift: [0.12, -0.18],
  exponent: [90, 24],
  strength: [0.04, 0.12],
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
    kind === 'hairShell' ? 'FCH_SHELL' : '',
    kind === 'hairCard' ? 'FCH_CARD' : '',
    kind === 'hairCard' ? `FCH_COVERAGE_LEVELS ${HAIR_CARD_COVERAGE.scales.length}` : '',
    kind === 'hair' ? 'FCH_HAIRLINE' : '',
    isHairKind(kind) ? 'FCH_HAIR' : '',
    kind === 'stubble' ? 'FCH_STUBBLE' : '',
    kind === 'brow' ? 'FCH_BROW' : '',
    kind === 'eye' ? 'FCH_EYE' : '',
    kind === 'eye' ? `EYE_IRIS ${EYE.iris.toFixed(4)}` : '',
    kind === 'eye' ? `EYE_DEPTH ${EYE.depth.toFixed(4)}` : '',
    kind === 'eye' ? `EYE_GLINT ${glslVec2(EYE.glint)}` : '',
    isHairKind(kind) ? `HAIR_SHIFT ${glslVec2(HAIR_HIGHLIGHT.shift)}` : '',
    isHairKind(kind) ? `HAIR_EXPONENT ${glslVec2(HAIR_HIGHLIGHT.exponent)}` : '',
    isHairKind(kind) ? `HAIR_STRENGTH ${glslVec2(HAIR_HIGHLIGHT.strength)}` : '',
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
  if (kind === 'skin' || kind === 'eye' || isHairKind(kind)) {
    // The lights chunk is included by name; expand it so its diffuse term can be replaced (skin)
    // or followed by the strand highlight (hair).
    if (!lightsChunk.includes(SKIN_DIFFUSE_FROM)) {
      throw new Error('DetailMaterial: skin diffuse hook not found');
    }
    f = f.replace(
      '#include <lights_physical_pars_fragment>',
      lightsChunk.replace(SKIN_DIFFUSE_FROM, SKIN_DIFFUSE_TO),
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

  constructor(surface: SurfaceSpec, detailMap: Texture | null = null) {
    super();
    this.surface = surface;
    this.detailMap = detailMap;
    this.applySurface();
  }

  private applySurface(): void {
    const s = this.surface;
    this.roughness = s.roughness;
    this.metalness = 0;
    if (s.kind === 'hairCard') {
      // Coverage straight to multisample coverage: a strand's soft edge and tapering tip keep
      // their partial coverage instead of being cut at a threshold (which drew blunt, stepped
      // ends). Depth is written only for the samples covered.
      this.alphaToCoverage = true;
      this.side = DoubleSide;
    }
    if (s.kind === 'hairShell') {
      this.alphaTest = 0.5;
      this.alphaToCoverage = true;
      // Strands are seen from inside the shells too, and cards from either side.
      this.side = DoubleSide;
    }
    if (s.kind === 'hair') {
      // The hairline fade (see FCH_HAIRLINE): a soft gradient resolved by alpha-to-coverage
      // under multisampling (no alpha test, which would sharpen it into a cut).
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
    shader.uniforms.uFchWrap = { value: SKIN_WRAP };
    shader.uniforms.uFchMacro = { value: this.macroMap };
    shader.uniforms.uFchMacroRatio = { value: s.macro ? (s.tile ?? 1) / s.macro.tile : 1 };
    shader.uniforms.uFchMacroNormalScale = { value: s.macro?.normalScale ?? 0 };
    shader.uniforms.uFchCoverage = { value: HAIR_CARD_COVERAGE.scales };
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
      if (spec.kind !== 'hairShell' && spec.kind !== 'hairCard') d.side = m.side;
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
