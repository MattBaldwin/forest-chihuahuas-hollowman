import {
  Color,
  type ColorRepresentation,
  DoubleSide,
  FrontSide,
  MeshBasicMaterial,
  type MeshBasicMaterialParameters,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  RGBADepthPacking,
  ShaderChunk,
  type Texture,
  Vector4,
} from 'three';
import { plainNear } from './flag';
import { BOUGH_STEPS, FALLEN, STALK } from './builder';
import { DARK_PLACES } from './layout';
import { LEAF_CELL } from './textures';
import { GLANCES } from './glances';
import { OPENINGS, TRUNK_REACH } from './openings';
import { T } from './uniforms';
import { LAMP_PARS } from './lamp-map';

/**
 * The trial's one surface shader (#315), as patches on three's own lit materials so shadows, the
 * light pool and the flashlight all work. A plant, trunk, stone, plank or person differs only in
 * the options here; the light, the air and the dark places are the same code for all of them, which
 * is what makes the scene read as one picture.
 */
export interface SurfaceOptions {
  /** Alpha-tested leaf card texture (`leafAtlas`): tone in RGB, shape in A. */
  leaves?: Texture;
  /** With `leaves`: only for solid shapes low on the ground (`isSolid`), so no pixel is discarded. */
  solid?: boolean;
  /** Light coming through from behind (leaves, grass): 0 none. */
  through?: number;
  /** How much a lamp's light spreads round what lies flat at night (0 not at all). */
  soft?: number;
  /** Tiling detail (R tone, G height, BA slope), and how it is laid on. */
  detail?: Texture;
  lay?: 'uv' | 'world' | 'bind';
  /** Repeats per metre (`world`, `bind`) or per uv unit. */
  scale?: number;
  /** How strongly the tone and the slope show. */
  tone?: number;
  bump?: number;
  /** Moss on what faces up. */
  moss?: ColorRepresentation;
  mossAmount?: number;
  /** Moss ends at a ragged line, as it does on stone; on bark it thins out. */
  mossEdge?: boolean;
  /** How bright the moon draws its edges at night, if not as its kind has it. */
  edge?: number;
  /** An edge of light round the silhouette (people). */
  rim?: number;
  /** Sways in the wind by its `aWind` attribute (on wood that `opens`: a branch's radius, m). */
  wind?: boolean;
  /** Physically based highlights at this roughness (people, metal); otherwise plain diffuse. */
  roughness?: number;
  twoSided?: boolean;
  /** Melts away whole when the camera is right against it, so a trunk never hides the player. */
  opens?: boolean;
  /** Melts where the camera comes right up to it (what people left behind). */
  melts?: boolean;
  /**
   * With `bind`: what is taller than a knee ducks before the camera, which would else look at a
   * cattail's head from a hand away. A uniform, not a program of its own.
   */
  ducks?: boolean;
  /**
   * Cloth (weave, wrinkles, damp) instead of the detail: `true` for all of it, or `marked` where the
   * uv is `CLOTH_UV`, so timber and canvas can share one material.
   */
  cloth?: true | 'marked';
  /** By day barely there: a soft-edged shade that comes and goes. Whole and black at night. */
  lurks?: boolean;
  /**
   * No shadow falls on it: the shadow code is compiled out, vertex and fragment (#412: ground
   * cover is most of the forest's pixels, and its nine-tap shadow filter the dearest part of them).
   */
  unshaded?: boolean;
  /** A house and what is in it: its rooms have only the light of their windows (`house-look.ts`). */
  house?: boolean;
  color?: ColorRepresentation;
  /** How much of its light it keeps at night: pale bark would glow. A uniform, no program. */
  nightly?: number;
  /** For leaf cards whose texture does not keep its cover when it shrinks: over 1 fills them out. */
  thin?: number;
}

/** A flashlight's most, the raw light that gives half of it, and how fast it fades outwards. */
const TORCH = { most: 17, half: 16, narrow: 5, spill: 1.4, beside: 2.8 } as const;

/**
 * The mist's edge round the safe ground: half its width and how far it wanders in and out (m), or it
 * is a drawn ring; how much of the mist is gone inside; and the colour of what is left there.
 */
const EDGE_BAND = '0.9';
const WANDERS = '0.7';
const THINNED = '0.9';
const WARM_MIST = 'vec3( 0.30, 0.13, 0.035 )';

export const AIR_PARS = /* glsl */ `
uniform float ltTime;
uniform float ltDay;
// How strong what burns is, and how far the night's own cool light has come: the same
// for every pixel of a picture, so worked out once and not here.
uniform float ltEve;
uniform float ltCold;
uniform vec3 ltSunDir;
uniform vec3 ltHazeNear;
uniform vec3 ltHazeFar;
uniform vec4 ltAir;
uniform vec3 ltGlow;
uniform vec3 ltDark;
uniform vec3 ltMist;
uniform vec3 ltSafe;
uniform vec4 ltPlaces[ ${DARK_PLACES.length} ];
${LAMP_PARS}
float ltDarkness( vec3 p ) {
  float k = 0.0;
  for ( int i = 0; i < ${DARK_PLACES.length}; i ++ ) {
    vec4 c = ltPlaces[ i ];
    k = max( k, c.w * ( 1.0 - smoothstep( c.z * 0.5, c.z * 1.08, distance( p.xz, c.xy ) ) ) );
  }
  return k * ( 1.0 - smoothstep( 5.0, 12.0, p.y ) );
}
float ltIndoors = 0.0; // 1 inside a tent, where no mist gets in, and most of that on its cloth
/* Clear up close; further off, things cool and pale in steps, and warm towards the light. */
vec3 ltThroughAir( vec3 color, vec3 world, float dark, float misty ) {
  vec3 ray = world - cameraPosition;
  float d = length( ray );
  float away = max( d - 9.0, 0.0 ) / ltAir.x;
  float f = ltAir.y * ( 1.0 - exp( - away * ( 0.75 + away ) ) );
  vec3 haze = mix( ltHazeNear, ltHazeFar, smoothstep( 0.1, 0.85, f ) );
  float toward = pow( max( dot( ray / max( d, 1e-3 ), ltSunDir ), 0.0 ), 5.0 );
  haze += ltGlow * ltAir.z * toward;
  color = mix( color, haze, f * ( 1.0 - 0.8 * dark ) );
  // Mist lies along the ground, thin and uneven, and only at night does it amount to anything.
  float bed = 0.55 + 0.45 * sin( world.x * 0.33 + ltTime * 0.05 + 1.7 * sin( world.z * 0.21 ) );
  float low = mix( exp( - max( world.y - 0.5, 0.0 ) * 1.0 ) * bed, exp( - max( world.y + 0.3, 0.0 ) * 1.15 ), ltDay ) * smoothstep( 9.0, 34.0, d );
  // In hollows between the trees it gathers, knee-deep: pale floors that set off what stands there.
  float pool = smoothstep( 0.1, 1.0, sin( world.x * 0.23 + 1.4 * sin( world.z * 0.13 + 0.6 ) + ltTime * 0.02 ) * sin( world.z * 0.27 + 1.1 * sin( world.x * 0.11 ) ) );
  low = max( low, 1.05 * pool * ( 1.0 - ltDay ) * exp( - max( world.y - 0.25, 0.0 ) * 1.1 ) * smoothstep( 7.0, 18.0, d ) );
  // Mist is round what stands in it: close by it stays behind a tent or a person, not on them.
  low *= mix( misty, 1.0, smoothstep( 24.0, 60.0, d ) );
  // The fire drives it back: on the ground it keeps safe there is a last thin warm breath of it, and
  // right outside it lies as everywhere. Where the one ends and the other begins is the safe edge.
  float safe = ( 1.0 - smoothstep( - ${EDGE_BAND}, ${EDGE_BAND}, distance( world.xz, ltSafe.xy ) - ltSafe.z + ${WANDERS} * ( bed - 0.55 ) ) ) * clamp( ltSafe.z, 0.0, 1.0 ) * ( 1.0 - ltDay );
  low *= 1.0 - ${THINNED} * safe;
  return mix( color, mix( ltMist, ${WARM_MIST}, safe ), low * ltAir.w * ( 1.0 - 0.6 * dark ) * ( 1.0 - ltIndoors ) );
}
`;

/**
 * Shadow edges without a pattern. three turns its five samples by per-pixel noise, which shows as a
 * grid of dots on plain ground and cloth. This is a fixed 5 × 5 tent from nine filtered samples
 * (Castaño's weights): as soft, and smooth.
 */
export const SMOOTH_SHADOWS = ((): string => {
  const chunk = ShaderChunk.shadowmap_pars_fragment;
  const from = chunk.indexOf('vec2 texelSize = vec2( 1.0 ) / shadowMapSize;');
  const end = ') * 0.2;';
  const to = chunk.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error('three changed its shadow filter');
  return `uniform float ltShade;
${chunk.slice(0, from)}
    vec2 uv = shadowCoord.xy * shadowMapSize;
    vec2 base = floor( uv + 0.5 );
    vec2 st = uv + 0.5 - base;
    base = ( base - 0.5 ) / shadowMapSize;
    vec3 wu = vec3( 4.0 - 3.0 * st.x, 7.0, 1.0 + 3.0 * st.x );
    vec3 wv = vec3( 4.0 - 3.0 * st.y, 7.0, 1.0 + 3.0 * st.y );
    vec3 du = vec3( ( 3.0 - 2.0 * st.x ) / wu.x - 2.0, ( 3.0 + st.x ) / 7.0, st.x / wu.z + 2.0 ) / shadowMapSize.x;
    vec3 dv = vec3( ( 3.0 - 2.0 * st.y ) / wv.x - 2.0, ( 3.0 + st.y ) / 7.0, st.y / wv.z + 2.0 ) / shadowMapSize.y;
    shadow = 0.0;
    for ( int j = 0; j < 3; j ++ )
      for ( int i = 0; i < 3; i ++ )
        shadow += wu[ i ] * wv[ j ] * texture( shadowMap, vec3( base + vec2( du[ i ], dv[ j ] ), shadowCoord.z ) );
    shadow /= 144.0;
    // Shadows end by where they fall, all alike: with the distance, and at the edge of the map.
    vec2 rim = min( shadowCoord.xy, 1.0 - shadowCoord.xy );
    shadowIntensity *= smoothstep( 0.0, 0.05, min( rim.x, rim.y ) )
      * ( 1.0 - smoothstep( ltShade * 0.75, ltShade, length( vViewPosition ) ) );${chunk.slice(to + end.length)}`;
})();

/**
 * A flashlight as the eye sees one: evenly bright from arm's length to where it gives out, and
 * softly less from the middle outwards. Its level is held by distance alone and only then shaped:
 * held afterwards, like a fire's, all but the last of the edge came out equally bright, and the
 * beam was a flat patch with a rim. The shape is this one alone, without the lights' own picture.
 */
/** How much of a torch's light a shadow takes away: less, the further off it falls. */
const SOFTER = '0.76 - 0.46 * smoothstep( 4.0, 10.0, vSpotLightCoord[ i ].w )';
const [TORCH_PARS, TORCH_LIGHTS] = ((): [string, string] => {
  const swap = (chunk: string, from: string, to: string): string => {
    if (chunk.split(from).length !== 2) throw new Error('three changed its spot lights');
    return chunk.replace(from, to);
  };
  let pars = swap(
    ShaderChunk.lights_pars_begin,
    'light.color = spotLight.color * spotAttenuation;',
    /* glsl */ `float r = sqrt( max( 0.0, 1.0 / ( angleCos * angleCos ) - 1.0 ) / ( 1.0 / ( spotLight.coneCos * spotLight.coneCos ) - 1.0 ) );
      light.color = spotLight.color;`,
  );
  pars = swap(
    pars,
    'light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );',
    /* glsl */ `light.color *= getDistanceAttenuation( lightDistance, spotLight.distance, spotLight.decay );
      ltTorch = 1.0;
      ltBeam = exp( - ${TORCH.narrow.toFixed(2)} * r * r ) * ( 1.0 - smoothstep( 0.7, 1.0, r ) );
      // What lies at the player's feet would still be the brightest of all.
      light.color *= ${TORCH.most.toFixed(2)} / ( max( max( light.color.r, light.color.g ), light.color.b ) + ${TORCH.half.toFixed(1)} )
        * ltBeam * mix( 0.55, 1.0, smoothstep( 1.0, 4.5, lightDistance ) );`,
  );
  const lights = swap(
    ShaderChunk.lights_fragment_begin,
    'directLight.color = inSpotLightMap ? directLight.color * spotColor.rgb : directLight.color;',
    '',
  );
  // Its shadows are soft: right behind a lit leaf the ground is not a hole cut out of the picture,
  // and further out a trunk's would lie across the path like a bar.
  const shadow = /getShadow\( spotShadowMap\[ i \][^;]*? \) : 1\.0;/;
  if (!shadow.test(lights)) throw new Error('three changed its spot shadows');
  return [
    `float ltTorch = 0.0, ltBeam = 0.0;\n${pars}`,
    lights.replace(shadow, (s) => `mix( 1.0, ${s.slice(0, -7)}, ${SOFTER} ) : 1.0;`),
  ];
})();

