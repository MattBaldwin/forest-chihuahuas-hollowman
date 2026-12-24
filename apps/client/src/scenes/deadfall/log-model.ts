import { createRng, type Rng } from '@fch/shared';
import { BufferAttribute, type BufferGeometry, Color, Vector3 } from 'three';
import { MeshBuilder, shade } from '../flora/mesh-builder';
import { endGrain, fbm, type Ring, tube, valueNoise } from '../gathering/node-geometry';

/**
 * Deadfall log models (#247): round, tapered, gently bent hardwood trunks with broken limb stubs,
 * a sawn end showing its growth rings and a snapped end of splinters.
 *
 * A model is built once per variant at a reference radius and drawn instanced: each log scales
 * one to its own radius and length. Its frame matches the log's capsule collider (`logCollider`
 * in `@fch/worldgen`): the axis runs along local +Y, centred on the origin. Seen through that
 * rotation, local +X points down into the ground (for a level log), so the underside is
 * the +X side. It is kept straight at x = R0, so the whole length rests on the ground the log
 * was fitted to, whatever the taper. Bark colour comes from the scanned texture; moss and damp
 * are added by the material in world space (`log-material.ts`).
 */

/** Reference radius the models are built at, in metres. */
export const LOG_MODEL_RADIUS = 0.3;
/** Length over radius of the model variants: each log takes the nearest (log scale). */
export const LOG_ASPECTS = [10, 17, 30] as const;
/** Shape variants per aspect (bend, taper, limb stubs, end splinters). */
export const LOG_SHAPES = 2;

export type LogDetail = 'NEAR' | 'FAR';

interface DetailSpec {
  sides: number;
  /** Ring spacing along the trunk, in metres at the reference radius. */
  step: number;
  limbs: boolean;
}

const DETAIL: Record<LogDetail, DetailSpec> = {
  NEAR: { sides: 22, step: 0.22, limbs: true },
  FAR: { sides: 9, step: 1.2, limbs: false },
};

/** A sawn face gone grey-brown in the weather (#247 review: darker than fresh heartwood). */
const WOOD = new Color('#8f7a5e');
/** A break that has stood out in the weather: grey-brown, darker than fresh heartwood. */
const WEATHERED = new Color('#8d7b64');
/** The torn fibres deep in a break, a little less weathered. */
const TORN = new Color('#9c8666');
/** Bark is coloured by its texture; vertex colours only add a little mottling. */
const BARK = new Color('#ffffff');

/** The aspect variant a log of this length and radius is drawn with. */
export function aspectIndex(length: number, radius: number): number {
  const a = Math.log(length / radius);
  let best = 0;
  for (let i = 1; i < LOG_ASPECTS.length; i++) {
    if (Math.abs(Math.log(LOG_ASPECTS[i]!) - a) < Math.abs(Math.log(LOG_ASPECTS[best]!) - a)) {
      best = i;
    }
  }
  return best;
}

/** Model length of an aspect variant, in metres. */
export function modelLength(aspect: number): number {
  return (LOG_ASPECTS[aspect] ?? LOG_ASPECTS[0]) * LOG_MODEL_RADIUS;
}

/**
 * Build one log model. Vertex attribute `wood` is 1 on end grain and splinters (bare wood,
 * coloured by the vertex colour alone) and 0 on bark.
 */
