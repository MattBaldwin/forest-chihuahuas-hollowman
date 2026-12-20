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
 *   toward its edges and tip, each strand ending at its own length. Alpha-to-coverage softens
 *   every alpha-tested edge under multisampling. All hair kinds add Kajiya-Kay strand
 *   highlights (a sharp light band and a broad hair-tinted one) along the strand direction.
 * - `stubble` is a see-through layer whose opacity follows short strands.
 * - `brow` is a see-through card whose opacity follows its strands and a feather value (second UV
 *   set): dense along the middle, fading out at the edges and the tail, so brows read soft.
 * - `eye` is a plain glossy colour map (sclera, iris, pupil): its "detail" is the eye's own
 *   colour texture, and the catchlight is the lights' specular reflection. No shader hooks.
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
uniform sampler2D uFchDetail;
uniform float uFchNormalScale;
uniform float uFchRoughness;
uniform float uFchRoughnessDetail;
uniform float uFchAlbedoDetail;
uniform vec3 uFchWrap;
uniform sampler2D uFchMacro;
uniform float uFchMacroRatio;
uniform float uFchMacroNormalScale;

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
    // A card is a clump of strands: it thins toward its edges and its tip, and each strand
    // stops at its own length (taller strands in the map reach further).
    float fchReach = 0.6 + 0.4 * fchStrand;
    diffuseColor.a = fchStrand * 1.7 - 0.1 -
      smoothstep( 0.5, 1.0, abs( vFchCard.y ) ) * 0.9 -
      smoothstep( fchReach - 0.3, fchReach, vFchCard.x ) * 1.2;
    diffuseColor.rgb *= mix( 1.0, 0.5 + 0.65 * fchStrand, uFchAlbedoDetail );
  #else
    // Gaps between strands sit deeper in the hair: darker.
    diffuseColor.rgb *= mix( 1.0, 0.45 + 0.75 * fchStrand, uFchAlbedoDetail );
    #ifdef FCH_HAIRLINE
      // Toward an open edge (the hairline, the nape) the hair thins out through its strands
      // instead of ending in a line. vFchLayer is the edge fade (0 away from any edge).
      diffuseColor.a = 1.0 + ( fchStrand - vFchLayer * 1.2 ) * 2.5;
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
#ifdef FCH_SKIN
  float fchNL = dot( geometryNormal, directLight.direction );
  vec3 fchWrapped = saturate( ( vec3( fchNL ) + uFchWrap ) / ( 1.0 + uFchWrap ) ) * directLight.color;
  reflectedLight.directDiffuse += fchWrapped * diffuseBRDF * ( 1.0 - F );
#else
  ${SKIN_DIFFUSE_FROM}
#endif
#ifdef FCH_HAIR
  {
    // Kajiya-Kay highlights along the strands: a sharp, light-coloured one shifted toward the
    // tips and a broad one tinted by the hair, shifted toward the roots, so hair has the
    // characteristic band of light across it instead of a plastic spot.
    vec3 fchH = normalize( directLight.direction + geometryViewDir );
    vec3 fchT1 = normalize( fchStrandDir + geometryNormal * HAIR_SHIFT.x );
    vec3 fchT2 = normalize( fchStrandDir + geometryNormal * HAIR_SHIFT.y );
    float fchTH1 = dot( fchT1, fchH );
    float fchTH2 = dot( fchT2, fchH );
    float fchS1 = pow( sqrt( max( 0.0, 1.0 - fchTH1 * fchTH1 ) ), HAIR_EXPONENT.x );
    float fchS2 = pow( sqrt( max( 0.0, 1.0 - fchTH2 * fchTH2 ) ), HAIR_EXPONENT.y );
    float fchLit = smoothstep( -0.1, 0.4, dot( geometryNormal, directLight.direction ) );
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
    kind === 'hair' ? 'FCH_HAIRLINE' : '',
    isHairKind(kind) ? 'FCH_HAIR' : '',
    kind === 'stubble' ? 'FCH_STUBBLE' : '',
    kind === 'brow' ? 'FCH_BROW' : '',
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
  if (kind === 'skin' || isHairKind(kind)) {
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
    if (s.kind === 'hairShell' || s.kind === 'hairCard') {
      this.alphaTest = 0.5;
      this.alphaToCoverage = true;
      // Strands are seen from inside the shells too, and cards from either side.
      this.side = DoubleSide;
    }
    if (s.kind === 'hair') {
      // The hairline fade (see FCH_HAIRLINE): alpha-tested strands, softened by multisampling.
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
    if (s.kind === 'eye') return;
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
