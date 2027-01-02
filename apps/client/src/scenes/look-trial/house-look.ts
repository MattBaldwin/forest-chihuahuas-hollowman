import { Color, type Material, Vector2, Vector4 } from 'three';
import { type BuildingPlan, underRoof } from './building';
import { trialMaterial } from './material';
import type { Rests } from './rests';
import { BOARDS, grainDetail } from './textures';

/**
 * How a building to walk into looks (#485). Its boards are drawn by where on the wall they are, in
 * the building's own axes: what the camera shows of a room past its walls (`shell`) is flat, and its
 * boards meet those of the real wall. Its rooms have only the light of their windows, doorways and
 * holes, worked out from the plan for each pixel: nothing is baked, so any plan can have it.
 */

/** What a vertex is made of (`aCard.x`), to which its room is added in steps of `ROOM`. */
export const MADE = {
  /** Boards by place: along a floor's z, a ceiling's x, and level on a wall. */
  boards: 0,
  /** Boards by place, upright, with old paint. */
  panel: 1,
  /** One piece of wood: uv across and along it, in metres. */
  wood: 2,
  /** No grain: metal, cloth, tin. */
  plain: 3,
  /** Black iron: dull, with the windows in it. */
  iron: 4,
  /** Checked cloth: uv across and along it, in metres. */
  check: 5,
} as const;
export const ROOM = 8;
/** As many lights as a room can have, and rooms a building. */
const LIGHTS = 5;
const ROOMS = 4;

interface Light {
  at: readonly [number, number, number];
  /** Into the room. */
  to: readonly [number, number, number];
  /** Square metres, or what it gives for so many. */
  area: number;
  /** Half its width and height; none for a hole. */
  half?: readonly [number, number];
}
/** What lights each room: openings to the wood, holes in the roof and, weakly, the next room. */
export function daylight(plan: BuildingPlan): Light[][] {
  const { floor } = plan;
  return plan.rooms.map((room) => {
    const out: Light[] = [];
    for (const w of plan.walls) {
      const alongX = w.from[1] === w.to[1];
      const inner = plan.rooms.filter(
        (r) => Math.abs(alongX ? w.from[1] - r.z : w.from[0] - r.x) < (alongX ? r.hz : r.hx) + 1e-6,
      );
      for (const o of w.openings ?? []) {
        const [x, z] = alongX ? [w.from[0] + o.at, w.from[1]] : [w.from[0], w.from[1] + o.at];
        const [dx, dz] = alongX ? [0, Math.sign(room.z - z)] : [Math.sign(room.x - x), 0];
        const on =
          Math.abs(Math.abs(alongX ? z - room.z : x - room.x) - (alongX ? room.hz : room.hx)) <
            1e-6 && Math.abs(alongX ? x - room.x : z - room.z) < (alongX ? room.hx : room.hz);
        if (!on) continue;
        const two = inner.filter(
          (r) => Math.abs(alongX ? x - r.x : z - r.z) < (alongX ? r.hx : r.hz),
        );
        const open = o.w * (o.top - o.sill);
        out.push({
          at: [x, floor + (o.sill + o.top) / 2, z],
          to: [dx, 0, dz],
          area: open * (two.length > 1 ? 0.12 : 1) * (o.shut ? 0.45 : 1),
          half: [o.w / 2, (o.top - o.sill) / 2],
        });
      }
    }
    for (const h of plan.roof.holes ?? [])
      if (Math.abs(h.x - room.x) < room.hx && Math.abs(h.z - room.z) < room.hz)
        out.push({
          at: [h.x, underRoof(plan, h.z), h.z],
          to: [0, -1, 0],
          // The open sky, not the wood.
          area: 4 * h.hx * h.hz * 1.2,
        });
    return out.sort((a, b) => b.area - a.area).slice(0, LIGHTS);
  });
}