/**
 * What people left also catches what a torch spills beside its beam, up to a few steps away. A tent's flap
 * reaches from the grass to over the player's head: without it the part above the cone stayed navy,
 * right beside the light and in front of a lit wall.
 */
const TORCH_SPILLS = ((): string => {
  const none = /else {\s*light\.color = vec3\( 0\.0 \);\s*light\.visible = false;\s*}\s*}\s*#endif/;
  const at = TORCH_PARS.indexOf('void getSpotLightInfo');
  const rest = TORCH_PARS.slice(at);
  if (at < 0 || !none.test(rest)) throw new Error('three changed its spot lights');
  return (
    // Kept apart until the beam's shadow has been taken: it would cut holes into this too.
    'vec3 ltSpill = vec3( 0.0 );\n' +
    TORCH_PARS.slice(0, at) +
    rest.replace(
      none,
      /* glsl */ `else {
      light.color = vec3( 0.0 );
      light.visible = false;
    }
    float power = max( max( spotLight.color.r, spotLight.color.g ), spotLight.color.b );
    ltSpill = spotLight.color / ( power + 1.0 ) * ${TORCH.spill.toFixed(1)} * smoothstep( - 0.75, 0.9, angleCos ) * exp( - dot( lVector, lVector ) / ${(TORCH.beside ** 2).toFixed(2)} );
    if ( power > 0.0 ) ltTorch = 1.0;
  }
#endif`,
    )
  );
})();

/** Timber and cloth people left behind (`TORCH_SPILLS`). */
const left = (o: SurfaceOptions): boolean => !!o.house || !!o.cloth || (!!o.melts && !o.opens);

/** What keeps part of its own colour by the moon (`DYED`): cloth, timber and rope. */
const owns = (o: SurfaceOptions): boolean => !!o.cloth || (left(o) && o.lay === 'uv');

/** What has parts inside a tent (`ROOM_UV`). */
const rooms = (o: SurfaceOptions): boolean => !!o.house || (!!o.melts && o.lay === 'uv');

/** Where the moon's blue gives way to a torch: that, and bark. */
const fades = (o: SurfaceOptions): boolean => left(o) || (!!o.opens && !o.leaves);

/**
 * How much of the moon goes there. In a torch's spill, which has little shape of its own, some of it
 * stays on cloth: it draws the folds, and `DYED` takes the blue out of it.
 */
const MOON_GOES = '( 0.9 * ltGot * mix( ltFolds, 1.0, ltFull ) )';

/** 1 on a leaf lying on the ground (`FALLEN`): by night it takes no more light than the ground. */
const LYING = `( step( abs( vLtLeaf.x - ${FALLEN.u.toFixed(4)} ), 1e-4 ) * step( abs( vLtLeaf.y - ${FALLEN.v.toFixed(4)} ), 1e-4 ) * ( 1.0 - ltDay ) )`;

/** Crowns shade themselves softly: hard shade among leaves reads as black blots. */
const CROWN_SHADOWS = SMOOTH_SHADOWS.replace(
  'return mix( 1.0, shadow, shadowIntensity );',
  'return mix( 1.0, shadow, shadowIntensity * ( 1.0 - 0.45 * abs( vLtCrown ) ) );',
);

function vertex(o: SurfaceOptions): [string, string] {
  const pars = /* glsl */ `#include <common>
varying vec3 vLtWorld;
varying vec3 vLtNormal;
${o.lay === 'bind' ? 'varying vec3 vLtBind; varying vec3 vLtBindN; uniform float ltDucks;' : ''}
${o.lay === 'uv' ? 'varying vec2 vLtUv;' : ''}
${o.wind || o.opens ? 'attribute float aWind;' : ''}${o.opens && !o.leaves ? ' attribute vec2 aCard;' : ''}${o.wind || o.lurks ? 'uniform float ltTime;' : ''}
${o.leaves ? 'varying vec2 vLtLeaf; varying float vLtCrown; attribute vec2 aCard;' : ''}
${o.leaves ? CLEAR : ''}${o.leaves || o.opens ? BOUGH : ''}
${o.melts && !o.opens ? 'varying float vLtKeep;' : ''}${o.mossEdge ? 'varying float vLtMossy;' : ''}
${o.melts ? 'attribute float aHold;' : ''}
attribute float aSwap; varying float vLtSwap;
${TURNING}
${o.lurks ? 'attribute float aWind; uniform float ltDay; varying float vLtEye;' : ''}
${o.opens || o.melts || o.leaves ? KEEP : ''}${o.opens || o.leaves ? SLIMS : ''}`;
  const main = /* glsl */ `
vLtSwap = aSwap;
${o.lay === 'bind' ? 'vLtBind = position; vLtBindN = normal;' : ''}
${o.lay === 'uv' ? 'vLtUv = uv;' : ''}
${o.leaves ? 'vLtLeaf = uv;' : ''}
#ifdef USE_INSTANCING
  mat4 ltModel = modelMatrix * instanceMatrix;
#else
  mat4 ltModel = modelMatrix;
#endif
${
  o.wind
    ? /* glsl */ `{
  vec3 at = ( ltModel * vec4( transformed, 1.0 ) ).xyz;
  float gust = sin( ltTime * 0.7 + at.x * 0.11 + at.z * 0.09 ) * 0.5 + 0.5;
  float sway = sin( ltTime * 1.9 + at.x * 0.8 + at.z * 0.6 + at.y * 0.35 );
  float flutter = sin( ltTime * 5.3 + at.x * 3.1 + at.y * 2.3 + at.z * 2.7 );
  // What grows on a bough has the bough in front of the point.
  float bend = ${o.leaves ? 'aCard.y > 50.0 ? fract( aWind ) : aWind' : 'aWind'};
  transformed.xz += bend * ( vec2( 0.07, 0.05 ) * sway * ( 0.35 + 0.65 * gust ) + 0.018 * flutter );
}`
    : ''
}
${
  o.lay === 'bind'
    ? /* glsl */ `
if ( ltDucks > 0.0 && transformed.y > ltDucks ) {
  // It bows away from the lens about a point low on its stems: drawn straight down, its heads
  // stood in the picture for a while without them.
  vec2 off = ltModel[ 3 ].xz - cameraPosition.xz;
  float far = length( off );
  float bow = 1.35 * ( 1.0 - smoothstep( 0.8, 2.2, far ) );
  float size = length( ltModel[ 1 ].xyz );
  float high = transformed.y - ltDucks;
  transformed.y = ltDucks + high * cos( bow );
  vec2 by = off / max( far, 1e-3 ) * high * sin( bow ) / size;
  transformed += vec3( by.x, 0.0, by.y ) * mat3( ltModel );
}`
    : ''
}
vLtWorld = ( ltModel * vec4( transformed, 1.0 ) ).xyz;
vLtNormal = normalize( mat3( ltModel ) * objectNormal );
${o.mossEdge ? 'vLtMossy = fract( sin( dot( ltModel[ 3 ].xz, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );' : ''}
${o.leaves ? 'vLtTall = position.y * length( ltModel[ 1 ].xyz );' : ''}
${
  // A hollow in its side goes with it.
  o.opens
    ? /* glsl */ `
// A branch goes with the needles on it, drawn back into its trunk. It stays solid: this follows
// where the camera is, so a branch half see-through could last.
if ( aWind > 0.0 ) {
  transformed = mix( ltFoot( aCard.y ), transformed, ltHeld( ltModel, aCard.y ) * smoothstep( 0.3, 0.9, ltKeep( ltModel[ 3 ].xyz ) ) );
  float thick = ltTurn( 0.5 );
  transformed -= normal * aWind * ( 1.0 - thick );
  vLtWorld = ( ltModel * vec4( transformed, 1.0 ) ).xyz;
}
if ( aWind == 0.0 ) transformed *= ${ONCE};
if ( ltKeep( ltModel[ 3 ].xyz ) < 1.0 ) {
vec3 slim = ltSlim( vLtWorld, ltModel[ 3 ].xyz ) - vLtWorld;
transformed += ( slim * mat3( ltModel ) ) / dot( ltModel[ 0 ].xyz, ltModel[ 0 ].xyz );
vLtWorld += slim;
}`
    : o.melts
      ? HOLD
      : ''
}
${
  o.leaves
    ? /* glsl */ `
float ltGone = ltKeep( ltModel[ 3 ].xyz );
vLtCrown = 0.0;
if ( aCard.y > 50.0 ) {
  // A conifer's spray turns about its own length, which its normal holds. Each folds away by itself
  // near the camera, so nothing is cut and nothing solid is left behind; it goes with its branch.
  vLtCrown = 0.6;
  float held = ltHeld( ltModel, aWind ) * smoothstep( 0.12 + 0.35 * ltOwn( position ), 0.5 + 0.5 * ltOwn( position ), ltGone );
  transformed = mix( ltFoot( aWind ), transformed, held );
  vLtWorld = ( ltModel * vec4( transformed, 1.0 ) ).xyz;
  float size = length( ltModel[ 0 ].xyz );
  vec3 along = vLtNormal;
  vec3 to = normalize( cameraPosition - vLtWorld );
  // Seen end-on it would shrink to nothing: it leans a little towards the picture.
  vec3 lean = normalize( along - to * dot( along, to ) * 0.5 );
  vec3 across = normalize( cross( lean, to ) + vec3( 0.0, 1e-4, 0.0 ) );
  float keep = held * ltTurn( ltOwn( position ) );
  float wide = aCard.y - 100.0;
  vec3 spread = ( lean * aCard.x + across * wide ) * size * keep;
  vLtWorld += spread;
  vLtNormal = normalize( vec3( along.x * 0.62, 0.72, along.z * 0.62 ) + across * sign( wide ) * 0.3 );
  transformed += ( spread * mat3( ltModel ) ) / ( size * size );
} else if ( aCard.y < - 40.0 ) {
  vLtCrown = - 1.0; // the heart of a mass of leaves
  transformed *= ${ONCE};
  // Where a bush opens its hearts sink with the leaves, or they stood there bare.
  if ( vLtTall < 2.0 ) {
    float sunk = transformed.y * 0.75 * ( 1.0 - ltParted( vLtWorld ) );
    transformed.y -= sunk;
    vLtWorld -= ltModel[ 1 ].xyz * sunk;
  }
  if ( ltGone < 1.0 ) {
vec3 slim = ltSlim( vLtWorld, ltModel[ 3 ].xyz ) - vLtWorld;
transformed += ( slim * mat3( ltModel ) ) / dot( ltModel[ 0 ].xyz, ltModel[ 0 ].xyz );
vLtWorld += slim;
  }
} else if ( dot( aCard, aCard ) > 0.0 && aCard.y != ${STALK.toFixed(1)} ) {
  // Leaf clusters turn to the camera; those round the back of their mass fold away to nothing.
  vLtCrown = 1.0;
  // Right at the eye none may fill the picture, however low its plant.
  float clear = ltClear( vLtWorld ) * smoothstep( 1.1, 2.7, distance( vLtWorld, cameraPosition ) ) * ltTurn( ltOwn( position ) ) * smoothstep( 0.12 + 0.35 * ltOwn( position ), 0.5 + 0.5 * ltOwn( position ), ltGone );
  // The crown of a tree goes with its trunk; a bush opens.
  if ( vLtTall < 2.0 ) clear *= ltParted( vLtWorld );
  float size = length( ltModel[ 0 ].xyz );
  vec3 to = normalize( cameraPosition - vLtWorld );
  vec3 right = normalize( cross( vec3( 0.0, 1.0, 0.001 ), to ) );
  vec3 spread = right * aCard.x + cross( to, right ) * aCard.y;
  spread *= clear * size * smoothstep( - 0.75, - 0.45, dot( vLtNormal, to ) );
  vLtWorld += spread;
  vLtNormal = normalize( vLtNormal + spread * 0.35 );
  transformed += ( spread * mat3( ltModel ) ) / ( size * size );
} else {
  // A fern, a flower or a tuft folds down whole when the camera is almost in it.
  vec3 foot = ltModel[ 3 ].xyz;
  vec3 eye = cameraPosition - foot;
  float size = length( ltModel[ 0 ].xyz );
  bool stalk = aCard.y == ${STALK.toFixed(1)};
  eye.y -= clamp( eye.y, 0.0, ( stalk ? aCard.x : 0.9 ) * size );
  float near = ( stalk ? smoothstep( 1.0, 1.8, length( eye ) ) * ltAside( foot ) : smoothstep( 0.8, 1.5, length( eye ) ) ) * ltTurn( ltOwn( foot ) );
  transformed *= near;
  vLtWorld = mix( foot, vLtWorld, near );
}
// A crown goes with its trunk, up to its top: each leaf folds away in its own time, and the solid
// hearts behind them close in on the trunk. What only grows at its foot stays.`
    : ''
}
${
  // Each in its own time: there for some twenty seconds in every minute. Whoever comes near sees it
  // step behind its trunk (`instanceColor`: how far off that is, and how thick), whichever way they come from.
  o.lurks
    ? /* glsl */ `
vLtEye = aWind;
float come = smoothstep( 0.3, 0.6, sin( ltTime * 0.11 + ltModel[ 3 ].x * 1.7 + ltModel[ 3 ].z * 2.3 ) );
// By night they stay.
come = max( come, 1.0 - smoothstep( 0.3, 0.6, ltDay ) );
// Not by the remainder: at the very end of a change that is 0 again, and it stood there whole for
// one picture.
if ( aSwap != 0.0 ) {
  float gone = abs( aSwap ) > 1.0 ? abs( aSwap ) - 1.0 : abs( aSwap );
  come *= smoothstep( 0.0, 0.9, aSwap > 0.0 ? gone : 1.0 - gone );
}
float hidden = 1.0 - come;
{
  // However anyone looks, the trunk (its radius is the middle of 'instanceColor') is in front of
  // more than half of it: a shoulder and the head look past the bark.
  vec3 trunk = ltModel[ 3 ].xyz + vec3( instanceColor.x, 0.0, instanceColor.z );
  vec3 past = trunk - cameraPosition;
  past.y = 0.0;
  past = normalize( past );
  vec3 aside = vec3( past.z, 0.0, - past.x ) * ( fract( ltModel[ 3 ].x * 7.3 ) < 0.5 ? - 1.0 : 1.0 );
  vec3 at = vLtWorld - ltModel[ 3 ].xyz;
  // Drawn in to the width of the trunk.
  at -= aside * dot( at, aside ) * 0.55 * hidden;
  vec3 to = trunk + past * ( instanceColor.y + 0.2 ) + aside * ( 0.93 * instanceColor.y * come ) + at;
  vec3 by = to - vLtWorld;
  transformed += ( by * mat3( ltModel ) ) / dot( ltModel[ 0 ].xyz, ltModel[ 0 ].xyz );
  vLtWorld = to;
}
// Behind the trunk it is out of every picture.
if ( hidden > 0.995 ) transformed *= 0.0;
`
    : ''
}
#include <project_vertex>`;
  return [pars, main];
}

