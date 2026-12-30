import { createRng } from '@fch/shared';
import {
  AdditiveBlending,
  BufferGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  Points,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector2,
  Vector3,
} from 'three';
import { barkMaps, stoneMaps } from '../../scenes/flora/textures';
import type { CampfireMaps, PbrMaps } from './campfire-maps';
import { mergeStatic } from '../look/merge-static';
import { PALETTE } from '../palette';

/** The coals of a fire that burnt out: their colour and brightness, and the charred logs' glow. */
const EMBERS = { coal: '#ff5a10', coalLevel: 2.8, logs: 0.9 } as const;

const EMBER_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uHeight;
  uniform float uLevel;
  uniform float uPixelRatio;
  attribute vec4 aSeed; // phase, speed, swirl radius, size
  varying float vLife;
  void main() {
    // Each ember loops: rises from the bed, swirls, cools and fades. All on the GPU, no CPU work.
    float life = fract(uTime * aSeed.y + aSeed.x);
    vLife = life;
    float h = life * uHeight * (0.6 + 0.4 * aSeed.y * 2.0);
    float a = aSeed.x * 6.2831 + uTime * (0.6 + aSeed.z * 1.5);
    vec3 p = position;
    p.x += cos(a) * aSeed.z * life * 0.6;
    p.z += sin(a) * aSeed.z * life * 0.6;
    p.y += h;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSeed.w * uPixelRatio * (1.0 - life * 0.6) * (0.6 + 0.4 * uLevel) / -mv.z;
  }
`;

const EMBER_FRAG = /* glsl */ `
  uniform vec3 uHot;
  uniform vec3 uCool;
  uniform float uLevel;
  varying float vLife;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;
    float soft = 1.0 - smoothstep(0.2, 1.0, d);
    float fade = smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.55, 1.0, vLife));
    vec3 col = mix(uHot, uCool, vLife);
    gl_FragColor = vec4(col * soft * fade * uLevel, 1.0);
  }
`;

/** Rising embers over a fire: one draw call, animated entirely in the vertex shader. */
export class Embers {
  readonly points: Points<BufferGeometry, ShaderMaterial>;

  constructor(count = 70, seed = 'embers') {
    const rng = createRng(seed);
    const pos = new Float32Array(count * 3);
    const seeds = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) {
      const a = rng.float(0, Math.PI * 2);
      const r = Math.sqrt(rng.float(0, 1)) * 0.28;
      pos.set([Math.cos(a) * r, 0.12, Math.sin(a) * r], i * 3);
      seeds.set(
        [rng.float(0, 1), rng.float(0.18, 0.5), rng.float(0.05, 0.5), rng.float(10, 22)],
        i * 4,
      );
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new Float32BufferAttribute(seeds, 4));
    const material = new ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uHeight: { value: 2.6 },
        uLevel: { value: 1 },
        uPixelRatio: { value: 1 },
        // HDR: embers pass the bloom threshold while hot and cool to a dull red.
        uHot: { value: new Color(PALETTE.flameCore).multiplyScalar(3.2) },
        uCool: { value: new Color(PALETTE.ember).multiplyScalar(0.9) },
      },
      vertexShader: EMBER_VERT,
      fragmentShader: EMBER_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    this.points = new Points(geo, material);
    this.points.frustumCulled = false;
  }

  /** `level` is the fire's output (flicker × strength); `pixelRatio` keeps sizes resolution-aware. */
  update(time: number, level: number, pixelRatio: number): void {
    const u = this.points.material.uniforms;
    u.uTime!.value = time;
    u.uLevel!.value = level;
    u.uPixelRatio!.value = pixelRatio;
    this.points.visible = level > 0.01;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

/**
 * How much geometry and shading the campfire spends. `FULL` wherever a GPU draws it. `LITE` is the
 * software-rasterizer tier (SwiftShader, llvmpipe: headless CI, no usable GPU), alongside
 * `SOFTWARE_LIGHT_BUDGET`. There every vertex and pixel is shaded on the CPU, and the full campfire
 * cost about a twentieth of the frame. `LITE` keeps the logs, stones, coals, flames and embers,
 * their colours and their animation, with:
 * - coarser tessellation;
 * - no normal maps (their per-pixel tangent frame was the costliest part of the logs and stones);
 * - no smoke column (large blended cards: a lot of pixels for a faint effect);
 * - no moon shadows from its small parts.
 * See ADR 0021.
 */
export type CampfireDetail = 'FULL' | 'LITE';

interface DetailSpec {
  log: { radial: number; height: number };
  stone: { width: number; height: number };
  coalDetail: number;
  /** The faint smoke column: large blended cards, so a lot of pixels for little effect. */
  smoke: boolean;
  normalMaps: boolean;
  castShadows: boolean;
}

const DETAIL: Readonly<Record<CampfireDetail, DetailSpec>> = {
  FULL: {
    log: { radial: 28, height: 10 },
    stone: { width: 28, height: 18 },
    coalDetail: 1,
    smoke: true,
    normalMaps: true,
    castShadows: true,
  },
  LITE: {
    log: { radial: 10, height: 4 },
    stone: { width: 12, height: 8 },
    coalDetail: 0,
    smoke: false,
    normalMaps: false,
    castShadows: false,
  },
};

/** Value noise and fBm shared by the flame and smoke shaders (static, no texture lookups). */
const NOISE_GLSL = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return v;
  }
`;