const PARS = /* glsl */ `
varying vec3 vHAt; varying vec3 vHN; varying vec3 vHEye; varying vec2 vHCard;
uniform vec4 ltWins[ ${LIGHTS * ROOMS} ]; uniform vec4 ltWays[ ${LIGHTS * ROOMS} ]; uniform vec2 ltHalf[ ${LIGHTS * ROOMS} ]; uniform sampler2D ltRests; uniform vec4 ltRestsTo; uniform vec4 ltRooms[ ${ROOMS} ]; uniform vec4 ltGoesOn; uniform vec2 ltRidge; uniform vec4 ltHoles[ ${ROOMS} ];
// The light that falls through a hole leans a little.
const vec3 ltFalls = vec3( - 0.08, - 0.9955, - 0.05 );
vec3 ltOwn; vec3 ltOwnN; float ltCave = 1.0; float ltSunny = 1.0;
float ltH1( float n ) { return fract( sin( n * 12.9898 ) * 43758.5453 ); }
// Boards side by side: q across and along them in metres, each w wide. Tone, slope across and along.
vec3 ltBoards( vec2 q, float w, vec2 a, vec2 b, out float gap, out float worn ) {
  float id = floor( q.x / w );
  float f = q.x / w - id;
  float s = q.y / 2.7 + ltH1( id + 3.0 ) * 7.0;
  float k = floor( s );
  float id2 = ltH1( id * 17.0 + k * 5.0 + 1.0 );
  vec2 px = vec2( length( vec2( a.x, b.x ) ), length( vec2( a.y, b.y ) ) );
  float e = ( 0.5 - abs( f - 0.5 ) ) * w;
  float e2 = ( 0.5 - abs( s - k - 0.5 ) ) * 2.7;
  vec2 g = vec2( 1.0 / ( w * ${BOARDS.toFixed(1)} ), 0.5 );
  vec4 d = textureGrad( ltDetail, vec2( ( clamp( f, 0.02, 0.98 ) + floor( id2 * ${BOARDS.toFixed(1)} ) ) / ${BOARDS.toFixed(1)}, q.y * 0.5 + id2 * 5.0 ), a * g, b * g );
  float wide = 0.0018 + 0.0032 * ltH1( id + 11.0 );
  gap = max( ( 1.0 - smoothstep( wide, wide + 0.002 + px.x, e ) ) * min( 1.0, wide * 2.0 / px.x + 0.25 ), ( 1.0 - smoothstep( 0.002, 0.004 + px.y, e2 ) ) * min( 1.0, 0.008 / px.y ) );
  // Two nails at each end.
  float fine = 1.0 - smoothstep( 0.003, 0.008, px.x );
  float nail = length( vec2( abs( f - 0.5 ) * w - 0.3 * w, e2 - 0.045 ) );
  gap = max( gap, 0.85 * fine * ( 1.0 - smoothstep( 0.004, 0.0065, nail ) ) );
  worn = d.g;
  // Rounded edges: one side of each joint catches the light, the other is in the shade.
  float round = ( 1.0 - smoothstep( 0.0, 0.02, e ) ) * sign( f - 0.5 ) * ( 1.0 - smoothstep( 0.004, 0.02, px.x ) );
  return vec3( ( 0.58 + 0.84 * d.r ) * ( 0.74 + 0.5 * id2 ), ( d.b - 0.5 ) * 1.1 + 0.75 * round, ( d.a - 0.5 ) * 0.9 );
}
// Whether the sun finds a way to a spot: a shadow map lets it in along every joint of the roof.
float ltFinds( int room, vec3 p, vec3 sun ) {
  float most = 0.0;
  for ( int i = 0; i < ${LIGHTS}; i ++ ) {
    vec4 w = ltWins[ room * ${LIGHTS} + i ];
    vec3 to = ltWays[ room * ${LIGHTS} + i ].xyz;
    float slant = - dot( sun, to );
    float t = dot( p - w.xyz, to ) / max( slant, 1e-3 );
    vec2 half2 = ltHalf[ room * ${LIGHTS} + i ];
    // In the shape of that opening, softer the further in. Not by a doorway from the next room.
    vec3 off = abs( p + sun * t - w.xyz );
    float soft = 0.05 + 0.035 * max( t, 0.0 );
    float lit = half2.x > 0.01 ? w.w / ( 4.0 * half2.x * half2.y ) : 1.0;
    vec2 in2 = half2.x > 0.01 ? vec2( dot( off, vec3( abs( to.z ), 0.0, abs( to.x ) ) ), off.y ) - half2 : vec2( length( off.xz ) - 0.5 * sqrt( w.w ), - 1.0 );
    in2 = 1.0 - smoothstep( vec2( - soft ), vec2( soft ), in2 );
    most = max( most, step( 0.02, slant ) * step( - 0.3, t ) * in2.x * in2.y * ( lit < 0.2 ? 0.0 : lit ) );
  }
  return most;
}
// The shaft of light under a hole, as seen from there as far as p: how much of it is in between.
// None right before the lens: with the camera in it, it was a veil over the whole picture.
float ltShaft( vec4 hole, vec3 eye, vec3 p ) {
  vec3 r = p - eye;
  float far = length( r );
  r /= far;
  vec3 n = cross( r, ltFalls );
  float nn = max( dot( n, n ), 0.02 );
  vec3 c = hole.xyz - eye;
  float off = dot( c, n ) / sqrt( nn );
  float t = dot( cross( c, ltFalls ), n ) / nn;
  float down = dot( eye + r * t - hole.xyz, ltFalls );
  float wide = hole.w * ( 0.8 + 0.16 * max( down, 0.0 ) );
  float in1 = exp( - 1.6 * off * off / ( wide * wide ) );
  return in1 * wide / sqrt( nn ) * smoothstep( 0.1, 1.3, down ) * ( 1.0 - 0.5 * smoothstep( 0.5, 4.0, down ) ) * smoothstep( - wide, wide, far - t ) * smoothstep( 0.8, 3.2, t ) * step( 0.01, hole.w );
}
// What comes in, at a spot and for a surface that faces n: from all round, off the boards, under a hole, and under the openings.
vec4 ltComesIn( int room, vec3 p, vec3 n ) {
  float sum = 0.0, all = 0.0, sky = 0.0;
  for ( int i = 0; i < ${LIGHTS}; i ++ ) {
    vec4 w = ltWins[ room * ${LIGHTS} + i ];
    vec3 l = w.xyz - p;
    float d2 = dot( l, l );
    l /= sqrt( d2 );
    float a = max( 0.0, 0.88 * dot( n, l ) + 0.12 ), b = max( 0.0, 0.1 - 0.9 * dot( l, ltWays[ room * ${LIGHTS} + i ].xyz ) );
    sum += w.w * a * b / ( d2 + 0.6 * w.w + 0.25 );
    all += w.w;
    // The sky above the trees stands in each opening and lies on the floor before it.
    vec2 half2 = ltHalf[ room * ${LIGHTS} + i ];
    vec3 to = ltWays[ room * ${LIGHTS} + i ].xyz;
    float s = dot( p - w.xyz, to ) / 0.56;
    vec3 from = p - ( to * 0.56 - vec3( 0.0, 0.8285, 0.0 ) ) * s - w.xyz;
    vec2 off = vec2( abs( dot( from, vec3( to.z, 0.0, - to.x ) ) ), abs( from.y ) ) - half2;
    vec2 in2 = 1.0 - smoothstep( - vec2( 0.16 + 0.07 * s ), vec2( 0.05 + 0.13 * s ), off );
    float lit = w.w / max( 0.01, 4.0 * half2.x * half2.y );
    sky += step( 0.01, half2.x ) * step( 0.0, s ) * in2.x * in2.y * lit * max( 0.0, 0.1 + 0.9 * dot( n, vec3( 0.0, 0.8285, 0.0 ) - to * 0.56 ) ) / ( 1.0 + 0.1 * s * s );
  }
  // And what the lit floor and walls give back: more from below than from above.
  // Straight under a hole lies a pool of it.
  vec4 hole = ltHoles[ room ];
  vec3 o = p - hole.xyz;
  float down = dot( o, ltFalls );
  float off = length( o - ltFalls * down ) / max( 0.01, hole.w * ( 0.85 + 0.16 * down ) );
  float pool = step( 0.01, hole.w ) * step( 0.0, down ) * ( 1.0 - smoothstep( 0.35, 1.25, off ) ) * max( 0.0, 0.15 - 0.85 * dot( n, ltFalls ) );
  return vec4( sum, all * ( 0.028 - 0.012 * n.y ), pool, sky );
}
// The openings as they stand in black iron.
float ltGlints( int room, vec3 p, vec3 n, vec3 eye ) {
  vec3 r = reflect( normalize( p - eye ), n );
  float sum = 0.0;
  for ( int i = 0; i < ${LIGHTS}; i ++ ) {
    vec4 w = ltWins[ room * ${LIGHTS} + i ];
    vec3 l = w.xyz - p;
    sum += w.w * pow( max( 0.0, dot( r, normalize( l ) ) ), 9.0 ) / ( dot( l, l ) + 1.5 );
  }
  return sum;
}`;

