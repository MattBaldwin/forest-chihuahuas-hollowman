import { BufferAttribute, BufferGeometry, Color, Mesh, type Texture } from 'three';
import {
  clearing,
  CAMP,
  CAMPSITE,
  dragOffset,
  groundHeight,
  rough,
  smooth,
  trailDistance,
  worn,
} from './layout';
import { type Extra, trialMaterial } from './material';
import { dirtDetail, litterDetail, turfDetail } from './textures';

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
varying vec4 vSplat; varying vec2 vDrag;
uniform sampler2D ltLitter; uniform sampler2D ltTurf;
uniform vec3 ltEarthA; uniform vec3 ltEarthB; uniform vec3 ltLeafA; uniform vec3 ltLeafB;
uniform vec3 ltGreenA; uniform vec3 ltGreenB; uniform vec3 ltGreenC;`;

/** Three painted floors, each winning where its own high points stand above the others'. */
const SURFACE = /* glsl */ `
  float ltDk = ltDarkness( vLtWorld );
  vec2 gp = vLtWorld.xz;
  vec2 gq = mat2( 0.8, 0.6, -0.6, 0.8 ) * gp;
  vec4 earth = texture2D( ltDetail, gp * 0.42 );
  vec4 leaves = texture2D( ltLitter, gq * 0.85 );
  vec4 turf = texture2D( ltTurf, gp * 1.05 );
  float broad = texture2D( ltDetail, gq * 0.045 ).g;
  float edge = ( earth.g - 0.4 ) * 0.5 - ( turf.g - 0.5 ) * 0.55;
  float w0 = smoothstep( 0.36, 0.64, vSplat.x + edge );
  float w1 = ( 1.0 - w0 ) * smoothstep( 0.42, 0.62, vSplat.y + ( leaves.g - 0.5 ) * 0.5 );
  float w2 = 1.0 - w0 - w1;
  vec3 dirt = mix( ltEarthB, ltEarthA, smoothstep( 0.2, 0.66, earth.r ) ) * ( 0.82 + 0.4 * broad );
  vec3 fallen = mix( ltLeafB, ltLeafA, smoothstep( 0.15, 0.85, leaves.r ) );
  vec3 green = mix( ltGreenB, ltGreenA, smoothstep( 0.2, 0.75, turf.r ) );
  green = mix( green, ltGreenC * ( 0.5 + turf.r ), vSplat.z );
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
  vec2 slope = ( earth.ba - 0.5 ) * 1.1 * w0 + ( leaves.ba - 0.5 ) * 1.3 * w1 + ( turf.ba - 0.5 ) * 0.9 * w2;
  float ltFar = 1.0 - smoothstep( 14.0, 40.0, distance( vLtWorld, cameraPosition ) );
  vec3 ltN = normalize( normalize( vLtNormal ) + vec3( slope.x, 0.0, slope.y ) * ltFar );
  vec3 normal = normalize( ( viewMatrix * vec4( ltN, 0.0 ) ).xyz );
  vec3 nonPerturbedNormal = normal;`;

export function createGround(): { mesh: Mesh; textures: Texture[] } {
  const xs = lines(-95, 95, -13, 15, 0.56);
  const zs = lines(-130, 60, -50, 16, 0.7);
  const n = xs.length * zs.length;
  const pos = new Float32Array(n * 3);
  const splat = new Float32Array(n * 4);
  const drag = new Float32Array(n);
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
        0.32 +
        0.42 * rough(x + 40, z, 3.4) +
        0.4 * smooth(2.4, 6, d) * smooth(-0.2, 0.7, patch) -
        camp * 0.25;
      // Broad painted variation, and darker ground tucked under the banks.
      const foot = 1 - 0.3 * Math.exp(-(((d - 1.55) / 0.5) ** 2)) * (1 - camp);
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
  g.setAttribute('color', new BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const textures = [dirtDetail(), litterDetail(), turfDetail()];
  const u = (hex: string) => ({ value: new Color(hex) });
  const extra: Extra = {
    key: 'ground',
    vertexPars:
      '\nattribute vec4 aSplat; varying vec4 vSplat; attribute float aDrag; varying vec2 vDrag;\n',
    vertexMain: 'vSplat = aSplat; vDrag = vec2( aDrag, abs( aDrag ) );\n',
    pars: PARS,
    surface: SURFACE,
    uniforms: {
      ltLitter: { value: textures[1]! },
      ltTurf: { value: textures[2]! },
      ltEarthA: u('#e9bd80'),
      ltEarthB: u('#a0744a'),
      ltLeafA: u('#c98a45'),
      ltLeafB: u('#5b3a22'),
      ltGreenA: u('#69743c'),
      ltGreenB: u('#2b4a2b'),
      ltGreenC: u('#837d42'),
    },
  };
  const mesh = new Mesh(g, trialMaterial({ detail: textures[0]! }, extra));
  mesh.name = 'look-trial-ground';
  mesh.receiveShadow = true;
  return { mesh, textures };
}
