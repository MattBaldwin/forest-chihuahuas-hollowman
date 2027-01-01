import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Vector2,
} from 'three';
import { PALETTE } from '../palette';
import { HELD_LIGHT_PARS, heldLightUniforms } from './held-light';

/** Length the profile below is drawn at (metres, tail cap to the bezel's front edge). */
const DESIGN_LENGTH = 0.245;

/**
 * Scale from the drawn profile to the held light (#211 targets): a 2.5 cm tube, a head flaring to
 * about 4 cm, 19 cm long, the size of a common 2-cell utility light in an adult hand.
 */
export const FLASHLIGHT_SCALE = 0.77;

/** Flashlight length (metres), tail cap to the bezel's front edge. */
export const FLASHLIGHT_LENGTH = DESIGN_LENGTH * FLASHLIGHT_SCALE;

/** Surface zones along the barrel (vertex data): what each part is made of. */
const Zone = {
  /** The rubber tail switch. */
  Rubber: 0,
  /** The knurled grip tube. */
  Knurl: 1,
  /** Machined, anodised metal: tail cap rings, the ring above the grip, the fins and the head. */
  Machined: 2,
  /** The polished bezel round the lens. */
  Bezel: 3,
} as const;
type Zone = (typeof Zone)[keyof typeof Zone];

/** Per zone: albedo (sRGB), roughness, and whether it is knurled. Agent's choice (#211). */
const ZONES: Record<Zone, { color: string; roughness: number; knurl: number }> = {
  [Zone.Rubber]: { color: '#26282b', roughness: 0.78, knurl: 0 },
  [Zone.Knurl]: { color: '#4a5058', roughness: 0.5, knurl: 1 },
  [Zone.Machined]: { color: '#3c4148', roughness: 0.34, knurl: 0 },
  [Zone.Bezel]: { color: '#c9ced6', roughness: 0.22, knurl: 0 },
};

/** Lens radius (inside the bezel's lip) and where its face sits along the barrel. */
const DESIGN_LENS_RADIUS = 0.0222;
const DESIGN_LENS_Y = 0.2405;
const LENS_RADIUS = DESIGN_LENS_RADIUS * FLASHLIGHT_SCALE;
const LENS_Y = DESIGN_LENS_Y * FLASHLIGHT_SCALE;

/**
 * The barrel's profile (radius, height, zone) from the tail to the bezel, after a modern tactical
 * or utility light (#211: the old one read as a glass bottle):
 * - tail: a rubber switch button recessed inside a raised ring, then three grip grooves;
 * - grip: a straight tube with diamond knurling (a shader bump, see `addSurfaceShading`);
 * - a raised ring, then cooling fins where the tube flares into the head;
 * - head: a straight band, then a polished bezel standing proud of a recessed lens.
 */
function profile(): { points: Vector2[]; zone: Zone[] } {
  const pts: [number, number, Zone][] = [
    // Switch button (rubber dome), recessed inside the tail ring.
    [0.0, 0.0018, Zone.Rubber],
    [0.0045, 0.0021, Zone.Rubber],
    [0.0078, 0.0034, Zone.Rubber],
    [0.0092, 0.0046, Zone.Rubber],
    // Tail ring: proud of the button, so the light can stand on its tail.
    [0.0108, 0.0046, Zone.Machined],
    [0.0118, 0.0004, Zone.Machined],
    [0.0124, 0.0, Zone.Machined],
    [0.0158, 0.0, Zone.Machined],
    [0.0168, 0.0012, Zone.Machined],
    [0.017, 0.0065, Zone.Machined],
  ];
  // Three grooves round the tail cap.
  for (let i = 0; i < 3; i++) {
    const y = 0.0085 + i * 0.0062;
    pts.push(
      [0.017, y, Zone.Machined],
      [0.0156, y + 0.0012, Zone.Machined],
      [0.0156, y + 0.0028, Zone.Machined],
      [0.017, y + 0.004, Zone.Machined],
    );
  }
  pts.push(
    [0.017, 0.029, Zone.Machined],
    [0.0164, 0.0306, Zone.Machined],
    // The knurled grip tube.
    [0.0162, 0.0322, Zone.Knurl],
    [0.0162, 0.086, Zone.Knurl],
    [0.0162, 0.1385, Zone.Knurl],
    // A raised ring above the grip.
    [0.0166, 0.14, Zone.Machined],
    [0.0174, 0.1412, Zone.Machined],
    [0.0174, 0.1468, Zone.Machined],
    [0.0161, 0.1482, Zone.Machined],
  );
  // Cooling fins.
  for (let i = 0; i < 4; i++) {
    const y = 0.1495 + i * 0.0052;
    const r = 0.0162 + i * 0.0006;
    pts.push(
      [r, y, Zone.Machined],
      [r + 0.0022, y + 0.0008, Zone.Machined],
      [r + 0.0022, y + 0.0032, Zone.Machined],
      [r, y + 0.004, Zone.Machined],
    );
  }
  pts.push(
    // The flare into the head, then its straight band.
    [0.0184, 0.1712, Zone.Machined],
    [0.0218, 0.184, Zone.Machined],
    [0.0252, 0.1985, Zone.Machined],
    [0.0262, 0.208, Zone.Machined],
    [0.0262, 0.2295, Zone.Machined],
    // The bezel: a polished ring standing proud of the lens.
    [0.0268, 0.231, Zone.Bezel],
    [0.027, 0.2425, Zone.Bezel],
    [0.0262, DESIGN_LENGTH, Zone.Bezel],
    [DESIGN_LENS_RADIUS + 0.0008, DESIGN_LENGTH, Zone.Bezel],
    [DESIGN_LENS_RADIUS, DESIGN_LENS_Y, Zone.Bezel],
  );
  return {
    points: pts.map(([r, y]) => new Vector2(r * FLASHLIGHT_SCALE, y * FLASHLIGHT_SCALE)),
    zone: pts.map((p) => p[2]),
  };
}

