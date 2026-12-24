import { Document } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import {
  creaseField,
  HAND_JOINTS,
  jointFrames,
  refineSkinnedNode,
  regionWeights,
} from '../src/body-refine';
import type { RefineMesh } from '../src/smooth-mesh';

/**
 * A finger as a square tube along x (0..0.09 m), skinned to three joints (Hand at 0, Index2 at
 * 0.03, Index3 at 0.06) by position, plus a forearm stub (x < 0) on a non-hand joint.
 */
function finger(): { doc: Document; mesh: RefineMesh } {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const names = ['Forearm.R', 'Hand.R', 'Index2.R', 'Index3.R'];
  const xs = [-0.03, 0, 0.03, 0.06];
  const joints = names.map((name, i) =>
    doc.createNode(name).setTranslation([xs[i]! - (xs[i - 1] ?? 0), 0, 0]),
  );
  for (let i = 1; i < joints.length; i++) joints[i - 1]!.addChild(joints[i]!);
  // Inverse bind matrices: translate by −(joint position).
  const ibm = new Float32Array(names.length * 16);
  xs.forEach((x, i) => ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -x, 0, 0, 1], i * 16));
  const skin = doc
    .createSkin()
    .setInverseBindMatrices(doc.createAccessor().setType('MAT4').setArray(ibm).setBuffer(buffer));
  for (const j of joints) skin.addJoint(j);
  const rings = 13;
  const r = 0.008;
  const positions: number[] = [];
  const jw: number[] = [];
  const ww: number[] = [];
  for (let i = 0; i < rings; i++) {
    const x = -0.03 + (i * 0.12) / (rings - 1);
    for (const [y, z] of [
      [r, r],
      [-r, r],
      [-r, -r],
      [r, -r],
    ] as const) {
      positions.push(x, y, z);
      // Blend between the two nearest joints by x.
      let k = 0;
      while (k < xs.length - 1 && x > xs[k + 1]!) k++;
      const t = k < xs.length - 1 ? Math.min(1, Math.max(0, (x - xs[k]!) / 0.03)) : 0;
      jw.push(k, Math.min(k + 1, xs.length - 1), 0, 0);
      ww.push(1 - t, t, 0, 0);
    }
  }
  const indices: number[] = [];
  for (let i = 0; i < rings - 1; i++) {
    for (let s = 0; s < 4; s++) {
      const a = i * 4 + s;
      const b = i * 4 + ((s + 1) % 4);
      indices.push(a, b, a + 4, b, b + 4, a + 4);
    }
  }
  const acc = (type: 'VEC3' | 'VEC4' | 'SCALAR', a: Float32Array | Uint16Array | Uint32Array) =>
    doc.createAccessor().setType(type).setArray(a).setBuffer(buffer);
  const prim = doc
    .createPrimitive()
    .setAttribute('POSITION', acc('VEC3', Float32Array.from(positions)))
    .setAttribute('JOINTS_0', acc('VEC4', Uint16Array.from(jw)))
    .setAttribute('WEIGHTS_0', acc('VEC4', Float32Array.from(ww)))
    .setIndices(acc('SCALAR', Uint32Array.from(indices)))
    .setMaterial(doc.createMaterial('Skin'));
  doc.createNode('Arm_Body').setMesh(doc.createMesh().addPrimitive(prim)).setSkin(skin);
  return {
    doc,
    mesh: {
      positions: Float32Array.from(positions),
      indices: Uint32Array.from(indices),
      groups: new Uint16Array(indices.length / 3),
      joints: Uint16Array.from(jw),
      weights: Float32Array.from(ww),
    },
  };
}

describe('hand detail region (#211)', () => {
  it('reads bind-pose joint positions and parents from the skin', () => {
    const { doc } = finger();
    const frames = jointFrames(doc.getRoot().listSkins()[0]!);
    expect(frames.map((f) => f.position[0])).toEqual(
      [-0.03, 0, 0.03, 0.06].map((x) => expect.closeTo(x, 6)),
    );
    expect(frames.map((f) => f.parent)).toEqual([-1, 0, 1, 2]);
  });

  it('weights vertices by their skin on the hand joints only', () => {
    const { mesh } = finger();
    const names = ['Forearm.R', 'Hand.R', 'Index2.R', 'Index3.R'];
    const w = regionWeights(mesh, names, HAND_JOINTS);
    expect(w[0]).toBe(0); // the forearm end
    expect(w[w.length - 1]).toBe(1); // the fingertip
  });

  it('creases skin across finger joints, not along the bones or at the wrist', () => {
    const { doc, mesh } = finger();
    const frames = jointFrames(doc.getRoot().listSkins()[0]!);
    const inRegion = ['Forearm.R', 'Hand.R', 'Index2.R', 'Index3.R'].map((n) =>
      HAND_JOINTS.test(n),
    );
    const c = creaseField(mesh, frames, inRegion);
    const at = (x: number) => {
      let best = 0;
      for (let v = 0; v < c.length; v++) {
        if (Math.abs(mesh.positions[v * 3]! - x) < 1e-6) best = Math.max(best, c[v]!);
      }
      return best;
    };
    // Rings sit every 0.01 m: on the knuckles (0.03, 0.06), between them, and at the wrist (0).
    expect(at(0.03)).toBeGreaterThan(0.9);
    expect(at(0.06)).toBeGreaterThan(0.9);
    expect(at(0.045)).toBeLessThan(0.1);
    expect(at(0)).toBe(0);
  });

  it('refines a skinned node with the region on its own budget, painting creases', async () => {
    const { doc } = finger();
    const node = doc
      .getRoot()
      .listNodes()
      .find((n) => n.getName() === 'Arm_Body')!;
    const report = await refineSkinnedNode(doc, node, 1.5, undefined, 1, {
      joints: HAND_JOINTS,
      triangles: 60,
      relax: 4,
      crease: 0.3,
    });
    expect(report.detail).toBeLessThanOrEqual(60);
    expect(report.detail).toBeGreaterThan(0);
    const prim = node.getMesh()!.listPrimitives()[0]!;
    const tint = prim.getAttribute('COLOR_0')!;
    let darkest = 1;
    const el: number[] = [];
    for (let i = 0; i < tint.getCount(); i++)
      darkest = Math.min(darkest, tint.getElement(i, el)[1]!);
    expect(darkest).toBeLessThan(0.8);
    expect(darkest).toBeGreaterThanOrEqual(0.7 - 1e-6);
  });
});
