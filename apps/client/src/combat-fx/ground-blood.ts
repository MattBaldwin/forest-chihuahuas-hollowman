/**
 * Blood on the ground (#310): its shapes and its surface.
 *
 * Two things went wrong with a plain lit decal. Its colour was the light's: blue moonlight on a
 * wet, white-ish sheen is violet, on dark red it is black, and a torch washes it out to pink. And
 * an outline drawn into a texture is either soft (airbrushed) or a cut-out, depending on how large
 * it lies on the screen.
 *
 * So the light decides only how bright the blood is, never its hue, up to a ceiling; and the
 * texture holds how far a point is from the edge, not the edge. The shader draws that a few pixels
 * wide at any size, and lets the ground break it up: soil and blades show through at the rim, in
 * another place for every drop.
 */
import {
  type BufferGeometry,
  Color,
  DataTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { lcg, smooth, valueNoise } from './fx-textures';

/** The shapes, each a quarter of the texture. All but the pool point along the decal's +z. */
export const BLOOD_SHAPES = ['POOL', 'SPLASH', 'DROPS', 'STREAKS'] as const;
export type BloodShape = (typeof BLOOD_SHAPES)[number];

/** Where in the texture a shape's quarter starts. */
export function shapeCell(shape: BloodShape): readonly [number, number] {
  const i = BLOOD_SHAPES.indexOf(shape);
  return [(i % 2) / 2, Math.floor(i / 2) / 2];
}

/** How steeply the stored distance runs: 0.5 is the edge, a quarter's side is 1 long. */
const STEEP = 4;
/** The pool's mean reach from the middle, of the quad's side. */
export const POOL_REACH = 0.33;

interface Blot {
  x: number;
  y: number;
  r: number;
  /** Half its length beyond the round part, along its own way: `slant` (rad) off +y. */
  long: number;
  slant: number;
  /** Where its uneven outline starts: no two alike. */
  turn: number;
}

/** How far inside a blot's outline (u, v) lies, of the quarter's side; negative outside. */
function within(b: Blot, u: number, v: number): number {
  const cos = Math.cos(b.slant);
  const sin = Math.sin(b.slant);
  const across = (u - b.x) * cos - (v - b.y) * sin;
  const along = (u - b.x) * sin + (v - b.y) * cos;
  if (b.long > 0.02) {
    // A streak: it starts as a drop, thins out along the way and sways a little, in beads.
    const t = Math.min(1, Math.max(-1, along / (b.long + b.r)));
    const sway = b.r * 0.35 * Math.sin(b.turn + t * 2.6);
    const wide = b.r * (0.78 - 0.4 * t) * (0.8 + 0.34 * Math.sin(b.turn * 5 + t * 9));
    return wide - Math.hypot(across - sway, Math.max(0, Math.abs(along) - b.long));
  }
  const out = Math.hypot(across, Math.max(0, Math.abs(along) - b.long));
  const a = Math.atan2(across, along);
  const lobes =
    0.13 * Math.sin(2 * a + b.turn) +
    0.09 * Math.sin(3 * a + b.turn * 2.3) +
    0.07 * Math.sin(5 * a + b.turn * 3.7) +
    0.045 * Math.sin(9 * a + b.turn * 5.1);
  // (The outline is lobed, the middle is not.)
  return b.r * (1 + lobes * Math.min(1, out / b.r) ** 2) - out;
}

/** Drops of strongly varied sizes, thick on the ground near `y` 0.2 and thinning out along +y. */
function drops(rand: () => number, count: number, largest: number, long: number): Blot[] {
  const out: Blot[] = [];
  for (let tries = 0; out.length < count && tries < 900; tries++) {
    const r = largest * (0.12 + 0.88 * (1 - out.length / count) ** 3.4);
    const l = long * r * (0.4 + rand());
    const far = rand() ** 1.7;
    const y = 0.16 + far * 0.7;
    const x = 0.5 + (rand() - 0.5) * (0.34 + 0.4 * far);
    const inside = Math.min(x - r, 1 - x - r, y - r - l, 1 - y - r - l) > 0.05;
    const free = out.every((o) => Math.hypot(o.x - x, o.y - y) > (o.r + r) * (0.75 + 0.7 * rand()));
    const slant = (rand() - 0.5) * (long > 1 ? 0.35 : 2.4);
    if (inside && free) out.push({ x, y, r, long: l, slant, turn: rand() * 6.3 });
  }
  return out;
}

/**
 * The four shapes: slope of the wet surface in red and green, how thick it stands in blue, and the
 * distance to the edge in alpha (0.5 on it).
 */
export function bloodTexture(size = 512, seed = 40): DataTexture {
  const cell = size / 2;
  const edge = new Float32Array(size * size);
  const thick = new Float32Array(size * size);
  BLOOD_SHAPES.forEach((shape, index) => {
    const rand = lcg(seed + index * 977);
    const wide = valueNoise(cell, 5, rand);
    const mid = valueNoise(cell, 11, rand);
    const fine = valueNoise(cell, 29, rand);
    const blots: Blot[] =
      shape === 'POOL'
        ? [{ x: 0.5, y: 0.5, r: POOL_REACH, long: 0, slant: 0, turn: 1 }]
        : shape === 'SPLASH'
          ? [
              { x: 0.5, y: 0.4, r: 0.17, long: 0, slant: 0, turn: 2 },
              ...drops(rand, 22, 0.065, 0.3),
            ]
          : shape === 'DROPS'
            ? drops(rand, 30, 0.085, 0.3)
            : [...drops(rand, 7, 0.034, 6), ...drops(rand, 12, 0.03, 0.3)];
    const wander = shape === 'POOL' ? 0.08 : shape === 'SPLASH' ? 0.16 : 0.05;
    const ox = (index % 2) * cell;
    const oy = Math.floor(index / 2) * cell;
    for (let y = 0; y < cell; y++)
      for (let x = 0; x < cell; x++) {
        const u = (x + 0.5) / cell;
        const v = (y + 0.5) / cell;
        const uneven =
          (0.6 * (wide(x, y) - 0.5) + 0.3 * (mid(x, y) - 0.5) + 0.1 * (fine(x, y) - 0.5)) * wander;
        let d = -1;
        let deep = 0;
        for (const b of blots) {
          // Too far off to matter (this runs a few million times at load).
          if (Math.max(Math.abs(u - b.x), Math.abs(v - b.y)) > b.r * 1.3 + b.long + 0.12) continue;
          const own = within(b, u, v) + uneven * Math.min(1, b.r * 8);
          if (own > d) {
            d = own;
            deep = own / b.r;
          }
        }
        // Nothing reaches the quarter's border, whatever the noise says.
        d = Math.min(d, Math.min(u, v, 1 - u, 1 - v) - 0.03);
        const i = (oy + y) * size + ox + x;
        edge[i] = Math.min(1, Math.max(0, 0.5 + d * STEEP));
        thick[i] = d > 0 ? smooth(0, 0.75, deep) : 0;
      }
  });
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => {
    const h = edge[((y + size) % size) * size + ((x + size) % size)]!;
    // The wet surface rises within a finger's breadth of the edge and is flat on top.
    return smooth(0.45, 0.72, h);
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const sx = (at(x + 1, y) - at(x - 1, y)) * 2;
      const sy = (at(x, y + 1) - at(x, y - 1)) * 2;
      const len = Math.sqrt(sx * sx + sy * sy + 1);
      const i = y * size + x;
      data[i * 4] = Math.round((-sx / len) * 127.5 + 127.5);
      data[i * 4 + 1] = Math.round((-sy / len) * 127.5 + 127.5);
      data[i * 4 + 2] = Math.round(thick[i]! * 255);
      data[i * 4 + 3] = Math.round(edge[i]! * 255);
    }
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.generateMipmaps = true;
  t.minFilter = LinearMipmapLinearFilter;
  t.magFilter = LinearFilter;
  t.anisotropy = 4;
  t.colorSpace = NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Of the light that falls on it, the blood's brightness: rises with it, and levels off here. */
const BRIGHTEST = 1.3;
/** What a thick middle and the drying rim give back, against the thin part between. */
const MIDDLE = 0.75;
const RIM = 0.85;
/** The wet glint: no brighter than this, and tinted, so that it never turns to milk. */
const GLINT = 0.1;
const GLINT_TINT = [1, 0.3, 0.2] as const;
/** Mostly the red in the light, as for any red thing: moonlight has little, so blood is dark by it. */
const LIGHT_WEIGHTS = [0.72, 0.23, 0.05] as const;

/** What the shader makes of `light` falling on blood of `blood` colour (thin part), for tests. */
export function groundBloodLit(blood: Color, light: Color, out = new Color()): Color {
  const [r, g, b] = LIGHT_WEIGHTS;
  const grey = light.r * r + light.g * g + light.b * b;
  return out.copy(blood).multiplyScalar((BRIGHTEST * grey) / (BRIGHTEST + grey));
}

const vec = (v: readonly number[]) => `vec3( ${v.map((n) => n.toFixed(3)).join(', ')} )`;

const SHAPED = /* glsl */ `
  vec4 blot = texture2D( map, vMapUv );
  float soil = bloodNoise( vBloodAt * 34.0 ) * 0.6 + bloodNoise( vBloodAt.yx * vec2( 120.0, 71.0 ) ) * 0.4;
  float thickness = blot.b;
  // (Next to nothing of bright sand may show through the whole of it: it makes brown of red.)
  // Soil and blades stand out of the thin part, never out of the middle.
  float reach = blot.a + ( soil - 0.5 ) * 0.2 - smoothstep( 0.62, 0.8, soil ) * 0.3 * ( 1.0 - thickness );
  float soft = max( fwidth( blot.a ) * 1.4, 0.03 );
  diffuseColor.a *= smoothstep( 0.5 - soft, 0.5 + soft, reach ) * 0.99;
  if ( diffuseColor.a < 0.004 ) discard;
  float rim = 1.0 - smoothstep( 0.5 + soft, 0.62 + soft, reach );
  vec3 bloodColor = vColor.rgb * mix( 1.0, ${MIDDLE.toFixed(3)}, thickness ) * mix( 1.0, ${RIM.toFixed(3)}, rim );
`;

const LIT = /* glsl */ `
  float bloodLight = dot( totalDiffuse, ${vec(LIGHT_WEIGHTS)} );
  float bloodGlint = dot( totalSpecular, ${vec(LIGHT_WEIGHTS)} );
  outgoingLight = bloodColor * ( ${BRIGHTEST.toFixed(3)} * bloodLight / ( ${BRIGHTEST.toFixed(3)} + bloodLight ) )
    + ${vec(GLINT_TINT)} * ( ${GLINT.toFixed(3)} * bloodGlint / ( ${GLINT.toFixed(3)} + bloodGlint ) );
  #include <opaque_fragment>
`;

/** The surface: white to the lights, so that what comes back is how much falls on it. */
export function groundBloodMaterial(texture: DataTexture): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    map: texture,
    normalMap: texture,
    transparent: true,
    depthWrite: false,
    roughness: 0.42,
    metalness: 0,
    // A flat pool at a grazing angle otherwise mirrors the pale fog and sky and reads as milk.
    envMapIntensity: 0.2,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  m.name = 'ground-blood';
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec2 bloodCell;\nattribute vec3 bloodBend;\nvarying vec2 vBloodAt;',
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vMapUv = bloodCell + vec2( uv.x, 1.0 - uv.y ) * 0.5;
        vNormalMapUv = vMapUv;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        // (In metres: the instance is as wide as the blood.)
        vec2 bloodSpan = position.xz * length( instanceMatrix[ 0 ].xyz );
        transformed.y += dot( bloodBend, vec3( bloodSpan * bloodSpan, bloodSpan.x * bloodSpan.y ) );`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vBloodAt = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vBloodAt;
        float bloodHash( vec2 p ) {
          vec3 q = fract( vec3( p.xyx ) * 0.1031 );
          q += dot( q, q.yzx + 33.33 );
          return fract( ( q.x + q.y ) * q.z );
        }
        float bloodNoise( vec2 p ) {
          vec2 i = floor( p );
          vec2 f = fract( p );
          f = f * f * ( 3.0 - 2.0 * f );
          return mix( mix( bloodHash( i ), bloodHash( i + vec2( 1.0, 0.0 ) ), f.x ),
            mix( bloodHash( i + vec2( 0.0, 1.0 ) ), bloodHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
        }`,
      )
      .replace('#include <map_fragment>', SHAPED)
      .replace('#include <color_fragment>', '')
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 wet = vec3( blot.rg * 2.0 - 1.0, 0.0 );
        wet.z = sqrt( saturate( 1.0 - dot( wet.xy, wet.xy ) ) );
        normal = normalize( tbn * wet );`,
      )
      .replace('#include <opaque_fragment>', LIT);
  };
  m.customProgramCacheKey = () => 'ground-blood';
  return m;
}

/** How the ground under each decal curves off its slope, along x², z² and xz (1/m). */
export function bendAttribute(geometry: BufferGeometry, capacity: number) {
  const bends = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  bends.setUsage(DynamicDrawUsage);
  geometry.setAttribute('bloodBend', bends);
  return bends;
}

/** Each decal's quarter of the texture. */
export function shapeAttribute(geometry: BufferGeometry, capacity: number) {
  const cells = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
  cells.setUsage(DynamicDrawUsage);
  geometry.setAttribute('bloodCell', cells);
  return cells;
}