const SURFACE = /* glsl */ `
  float ltDk = ltDarkness( vLtWorld );
  vec3 ltN = normalize( vLtNormal );
  ltOwnN = normalize( vHN );
  ltOwn = vHAt;
  float ltIn1 = step( vLtUv.x, - 100.0 );
  float ltShown = step( vLtUv.x, - 200.0 );
  if ( ltShown > 0.5 ) {
    // Set back to where the picture starts: it is drawn as what lies behind it on its own wall.
    vec3 r = vHAt - vHEye;
    ltOwn = vHEye + r * ( ( vHCard.y - dot( ltOwnN, vHEye ) ) / min( dot( ltOwnN, r ), - 1e-4 ) );
  }
  ltBroad = smoothstep( 0.02, 0.15, abs( dot( ltN, normalize( cameraPosition - vLtWorld ) ) ) );
  float ltMade = mod( floor( vHCard.x + 0.5 ), ${ROOM.toFixed(1)} );
  int ltRoomAt = int( floor( vHCard.x + 0.5 ) / ${ROOM.toFixed(1)} );
  {
    vec3 dx = dFdx( ltOwn ), dy = dFdy( ltOwn );
    vec3 across, along; vec2 q; float w = 0.19;
    bool lies = abs( ltOwnN.y ) > 0.5;
    bool upright = ltMade > 0.5;
    vec3 level = abs( ltOwnN.x ) > abs( ltOwnN.z ) ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
    if ( ltMade < 1.5 ) {
      // Outside: a foot of stones, and a roof of boards that run down it.
      bool foot = ltIn1 < 0.5 && ! lies && ltOwn.y < 0.3, above = ltIn1 < 0.5 && ltOwnN.y > 0.5 && ltOwn.y > 1.0;
      if ( foot ) { across = level; along = vec3( 0.0, 1.0, 0.0 ); w = 0.43; }
      else if ( above ) { across = vec3( 1.0, 0.0, 0.0 ); along = vec3( 0.0, 0.0, 1.0 ); w = 0.22; }
      else if ( lies && ltOwnN.y > 0.0 && ltIn1 > 0.5 ) { across = vec3( 1.0, 0.0, 0.0 ); along = vec3( 0.0, 0.0, 1.0 ); w = 0.21; }
      else if ( lies ) { across = vec3( 0.0, 0.0, 1.0 ); along = vec3( 1.0, 0.0, 0.0 ); w = 0.24; }
      else if ( upright ) { across = level; along = vec3( 0.0, 1.0, 0.0 ); w = 0.16; }
      else { across = vec3( 0.0, 1.0, 0.0 ); along = level; w = 0.2; }
      q = vec2( dot( ltOwn, across ), dot( ltOwn, along ) );
      vec2 a = vec2( dot( dx, across ), dot( dx, along ) ), b = vec2( dot( dy, across ), dot( dy, along ) );
      float gap, worn;
      vec3 t = ltBoards( q + 20.0, w, a, b, gap, worn );
      float stain = texture2D( ltDetail, q * 0.13 ).g;
      vec3 wood = diffuseColor.rgb;
      if ( upright ) {
        // Old paint: it has come off where hands, feet and damp were, and along the grain.
        float off = smoothstep( 0.5, 0.58, 0.5 * worn + 0.7 * stain + 0.25 * t.x - 0.36 + 0.34 * ( 1.0 - smoothstep( 0.1, 0.9, ltOwn.y ) ) );
        t.x = mix( 0.82 + 0.18 * t.x, t.x, off );
        t.yz *= mix( 0.5, 1.0, off );
        wood = mix( wood, vec3( 0.2, 0.125, 0.07 ), off );
      }
      if ( foot ) {
        float row = floor( ( ltOwn.y + 1.0 ) / 0.19 );
        vec2 s = vec2( q.x / 0.37 + 0.5 * row + 0.4 * ltH1( row ), ( ltOwn.y + 1.0 ) / 0.19 );
        float id = ltH1( floor( s.x ) * 7.0 + row * 31.0 );
        vec2 f = abs( fract( s ) - 0.5 );
        gap = smoothstep( 0.3, 0.52, length( pow( f, vec2( 2.6 ) ) * vec2( 2.0, 1.5 ) ) + 0.12 * stain );
        wood = mix( vec3( 0.17, 0.17, 0.15 ), vec3( 0.25, 0.225, 0.185 ), id );
        wood = mix( wood, vec3( 0.08, 0.11, 0.04 ), 0.6 * smoothstep( 0.45, 0.7, stain ) );
        t = vec3( 0.7 + 0.5 * id, 0.7 * ( fract( s.x ) - 0.5 ), - 0.7 * ( fract( s.y ) - 0.5 ) );
      }
      if ( above ) {
        // Moss, thickest in the joints and low down.
        float moss = smoothstep( 0.45, 0.75, stain + 0.25 * texture2D( ltDetail, q * 0.55 ).g + 0.3 * gap + 0.05 * abs( ltOwn.z ) - 0.2 );
        wood = mix( wood * 0.8, vec3( 0.07, 0.115, 0.03 ), moss );
        t = mix( t, vec3( 0.95, 0.0, 0.0 ), 0.7 * moss );
        gap *= 1.0 - 0.6 * moss;
      }
      diffuseColor.rgb = wood * t.x * mix( 0.72, 1.2, smoothstep( 0.25, 0.75, stain ) ) * ( 1.0 - 0.8 * gap );
      ltN = normalize( mat3( ltTurnOwn[ 0 ].xyz, ltTurnOwn[ 1 ].xyz, ltTurnOwn[ 2 ].xyz ) * ( ltOwnN + across * t.y + along * t.z ) );
    } else if ( ltMade < 2.5 ) {
      vec2 uv = ltShown > 0.5 ? abs( ltOwnN.z ) > 0.9 ? vec2( ltOwn.y, ltOwn.x ) : vec2( abs( ltOwnN.x ) > 0.5 ? ltOwn.y + ltRidge.y * abs( ltOwn.z ) : ltOwn.x, ltOwn.z ) : vec2( vLtUv.x + 150.5 * ltIn1, vLtUv.y );
      vec4 d = texture2D( ltDetail, vec2( uv.x * 1.25 + 0.125, uv.y * 0.5 ) );
      diffuseColor.rgb *= ( 0.35 + 1.3 * d.r );
      vec3 up = normalize( abs( ltOwnN.y ) > 0.7 ? vec3( 1.0, 0.0, 0.0 ) : vec3( 0.0, 1.0, 0.0 ) );
      ltN = normalize( ltN + 0.5 * ( d.b - 0.5 ) * ( mat3( ltTurnOwn[ 0 ].xyz, ltTurnOwn[ 1 ].xyz, ltTurnOwn[ 2 ].xyz ) * up ) );
    } else if ( ltMade > 4.5 ) {
      // Red and cream in threads' widths, woven: one dye over the other where they cross.
      vec2 uv = vec2( vLtUv.x + 150.5, vLtUv.y );
      vec2 f = fwidth( uv ) + 1e-5;
      vec2 k = abs( fract( uv / 0.11 ) - 0.5 ) * 0.11;
      vec2 wide = smoothstep( 0.015 - f * 0.75, 0.015 + f * 0.75, k );
      vec2 k2 = abs( fract( uv / 0.11 + 0.5 ) - 0.5 ) * 0.11;
      vec2 thin = smoothstep( 0.002 - f * 0.75, 0.002 + f * 0.75, k2 );
      vec3 red = vec3( 0.6, 0.115, 0.085 );
      diffuseColor.rgb *= mix( red, vec3( 1.0 ), 0.3 + 0.7 * wide.x ) * mix( red, vec3( 1.0 ), 0.3 + 0.7 * wide.y ) * ( 0.75 + 0.25 * thin.x ) * ( 0.75 + 0.25 * thin.y );
      vec2 weave = sin( uv * 2094.0 );
      float near = 1.0 - smoothstep( 0.0006, 0.0018, max( f.x, f.y ) );
      diffuseColor.rgb *= 1.0 + 0.14 * near * weave.x * weave.y;
      diffuseColor.rgb *= mix( 0.84, 1.1, texture2D( ltDetail, uv * 0.6 ).g );
    } else diffuseColor.rgb *= mix( 0.8, 1.15, texture2D( ltDetail, ( ltOwn.xz + ltOwn.yy ) * 0.37 ).g );
    if ( ltMade < 0.5 && ltOwnN.y > 0.5 && ltIn1 > 0.5 ) diffuseColor.rgb *= texture2D( ltRests, ( ltOwn.xz + ltRestsTo.xy ) * ltRestsTo.zw ).r;
    // Corners hold the dark. Not where the room only goes on: there is no corner.
    vec4 r = ltRooms[ ltRoomAt ];
    vec2 lo = ltOwn.xz - ( r.xy - r.zw ), hi = ( r.xy + r.zw ) - ltOwn.xz;
    vec4 to = mix( vec4( lo.x, hi.x, lo.y, hi.y ), vec4( 9.0 ), ltGoesOn );
    to += 9.0 * vec4( abs( ltOwnN.x ), abs( ltOwnN.x ), abs( ltOwnN.z ), abs( ltOwnN.z ) );
    vec4 c = 1.0 - 0.42 * exp( - 3.6 * max( to - 0.1, 0.0 ) );
    ltCave = c.x * c.y * c.z * c.w;
    float high = ltRidge.x - ltRidge.y * abs( ltOwn.z ) - ltOwn.y;
    if ( ltOwnN.y < 0.5 ) ltCave *= 1.0 - 0.45 * exp( - 4.0 * max( 0.0, ltOwn.y - 0.16 ) );
    if ( ltOwnN.y > - 0.5 ) ltCave *= 1.0 - 0.4 * exp( - 3.0 * max( 0.0, high ) );
    ltCave = mix( 1.0, ltCave, ltIn1 );
    if ( ltIn1 > 0.5 ) {
      vec3 sun = normalize( ltSunDir * mat3( ltTurnOwn[ 0 ].xyz, ltTurnOwn[ 1 ].xyz, ltTurnOwn[ 2 ].xyz ) );
      ltSunny = smoothstep( 0.0, 0.1, dot( ltOwnN, sun ) ) * ltFinds( ltRoomAt, ltOwn, sun );
    }
  }
  ltDyed = diffuseColor.rgb;
  diffuseColor.rgb *= 1.0 - 0.62 * ( 1.0 - ltDay ) * smoothstep( 0.3, 0.75, dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) );
  vec3 normal = normalize( ( viewMatrix * vec4( ltN, 0.0 ) ).xyz );
  vec3 nonPerturbedNormal = normal;`;

