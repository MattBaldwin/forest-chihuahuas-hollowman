import { Document } from '@gltf-transform/core';
import { describe, expect, it } from 'vitest';
import {
  addHeadMount,
  addPiece,
  boundsOf,
  dropPrimitives,
  extractHeadSpace,
  filterParts,
  findMeshNode,
  fingerShift,
  HEAD_MOUNT,
  invertAffine,
  headBox,
  mergePieces,
  normalizePiece,
  type Piece,
  renameMaterials,
  renameNodes,
  shell,
  slotMaterial,
  unionBox,
} from '../src/player-bodies';

/** One triangle per offset, normals +z. */
function triangles(offsets: [number, number, number][]): Piece {
  const positions: number[] = [];
  for (const [x, y, z] of offsets) positions.push(x, y, z, x + 1, y, z, x, y + 1, z);
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(positions.map((_, i) => (i % 3 === 2 ? 1 : 0))),
    indices: Uint32Array.from(positions.map((_, i) => i).slice(0, positions.length / 3)),
  };
}

describe('player body helpers', () => {
  it('renumbers the women’s finger bones to the men’s', () => {
    const map = fingerShift();
    expect(map['Index1.L']).toBe('Index2.L');
    expect(map['Pinky3.R']).toBe('Pinky4.R');
    expect(map['Thumb1.L']).toBe('Thumb2.L');
    expect(map['Head']).toBeUndefined();
  });

  it('hangs the head box from the crown, as tall as the skull is deep', () => {
    const box = headBox({ min: [-1, -5, -2], max: [1, 3, 2] });
    expect(box).toEqual({ center: [0, 1, 0], size: [2, 4, 4] });
    expect(
      unionBox([
        { min: [0, 0, 0], max: [1, 1, 1] },
        { min: [-1, 0, 0], max: [0, 2, 0] },
      ]),
    ).toEqual({ min: [-1, 0, 0], max: [1, 2, 1] });
  });

  it('normalizes a piece into the unit head box', () => {
    const piece = triangles([[2, 2, 2]]);
    const unit = normalizePiece(piece, { center: [2, 2, 2], size: [2, 2, 2] });
    const b = boundsOf(unit.positions);
    expect(b.min).toEqual([0, 0, 0]);
    expect(b.max).toEqual([0.5, 0.5, 0]);
    expect(Array.from(unit.normals.slice(0, 3))).toEqual([0, 0, 1]);
  });

  it('keeps only the connected parts that pass the test (a beard from scalp hair)', () => {
    const both = mergePieces([triangles([[0, 5, 0]]), triangles([[0, -5, 3]])]);
    const beard = filterParts(both, (c) => c[1] < 0);
    expect(beard.indices.length).toBe(3);
    expect(boundsOf(beard.positions).max[1]).toBeLessThan(0);
  });

  it('cuts a shell from a surface and lifts it along the normals', () => {
    const piece = triangles([
      [0, 1, 0],
      [0, -3, 0],
    ]);
    const cap = shell(piece, (p) => p[1] > 0, 0.1);
    expect(cap.indices.length).toBe(3);
    expect(boundsOf(cap.positions).min[2]).toBeCloseTo(0.1);
  });

  it('extracts a head-space piece, drops hair, renames, and mounts hair on the head bone', () => {
    const doc = new Document();
    const buffer = doc.createBuffer();
    const head = doc.createNode('Head').setTranslation([0, 10, 0]);
    // Inverse bind of a head bone at y = 10: mesh space → head space is a -10 shift in y.
    const ibm = doc
      .createAccessor()
      .setType('MAT4')
      .setArray(new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -10, 0, 1]))
      .setBuffer(buffer);
    const skin = doc.createSkin().addJoint(head).setInverseBindMatrices(ibm);
    const skinMat = doc.createMaterial('Skin');
    const hairMat = doc.createMaterial('Hair_Blond');
    const tri = triangles([[0, 10, 0]]);
    const prim = (material: typeof skinMat) =>
      doc
        .createPrimitive()
        .setAttribute(
          'POSITION',
          doc.createAccessor().setType('VEC3').setArray(tri.positions).setBuffer(buffer),
        )
        .setAttribute(
          'NORMAL',
          doc.createAccessor().setType('VEC3').setArray(tri.normals).setBuffer(buffer),
        )
        .setMaterial(material);
    const mesh = doc.createMesh().addPrimitive(prim(skinMat)).addPrimitive(prim(hairMat));
    const headMesh = doc.createNode('Casual_Head').setMesh(mesh).setSkin(skin);
    doc.createScene().addChild(head).addChild(headMesh);

    const node = findMeshNode(doc, '_Head');
    const skinPiece = extractHeadSpace(node, ['Skin']);
    expect(boundsOf(skinPiece.positions)).toEqual({ min: [0, 0, 0], max: [1, 1, 0] });
    expect(() => extractHeadSpace(node, ['Missing'])).toThrow(/no primitive/);

    dropPrimitives(node, ['Hair_Blond']);
    expect(node.getMesh()!.listPrimitives()).toHaveLength(1);
    renameMaterials(doc, { Skin: 'Skin2' });
    expect(skinMat.getName()).toBe('Skin2');
    const finger = doc.createNode('Index1.L');
    renameNodes(doc, fingerShift());
    expect(finger.getName()).toBe('Index2.L');

    const mount = addHeadMount(doc, { center: [0, 1, 0], size: [2, 2, 2] });
    expect(mount.getName()).toBe(HEAD_MOUNT);
    expect(head.listChildren()).toContain(mount);
    expect(mount.getScale()).toEqual([2, 2, 2]);
    const hair = slotMaterial(doc, 'Hair', [0.1, 0.1, 0.1]);
    expect(slotMaterial(doc, 'Hair', [1, 1, 1])).toBe(hair);
    const piece = addPiece(doc, mount, 'Hair_SHORT', tri, hair);
    expect(mount.listChildren()).toContain(piece);
    expect(piece.getMesh()!.listPrimitives()[0]!.getMaterial()).toBe(hair);
  });
});

describe('invertAffine', () => {
  it('inverts rotation, scale and translation', () => {
    const c = Math.cos(0.7);
    const sn = Math.sin(0.7);
    // Column-major: rotate about y, scale 2, translate (1, 2, 3).
    const m = [2 * c, 0, -2 * sn, 0, 0, 2, 0, 0, 2 * sn, 0, 2 * c, 0, 1, 2, 3, 1];
    const inv = invertAffine(m);
    const apply = (a: number[], p: number[]) =>
      [0, 1, 2].map((r) => a[r]! * p[0]! + a[4 + r]! * p[1]! + a[8 + r]! * p[2]! + a[12 + r]!);
    const p = [0.3, -1.2, 4];
    const back = apply(inv, apply(m, p));
    back.forEach((v, i) => expect(v).toBeCloseTo(p[i]!, 6));
    expect(() => invertAffine(new Array(16).fill(0))).toThrow();
  });
});
