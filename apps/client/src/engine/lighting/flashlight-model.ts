import {
  CircleGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector2,
} from 'three';
import { PALETTE } from '../palette';

/** Flashlight length (metres), tail cap to lens: a full-size camping flashlight, so it reads in hand. */
export const FLASHLIGHT_LENGTH = 0.26;

/**
 * The barrel's profile (radius, height) from the tail cap to the bezel: a rubber tail cap, a
 * rubberised grip with ridges that catch the light, a dark metal body and a wide head with a
 * bright bezel.
 */
function profile(): { points: Vector2[]; zone: number[] } {
  const pts: [number, number, number][] = [
    // [radius, y, zone] zone 0 = tail cap, 1 = rubberised grip, 2 = metal body, 3 = bezel
    [0.0, 0.0, 0],
    [0.014, 0.0, 0],
    [0.0175, 0.004, 0],
    [0.018, 0.016, 0],
    [0.0172, 0.02, 1],
  ];
  // Grip: 10 rounded ridges.
  for (let i = 0; i < 10; i++) {
    const y = 0.024 + i * 0.0085;
    pts.push(
      [0.0172, y, 1],
      [0.0186, y + 0.0022, 1],
      [0.0186, y + 0.005, 1],
      [0.0172, y + 0.0072, 1],
    );
  }
  pts.push(
    [0.0172, 0.112, 2],
    [0.0172, 0.165, 2],
    // Flare out to the head.
    [0.019, 0.178, 2],
    [0.025, 0.2, 2],
    [0.0292, 0.222, 2],
    [0.0298, 0.232, 3],
    [0.0306, 0.238, 3],
    [0.0306, 0.252, 3],
    [0.0278, FLASHLIGHT_LENGTH, 3],
    [0.0245, FLASHLIGHT_LENGTH - 0.002, 3],
  );
  return { points: pts.map(([r, y]) => new Vector2(r, y)), zone: pts.map((p) => p[2]) };
}

/** Rim strength (HDR, linear) and colour: the moonlight tint, so it obeys the two-light rule. */
const RIM_STRENGTH = 0.35;
const RIM_COLOR = new Color(PALETTE.moonlight);

/**
 * A fresnel rim in the moon's colour. A hand-held prop is small and dark, and at night it mostly
 * shows its unlit side to the camera, so without a rim it disappears into the fist. It is tinted
 * like the moon (not neutral fill) and weighted by the zone colour, so the bezel catches more than
 * the grip. One extra shader program, shared by every flashlight.
 */
function addMoonRim(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = { value: RIM_COLOR.clone().multiplyScalar(RIM_STRENGTH) };
    shader.fragmentShader = `uniform vec3 uRim;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float rimF = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
      totalEmissiveRadiance += uRim * rimF * (0.35 + 0.65 * vColor.rgb);`,
    );
  };
  material.customProgramCacheKey = () => 'flashlight-rim';
}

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

/**
 * A modern camping flashlight, built as one smooth lathe (32 segments, so no faceting at close
 * range) plus a lens disc: two draw calls. The barrel points along +Y, lens at the top. One PBR
 * material, mostly dielectric with low roughness, so every zone keeps both its diffuse colour and
 * a specular edge from the moon and the fire. The zones (dark tail cap, mid-grey rubberised grip,
 * dark metal body, bright bezel) differ by vertex colour. A moonlight-tinted fresnel rim (see
 * `addMoonRim`) keeps the silhouette readable in hand when it is on the unlit side.
 */
export function createFlashlightModel(segments = FLASHLIGHT_SEGMENTS): FlashlightModel {
  const { points, zone } = profile();
  const geo = new LatheGeometry(points, segments);
  const colors: number[] = [];
  const zoneColors = [
    new Color('#33363b'),
    new Color('#8a9099'),
    new Color('#454a52'),
    new Color('#c4c8cf'),
  ];
  for (let s = 0; s <= segments; s++) {
    for (let p = 0; p < points.length; p++) {
      const c = zoneColors[zone[p]!]!;
      colors.push(c.r, c.g, c.b);
    }
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const body = new MeshStandardMaterial({
    vertexColors: true,
    // Mostly dielectric: the scene has no environment map, so a metal would lose its diffuse
    // response and read black at night. The low roughness keeps a specular edge.
    metalness: 0.15,
    roughness: 0.38,
  });
  addMoonRim(body);
  const barrel = new Mesh(geo, body);
  barrel.castShadow = false;
  barrel.receiveShadow = true;

  const lensMaterial = new MeshStandardMaterial({
    color: '#d9dde2',
    roughness: 0.1,
    metalness: 0,
    emissive: new Color('#fff1dc'),
    emissiveIntensity: 0,
  });
  const lensGeo = new CircleGeometry(0.0272, segments);
  lensGeo.rotateX(-Math.PI / 2);
  const lensMesh = new Mesh(lensGeo, lensMaterial);
  lensMesh.position.y = FLASHLIGHT_LENGTH - 0.0025;
  lensMesh.castShadow = false;

  const lens = new Object3D();
  lens.position.y = FLASHLIGHT_LENGTH + 0.004;
  const root = new Group();
  root.name = 'flashlight';
  root.add(barrel, lensMesh, lens);
  return {
    root,
    lens,
    setGlow(on: number) {
      // HDR, so the lens just passes the bloom threshold when on (it is the hottest point).
      lensMaterial.emissiveIntensity = 3.2 * on;
    },
    dispose() {
      geo.dispose();
      body.dispose();
      lensGeo.dispose();
      lensMaterial.dispose();
      root.removeFromParent();
    },
  };
}