/**
 * Camera-facing cards (turned about the vertical only, so flames and smoke stay upright). Each
 * vertex carries its card's base point, size and seed; `aCorner` is the corner in the card
 * (x -0.5..0.5 across, y 0..1 up).
 */
const CARD_VERT = /* glsl */ `
  uniform float uLevel;
  uniform float uTime;
  attribute vec2 aCorner;
  attribute vec4 aCard; // base x, base y, base z (local), seed
  attribute vec2 aSize; // width, height
  varying vec2 vUv;
  varying float vSeed;
  varying float vDist;
  void main() {
    vec3 base = (modelMatrix * vec4(aCard.xyz, 1.0)).xyz;
    vec3 toCam = cameraPosition - base;
    toCam.y = 0.0;
    toCam = length(toCam) > 1e-4 ? normalize(toCam) : vec3(0.0, 0.0, 1.0);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), toCam));
    // Taller as the fire burns brighter (the light's flicker drives both).
    float h = aSize.y * (0.8 + 0.3 * uLevel);
    vec3 p = base + right * aCorner.x * aSize.x + vec3(0.0, aCorner.y * h, 0.0);
    vUv = vec2(aCorner.x + 0.5, aCorner.y);
    vSeed = aCard.w;
    vDist = distance(cameraPosition, p);
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uLevel;
  uniform vec3 uCore;
  uniform vec3 uMid;
  uniform vec3 uTip;
  varying vec2 vUv;
  varying float vSeed;
  ${NOISE_GLSL}
  void main() {
    // Clamped (#215): MSAA shades edge pixels with vUv extrapolated outside the card.
    vec2 uv = clamp(vUv, 0.0, 1.0);
    float t = uTime + vSeed * 7.3;
    // Domain-warped noise rising through the card: tongues that lick, bend and tear at the top.
    vec2 q = vec2(uv.x * 2.4 + vSeed, uv.y * 2.2 - t * 1.6);
    float n1 = fbm(q);
    float n2 = fbm(q * 2.1 + vec2(n1 * 1.6, -t * 1.1));
    float x = (uv.x - 0.5) * 2.0 + (n1 - 0.5) * 0.9 * uv.y;
    float taper = mix(0.95, 0.12, pow(uv.y, 0.85));
    float body = 1.0 - smoothstep(taper * 0.35, taper, abs(x));
    float tear = smoothstep(0.0, 0.45, n2 + 0.62 - uv.y * 1.15);
    // Soft into the coals at the bottom: no hard edge where the card meets the bed.
    float foot = smoothstep(0.0, 0.16, uv.y);
    float a = body * tear * foot;
    vec3 col = mix(uTip, uMid, smoothstep(0.05, 0.55, a));
    col = mix(col, uCore, smoothstep(0.5, 0.95, a) * (1.0 - uv.y * 0.7));
    // Eight cards overlap additively: scaled so the stack keeps its orange instead of clipping white.
    gl_FragColor = vec4(col * a * uLevel * 0.6, 1.0);
  }
`;