export function buildLogModel(aspect: number, shape: number, detail: LogDetail): BufferGeometry {
  const spec = DETAIL[detail];
  const rng = createRng(`deadfall-log/${aspect}/${shape}`);
  const R = LOG_MODEL_RADIUS;
  const L = modelLength(aspect);
  const b = new MeshBuilder();
  const woodRanges: [number, number][] = [];
  const tubes: Ring[][] = [];
  const wood = (fn: () => void) => {
    const from = b.vertexCount;
    fn();
    woodRanges.push([from, b.vertexCount]);
  };

  // The broken end's longest splinter reaches under 1.7 radii past its last ring (see
  // `splintered`): end the bark short of the collider's length L, so the splinters stay
  // within a radius of its capsule.
  const y0 = -L / 2;
  const y1 = L / 2 - R * 0.55;
  const taper = rng.float(0.74, 0.86);
  const sag = R * rng.float(0.04, 0.12) * (aspect + 1) * 0.5;
  const bow = R * rng.float(-0.5, 0.5) * (aspect + 1) * 0.3;
  const seed = 40 + aspect * 7 + shape * 3;
  const rings = Math.max(4, Math.ceil((y1 - y0) / spec.step) + 1);
  const path: Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1);
    // Butt to crown: a slight flare at the butt, then a steady taper with a few swellings.
    const flare = 1 + 0.08 * Math.max(0, 1 - t * 6) ** 2;
    const swell = 1 + (valueNoise(t * 5, shape, aspect, seed) - 0.5) * 0.08;
    const ri = Math.min(R, R * (1 - (1 - taper) * t) * swell * flare * 0.97);
    // The underside stays on the line x = R (the ground); sag only sinks the middle deeper.
    const bend = Math.sin(t * Math.PI);
    path.push(new Vector3(R - ri + sag * bend, y0 + (y1 - y0) * t, bow * bend));
    radii.push(ri);
  }
  const mottle = (p: Vector3) => {
    const k = 0.84 + fbm(p, 1.3, seed) * 0.2;
    return BARK.clone().multiplyScalar(k);
  };
  const body = tube(b, path, radii, {
    sides: spec.sides,
    paint: (p) => mottle(p),
    // Low, broad lumps in the silhouette; the scanned normal map carries the bark plates.
    bump: (p) => 1 + (fbm(p, 2.2, seed + 5) - 0.5) * (detail === 'NEAR' ? 0.09 : 0.05),
    density: 1.6,
  });
  tubes.push(body);
  wood(() => endGrain(b, body[0]!, WOOD, rng, true));
  wood(() => splintered(b, body[body.length - 1]!, rng, 2, 4));

  if (spec.limbs) {
    // Broken limbs: two or three stubs on the upper half (never into the ground), each snapped.
    const count = 2 + (shape % 2);
    for (let k = 0; k < count; k++) {
      const t = rng.float(0.2, 0.85);
      const at = body[Math.round(t * (body.length - 1))]!;
      // Around the top: −X is up. Angle from straight up, either side.
      const ang = rng.float(-1.25, 1.25);
      const out = new Vector3(-Math.cos(ang), 0, Math.sin(ang));
      const dir = out.clone().addScaledVector(at.fwd, rng.float(0.3, 0.9)).normalize();
      const lr = at.radius * rng.float(0.2, 0.32);
      const len = at.radius * rng.float(0.45, 0.8);
      const from = at.centre.clone().addScaledVector(out, at.radius * 0.6);
      const mid = from.clone().addScaledVector(dir, (at.radius * 0.4 + len) * 0.5);
      const end = from.clone().addScaledVector(dir, at.radius * 0.4 + len);
      const limb = tube(b, [from, mid, end], [lr * 1.15, lr, lr * 0.85], {
        sides: 9,
        paint: (p) => mottle(p),
        density: 1.6,
      });
      tubes.push(limb);
      wood(() => splintered(b, limb[limb.length - 1]!, rng, 0, 1));
    }
  }

  const g = b.build();
  // A tube's seam repeats its first vertex (for the texture's wrap); share their normals so no
  // line shows down the log.
  const nrm = g.getAttribute('normal') as BufferAttribute;
  const n = new Vector3();
  for (const rs of tubes) {
    for (const ring of rs) {
      const a = ring.ids[0]!;
      const z = ring.ids[ring.ids.length - 1]!;
      n.set(
        nrm.getX(a) + nrm.getX(z),
        nrm.getY(a) + nrm.getY(z),
        nrm.getZ(a) + nrm.getZ(z),
      ).normalize();
      nrm.setXYZ(a, n.x, n.y, n.z);
      nrm.setXYZ(z, n.x, n.y, n.z);
    }
  }
  const mask = new Float32Array(g.getAttribute('position').count);
  for (const [from, to] of woodRanges) mask.fill(1, from, to);
  g.setAttribute('wood', new BufferAttribute(mask, 1));
  // One material: drop the card group the builder always adds (logs have no cards).
  g.clearGroups();
  g.name = `deadfall-log-${aspect}-${shape}-${detail.toLowerCase()}`;
  return g;
}

/**
 * A weathered break across `ring` (#247 review): not a crown of even teeth but a greenstick
 * break, torn off on a slant so one side stands longer, with a ragged rim, pitted torn fibres
 * stepping down to the core, and only `min`..`max` thin splinters, each a separate sliver of
 * its own length and lean. Grey-brown and dark, as wood is after a season outside.
 */
