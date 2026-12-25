import { type Material, SRGBColorSpace, type Texture, TextureLoader } from 'three';
import { type Extra, type SurfaceOptions, trialMaterial } from './material';

/** The two textures a sculpt was baked to: its colour, and the relief of the dense original (#326). */
export interface Paint {
  color: Texture;
  relief: Texture;
}

export async function loadPaint(color: string, relief: string): Promise<Paint> {
  const loader = new TextureLoader();
  const [a, b] = await Promise.all([loader.loadAsync(color), loader.loadAsync(relief)]);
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
