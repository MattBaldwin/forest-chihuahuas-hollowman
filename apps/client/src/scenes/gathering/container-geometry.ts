import type { ContainerForm } from '@fch/content';
import { createRng, type Rng } from '@fch/shared';
import { type BufferGeometry, Color, Euler, Matrix4, Vector3 } from 'three';
import { MeshBuilder } from '../flora/mesh-builder';

/**
 * Procedural models of lootable containers (#37), in metres, origin on the ground, +Z forward:
 * a weathered supply crate, a camper's backpack and a hard cooler, each closed and searched.
 * Seeded and built from rounded boxes with painted vertex colours, so they need no download and
 * draw with the scenery's own materials (no new shader programs).
 */

/** Which material a form is drawn with (see `container-view.ts`). */
export type ContainerSurface = 'WOOD' | 'PAINTED' | 'CANVAS';

export function containerSurface(form: ContainerForm): ContainerSurface {
  switch (form) {
    case 'CRATE':
      return 'WOOD';
    case 'COOLER':
      return 'PAINTED';
    default:
      return 'CANVAS';
  }
}

/** Paints a vertex from its model-space position and the face's outward direction. */
type Paint = (p: Vector3, face: Vector3) => Color;

export interface BoxOptions {
  /** Centre, in the part's own space (before `at`). */
  centre: Vector3;
  size: Vector3;
  /** Radius of the rounded edges (clamped to half the smallest side). */
  radius: number;
  /** Euler XYZ, radians, about the centre. */
  rotation?: Vector3;
  paint: Paint;
  /** Texture repeats per metre (grain size). */
  uvScale: number;
  /** Where in the texture the box's centre samples (default 0, 0). */
  uvOrigin?: readonly [number, number];
  /** Faces to leave out (outward direction), e.g. an open top. */
  skip?: readonly Vector3[];
}

const FACES = [
  new Vector3(1, 0, 0),
  new Vector3(-1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, -1, 0),
  new Vector3(0, 0, 1),
  new Vector3(0, 0, -1),
];

/**
 * Grid lines across one axis of a face: only at the rounded edges (a flat face needs no more),
 * with more steps round a big radius than a small one.
 */
function lines(h: number, r: number): number[] {
  const inner = h - r;
  const steps = r >= 0.03 ? [0, 0.42, 0.78, 1] : [0, 0.6, 1];
  const edge = steps.map((t) => inner + r * Math.sin((t * Math.PI) / 2));
  return [...edge.map((v) => -v).reverse(), ...edge].filter(
    (v, i, a) => i === 0 || v > (a[i - 1] as number) + 1e-6,
  );
}

/**
 * A box with rounded edges and corners: each face is a grid over the outer box whose points
 * are pulled onto the rounded shell, so neighbouring faces meet with matching normals.
 */
export function roundedBox(b: MeshBuilder, o: BoxOptions): void {
  const h = o.size.clone().multiplyScalar(0.5);
  const r = Math.max(0.002, Math.min(o.radius, h.x, h.y, h.z) * 0.999);
  const inner = h.clone().subScalar(r);
  const rot = new Matrix4().makeRotationFromEuler(
    new Euler(o.rotation?.x ?? 0, o.rotation?.y ?? 0, o.rotation?.z ?? 0),
  );
  const q = new Vector3();
  const c = new Vector3();
  for (const n of FACES) {
    if (o.skip?.some((s) => s.equals(n))) continue;
    // Two axes across the face, chosen so the quads wind outwards.
    const axis = Math.abs(n.x) > 0 ? 'x' : Math.abs(n.y) > 0 ? 'y' : 'z';
    const [ua, va] = (axis === 'x' ? ['z', 'y'] : axis === 'y' ? ['x', 'z'] : ['x', 'y']) as [
      'x' | 'y' | 'z',
      'x' | 'y' | 'z',
    ];
    const us = lines(h[ua], r);
    const vs = lines(h[va], r);
    const ids: number[][] = [];
    for (const v of vs) {
      const row: number[] = [];
      for (const u of us) {
        q.set(0, 0, 0);
        q[axis] = h[axis] * n[axis];
        q[ua] = u;
        q[va] = v;
        c.set(
          Math.max(-inner.x, Math.min(inner.x, q.x)),
          Math.max(-inner.y, Math.min(inner.y, q.y)),
          Math.max(-inner.z, Math.min(inner.z, q.z)),
        );
        const d = q.clone().sub(c);
        const len = d.length();
        const p = len > 1e-9 ? c.clone().addScaledVector(d, r / len) : q.clone();
        const local = p.clone();
        p.applyMatrix4(rot).add(o.centre);
        const [u0, v0] = o.uvOrigin ?? [0, 0];
        row.push(b.vertex(p, o.paint(local, n), u0 + u * o.uvScale, v0 + v * o.uvScale));
      }
      ids.push(row);
    }
    // Quads wind along u then v, facing u × v: flip the faces where that points inwards.
    const e = (k: 'x' | 'y' | 'z') =>
      new Vector3(k === 'x' ? 1 : 0, k === 'y' ? 1 : 0, k === 'z' ? 1 : 0);
    const flip = new Vector3().crossVectors(e(ua), e(va)).dot(n) < 0;
    for (let j = 0; j + 1 < vs.length; j++) {
      for (let i = 0; i + 1 < us.length; i++) {
        const a = ids[j]![i]!;
        const bb = ids[j]![i + 1]!;
        const cc = ids[j + 1]![i + 1]!;
        const d = ids[j + 1]![i]!;
        if (flip) b.quad(a, d, cc, bb);
        else b.quad(a, bb, cc, d);
      }
    }
  }
}

