import { BufferAttribute, BufferGeometry, Color, Mesh } from 'three';
import {
  clearing,
  closing,
  CAMP,
  CAMPSITE,
  dragOffset,
  groundHeight,
  rough,
  smooth,
  TOWER,
  trailDistance,
  worn,
} from './layout';
import { type Extra, trialMaterial } from './material';
import { FOOT } from './sky';
import { pastEdge } from './steer';
import type { Painted } from './textures';

/** Grid lines: fine where the player walks, coarse at the far edge. */
function lines(from: number, to: number, fineFrom: number, fineTo: number, fine: number): number[] {
  const out: number[] = [];
  let v = from;
  while (v < to) {
    out.push(v);
    const off = Math.max(fineFrom - v, v - fineTo, 0);
    v += fine + Math.min(4, off * 0.11);
  }
  out.push(to);
  return out;
}

const PARS = /* glsl */ `
varying vec4 vSplat; varying vec2 vDrag; varying float vWet;
uniform sampler2D ltLitter; uniform sampler2D ltTurf;
uniform vec3 ltEarthA; uniform vec3 ltEarthB; uniform vec3 ltLeafA; uniform vec3 ltLeafB;
uniform vec3 ltGreenA; uniform vec3 ltGreenB; uniform vec3 ltGreenC; uniform vec3 ltBladeA; uniform vec3 ltBladeB;
uniform vec3 ltWho; uniform vec3 ltHearth;`;

/**
 * The camp's fire on the earth. It throws the player's shadow away from itself, worked out from
 * where the two are, without a shadow map: once the sun is low that is the one shadow there. And
 * the earth round it dims a little as the day goes, or the camp would grow brighter towards night.
 */
const FIRELIT = /* glsl */ `
  vec2 ltFromHearth = vLtWorld.xz - ltHearth.xz;
  float ltFromFire = max( length( ltFromHearth ), 1e-3 );
  float ltDusky = ( 1.0 - smoothstep( 0.25, 0.6, ltDay ) ) * ( 1.0 - smoothstep( 3.0, 7.0, ltFromFire ) );
  if ( ltDusky > 0.0 ) {
    vec2 ltBody = ltWho.xz - ltHearth.xz;
    // How far behind the player, seen from the fire, and how far to the side of them.
    float ltPast = ltFromFire - dot( ltBody, ltFromHearth ) / ltFromFire;
    float ltBeside = abs( ltBody.x * ltFromHearth.y - ltBody.y * ltFromHearth.x ) / ltFromFire;
    float ltBlur = 0.06 + 0.1 * max( ltPast, 0.0 );
    float ltHidden = ( 1.0 - smoothstep( 0.19 - ltBlur, 0.19 + ltBlur, ltBeside ) ) * smoothstep( - 0.1, 0.1, ltPast )
      * ( 1.0 - smoothstep( 1.0, 4.0, ltPast ) ) * step( 0.0, dot( ltBody, ltFromHearth ) ) * step( abs( ltWho.y - ltHearth.y ), 3.0 );
    diffuseColor.rgb *= 1.0 - ltDusky * ( mix( 0.3, 0.14, smoothstep( 0.0, 0.25, ltDay ) ) + 0.45 * ltHidden );
  }
`;

