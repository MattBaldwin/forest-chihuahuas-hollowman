/**
 * The spill of a lit flashlight onto what is right next to it (agent's choice, #211): the hand
 * that holds it, the forearm and the barrel. A real torch lights its own hand: light leaks past
 * the bezel, and the beam's bounce off the ground and the air in front of it comes back. At night
 * from behind (the owner's rear three-quarter view) the flashlight hand was otherwise a small
 * orange blob in near-black, with no knuckles or barrel to read.
 *
 * It is not a scene light: no shadow map, no light slot and no shader variant per count. Every
 * character material (and the flashlight barrel) reads the same few shared uniforms, which
 * `SceneLighting.update` fills once a frame with the lit flashlights nearest the viewer. Each
 * spill reaches `radius` metres, so it touches only the holder (and anyone standing in the
 * beam's mouth); it is the flashlight's own colour, so it is not neutral fill.
 */
import { type Vector3, Vector4 } from 'three';

/** Shared spill uniforms; at most this many flashlights spill at once (nearest the viewer). */
export const HELD_LIGHT_MAX = 4;

/**
 * Agent's choice (#211): linear colour × strength at the source, reach in metres, how far ahead
 * of the lens the spill sits (metres along the beam), and the wrap of its diffuse term: a high
 * wrap, because it stands for light coming back from all around the beam's mouth. `facing` is
 * the share that lights whatever faces the viewer (the back of the hand seen from behind).
 */
export const HELD_LIGHT = {
  color: [0.5, 0.47, 0.42],
  radius: 0.55,
  ahead: 0.06,
  wrap: 0.8,
  facing: 0.35,
} as const;

export const heldLightUniforms = {
  uFchHeld: { value: Array.from({ length: HELD_LIGHT_MAX }, () => new Vector4()) },
  uFchHeldCount: { value: 0 },
};

/** A flashlight as the spill needs it: lit or not, lens position and beam direction (unit). */
export interface HeldLightSource {
  readonly on: boolean;
  /** Brightness while on, 0..1 (#380). Omitted: 1. */
  readonly level?: number;
  readonly origin: Vector3;
  readonly direction: Vector3;
}

const order: { d: number; s: HeldLightSource }[] = [];

/** Fill the shared uniforms with the lit flashlights nearest `viewer` (call once a frame). */
export function updateHeldLights(sources: readonly HeldLightSource[], viewer: Vector3): void {
  order.length = 0;
  for (const s of sources) {
    if (s.on) order.push({ d: s.origin.distanceToSquared(viewer), s });
  }
  order.sort((a, b) => a.d - b.d);
  const n = Math.min(order.length, HELD_LIGHT_MAX);
  const out = heldLightUniforms.uFchHeld.value;
  for (let i = 0; i < n; i++) {
    const { origin, direction, level } = order[i]!.s;
    out[i]!.set(
      origin.x + direction.x * HELD_LIGHT.ahead,
      origin.y + direction.y * HELD_LIGHT.ahead,
      origin.z + direction.z * HELD_LIGHT.ahead,
      level ?? 1,
    );
  }
  heldLightUniforms.uFchHeldCount.value = n;
  order.length = 0;
}

const f = (x: number) => x.toFixed(4);

/** Uniforms and the spill function, for a fragment shader's parameters. */
export const HELD_LIGHT_PARS = /* glsl */ `
uniform vec4 uFchHeld[ ${HELD_LIGHT_MAX} ];
uniform int uFchHeldCount;
// Spill irradiance at a view-space point with normal n, seen along viewDir (unit, toward the eye).
vec3 fchHeldSpill( vec3 p, vec3 n, vec3 viewDir ) {
  vec3 sum = vec3( 0.0 );
  for ( int i = 0; i < ${HELD_LIGHT_MAX}; i ++ ) {
    if ( i >= uFchHeldCount ) break;
    vec4 l = uFchHeld[ i ];
    vec3 to = ( viewMatrix * vec4( l.xyz, 1.0 ) ).xyz - p;
    float d = length( to );
    float fall = l.w * pow( saturate( 1.0 - d / ${f(HELD_LIGHT.radius)} ), 2.0 );
    if ( fall <= 0.0 ) continue;
    float wrapped = saturate( ( dot( n, to / max( d, 1e-4 ) ) + ${f(HELD_LIGHT.wrap)} ) / ${f(1 + HELD_LIGHT.wrap)} );
    float facing = saturate( dot( n, viewDir ) );
    sum += fall * mix( wrapped, facing, ${f(HELD_LIGHT.facing)} );
  }
  return sum * vec3( ${HELD_LIGHT.color.map(f).join(', ')} );
}
`;
