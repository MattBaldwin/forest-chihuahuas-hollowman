import {
  Color,
  type Material,
  SRGBColorSpace,
  type Texture,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { type Extra, type SurfaceOptions, trialMaterial } from './material';

/** The two textures a sculpt was baked to: its colour, and the relief of the dense original (#326). */
export interface Paint {
  color: Texture;
  relief: Texture;
  /** A scan's: its rows run from the top, so its relief's green points the other way. */
  topFirst?: boolean;
}

let shared: KTX2Loader | null = null;
let loading = 0;

/** The figures load before anything hands them a renderer, so a throwaway context says what it can read. */
function textures(): KTX2Loader {
  if (shared) return shared;
  const gl = document.createElement('canvas').getContext('webgl2');
  const get = (name: string): unknown => gl?.getExtension(name) ?? null;
  const probe = { extensions: { has: (name: string) => get(name) !== null, get } };
  shared = new KTX2Loader().detectSupport(probe as unknown as WebGLRenderer);
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return shared;
}

/** By night, how much light falls on a person untouched, and how much more than that at most (linear). */
const KNEE = '0.45';
const ROOM = '0.75';

/** Who is painted alike shares one copy, until it is thrown away. */
const loaded = new Map<string, Promise<Paint>>();
export function loadPaint(color: string, relief: string): Promise<Paint> {
  let paint = loaded.get(color);
  if (!paint) {
    const forget = () => void loaded.delete(color);
    loaded.set(color, (paint = load(color, relief)));
    paint.then((p) => p.color.addEventListener('dispose', forget), forget);
  }
  return paint;
}

async function load(color: string, relief: string): Promise<Paint> {
  const loader = textures();
  loading++;
  let a: Texture, b: Texture;
  try {
    [a, b] = await Promise.all([loader.loadAsync(color), loader.loadAsync(relief)]);
  } finally {
    // Its workers go some time after the last picture (the figures are asked for once the player is
    // here, and another loader would fetch the transcoder again); the game keeps one of its own.
    loading--;
    setTimeout(() => {
      if (loading || shared !== loader) return;
      loader.dispose();
      shared = null;
    }, 2000);
  }
  a.colorSpace = SRGBColorSpace;
  for (const t of [a, b]) t.anisotropy = 4;
  return { color: a, relief: b };
}

/** The share of a flashlight's strength that the ground it lights gives back to who stands there. */
const GIVES_BACK = '0.0035';

/**
 * A figure across the clearing is some forty pixels wide. There an edge light, a highlight or the
 * relief is narrower than a pixel and breaks into bright dashes, so all three fade out by 10 m,
 * where the picture's own light and dark have to carry the shape. `ltNear` is 1 up close.
 */
const CALM: readonly (readonly [string, string])[] = [
  // A flashlight up close is brighter than the picture can show, and pale skin and cloth came out
  // white alike. The light on them is held back, not their colours: what is painted dark stays dark.
  [
    '#include <opaque_fragment>',
    `float ltPaintTop = max( max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ), 0.004 );
  float ltFalls = max( outgoingLight.r, max( outgoingLight.g, outgoingLight.b ) ) / ltPaintTop;
  float ltOver = max( ltFalls - ${KNEE}, 0.0 );
  outgoingLight *= mix( ( ltFalls - ltOver + ltOver / ( 1.0 + ltOver / ${ROOM} ) ) / max( ltFalls, 0.001 ), 1.0, ltFine > 1.5 ? 1.0 : ltDay );
  #include <opaque_fragment>`,
  ],
  // (Not a number in the text: with it, everyone painted is one program, however bright their edge.)
  ['* 1.000 * ltBroad', '* ltEdge * ltTrue * ltBroad'],
  // On something small and dark the moon's edge would cover a whole shoulder: there it is a thin line.
  [
    'ltE *= ltBroad;',
    'ltE *= ( 1.0 - ltLocks ) * ( 1.0 - ltHair * smoothstep( 0.2, 0.7, fwidth( ltE ) ) ) * ltTrue * ltBroad * mix( ltFine > 1.5 ? pow( ltE, 0.9 ) : 1.0, 1.0, ltDay );',
  ],
  ['* edge * smoothstep( -0.35, 0.5, nl )', '* edge * ltNear * smoothstep( -0.35, 0.5, nl )'],
  [
    'float ltApart = 1.0 + 2.6 * ( 1.0 - ltDay ) * smoothstep( 4.0, 15.0, length( vViewPosition ) );',
    `float ltApart = ltNear;
  outgoingLight -= max( 1.0 - ltNear, 0.75 * ltLocks ) * totalSpecular;
  // In place of the edge, a flat fill keeps someone far off from sinking into the trees at night.
  outgoingLight += diffuseColor.rgb * vec3( 0.06, 0.10, 0.15 ) * ( 1.0 - ltNear ) * ( 1.0 - ltDay );
  // And a cold rim, wide enough to survive at forty pixels across.
  outgoingLight += vec3( 0.045, 0.092, 0.135 ) * smoothstep( 0.45, 0.85, 1.0 - abs( dot( normalize( ( viewMatrix * vec4( normalize( vLtNormal ), 0.0 ) ).xyz ), normalize( vViewPosition ) ) ) ) * ( 1.0 - ltNear ) * ( 1.0 - ltDay );
  // Eyeshine: the iris lights up round a dark pupil, most along its lower rim. From afar the pupil
  // is narrower than a pixel and fills in, so the eye is as bright there as it is up close.
  float ltWide = max( ltShineSize, 0.0011 * min( length( vViewPosition ), 25.0 ) );
  float ltOut = length( ltEye ) / ltWide;
  float ltRing = smoothstep( 0.46, 0.70, ltOut ) * mix( 0.12, 1.0, smoothstep( 0.4, - 0.75, ltEye.y / ltWide ) );
  ltRing = mix( ltRing, 0.7, smoothstep( 5.0, 11.0, length( vViewPosition ) ) );
  ltRing *= smoothstep( 1.08, 0.86, ltOut );
  // The Hollowed's is no eyeshine but a light in the ball itself: brightest in the middle, and
  // going out softly over the lids.
  if ( ltFine < 1.5 ) ltRing = exp( - 1.3 * ltOut * ltOut ) + 0.16 * exp( - 0.16 * ltOut * ltOut );
  outgoingLight += ltShine * ltRing * ( 1.0 - ltShut );`,
  ],
  // A lantern lights the side of a body that is turned to it and leaves the other to the moon; one
  // that stands behind somebody draws their outline on its side.
  [
    'float lit = 0.35 + 0.65 * max( dot( n, to ) * far, 0.0 );',
    `float ltTo = dot( n, to ) * far;
    float lit = clamp( ( ltTo + 0.3 ) / 1.3, 0.0, 1.0 );
    lit = 0.05 + 2.6 * lit * lit;
    // The edge glances off whatever they wear, however dark.
    ltGlance += smoothstep( - 0.45, 0.35, ltTo ) * pow( 1.0 - abs( dot( n, normalize( cameraPosition - at ) ) ), 2.2 ) / ( 2.0 + d2 ) * ( 1.0 - smoothstep( 9.0, 40.0, d2 ) );`,
  ],
  // (What the ground gets on top of it is for earth and moss.)
  ['lit *= 1.0 + 2.0 * max( n.y, 0.0 ) * max( to.y * far, 0.0 );', ''],
  ['float ltLampLight(', 'float ltGlance = 0.0;\nfloat ltLampLight('],
  [
    '* vec3( 1.0, 0.54, 0.24 ) * ltLit;',
    `* vec3( 1.0, 0.54, 0.24 ) * ltLit;
  // (On something small the edge is wide enough to cover an eye or a nose: what is black stays black.)
  float ltTakes = ltFine > 1.5 ? smoothstep( 0.01, 0.09, dot( diffuseColor.rgb, vec3( 0.36, 0.52, 0.12 ) ) ) * smoothstep( 0.95, 1.25, length( ltEye ) / ltShineSize ) : 1.0;
  // (Nor does it reach where a body covers itself: under a chin it drew a yellow line.)
  ltTakes *= smoothstep( - 0.8, - 0.35, normalize( vLtNormal ).y );
  outgoingLight += vec3( 1.0, 0.46, 0.15 ) * 3.04 * ( 1.0 - ltDay ) * ltGlance * ltTakes;
  // The camp fire is a light of the scene, and does the same.
  #if NUM_POINT_LIGHTS > 0
    for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
      vec3 ltWay = pointLights[ i ].position + vViewPosition;
      float ltOff = length( ltWay );
      float ltAround = smoothstep( - 0.6, 0.3, dot( normal, ltWay / ltOff ) ) * pow( 1.0 - abs( dot( normal, normalize( vViewPosition ) ) ), 1.7 );
      // Only from behind: what the fire shines on from this side is lit already.
      ltAround *= smoothstep( 0.35, - 0.5, dot( ltWay / ltOff, normalize( vViewPosition ) ) );
      // (A small round back shows less of an edge: its edge is the brighter.)
      outgoingLight += pointLights[ i ].color * getDistanceAttenuation( ltOff, pointLights[ i ].distance, pointLights[ i ].decay ) * ltAround * ( ltFine > 1.5 ? 0.9 : 0.16 ) * ltTakes * ( 1.0 - ltDay );
      // The lit ground round a fire gives some of it back: without it a leg on the far side is moon blue.
      outgoingLight += diffuseColor.rgb * pointLights[ i ].color * vec3( 1.0, 0.8, 0.55 ) * getDistanceAttenuation( ltOff, pointLights[ i ].distance, pointLights[ i ].decay ) * ( ltFine > 1.5 ? 0.14 : 0.08 ) * ( 0.65 - 0.35 * normalize( vLtNormal ).y ) * ( 1.0 - ltDay );
    }
  #endif
  // Someone who sits with their back to a flashlight has the grass and earth it lights in front of
  // them: they give some of it back, or a moon-blue figure sits in the middle of a lit clearing.
  #if NUM_SPOT_LIGHTS > 0
    for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
      vec3 ltFrom = spotLights[ i ].position + vViewPosition;
      float ltFarOff = length( ltFrom );
      float ltCone = smoothstep( spotLights[ i ].coneCos, spotLights[ i ].penumbraCos, dot( ltFrom / ltFarOff, spotLights[ i ].direction ) );
      vec3 ltBeamed = spotLights[ i ].color * getDistanceAttenuation( ltFarOff, spotLights[ i ].distance, spotLights[ i ].decay ) * ltCone;
      ltBeamed /= 1.0 + max( ltBeamed.r, max( ltBeamed.g, ltBeamed.b ) );
      outgoingLight += diffuseColor.rgb * ltBeamed * vec3( 1.0, 0.86, 0.58 ) * ltBounce * ( 0.75 - 0.25 * normalize( vLtNormal ).y ) * ( 1.0 - ltDay );
    }
  #endif
  // A flashlight turned down at the ground close by (towards the camera, #413) lights whoever stands
  // there from below, as the lit earth gives some of it back. Held ahead it is far too level for that.
  #if NUM_SPOT_LIGHTS > 0
    vec3 ltUp = ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz;
    for ( int i = 0; i < NUM_SPOT_LIGHTS; i ++ ) {
      float ltDown = dot( spotLights[ i ].direction, ltUp );
      if ( ltDown < 0.3 ) continue;
      vec3 ltPool = spotLights[ i ].position - spotLights[ i ].direction * min( 0.95 / ltDown, 3.0 ) + vViewPosition;
      float ltOff2 = dot( ltPool, ltPool );
      float ltBack = 0.3 + 0.7 * max( dot( normal, ltPool * inversesqrt( ltOff2 + 1e-4 ) ), 0.0 );
      outgoingLight += diffuseColor.rgb * spotLights[ i ].color * vec3( 1.0, 0.8, 0.55 ) * ${GIVES_BACK} * ltBack * smoothstep( 0.3, 0.6, ltDown ) / ( 0.6 + ltOff2 * ltOff2 ) * ( 1.0 - ltDay );
    }
  #endif`,
  ],
  ['vec3( 0.42, 0.44, 0.34 ), ltDay ) * ltE', 'vec3( 0.42, 0.44, 0.34 ) * ltNear, ltDay ) * ltE'],
];

/** How much of the light in a figure's eyes is on (0 to 1): none by day, coming up evenly to the eye through dusk. */
export const eyesLit = (daylight: number): number =>
  Math.min(1, Math.max(0, (0.6 - daylight) / 0.2)) ** 1.7;

/** A figure's eyes: the front of each in the world, their light (black for none), how wide the iris is, and how far shut. */
export interface EyeShine {
  eyes: readonly [Vector3, Vector3];
  color: Color;
  size: number;
  blink: { value: number };
}
/**
 * The guardian paint's mean coat brightness (linear luminance, its fawn), so a set coat keeps the
 * paint's own brightness where it matches it; and the brightness from which its light parts
 * (chest, muzzle, inner ear) go towards a neutral light (#465).
 */
const COAT_MEAN = 0.15;
const COAT_LIGHT: readonly [number, number] = [0.27, 0.45];

/** A set coat's uniform: its colour (linear) and on. */
function coatValue(coat: Color | string): Vector4 {
  const c = new Color(coat);
  return new Vector4(c.r, c.g, c.b, 1);
}

const DARK: EyeShine = {
  eyes: [new Vector3(), new Vector3()],
  color: new Color(0),
  size: 0.01,
  blink: { value: 0 },
};

/**
 * The trial's surface, painted: every sculpt shares one shader and brings its own textures. `fine`:
 * how much smaller its forms are than a person's, so its detail and edge light fade that much nearer.
 * `hair`: 1 if its red-brown is hair, which takes no edge light by day. `bounce`: how much of a
 * flashlight's light the grass and earth round it give back, on every side of it.
 * `coat` (a crew member's, #465): the colour its coat is SET to, in place of the paint's own hue: the
 * paint keeps its brightness and markings, and its light parts (chest, muzzle, inner ear) stay light.
 * A uniform, off by default, so every painted body keeps the one program.
 */
export function paintedMaterial(
  paint: Paint,
  options: SurfaceOptions = {},
  fine = 1,
  shine = DARK,
  hair = 0,
  bounce = 0,
  coat?: Color | string,
): Material {
  const extra: Extra = {
    key: 'painted',
    vertexPars: '\nvarying vec2 vPaint;\n',
    vertexMain: 'vPaint = uv;\n',
    pars: 'varying vec2 vPaint; uniform sampler2D ltPaint; uniform float ltEdge; uniform sampler2D ltRelief; uniform float ltGreen; uniform float ltFine; uniform float ltBounce; uniform vec3 ltEyeA; uniform vec3 ltEyeB; uniform vec3 ltShine; uniform float ltShineSize; uniform float ltBlink; float ltNear = 1.0; float ltTrue = 1.0; float ltShut = 0.0; uniform float ltHair; uniform vec4 ltCoat; float ltLocks = 0.0; vec3 ltEye;\n',
    // The relief is tangent space. The frame comes from the texture's own direction on screen.
    tint: /* glsl */ `
  ltNear = 1.0 - smoothstep( 4.0, 10.0, ltFine * length( vViewPosition ) );
  diffuseColor.rgb *= texture2D( ltPaint, vPaint, 0.8 - 1.3 * ltNear ).rgb;
  // A coat set to its own colour (#465): the paint's brightness against its mean coat, its hue
  // dropped; its light parts go towards a neutral light, so a chest or muzzle stays light.
  if ( ltCoat.w > 0.0 ) {
    float ltL = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
    vec3 ltSet = min( ltCoat.rgb * ( ltL / ${COAT_MEAN.toFixed(4)} ), vec3( 0.92 ) );
    vec3 ltLight = mix( ltSet, max( ltSet, vec3( ltL * 1.04, ltL, ltL * 0.94 ) ), smoothstep( ${COAT_LIGHT[0].toFixed(3)}, ${COAT_LIGHT[1].toFixed(3)}, ltL ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, ltLight, ltCoat.w );
  }
  // Locks of red hair are thinner than a pixel at their edges: lit there, they sparkle by day.
  float ltHue = diffuseColor.g / max( diffuseColor.r, 0.001 );
  ltLocks = ltHair * ltDay * smoothstep( 0.05, 0.11, ltHue ) * ( 1.0 - smoothstep( 0.28, 0.4, ltHue ) );
  // Something small and red goes a little grey under the moon: only a lamp brings all its colour back.
  if ( ltFine > 1.5 ) diffuseColor.rgb = mix( diffuseColor.rgb, dot( diffuseColor.rgb, vec3( 0.36, 0.52, 0.12 ) ) * vec3( 1.16, 0.98, 0.6 ), 0.2 * ( 1.0 - ltDay ) );
  // A blink: the upper lid comes down over the ball, the fur's own colour and warmer towards its
  // edge. It closes on a dark line that hangs a little in the middle, as a lash line does.
  ltEye = vLtWorld - ( distance( vLtWorld, ltEyeA ) < distance( vLtWorld, ltEyeB ) ? ltEyeA : ltEyeB );
  // The Hollowed's burns through the paint, pupil and all.
  float ltBurns = min( 1.0, ltShine.g ) * exp( - 1.3 * dot( ltEye, ltEye ) / ( ltShineSize * ltShineSize ) );
  if ( ltFine < 1.5 ) diffuseColor.rgb = mix( diffuseColor.rgb, ltShine / max( ltShine.g, 0.001 ), ltBurns );
  if ( ltBlink > 0.0 ) {
    float ltAway = length( ltEye.xz ) / ltShineSize;
    float ltLid = ltEye.y / ltShineSize - mix( 1.02, - 0.78, ltBlink ) - 0.42 * ltBlink * ltAway * ltAway;
    ltShut = smoothstep( - 0.05, 0.05, ltLid ) * smoothstep( 1.26, 1.06, length( ltEye ) / ltShineSize );
    vec3 ltFur = mix( vec3( 0.50, 0.23, 0.085 ), vec3( 0.74, 0.55, 0.33 ), smoothstep( 0.15, 1.5, ltLid ) );
    ltFur *= mix( 1.0, 0.94, ltDay ) * mix( 0.07, 1.0, smoothstep( 0.10, 0.24, ltLid ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, ltFur, ltShut );
  }
  {
    vec3 relief = texture2D( ltRelief, vPaint, - 0.5 ).xyz * 2.0 - 1.0;
    relief.xy *= vec2( ltNear, ltNear * ltGreen );
    vec3 px = dFdx( vLtWorld ); vec3 py = dFdy( vLtWorld );
    // Bent far, cloth is pressed together and its normals still point to its old sides: a patch that
    // faces the camera took the light of an edge, and paled (#326).
    vec3 ltSees = normalize( cameraPosition - vLtWorld );
    ltTrue = 1.0 - smoothstep( 0.2, 0.5, abs( dot( normalize( cross( px, py ) ), ltSees ) ) - max( dot( ltN, ltSees ), 0.0 ) );
    vec2 ux = dFdx( vPaint ); vec2 uy = dFdy( vPaint );
    vec3 a = cross( py, ltN ); vec3 b = cross( ltN, px );
    vec3 t = a * ux.x + b * uy.x; vec3 s = a * ux.y + b * uy.y;
    float k = inversesqrt( max( max( dot( t, t ), dot( s, s ) ), 1e-20 ) );
    k *= gl_FrontFacing ? 1.0 : - 1.0;
    ltN = normalize( t * k * relief.x + s * k * relief.y + ltN * max( relief.z, 0.05 ) );
  }`,
    uniforms: {
      ltPaint: { value: paint.color },
      ltEdge: { value: options.rim ?? 0.8 },
      ltRelief: { value: paint.relief },
      ltGreen: { value: paint.topFirst ? -1 : 1 },
      ltFine: { value: fine },
      ltHair: { value: hair },
      ltBounce: { value: bounce },
      ltEyeA: { value: shine.eyes[0] },
      ltEyeB: { value: shine.eyes[1] },
      ltShine: { value: shine.color },
      ltShineSize: { value: shine.size },
      ltBlink: shine.blink,
      ltCoat: { value: coat === undefined ? new Vector4(1, 1, 1, 0) : coatValue(coat) },
    },
  };
  const m = trialMaterial({ roughness: 0.9, ...options, rim: 1 }, extra);
  m.vertexColors = false;
  const compile = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    compile.call(m, shader, renderer);
    for (const [from, to] of CALM) {
      if (!shader.fragmentShader.includes(from))
        throw new Error(`The shared surface no longer has: ${from}`);
      shader.fragmentShader = shader.fragmentShader.replace(from, to);
    }
  };
  // Whoever is drawn as a character gets a real copy, to fade by itself: with one for all, a friend
  // who faded near the camera took the player with them (#310). The same key, so the same program.
  m.clone = (() => {
    const copy = Object.getPrototypeOf(m).clone.call(m) as typeof m;
    copy.onBeforeCompile = m.onBeforeCompile;
    copy.customProgramCacheKey = m.customProgramCacheKey;
    return copy;
  }) as typeof m.clone;
  return m;
}