const LIGHT = /* glsl */ `
  if ( ltHouse > 0.5 ) {
    vec3 n = normalize( ltN * mat3( ltTurnOwn[ 0 ].xyz, ltTurnOwn[ 1 ].xyz, ltTurnOwn[ 2 ].xyz ) );
    vec4 come = ltComesIn( ltRoomAt, ltOwn, n );
    // By day the wood's green shade and the sky; what comes back off the boards is warm. At night the moon.
    vec3 day = come.x * vec3( 3.3, 4.0, 4.0 ) + ( come.y + 0.03 ) * vec3( 0.8, 0.72, 0.62 ) + come.z * vec3( 1.9, 1.75, 1.2 ) + come.w * vec3( 2.1, 2.6, 2.75 );
    vec3 night = come.x * vec3( 0.24, 0.5, 0.72 ) + come.y * vec3( 0.045, 0.08, 0.105 ) + come.z * vec3( 0.3, 0.6, 0.8 );
    outgoingLight = reflectedLight.directDiffuse * mix( 0.6, 1.0, ltCave ) + diffuseColor.rgb * mix( night, day, ltDay ) * ltCave;
    if ( abs( ltMade - 4.0 ) < 0.5 ) outgoingLight += ltGlints( ltRoomAt, ltOwn, n, vHEye ) * mix( vec3( 0.03, 0.06, 0.085 ), vec3( 1.1, 1.3, 1.3 ), ltDay ) * ( 0.6 + 0.8 * texture2D( ltDetail, ( ltOwn.xz + ltOwn.yy ) * 0.9 ).g );
    outgoingLight += ltShaft( ltHoles[ ltRoomAt ], vHEye, ltOwn ) * mix( vec3( 0.01, 0.024, 0.034 ), vec3( 0.085, 0.088, 0.055 ), ltDay );
  }
`;