/**
 * How much of a leaf at `p` to keep: those at head height right in front of the camera would hide
 * the player (under a tree, among tall shrubs). Low ferns and grass stay, as a foreground:
 * `vLtTall` is the height above the plant's foot.
 */
const CLEAR = /* glsl */ `
varying float vLtTall;
float ltClear( vec3 p ) {
  float high = smoothstep( 1.75, 2.1, vLtTall ) * smoothstep( - 2.3, - 1.7, p.y - cameraPosition.y );
  return mix( 1.0, smoothstep( 2.6, 4.9, distance( p, cameraPosition ) ), high );
}`;
/** How much of a conifer's spray at `p` to keep: none at the eye, or across the player's back. */
const BOUGH = /* glsl */ `
uniform vec3 ltGazes[ ${GLANCES} ];
uniform vec3 ltWhos[ ${GLANCES} ];
float ltBough( vec3 p, vec3 eye, vec3 who ) {
  vec3 line = who - eye;
  float along = dot( p - eye, line ) / dot( line, line );
  float aside = distance( p, eye + line * clamp( along, 0.0, 1.0 ) );
  float open = max( smoothstep( 0.7, 1.35, aside ), smoothstep( 0.95, 1.15, along ) );
  return smoothstep( 1.3, 2.5, distance( p, eye ) ) * open;
}
/** How much to keep of a thin plant at 'foot': none between the camera and the player. */
float ltAside( vec3 foot ) {
  float kept = 0.0;
  for ( int k = 0; k < ${GLANCES}; k ++ ) {
    vec2 line = ltWhos[ k ].xz - ltGazes[ k ].xz;
    vec2 to = foot.xz - ltGazes[ k ].xz;
    float along = dot( to, line ) / max( dot( line, line ), 1e-4 );
    // One that stands before his feet covers no more than a boot.
    kept += max( smoothstep( 0.35, 0.75, distance( to, line * clamp( along, 0.0, 1.0 ) ) ), smoothstep( 0.8, 1.0, along ) );
  }
  return kept * ${(1 / GLANCES).toFixed(4)};
}
/**
 * How much of a bush's leaves at 'p' to keep: none before the player from the thighs up, all beside
 * them. By where camera and player were in the last moments, so none goes between two pictures.
 */
float ltParted( vec3 p ) {
  // Far off, or in a light's own view: a shadow stays whole.
  if ( distance( p, cameraPosition ) > 8.0 ) return 1.0;
  float kept = 0.0;
  for ( int k = 0; k < ${GLANCES}; k ++ ) {
    vec3 line = ltWhos[ k ] - ltGazes[ k ];
    float along = dot( p.xz - ltGazes[ k ].xz, line.xz ) / max( dot( line.xz, line.xz ), 1e-4 );
    float aside = distance( p.xz, ltGazes[ k ].xz + line.xz * clamp( along, 0.0, 1.0 ) );
    // As broad as the player looks at that distance, and a leaf's width to either side.
    float open = smoothstep( 0.2 + 0.3 * along, 0.45 + 0.45 * along, aside );
    float under = smoothstep( 0.45, 0.8, ltGazes[ k ].y + line.y * along - p.y );
    kept += max( max( open, under ), smoothstep( 0.95, 1.1, along ) );
  }
  return kept * ${(1 / GLANCES).toFixed(4)};
}
/** Where a bough ('boughOf') comes out of its trunk, in the tree's own measure. */
vec3 ltFoot( float bough ) {
  return vec3( 0.0, mod( floor( bough ) - 1.0, 64.0 ) * ${BOUGH_STEPS.high.toFixed(3)}, 0.0 );
}
// How much is left of a bough ('boughOf'), from its foot to its tip: one share for all of it, wood
// and needles, or its last sprays would hang in the air.
float ltHeld( mat4 tree, float bough ) {
  if ( bough < 1.0 ) return 1.0;
  float code = floor( bough ) - 1.0;
  code = floor( code / 64.0 );
  float way = mod( code, 32.0 ) * ${((2 * Math.PI) / BOUGH_STEPS.ways).toFixed(6)};
  code = floor( code / 32.0 );
  float len = ( mod( code, 8.0 ) + 1.0 ) * ${BOUGH_STEPS.long.toFixed(3)};
  code = floor( code / 8.0 );
  bool stout = code > 3.5;
  float rise = mod( code, 4.0 ) * ${BOUGH_STEPS.slope.toFixed(3)} + ${BOUGH_STEPS.down.toFixed(3)};
  vec3 foot = ( tree * vec4( ltFoot( bough ), 1.0 ) ).xyz;
  vec3 along = mat3( tree ) * ( vec3( cos( way ), rise, sin( way ) ) * len );
  if ( distance( foot, cameraPosition ) > 12.0 ) return 1.0;
  // Most boughs are nowhere near the lens or its line to the player, in any of those moments.
  vec3 line = ltWhos[ 0 ] - ltGazes[ 0 ];
  vec3 on = ltGazes[ 0 ] + line * clamp( dot( foot - ltGazes[ 0 ], line ) / dot( line, line ), 0.0, 1.0 );
  if ( min( distance( foot, on ), distance( foot, ltGazes[ ${GLANCES - 1} ] ) ) > length( along ) + 4.5 ) return 1.0;
  float held = 0.0;
  // The mean over the last moments, or a quick turn would take it away between two pictures.
  for ( int k = 0; k < ${GLANCES}; k ++ ) {
    vec3 eye = ltGazes[ k ];
    float least = 1.0;
    for ( int i = 1; i < 6; i ++ ) {
      vec3 at = foot + along * 0.2 * float( i );
      least = min( least, stout ? smoothstep( 0.35, 0.95, distance( at, eye ) ) : ltBough( at, eye, ltWhos[ k ] ) );
    }
    held += smoothstep( 0.45, 0.95, least );
  }
  held *= ${(1 / GLANCES).toFixed(4)};
  // Where the lens would be inside it, it goes at once.
  float touch = 9.0;
  for ( int i = 1; i < 6; i ++ ) touch = min( touch, distance( foot + along * 0.2 * float( i ), cameraPosition ) );
  return held * smoothstep( 0.35, 0.8, touch );
}`;
/** How much is left of what stands at `foot`, and of what is rooted against it (`Openings`). */
const KEEP = /* glsl */ `
uniform vec3 ltOpen[ ${OPENINGS} ];
float ltKeep( vec3 foot ) {
  float keep = 1.0;
  for ( int i = 0; i < ${OPENINGS}; i ++ )
    if ( distance( ltOpen[ i ].xy, foot.xz ) < ${TRUNK_REACH.toFixed(2)} ) keep = min( keep, ltOpen[ i ].z );
  return keep;
}`;
/**
 * A tree that goes stays solid to the last: its wood closes in on its own axis until nothing is
 * left, and its leaves fold away. Half see-through it was a sheet of glass before the player, and
 * four samples a pixel made its first step a jump (they mix as light does: with a quarter of the
 * wood behind it showing, dark bark looks half gone).
 */
const SLIMS = /* glsl */ `
vec3 ltSlim( vec3 p, vec3 foot ) {
  for ( int i = 0; i < ${OPENINGS}; i ++ )
    if ( distance( ltOpen[ i ].xy, foot.xz ) < ${TRUNK_REACH.toFixed(2)} ) p.xz = ltOpen[ i ].xy + ( p.xz - ltOpen[ i ].xy ) * smoothstep( 0.0, 1.0, ltOpen[ i ].z );
  return p;
}`;
/**
 * Multisampled, a melting pane covers fewer and fewer of each pixel's samples: truly see-through,
 * with no pattern. Without samples (Low) it takes the game's own rule, the noise of `OccluderFade`.
 */
const PANE = /* glsl */ `
#ifdef ALPHA_TO_COVERAGE
  if ( vLtUv.x > 150.0 ) ltMelt *= 0.3;
#else
  if ( vLtUv.x > 150.0 ) discard; // no half measures on Low: glass so clear it isn't there
#endif`;
/** An even spread of thresholds over the screen's pixels. */
const DOTS = `fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) )`;
/**
 * What people left goes whole, never cut open, when the camera comes up to the box round it
 * (`Openings`). Without `aHold` it melts by the metre (`melt`).
 */
