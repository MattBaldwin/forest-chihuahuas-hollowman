import { DataTexture, FloatType, NearestFilter, RGBAFormat, Vector4 } from 'three';

/** A lantern's light ends here (m), and is brightest at its glass. */
const REACH2 = 18;
export const LAMP_REACH = Math.sqrt(REACH2);
/** Side of a square of the map (m). */
const SQUARE = 1;
/** How many lanterns may light one place. */
export const LAMPS = 3;

/** `power`: how bright, against a lantern; a candle has little. */
export type Lamp = { x: number; y: number; z: number; power?: number };
/** A weaker light ends sooner (m). */
export const reachOf = ({ power = 1 }: Lamp): number => LAMP_REACH * Math.sqrt(power);

/**
 * Which lanterns light which square metre: a picture of their places, and the ground it covers (its
 * corner x, z in metres, its size in squares). Every surface looks up its own, so any number of
 * them burn at once, near and far alike: a list of the nearest few to the camera left the ground
 * dark under a lantern that could already be seen.
 */
export function lampMap(lamps: readonly Lamp[]): { map: DataTexture; area: Vector4 } {
  const span = (of: (l: Lamp) => number) => {
    const from = Math.floor(Math.min(0, ...lamps.map(of)) - LAMP_REACH);
    return [from, Math.ceil((Math.max(0, ...lamps.map(of)) + LAMP_REACH - from) / SQUARE)] as const;
  };
  const [x0, w] = span((l) => l.x);
  const [z0, d] = span((l) => l.z);
  const data = new Float32Array(w * d * LAMPS * 4);
  for (let k = 0; k < d; k++)
    for (let i = 0; i < w; i++)
      lampsAt(lamps, x0 + (i + 0.5) * SQUARE, z0 + (k + 0.5) * SQUARE).forEach((l, n) =>
        data.set([l.x, l.y, l.z, l.power ?? 1], ((k + n * d) * w + i) * 4),
      );
  const map = new DataTexture(data, w, d * LAMPS, RGBAFormat, FloatType);
  map.minFilter = map.magFilter = NearestFilter;
  map.needsUpdate = true;
  return { map, area: new Vector4(x0, z0, w, d) };
}

/** The nearest lanterns whose light gets to the square metre round a point. */
export function lampsAt<L extends Lamp>(lamps: readonly L[], x: number, z: number): L[] {
  const off = (l: Lamp) => Math.hypot(l.x - x, l.z - z);
  return (
    lamps
      .filter((l) => off(l) < reachOf(l) + SQUARE * Math.SQRT1_2)
      // Whichever is nearest for its reach.
      .sort((a, b) => off(a) / reachOf(a) - off(b) / reachOf(b))
      .slice(0, LAMPS)
  );
}

export const LAMP_PARS = /* glsl */ `
uniform highp sampler2D ltLampMap; uniform vec4 ltLampArea;
float ltLampLight( vec3 at, vec3 n ) {
  ivec2 c = ivec2( floor( ( at.xz - ltLampArea.xy ) / ${SQUARE.toFixed(1)} ) );
  if ( ltDay > 0.995 || c.x < 0 || c.y < 0 || c.x >= int( ltLampArea.z ) || c.y >= int( ltLampArea.w ) ) return 0.0;
  float sum = 0.0;
  for ( int i = 0; i < ${LAMPS}; i ++ ) {
    vec4 lamp = texelFetch( ltLampMap, c + ivec2( 0, i * int( ltLampArea.w ) ), 0 );
    if ( lamp.w <= 0.0 ) break;
    vec3 to = lamp.xyz - at;
    float d2 = dot( to, to );
    float far = inversesqrt( d2 + 1e-4 );
    float lit = 0.35 + 0.65 * max( dot( n, to ) * far, 0.0 );
    // The ground under a lamp is dark earth and moss: it gets more, or the pool would be a hole, and
    // most right below, where the pool is brightest.
    float below = max( to.y * far, 0.0 );
    lit *= 1.0 + max( n.y, 0.0 ) * below * ( 2.0 + 3.0 * below * below * below );
    sum += lamp.w * lit / ( 0.12 + d2 ) * ( 1.0 - smoothstep( ${(REACH2 / 8).toFixed(1)} * lamp.w, ${REACH2.toFixed(1)} * lamp.w, d2 ) );
  }
  return 1.9 * ltEve * sum;
}`;
