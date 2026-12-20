import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  PlaneGeometry,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { borderLoops, packLoops, resample, setScalpLine } from '../src/characters/scalp';
import { DetailMaterial, SCALP_LINE, type SurfaceSpec } from '../src/characters/surfaces';

const SKIN: SurfaceSpec = {
  kind: 'skin',
  detail: 'textures/skin-detail',
  normalScale: 1,
  roughness: 0.5,
  roughnessDetail: 0.5,
  albedoDetail: 0.5,
};
const HAIR: SurfaceSpec = { ...SKIN, kind: 'hair', scalp: true };

describe('scalp hairline', () => {
  it('finds a mesh’s open border as one closed loop, welding duplicated seam vertices', () => {
    // A 4×4-cell plane, its vertices duplicated along a seam (as a UV seam does).
    const plane = new PlaneGeometry(4, 4, 4, 4).toNonIndexed();
    const loops = borderLoops(plane);
    expect(loops).toHaveLength(1);
    const loop = loops[0]!;
    // 16 border vertices, closed (the first repeated at the end).
    expect(loop).toHaveLength(17);
    expect(loop[0]!.equals(loop[16]!)).toBe(true);
    for (const p of loop) expect(Math.max(Math.abs(p.x), Math.abs(p.y))).toBeCloseTo(2, 6);
  });

  it('resamples a polyline evenly and packs loops with their starts marked', () => {
    const line = [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(1, 3, 0)];
    const even = resample(line, 5);
    expect(even.map((p) => p.toArray())).toEqual([
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [1, 2, 0],
      [1, 3, 0],
    ]);
    const short = [new Vector3(0, 0, 5), new Vector3(1, 0, 5)];
    const { points, count } = packLoops([short, line], 12);
    expect(count).toBeLessThanOrEqual(12);
    // The longer loop first, then the shorter; each starts with w = 0, the rest w = 1.
    const w = Array.from({ length: count }, (_, i) => points[i * 4 + 3]);
    expect(w[0]).toBe(0);
    expect(w.filter((x) => x === 0)).toHaveLength(2);
    expect(points[2]).toBe(0);
  });

  it('hands each skin the shown scalp hair’s border, in its own units, and none without hair', () => {
    // A head bone; a skin bound to it at a scale of 100 (as the GLBs are), and a hair plane
    // mounted on the bone.
    const root = new Group();
    const head = new Bone();
    head.position.set(0, 1.5, 0);
    root.add(head);
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      'position',
      new Float32BufferAttribute([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0], 3),
    );
    geometry.setAttribute(
      'skinIndex',
      new Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 4),
    );
    geometry.setAttribute(
      'skinWeight',
      new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
    );
    const skinMaterial = new DetailMaterial(SKIN);
    skinMaterial.unitScale = 100;
    const skin = new SkinnedMesh(geometry, skinMaterial);
    skin.scale.setScalar(100);
    root.add(skin);
    root.updateMatrixWorld(true);
    skin.bind(new Skeleton([head]));
    const hairMaterial = new DetailMaterial(HAIR);
    hairMaterial.color.setRGB(0.1, 0.05, 0.02);
    const hair = new Mesh(new PlaneGeometry(0.2, 0.2), hairMaterial);
    hair.position.set(0, 0.1, 0);
    head.add(hair);

    // Posed: the head turned and moved; the border still lands where the bone carries it.
    head.rotation.y = 0.7;
    head.position.x = 0.3;
    setScalpLine(root);
    const { points, count, color } = skinMaterial.scalp;
    expect(count.value).toBeGreaterThanOrEqual(4);
    expect(count.value).toBeLessThanOrEqual(SCALP_LINE.points);
    expect(color.value.r).toBeCloseTo(0.1, 5);
    // In the skin's rest units (metres / 100): the plane's corners ±0.1 m around 1.6 m.
    for (let i = 0; i < count.value; i++) {
      const p = new Vector3().fromArray(points.value, i * 4).multiplyScalar(100);
      expect(Math.max(Math.abs(p.x), Math.abs(p.y - 1.6))).toBeCloseTo(0.1, 4);
      expect(p.z).toBeCloseTo(0, 4);
    }
    // Hair hidden: no hairline.
    hair.visible = false;
    setScalpLine(root);
    expect(skinMaterial.scalp.count.value).toBe(0);
  });
});
