import { GroundCoverType, TreeSpeciesType } from '@fch/content';
import { createRng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { MeshBuilder } from '../src/scenes/flora/mesh-builder';
import { buildCoverGeometry } from '../src/scenes/flora/prop-geometry';
import { buildTreeGeometry } from '../src/scenes/flora/tree-geometry';
import { bracket } from '../src/scenes/gathering/node-geometry';

/** The point on a polyline closest to `p` (the tube's axis under a vertex). */
function axisPoint(path: readonly Vector3[], p: Vector3): Vector3 {
  let best = path[0]!.clone();
  let bestD = Infinity;
  const ab = new Vector3();
  const q = new Vector3();
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!;
    ab.subVectors(path[i + 1]!, a);
    const t = Math.min(1, Math.max(0, q.subVectors(p, a).dot(ab) / ab.lengthSq()));
    q.copy(a).addScaledVector(ab, t);
    const d = q.distanceToSquared(p);
    if (d < bestD) {
      bestD = d;
      best = q.clone();
    }
  }
  return best;
}

/** Each solid triangle's geometric (winding) normal and centroid. */
function solidFaces(g: BufferGeometry): { n: Vector3; a: Vector3; c: Vector3 }[] {
  const pos = g.getAttribute('position');
  const index = g.index!;
  const solid = g.groups[0]!;
  const out: { n: Vector3; a: Vector3; c: Vector3 }[] = [];
  const v = [new Vector3(), new Vector3(), new Vector3()] as const;
  for (let i = solid.start; i < solid.start + solid.count; i += 3) {
    for (let k = 0; k < 3; k++) v[k]!.fromBufferAttribute(pos, index.getX(i + k));
    // Twice the area, along the normal.
    const a = new Vector3().subVectors(v[1], v[0]).cross(new Vector3().subVectors(v[2], v[0]));
    const c = new Vector3().add(v[0]).add(v[1]).add(v[2]).divideScalar(3);
    out.push({ n: a.clone().normalize(), a, c });
  }
  return out;
}

const PATHS: Record<string, Vector3[]> = {
  upright: [new Vector3(0, 0, 0), new Vector3(0.02, 0.5, 0), new Vector3(0.05, 1, 0.01)],
  // A fallen log or branch: lying along X, sagging in the middle.
  lying: [new Vector3(-0.5, 0.04, 0), new Vector3(0, 0.05, 0.05), new Vector3(0.5, 0.03, -0.06)],
  limb: [new Vector3(0, 0.4, 0), new Vector3(0.2, 0.55, 0.1), new Vector3(0.3, 0.75, -0.1)],
};

describe('flora MeshBuilder.tube winding (#212)', () => {
  for (const [name, path] of Object.entries(PATHS)) {
    it(`points every face and vertex normal outwards from the axis: ${name}`, () => {
      const b = new MeshBuilder();
      b.tube(path, [0.06, 0.05, 0.03], 7, new Color('#555555'));
      const g = b.build();
      // Faces as wound (what back-face culling and the lit side go by).
      const faces = solidFaces(g);
      expect(faces.length).toBeGreaterThan(0);
      for (const { n, c } of faces) {
        expect(n.dot(c.clone().sub(axisPoint(path, c)))).toBeGreaterThan(0);
      }
      // Smooth normals, as lit: dot(normal, vertex − axisPoint) > 0 on every ring vertex.
      const pos = g.getAttribute('position');
      const nrm = g.getAttribute('normal');
      const p = new Vector3();
      const n = new Vector3();
      const tipIndex = pos.count - 1;
      for (let i = 0; i < tipIndex; i++) {
        p.fromBufferAttribute(pos, i);
        n.fromBufferAttribute(nrm, i);
        expect(n.dot(p.clone().sub(axisPoint(path, p)))).toBeGreaterThan(0);
      }
      // The capping point faces on along the tube.
      p.fromBufferAttribute(pos, tipIndex);
      n.fromBufferAttribute(nrm, tipIndex);
      const end = path[path.length - 1]!;
      expect(n.dot(p.clone().sub(end))).toBeGreaterThan(0);
      g.dispose();
    });
  }
});

describe('flora models are lit from outside (#212)', () => {
  const content = gameContent();

  it('every tree trunk, at both detail levels, has outward normals at its base ring', () => {
    for (const def of content.all(TreeSpeciesType)) {
      for (const lod of [0, 1] as const) {
        const g = buildTreeGeometry(def, lod);
        const pos = g.getAttribute('position');
        const nrm = g.getAttribute('normal');
        // The trunk is the first tube built; its base ring runs from vertex 0 to the seam vertex
        // that repeats vertex 0's position.
        const first = new Vector3().fromBufferAttribute(pos, 0);
        const ring: number[] = [0];
        for (let i = 1; i < pos.count; i++) {
          ring.push(i);
          if (new Vector3().fromBufferAttribute(pos, i).distanceTo(first) < 1e-6) break;
        }
        expect(ring.length, `${def.id} lod ${lod}`).toBeGreaterThan(2);
        const centre = new Vector3();
        // The seam vertex repeats the first, so leave it out of the centre.
        for (const i of ring.slice(0, -1)) centre.add(new Vector3().fromBufferAttribute(pos, i));
        centre.divideScalar(ring.length - 1);
        for (const i of ring) {
          const out = new Vector3().fromBufferAttribute(pos, i).sub(centre);
          const n = new Vector3().fromBufferAttribute(nrm, i);
          expect(n.dot(out), `${def.id} lod ${lod} vertex ${i}`).toBeGreaterThan(0);
        }
        g.dispose();
      }
    }
  });

  it('every closed ground-cover solid (stones, boulders) winds outwards', () => {
    for (const def of content.all(GroundCoverType)) {
      const g = buildCoverGeometry(def);
      if (def.form !== 'STONE' && def.form !== 'BOULDER') {
        g.dispose();
        continue;
      }
      // Signed volume of the closed shells: positive when their faces point outwards.
      let volume = 0;
      for (const { a, c } of solidFaces(g)) volume += a.dot(c) / 6;
      expect(volume, def.id).toBeGreaterThan(0);
      g.dispose();
    }
  });
});

describe('fallen-hardwood bracket fungus (#212)', () => {
  it('is a shelf: wider than deep, much thinner than either, lit from above and below', () => {
    const b = new MeshBuilder();
    const at = new Vector3(0, 0.1, -0.08);
    const out = new Vector3(0, 0, -1);
    bracket(b, at, out, 0.034, new Color('#6b4a2e'), createRng('bracket-test'));
    const g = b.build();
    g.computeBoundingBox();
    const size = new Vector3();
    g.boundingBox!.getSize(size);
    // Across the log (X) wider than it reaches out (Z), and flat (Y).
    expect(size.x).toBeGreaterThan(size.z * 1.5);
    expect(size.y).toBeLessThan(size.z * 0.6);
    // It stands out from the bark, never back into the log.
    expect(g.boundingBox!.max.z).toBeLessThanOrEqual(at.z + 0.034 * 0.15);
    let upward = 0;
    let downward = 0;
    for (const { a } of solidFaces(g)) {
      if (a.y > 0) upward += a.y;
      else downward -= a.y;
    }
    // A domed top and a flat underside of about the same area, each facing out.
    expect(upward).toBeGreaterThan(0);
    expect(downward / upward).toBeGreaterThan(0.6);
    expect(downward / upward).toBeLessThan(1.6);
    g.dispose();
  });
});