const v3 = (x: number, y: number, z: number) => new Vector3(x, y, z);

/** Varies a colour's lightness by `amount` (−1..1) in steps a weathered surface shows. */
const tone = (c: Color, amount: number) => c.clone().offsetHSL(0, -0.02 * amount, amount * 0.07);

// ---------------------------------------------------------------------------------------------
// Supply crate: slatted pine boards, darker corner posts, the lid prised off when searched.

const CRATE = { w: 0.72, h: 0.5, d: 0.5, wall: 0.035 };
const PINE = new Color('#a27b52');
const POST = new Color('#6b4a2e');
const INSIDE = new Color('#2a1d14');

function crate(b: MeshBuilder, open: boolean, rng: Rng): void {
  const { w, h, d, wall } = CRATE;
  const slats = 4;
  const tones = Array.from({ length: slats * 4 }, () => rng.float(-1, 1));
  // Each board a little lighter or darker, a dark seam between boards, the inside in shadow.
  const boards: Paint = (p, face) => {
    const y = p.y + h / 2; // p is local to the wall, and walls are centred at h/2
    const slat = Math.min(slats - 1, Math.max(0, Math.floor((y / h) * slats)));
    const within = (y / h) * slats - slat;
    const seam = within < 0.06 || within > 0.94;
    const side = FACES.findIndex((f) => f.equals(face));
    const base = tone(PINE, tones[(slat + side * slats) % tones.length]!);
    return seam ? tone(base, -2.4) : base;
  };
  const inner =
    (outward: Vector3): Paint =>
    (_p, face) =>
      face.dot(outward) < -0.5 ? INSIDE.clone() : tone(PINE, 0.4);
  // Four walls: the slatted outside, the shadowed inside.
  const walls: [Vector3, Vector3, Vector3][] = [
    [v3(0, h / 2, d / 2 - wall / 2), v3(w, h, wall), v3(0, 0, 1)],
    [v3(0, h / 2, -d / 2 + wall / 2), v3(w, h, wall), v3(0, 0, -1)],
    [v3(w / 2 - wall / 2, h / 2, 0), v3(wall, h, d - 2 * wall), v3(1, 0, 0)],
    [v3(-w / 2 + wall / 2, h / 2, 0), v3(wall, h, d - 2 * wall), v3(-1, 0, 0)],
  ];
  for (const [centre, size, out] of walls) {
    const outside = boards;
    const inside = inner(out);
    roundedBox(b, {
      centre,
      size,
      radius: 0.006,
      paint: (p, face) => (face.dot(out) > 0.5 ? outside(p, face) : inside(p, face)),
      uvScale: 3,
    });
  }
  // The floor, seen through the open top.
  roundedBox(b, {
    centre: v3(0, 0.03, 0),
    size: v3(w - 2 * wall, 0.03, d - 2 * wall),
    radius: 0.005,
    paint: () => INSIDE.clone(),
    uvScale: 3,
  });
  // Corner posts, proud of the boards.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      roundedBox(b, {
        centre: v3(sx * (w / 2 - 0.02), h / 2, sz * (d / 2 - 0.02)),
        size: v3(0.06, h + 0.012, 0.06),
        radius: 0.012,
        paint: (_p, face) => tone(POST, face.y > 0 ? 0.8 : rng.float(-0.4, 0.4)),
        uvScale: 3,
      });
    }
  }
  // The lid: on top, or prised off and leaning against the crate's side.
  const lid = (centre: Vector3, rotation: Vector3) => {
    roundedBox(b, {
      centre,
      size: v3(w + 0.03, 0.035, d + 0.03),
      radius: 0.008,
      rotation,
      paint: (p) => {
        const slat = Math.floor(((p.z + d / 2) / d) * 3);
        const within = ((p.z + d / 2) / d) * 3 - slat;
        const base = tone(PINE, tones[slat + 1]! * 0.8 + 0.3);
        return within < 0.05 || within > 0.95 ? tone(base, -2.2) : base;
      },
      uvScale: 3,
    });
    // Two battens across the lid.
    for (const sx of [-0.3, 0.3]) {
      const off = v3(sx * w, 0.03, 0).applyEuler(new Euler(rotation.x, rotation.y, rotation.z));
      roundedBox(b, {
        centre: centre.clone().add(off),
        size: v3(0.06, 0.025, d),
        radius: 0.008,
        rotation,
        paint: () => tone(POST, 0.6),
        uvScale: 3,
      });
    }
  };
  // Leaning on the front: its top edge against the boards, its foot on the ground in front.
  if (open) lid(v3(0.03, 0.28, d / 2 + 0.14), v3(1.18, 0, 0.04));
  else lid(v3(0, h + 0.018, 0), v3(0, 0, 0));
}