/** Rim strength (HDR, linear) and colour: the moonlight tint, so it obeys the two-light rule. */
const RIM_STRENGTH = 0.35;
const RIM_COLOR = new Color(PALETTE.moonlight);

/**
 * The held spill on the barrel (agent's choice, #211): a share on its albedo, and a sheen toward
 * its edges, where metal catches light. Kept low so the barrel stays dark metal, not grey.
 */
const BARREL_SPILL = { albedo: 0.45, sheen: 0.1 } as const;

/** Diamond knurl: diamonds round the tube, their pitch along it (per metre), and their depth. */
export const KNURL = { around: 26, along: 390, depth: 0.00035 } as const;

/**
 * The barrel's shading hooks (one shader program, shared by every flashlight):
 * - per-zone roughness from a vertex attribute, so rubber, anodised metal and the polished bezel
 *   differ in one draw;
 * - diamond knurling on the grip as a procedural bump (a height field of crossed helical ridges,
 *   turned into a normal by screen-space derivatives, as three's bump map does). It fades out
 *   before a diamond gets smaller than about two pixels, so it never shimmers or aliases;
 * - a fresnel rim in the moon's colour. A hand-held prop is small and dark, and at night it mostly
 *   shows its unlit side to the camera, so without a rim it disappears into the fist. It is tinted
 *   like the moon (not neutral fill), and stronger on the bright bezel than on the grip.
 */
function addSurfaceShading(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = { value: RIM_COLOR.clone().multiplyScalar(RIM_STRENGTH) };
    shader.uniforms.uKnurl = { value: new Vector2(KNURL.around, KNURL.along) };
    shader.uniforms.uKnurlDepth = { value: KNURL.depth };
    shader.vertexShader =
      `attribute vec2 aSurf;\nvarying vec2 vSurf;\nvarying vec2 vKnurlUv;\n${shader.vertexShader}`.replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
      vSurf = aSurf;
      // Round the tube (0..1, continuous across the seam) and along it (metres).
      vKnurlUv = vec2(uv.x, position.y);`,
      );
    shader.uniforms.uFchHeld = heldLightUniforms.uFchHeld;
    shader.uniforms.uFchHeldCount = heldLightUniforms.uFchHeldCount;
    shader.fragmentShader =
      `#define BARREL_SPILL_SHEEN ${BARREL_SPILL.sheen.toFixed(3)}\n#define BARREL_SPILL_ALBEDO ${BARREL_SPILL.albedo.toFixed(3)}\nuniform vec3 uRim;\nuniform vec2 uKnurl;\nuniform float uKnurlDepth;\nvarying vec2 vSurf;\nvarying vec2 vKnurlUv;\n${shader.fragmentShader}`
        // After <common>: the spill uses its helpers (saturate).
        .replace('#include <common>', `#include <common>\n${HELD_LIGHT_PARS}`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.y;')
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          {
            // Two sets of helical ridges crossing: a field of small pyramids.
            float a = vKnurlUv.x * uKnurl.x;
            float b = vKnurlUv.y * uKnurl.y;
            float p = a + b;
            float q = a - b;
            float h = min(abs(fract(p) - 0.5), abs(fract(q) - 0.5)) * 2.0;
            // Fade out before a diamond is under ~2 px across.
            float px = max(fwidth(p), fwidth(q));
            float k = vSurf.x * (1.0 - smoothstep(0.18, 0.45, px));
            if (k > 0.0) {
              h *= uKnurlDepth * k;
              vec3 sx = dFdx(-vViewPosition);
              vec3 sy = dFdy(-vViewPosition);
              vec3 r1 = cross(sy, normal);
              vec3 r2 = cross(normal, sx);
              float det = dot(sx, r1);
              vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
              normal = normalize(abs(det) * normal - grad);
            }
          }`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
          totalEmissiveRadiance += uRim * rimF * (0.35 + 0.65 * vColor.rgb);
          // The torch's own spill on its barrel (held-light.ts): metal shows it as a soft sheen
          // as well as on its albedo, so the barrel reads in the hand from behind (#211).
          float spillEdge = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 2.0);
          totalEmissiveRadiance += (diffuseColor.rgb * BARREL_SPILL_ALBEDO + BARREL_SPILL_SHEEN * spillEdge) *
            fchHeldSpill(-vViewPosition, normal, normalize(vViewPosition));`,
        );
  };
  material.customProgramCacheKey = () => 'flashlight-rim';
}