function splintered(b: MeshBuilder, ring: Ring, rng: Rng, min: number, max: number): void {
  const sides = ring.ids.length - 1;
  const r = ring.radius;
  const lean = rng.float(0, Math.PI * 2);
  const slant = rng.float(0.15, 0.45);
  // How far the break stands out at rim angle `a`: higher on the side it tore from.
  const tear = (a: number) => (Math.cos(a - lean) * 0.5 + 0.5) * slant * r;
  // Fibres tear out in clumps a few teeth wide, not tooth by tooth: smooth noise round the rim.
  const seed = rng.int(0, 1_000_000);
  const clump = (a: number, k: number) => valueNoise(Math.cos(a) * 2.2, Math.sin(a) * 2.2, k, seed);
  const p = new Vector3();
  const teeth: number[] = [];
  const inner: number[] = [];
  for (let s = 0; s < sides; s++) {
    const a = (s / sides) * Math.PI * 2;
    const rim = b.positionOf(ring.ids[s]!);
    p.copy(ring.centre)
      .lerp(rim, rng.float(0.88, 0.97))
      .addScaledVector(ring.fwd, tear(a) + (clump(a, 1) ** 2 * 0.4 + rng.float(0, 0.04)) * r);
    teeth.push(b.vertex(p, shade(WEATHERED, rng.float(-0.9, 0.3)), s / sides, 0.5));
    p.copy(ring.centre)
      .lerp(rim, rng.float(0.42, 0.62))
      .addScaledVector(
        ring.fwd,
        tear(a) * 0.6 + ((clump(a, 2) - 0.35) * 0.3 + rng.float(-0.03, 0.03)) * r,
      );
    inner.push(b.vertex(p, shade(TORN, rng.float(-1.1, 0.2)), s / sides, 0.5));
  }
  const core = ring.centre.clone().addScaledVector(ring.fwd, slant * r * 0.45 + r * 0.04);
  const mid = b.vertex(core, shade(TORN, -0.8), 0.5, 0.5);
  for (let s = 0; s < sides; s++) {
    const s1 = (s + 1) % sides;
    b.quad(ring.ids[s]!, teeth[s]!, teeth[s1]!, ring.ids[s + 1]!);
    b.quad(teeth[s]!, inner[s]!, inner[s1]!, teeth[s1]!);
    b.tri(inner[s]!, mid, inner[s1]!);
  }
  // The splinters: thin slivers standing out of the break near the rim, uneven in length and
  // lean, never evenly spaced.
  const count = rng.int(min, max);
  for (let k = 0; k < count; k++) {
    const a = rng.float(0, Math.PI * 2);
    const radial = ring.side
      .clone()
      .multiplyScalar(Math.cos(a))
      .addScaledVector(ring.up, Math.sin(a));
    const tangent = new Vector3().crossVectors(ring.fwd, radial).normalize();
    const base = ring.centre
      .clone()
      .addScaledVector(radial, r * rng.float(0.62, 0.86))
      .addScaledVector(ring.fwd, tear(a));
    const width = r * rng.float(0.14, 0.26);
    const thick = r * rng.float(0.05, 0.09);
    const dir = ring.fwd
      .clone()
      .addScaledVector(tangent, rng.float(-0.35, 0.35))
      .addScaledVector(radial, rng.float(-0.1, 0.3))
      .normalize();
    const tip = base.clone().addScaledVector(dir, r * rng.float(0.35, 1.0));
    const colour = () => shade(WEATHERED, rng.float(-0.8, 0.4));
    const c0 = base.clone().addScaledVector(tangent, -width / 2);
    const c1 = base.clone().addScaledVector(tangent, width / 2);
    const c2 = base.clone().addScaledVector(radial, -thick);
    // A torn, blunt tip a third of the blade's width, not a needle point.
    const t0 = tip.clone().addScaledVector(tangent, -width * rng.float(0.1, 0.2));
    const t1 = tip.clone().addScaledVector(tangent, width * rng.float(0.1, 0.2));
    t1.addScaledVector(dir, r * rng.float(-0.12, 0.12));
    const ids = [c0, c1, c2, t0, t1].map((v) => b.vertex(v, colour(), 0.5, 0.5));
    const centre = new Vector3().add(c0).add(c1).add(c2).add(t0).add(t1).multiplyScalar(0.2);
    for (const [i, j, l] of [
      [0, 1, 4],
      [0, 4, 3],
      [1, 2, 4],
      [2, 0, 3],
      [2, 3, 4],
    ] as const) {
      outward(b, ids[i]!, ids[j]!, ids[l]!, centre);
    }
  }
}

/** A triangle wound to face away from `inside`. */
function outward(b: MeshBuilder, i: number, j: number, k: number, inside: Vector3): void {
  const pi = b.positionOf(i);
  const n = new Vector3()
    .subVectors(b.positionOf(j), pi)
    .cross(new Vector3().subVectors(b.positionOf(k), pi));
  if (n.dot(pi.clone().sub(inside)) >= 0) b.tri(i, j, k);
  else b.tri(i, k, j);
}