// ---------------------------------------------------------------------------------------------
// Cooler: a teal hard-shell body, an off-white lid, grey handles; searched, the lid hangs open.

/**
 * Moulded and woven surfaces sample one smooth patch of the scenery's stone maps: a light, neutral
 * grey with a flat normal (found by measuring `stonePixels`; the texture is not flipped), so their
 * painted colours carry the look and no grain shows. `SMOOTH` keeps a whole model inside it.
 */
const SMOOTH = 0.02;
const SMOOTH_PATCH = [31 / 256, 177 / 256] as const;

const COOLER = { w: 0.62, h: 0.36, d: 0.4, wall: 0.045 };
const SHELL = new Color('#1f9aa6');
const LID = new Color('#f2ede2');
const TRIM = new Color('#4b4e50');
const LINER = new Color('#c9c4b6');

function cooler(b: MeshBuilder, open: boolean, rng: Rng): void {
  const { w, h, d, wall } = COOLER;
  const scuff =
    (c: Color): Paint =>
    (p) =>
      tone(
        c,
        (Math.sin(p.x * 23 + p.z * 17) + Math.sin(p.y * 31 - p.x * 7)) * 0.25 +
          rng.float(-0.15, 0.15),
      );
  // The shell as walls (so the inside shows when open) and a floor.
  const walls: [Vector3, Vector3, Vector3][] = [
    [v3(0, h / 2, d / 2 - wall / 2), v3(w, h, wall), v3(0, 0, 1)],
    [v3(0, h / 2, -d / 2 + wall / 2), v3(w, h, wall), v3(0, 0, -1)],
    [v3(w / 2 - wall / 2, h / 2, 0), v3(wall, h, d - 2 * wall + 0.01), v3(1, 0, 0)],
    [v3(-w / 2 + wall / 2, h / 2, 0), v3(wall, h, d - 2 * wall + 0.01), v3(-1, 0, 0)],
  ];
  const outside = scuff(SHELL);
  for (const [centre, size, out] of walls) {
    roundedBox(b, {
      centre,
      size,
      radius: 0.018,
      paint: (p, face) =>
        face.dot(out) < -0.5 ? tone(LINER, -1.5) : face.y > 0.5 ? tone(LINER, 0) : outside(p, face),
      uvScale: SMOOTH,
      uvOrigin: SMOOTH_PATCH,
    });
  }
  roundedBox(b, {
    centre: v3(0, 0.03, 0),
    size: v3(w - 0.02, 0.06, d - 0.02),
    radius: 0.02,
    paint: (_p, face) => (face.y > 0.5 ? tone(LINER, -2.5) : outside(_p, face)),
    uvScale: SMOOTH,
    uvOrigin: SMOOTH_PATCH,
  });
  // Handles on the ends.
  for (const sx of [-1, 1]) {
    roundedBox(b, {
      centre: v3(sx * (w / 2 + 0.018), h * 0.72, 0),
      size: v3(0.035, 0.05, d * 0.45),
      radius: 0.012,
      paint: () => tone(TRIM, rng.float(-0.3, 0.3)),
      uvScale: SMOOTH,
      uvOrigin: SMOOTH_PATCH,
    });
  }
  // The lid, closed, or swung open on its back hinge.
  const hinge = v3(0, h, -d / 2);
  const angle = open ? -1.95 : 0;
  const lidAt = (y: number, z: number) =>
    v3(0, y, z)
      .applyEuler(new Euler(angle, 0, 0))
      .add(hinge);
  roundedBox(b, {
    centre: lidAt(0.03, d / 2),
    size: v3(w + 0.02, 0.06, d + 0.02),
    radius: 0.022,
    rotation: v3(angle, 0, 0),
    paint: (p, face) => (face.y < -0.5 ? tone(LINER, -0.5) : scuff(LID)(p, face)),
    uvScale: SMOOTH,
    uvOrigin: SMOOTH_PATCH,
  });
  // A latch at the front of the lid.
  roundedBox(b, {
    centre: lidAt(0.0, d + 0.012),
    size: v3(0.09, 0.05, 0.02),
    radius: 0.006,
    rotation: v3(angle, 0, 0),
    paint: () => tone(TRIM, 0.4),
    uvScale: SMOOTH,
    uvOrigin: SMOOTH_PATCH,
  });
}