/**
 * The lens face, seen through the glass: a dark o-ring at the edge, a faceted ("orange peel")
 * reflector in concentric bands, and the LED at the centre. RGB is the albedo; the glow map
 * (`lensGlow`) is how much of it lights up when the flashlight is on: the LED fully, the reflector
 * as the LED's reflection, falling off outwards. Shared by every flashlight.
 */
let lensMaps: { albedo: DataTexture; glow: DataTexture } | null = null;
function lensTextures(): { albedo: DataTexture; glow: DataTexture } {
  if (lensMaps) return lensMaps;
  const size = 128;
  const albedo = new Uint8Array(size * size * 4);
  const glow = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c;
      const dy = (y - c) / c;
      const r = Math.hypot(dx, dy);
      let v: number;
      let g: number;
      if (r > 0.94) {
        // The o-ring.
        v = 0.08;
        g = 0;
      } else if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.1) {
        // The LED die: a small square emitter on a yellow phosphor.
        v = 0.95;
        g = 1;
      } else {
        // Reflector: bright, banded, brightest near the LED.
        const band = 0.5 + 0.5 * Math.cos(r * Math.PI * 9);
        v = 0.42 + 0.3 * (1 - r) + 0.12 * band;
        g = 0.85 * Math.pow(1 - r, 1.6) * (0.75 + 0.25 * band) + 0.12;
      }
      const i = (y * size + x) * 4;
      const warm = r < 0.14 ? 0.86 : 1;
      albedo.set([v * 255, v * 255, v * warm * 255, 255].map(Math.round), i);
      const gv = Math.round(Math.min(1, g) * 255);
      glow.set([gv, gv, gv, 255], i);
    }
  }
  const make = (data: Uint8Array, srgb: boolean) => {
    const tex = new DataTexture(data, size, size, RGBAFormat);
    if (srgb) tex.colorSpace = SRGBColorSpace;
    tex.magFilter = LinearFilter;
    tex.minFilter = LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.needsUpdate = true;
    return tex;
  };
  lensMaps = { albedo: make(albedo, true), glow: make(glow, false) };
  return lensMaps;
}

const GLOW_VERT = /* glsl */ `
  uniform float uSize;
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    vUv = uv;
    // The lens's centre and the beam's direction (the model's +Y) in view space.
    vec4 centre = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    vec3 beam = normalize(mat3(modelViewMatrix) * vec3(0.0, 1.0, 0.0));
    float facing = max(dot(beam, normalize(-centre.xyz)), 0.0);
    vFacing = facing;
    // Camera-facing quad, larger when looking into the lens. Its depth is the lens's, so the
    // head of the flashlight (and the hand, the body) hides it from behind except for a halo.
    float s = uSize * (0.55 + 0.9 * facing);
    // Seen from in front, it stands clear of the rim: a flat card through a tilted ring drew the
    // ring's one half before the glow and the other behind it, cut off straight (#326).
    float tilted = sqrt(max(1.0 - facing * facing, 0.0));
    centre.xyz += normalize(-centre.xyz) * ${(0.03 * FLASHLIGHT_SCALE).toFixed(4)} * tilted * smoothstep(0.0, 0.2, facing);
    gl_Position = projectionMatrix * (centre + vec4(position.xy * s, 0.0, 0.0));
  }
`;

const GLOW_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec2 vUv;
  varying float vFacing;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float core = exp(-r * r * 18.0);
    float halo = exp(-r * r * 4.0) * (1.0 - smoothstep(0.7, 1.0, r));
    float view = mix(0.22, 1.0, vFacing * vFacing);
    gl_FragColor = vec4(uColor * uStrength * view * (1.6 * core + 0.35 * halo), 1.0);
  }
