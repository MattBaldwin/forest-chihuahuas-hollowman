import {
  BackSide,
  Color,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';
import { PALETTE } from '../palette';
import type { LookSettings } from './look-settings';
import { MOON_TOWARDS } from './moon-towards';

/**
 * Direction towards the moon (unit vector, world space). The moonlight key shines from here and
 * the sky draws the moon disc here, so the two always agree. Low in the sky, towards -Z, so it
 * rises behind the treeline in the default camp framing and throws long shadows.
 */
export const MOON_DIRECTION = new Vector3(...MOON_TOWARDS).normalize();

/*
 * Cloud density. The same value-noise fBm runs in the sky shader (to draw the clouds) and here
 * on the CPU (to dim the moonlight when a cloud crosses the moon). The hash avoids sin() so the
 * GPU and CPU versions agree closely.
 */
const fract = (x: number) => x - Math.floor(x);

function hash(x: number, y: number): number {
  let a = fract(x * 0.1031);
  let b = fract(y * 0.1031);
  let c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d;
  b += d;
  c += d;
  return fract((a + b) * c);
}

function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number): number {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < 5; i++) {
    sum += amp * noise(x, y);
    x = x * 2.03 + 1.7;
    y = y * 2.03 + 9.2;
    amp *= 0.5;
  }
  return sum;
}

/** Wind direction of the cloud layer (sky-plane units per second at speed 1). */
const WIND = new Vector2(1, 0.35);

/**
 * Cloud density (0 clear .. 1 overcast) in direction `dir` at `time` seconds, for a layer with
 * coverage `cover` (0..1) drifting at `speed`.
 */
export function cloudDensity(dir: Vector3, time: number, cover: number, speed: number): number {
  const k = 0.9 / (Math.max(dir.y, 0) + 0.12);
  const x = dir.x * k + WIND.x * speed * time;
  const y = dir.z * k + WIND.y * speed * time;
  const t = 0.75 - 0.55 * Math.min(Math.max(cover, 0), 1);
  const n = fbm(x, y);
  const s = Math.min(Math.max((n - (t - 0.08)) / 0.16, 0), 1);
  return s * s * (3 - 2 * s);
}

/** Linear brightness of the twilight glow at full strength, at the horizon under the glow. */
export const TWILIGHT_PEAK = 0.15;

const linear = (hex: string, scale: number) =>
  new Color().setStyle(hex, SRGBColorSpace).multiplyScalar(scale);

/** The sky's own colours at night and under the overcast day (#29), linear. */
const SKY_COLOURS = {
  night: {
    zenith: linear(PALETTE.night, 0.35),
    cloudDark: linear(PALETTE.farPine, 0.55),
    cloudLit: linear(PALETTE.fog, 0.26),
  },
  /** Late-summer blue, deepening overhead, with sunlit cloud. */
  day: {
    zenith: linear('#2f66ad', 1.05),
    cloudDark: linear('#8f9ba6', 0.8),
    cloudLit: linear('#ffffff', 0.82),
  },
  /** The same under a heavy lid of cloud, as over the dead rings. */
  overcast: {
    zenith: linear('#8d949b', 1),
    cloudDark: linear('#7d8389', 0.9),
    cloudLit: linear('#c0c4c7', 0.95),
  },
};

/** One of the sky's colours at `day` (0..1) under a cloud `lid` (0 broken cloud .. 1 overcast). */
function skyColour(
  out: Color,
  key: keyof typeof SKY_COLOURS.night,
  lid: number,
  day: number,
): void {
  out
    .lerpColors(SKY_COLOURS.day[key], SKY_COLOURS.overcast[key], lid)
    .lerp(SKY_COLOURS.night[key], 1 - day);
}

/**
 * The night sky: a dark gradient, a drifting broken cloud layer lit from the moon's side, and
 * the moon and stars showing only through the gaps. It is darker than anything the fire
 * lights, but the horizon stays a touch brighter than the pines so the treeline reads. It never
 * passes the bloom threshold (art direction: no bloom on the sky).
 */
export class NightSky {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private time = 0;
  /** Smoothed cloud cover over the moon (0 clear .. 1 hidden). */
  moonCover = 0;