const HOLD = /* glsl */ `vLtKeep = aHold > 0.0 ? ltKeep( ltModel[ 3 ].xyz ) : - 1.0;`;
const melt = (
  panes = false,
) => /* glsl */ `// Four samples a pixel make a slow fade over a broad sheet into rings: a clean edge instead.
  float ltMelt = vLtKeep < 0.0 ? smoothstep( 1.41, 1.45, distance( vLtWorld, cameraPosition ) ) : vLtKeep;
${panes ? PANE : ''}
#ifdef ALPHA_TO_COVERAGE
  if ( ltMelt < 0.02 ) discard;
  diffuseColor.a *= ltMelt;
#else
  if ( ltMelt < 0.999 && ltMelt <= ltPatch( vLtWorld * 7.0 ) ) discard;
#endif`;
/**
 * One model takes over from another (`Scatter`, `aSwap`) without a pattern on the screen: seen
 * close or on a sharp display, that is a net of dots. A crown changes leaf by leaf, each in its own
 * time (`TURNING`). Trunks and the hearts of crowns, alike in both models, change over once. What
 * is left (stones, what people made) changes in patches that lie on the thing itself, the new
 * model first.
 */
const PATCHES = /* glsl */ `
float ltP3( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float ltPatch( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  float n = mix( mix( mix( ltP3( i ), ltP3( i + vec3( 1, 0, 0 ) ), f.x ), mix( ltP3( i + vec3( 0, 1, 0 ) ), ltP3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( ltP3( i + vec3( 0, 0, 1 ) ), ltP3( i + vec3( 1, 0, 1 ) ), f.x ), mix( ltP3( i + vec3( 0, 1, 1 ) ), ltP3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
  return clamp( ( n - 0.2 ) / 0.6, 0.0, 0.999 );
}`;
const turn = (once: boolean) => /* glsl */ `
  if ( vLtSwap != 0.0 ) {
    float t = abs( vLtSwap );
    // The new one is all there before the old one goes. Both at once left holes: their surfaces lie
    // a little apart, so where one was cut the other was cut as well, and the dark showed through.
    if ( t > 1.0 ) t -= 1.0;
    else t = vLtSwap > 0.0 ? 2.0 * t : 2.0 * t - 1.0;
    float n = ${once ? '0.5' : 'ltPatch( vLtWorld * 6.0 )'};
    if ( vLtSwap > 0.0 ? n >= t : n < t ) discard;
  }`;
/** How much of a leaf there is while its crown changes; `h` (0..1) is the leaf's own number. */
const TURNING = /* glsl */ `
float ltTurn( float h ) {
  if ( aSwap == 0.0 ) return 1.0;
  float t = abs( aSwap );
  if ( t > 1.0 ) t = smoothstep( 0.5 * h, 0.5 * h + 0.5, t - 1.0 );
  // The new leaves are there before the old ones go, so the crown never thins.
  else t = aSwap > 0.0 ? smoothstep( 0.35 * h, 0.35 * h + 0.4, t ) : smoothstep( 0.25 + 0.35 * h, 0.65 + 0.35 * h, t );
  return aSwap > 0.0 ? t : 1.0 - t;
}
float ltOwn( vec3 p ) { return fract( sin( dot( p, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 ); }`;
/** Trunks and hearts: all of one model or all of the other. */
const ONCE = 'step( 0.5, ltTurn( 0.5 ) )';
/**
 * Clusters fold away in the vertex shader; the solid hearts behind them (`SOLID`) are cut clean, but
 * in lumps as big as a spray (one distance for all is a round window with a rim) and from further
 * off than the leaves, so that the edge of the cut lies behind them.
 */
const OPEN_VIEW = /* glsl */ `if ( vLtCrown < 0.5 && distance( vLtLeaf, vec2( 0.25, 0.75 ) ) < 1e-3 && ltClear( mix( cameraPosition, vLtWorld, vLtCrown < 0.0 ? 0.66 : 1.0 ) ) < 0.98 - 0.9 * ltPatch( vLtWorld * 1.4 ) ) discard;`;