const SMOKE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uLevel;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying float vSeed;
  varying float vDist;
  ${NOISE_GLSL}
  void main() {
    // Clamped (#215): MSAA shades edge pixels with vUv extrapolated outside the card.
    vec2 uv = clamp(vUv, 0.0, 1.0);
    float t = uTime * 0.35 + vSeed;
    float n = fbm(vec2(uv.x * 2.0 + vSeed, uv.y * 1.6 - t));
    float x = (uv.x - 0.5) * 2.0 + (n - 0.5) * 0.8;
    float column = 1.0 - smoothstep(0.15, 0.95, abs(x));
    float ends = smoothstep(0.0, 0.25, uv.y) * (1.0 - smoothstep(0.55, 1.0, uv.y));
    float a = column * ends * smoothstep(0.25, 0.75, n) * 0.22 * clamp(uLevel, 0.0, 1.2);
    // Lit warm from the fire below, grey above; fades into the fog with distance.
    vec3 col = mix(uLow, uHigh, smoothstep(0.0, 0.6, uv.y));
    gl_FragColor = vec4(col, a * exp(-uFogDensity * vDist));
  }
`;

interface Card {
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  seed: number;
}

/** One geometry for a set of camera-facing cards (one draw call). */
function cardGeometry(cards: readonly Card[]): BufferGeometry {
  const corner: number[] = [];
  const card: number[] = [];
  const size: number[] = [];
  const index: number[] = [];
  cards.forEach((c, i) => {
    for (const [cx, cy] of [
      [-0.5, 0],
      [0.5, 0],
      [0.5, 1],
      [-0.5, 1],
    ] as const) {
      corner.push(cx, cy);
      card.push(c.x, c.y, c.z, c.seed);
      size.push(c.w, c.h);
    }
    const b = i * 4;
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const geo = new BufferGeometry();
  // `position` is unused by the shader (each card is placed from aCard) but three.js needs one.
  geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(cards.length * 12), 3));
  geo.setAttribute('aCorner', new Float32BufferAttribute(corner, 2));
  geo.setAttribute('aCard', new Float32BufferAttribute(card, 4));
  geo.setAttribute('aSize', new Float32BufferAttribute(size, 2));
  geo.setIndex(index);
  return geo;
}

/**
 * The logs' and the coals' surface share one program (Low had 42 for 40): one shader, `uCoal`
 * choosing which of the two it shades, each exactly as it did on its own. So that the program is
 * the same, the coals carry the maps the logs do, as textures that change nothing: white, and a
 * flat normal at no strength.
 */
interface FireUniforms {
  glow: { value: number };
  time: { value: number };
  level: { value: number };
  embers: { value: number };
}

function fireShader(
  m: MeshStandardMaterial,
  coal: boolean,
  u: FireUniforms,
  lite: boolean,
): MeshStandardMaterial {
  const ember = { value: new Color(PALETTE.ember).multiplyScalar(2.2) };
  const red = { value: new Color(EMBERS.coal).multiplyScalar(EMBERS.coalLevel) };
  const which = { value: coal ? 1 : 0 };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uCoal = which;
    shader.uniforms.uGlow = u.glow;
    shader.uniforms.uEmber = ember;
    shader.uniforms.uTime = u.time;
    shader.uniforms.uLevel = u.level;
    shader.uniforms.uEmbers = u.embers;
    shader.uniforms.uRed = red;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uCoal;\nuniform float uGlow;\nuniform vec3 uEmber;\nuniform float uTime;\nuniform float uLevel;\nuniform float uEmbers;\nuniform vec3 uRed;',
      )
      .replace(
        '#include <color_fragment>',
        // In place of three.js's own: vColor is not a colour here (how charred; a coal's glow and pace).
        `// Logs: vColor.r is how charred the bark is (0 bark, 1 burnt black at the fire's end).
        float charF = saturate(vColor.r);
        float crack = pow(1.0 - smoothstep(0.0, 0.1, dot(diffuseColor.rgb, vec3(0.333))), 4.0);
        if (uCoal > 0.5) {
          // Coals out: a crust of ash, over all of it once cold.
          float ash = (1.0 - smoothstep(0.0, 0.1, uLevel)) * (1.0 - 0.8 * uEmbers);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.075, 0.072, 0.07), ash);
        } else {
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.018, 0.016, 0.015), smoothstep(0.0, 0.7, charF));
        }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        if (uCoal > 0.5) {
          float breath = 0.55 + 0.45 * sin(uTime * (0.9 + vColor.g) + vColor.g * 40.0);
          // vColor.r varies per vertex: hot patches fade into a black crust across each chunk.
          totalEmissiveRadiance *= smoothstep(0.25, 1.0, vColor.r) * breath * uLevel;
          // Two slow waves out of step, so no coal pulses evenly and no two together.
          float t = uTime * (0.45 + 0.4 * vColor.g) + vColor.g * 40.0;
          float slow = 0.72 + 0.18 * sin(t) + 0.1 * sin(t * 1.73 + 2.0);
          totalEmissiveRadiance += uRed * smoothstep(0.1, 0.9, vColor.r) * slow * uEmbers;
        } else {
          totalEmissiveRadiance += uEmber * uGlow * pow(charF, 3.0) * (0.02 + 1.4 * crack);
        }`,
      );
  };
  m.customProgramCacheKey = () => (lite ? 'campfire-fire-lite' : 'campfire-fire');
  return m;
}

/** Bark logs, charred black towards the fire with embers glowing in the cracks. */
function logMaterial(u: FireUniforms, bark: PbrMaps, normalMaps: boolean): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    // The scanned bark is already dark; the procedural one is pale and is toned down.
    color: bark.roughnessMap ? '#ffffff' : '#8c7b69',
    roughness: bark.roughnessMap ? 1 : 0.92,
    map: bark.map,
    normalMap: normalMaps ? bark.normalMap : null,
    roughnessMap: bark.roughnessMap ?? null,
    vertexColors: true,
  });
  return fireShader(m, false, u, !normalMaps);
}

/**
 * Coals: dark chunks whose glow breathes, each at its own pace (vColor: brightness, phase). In a fire
 * that burnt out they still glow (`embers`), deep red and slower, going grey as they cool. The logs'
 * maps, as ones that change nothing (`fireShader`).
 */
function coalMaterial(u: FireUniforms, logs: MeshStandardMaterial): MeshStandardMaterial {
  const like = (t: Texture | null, r: number, g: number, b: number): DataTexture | null => {
    if (!t) return null;
    const plain = new DataTexture(new Uint8Array([r, g, b, 255]), 1, 1);
    plain.colorSpace = t.colorSpace;
    plain.needsUpdate = true;
    return plain;
  };
  const m = new MeshStandardMaterial({
    color: '#050302',
    roughness: 1,
    emissive: new Color('#ff7a22'),
    emissiveIntensity: 1.5,
    vertexColors: true,
    map: like(logs.map, 255, 255, 255),
    roughnessMap: like(logs.roughnessMap, 255, 255, 255),
    normalMap: like(logs.normalMap, 128, 128, 255),
    // A flat normal at no strength: the surface's own normal, exactly.
    normalScale: new Vector2(0, 0),
  });
  return fireShader(m, true, u, !logs.normalMap);
}

/**
 * The campfire: bark logs charred towards the fire, a ring of stones, a bed of ash and breathing
 * coals, layered flames on camera-facing cards, rising embers and a faint smoke column. The light
 * comes from `SceneLighting.addFire`; `update` takes its flicker level so the flames, coals and
 * the charred logs' glow all pulse with it. Logs, stones, ash and coals merge into one draw each;
 * flames, smoke and embers are one draw each and are animated on the GPU.
 */
export class CampfireView {
  readonly root = new Group();
  readonly embers: Embers;
  private readonly flames: ShaderMaterial;
  private readonly smoke: ShaderMaterial;
  private readonly time = { value: 0 };
  private readonly level = { value: 1 };
  private readonly glow = { value: 1 };
  private readonly embersLeft = { value: 0 };
  private readonly disposables: { dispose(): void }[] = [];

  /**
   * `maps`: the scanned bark and rock sets (`acquireCampfireMaps`), owned by the asset manager and
   * never disposed here. Without them the forest's procedural bark and stone maps stand in.
   * `detail`: `LITE` on a software rasterizer only (see `CampfireDetail`).
   */
  constructor(seed = 'campfire', maps?: CampfireMaps, detail: CampfireDetail = 'FULL') {
    const rng = createRng(seed);
    const spec = DETAIL[detail];
    const parts = new Group();
    const keep = new Set<Mesh | Points>();
    const centre = new Vector3();
    const v = new Vector3();
    const n = new Vector3();
    const m4 = new Matrix4();

    // Logs leaning in, tepee-fashion; how charred each vertex is depends on how near the flames
    // it sits (the vertex colour carries it through the merge).
    const fireUniforms = {
      glow: this.glow,
      time: this.time,
      level: this.level,
      embers: this.embersLeft,
    };
    const logs = logMaterial(fireUniforms, maps?.bark ?? barkMaps(), spec.normalMaps);
    for (let i = 0; i < 6; i++) {
      const len = rng.float(0.8, 1.0);
      const geo = new CylinderGeometry(0.068, 0.085, len, spec.log.radial, spec.log.height);
      const uv = geo.attributes.uv!;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * 2, uv.getY(k) * len * 2.2);
      const log = new Mesh(geo, logs);
      const a = (i / 6) * Math.PI * 2 + rng.float(-0.18, 0.18);
      log.position.set(Math.cos(a) * 0.2, 0.2, Math.sin(a) * 0.2);
      log.rotation.set(0, -a, 0);
      log.rotateZ(Math.PI / 2 - rng.float(0.5, 0.7));
      log.updateMatrix();
      m4.copy(log.matrix);
      const pos = geo.attributes.position!;
      const col = new Float32Array(pos.count * 3);
      for (let k = 0; k < pos.count; k++) {
        v.fromBufferAttribute(pos, k).applyMatrix4(m4);
        const r = Math.hypot(v.x - centre.x, v.z - centre.z);
        const c = 1 - smoothstep(0.12, 0.5, r);
        col.set([c, c, c], k * 3);
      }
      geo.setAttribute('color', new Float32BufferAttribute(col, 3));
      log.castShadow = spec.castShadows;
      log.receiveShadow = true;
      parts.add(log);
      this.disposables.push(geo);
    }

    const rock: PbrMaps = maps?.rock ?? stoneMaps();
    const stone = new MeshStandardMaterial({
      name: 'campfire-stone',
      color: rock.roughnessMap ? '#7c7873' : '#6b6a68',
      roughness: rock.roughnessMap ? 1 : 0.9,
      map: rock.map,
      normalMap: spec.normalMaps ? rock.normalMap : null,
      roughnessMap: rock.roughnessMap ?? null,
    });
    // Smooth, rounded field stones in three shapes: a sphere with broad lumps and a flattened
    // base. UVs are projected from above at the rock scan's real scale (about 0.8 m per tile), so
    // the grain is not crushed onto a small stone the way the sphere's own UVs would.
    const stoneGeos = Array.from({ length: 3 }, () => {
      const g = new SphereGeometry(0.13, spec.stone.width, spec.stone.height);
      const p = g.attributes.position!;
      const uvs = g.attributes.uv!;
      const lumps = Array.from({ length: 6 }, () => ({
        dir: new Vector3(rng.float(-1, 1), rng.float(-1, 1), rng.float(-1, 1)).normalize(),
        amp: rng.float(0.06, 0.18),
      }));
      const off = rng.float(0, 1);
      for (let k = 0; k < p.count; k++) {
        v.fromBufferAttribute(p, k);
        n.copy(v).normalize();
        let j = 1;
        for (const l of lumps) j += l.amp * (n.dot(l.dir) ** 2 - 0.33);
        v.multiplyScalar(j);
        if (v.y < -0.04) v.y = -0.04 + (v.y + 0.04) * 0.35; // sits flat side down
        p.setXYZ(k, v.x, v.y, v.z);
        uvs.setXY(k, off + v.x * 1.25 + v.y * 0.4, off + v.z * 1.25 - v.y * 0.4);
      }
      g.computeVertexNormals();
      smoothSeams(g);
      return g;
    });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + rng.float(-0.12, 0.12);
      const s = new Mesh(stoneGeos[i % 3]!, stone);
      s.position.set(Math.cos(a) * 0.7, 0.04, Math.sin(a) * 0.7);
      // Turned about the vertical only (plus a slight tilt), so they sit flat side down.
      s.rotation.set(rng.float(-0.15, 0.15), rng.float(0, Math.PI * 2), rng.float(-0.15, 0.15));
      s.scale.set(rng.float(0.85, 1.3), rng.float(0.6, 0.85), rng.float(0.85, 1.3));
      s.castShadow = spec.castShadows;
      s.receiveShadow = true;
      parts.add(s);
    }

    // A bed of pale ash, with the coals heaped on it.
    const ash = new MeshStandardMaterial({ color: '#211e1c', roughness: 1 });
    const ashGeo = new CircleGeometry(0.5, 28);
    ashGeo.rotateX(-Math.PI / 2);
    const ashBed = new Mesh(ashGeo, ash);
    ashBed.position.y = 0.012;
    ashBed.receiveShadow = true;
    parts.add(ashBed);
    const coals = coalMaterial(fireUniforms, logs);
    const coalGeo = new IcosahedronGeometry(1, spec.coalDetail);
    for (let i = 0; i < 44; i++) {
      const a = rng.float(0, Math.PI * 2);
      const r = Math.sqrt(rng.float(0, 1)) * 0.42;
      const g = coalGeo.clone();
      const bright = 1.15 - r / 0.5;
      const phase = rng.float(0, 1);
      const col = new Float32Array(g.attributes.position!.count * 3);
      for (let k = 0; k < col.length; k += 3) col.set([bright * rng.float(0.2, 1), phase, 0], k);
      g.setAttribute('color', new Float32BufferAttribute(col, 3));
      const c = new Mesh(g, coals);
      const size = rng.float(0.03, 0.075);
      c.position.set(Math.cos(a) * r, 0.02 + size * 0.4, Math.sin(a) * r);
      c.rotation.set(rng.float(0, 3), rng.float(0, 3), rng.float(0, 3));
      c.scale.set(size, size * rng.float(0.6, 0.9), size);
      parts.add(c);
      this.disposables.push(g);
    }

    // Flames: a wide outer layer of tongues and a hot core, on camera-facing cards (one draw).
    const flameCards: Card[] = [];
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + rng.float(-0.3, 0.3);
      const r = rng.float(0.04, 0.14);
      flameCards.push({
        x: Math.cos(a) * r,
        y: 0.06,
        z: Math.sin(a) * r,
        w: rng.float(0.42, 0.55),
        h: rng.float(0.85, 1.15),
        seed: rng.float(0, 10),
      });
    }
    for (let i = 0; i < 3; i++) {
      flameCards.push({
        x: rng.float(-0.05, 0.05),
        y: 0.06,
        z: rng.float(-0.05, 0.05),
        w: rng.float(0.24, 0.3),
        h: rng.float(0.55, 0.7),
        seed: rng.float(10, 20),
      });
    }
    this.flames = new ShaderMaterial({
      uniforms: {
        uTime: this.time,
        uLevel: this.level,
        uCore: { value: new Color(PALETTE.flameCore).multiplyScalar(1.5) },
        uMid: { value: new Color(PALETTE.ember).multiplyScalar(1.05) },
        uTip: { value: new Color('#a3260a').multiplyScalar(0.8) },
      },
      vertexShader: CARD_VERT,
      fragmentShader: FLAME_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    const flameGeo = cardGeometry(flameCards);
    const flames = new Mesh(flameGeo, this.flames);
    flames.frustumCulled = false;
    flames.renderOrder = 5;
    parts.add(flames);
    keep.add(flames);

    // A faint smoke column above the flames (normal blending, so it dims what is behind it).
    const smokeCards: Card[] = [0, 1, 2].map((i) => ({
      x: rng.float(-0.06, 0.06),
      y: 0.9 + i * 0.7,
      z: rng.float(-0.06, 0.06),
      w: 0.7 + i * 0.45,
      h: 1.4 + i * 0.5,
      seed: rng.float(0, 10),
    }));
    this.smoke = new ShaderMaterial({
      uniforms: {
        uTime: this.time,
        uLevel: this.level,
        uLow: { value: new Color('#5a4434') },
        uHigh: { value: new Color('#3a3c40') },
        uFogDensity: { value: 0.03 },
      },
      vertexShader: CARD_VERT,
      fragmentShader: SMOKE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      fog: false,
    });
    const smokeGeo = cardGeometry(smokeCards);
    const smoke = new Mesh(smokeGeo, this.smoke);
    smoke.frustumCulled = false;
    smoke.renderOrder = 6;
    if (spec.smoke) {
      parts.add(smoke);
      keep.add(smoke);
    }

    this.embers = new Embers(55, `${seed}-embers`);
    parts.add(this.embers.points);
    keep.add(this.embers.points);
    this.root.add(mergeStatic(parts, keep));
    this.root.traverse((o) => {
      if ((o as Mesh).isMesh && !keep.has(o as Mesh)) this.disposables.push((o as Mesh).geometry);
    });
    // The bark and stone textures are shared (forest maps or asset manager): never disposed here.
    this.disposables.push(
      logs,
      stone,
      ash,
      coals,
      this.flames,
      this.smoke,
      ...stoneGeos,
      ashGeo,
      coalGeo,
      flameGeo,
      smokeGeo,
    );
  }

  /** `level` = flicker × strength (0 = out); `embers`: how brightly those of a dead fire glow. */
  update(time: number, level: number, pixelRatio: number, embers = 0): void {
    this.time.value = time;
    this.level.value = level;
    this.glow.value = Math.max(level, EMBERS.logs * embers);
    this.embersLeft.value = embers;
    this.embers.update(time, level, pixelRatio);
  }

  dispose(): void {
    this.embers.dispose();
    for (const d of this.disposables) d.dispose();
    this.root.removeFromParent();
  }
}

/**
 * A UV sphere repeats the vertices on its seam and poles, so `computeVertexNormals` leaves a crease
 * there; average the normals of vertices that share a position.
 */
function smoothSeams(geo: BufferGeometry): void {
  const pos = geo.attributes.position!;
  const nrm = geo.attributes.normal!;
  const sums = new Map<string, Vector3>();
  const key = (k: number) =>
    `${pos.getX(k).toFixed(5)},${pos.getY(k).toFixed(5)},${pos.getZ(k).toFixed(5)}`;
  for (let k = 0; k < pos.count; k++) {
    const s = sums.get(key(k)) ?? sums.set(key(k), new Vector3()).get(key(k))!;
    s.x += nrm.getX(k);
    s.y += nrm.getY(k);
    s.z += nrm.getZ(k);
  }
  for (let k = 0; k < pos.count; k++) {
    const s = sums.get(key(k))!.clone().normalize();
    nrm.setXYZ(k, s.x, s.y, s.z);
  }
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