`;

/** A held flashlight model. `lens` sits at the front of the lens, where the beam starts. */
export interface FlashlightModel {
  readonly root: Group;
  readonly lens: Object3D;
  /** Brightness of the lens glow (0 off .. 1 on). */
  setGlow(on: number): void;
  dispose(): void;
}

/** Lathe segments around the barrel: smooth at close range on a GPU. */
export const FLASHLIGHT_SEGMENTS = 32;
/**
 * The software-rasterizer tier's barrel (`SceneLighting`'s `lite`): a flashlight in a hand is a
 * few pixels across there, and every vertex is transformed on the CPU.
 */
export const FLASHLIGHT_SEGMENTS_LITE = 12;

/** Lens glow: HDR strength when on (past the bloom threshold) and its radius (metres). */
const LENS_GLOW = { emissive: 4.5, sprite: 1.4, size: 0.045 } as const;

/**
 * A modern utility flashlight (#211), in three draws: the barrel (one smooth lathe, 32 segments,
 * so no faceting at close range), the lens and a lens glow. The barrel points along +Y, lens at
 * the top.
 *
 * The barrel is one PBR material, mostly dielectric (the scene has no environment map, so a metal
 * would lose its diffuse response and read black at night); its zones (rubber switch, knurled
 * grip, machined rings and fins, polished bezel) differ by vertex colour and roughness, and the
 * grip is knurled in the shader (`addSurfaceShading`). The lens shows the reflector and LED behind
 * the glass and lights up from the LED outwards when on; the glow is an additive camera-facing
 * halo at the lens, so the beam visibly starts there from any side, even from behind the player.
 */
export function createFlashlightModel(segments = FLASHLIGHT_SEGMENTS): FlashlightModel {
  const { points, zone } = profile();
  const geo = new LatheGeometry(points, segments);
  const colors: number[] = [];
  const surf: number[] = [];
  const color = new Color();
  for (let s = 0; s <= segments; s++) {
    for (let p = 0; p < points.length; p++) {
      const z = ZONES[zone[p]!];
      color.set(z.color);
      colors.push(color.r, color.g, color.b);
      surf.push(z.knurl, z.roughness);
    }
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.setAttribute('aSurf', new Float32BufferAttribute(surf, 2));
  const body = new MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.25,
    roughness: 0.4,
  });
  addSurfaceShading(body);
  const barrel = new Mesh(geo, body);
  barrel.name = 'flashlight-barrel';
  barrel.castShadow = false;
  barrel.receiveShadow = true;

  const maps = lensTextures();
  const lensMaterial = new MeshStandardMaterial({
    map: maps.albedo,
    roughness: 0.08,
    metalness: 0,
    emissive: new Color('#fff1dc'),
    emissiveMap: maps.glow,
    emissiveIntensity: 0,
  });
  const lensGeo = new CircleGeometry(LENS_RADIUS, segments);
  lensGeo.rotateX(-Math.PI / 2);
  const lensMesh = new Mesh(lensGeo, lensMaterial);
  lensMesh.name = 'flashlight-lens';
  lensMesh.position.y = LENS_Y;
  lensMesh.castShadow = false;

  const glowMaterial = new ShaderMaterial({
    uniforms: {
      uColor: { value: new Color('#fff1dc') },
      uStrength: { value: 0 },
      uSize: { value: LENS_GLOW.size },
    },
    vertexShader: GLOW_VERT,
    fragmentShader: GLOW_FRAG,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    fog: false,
  });
  const glowGeo = new PlaneGeometry(2, 2);
  const glow = new Mesh(glowGeo, glowMaterial);
  glow.name = 'flashlight-glow';
  glow.position.y = LENS_Y + 0.003;
  glow.frustumCulled = false;
  glow.renderOrder = 11;
  glow.visible = false;

  const lens = new Object3D();
  lens.position.y = FLASHLIGHT_LENGTH + 0.004;
  const root = new Group();
  root.name = 'flashlight';
  root.add(barrel, lensMesh, glow, lens);
  return {
    root,
    lens,
    setGlow(on: number) {
      // HDR, so the lens passes the bloom threshold when on (it is the hottest point).
      lensMaterial.emissiveIntensity = LENS_GLOW.emissive * on;
      glowMaterial.uniforms.uStrength!.value = LENS_GLOW.sprite * on;
      glow.visible = on > 0.001;
    },
    dispose() {
      geo.dispose();
      body.dispose();
      lensGeo.dispose();
      lensMaterial.dispose();
      glowGeo.dispose();
      glowMaterial.dispose();
      root.removeFromParent();
    },
  };
}
