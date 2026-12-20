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

/** Flashlight length (metres), tail cap to lens. */
export const FLASHLIGHT_LENGTH = 0.19;

/**
 * The barrel's profile (radius, height) from the tail cap to the bezel: a rubber tail, a knurled
 * grip (shallow ridges you can see catch the light), a smooth body and a flared head.
 */
function profile(): { points: Vector2[]; zone: number[] } {
  const pts: [number, number, number][] = [
    // [radius, y, zone] zone 0 = rubber tail, 1 = anodised body, 2 = polished bezel
    [0.0, 0.0, 0],
    [0.012, 0.0, 0],
    [0.0148, 0.003, 0],
    [0.0152, 0.012, 0],
    [0.0146, 0.016, 1],
  ];
  // Knurled grip: 9 rounded ridges.
  for (let i = 0; i < 9; i++) {
    const y = 0.02 + i * 0.0075;
    pts.push(
      [0.0146, y, 1],
      [0.0156, y + 0.002, 1],
      [0.0156, y + 0.0045, 1],
      [0.0146, y + 0.0065, 1],
    );
  }
  pts.push(
    [0.0146, 0.095, 1],
    [0.0146, 0.13, 1],
    // Flare out to the head.
    [0.0158, 0.14, 1],
    [0.0195, 0.158, 1],
    [0.0218, 0.17, 1],
    [0.0222, 0.178, 2],
    [0.0228, 0.182, 2],
    [0.0228, 0.188, 2],
    [0.0205, FLASHLIGHT_LENGTH, 2],
    [0.018, FLASHLIGHT_LENGTH - 0.002, 2],
  );
  return { points: pts.map(([r, y]) => new Vector2(r, y)), zone: pts.map((p) => p[2]) };
}

/** A held flashlight model. `lens` sits at the front of the lens, where the beam starts. */
export interface FlashlightModel {
  readonly root: Group;
  readonly lens: Object3D;
  /** Brightness of the lens glow (0 off .. 1 on). */
  setGlow(on: number): void;
  dispose(): void;
}

/**
 * A modern aluminium flashlight, built as one smooth lathe (32 segments, so no faceting at
 * close range) plus a lens disc: two draw calls. The barrel points along +Y, lens at the top.
 * PBR material (metal, moderately rough), with the zones (rubber tail, black anodised body,
 * polished bezel) told apart by vertex colour.
 */
export function createFlashlightModel(): FlashlightModel {
  const { points, zone } = profile();
  const geo = new LatheGeometry(points, 32);
  const colors: number[] = [];
  const zoneColors = [new Color('#0b0b0c'), new Color('#1a1c20'), new Color('#8b8f96')];
  const segments = 33;
  for (let s = 0; s < segments; s++) {
    for (let p = 0; p < points.length; p++) {
      const c = zoneColors[zone[p]!]!;
      colors.push(c.r, c.g, c.b);
    }
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  const body = new MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.75,
    roughness: 0.4,
  });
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
  const lensGeo = new CircleGeometry(0.0185, 32);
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
