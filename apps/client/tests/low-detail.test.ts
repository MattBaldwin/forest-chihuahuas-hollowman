import { describe, expect, it } from 'vitest';
import { Group, Mesh, MeshStandardMaterial, SphereGeometry, type BufferGeometry } from 'three';
import { loadSimplifier, prepareLowDetail, setLowDetail } from '../src/characters/low-detail';
import type { SurfaceSpec } from '../src/characters/surfaces';

const spec = (lowDetail?: number): SurfaceSpec => ({
  kind: 'skin',
  detail: 'textures/skin-detail',
  normalScale: 0,
  roughness: 0.5,
  roughnessDetail: 0,
  albedoDetail: 0,
  ...(lowDetail === undefined ? {} : { lowDetail }),
});

const named = (name: string) => Object.assign(new MeshStandardMaterial(), { name });

/** An open dome (a scalp-like mesh with a border), indexed. */
const dome = () => new SphereGeometry(0.1, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2);

/** Edges used by exactly one triangle, as "a-b" keys with a < b. */
function borderEdges(g: BufferGeometry): Set<string> {
  const idx = g.index!.array;
  const pos = g.getAttribute('position');
  // Welded by position: the sphere duplicates its seam vertices.
  const key = (i: number) =>
    [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => v.toFixed(5)).join(',');
  const count = new Map<string, number>();
  for (let t = 0; t < g.index!.count; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = key(idx[t + e]!);
      const b = key(idx[t + ((e + 1) % 3)]!);
      if (a === b) continue;
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      count.set(k, (count.get(k) ?? 0) + 1);
    }
  }
  return new Set([...count].filter(([, n]) => n === 1).map(([k]) => k));
}

describe('LOW-preset character detail', () => {
  it('keeps about the given share of triangles, switches back, and leaves other surfaces alone', async () => {
    const simplify = await loadSimplifier();
    const skin = new Mesh(dome(), named('Skin'));
    const cloth = new Mesh(dome(), named('Top'));
    const model = new Group().add(skin, cloth);
    const full = skin.geometry.index!.count;
    prepareLowDetail(model, { Skin: spec(0.5), Top: spec() }, simplify);

    setLowDetail(model, true);
    const low = skin.geometry.index!.count;
    expect(low).toBeLessThanOrEqual(full * 0.5);
    expect(low).toBeGreaterThan(full * 0.3);
    expect(cloth.geometry.index!.count).toBe(full);
    // Same vertices: only the index buffer changes.
    expect(skin.geometry.getAttribute('position').count).toBe(
      dome().getAttribute('position').count,
    );

    setLowDetail(model, false);
    expect(skin.geometry.index!.count).toBe(full);
  });

  it('locks the open border, so seams and the hairline do not move', async () => {
    const simplify = await loadSimplifier();
    const skin = new Mesh(dome(), named('Skin'));
    const before = borderEdges(skin.geometry);
    prepareLowDetail(skin, { Skin: spec(0.4) }, simplify);
    setLowDetail(skin, true);
    expect(borderEdges(skin.geometry)).toEqual(before);
  });
});