/** One material for a building, all its rooms and what stands in them. */
export function houseMaterial(
  plan: BuildingPlan,
  rests: Rests,
): { material: Material; goesOn: Vector4 } {
  const lights = daylight(plan);
  const at = Array.from({ length: LIGHTS * ROOMS }, () => new Vector4(0, -50, 0, 0));
  const to = Array.from({ length: LIGHTS * ROOMS }, () => new Vector4(0, -1, 0, 0));
  const half = Array.from({ length: LIGHTS * ROOMS }, () => new Vector2());
  lights.forEach((ls, r) =>
    ls.forEach((l, i) => {
      at[r * LIGHTS + i]!.set(...l.at, l.area);
      to[r * LIGHTS + i]!.set(...l.to, 0);
      if (l.half) half[r * LIGHTS + i]!.set(...l.half);
    }),
  );
  const rooms = Array.from({ length: ROOMS }, (_, i) => {
    const r = plan.rooms[i];
    return r ? new Vector4(r.x, r.z, r.hx, r.hz) : new Vector4();
  });
  const goesOn = new Vector4();
  const holes = Array.from({ length: ROOMS }, (_, i) => {
    const r = plan.rooms[i];
    const h =
      r && plan.roof.holes?.find((q) => Math.abs(q.x - r.x) < r.hx && Math.abs(q.z - r.z) < r.hz);
    return h ? new Vector4(h.x, underRoof(plan, h.z), h.z, (h.hx + h.hz) / 2) : new Vector4();
  });
  const slope = underRoof(plan, 0) - underRoof(plan, 1);
  const material = trialMaterial(
    { lay: 'uv', detail: grainDetail(), house: true, color: new Color('#ffffff') },
    {
      key: 'house',
      vertexPars: `attribute vec2 aCard; varying vec3 vHAt; varying vec3 vHN; varying vec3 vHEye; varying vec2 vHCard; varying vec4 ltTurnOwn[ 3 ];`,
      vertexMain: `vHAt = position; vHN = normal; vHCard = aCard;
#ifdef USE_INSTANCING
  mat4 ltTo = modelMatrix * instanceMatrix;
#else
  mat4 ltTo = modelMatrix;
#endif
  for ( int i = 0; i < 3; i ++ ) ltTurnOwn[ i ] = vec4( normalize( ltTo[ i ].xyz ), 0.0 );
  vHEye = ( cameraPosition - ltTo[ 3 ].xyz ) * mat3( ltTo );\n`,
      pars: `varying vec4 ltTurnOwn[ 3 ];\n${PARS}`,
      surface: SURFACE,
      light: LIGHT,
      uniforms: {
        ltWins: { value: at },
        ltWays: { value: to },
        ltHalf: { value: half },
        ltRests: { value: rests.map },
        ltRestsTo: { value: rests.to },
        ltRooms: { value: rooms },
        ltHoles: { value: holes },
        ltGoesOn: { value: goesOn },
        ltRidge: { value: new Vector2(underRoof(plan, 0), slope) },
      },
    },
  );
  return { material, goesOn };
}
