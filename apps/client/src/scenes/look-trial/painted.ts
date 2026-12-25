import { type Material, SRGBColorSpace, type Texture, type WebGLRenderer } from 'three';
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

/** The trial's surface, painted: every sculpt shares one shader and brings its own textures. */
export function paintedMaterial(paint: Paint, options: SurfaceOptions = {}): Material {
  const extra: Extra = {
    key: 'painted',
    vertexPars: '\nvarying vec2 vPaint;\n',
    vertexMain: 'vPaint = uv;\n',
    pars: 'varying vec2 vPaint; uniform sampler2D ltPaint; uniform sampler2D ltRelief;\n',
    // The relief is tangent space. The frame comes from the texture's own direction on screen.
    tint: /* glsl */ `
  diffuseColor.rgb = texture2D( ltPaint, vPaint, - 0.5 ).rgb;
  {
    vec3 relief = texture2D( ltRelief, vPaint, - 0.5 ).xyz * 2.0 - 1.0;
    vec3 px = dFdx( vLtWorld ); vec3 py = dFdy( vLtWorld );
    vec2 ux = dFdx( vPaint ); vec2 uy = dFdy( vPaint );
    vec3 a = cross( py, ltN ); vec3 b = cross( ltN, px );
    vec3 t = a * ux.x + b * uy.x; vec3 s = a * ux.y + b * uy.y;
    float k = inversesqrt( max( max( dot( t, t ), dot( s, s ) ), 1e-20 ) );
    k *= gl_FrontFacing ? 1.0 : - 1.0;
    ltN = normalize( t * k * relief.x + s * k * relief.y + ltN * max( relief.z, 0.05 ) );
  }`,
    uniforms: { ltPaint: { value: paint.color }, ltRelief: { value: paint.relief } },
  };
  const m = trialMaterial({ rim: 0.8, roughness: 0.9, ...options }, extra);
  m.vertexColors = false;
  return m;
}
