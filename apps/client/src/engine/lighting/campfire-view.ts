import { createRng } from '@fch/shared';
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SphereGeometry,
} from 'three';
import { mergeStatic } from '../look/merge-static';
import { PALETTE } from '../palette';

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

const FLAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uLevel;
  uniform float uSeed;
  uniform vec3 uCore;
  uniform vec3 uEdge;
  varying vec2 vUv;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  void main() {
    vec2 uv = vUv;
    float t = uTime * 1.6 + uSeed;
    // Licks of flame: noise scrolling upwards bends and tears the teardrop shape.
    float n = noise(vec2(uv.x * 4.0 + uSeed, uv.y * 3.0 - t * 1.8)) * 0.6
            + noise(vec2(uv.x * 9.0 - uSeed, uv.y * 7.0 - t * 3.1)) * 0.4;
    float x = (uv.x - 0.5) * 2.0 + (n - 0.5) * 0.5 * uv.y;
    float height = 0.75 + 0.25 * uLevel;
    float width = (1.0 - smoothstep(0.0, height, uv.y)) * (0.35 + 0.65 * smoothstep(0.0, 0.25, uv.y));
    float shape = 1.0 - smoothstep(width * 0.55, width, abs(x));
    shape *= smoothstep(0.0, 0.06, uv.y) * (0.65 + 0.7 * n);
    float core = smoothstep(0.55, 1.0, shape) * (1.0 - uv.y);
    vec3 col = mix(uEdge, uCore, core);
    gl_FragColor = vec4(col * shape * uLevel, 1.0);
  }
`;

/**
 * The campfire: logs, a stone ring, a glowing bed, flame cards and embers. The light itself comes
 * from `SceneLighting.addFire`; `update` takes its flicker level so the flames pulse with it.
 */
export class CampfireView {
  readonly root = new Group();
  readonly embers: Embers;
  private readonly flames: ShaderMaterial[] = [];
  private readonly glow: MeshStandardMaterial;
  private readonly bed: MeshStandardMaterial;
  private readonly disposables: { dispose(): void }[] = [];

  constructor(seed = 'campfire') {
    const rng = createRng(seed);
    // Built here, then merged per material (logs, stones, bed: 4 draws instead of 15).
    const parts = new Group();
    const keep = new Set<Mesh | Points>();
    const bark = new MeshStandardMaterial({ color: '#1a120c', roughness: 0.95 });
    // Charred logs glow along their cracks with the fire.
    this.glow = new MeshStandardMaterial({
      color: '#0d0806',
      roughness: 1,
      emissive: new Color(PALETTE.ember),
      emissiveIntensity: 0.4,
    });
    const logGeo = new CylinderGeometry(0.075, 0.09, 0.95, 16, 1);
    for (let i = 0; i < 5; i++) {
      const log = new Mesh(logGeo, i % 2 ? bark : this.glow);
      const a = (i / 5) * Math.PI * 2 + rng.float(-0.15, 0.15);
      log.position.set(Math.cos(a) * 0.2, 0.22, Math.sin(a) * 0.2);
      log.rotation.set(0, -a, 0);
      log.rotateZ(Math.PI / 2 - 0.6);
      log.castShadow = true;
      log.receiveShadow = true;
      parts.add(log);
    }
    const stone = new MeshStandardMaterial({ color: '#25282a', roughness: 0.9 });
    const stoneGeo = new IcosahedronGeometry(0.13, 2);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + rng.float(-0.12, 0.12);
      const s = new Mesh(stoneGeo, stone);
      s.position.set(Math.cos(a) * 0.68, 0.05, Math.sin(a) * 0.68);
      s.rotation.set(rng.float(0, 3), rng.float(0, 3), 0);
      s.scale.set(rng.float(0.8, 1.2), rng.float(0.55, 0.8), rng.float(0.8, 1.2));
      s.castShadow = true;
      s.receiveShadow = true;
      parts.add(s);
    }
    this.bed = new MeshStandardMaterial({
      color: '#1a0f0a',
      roughness: 1,
      emissive: new Color(PALETTE.ember),
      emissiveIntensity: 1.6,
    });
    const bedGeo = new SphereGeometry(0.36, 24, 8);
    const bed = new Mesh(bedGeo, this.bed);
    bed.scale.y = 0.16;
    bed.position.y = 0.03;
    parts.add(bed);

    // Three crossed flame cards (soft, noise-shaped), each its own phase.
    const flameGeo = new PlaneGeometry(0.7, 1.15);
    flameGeo.translate(0, 0.575, 0);
    for (let i = 0; i < 3; i++) {
      const m = new ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uLevel: { value: 1 },
          uSeed: { value: i * 3.7 },
          uCore: { value: new Color(PALETTE.flameCore).multiplyScalar(2.6) },
          uEdge: { value: new Color(PALETTE.ember).multiplyScalar(1.5) },
        },
        vertexShader: FLAME_VERT,
        fragmentShader: FLAME_FRAG,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        side: DoubleSide,
        fog: false,
      });
      const card = new Mesh(flameGeo, m);
      card.rotation.y = (i / 3) * Math.PI;
      card.position.y = 0.08;
      card.scale.setScalar(1 - i * 0.12);
      card.renderOrder = 5;
      this.flames.push(m);
      parts.add(card);
      keep.add(card);
      this.disposables.push(m);
    }
    this.embers = new Embers(45, `${seed}-embers`);
    parts.add(this.embers.points);
    keep.add(this.embers.points);
    this.root.add(mergeStatic(parts, keep));
    this.root.traverse((o) => {
      if ((o as Mesh).isMesh && !keep.has(o as Mesh)) this.disposables.push((o as Mesh).geometry);
    });
    this.disposables.push(bark, this.glow, stone, this.bed, logGeo, stoneGeo, bedGeo, flameGeo);
  }

  /** `level` = flicker × strength (0 = out). */
  update(time: number, level: number, pixelRatio: number): void {
    for (let i = 0; i < this.flames.length; i++) {
      const m = this.flames[i]!;
      m.uniforms.uTime!.value = time;
      m.uniforms.uLevel!.value = level;
    }
    this.glow.emissiveIntensity = 0.45 * level;
    this.bed.emissiveIntensity = 1.6 * level;
    this.embers.update(time, level, pixelRatio);
  }

  dispose(): void {
    this.embers.dispose();
    for (const d of this.disposables) d.dispose();
    this.root.removeFromParent();
  }
}