  constructor(radius: number) {
    this.material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCover: { value: 0.5 },
        uSpeed: { value: 0.01 },
        uStars: { value: 1 },
        uMoon: { value: 0.7 },
        uMoonDir: { value: MOON_DIRECTION.clone() },
        uWind: { value: WIND.clone() },
        uZenith: { value: SKY_COLOURS.night.zenith.clone() },
        uHorizon: { value: linear(PALETTE.farPine, 1.5) },
        uMoonColor: { value: linear(PALETTE.moonlight, 1) },
        uCloudDark: { value: SKY_COLOURS.night.cloudDark.clone() },
        uCloudLit: { value: SKY_COLOURS.night.cloudLit.clone() },
        uFar: { value: new Color() },
        uDay: { value: 0 },
        uHaze: { value: new Color() },
        uSun: { value: new Color() },
        uTwilight: { value: new Color(0, 0, 0) },
        uTwilightDir: { value: new Vector3(-1, 0, 0) },
      },
      vertexShader: SKY_VERTEX,
      fragmentShader: SKY_FRAGMENT,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.mesh = new Mesh(new SphereGeometry(radius, 32, 16), this.material);
    this.mesh.name = 'night-sky';
    this.mesh.renderOrder = -1000;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
  }

  /** What far-off trees fade into this frame (`HeightFog.farColor`): the painted treeline's colour. */
  get farColor(): Color {
    return this.material.uniforms.uFar!.value as Color;
  }

  /** Advance the clouds and keep the dome centred on the camera. */
  update(look: LookSettings, dt: number, cameraPosition: Vector3): void {
    const s = look.sky;
    this.time += dt;
    const u = this.material.uniforms;
    u.uTime!.value = this.time;
    u.uCover!.value = s.cloudCover;
    u.uSpeed!.value = s.cloudSpeed;
    u.uStars!.value = s.stars;
    u.uMoon!.value = s.moonBrightness;
    // Day: the dark night dome lifts to a flat overcast deck.
    const d = Math.min(Math.max(s.daylight, 0), 1);
    const lid = Math.min(Math.max((s.cloudCover - 0.45) / 0.4, 0), 1);
    skyColour(u.uZenith!.value as Color, 'zenith', lid, d);
    skyColour(u.uCloudDark!.value as Color, 'cloudDark', lid, d);
    skyColour(u.uCloudLit!.value as Color, 'cloudLit', lid, d);
    u.uDay!.value = d;
    const { haze, hazeBrightness, sunColor, sunGlow } = look.day;
    (u.uHaze!.value as Color)
      .setRGB(haze.r, haze.g, haze.b, SRGBColorSpace)
      .multiplyScalar(hazeBrightness);
    (u.uSun!.value as Color)
      .setRGB(sunColor.r, sunColor.g, sunColor.b, SRGBColorSpace)
      .multiplyScalar(sunGlow);
    // The band above the treeline is the fog colour, so far trees and ground fade into it
    // seamlessly and the near treeline stands out dark against it.
    const fc = look.fog.color;
    (u.uHorizon!.value as Color)
      .setRGB(fc.r, fc.g, fc.b, SRGBColorSpace)
      .multiplyScalar(look.fog.brightness * s.horizon);
    // Dusk and dawn: a low glow on one side of the sky, a fraction of the fog band's brightness
    // above it, so it never outshines the fire or reaches the bloom threshold.
    const tc = s.twilightColor;
    (u.uTwilight!.value as Color)
      .setRGB(tc.r, tc.g, tc.b, SRGBColorSpace)
      .multiplyScalar(TWILIGHT_PEAK * Math.min(Math.max(s.twilight, 0), 1));
    (u.uTwilightDir!.value as Vector3).set(
      Math.cos(s.twilightAzimuth),
      0,
      Math.sin(s.twilightAzimuth),
    );
    this.mesh.position.copy(cameraPosition);
    const cover = cloudDensity(MOON_DIRECTION, this.time, s.cloudCover, s.cloudSpeed);
    // Ease towards the target so a passing cloud dims the moonlight over a second or so.
    this.moonCover += (cover - this.moonCover) * Math.min(1, dt * 1.5);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize( position );
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;

const SKY_FRAGMENT = /* glsl */ `
varying vec3 vDir;
uniform float uTime;
uniform float uCover;
uniform float uSpeed;
uniform float uStars;
uniform float uMoon;
uniform vec3 uMoonDir;
uniform vec2 uWind;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uMoonColor;
uniform vec3 uCloudDark;
uniform vec3 uCloudLit;
uniform vec3 uTwilight;
uniform vec3 uFar;
uniform float uDay;
uniform vec3 uHaze;
uniform vec3 uSun;
uniform vec3 uTwilightDir;

float hash( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
  p3 += dot( p3, p3.yzx + 33.33 );
  return fract( ( p3.x + p3.y ) * p3.z );
}
float noise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  vec2 u = f * f * ( 3.0 - 2.0 * f );
  float a = hash( i );
  float b = hash( i + vec2( 1.0, 0.0 ) );
  float c = hash( i + vec2( 0.0, 1.0 ) );
  float d = hash( i + vec2( 1.0, 1.0 ) );
  return a + ( b - a ) * u.x + ( c - a ) * u.y + ( a - b - c + d ) * u.x * u.y;
}
float fbm( vec2 p ) {
  float s = 0.0;
  float a = 0.5;
  for ( int i = 0; i < 5; i++ ) {
    s += a * noise( p );
    p = p * 2.03 + vec2( 1.7, 9.2 );
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 d = normalize( vDir );
  float up = max( d.y, 0.0 );
  vec3 col = mix( mix( uHorizon, uHaze * 1.25, uDay ), uZenith, pow( up, 0.45 ) );

  // Dusk or dawn: a glow hugging the horizon on the sun's side; zero at night.
  vec2 hz = d.xz / max( length( d.xz ), 1e-4 );
  // Clamped (#215): rounding (fp16 on phones) can take the base just below 0, and pow() of a
  // negative base is NaN, which no zero twilight multiplies away.
  float side = pow( clamp( dot( hz, uTwilightDir.xz ) * 0.5 + 0.5, 0.0, 1.0 ), 3.0 );
  float low = exp( -up * 6.0 );
  vec3 twilight = uTwilight * ( 0.15 + 0.85 * side ) * low;
  col += twilight;
  float starFade = 1.0 - clamp( length( uTwilight ) * 8.0, 0.0, 0.8 );

  // Stars: one candidate per cell of a stereographic grid, fading towards the horizon.
  vec2 sp = d.xz / ( 1.0 + up ) * 260.0;
  vec2 cell = floor( sp );
  float h = hash( cell );
  vec2 off = vec2( hash( cell + 17.0 ), hash( cell + 41.0 ) ) - 0.5;
  float r = length( fract( sp ) - 0.5 - off * 0.6 );
  float twinkle = 0.75 + 0.25 * sin( uTime * ( 1.5 + h * 3.0 ) + h * 40.0 );
  float star = step( 0.975, h ) * smoothstep( 0.12, 0.0, r ) * twinkle * smoothstep( 0.02, 0.25, up );
  col += vec3( 0.55, 0.6, 0.7 ) * star * ( 0.35 + 0.65 * fract( h * 91.0 ) ) * uStars * starFade;

  // Moon: an enlarged disc with a soft halo.
  float md = dot( d, uMoonDir );
  float disc = smoothstep( cos( 0.032 ), cos( 0.027 ), md );
  float halo = pow( max( md, 0.0 ), 90.0 );
  col += uMoonColor * ( disc * uMoon + halo * 0.05 * uMoon );

  // Clouds: a flat layer seen from below, thresholded by coverage.
  float k = 0.9 / ( up + 0.12 );
  vec2 cp = d.xz * k + uWind * uSpeed * uTime;
  float n = fbm( cp );
  float t = 0.75 - 0.55 * clamp( uCover, 0.0, 1.0 );
  float cloud = smoothstep( t - 0.08, t + 0.08, n );
  // Thin cloud edges and cloud near the moon catch moonlight; thick cores stay dark.
  float edge = 1.0 - smoothstep( t + 0.02, t + 0.22, n );
  float lit = clamp( edge * 0.6 + pow( max( md, 0.0 ), 12.0 ) * 0.9, 0.0, 1.0 );
  vec3 cloudCol = mix( uCloudDark, uCloudLit, lit ) * mix( 0.55, 1.0, smoothstep( 0.0, 0.3, up ) );
  // Cloud undersides on the glow's side catch a little of it.
  cloudCol += twilight * 0.6;
  // The layer thins out towards the horizon, which stays the plain fog band.
  col = mix( col, cloudCol, cloud * 0.97 * smoothstep( 0.0, 0.15, up ) );

  // The sun behind the leaves.
  float sun = pow( max( md, 0.0 ), 5.0 );
  col += uSun * uDay * ( 0.12 * sun + 0.7 * pow( max( md, 0.0 ), 400.0 ) );
  // The forest beyond the drawn trees: a treeline in the same fog and haze that the last real
  // trees and the ground fade into, at every hour. Without it the open sky (blue at nightfall,
  // glowing at dusk) shows between the trunks as flat bright panels.
  float a = atan( d.z, d.x );
  float top = 0.085 + 0.03 * noise( vec2( a * 9.0, 1.0 ) ) + 0.022 * noise( vec2( a * 46.0, 7.0 ) )
    + 0.012 * noise( vec2( a * 170.0, 3.0 ) );
  float trees = 1.0 - smoothstep( top - 0.006, top + 0.004, d.y );
  vec3 far = ( uHaze + uSun * sun ) * mix( 0.8, 0.98, smoothstep( top, 0.0, d.y ) );
  col = mix( col, mix( uFar + twilight * 0.12, far, uDay ), trees );

  gl_FragColor = vec4( col, 1.0 );
}`;