/** Three painted floors, each winning where its own high points stand above the others'. */
const SURFACE = /* glsl */ `
  float ltDk = ltDarkness( vLtWorld );
  vec2 gp = vLtWorld.xz;
  vec2 gq = mat2( 0.8, 0.6, -0.6, 0.8 ) * gp;
  vec4 earth = texture2D( ltDetail, gp * 0.42 );
  vec4 leaves = texture2D( ltLitter, gq * 0.85 );
  // Far off its small tiles would show as a grid: there the leaves are painted by the patch.
  float ltOut = clamp( - vWet, 0.0, 1.0 );
  float strewn = ltOut * smoothstep( 12.0, 26.0, distance( vLtWorld, cameraPosition ) );
  leaves.rg = mix( leaves.rg, texture2D( ltDetail, gp * 0.11 ).rg * 0.7 + texture2D( ltDetail, gq * 0.037 ).gr * 0.3, strewn );
  vec4 turf = texture2D( ltTurf, gp * 1.05 );
  float broad = texture2D( ltDetail, gq * 0.045 ).g;
  float edge = ( earth.g - 0.4 ) * 0.5 - ( turf.g - 0.5 ) * 0.55;
  float w0 = smoothstep( 0.36, 0.64, vSplat.x + edge );
  float w1 = ( 1.0 - w0 ) * smoothstep( 0.42, 0.62, vSplat.y + ( leaves.g - 0.5 ) * 0.5 );
  float w2 = 1.0 - w0 - w1;
  vec3 dirt = mix( ltEarthB, ltEarthA, smoothstep( 0.2, 0.66, earth.r ) ) * ( 0.82 + 0.4 * broad );
  vec3 fallen = mix( ltLeafB, ltLeafA, smoothstep( 0.15, 0.85, leaves.r ) );
  // Underfoot the thatch is quiet, clumped in light and dark: every stem picked out is a scribble.
  float thatch = smoothstep( 0.2, 0.75, turf.r );
  thatch = mix( 0.1 + 0.8 * texture2D( ltDetail, gq * 0.31 ).g, thatch, 0.2 );
  vec3 green = mix( ltGreenB, ltGreenA, thatch );
  green = mix( green, ltGreenC * ( 0.55 + 0.75 * thatch ), vSplat.z );
  // Where the blades end the ground takes their colour, tuft by tuft, so none are missed.
  float ltBlades = smoothstep( 8.0, 24.0, distance( vLtWorld, cameraPosition ) ) * ( 1.0 - 0.5 * ltDk );
  float tufty = texture2D( ltTurf, gq * 0.37 ).r * 0.6 + texture2D( ltDetail, gp * 0.16 ).g * 0.5;
  green = mix( green, mix( ltBladeB, ltBladeA, smoothstep( 0.2, 0.72, tufty ) ), 0.8 * ltBlades );
  // Grass thins to a mown-looking lip, then dark damp soil, then the trail.
  float lip = w0 * ( 1.0 - smoothstep( 0.5, 0.95, vSplat.x ) );
  diffuseColor.rgb = ( dirt * ( 1.0 - 0.45 * lip ) * w0 + fallen * w1 + green * w2 ) * vSplat.w;
  // Two heels dragged through the dirt: damp furrows with a pale crumbled lip, and scuffs between.
  float dv = abs( vDrag.x + ( texture2D( ltDetail, gq * 0.13 ).g - 0.5 ) * 0.2 + ( earth.g - 0.5 ) * 0.08 );
  float df = abs( dv - 0.13 );
  // Far to either side the sign flips between vertices: the unsigned distance keeps that out.
  float dk = w0 * ( 1.0 - smoothstep( 0.5, 0.7, vDrag.y ) ) * smoothstep( 0.3, 0.62, texture2D( ltDetail, gq * 0.21 ).r + 0.1 );
  float furrow = dk * ( 1.0 - smoothstep( 0.012, 0.07, df ) );
  float rim = dk * smoothstep( 0.05, 0.07, df ) * ( 1.0 - smoothstep( 0.075, 0.12, df ) );
  float scuff = dk * ( 1.0 - smoothstep( 0.1, 0.24, dv ) );
  diffuseColor.rgb *= ( 1.0 - 0.5 * furrow ) * ( 1.0 - 0.16 * scuff ) * ( 1.0 + 0.2 * rim );
  // Moss in cushions between the tufts, plain and soft where the turf is all blades.
  float mossy = texture2D( ltDetail, gq * 0.19 ).g;
  float cushion = w2 * smoothstep( 0.5, 0.58, mossy + 0.25 * ( turf.g - 0.5 ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.13, 0.2, 0.035 ) * ( 0.7 + 0.6 * turf.g ) * vSplat.w, 0.8 * cushion * ( 1.0 - 0.7 * ltBlades ) );
  // Under the trees nobody walks among no sun gets through: dark, cool, lighter only in pools.
  diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.34, 0.52, 0.4 ) * ( 0.75 + 0.5 * broad ), ltOut );
  // Earth that has not dried since the last rain.
  float wet = w0 * ( max( vWet, 0.0 ) + ( earth.g - 0.4 ) * 0.35 );
  diffuseColor.rgb *= 1.0 - 0.4 * smoothstep( 0.3, 0.6, wet );
  vec2 slope = ( earth.ba - 0.5 ) * 1.1 * w0 + ( leaves.ba - 0.5 ) * 1.3 * w1 + ( turf.ba - 0.5 ) * ( 0.5 - 0.3 * cushion ) * w2;
  float ltFar = 1.0 - smoothstep( 14.0, 40.0, distance( vLtWorld, cameraPosition ) );
  vec3 ltN = normalize( normalize( vLtNormal ) + vec3( slope.x, 0.0, slope.y ) * ltFar );
  vec3 normal = normalize( ( viewMatrix * vec4( ltN, 0.0 ) ).xyz );
  vec3 nonPerturbedNormal = normal;${FIRELIT}`;

