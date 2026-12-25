import {
  Color,
  type Material,
  SRGBColorSpace,
  type Texture,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { type Extra, type SurfaceOptions, trialMaterial } from './material';

/** The two textures a sculpt was baked to: its colour, and the relief of the dense original (#326). */
export interface Paint {
  color: Texture;
  relief: Texture;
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

export async function loadPaint(color: string, relief: string): Promise<Paint> {
  const loader = textures();
  loading++;
  let a: Texture, b: Texture;
  try {
    [a, b] = await Promise.all([loader.loadAsync(color), loader.loadAsync(relief)]);
  } finally {
    // Its workers go with the last picture; the game keeps a loader of its own.
    if (--loading === 0) {
      loader.dispose();
      shared = null;
    }
  }
  a.colorSpace = SRGBColorSpace;
  for (const t of [a, b]) t.anisotropy = 4;
  return { color: a, relief: b };
}

/**
 * A figure across the clearing is some forty pixels wide. There an edge light, a highlight or the
 * relief is narrower than a pixel and breaks into bright dashes, so all three fade out by 10 m,
 * where the picture's own light and dark have to carry the shape. `ltNear` is 1 up close.
 */
const CALM: readonly (readonly [string, string])[] = [
  ['* edge * smoothstep( -0.35, 0.5, nl )', '* edge * ltNear * smoothstep( -0.35, 0.5, nl )'],
  [
    'float ltApart = 1.0 + 2.6 * ( 1.0 - ltDay ) * smoothstep( 4.0, 15.0, length( vViewPosition ) );',
    `float ltApart = ltNear;
  outgoingLight -= ( 1.0 - ltNear ) * totalSpecular;
  // In place of the edge, a flat fill keeps someone far off from sinking into the trees at night.
  outgoingLight += diffuseColor.rgb * vec3( 0.12, 0.18, 0.25 ) * ( 1.0 - ltNear ) * ( 1.0 - ltDay );
  // And a cold rim, wide enough to survive at forty pixels across.
  outgoingLight += vec3( 0.030, 0.062, 0.092 ) * smoothstep( 0.35, 0.9, 1.0 - abs( dot( normalize( ( viewMatrix * vec4( normalize( vLtNormal ), 0.0 ) ).xyz ), normalize( vViewPosition ) ) ) ) * ( 1.0 - ltNear ) * ( 1.0 - ltDay );
  // Eyeshine: a small round light that fades at its edge, and stays a pixel or two wide from afar.
  float ltWide = max( ltShineSize, 0.0011 * min( length( vViewPosition ), 25.0 ) );
  vec3 ltToEye = min( distance( vLtWorld, ltEyeA ), distance( vLtWorld, ltEyeB ) ) / ltWide * vec3( 1.0, 0.36, 0.0 );
  outgoingLight += ltShine * ( exp( - ltToEye.x * ltToEye.x ) + 0.05 * exp( - ltToEye.y * ltToEye.y ) );`,
  ],
  ['vec3( 0.42, 0.44, 0.34 ), ltDay ) * ltE', 'vec3( 0.42, 0.44, 0.34 ) * ltNear, ltDay ) * ltE'],
];

/** Light in a figure's eyes: where they are in the world, its colour (black for none), its width. */
export interface EyeShine {
  eyes: readonly [Vector3, Vector3];
  color: Color;
  size: number;
}
const DARK: EyeShine = { eyes: [new Vector3(), new Vector3()], color: new Color(0), size: 0.01 };

/**
 * The trial's surface, painted: every sculpt shares one shader and brings its own textures. `fine`:
 * how much smaller its forms are than a person's, so its detail and edge light fade that much nearer.
 */
export function paintedMaterial(
  paint: Paint,
  options: SurfaceOptions = {},
  fine = 1,
  shine = DARK,
): Material {
  const extra: Extra = {
    key: 'painted',
    vertexPars: '\nvarying vec2 vPaint;\n',
    vertexMain: 'vPaint = uv;\n',
    pars: 'varying vec2 vPaint; uniform sampler2D ltPaint; uniform sampler2D ltRelief; uniform float ltFine; uniform vec3 ltEyeA; uniform vec3 ltEyeB; uniform vec3 ltShine; uniform float ltShineSize; float ltNear = 1.0;\n',
    // The relief is tangent space. The frame comes from the texture's own direction on screen.
    tint: /* glsl */ `
  ltNear = 1.0 - smoothstep( 4.0, 10.0, ltFine * length( vViewPosition ) );
  diffuseColor.rgb = texture2D( ltPaint, vPaint, 0.8 - 1.3 * ltNear ).rgb;
  {
    vec3 relief = texture2D( ltRelief, vPaint, - 0.5 ).xyz * 2.0 - 1.0;
    relief.xy *= ltNear;
    vec3 px = dFdx( vLtWorld ); vec3 py = dFdy( vLtWorld );
    vec2 ux = dFdx( vPaint ); vec2 uy = dFdy( vPaint );
    vec3 a = cross( py, ltN ); vec3 b = cross( ltN, px );
    vec3 t = a * ux.x + b * uy.x; vec3 s = a * ux.y + b * uy.y;
    float k = inversesqrt( max( max( dot( t, t ), dot( s, s ) ), 1e-20 ) );
    k *= gl_FrontFacing ? 1.0 : - 1.0;
    ltN = normalize( t * k * relief.x + s * k * relief.y + ltN * max( relief.z, 0.05 ) );
  }`,
    uniforms: {
      ltPaint: { value: paint.color },
      ltRelief: { value: paint.relief },
      ltFine: { value: fine },
      ltEyeA: { value: shine.eyes[0] },
      ltEyeB: { value: shine.eyes[1] },
      ltShine: { value: shine.color },
      ltShineSize: { value: shine.size },
    },
  };
  const m = trialMaterial({ rim: 0.8, roughness: 0.9, ...options }, extra);
  m.vertexColors = false;
  const compile = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    compile.call(m, shader, renderer);
    for (const [from, to] of CALM) {
      if (!shader.fragmentShader.includes(from))
        throw new Error('The shared surface changed its edge light');
      shader.fragmentShader = shader.fragmentShader.replace(from, to);
    }
  };
  return m;
}
