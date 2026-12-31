import { BackSide, Mesh, ShaderMaterial, SphereGeometry } from 'three';
import { T } from './uniforms';

/**
 * What the far woods fade to at their foot, in shares of the far haze: the ground beyond the wood
 * ends in the same tone. By night it lies darker than the haze, or every gap between the trunks glows.
 */
export const FOOT = { night: '0.42', day: '0.68' } as const;

/** The painted sky: a clean gradient, soft built-up clouds lit from the sun's side; stars and the moon by night. */
export function createSky(radius: number): Mesh {
  const m = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    fog: false,
    uniforms: T,
    vertexShader: /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * mat4( mat3( viewMatrix ) ) * vec4( position, 1.0 );
  gl_Position = p.xyww;
}`,
    fragmentShader: /* glsl */ `
varying vec3 vDir;
uniform float ltTime; uniform float ltDay; uniform float ltMoon; uniform vec3 ltSunDir;
uniform vec3 ltZenith; uniform vec3 ltHorizon; uniform vec3 ltCloudLit; uniform vec3 ltCloudShade; uniform vec3 ltGlow; uniform vec4 ltAir; uniform vec3 ltHazeFar;
float h2( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float n2( vec2 p ) {
  vec2 i = floor( p ); vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h2( i ), h2( i + vec2( 1, 0 ) ), f.x ), mix( h2( i + vec2( 0, 1 ) ), h2( i + vec2( 1, 1 ) ), f.x ), f.y );
}
/* A bank of puffs along the azimuth. x: distance to its edge (rad); y: how lit (0..1). */
vec2 ltPuffs( vec2 q, float row ) {
  float edge = 9.0; float lit = 0.0; float sum = 1e-4;
  q += 0.022 * ( vec2( n2( q * 34.0 ), n2( q * 34.0 + 9.0 ) ) - 0.5 ) + 0.01 * ( vec2( n2( q * 90.0 ), n2( q * 90.0 + 5.0 ) ) - 0.5 );
  for ( int s = 0; s < 3; s ++ ) {
    float w = s == 0 ? 0.13 : ( s == 1 ? 0.075 : 0.042 );
    float base = floor( q.x / w );
    for ( int i = - 1; i <= 1; i ++ ) {
      float id = base + float( i );
      vec2 h = vec2( h2( vec2( id, 3.0 + row * 7.0 + float( s ) ) ), h2( vec2( id + 40.0, 11.0 + row * 5.0 + float( s ) ) ) );
      float x = ( id + 0.2 + 0.6 * h.x ) * w;
      float there = smoothstep( 0.42, 0.66, n2( vec2( x * 1.7 + row * 13.0, 5.5 + row ) ) );
      float r = w * ( 0.3 + 0.42 * h.y ) * there;
      // Where a bank only begins there is a scrap, which is a blot: at night a dark one among stars.
      r *= smoothstep( 0.25, 0.7, there );
      vec2 at = vec2( x, r * 0.35 + there * ( s == 0 ? 0.0 : ( s == 1 ? 0.055 : 0.075 ) ) * ( 0.4 + 1.2 * h.x ) );
      vec2 o = q - at;
      float e = length( o * vec2( 0.9, 1.0 ) ) - r;
      if ( r > 0.008 ) {
        edge = min( edge, e );
        vec2 n = o / max( r, 1e-3 );
        // Blended across neighbours, so one head rolls into the next without a seam.
        float k = exp( - e * 90.0 );
        lit += k * clamp( 0.5 + 0.42 * n.y - 0.3 * n.x + 0.25 * ( q.y / 0.14 - 0.4 ), 0.0, 1.0 );
        sum += k;
      }
    }
  }
  return vec2( max( edge, - q.y - 0.02 * n2( q * 40.0 ) ), lit / sum );
}
/* Built-up summer clouds in banks: round heads over flat feet, lit from the light's side. */
vec4 ltClouds( vec3 c, vec3 d, float az, float toward ) {
  float cover = 0.0;
  for ( int k = 0; k < 2; k ++ ) {
    float row = float( k );
    vec2 q = vec2( az + ltTime * 0.0012 * ( 1.0 + row ) + row * 1.9, asin( clamp( d.y, - 1.0, 1.0 ) ) - ( 0.3 - 0.16 * row ) );
    vec2 e = ltPuffs( q, row );
    float soft = 0.012 + 0.02 * row;
    float body = smoothstep( soft, - soft, e.x );
    vec3 tone = mix( ltCloudShade, ltCloudLit, smoothstep( 0.18, 0.8, e.y ) );
    // Thin, glowing edges towards the sun.
    tone += ltGlow * ltAir.z * 0.5 * pow( toward, 4.0 ) * smoothstep( - 0.05, 0.0, e.x );
    tone = mix( tone, mix( ltHorizon, ltZenith, 0.25 ), 0.3 * row );
    c = mix( c, tone, body * mix( 0.8, 0.96, ltDay ) );
    cover = max( cover, body );
  }
  return vec4( c, cover );
}
vec3 ltTrees( vec3 c, vec3 d, float az ) {
  // The forest goes on past the last tree: two far lines of tops, the nearer one darker.
  float el = asin( clamp( d.y, - 1.0, 1.0 ) );
  for ( int k = 0; k < 2; k ++ ) {
    float row = float( k );
    float top = 0.0;
    for ( int g = 0; g < 2; g ++ ) {
      float x = az * ( 38.0 + 27.0 * float( g ) + 16.0 * row ) + row * 17.0 + float( g ) * 5.3;
      float id = floor( x );
      for ( int i = - 1; i <= 1; i ++ ) {
        float t = id + float( i );
        float h = h2( vec2( t, 21.0 + row + 3.0 * float( g ) ) );
        float o = abs( x - t - 0.15 - 0.7 * h2( vec2( t, 31.0 + float( g ) ) ) );
        // A third are firs, drawn in at the sides; the rest are round crowns.
        float shape = h > 0.62 ? 1.0 - pow( min( 1.0, o * 2.6 ), 0.7 ) : sqrt( max( 0.0, 1.0 - o * o * 2.2 ) ) * 0.55;
        top = max( top, ( 0.014 + 0.03 * h ) * shape );
      }
    }
    float line = 0.105 - 0.04 * row + 0.03 * n2( vec2( az * 3.0 + 7.0 * row, 2.5 ) ) + top + 0.007 * n2( vec2( az * 260.0, el * 260.0 ) );
    // As pale as the last real trees before it, and lost in the haze at its foot: darker, it stood
    // behind them as a flat shape cut off along the ground.
    vec3 wood = mix( vec3( 0.006, 0.022, 0.03 ), vec3( 0.045, 0.12, 0.085 ), ltDay );
    wood = mix( wood, ltHazeFar, mix( 0.5 - 0.12 * row, 0.3 - 0.1 * row, ltDay ) );
    wood = mix( ltHazeFar * mix( ${FOOT.night}, ${FOOT.day}, ltDay ), wood, smoothstep( 0.0, 0.075, el ) );
    c = mix( c, mix( c, wood, mix( mix( 0.8, 0.5, ltDay ), mix( 0.92, 0.78, ltDay ), row ) ), smoothstep( 0.0025, - 0.0025, el - line ) );
  }
  return c;
}
void main() {
  vec3 d = normalize( vDir );
  float up = max( d.y, 0.0 );
  vec3 c = mix( ltHorizon, ltZenith, 1.0 - exp( - up * 3.4 ) );
  float toward = max( dot( d, ltSunDir ), 0.0 );
  c += ltGlow * ltAir.z * ( 0.55 * pow( toward, 6.0 ) + 0.9 * pow( toward, 60.0 ) );
  float az = atan( d.x, - d.z );
  // Behind the camp the angle wraps round: there the two ends are drawn over each other.
  float wrap = 0.5 * smoothstep( 2.7, 3.14159, abs( az ) );
  float other = az - sign( az ) * 6.283185;
  vec4 cloud = ltClouds( c, d, az, toward );
  if ( wrap > 0.0 ) cloud = mix( cloud, ltClouds( c, d, other, toward ), wrap );
  c = cloud.rgb;
  float cover = cloud.a;
  float night = 1.0 - ltDay;
  if ( night > 0.01 ) {
    vec2 s = d.xz / ( 1.0 + d.y ) * 150.0;
    vec2 id = floor( s );
    // Many faint and small, a few large and bright.
    float mag = h2( id + 17.3 );
    mag = 0.25 + 0.75 * mag * mag * mag;
    float star = step( 0.965, h2( id ) ) * smoothstep( 0.13 + 0.2 * mag, 0.0, length( fract( s ) - 0.5 ) ) * ( 0.35 + 1.1 * mag );
    c += vec3( 0.75, 0.88, 1.0 ) * star * ( 1.0 - cover ) * ( 1.0 - smoothstep( 0.12, 0.34, ltDay ) ) * 0.9 * smoothstep( 0.05, 0.4, up );
    float disc = smoothstep( 0.99875, 0.99905, toward );
    float face = 0.8 + 0.3 * n2( d.xy * 90.0 );
    c = mix( c, vec3( 0.93, 0.97, 0.88 ) * 1.15 * face, disc * ltMoon );
  }
  vec3 wood = ltTrees( c, d, az );
  if ( wrap > 0.0 ) wood = mix( wood, ltTrees( c, d, other ), wrap );
  c = wood;
  gl_FragColor = vec4( c, 1.0 );
}`,
  });
  const mesh = new Mesh(new SphereGeometry(radius, 32, 24), m);
  mesh.name = 'look-trial-sky';
  mesh.frustumCulled = false;
  mesh.renderOrder = 10; // after the opaque scene: only the gaps are shaded
  return mesh;
}