function fragmentPars(o: SurfaceOptions, struct: string, direct: string): string {
  const [knee, cap] = o.rim ? ['1.0', '0.8'] : o.leaves ? ['4.0', '3.5'] : ['3.0', '3.0'];
  return /* glsl */ `
// Lamps and fires are warm, and what grows has almost no red to give back: lit by them it would
// turn acid. The eye takes the light's own colour for granted there: part of the green goes amber.
vec3 ltAmber( vec3 c, float warm ) {
  float green = max( 0.0, c.g - c.r ) * warm * ltEve;
  return c + green * vec3( 1.05, - 0.42, 0.0 );
}
${owns(o) ? 'vec3 ltDyed = vec3( 0.0 ); // what a cloth is dyed, or a pole painted, before the night takes it' : ''}
${
  fades(o)
    ? `float ltGot = 0.0; // how much of a torch arrives: there the moon's blue gives way, or it looks dyed in
${o.cloth ? '#define ltFolds 0.8' : '#define ltFolds 1.0'}
float ltFull = 0.0; // and where that is its beam, not only what it spills`
    : ''
}
float ltFireside = 0.0; // how much of a fire's or lamp's light arrives
float ltBroad = 1.0; // 0 where a surface is too thin on the screen for a lit edge
#undef RE_Direct
#define RE_Direct LtDirect
void LtDirect( const in IncidentLight light, const in vec3 gp, const in vec3 ${o.cloth ? 'front' : 'n'}, const in vec3 v, const in vec3 cc, const in ${struct} given, inout ReflectedLight reflected ) {
  ${
    // A sheet has one normal for its two sides. By the sun that tells which side is lit, and the
    // other glows; but whoever holds a torch sees the side they light.
    o.cloth ? 'vec3 n = ltTorch > 0.5 && dot( front, v ) < 0.0 ? - front : front;' : ''
  }
  // A flashlight or a fire falls off so steeply that what is close burns out before what is far
  // shows. The eye adapts: past a level, more light adds less. People keep more of it than leaves.
  IncidentLight lamp = light;
  ${
    // It comes from beside the eye, straight on: by its angle alone folds would hardly show.
    left(o)
      ? `lamp.color += ltSpill${o.cloth ? ' * mix( 0.95, 1.15, abs( dot( n, light.direction ) ) )' : ''}; ltSpill = vec3( 0.0 );`
      : ''
  }
  float most = max( max( lamp.color.r, lamp.color.g ), lamp.color.b );
  ${
    // Torches come before the moon, so by then it is known.
    fades(o)
      ? 'if ( ltTorch > 0.5 ) { ' +
        // Bark that turns away from it keeps the moon, or that side sinks into the dark behind.
        (left(o)
          ? 'ltGot = max( ltGot, smoothstep( 0.0, 1.1, most ) * ( 1.0 - ltDay ) );'
          : 'ltGot = max( ltGot, smoothstep( 0.0, 1.1, most ) * smoothstep( 0.0, 0.3, dot( ( viewMatrix * vec4( vLtNormal, 0.0 ) ).xyz, light.direction ) ) * ( 1.0 - ltDay ) );') +
        ' ltFull = max( ltFull, smoothstep( 0.6, 2.4, most ) * ( 1.0 - ltDay ) ); } else if ( light.color.b > light.color.r ) lamp.color *= 1.0 - ' +
        MOON_GOES +
        ';'
      : ''
  }
  ${o.leaves ? `if ( light.color.b > light.color.r ) lamp.color *= 1.0 - 0.4 * ${LYING};` : ''}
  ${struct} material = given;
  material.diffuseColor = ltAmber( given.diffuseColor, smoothstep( 0.0, 0.3, ( light.color.r - light.color.b ) / max( most, 1e-3 ) )${
    // Crowns are seen against the sky, and turned as far they would look dead.
    o.leaves ? ' * ( 1.0 - 0.5 * step( 0.1, abs( vLtCrown ) ) )' : ''
  } );
  if ( ltTorch > 0.5 ) {
    // A torch is whiter than a flame, and what it lights so near the middle pales.
    float grey = dot( given.diffuseColor, vec3( 0.2126, 0.7152, 0.0722 ) );
    material.diffuseColor = mix( ltAmber( given.diffuseColor, 0.3 ), grey * vec3( 1.2, 1.0, 0.72 ), ${o.leaves ? '0.18' : '0.35'} );
    ${
      // Moonlight takes the colour out of dyed cloth, and a torch shows what it is.
      o.cloth
        ? 'float strong = max( ltDyed.r, max( ltDyed.g, ltDyed.b ) ), dyed = strong > 1e-4 ? 1.0 - min( ltDyed.r, min( ltDyed.g, ltDyed.b ) ) / strong : 0.0; material.diffuseColor = mix( material.diffuseColor, ltDyed, step( 1e-4, strong ) * mix( 0.6, 0.92, smoothstep( 0.6, 0.9, dyed ) ) ) * ( 1.0 - 0.25 * smoothstep( 0.6, 0.9, dyed ) );'
        : ''
    }
  }
  float over = max( most - ${knee}, 0.0 );
  // A torch has its level already. People take less of it than what grows, and take it evenly: it
  // is aimed at the ground, and by its own shape would light their legs and leave the face dark.
  lamp.color *= ltTorch > 0.5 ? ${o.rim ? '0.6 / sqrt( max( ltBeam, 1e-3 ) )' : '1.0'} : mix( ( min( most, ${knee} ) + over * ${cap} / ( ${cap} + over ) ) / max( most, 1e-3 ), 1.0, ltDay );
  ${
    // The hearts of a crown are smooth balls: in a beam only the leaves round them should show.
    o.leaves ? 'if ( vLtCrown < - 0.5 ) lamp.color *= mix( 0.7, 1.0, ltDay );' : ''
  }
  ${direct}( lamp, gp, n, v, cc, material, reflected );
  float nl = dot( n, light.direction );
  ${
    o.through
      ? /* glsl */ `
  // Leaves scatter light round their edge, and glow when it comes from behind them.
  float wrapped = max( 0.0, ( nl + 0.55 ) / 1.55 ) - max( 0.0, nl );
  float behind = pow( max( dot( - v, light.direction ), 0.0 ), 3.0 );
  vec3 leaf = material.diffuseColor * vec3( 1.12, 1.12, 0.62 );
  // In a warm beam the dark feet of the grass catch what the blades round them scatter, as the
  // soil does: without it every blade is cut in two, lit above and moonlit blue below.
  vec3 fill = max( mix( vec3( 0.12, 0.112, 0.028 ), vec3( 0.09, 0.092, 0.05 ), ltTorch ) - material.diffuseColor, 0.0 ) * ltEve${o.leaves ? ' * step( abs( vLtCrown ), 0.1 )' : ''}
    * smoothstep( 0.1, 0.4, ( light.color.r - light.color.b ) / max( most, 1e-3 ) );
  reflected.directDiffuse += lamp.color * RECIPROCAL_PI * fill * max( 0.0, ( nl + 0.45 ) / 1.45 );
  reflected.directDiffuse += lamp.color * RECIPROCAL_PI * ( material.diffuseColor * wrapped * 0.55
    + leaf * ${o.through.toFixed(3)} * mix( 0.4, 1.0, ltDay ) * ( 0.34 + 1.5 * behind ) * smoothstep( 0.75, -0.35, nl ) );`
      : ''
  }
  ${
    o.soft
      ? /* glsl */ `
  // A low lamp only grazes the ground, and blades lit on black soil look like cut paper. What the
  // grass scatters down between its blades lights the soil too.
  reflected.directDiffuse += lamp.color * RECIPROCAL_PI * material.diffuseColor * ${o.soft.toFixed(3)} * ltEve * ( max( 0.0, ( nl + 0.45 ) / 1.45 ) - max( 0.0, nl ) );`
      : ''
  }
  ${
    o.rim
      ? /* glsl */ `
  float wrapped = max( 0.0, ( nl + 0.35 ) / 1.35 ) - max( 0.0, nl );
  float edge = pow( 1.0 - max( dot( n, v ), 0.0 ), 3.2 );
  reflected.directDiffuse += lamp.color * RECIPROCAL_PI * ( material.diffuseColor * vec3( 1.1, 0.86, 0.74 ) * wrapped * 0.5
    + ( material.diffuseColor * 0.75 + 0.12 ) * ${o.rim.toFixed(3)} * ltBroad * edge * smoothstep( -0.35, 0.5, nl ) );`
      : ''
  }
  ${
    o.through || o.rim || o.soft
      ? ''
      : /* glsl */ `
  // The lit ground throws a fire's light up at the side that is turned away from it: without that a
  // log lies on glowing sand with a back as blue as the forest.
  reflected.directDiffuse += lamp.color * RECIPROCAL_PI * material.diffuseColor * vec3( 0.42, 0.33, 0.22 ) * ${o.lay === 'bind' ? '0.4' : '1.0'} * ltEve * ( 1.0 - ltTorch ) * ( 1.0 - max( 0.0, nl ) );
  ltFireside += ${o.lay === 'bind' ? '0.0' : '1.0'} * max( 0.0, lamp.color.r - lamp.color.b ) * ( 1.0 - ltTorch );`
  }
  ${
    // Folds that turn away get what the lit ones beside them scatter. So does the far side of a pole,
    // of what the torch spills: with the moon gone from it as well it was a black bar.
    left(o)
      ? 'reflected.directDiffuse += ltTorch * lamp.color * RECIPROCAL_PI * material.diffuseColor * vec3( 0.75, 0.62, 0.52 ) * ( 1.0 - max( 0.0, nl ) )' +
        (o.cloth ? ';' : ' * min( 1.0, 0.7 / max( most, 1e-3 ) );')
      : ''
  }
  ltTorch = 0.0;
}`;
}

/**
 * People also catch the sky round their upper edges, and a soft fill from the camera's side: the
 * back is what the player sees, and the sun is ahead.
 */
const EDGE = /* glsl */ `
  float ltE = pow( 1.0 - max( dot( normalize( ( viewMatrix * vec4( normalize( vLtNormal ), 0.0 ) ).xyz ), normalize( vViewPosition ) ), 0.0 ), 3.0 );
  // At night the edge is lit harder with distance, or someone far off sinks into the trees.
  float ltApart = 1.0 + 2.6 * ( 1.0 - ltDay ) * smoothstep( 4.0, 15.0, length( vViewPosition ) );
  ltE *= ltBroad;
  outgoingLight += mix( vec3( 0.14, 0.3, 0.46 ) * ltApart, vec3( 0.42, 0.44, 0.34 ), ltDay ) * ltE * ( 1.0 - 0.85 * smoothstep( 0.12, 0.5, max( outgoingLight.r, outgoingLight.g ) ) * ( 1.0 - ltDay ) ) * smoothstep( - 0.5, 0.7, ltN.y - 0.25 * ltN.z ) * ( 0.35 + diffuseColor.rgb );
  outgoingLight += diffuseColor.rgb * mix( vec3( 0.11, 0.15, 0.2 ), vec3( 0.21, 0.17, 0.115 ) * ( 0.3 + 0.7 * ( 1.0 - ltE ) ), ltDay );`;

/** Light finds its way under the leaves: a floor of it keeps their undersides green, off black. */
const NIGHT_LEAVES = /* glsl */ `
  float ltTaken = 1.0 - 0.4 * ${LYING};
  outgoingLight -= ( 1.0 - ltTaken ) * reflectedLight.indirectDiffuse;
  outgoingLight += ltTaken * diffuseColor.rgb * mix( vec3( 0.1, 0.17, 0.23 ), vec3( 0.2, 0.26, 0.12 ), ltDay ) * ( 0.65 - 0.35 * ltN.y );
  // What faces the moon goes silver: every crown and bush has a bright side.
  outgoingLight += ltTaken * ltCold * ( 1.0 - ltDk ) * ( diffuseColor.rgb * 0.5 + 0.02 ) * vec3( 0.24, 0.42, 0.52 ) * pow( max( dot( ltN, ltSunDir ), 0.0 ), 3.0 );
  // Right before the eye it is a dark edge to the picture, not the brightest thing in it.
  outgoingLight *= mix( 1.0, mix( 0.55, 1.0, smoothstep( 2.0, 8.0, length( vViewPosition ) ) ), 1.0 - ltDay );`;
/** Added to the texture's height on logs laid across one another: whole turns at 0.8 a metre. */
export const WALLED = 250;

/**
 * The same for trunks, and a pale moonlit edge that sets them apart from the dark behind. What
 * people left takes more of it (`edge`) than bark does: it has to stand out from the trees.
 */
const nightWood = (
  lift = 1,
  rooms = false,
  torch = false,
  walls = false,
  cloth = false,
) => /* glsl */ `
  // Inside a tent there is no sky to catch.
  float ltRoom = ${rooms ? 'step( vLtUv.x, - 40.0 ) * step( - 100.0, vLtUv.x )' : '0.0'};
  ${rooms ? 'float ltHouse = step( vLtUv.x, - 100.0 ); outgoingLight -= ltHouse * mix( 0.88, 0.45, ltDay ) * reflectedLight.indirectDiffuse;' : ''}
  // What stands round a beam's edge in there keeps some of it, or a tent beside the light was a
  // blacker hole than one with no light near.
  ${torch ? `outgoingLight -= ( 1.0 - 0.7 * ltRoom ) * ${MOON_GOES} * reflectedLight.indirectDiffuse;` : ''}
  float ltIn = ltRoom * ( 1.0 - ltDay );
  ltIndoors = ${rooms ? 'max( ltRoom, ltHouse )' : 'ltRoom'};
  outgoingLight *= 1.0 - 0.5 * ltIn;
  // By day the wall the sun is on glows; at night a little of the fire's light finds its way in.
  outgoingLight += ltRoom * diffuseColor.rgb * mix( vec3( 0.022, 0.018, 0.018 ), vec3( 0.62, 0.34, 0.16 ) * smoothstep( 0.05, 0.7, dot( - ltN, ltSunDir ) ), ltDay );
  float ltE = pow( 1.0 - abs( dot( normalize( ( viewMatrix * vec4( ltN, 0.0 ) ).xyz ), normalize( vViewPosition ) ) ), 2.5 );
  ${walls ? `ltE *= vLtUv.y > ${(WALLED * 0.8).toFixed(1)} ? 0.15 : 1.0;` : ''}
  // On a twig a few pixels wide it was a row of light dots.
  ltE *= 1.0 - smoothstep( 0.3, 0.8, length( fwidth( vLtNormal ) ) );
  outgoingLight += ${rooms ? '( 1.0 - 0.9 * ltHouse ) * ' : ''}( 1.0 - 0.7 * smoothstep( 0.1, 1.2, ltFireside ) )${torch ? ` * ( 1.0 - ( 1.0 - 0.7 * ltRoom ) * ${MOON_GOES} )` : ''} * ( diffuseColor.rgb * vec3( 0.1, 0.17, 0.23 ) * mix( ${lift.toFixed(1)}, 0.7, ltIn ) + ( 1.0 - ltIn ) * ( 1.0 - 0.8 * max( ltN.y, 0.0 ) ) * ltBroad * ltE * min( 1.0, 9.0 * dot( diffuseColor.rgb, vec3( 0.33 ) ) ) * vec3( 0.012, 0.034, 0.055 ) * ${cloth ? 'mix( ltRimmed, 1.0, step( 50.0, vLtUv.x ) * step( vLtUv.x, 150.0 ) )' : 'ltRimmed'} * ( 1.0 + 3.0 * ltDk ) ) * ltCold;
  // By day the sunlit ground throws a warm light back up on what stands in the shade.
  outgoingLight += diffuseColor.rgb * vec3( 0.2, 0.19, 0.12 ) * ltDay${rooms ? ' * ( 1.0 - 0.7 * ltHouse )' : ''} * ( 1.0 - 0.6 * max( ltN.y, 0.0 ) );`;

/**
 * Broad leaves: a rib, veins that run out from the stalk and in again at the tip, and patches of
 * older and younger green. Plain ones look like plastic.
 */
const VEINS = /* glsl */ `
  vec2 ltV = ( vLtLeaf - vec2( 0.25, 0.75 ) ) / 0.003;
  if ( vLtCrown == 0.0 && ltV.y > 0.02 && ltV.y < 1.0 && abs( ltV.x ) < 1.01 ) {
    float px = max( fwidth( ltV.x ), 1e-4 );
    float near = 1.0 - smoothstep( 0.04, 0.12, px );
    float vein = abs( fract( abs( ltV.x ) * 4.5 + 0.5 ) - 0.5 ) / 4.5;
    float line = 1.0 - smoothstep( 0.012, 0.03 + px, vein );
    float rib = 1.0 - smoothstep( 0.02, 0.05 + px, abs( ltV.x ) );
    // Between two veins the leaf swells a little and catches more light.
    float swell = sin( 3.1416 * min( vein * 9.0, 1.0 ) );
    vec4 spots = texture2D( ltDetail, vLtWorld.xz * 1.7 );
    diffuseColor.rgb *= 1.0 + near * ( 0.16 * swell - 0.26 * line * ( 1.0 - rib ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * vec3( 1.5, 1.35, 1.2 ), 0.55 * near * rib );
    diffuseColor.rgb *= mix( vec3( 0.78, 0.86, 0.84 ), vec3( 1.3, 1.12, 0.9 ), smoothstep( 0.25, 0.75, spots.r ) );
  }
`;

/**
 * The solid heart of a crown shows between the leaves in front. Leaves are painted on it from the
 * same atlas, or it reads as a blurred ball.
 */
const HEART = ((): string => {
  const [u, v] = LEAF_CELL.small;
  const leaf = (p: string) =>
    `textureLod( map, vec2( ${(u + 0.01).toFixed(3)}, ${(v + 0.01).toFixed(3)} ) + 0.48 * fract( ${p} * 0.85 ), 1.0 )`;
  return /* glsl */ `if ( vLtCrown < - 0.5 ) {
    vec3 w = pow( abs( ltN ), vec3( 5.0 ) ); w /= w.x + w.y + w.z;
    vec4 a = ${leaf('vLtWorld.zy')} * w.x + ${leaf('vLtWorld.xz')} * w.y + ${leaf('vLtWorld.xy')} * w.z;
    vec4 b = ${leaf('( vLtWorld.yx + 0.5 )')} * ( w.z + w.x ) + ${leaf('( vLtWorld.zx + 0.5 )')} * w.y;
    // Close to the eye it goes before the leaves in front of it do, leaf by leaf.
    if ( ${plainNear() ? 'false && ' : ''}smoothstep( 2.4, 4.9, distance( vLtWorld, cameraPosition ) ) < 0.75 - 0.5 * max( a.a, b.a ) ) discard;
    // Nor may its bare ball ever show an edge: seen flat, and wherever the leaves before it have
    // folded away, only what has leaves painted on it is there; of its inside nothing is, close by:
    // that was a pale sheet with a round rim among the leaves.
    float off = distance( vLtWorld, cameraPosition );
    float edgeOn = abs( dot( ltN, normalize( cameraPosition - vLtWorld ) ) );
    if ( ${plainNear() ? 'false && ' : ''}( ( ! gl_FrontFacing && off < 9.0 ) || ( max( a.a, b.a ) < 0.5 && ( edgeOn < 0.14 + 0.5 * ltPatch( vLtWorld * 5.0 ) || off < 7.0 ) ) ) ) discard;
    // Seen from inside, the light comes through it.
    if ( ! gl_FrontFacing ) diffuseColor.rgb *= 1.6;
    diffuseColor.rgb *= 0.5 + 0.9 * max( a.r * smoothstep( 0.3, 0.6, a.a ), 0.75 * b.r * smoothstep( 0.3, 0.6, b.a ) );
  }`;
})();

/**
 * The uv that marks a vertex as cloth. Cloth pegged out in a sheet counts pegs along its hem in x
 * from `PEG_UV`, with y from 0 at the ridge to 1 at the hem, and gets its folds from that.
 */
export const CLOTH_UV = 100.5;
export const PEG_UV = 100;
/** The same for what hangs from its pegs: deeper creases, and no earth splashed on it. */
export const HUNG_UV = 120;
/** The uv that marks a vertex as indoors: plain, and out of the moonlight. */
export const ROOM_UV = -50.5;
/**
 * The sun through a window, on boards in the dark: in the wood's own gold it was a lamp's orange, as
 * if somebody had a light on in there.
 */
const PALE_SUN =
  'directLight.color = mix( directLight.color, dot( directLight.color, vec3( 0.2126, 0.7152, 0.0722 ) ) * vec3( 0.94, 1.0, 1.02 ), ltDay )';
/** In a house: only what comes in by its windows and a torch of one's own is light (#485). */
export const HOUSE_UV = -150.5;
/** And what of its rooms is only in the picture (`shell`): no sun on that at all. */
export const SHELL_UV = -250.5;
/** The uv that marks a vertex as clear glass. */
export const PANE_UV = 200.5;
const NOISE = /* glsl */ `
float ltH3( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yxz + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
float ltN3( vec3 p ) {
  vec3 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( ltH3( i ), ltH3( i + vec3( 1, 0, 0 ) ), f.x ), mix( ltH3( i + vec3( 0, 1, 0 ) ), ltH3( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( ltH3( i + vec3( 0, 0, 1 ) ), ltH3( i + vec3( 1, 0, 1 ) ), f.x ), mix( ltH3( i + vec3( 0, 1, 1 ) ), ltH3( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
`;
const CLOTH_PARS = /* glsl */ `
// Tension: straight folds that fan out from every peg and, fewer, from the ridge above it, each
// tapering to nothing, and small puckers where the seam pulls. Lines through a point, so none can
// close into a loop the way the contours of a noise do.
float ltFan( vec2 d, float id, float n, float reach ) {
  float r = length( d );
  float t = atan( d.x, d.y + 0.03 );
  float turn = 6.283 * fract( sin( id * 12.99 ) * 437.5 );
  // Soft creases: a narrow bright line down each would make it satin.
  float fold = 0.5 + 0.5 * cos( t * n + turn );
  float some = 0.55 + 0.45 * cos( t * 2.7 + turn * 1.7 );
  return fold * some * smoothstep( 0.05, 0.34, r ) * ( 1.0 - smoothstep( 0.25 * reach, reach, r ) );
}
float ltFold( vec2 q ) {
  float peg = floor( q.x + 0.5 );
  float x = q.x - peg;
  float apart = 1.0 - smoothstep( 0.3, 0.5, abs( x ) );
  float h = ltFan( vec2( x, ( 1.0 - q.y ) * 2.0 ), peg, 10.0, 1.5 ) + 0.6 * ltFan( vec2( x, q.y * 2.0 ), peg + 31.0, 7.0, 1.1 );
  float pucker = exp( - 26.0 * abs( x ) ) * ( 0.5 + 0.5 * sin( q.y * 70.0 + 3.0 * sin( q.y * 11.0 ) ) ) * 0.2 * ( 0.5 + 0.5 * sin( q.y * 17.0 + peg ) );
  return h * apart + pucker;
}
// What still shows from across a clearing: the cloth drawn tight at each peg and slack between, and
// a few long folds pulled askew.
float ltDrape( vec2 q ) {
  float peg = floor( q.x );
  float turn = 6.283 * fract( sin( peg * 7.31 + 2.0 ) * 91.7 );
  float x = q.x - peg;
  float slack = sin( 3.1416 * x );
  float askew = 0.5 + 0.5 * sin( 11.0 * x + 3.2 * ( q.y - 0.5 ) * cos( turn ) + turn );
  return ( 1.0 - slack ) * ( 0.35 + 0.65 * q.y ) + 0.7 * slack * askew * smoothstep( 0.0, 0.35, q.y );
}`;
const CLOTH = /* glsl */ `
  ltDyed = diffuseColor.rgb;
  // Pale canvas would be the brightest thing under the moon, brighter than whoever sits in it.
  diffuseColor.rgb *= 1.0 - 0.55 * ( 1.0 - ltDay ) * smoothstep( 0.05, 0.16, min( diffuseColor.r, min( diffuseColor.g, diffuseColor.b ) ) );
  float ltPx = length( fwidth( vLtWorld ) );
  float ltSewn = 1.0; // seams and long folds: a torch that shows the dye must not wash them out
  if ( vLtUv.y < 50.0 ) {
    vec2 q = vec2( vLtUv.x - ${PEG_UV.toFixed(1)}, vLtUv.y );
    float near = 1.0 - smoothstep( 0.012, 0.05, ltPx );
    float h = ltFold( q );
    float hung = step( ${(HUNG_UV - 5).toFixed(1)}, vLtUv.x );
    // The slope of the folds, 3 cm high, from how they change over a pixel either way.
    vec3 sx = dFdx( vLtWorld ), sy = dFdy( vLtWorld );
    vec3 r1 = cross( sy, ltN ), r2 = cross( ltN, sx );
    float det = dot( sx, r1 );
    vec3 slope = sign( det ) * ( ( ltFold( q + dFdx( q ) ) - h ) * r1 + ( ltFold( q + dFdy( q ) ) - h ) * r2 );
    // By the moon alone, from the side, steep ones were strips of metal.
    float matt = mix( 0.4, 1.0, ltDay );
    ltN = normalize( abs( det ) * ltN - 0.022 * matt * near * slope );
    diffuseColor.rgb *= mix( 1.0, mix( 0.88 + 0.2 * h, 1.0 + mix( 0.45, 1.0, smoothstep( 0.25, 0.6, q.y ) ) * ( 0.42 * h - 0.2 ), hung ), near );
    float broad = 1.0 - smoothstep( 0.06, 0.18, ltPx );
    float drape = ltDrape( q );
    vec3 lean = sign( det ) * ( ( ltDrape( q + dFdx( q ) ) - drape ) * r1 + ( ltDrape( q + dFdy( q ) ) - drape ) * r2 );
    ltN = normalize( abs( det ) * ltN - 0.05 * matt * broad * lean );
    diffuseColor.rgb *= mix( 1.0, 0.84 + 0.26 * drape, broad );
    // The seams between the widths of cloth and the hem, never thinner than the screen can hold.
    vec2 px = max( fwidth( q ), vec2( 1e-5 ) );
    float seam = abs( q.x - floor( q.x + 0.5 ) );
    float line = 1.0 - smoothstep( 0.008, 0.008 + 1.2 * px.x, seam );
    line = max( line, smoothstep( 0.975 - px.y, 0.985, q.y ) );
    float drawn = 1.0 - 0.42 * line * broad * min( 1.0, 0.02 / px.x );
    diffuseColor.rgb *= drawn;
    // From far off the small folds are gone, and a lit roof was one smooth sheet: two soft long ones
    // to each width of cloth stay.
    float broader = ( 1.0 - near ) * ( 1.0 - hung );
    float long1 = sin( q.x * 6.283 + 1.1 * sin( q.y * 2.4 + q.x ) + 0.8 ) * smoothstep( 0.02, 0.4, q.y );
    float far = 1.0 - 0.1 * broader * long1;
    diffuseColor.rgb *= far;
    ltSewn = drawn * far * mix( 1.0, 0.84 + 0.26 * drape, 0.7 * broad );
    // Lapped and sewn down: beside the shaded edge the upper cloth catches the light.
    float lap = ( 1.0 - smoothstep( 0.0, 0.012 + px.x, abs( q.x - floor( q.x + 0.5 ) - 0.022 ) ) ) * ( 1.0 - hung );
    diffuseColor.rgb *= 1.0 + 0.16 * lap * near * min( 1.0, 0.012 / px.x );
    // Splashed earth along the lowest hand's breadth.
    float mud = smoothstep( 0.86, 1.0, q.y + 0.07 * ( ltN3( vLtWorld * 5.0 ) - 0.5 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.115, 0.085, 0.05 ), 0.5 * mud * ( 1.0 - hung ) );
  }
  ltDyed *= ltSewn;
  // Years of weather: blotches a hand wide and fine rubbed spots, gone before they are too small.
  float ltWorn = ltN3( vLtWorld * 7.0 ) - 0.5 + 0.7 * ( ltN3( vLtWorld * 31.0 ) - 0.5 ) * ( 1.0 - smoothstep( 0.004, 0.012, ltPx ) );
  float ltAged = 1.0 + 0.2 * ltWorn * ( 1.0 - smoothstep( 0.012, 0.035, ltPx ) );
  diffuseColor.rgb *= ltAged;
  ltDyed *= ltAged;
`;

/**
 * Moss on a stone: by what faces up and how high it lies, but mostly by a noise that takes no
 * notice of the stone's edges, so it runs over them and down into the cracks. Each stone has its
 * own share, from a fifth to most of it (`vLtMossy`). Clumps only fray its rim: any stronger they
 * left round islands on bare stone, and one of those is an eye.
 */
const MOSSY = /* glsl */ `
  // Noise in space, not a picture laid on: on a steep face a picture is drawn out into streaks.
  float ltClump = 0.68 * ltN3( vLtWorld * 6.5 ) + 0.32 * ltN3( vLtWorld * 15.0 + 9.0 );
  float ltFine = ltN3( vLtWorld * 34.0 );
  float ltRaw = 0.32 * normalize( vLtNormal ).y + 0.7 * vLtBind.y + 0.75 * ( ltN3( vLtWorld * 1.9 + 5.0 ) - 0.5 ) + 0.24 * ( ltClump - 0.5 ) + 0.1 * ( ltFine - 0.5 ) - mix( 0.92, 0.46, vLtMossy );
  float ltM = smoothstep( 0.0, 0.07, ltRaw ) * ltGrain.w;
  // Pale crusts of lichen on the bare stone.
  float ltCrust = smoothstep( 0.7, 0.76, ltN3( vLtWorld * 8.0 + 31.0 ) + 0.12 * ( ltFine - 0.5 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.36, 0.4, 0.33 ), 0.3 * ltCrust );
  // Damp and soil round the foot, and the shadow under the moss's lumpy rim.
  diffuseColor.rgb *= mix( 0.45, 1.0, smoothstep( 0.2, 0.5, vLtBind.y + 0.25 * ( ltClump - 0.5 ) ) ) * ( 1.0 - 0.45 * smoothstep( - 0.09, 0.0, ltRaw ) );
  vec3 ltGreen = mix( ltMoss * vec3( 0.5, 0.64, 0.66 ), ltMoss, smoothstep( 0.0, 0.2, ltRaw ) );
  ltGreen = mix( ltGreen, ltMoss * vec3( 1.45, 1.28, 0.85 ), smoothstep( 0.5, 0.85, ltClump ) * smoothstep( 0.05, 0.3, ltRaw ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, ltGreen * ( 0.72 + 0.5 * ltFine ), ltM );
  {
    // It is a cushion: it swells up from its rim, clump by clump.
    // Without the fine noise: slopes are taken over blocks of 2 x 2 pixels, and it would show them.
    float h = 0.045 * smoothstep( 0.0, 0.24, ltRaw - 0.1 * ( ltFine - 0.5 ) ) * ( 0.7 + 0.5 * ltClump );
    vec3 sx = dFdx( vLtWorld ), sy = dFdy( vLtWorld );
    vec3 r1 = cross( sy, ltN ), r2 = cross( ltN, sx );
    float det = dot( sx, r1 );
    float near = 1.0 - smoothstep( 0.006, 0.03, length( fwidth( vLtWorld ) ) );
    ltN = normalize( abs( det ) * ltN - near * sign( det ) * ( dFdx( h ) * r1 + dFdy( h ) * r2 ) );
  }`;

/**
 * Bark right at the lens: a texel of its picture is 3 mm there, and one saw smooth, blurred folds.
 * So the picture is laid over itself again, as many times smaller as keeps it whole round the
 * trunk, only where a texel is wider than a pixel. `ltD` has a mean of about a half everywhere.
 */
const FINER = /* glsl */ `{
    vec2 a = dFdx( vLtUv ), b = dFdy( vLtUv );
    float close = 1.0 - smoothstep( 0.35, 1.1, ltGrain.x * 512.0 * sqrt( max( dot( a, a ), dot( b, b ) ) ) );
    if ( close > 0.0 ) {
      float k = ltGrain.x * 5.0;
      vec4 fine = textureGrad( ltDetail, vLtUv * k, a * k, b * k );
      ltD.r *= mix( 1.0, 0.55 + 0.8 * fine.r, close );
      ltD.ba += close * 0.6 * ( fine.ba - 0.5 );
    }
  }`;

function surface(o: SurfaceOptions, tint?: string): string {
  const sample =
    o.lay === 'uv'
      ? `vec4 ltD = texture2D( ltDetail, vLtUv * ltGrain.x );
  ${o.opens ? FINER : ''}
  vec3 ltP = dFdx( vLtWorld ); vec3 ltQ = dFdy( vLtWorld );
  vec2 ltA = dFdx( vLtUv ); vec2 ltB = dFdy( vLtUv );
  vec3 ltT = ( ltP * ltB.y - ltQ * ltA.y ); vec3 ltS = ( ltQ * ltA.x - ltP * ltB.x );
  float ltK = inversesqrt( max( max( dot( ltT, ltT ), dot( ltS, ltS ) ), 1e-12 ) );
  float ltF = sign( ltA.x * ltB.y - ltA.y * ltB.x );
  // One uv all over (inside a tent): its slope is nothing but rounding, and that lit single pixels.
  if ( vLtUv.x < - 40.0 ) ltF = 0.0;
  ltN = normalize( ltN + ( ltT * ltF * ltK * ( ltD.b - 0.5 ) + ltS * ltF * ltK * ( ltD.a - 0.5 ) ) * ltGrain.z );`
      : (() => {
          const p = o.lay === 'bind' ? 'vLtBind' : 'vLtWorld';
          const q = o.lay === 'bind' ? 'vLtBindN' : 'vLtNormal';
          return `vec3 ltW = pow( abs( normalize( ${q} ) ), vec3( 4.0 ) ); ltW /= ( ltW.x + ltW.y + ltW.z );
  vec3 ltU = ${p} * ltGrain.x;
  vec4 ltX = texture2D( ltDetail, ltU.zy ); vec4 ltY = texture2D( ltDetail, ltU.xz ); vec4 ltZ = texture2D( ltDetail, ltU.xy );
  vec4 ltD = ltX * ltW.x + ltY * ltW.y + ltZ * ltW.z;
  vec3 ltG = vec3( 0.0, ltX.a - 0.5, ltX.b - 0.5 ) * ltW.x + vec3( ltY.b - 0.5, 0.0, ltY.a - 0.5 ) * ltW.y + vec3( ltZ.b - 0.5, ltZ.a - 0.5, 0.0 ) * ltW.z;
  ltN = normalize( ltN + ltG * ltGrain.z${tint ? ' * ltWeave' : ''} );`;
        })();
  return /* glsl */ `
  ${o.leaves && !o.solid ? OPEN_VIEW : ''}
${o.leaves || o.opens || o.lurks ? '' : turn(!!o.melts && o.cloth !== 'marked')}
${o.melts && !o.opens ? melt(o.cloth === 'marked') : ''}
  ${o.lurks ? 'diffuseColor.rgb = vec3( 0.0 );' : ''}
  float ltDk = ltDarkness( vLtWorld );
  vec3 ltN = normalize( vLtNormal );
  // An edge light is a sliver of the surface's width: on anything narrow it breaks into bright
  // steps. How fast the normal turns gives the radius in pixels, whatever the size or distance:
  // whole from 28 pixels up, none under 9. Not by the angle alone: seen quite from the side, which
  // is where the light is, that says nothing. And a log looked at along its length is only an edge:
  // its end would be drawn as a bright ring.
  float ltFacing = abs( dot( ltN, normalize( cameraPosition - vLtWorld ) ) );
  ltBroad = ( 1.0 - smoothstep( 0.036, 0.11, length( fwidth( ltN ) ) * max( 0.35, ltFacing ) ) ) * smoothstep( 0.02, 0.15, ltFacing );
  ${
    // Leaf cards carry their mass's normal, whichever side of the card is showing.
    o.twoSided && !o.leaves && !o.through ? 'if ( ! gl_FrontFacing ) ltN = - ltN;' : ''
  }
  ${o.leaves ? (o.solid ? '' : HEART) + VEINS : ''}
  ${tint ?? ''}
  ${o.cloth ? `${o.cloth === true ? '' : 'if ( vLtUv.x > 50.0 && vLtUv.x < 150.0 ) '}{ ${CLOTH} }${o.cloth === true ? '' : ' else'}` : ''}
  ${
    o.detail
      ? `{ ${sample}
  diffuseColor.rgb *= mix( 1.0, ltD.r * 2.0, ltGrain.y${tint ? ' * ltWeave' : ''} );
  ${
    !o.moss
      ? ''
      : o.mossEdge
        ? MOSSY
        : `float ltM = smoothstep( 0.55, 0.95, ltN.y + ( ltD.g - 0.5 ) * 0.6 ) * ltGrain.w;
  diffuseColor.rgb = mix( diffuseColor.rgb, ltMoss * ( 0.55 + 0.9 * ltD.g ), ltM );`
  } }`
      : ''
  }
  // At night nothing is as white as by day: a cool box would outshine the lanterns, and a tent's
  // ropes the tent.
  diffuseColor.rgb *= 1.0 - 0.62 * ( 1.0 - ltDay ) * smoothstep( ${o.melts && !o.cloth ? '0.12, 0.5' : '0.3, 0.75'}, dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  vec3 normal = normalize( ( viewMatrix * vec4( ltN, 0.0 ) ).xyz );
  vec3 nonPerturbedNormal = normal;`;
}

/**
 * Who stands there at night is a shape among shapes, lighter towards its edges, where the moon gets
 * at it: all black it is a hole cut in the picture.
 */
const LURKING = /* glsl */ `
  float ltRound = 1.0 - abs( dot( ltN, normalize( cameraPosition - vLtWorld ) ) );
  outgoingLight = mix( vec3( 0.026, 0.066, 0.09 ) * ( 0.4 + 2.6 * ltRound * ltRound * ltRound ) * ( 0.7 + 1.6 * max( dot( ltN, ltSunDir ), 0.0 ) ), vec3( 0.008, 0.026, 0.02 ), ltDay );
`;
/**
 * Cloth goes no more than half the way to the moon's blue, as bright as it was: a red tent that
 * turned navy was another tent once a torch came on. Timber and rope as well: a chair flipped from
 * brown to grey, part by part, as someone with a torch went past it.
 */
const DYED = /* glsl */ `{
    float dye = dot( ltDyed, vec3( 0.2126, 0.7152, 0.0722 ) );
    vec3 own = min( mix( vec3( 1.0 ), ltDyed / max( dye, 1e-3 ), 0.8 ), vec3( 2.6 ) );
    float lit = dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) );
    outgoingLight = mix( outgoingLight, lit * own * ( 1.0 - 0.2 * max( ltN.y, 0.0 ) * ( 1.0 - ltGot ) ), mix( 0.6, 0.9, ltGot ) * step( 1e-4, dye ) * ( 1.0 - ltDay ) * ( 1.0 - ltFull ) );
  }`;
const FINISH = /* glsl */ `
  // Lanterns someone keeps lit, without shadows. Their glass is the light itself.
  float ltLit = ltLampLight( vLtWorld, LEANS );
  // The eye takes the brightest of a pool as given: right under a lamp plants keep their shading.
  ltLit /= 1.0 + 0.3 * ltLit;
  // By moonlight the eye loses colour before it loses shape; firelight keeps its warmth. Near a
  // lantern what little colour is left is the flame's: uncovered, grass would be plain green there.
  float ltL = dot( outgoingLight, vec3( 0.2126, 0.7152, 0.0722 ) );
  float ltCool = 1.0 - smoothstep( - 0.1, 0.45, ( outgoingLight.r - outgoingLight.b ) / max( ltL, 1e-3 ) * 0.5 );
  // Shadows go to ink blue, and what the moon strikes to silver.
  vec3 ltVeil = mix( vec3( 0.42, 0.86, 1.62 ), vec3( 0.86, 1.02, 1.16 ), smoothstep( 0.03, 0.22, ltL ) );
  // But only once the sun is gone: while its light is still warm, shade is dusty, not blue, or pale
  // bark would be striped in two colours by the leaves' shadows.
  ltVeil = mix( ltVeil, vec3( 1.06, 0.99, 0.94 ), smoothstep( 0.1, 0.4, ltDay ) );
  // It takes over by its share of the light and no sooner, or a lamp would leave the grass darker.
  vec3 ltFire = LIT * vec3( 1.0, 0.54, 0.24 ) * ltLit;
  float ltFlame = dot( ltFire, vec3( 0.2126, 0.7152, 0.0722 ) );
  // Nor where it hardly arrives: by its share alone, half the ground round a lamp nobody sees went
  // brown, for in the shade the last of a flame is still more than the moon. So shade counts for as
  // much as thin moonlight, or its edge would part green grass from rust.
  float ltOurs = ltFlame / ( ltFlame + max( ltL, 0.025 ) ) * smoothstep( 0.004, 0.11, ltFlame );
  ltVeil = mix( ltVeil, vec3( 1.38, 0.94, 0.5 ), ltOurs );
  // What is well lit keeps its own colour, by a lamp too, or a green leaf under one is paper; and
  // leaves keep some of it by the moon alone.
  outgoingLight = mix( outgoingLight, ltL * ltVeil, VEIL * ( 1.0 - 0.4 * smoothstep( 0.12, 0.4, ltL ) ) * ( 1.0 - 0.6 * ltOurs ) * ( 1.0 - ltDay ) * ltCool );
  DYED
  outgoingLight = mix( outgoingLight, outgoingLight * mix( 0.48, 0.62, ltDay ) + ltDark, ltDk );
  outgoingLight *= mix( ltPale, 1.0, smoothstep( 0.05, 0.6, ltDay ) );
  outgoingLight += ltFire;
  outgoingLight = ltThroughAir( outgoingLight, vLtWorld, ltDk, MISTY );
`;
/** All of a prop goes at one pace: a pale candle or a moonlit rim would outlast the rest. */
const GOING = /* glsl */ `if ( vLtKeep >= 0.0 ) outgoingLight *= 0.2 + 0.8 * vLtKeep;
`;

/** Extra patches one surface needs (the ground's painted blend). */
export interface Extra {
  key: string;
  vertexPars?: string;
  vertexMain?: string;
  pars?: string;
  /** Repaints the colour before the detail goes on; may set `ltWeave`, how much detail shows. */
  tint?: string;
  /** Replaces the plain detail sampling. */
  surface?: string;
  /** Its light, before what all surfaces get at night and in the air. */
  light?: string;
  /** What happens to the finished colour, light and air and all. */
  after?: string;
  uniforms?: Record<string, { value: unknown }>;
}

export function trialMaterial(
  options: SurfaceOptions,
  extra?: Extra,
): MeshLambertMaterial | MeshStandardMaterial {
  const o = plainNear() ? { ...options, opens: false, melts: false } : options;
  const shared = {
    color: new Color(o.color ?? '#ffffff'),
    vertexColors: true,
    fog: false,
    side: o.twoSided || o.leaves ? DoubleSide : FrontSide,
    ...(o.leaves ? { map: o.leaves } : {}),
    ...(o.leaves && !o.solid ? { alphaTest: 0.5, alphaToCoverage: true } : {}),
  };
  const pbr = o.roughness !== undefined;
  const m = pbr
    ? new MeshStandardMaterial({ ...shared, roughness: o.roughness!, metalness: 0 })
    : new MeshLambertMaterial(shared);
  const [struct, direct] = pbr
    ? ['PhysicalMaterial', 'RE_Direct_Physical']
    : ['LambertMaterial', 'RE_Direct_Lambert'];
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, T, extra?.uniforms ?? {}, {
      ltDetail: { value: o.detail ?? null },
      ltMoss: { value: new Color(o.moss ?? '#000') },
      ltThin: { value: o.thin ?? 1 },
      // Not constants in the code: surfaces that differ by these alone share one program.
      ltGrain: { value: new Vector4(o.scale ?? 1, o.tone ?? 1, o.bump ?? 1, o.mossAmount ?? 1) },
      ltRimmed: { value: o.edge ?? (o.cloth || o.melts ? 4 : o.mossEdge ? 2.2 : 2.8) },
      ltDucks: { value: o.ducks && !plainNear() ? 0.4 : 0 },
      ltPale: { value: o.nightly ?? 1 },
    });
    const [vp, vm] = vertex(o);
    if (o.unshaded) {
      shader.vertexShader = `#undef USE_SHADOWMAP\n${shader.vertexShader}`;
      shader.fragmentShader = `#undef USE_SHADOWMAP\n${shader.fragmentShader}`;
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', vp + (extra?.vertexPars ?? ''))
      .replace('#include <project_vertex>', (extra?.vertexMain ?? '') + vm);
    const parsAt = pbr
      ? '#include <lights_physical_pars_fragment>'
      : '#include <lights_lambert_pars_fragment>';
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>\n${o.leaves ? 'diffuseColor.a = min( 1.0, diffuseColor.a * ltThin );' : ''}`,
      )
      .replace('#include <lights_pars_begin>', left(o) ? TORCH_SPILLS : TORCH_PARS)
      .replace(
        '#include <lights_fragment_begin>',
        (o.cloth && o.lay === 'uv'
          ? // A crown's shadow by the moon is a dark blot on a roof, with nothing to say what it is.
            TORCH_LIGHTS.replace(
              /getShadow\( directionalShadowMap\[ i \][^;]*? \) : 1\.0;/,
              (s) =>
                `mix( 1.0, ${s.slice(0, -7)}, step( 50.0, vLtUv.x ) * step( vLtUv.x, 150.0 ) > 0.5 ? ltDay : 1.0 ) : 1.0;`,
            )
          : TORCH_LIGHTS
        )
          .replace(
            'getDirectionalLightInfo( directionalLight, directLight );',
            (s) =>
              `${s}${rooms(o) ? ` directLight.color *= step( - 200.0, vLtUv.x )${o.house ? ` * ltSunny; ${PALE_SUN}` : ''}; vec3 ltSun = directLight.color;` : ''}`,
          )
          // In a house the shade is whole: none of the sun or the moon comes through the roof.
          .replace(/getShadow\( directionalShadowMap\[ i \][^;]*;/, (s) =>
            rooms(o)
              ? `${s} if ( vLtUv.x < - 100.0 ) directLight.color = max( vec3( 0.0 ), directLight.color - ltSun * ( 1.0 - directionalLightShadow.shadowIntensity ) ) / max( 0.01, directionalLightShadow.shadowIntensity );`
              : s,
          )
          .replace(
            SOFTER,
            `( ${SOFTER} )${
              // In a tent a torch's light goes from wall to wall: a flap's shadow has no hard edge there.
              rooms(o) ? ' * ( 1.0 - 0.92 * step( vLtUv.x, - 40.0 ) )' : ''
            }${
              // Light that only grazes cloth is in its own shadow one step and out of it the next: a
              // roof flashed as someone walked up to it.
              o.cloth
                ? ' * smoothstep( 0.12, 0.5, ( gl_FrontFacing ? 1.0 : - 1.0 ) * dot( ( viewMatrix * vec4( vLtNormal, 0.0 ) ).xyz, directLight.direction ) )'
                : ''
            }`,
          ),
      )
      .replace('#include <shadowmap_pars_fragment>', o.leaves ? CROWN_SHADOWS : SMOOTH_SHADOWS)
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vLtWorld; varying vec3 vLtNormal;
${o.lay === 'bind' ? 'varying vec3 vLtBind; varying vec3 vLtBindN;' : ''}
${o.lay === 'uv' ? 'varying vec2 vLtUv;' : ''}
varying float vLtSwap;
${o.leaves ? 'varying float vLtCrown; varying vec2 vLtLeaf;' : ''}
${o.leaves ? CLEAR : ''}
${o.melts && !o.opens ? 'varying float vLtKeep;' : ''}${o.lurks ? 'varying float vLtEye; uniform vec3 ltEyes;' : ''}${o.mossEdge ? 'varying float vLtMossy;' : ''}
${PATCHES}
uniform sampler2D ltDetail; uniform vec3 ltMoss; uniform float ltPale; uniform vec4 ltGrain; uniform float ltRimmed;${o.leaves ? ' uniform float ltThin;' : ''}
${AIR_PARS}${o.cloth || o.mossEdge ? NOISE : ''}${o.cloth ? CLOTH_PARS : ''}${extra?.pars ?? ''}`,
      )
      .replace(parsAt, `${parsAt}\n${fragmentPars(o, struct!, direct!)}`)
      .replace('#include <normal_fragment_begin>', extra?.surface ?? surface(o, extra?.tint))
      .replace('#include <normal_fragment_maps>', '')
      .replace(
        '#include <opaque_fragment>',
        (o.lurks
          ? LURKING + 'outgoingLight += ltEyes * step( 0.5, vLtEye );'
          : o.rim
            ? EDGE
            : o.leaves
              ? NIGHT_LEAVES
              : extra && !extra.light
                ? ''
                : nightWood(
                    o.cloth === 'marked' ? 2.6 : 1,
                    rooms(o),
                    fades(o),
                    o.cloth === 'marked',
                    // Every fold of a cloth has an edge: lit like a pole's, it was satin.
                    !!o.cloth,
                  )) +
          (extra?.light ?? '') +
          // Knee-deep mist lies before a tent; up its side it was a pale smear.
          (o.cloth ? 'ltIndoors = max( ltIndoors, 0.8 );' : '') +
          FINISH.replace(
            'DYED',
            owns(o) ? (o.cloth ? '' : 'ltDyed = diffuseColor.rgb;') + DYED : '',
          )
            .replace(
              'LEANS',
              // A leaf lets the light through: seen from behind it glows too.
              o.leaves ? 'normalize( ltN * 0.4 + vec3( 0.0, 1.0, 0.0 ) )' : 'ltN',
            )
            .replace('MISTY', o.cloth || o.melts || o.rim ? '0.08' : '1.0')
            .replace('VEIL', o.leaves ? '0.56' : '0.66')
            .replace(
              'LIT *',
              // A lamp's own post stands in light from all sides: off the ground, off the glass.
              `${o.melts ? '1.7 * ' : ''}ltAmber( ${o.leaves ? 'max( diffuseColor.rgb, vec3( 0.05, 0.05, 0.014 ) )' : o.melts ? 'max( diffuseColor.rgb, vec3( 0.085, 0.06, 0.04 ) )' : 'diffuseColor.rgb'}, ${o.leaves ? '0.25' : '1.0'} ) *`,
            ) +
          (extra?.after ?? '') +
          '\n' +
          (o.melts && !o.opens && !o.lurks ? GOING : '') +
          '#include <opaque_fragment>',
      );
  };
  const key = JSON.stringify([
    pbr,
    !!o.leaves,
    !!o.solid,
    o.through,
    o.soft,
    !!o.detail,
    o.lay,
    !!o.moss,
    !!o.mossEdge,
    o.rim,
    o.wind,
    o.twoSided,
    o.opens,
    o.melts,
    o.cloth,
    o.lurks,
    extra?.key,
    ...(o.unshaded ? ['unshaded'] : []),
    ...(o.house ? ['house'] : []),
  ]);
  // Characters clone their materials to tint them; the trial's keep their own colours.
  m.clone = (() => m) as typeof m.clone;
  m.customProgramCacheKey = () => `look-trial|${key}`;
  return m;
}

/**
 * What shines by itself: a flame, lit glass. It goes together with what it belongs to (`aHold`),
 * or a lantern's light would hang in the air without its lantern.
 */
export function glowMaterial(options: MeshBasicMaterialParameters = {}): MeshBasicMaterial {
  const m = new MeshBasicMaterial({ ...options, fog: false });
  if (plainNear()) return m;
  m.onBeforeCompile = (shader) => {
    shader.uniforms.ltOpen = T.ltOpen;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float aHold; varying float vLtKeep; varying vec3 vLtWorld;${KEEP}`,
      )
      .replace(
        '#include <project_vertex>',
        `
#ifdef USE_INSTANCING
  mat4 ltModel = modelMatrix * instanceMatrix;
#else
  mat4 ltModel = modelMatrix;
#endif
${HOLD}
vLtWorld = ( ltModel * vec4( transformed, 1.0 ) ).xyz;
#include <project_vertex>`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying float vLtKeep; varying vec3 vLtWorld;${PATCHES}`,
      )
      .replace(
        '#include <opaque_fragment>',
        `${melt()}
if ( vLtKeep >= 0.0 ) outgoingLight *= vLtKeep * vLtKeep; // so bright that a trace would still show
#include <opaque_fragment>`,
      );
  };
  m.customProgramCacheKey = () => 'look-trial|glow';
  return m;
}

/**
 * The shadow of leaves: the crown's cards, with gaps that line up through the whole crown along the
 * light, so sun and moon reach the ground in pools instead of one flat shade. With `aHold` set it is
 * the plain shadow of something solid. Either fades with what throws it (`Openings`), but for a tent's.
 */
export function dappledDepth(leaves: Texture): MeshDepthMaterial {
  const m = new MeshDepthMaterial({
    depthPacking: RGBADepthPacking,
    map: leaves,
    alphaTest: 0.5,
    side: DoubleSide,
  });
  // The renderer writes the map of whatever casts over these before each draw. Timber has none, and
  // one material for all needs no shader program more.
  Object.defineProperty(m, 'map', { get: () => leaves, set: () => {} });
  Object.defineProperty(m, 'alphaTest', { get: () => 0.5, set: () => {} });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { ltSunDir: T.ltSunDir, ltOpen: T.ltOpen });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vGap; varying vec2 vWhole; attribute float aHold; uniform vec3 ltSunDir;${KEEP}`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
  vec4 ltAt = vec4( transformed, 1.0 );
  mat4 ltFrom = modelMatrix;
#ifdef USE_INSTANCING
  ltFrom = modelMatrix * instanceMatrix;
#endif
  ltAt = ltFrom * ltAt;
  // Low things and what a lamp shines on stop casting by their distance, thinning out as they go.
  // How far along that is comes as their colour; a lamp's view, unlike the sun's, has perspective.
  float ltThere = 1.0;
#ifdef USE_INSTANCING_COLOR
  ltThere = isPerspectiveMatrix( projectionMatrix ) ? instanceColor.y : instanceColor.x;
#endif
  // A leaf right at the lens would put out most of a flashlight as someone walks by.
  if ( aHold < -0.5 && isPerspectiveMatrix( projectionMatrix ) )
    ltThere = min( ltThere, smoothstep( 0.7, 1.7, - mvPosition.z ) );
  // A tent that goes for the camera in a fight leaves its shade where it was.
  vWhole = vec2( aHold, min( aHold > 1.5 ? 1.0 : ltKeep( ltFrom[ 3 ].xyz ), ltThere ) );
  vGap = ltAt.xz - ltSunDir.xz / ltSunDir.y * ltAt.y;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vGap; varying vec2 vWhole;
float gapHash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float gapNoise( vec2 p ) { vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( gapHash( i ), gapHash( i + vec2( 1, 0 ) ), f.x ), mix( gapHash( i + vec2( 0, 1 ) ), gapHash( i + vec2( 1, 1 ) ), f.x ), f.y ); }`,
      )
      .replace(
        '#include <map_fragment>',
        `float gap = 0.62 * gapNoise( vGap * 0.55 + 7.0 ) + 0.26 * gapNoise( vGap * 1.7 ) + 0.12 * gapNoise( vGap * 5.0 );
  // The shadow goes with what throws it.
  if ( vWhole.y <= ${DOTS} ) discard;
  // Only leaves have gaps in them, and only crowns have some between them.
  if ( vWhole.x < 0.5 ) {
    if ( vWhole.x > -0.5 && gap > 0.5 ) discard;
    #include <map_fragment>
  }`,
      );
  };
  m.customProgramCacheKey = () => 'look-trial|dappled';
  return m;
}
