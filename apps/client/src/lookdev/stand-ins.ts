/**
 * Procedural stand-in models for the look-dev scene. They only need the right
 * silhouettes and materials (art direction "silhouettes first"); final models
 * replace them in the art issues.
 */
import { createRng, type Rng } from '@fch/shared';
import type { Object3D } from 'three';
import {
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { PALETTE } from '../engine/palette';

/** HDR colour for emissive-only bloom: palette colour × intensity (> 1 blooms). */
export function glow(hex: string, intensity: number): Color {
  return new Color(hex).multiplyScalar(intensity);
}

function shadowed<T extends Object3D>(o: T, cast = true, receive = true): T {
  o.traverse((c) => {
    c.castShadow = cast;
    c.receiveShadow = receive;
  });
  return o;
}

export function groundHeight(x: number, z: number): number {
  const rolling =
    0.35 * Math.sin(x * 0.11) * Math.cos(z * 0.09) + 0.2 * Math.sin(x * 0.31 + z * 0.17);
  // A shallow stream channel curving past the camp on the east side.
  const streamX = 11 + Math.sin(z * 0.08) * 3;
  const d = Math.abs(x - streamX);
  const channel = d < 3.5 ? -0.75 * Math.pow(1 - d / 3.5, 1.5) : 0;
  // Flatten the camp clearing.
  const r = Math.hypot(x, z);
  const flat = Math.min(1, Math.max(0, (r - 3) / 6));
  return rolling * flat + channel;
}

export const STREAM_LEVEL = -0.42;

export function createGround(size = 180): Mesh {
  const geo = new PlaneGeometry(size, size, 180, 180);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position!;
  const colors: number[] = [];
  const moss = new Color('#1b211c');
  const needles = new Color('#211c17');
  const mud = new Color('#141311');
  const c = new Color();
  const rng = createRng('ground');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = groundHeight(x, z);
    pos.setY(i, y);
    c.copy(moss).lerp(needles, rng.float(0, 1) * 0.6);
    if (y < STREAM_LEVEL + 0.15) c.lerp(mud, 0.8);
    colors.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const ground = new Mesh(geo, new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  ground.receiveShadow = true;
  return ground;
}

export function createStream(): Mesh {
  const water = new Mesh(
    new PlaneGeometry(14, 180),
    new MeshStandardMaterial({ color: '#06090c', roughness: 0.08, metalness: 0.7 }),
  );
  water.rotation.x = -Math.PI / 2;
  water.position.set(11, STREAM_LEVEL, 0);
  water.receiveShadow = true;
  return water;
}

/** A tier 1 campfire: crossed logs, a few stones, an ember bed and flames. */
export function createCampfire(): { root: Group; flames: Mesh[]; embers: MeshBasicMaterial } {
  const root = new Group();
  const bark = new MeshStandardMaterial({ color: '#2a1d14', roughness: 0.9 });
  const char = new MeshStandardMaterial({
    color: '#120c09',
    roughness: 1,
    emissive: new Color(PALETTE.ember),
    emissiveIntensity: 0.25,
  });
  const logGeo = new CylinderGeometry(0.07, 0.09, 0.9, 7);
  for (let i = 0; i < 4; i++) {
    const log = new Mesh(logGeo, i % 2 ? bark : char);
    const a = (i / 4) * Math.PI * 2;
    log.position.set(Math.cos(a) * 0.18, 0.2, Math.sin(a) * 0.18);
    log.rotation.set(0, -a, 0);
    log.rotateZ(Math.PI / 2 - 0.55);
    root.add(log);
  }
  const stone = new MeshStandardMaterial({ color: '#2f3132', roughness: 0.85 });
  const rng = createRng('stones');
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rng.float(-0.3, 0.3);
    const s = new Mesh(new DodecahedronGeometry(rng.float(0.1, 0.16), 0), stone);
    s.position.set(Math.cos(a) * 0.62, 0.06, Math.sin(a) * 0.62);
    s.rotation.set(rng.float(0, 3), rng.float(0, 3), 0);
    s.scale.y = 0.7;
    root.add(s);
  }
  const embers = new MeshBasicMaterial({ color: glow(PALETTE.ember, 2.2) });
  const bed = new Mesh(new SphereGeometry(0.32, 12, 6), embers);
  bed.scale.y = 0.18;
  bed.position.y = 0.04;
  root.add(bed);
  const flames: Mesh[] = [];
  const flameCols = [
    glow(PALETTE.ember, 1.6),
    glow(PALETTE.ember, 2.2),
    glow(PALETTE.flameCore, 2.4),
  ];
  [0.55, 0.42, 0.26].forEach((h, i) => {
    const f = new Mesh(
      new ConeGeometry(0.2 - i * 0.05, h, 8, 1, true),
      new MeshBasicMaterial({
        color: flameCols[i]!,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    f.position.y = 0.12 + h / 2;
    f.castShadow = false;
    flames.push(f);
    root.add(f);
  });
  shadowed(root, true, true);
  for (const f of flames) f.castShadow = false;
  bed.castShadow = false;
  return { root, flames, embers };
}

/** A battered A-frame tent: sagging, torn canvas with a flap hanging open. */
export function createTent(): Group {
  const root = new Group();
  const canvas = new MeshStandardMaterial({ color: '#5a554a', roughness: 0.95, side: DoubleSide });
  const length = 2.2;
  const half = 0.85;
  const height = 1.15;
  const panel = (side: 1 | -1) => {
    const geo = new PlaneGeometry(length, Math.hypot(half, height), 10, 4);
    const pos = geo.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      const u = pos.getX(i) / length + 0.5;
      const v = pos.getY(i) / Math.hypot(half, height) + 0.5;
      // Sag in the middle of the ridge and ripple the canvas.
      pos.setZ(
        i,
        Math.sin(u * Math.PI) * Math.sin(v * Math.PI) * 0.09 * side +
          Math.sin(u * 17 + v * 5) * 0.012,
      );
    }
    geo.computeVertexNormals();
    const m = new Mesh(geo, canvas);
    m.rotation.order = 'YXZ';
    m.rotation.y = Math.PI / 2;
    m.rotation.x = side * -Math.atan2(half, height);
    m.position.set(side * half * 0.5, height / 2, 0);
    return m;
  };
  root.add(panel(1), panel(-1));
  // Back wall triangle.
  const tri = new BufferGeometry();
  tri.setAttribute(
    'position',
    new Float32BufferAttribute([-half, 0, 0, half, 0, 0, 0, height, 0], 3),
  );
  tri.computeVertexNormals();
  const back = new Mesh(tri, canvas);
  back.position.z = -length / 2;
  root.add(back);
  // A torn front flap, half fallen open.
  const flapGeo = new BufferGeometry();
  flapGeo.setAttribute(
    'position',
    new Float32BufferAttribute(
      [0, 0, 0, half, 0, 0, 0.05, height, 0, half, 0, 0, 0.6, 0.35, 0, 0.05, height, 0],
      3,
    ),
  );
  flapGeo.computeVertexNormals();
  const flap = new Mesh(flapGeo, canvas);
  flap.position.set(0, 0, length / 2);
  flap.rotation.y = -1.1;
  root.add(flap);
  const pole = new MeshStandardMaterial({ color: '#3a2c20', roughness: 0.9 });
  const ridge = new Mesh(new CylinderGeometry(0.025, 0.025, length + 0.2, 6), pole);
  ridge.rotation.x = Math.PI / 2;
  ridge.position.y = height - 0.06;
  root.add(ridge);
  for (const z of [-length / 2 - 0.05, length / 2 + 0.05]) {
    const p = new Mesh(new CylinderGeometry(0.025, 0.025, height, 6), pole);
    p.position.set(0, height / 2, z);
    root.add(p);
  }
  return shadowed(root);
}

function scatter(
  rng: Rng,
  count: number,
  rMin: number,
  rMax: number,
  avoid: (x: number, z: number) => boolean,
) {
  const out: { x: number; z: number; s: number; rot: number }[] = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 20) {
    const a = rng.float(0, Math.PI * 2);
    const r = Math.sqrt(rng.float(rMin * rMin, rMax * rMax));
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (avoid(x, z)) continue;
    out.push({ x, z, s: rng.float(0.8, 1.35), rot: rng.float(0, Math.PI * 2) });
  }
  return out;
}

const inStream = (x: number, z: number) => Math.abs(x - (11 + Math.sin(z * 0.08) * 3)) < 4;

/** Instanced pines in a near and a far layer (far pines are larger and colder). */
export function createPines(): { root: Group; near: InstancedMesh[]; far: InstancedMesh[] } {
  const root = new Group();
  const rng = createRng('pines');
  const make = (n: number, rMin: number, rMax: number, color: string, scale: number) => {
    const spots = scatter(rng, n, rMin, rMax, inStream);
    const trunk = new InstancedMesh(
      new CylinderGeometry(0.12, 0.28, 1, 6),
      new MeshStandardMaterial({ color: '#17120e', roughness: 1 }),
      spots.length,
    );
    const canopy = new InstancedMesh(
      new ConeGeometry(1, 1, 7),
      new MeshStandardMaterial({ color, roughness: 1 }),
      spots.length * 3,
    );
    const m = new Matrix4();
    const q = new Quaternion();
    const up = new Vector3(0, 1, 0);
    spots.forEach((p, i) => {
      const s = p.s * scale;
      const y = groundHeight(p.x, p.z);
      q.setFromAxisAngle(up, p.rot);
      m.compose(new Vector3(p.x, y + 1.5 * s, p.z), q, new Vector3(s, 3 * s, s));
      trunk.setMatrixAt(i, m);
      for (let k = 0; k < 3; k++) {
        const w = (2.2 - k * 0.55) * s;
        const h = (3.2 - k * 0.5) * s;
        m.compose(new Vector3(p.x, y + (2.2 + k * 1.9) * s + h / 2, p.z), q, new Vector3(w, h, w));
        canopy.setMatrixAt(i * 3 + k, m);
      }
    });
    shadowed(trunk);
    shadowed(canopy);
    root.add(trunk, canopy);
    return [trunk, canopy];
  };
  const near = make(90, 13, 34, PALETTE.pine, 1);
  const far = make(170, 36, 80, PALETTE.farPine, 1.5);
  for (const f of far) f.castShadow = false;
  return { root, near, far };
}

/** Fallen logs, broken branches and stumps around the clearing. */
export function createDeadfall(): Group {
  const root = new Group();
  const rng = createRng('deadfall');
  const wood = new MeshStandardMaterial({ color: '#241c15', roughness: 1 });
  const pale = new MeshStandardMaterial({ color: '#3b342c', roughness: 1 });
  for (const p of scatter(rng, 9, 4.5, 16, inStream)) {
    const len = rng.float(2, 4.5);
    const log = new Mesh(
      new CylinderGeometry(0.14 * p.s, 0.2 * p.s, len, 7),
      rng.float(0, 1) < 0.3 ? pale : wood,
    );
    log.position.set(p.x, groundHeight(p.x, p.z) + 0.14 * p.s, p.z);
    log.rotation.set(0, p.rot, Math.PI / 2 + rng.float(-0.08, 0.08));
    root.add(log);
  }
  for (const p of scatter(rng, 26, 3, 18, inStream)) {
    const b = new Mesh(new CylinderGeometry(0.02, 0.035, rng.float(0.6, 1.4), 5), wood);
    b.position.set(p.x, groundHeight(p.x, p.z) + 0.03, p.z);
    b.rotation.set(rng.float(1.3, 1.8), p.rot, 0);
    root.add(b);
  }
  for (const p of scatter(rng, 5, 6, 15, inStream)) {
    const s = new Mesh(new CylinderGeometry(0.22, 0.3, 0.45, 8), wood);
    s.position.set(p.x, groundHeight(p.x, p.z) + 0.2, p.z);
    root.add(s);
  }
  return shadowed(root);
}

/**
 * Real-life chihuahua size (bible: about 20–25 cm at the shoulder). They read through their
 * glowing eyes, big ears and silhouette, never through scale.
 */
export const CHIHUAHUA_SHOULDER_HEIGHT = 0.23;
/** Height of the top of the back in the stand-in's model units, before scaling. */
const CHIHUAHUA_MODEL_SHOULDER = 0.3525;
/** Display scale that puts the stand-in at `CHIHUAHUA_SHOULDER_HEIGHT`. */
export const CHIHUAHUA_SCALE = CHIHUAHUA_SHOULDER_HEIGHT / CHIHUAHUA_MODEL_SHOULDER;

/**
 * Placeholder chihuahua (silhouette from the design page): compact body,
 * enormous ears, low brow, glowing flame-core eyes. Modelled in loose units and shown at
 * `CHIHUAHUA_SCALE`, so the back is `CHIHUAHUA_SHOULDER_HEIGHT` above the ground.
 */
export function createChihuahua(): { root: Group; eyes: MeshBasicMaterial } {
  const root = new Group();
  const coat = new MeshStandardMaterial({ color: PALETTE.chihuahuaBrown, roughness: 0.8 });
  const tan = new MeshStandardMaterial({ color: PALETTE.chihuahuaTan, roughness: 0.8 });
  // Tan body and face catch the firelight; brown ears, legs and tail keep the silhouette.
  const body = new Mesh(new SphereGeometry(0.15, 12, 8), tan);
  body.name = 'body';
  body.scale.set(0.8, 0.75, 1.25);
  body.position.set(0, 0.24, 0);
  const head = new Mesh(new SphereGeometry(0.1, 12, 8), tan);
  head.position.set(0, 0.38, 0.17);
  const snout = new Mesh(new ConeGeometry(0.045, 0.09, 8), tan);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, 0.35, 0.28);
  const earGeo = new ConeGeometry(0.055, 0.2, 6);
  for (const s of [-1, 1]) {
    const ear = new Mesh(earGeo, coat);
    ear.position.set(s * 0.075, 0.52, 0.13);
    ear.rotation.set(-0.15, 0, -s * 0.45);
    root.add(ear);
    const leg = new Mesh(new CylinderGeometry(0.02, 0.018, 0.2, 5), coat);
    leg.position.set(s * 0.06, 0.1, 0.1);
    const back = leg.clone();
    back.position.z = -0.12;
    root.add(leg, back);
  }
  const tail = new Mesh(new CylinderGeometry(0.012, 0.02, 0.18, 5), coat);
  tail.position.set(0, 0.34, -0.2);
  tail.rotation.x = -0.7;
  const eyes = new MeshBasicMaterial({ color: glow(PALETTE.flameCore, 3) });
  for (const s of [-1, 1]) {
    const eye = new Mesh(new SphereGeometry(0.02, 8, 6), eyes);
    eye.position.set(s * 0.042, 0.4, 0.255);
    eye.castShadow = false;
    root.add(eye);
    const brow = new Mesh(
      new CylinderGeometry(0.008, 0.008, 0.05, 4),
      new MeshStandardMaterial({ color: '#1b120c' }),
    );
    brow.rotation.z = Math.PI / 2 + s * 0.4;
    brow.position.set(s * 0.042, 0.425, 0.25);
    root.add(brow);
  }
  const snoutTip = new Mesh(
    new SphereGeometry(0.014, 6, 4),
    new MeshStandardMaterial({ color: '#1b120c' }),
  );
  snoutTip.position.set(0, 0.35, 0.325);
  root.add(body, head, snout, snoutTip, tail);
  root.scale.setScalar(CHIHUAHUA_SCALE);
  shadowed(root);
  return { root, eyes };
}

/**
 * The Hollowman stand-in (design page silhouette): about 2.6 m, impossibly thin limbs, a
 * split-bark mask, and an open chest cavity of dead leaves and roots that gives off no light.
 * His small cold eyes are his only point of light; everything else reads as silhouette.
 */
export function createHollowman(): { root: Group; eyes: MeshBasicMaterial } {
  const root = new Group();
  const black = new MeshStandardMaterial({ color: '#050607', roughness: 1 });
  const bark = new MeshStandardMaterial({ color: '#1a1612', roughness: 1 });
  const limb = (r0: number, r1: number, len: number) =>
    new Mesh(new CylinderGeometry(r1, r0, len, 6), black);
  for (const s of [-1, 1]) {
    const leg = limb(0.05, 0.035, 1.25);
    leg.position.set(s * 0.1, 0.62, 0);
    leg.rotation.z = s * 0.04;
    const arm = limb(0.045, 0.022, 1.45);
    arm.position.set(s * 0.34, 1.45, 0.03);
    arm.rotation.z = s * 0.2;
    const finger = limb(0.012, 0.004, 0.32);
    finger.position.set(s * 0.5, 0.65, 0.05);
    finger.rotation.z = s * 0.25;
    root.add(leg, arm, finger);
  }
  const torso = new Mesh(new CylinderGeometry(0.2, 0.11, 1.05, 7), black);
  torso.position.y = 1.72;
  const neck = limb(0.04, 0.03, 0.22);
  neck.position.y = 2.33;
  const headGeo = new SphereGeometry(0.13, 10, 8);
  for (const s of [-1, 1]) {
    // Split-bark mask: two halves with a crack between.
    const half = new Mesh(headGeo, bark);
    half.scale.set(0.5, 1.35, 0.9);
    half.position.set(s * 0.045, 2.5, 0);
    half.rotation.z = s * 0.06;
    root.add(half);
  }
  // The open chest: a dark hollow (pure black, no light of its own) ringed by dead leaves,
  // with roots threaded through it.
  const hollow = new Mesh(
    new SphereGeometry(0.1, 12, 8),
    new MeshBasicMaterial({ color: '#000000' }),
  );
  hollow.scale.set(1, 1.4, 0.45);
  hollow.position.set(0, 1.85, 0.13);
  const leaf = new MeshStandardMaterial({ color: '#2a2216', roughness: 1, side: DoubleSide });
  const rootBark = new MeshStandardMaterial({ color: '#16120d', roughness: 1 });
  const rng = createRng('hollow-leaves');
  for (let i = 0; i < 22; i++) {
    const l = new Mesh(new PlaneGeometry(0.06, 0.035), leaf);
    const a = rng.float(0, Math.PI * 2);
    const r = rng.float(0.09, 0.13);
    l.position.set(Math.cos(a) * r, 1.85 + Math.sin(a) * r * 1.35, 0.14 + rng.float(-0.02, 0.03));
    l.rotation.set(rng.float(0, 3), rng.float(0, 3), rng.float(0, 3));
    root.add(l);
  }
  for (let i = 0; i < 5; i++) {
    const r = new Mesh(new CylinderGeometry(0.004, 0.009, rng.float(0.18, 0.3), 4), rootBark);
    r.position.set(rng.float(-0.07, 0.07), 1.85 + rng.float(-0.1, 0.1), 0.15);
    r.rotation.set(rng.float(-0.4, 0.4), 0, rng.float(-1.2, 1.2));
    root.add(r);
  }
  // Small cold eyes, bright enough to bloom: the only light he gives off.
  const eyes = new MeshBasicMaterial({ color: glow(PALETTE.hollowEyes, 4) });
  for (const s of [-1, 1]) {
    const e = new Mesh(new SphereGeometry(0.013, 8, 6), eyes);
    e.position.set(s * 0.036, 2.53, 0.105);
    root.add(e);
  }
  root.add(torso, neck, hollow);
  shadowed(root);
  return { root, eyes };
}