const xs = lines(-95, 95, -13, 15, 0.56);
const zs = lines(-130, 60, -50, 16, 0.7);

/** The cell of `at` that holds `v`. */
const cellOf = (at: readonly number[], v: number): number => {
  let [lo, hi] = [0, at.length - 2];
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (at[mid]! <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
};

/** The ground at a corner of its mesh, worked out once: everything that stands asks for it. */
const corners = new Float32Array(xs.length * zs.length).fill(NaN);
function corner(i: number, j: number): number {
  const k = j * xs.length + i;
  if (Number.isNaN(corners[k])) corners[k] = groundHeight(xs[i]!, zs[j]!);
  return corners[k]!;
}

/**
 * The ground as it is drawn: on its triangles, not the smooth `groundHeight` they stand for.
 * Between their corners the two differ by centimetres, enough to bury a sole or cut a shadow.
 */
export function drawnHeight(x: number, z: number): number {
  const [i, j] = [cellOf(xs, x), cellOf(zs, z)];
  const [x0, x1, z0, z1] = [xs[i]!, xs[i + 1]!, zs[j]!, zs[j + 1]!];
  const u = Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  const v = Math.min(1, Math.max(0, (z - z0) / (z1 - z0)));
  const [b, c] = [corner(i + 1, j), corner(i, j + 1)];
  // Each cell is two triangles, split from (x1, z0) to (x0, z1).
  if (u + v <= 1) {
    const a = corner(i, j);
    return a + (b - a) * u + (c - a) * v;
  }
  const d = corner(i + 1, j + 1);
  return d + (c - d) * (1 - u) + (b - d) * (1 - v);
}

/** The ground's mesh, with what its paint needs at each corner. */
export function groundMesh(): BufferGeometry {
  const n = xs.length * zs.length;
  const pos = new Float32Array(n * 3);
  const splat = new Float32Array(n * 4);
  const drag = new Float32Array(n);
  const wet = new Float32Array(n);
  const color = new Float32Array(n * 3).fill(1);
  let k = 0;
  for (const z of zs)
    for (const x of xs) {
      const d = trailDistance(x, z);
      const camp = clearing(x, z, CAMP, 6);
      const site = clearing(x, z, CAMPSITE, 3);
      pos.set([x, groundHeight(x, z), z], k * 3);
      drag[k] = dragOffset(x, z);
      const patch = rough(x, z, 5.5);
      const litter =
        0.08 +
        0.42 * rough(x + 40, z, 3.4) +
        0.4 * smooth(2.4, 6, d) * smooth(-0.2, 0.7, patch) -
        camp * 0.25 +
        // Outside nobody treads the leaves in, and plants are few: a lawn under the trees looks mown.
        smooth(0, 8, pastEdge(x, z)) * (0.3 + 0.45 * rough(x - 25, z + 60, 9));
      // Broad painted variation, and darker ground tucked under the banks.
      const near = closing(x, z);
      // Where feet have hollowed the middle of the way, here and there along it.
      wet[k] =
        1.3 *
          smooth(0.16, 0.6, rough(x - 60, z * 0.6, 1.7)) *
          // Water lies on the level, not on the climb to the tower.
          smooth(0.09, 0.04, Math.abs(groundHeight(x, z + 0.7) - groundHeight(x, z - 0.7)) / 1.4) *
          smooth(0.75, 0.2, d) *
          smooth(0.15, 0.35, near) -
        // Under 0: past the closed edge of the wood, all of it from 9 m on.
        // But the way to the tower and its clearing lie open.
        smooth(-1, 9, pastEdge(x, z)) *
          smooth(5, 13, d) *
          (1 - clearing(x, z, { ...TOWER, r: 8 }, 8));
      // Away from the camp the earth is darker, damp and trodden less.
      const damp = 1 - 0.3 * smooth(0.1, 0.5, near) * (0.7 + 0.5 * rough(x + 9, z, 2.4));
      const foot = damp * (1 - 0.3 * Math.exp(-(((d + near - 1.55) / 0.5) ** 2)) * (1 - camp));
      splat.set(
        [
          worn(x, z, d),
          litter,
          smooth(-0.1, 0.8, rough(x - 11, z + 7, 7)) * (1 - 0.5 * site),
          foot * (0.94 + 0.12 * patch),
        ],
        k * 4,
      );
      k++;
    }
  const index: number[] = [];
  const w = xs.length;
  for (let j = 0; j < zs.length - 1; j++)
    for (let i = 0; i < w - 1; i++) {
      const o = j * w + i;
      index.push(o, o + w, o + 1, o + 1, o + w, o + w + 1);
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aSplat', new BufferAttribute(splat, 4));
  g.setAttribute('aDrag', new BufferAttribute(drag, 1));
  g.setAttribute('aWet', new BufferAttribute(wet, 1));
  g.setAttribute('color', new BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/**
 * Out there the ground sinks into shade between the trunks, and ends in the very tone the sky's far
 * woods have at their foot (`sky.ts`): no line between the two.
 */
const AFTER = /* glsl */ `
  {
    float d = distance( vLtWorld, cameraPosition );
    vec3 foot = ltHazeFar * mix( ${FOOT.night}, ${FOOT.day}, ltDay );
    // First into green shade, which swallows the lie of the land, and only then into the air.
    vec3 shade = foot * mix( vec3( 0.7 ), vec3( 0.36, 0.56, 0.38 ), ltDay );
    // In patches, as moss and leaves lie: one even tone would be a lawn. Out of what the floor has
    // read already: every pixel of ground pays for each read, near ones too.
    shade *= 0.45 + 1.1 * smoothstep( 0.25, 0.75, broad * 0.6 + mossy * 0.4 );
    outgoingLight = mix( outgoingLight, shade, ltOut * 0.65 * smoothstep( 6.0, 22.0, d ) );
    outgoingLight = mix( outgoingLight, foot, ltOut * smoothstep( 34.0, 70.0, d ) );
  }`;

export interface Ground {
  mesh: Mesh;
  /** Darkens the earth where something stands on it: `gap` is metres to the nearest thing. */
  press(gap: (x: number, z: number) => number): void;
}

export function createGround({ dirt, litter, turf }: Painted): Ground {
  const g = groundMesh();
  const u = (hex: string) => ({ value: new Color(hex) });
  const extra: Extra = {
    key: 'ground',
    vertexPars:
      '\nattribute vec4 aSplat; varying vec4 vSplat; attribute float aDrag; varying vec2 vDrag; attribute float aWet; varying float vWet;\n',
    vertexMain: 'vSplat = aSplat; vDrag = vec2( aDrag, abs( aDrag ) ); vWet = aWet;\n',
    pars: PARS,
    surface: SURFACE,
    after: AFTER,
    uniforms: {
      ltLitter: { value: litter },
      ltTurf: { value: turf },
      ltEarthA: u('#e9bd80'),
      ltEarthB: u('#a0744a'),
      ltLeafA: u('#8c8148'),
      ltLeafB: u('#46452a'),
      ltGreenA: u('#6c8a3e'),
      ltGreenB: u('#2c5230'),
      ltGreenC: u('#7d9048'),
      // The tips and the roots of the grass that stands on it.
      ltBladeA: u('#94aa4c'),
      ltBladeB: u('#3a5c35'),
    },
  };
  const mesh = new Mesh(g, trialMaterial({ detail: dirt, soft: 0.8 }, extra));
  mesh.name = 'look-trial-ground';
  mesh.receiveShadow = true;
  const press = (gap: (x: number, z: number) => number) => {
    const splat = g.getAttribute('aSplat');
    const at = g.getAttribute('position');
    for (let i = 0; i < splat.count; i++)
      splat.setW(i, splat.getW(i) * (1 - 0.42 * smooth(0.5, -0.1, gap(at.getX(i), at.getZ(i)))));
  };
  return { mesh, press };
}