// ---------------------------------------------------------------------------------------------
// Backpack: lying on its back, a soft canvas body, a flap over the top, a front pocket and
// straps; searched, the flap is thrown back and the body has slumped.

const CANVAS = new Color('#b5482c');
const POCKET = new Color('#9a3b24');
const STRAP = new Color('#2c2824');
const BUCKLE = new Color('#8f8a7c');

function backpack(b: MeshBuilder, open: boolean, rng: Rng): void {
  const w = 0.38;
  const t = open ? 0.17 : 0.23;
  const len = 0.52;
  const weave =
    (c: Color): Paint =>
    (p) =>
      tone(c, Math.sin(p.x * 140) * Math.sin(p.z * 140) * 0.35 + rng.float(-0.2, 0.2));
  // The body, lying with its back on the ground and its top towards +Z.
  roundedBox(b, {
    centre: v3(0, t / 2, 0),
    size: v3(w, t, len),
    radius: 0.095,
    paint: weave(CANVAS),
    uvScale: SMOOTH,
    uvOrigin: SMOOTH_PATCH,
  });
  // A front pocket on the upward face.
  roundedBox(b, {
    centre: v3(0, t + 0.025, -0.06),
    size: v3(w * 0.7, 0.07, len * 0.42),
    radius: 0.03,
    paint: weave(POCKET),
    uvScale: SMOOTH,
    uvOrigin: SMOOTH_PATCH,
  });
  // Two shoulder straps, running under the pack from top to bottom, showing at the sides.
  for (const sx of [-1, 1]) {
    roundedBox(b, {
      centre: v3(sx * w * 0.3, 0.012, 0.02),
      size: v3(0.05, 0.024, len * 0.95),
      radius: 0.01,
      paint: () => tone(STRAP, rng.float(-0.3, 0.3)),
      uvScale: SMOOTH,
      uvOrigin: SMOOTH_PATCH,
    });
  }
  // The flap: folded over the top and down the front, or thrown back onto the ground.
  const flapCentre = open ? v3(0, 0.02, len / 2 + 0.17) : v3(0, t + 0.02, len / 2 - 0.1);
  const flapRot = open ? v3(0.08, 0, 0) : v3(-0.18, 0, 0);
  roundedBox(b, {
    centre: flapCentre,
    size: v3(w * 0.92, 0.035, 0.26),
    radius: 0.016,
    rotation: flapRot,
    paint: weave(tone(CANVAS, -0.6)),
    uvScale: SMOOTH,
    uvOrigin: SMOOTH_PATCH,
  });
  // Flap straps and buckles.
  for (const sx of [-1, 1]) {
    const strapCentre = flapCentre.clone().add(v3(sx * w * 0.22, 0.022, open ? 0.02 : -0.04));
    roundedBox(b, {
      centre: strapCentre,
      size: v3(0.03, 0.012, 0.2),
      radius: 0.005,
      rotation: flapRot,
      paint: () => tone(STRAP, 0),
      uvScale: SMOOTH,
      uvOrigin: SMOOTH_PATCH,
    });
    roundedBox(b, {
      centre: strapCentre.clone().add(v3(0, 0.008, open ? 0.08 : -0.09)),
      size: v3(0.042, 0.012, 0.03),
      radius: 0.004,
      rotation: flapRot,
      paint: () => tone(BUCKLE, 0.5),
      uvScale: SMOOTH,
      uvOrigin: SMOOTH_PATCH,
    });
  }
  // A carry loop at the top.
  roundedBox(b, {
    centre: v3(0, t * 0.6, len / 2 + 0.01),
    size: v3(0.1, 0.02, 0.04),
    radius: 0.008,
    paint: () => tone(STRAP, 0.3),
    uvScale: SMOOTH,
    uvOrigin: SMOOTH_PATCH,
  });
}

const BUILDERS: Record<ContainerForm, (b: MeshBuilder, open: boolean, rng: Rng) => void> = {
  CRATE: crate,
  COOLER: cooler,
  BACKPACK: backpack,
};

/** A container's model, closed or searched. Seeded: every build is the same. */
export function buildContainerGeometry(form: ContainerForm, searched: boolean): BufferGeometry {
  const b = new MeshBuilder();
  BUILDERS[form](b, searched, createRng(`container:${form}`));
  return b.build();
}
